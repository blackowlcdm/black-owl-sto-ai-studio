BEGIN;

ALTER TABLE public.generation_jobs
  ADD COLUMN provider_correlation_id text,
  ADD COLUMN provider_expires_at timestamptz,
  ADD COLUMN cancel_unavailable_at timestamptz,
  ADD CONSTRAINT generation_jobs_provider_correlation_id_check
    CHECK (provider_correlation_id IS NULL OR pg_catalog.char_length(provider_correlation_id) BETWEEN 1 AND 128);

CREATE TABLE public.higgsfield_submission_payloads (
  job_id uuid PRIMARY KEY REFERENCES public.generation_jobs(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL,
  request_url text NOT NULL CHECK (
    pg_catalog.char_length(request_url) BETWEEN 1 AND 4096
    AND request_url LIKE 'https://api.higgsfield.ai/kling-video/v2.5-turbo/pro/image-to-video%'
  ),
  request_body text NOT NULL CHECK (pg_catalog.char_length(request_body) BETWEEN 2 AND 16384),
  source_url_expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);
ALTER TABLE public.higgsfield_submission_payloads ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.higgsfield_submission_payloads FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.higgsfield_submission_payloads TO service_role;

CREATE TABLE public.higgsfield_webhook_events (
  webhook_id text PRIMARY KEY CHECK (pg_catalog.char_length(webhook_id) BETWEEN 1 AND 256),
  request_id uuid NOT NULL,
  status text NOT NULL CHECK (status IN ('completed', 'failed', 'nsfw')),
  provider_expires_at timestamptz,
  payload_sha256 text NOT NULL CHECK (payload_sha256 ~ '^[0-9a-f]{64}$'),
  received_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);
ALTER TABLE public.higgsfield_webhook_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.higgsfield_webhook_events FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, DELETE ON TABLE public.higgsfield_webhook_events TO service_role;
CREATE INDEX higgsfield_webhook_events_received_at_idx
  ON public.higgsfield_webhook_events (received_at);

DROP FUNCTION public.claim_video_generation_job(integer, uuid);
CREATE FUNCTION public.claim_video_generation_job(
  p_lease_seconds integer DEFAULT 90,
  p_job_id uuid DEFAULT NULL,
  p_lane text DEFAULT 'all'
)
RETURNS SETOF public.generation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job_id uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 10 AND 600
      OR p_lane NOT IN ('all', 'submit', 'poll') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid worker claim settings';
  END IF;

  SELECT job.id INTO v_job_id
  FROM public.generation_jobs AS job
  JOIN public.profiles AS profile ON profile.id = job.user_id AND profile.is_active
  WHERE ((job.provider = 'local_mock' AND job.model IN ('mock-video-standard', 'mock-video-studio'))
      OR (job.provider = 'higgsfield' AND job.model = 'higgsfield-kling-25-pro-i2v'))
    AND (p_job_id IS NULL OR job.id = p_job_id)
    AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND (p_lane = 'all'
      OR (p_lane = 'submit' AND job.provider_job_id IS NULL AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status))
      OR (p_lane = 'poll' AND job.provider_job_id IS NOT NULL AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)))
    AND job.available_at <= pg_catalog.now()
    AND (job.lease_expires_at IS NULL OR job.lease_expires_at <= pg_catalog.now())
    AND job.attempt_count < job.max_attempts
  ORDER BY job.available_at, job.created_at
  FOR UPDATE OF job SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  UPDATE public.generation_jobs AS job
  SET status = CASE WHEN job.status = 'queued'::public.generation_job_status
      THEN 'processing'::public.generation_job_status ELSE job.status END,
      lease_token = pg_catalog.gen_random_uuid(),
      lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
      updated_at = pg_catalog.now()
  WHERE job.id = v_job_id
  RETURNING job.*;
END;
$$;

CREATE FUNCTION public.store_higgsfield_submission_payload(
  p_job_id uuid,
  p_lease_token uuid,
  p_idempotency_key text,
  p_request_url text,
  p_request_body text,
  p_source_url_expires_at timestamptz
)
RETURNS TABLE(request_url text, request_body text, source_url_expires_at timestamptz)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job public.generation_jobs%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  SELECT job.* INTO v_job
  FROM public.generation_jobs AS job
  WHERE job.id = p_job_id
    AND job.provider = 'higgsfield'
    AND job.model = 'higgsfield-kling-25-pro-i2v'
    AND job.status = 'processing'::public.generation_job_status
    AND job.provider_job_id IS NULL
    AND job.idempotency_key = p_idempotency_key
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video job lease is unavailable';
  END IF;
  IF p_request_url IS NULL
      OR p_request_url !~ '^https://api[.]higgsfield[.]ai/kling-video/v2[.]5-turbo/pro/image-to-video([?]hf_webhook=https%3A%2F%2F[^[:space:]]+)?$'
      OR p_request_body IS NULL OR pg_catalog.char_length(p_request_body) NOT BETWEEN 2 AND 16384
      OR p_source_url_expires_at IS NULL OR p_source_url_expires_at <= pg_catalog.now() THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid Higgsfield submission payload';
  END IF;
  IF pg_catalog.jsonb_typeof(p_request_body::jsonb) <> 'object'
      OR pg_catalog.jsonb_typeof((p_request_body::jsonb) -> 'prompt') <> 'string'
      OR pg_catalog.jsonb_typeof((p_request_body::jsonb) -> 'image_url') <> 'string' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid Higgsfield request body';
  END IF;

  INSERT INTO public.higgsfield_submission_payloads (
    job_id, idempotency_key, request_url, request_body, source_url_expires_at
  ) VALUES (
    p_job_id, p_idempotency_key, p_request_url, p_request_body, p_source_url_expires_at
  ) ON CONFLICT (job_id) DO NOTHING;

  RETURN QUERY
  SELECT payload.request_url, payload.request_body, payload.source_url_expires_at
  FROM public.higgsfield_submission_payloads AS payload
  WHERE payload.job_id = p_job_id AND payload.idempotency_key = p_idempotency_key;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Higgsfield submission key conflicts with the stored request';
  END IF;
END;
$$;

CREATE FUNCTION public.record_higgsfield_provider_metadata(
  p_job_id uuid,
  p_lease_token uuid,
  p_correlation_id text DEFAULT NULL,
  p_expires_at timestamptz DEFAULT NULL
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  IF p_correlation_id IS NOT NULL AND pg_catalog.char_length(p_correlation_id) NOT BETWEEN 1 AND 128 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid provider correlation ID';
  END IF;
  UPDATE public.generation_jobs AS job
  SET provider_correlation_id = COALESCE(p_correlation_id, job.provider_correlation_id),
      provider_expires_at = COALESCE(p_expires_at, job.provider_expires_at),
      updated_at = pg_catalog.now()
  WHERE job.id = p_job_id
    AND job.provider = 'higgsfield'
    AND job.model = 'higgsfield-kling-25-pro-i2v'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.resolve_video_generation_cancellation_race(
  p_job_id uuid,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  UPDATE public.generation_jobs AS job
  SET cancel_requested_at = NULL,
      cancel_unavailable_at = pg_catalog.now(),
      updated_at = pg_catalog.now()
  WHERE job.id = p_job_id
    AND job.provider = 'higgsfield'
    AND job.model = 'higgsfield-kling-25-pro-i2v'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.cancel_requested_at IS NOT NULL
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.settle_higgsfield_cancellation(
  p_job_id uuid,
  p_lease_token uuid
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  UPDATE public.generation_jobs AS job
  SET status = 'cancelled'::public.generation_job_status,
      cancel_requested_at = NULL,
      completed_at = pg_catalog.now(),
      lease_token = NULL,
      lease_expires_at = NULL,
      updated_at = pg_catalog.now()
  WHERE job.id = p_job_id
    AND job.provider = 'higgsfield'
    AND job.model = 'higgsfield-kling-25-pro-i2v'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$$;

CREATE FUNCTION public.record_higgsfield_webhook_event(
  p_webhook_id text,
  p_request_id uuid,
  p_status text,
  p_expires_at timestamptz,
  p_payload_sha256 text
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_inserted boolean := false;
  v_existing public.higgsfield_webhook_events%ROWTYPE;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Webhook events require the trusted server role';
  END IF;
  IF p_webhook_id IS NULL OR pg_catalog.char_length(p_webhook_id) NOT BETWEEN 1 AND 256
      OR p_request_id IS NULL OR p_status NOT IN ('completed', 'failed', 'nsfw')
      OR p_payload_sha256 IS NULL OR p_payload_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid Higgsfield webhook event';
  END IF;
  DELETE FROM public.higgsfield_webhook_events AS event
  WHERE event.received_at < pg_catalog.now() - interval '2 days';

  INSERT INTO public.higgsfield_webhook_events (
    webhook_id, request_id, status, provider_expires_at, payload_sha256
  ) VALUES (
    p_webhook_id, p_request_id, p_status, p_expires_at, p_payload_sha256
  ) ON CONFLICT (webhook_id) DO NOTHING
  RETURNING true INTO v_inserted;

  IF NOT v_inserted THEN
    SELECT event.* INTO v_existing
    FROM public.higgsfield_webhook_events AS event
    WHERE event.webhook_id = p_webhook_id;
    IF v_existing.request_id IS DISTINCT FROM p_request_id
      OR v_existing.status IS DISTINCT FROM p_status
      OR v_existing.payload_sha256 IS DISTINCT FROM p_payload_sha256 THEN
      RETURN false;
    END IF;
  END IF;

  UPDATE public.generation_jobs AS job
  SET available_at = pg_catalog.now(),
      provider_expires_at = COALESCE(p_expires_at, job.provider_expires_at),
      updated_at = pg_catalog.now()
  WHERE job.provider = 'higgsfield'
    AND job.model = 'higgsfield-kling-25-pro-i2v'
    AND job.provider_job_id = p_request_id::text
    AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status, 'submitted'::public.generation_job_status);
  RETURN true;
END;
$$;

CREATE FUNCTION public.cleanup_higgsfield_submission_payload()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF (NEW.provider_job_id IS NOT NULL AND NEW.provider_job_id IS DISTINCT FROM OLD.provider_job_id)
      OR NEW.status IN ('completed'::public.generation_job_status, 'failed'::public.generation_job_status, 'cancelled'::public.generation_job_status) THEN
    DELETE FROM public.higgsfield_submission_payloads AS payload WHERE payload.job_id = NEW.id;
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION public.store_higgsfield_submission_payload(uuid, uuid, text, text, text, timestamptz) OWNER TO postgres;
ALTER FUNCTION public.claim_video_generation_job(integer, uuid, text) OWNER TO postgres;
ALTER FUNCTION public.record_higgsfield_provider_metadata(uuid, uuid, text, timestamptz) OWNER TO postgres;
ALTER FUNCTION public.resolve_video_generation_cancellation_race(uuid, uuid) OWNER TO postgres;
ALTER FUNCTION public.settle_higgsfield_cancellation(uuid, uuid) OWNER TO postgres;
ALTER FUNCTION public.record_higgsfield_webhook_event(text, uuid, text, timestamptz, text) OWNER TO postgres;
ALTER FUNCTION public.cleanup_higgsfield_submission_payload() OWNER TO postgres;
REVOKE ALL ON FUNCTION public.store_higgsfield_submission_payload(uuid, uuid, text, text, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.claim_video_generation_job(integer, uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_higgsfield_provider_metadata(uuid, uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.resolve_video_generation_cancellation_race(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.settle_higgsfield_cancellation(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.record_higgsfield_webhook_event(text, uuid, text, timestamptz, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.cleanup_higgsfield_submission_payload() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.store_higgsfield_submission_payload(uuid, uuid, text, text, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.claim_video_generation_job(integer, uuid, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_higgsfield_provider_metadata(uuid, uuid, text, timestamptz) TO service_role;
GRANT EXECUTE ON FUNCTION public.resolve_video_generation_cancellation_race(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.settle_higgsfield_cancellation(uuid, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.record_higgsfield_webhook_event(text, uuid, text, timestamptz, text) TO service_role;

CREATE TRIGGER generation_jobs_cleanup_higgsfield_submission_payload
AFTER UPDATE OF provider_job_id, status ON public.generation_jobs
FOR EACH ROW
EXECUTE FUNCTION public.cleanup_higgsfield_submission_payload();

COMMENT ON TABLE public.higgsfield_submission_payloads IS
  'Service-role-only exact endpoint and request-body replay record; contains an expiring signed source URL and is deleted after provider acceptance or terminal failure.';
COMMENT ON TABLE public.higgsfield_webhook_events IS
  'Durable, minimal Standard Webhooks deduplication receipts; signed bodies and output URLs are never stored.';

COMMIT;
