-- Enables only the verified Kling 2.5 Turbo Pro I2V provider/model pair.
-- This migration intentionally preserves the existing authenticated RPC grants and
-- service-role-only worker boundary; it must be reviewed and tested before apply.
BEGIN;

ALTER TABLE public.generation_jobs
  DROP CONSTRAINT generation_jobs_provider_check,
  DROP CONSTRAINT generation_jobs_model_check;
ALTER TABLE public.generation_jobs
  ADD CONSTRAINT generation_jobs_provider_check
    CHECK (provider IN ('google_gemini', 'local_mock', 'higgsfield')),
  ADD CONSTRAINT generation_jobs_model_check
    CHECK (model IN ('gemini-3.1-flash-image', 'gemini-3-pro-image', 'mock-video-standard', 'mock-video-studio', 'higgsfield-kling-25-pro-i2v')),
  ADD CONSTRAINT generation_jobs_higgsfield_pair_check
    CHECK ((provider = 'higgsfield') = (model = 'higgsfield-kling-25-pro-i2v'));

DROP INDEX public.generation_jobs_video_claim_idx;
CREATE INDEX generation_jobs_video_claim_idx
  ON public.generation_jobs (available_at, created_at)
  WHERE (provider = 'local_mock' AND model IN ('mock-video-standard', 'mock-video-studio'))
     OR (provider = 'higgsfield' AND model = 'higgsfield-kling-25-pro-i2v');

DROP POLICY generation_video_jobs_require_rpc ON public.generation_jobs;
CREATE POLICY generation_video_jobs_require_rpc
ON public.generation_jobs AS RESTRICTIVE FOR INSERT TO authenticated
WITH CHECK (provider NOT IN ('local_mock', 'higgsfield'));

DROP FUNCTION public.claim_video_generation_job(integer);

CREATE FUNCTION public.claim_video_generation_job(
  p_lease_seconds integer DEFAULT 90,
  p_job_id uuid DEFAULT NULL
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
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Video jobs require the trusted worker role';
  END IF;
  IF p_lease_seconds IS NULL OR p_lease_seconds NOT BETWEEN 10 AND 600 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid worker lease duration';
  END IF;

  SELECT job.id INTO v_job_id
  FROM public.generation_jobs AS job
  JOIN public.profiles AS profile ON profile.id = job.user_id AND profile.is_active
  WHERE ((job.provider = 'local_mock' AND job.model IN ('mock-video-standard', 'mock-video-studio'))
      OR (job.provider = 'higgsfield' AND job.model = 'higgsfield-kling-25-pro-i2v'))
    AND (p_job_id IS NULL OR job.id = p_job_id)
    AND job.status IN (
      'queued'::public.generation_job_status,
      'processing'::public.generation_job_status,
      'submitted'::public.generation_job_status
    )
    AND job.available_at <= pg_catalog.now()
    AND (job.lease_expires_at IS NULL OR job.lease_expires_at <= pg_catalog.now())
    AND job.attempt_count < job.max_attempts
  ORDER BY job.available_at, job.created_at
  FOR UPDATE OF job SKIP LOCKED
  LIMIT 1;

  IF v_job_id IS NULL THEN RETURN; END IF;
  RETURN QUERY
  UPDATE public.generation_jobs AS job
  SET status = CASE
        WHEN job.status = 'queued'::public.generation_job_status
          THEN 'processing'::public.generation_job_status
        ELSE job.status
      END,
      lease_token = pg_catalog.gen_random_uuid(),
      lease_expires_at = pg_catalog.now() + pg_catalog.make_interval(secs => p_lease_seconds),
      updated_at = pg_catalog.now()
  WHERE job.id = v_job_id
  RETURNING job.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.advance_video_generation_job(
  p_job_id uuid,
  p_lease_token uuid,
  p_next_status text,
  p_provider_request_id text DEFAULT NULL,
  p_result_metadata jsonb DEFAULT '{}'::jsonb,
  p_error_message text DEFAULT NULL,
  p_retry_delay_seconds integer DEFAULT NULL
)
RETURNS SETOF public.generation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_job public.generation_jobs%ROWTYPE;
  v_video jsonb;
  v_path text;
  v_bytes integer;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Video jobs require the trusted worker role';
  END IF;

  SELECT job.* INTO v_job
  FROM public.generation_jobs AS job
  WHERE job.id = p_job_id
    AND ((job.provider = 'local_mock' AND job.model IN ('mock-video-standard', 'mock-video-studio'))
      OR (job.provider = 'higgsfield' AND job.model = 'higgsfield-kling-25-pro-i2v'))
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now()
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video job lease is unavailable';
  END IF;

  IF p_next_status = 'submitted' THEN
    IF v_job.status <> 'processing'::public.generation_job_status
      OR p_provider_request_id IS NULL
      OR pg_catalog.char_length(p_provider_request_id) NOT BETWEEN 1 AND 512
      OR p_result_metadata IS DISTINCT FROM '{}'::jsonb
      OR p_error_message IS NOT NULL THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video submission transition';
    END IF;
  ELSIF p_next_status = 'processing' THEN
    IF v_job.status NOT IN ('submitted'::public.generation_job_status, 'processing'::public.generation_job_status)
      OR p_provider_request_id IS DISTINCT FROM v_job.provider_job_id
      OR p_result_metadata IS DISTINCT FROM '{}'::jsonb
      OR p_error_message IS NOT NULL
      OR p_retry_delay_seconds IS NULL
      OR p_retry_delay_seconds NOT BETWEEN 1 AND 3600 THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video processing transition';
    END IF;
  ELSIF p_next_status = 'completed' THEN
    IF v_job.status NOT IN ('submitted'::public.generation_job_status, 'processing'::public.generation_job_status)
      OR p_provider_request_id IS DISTINCT FROM v_job.provider_job_id
      OR p_error_message IS NOT NULL
      OR pg_catalog.jsonb_typeof(p_result_metadata) <> 'object'
      OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_result_metadata)) <> 2
      OR pg_catalog.jsonb_typeof(p_result_metadata -> 'video') <> 'object'
      OR pg_catalog.jsonb_typeof(p_result_metadata -> 'providerRequestId') <> 'string' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video completion metadata';
    END IF;
    v_video := p_result_metadata -> 'video';
    IF (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(v_video)) <> 4
      OR pg_catalog.jsonb_typeof(v_video -> 'path') <> 'string'
      OR pg_catalog.jsonb_typeof(v_video -> 'mimeType') <> 'string'
      OR v_video ->> 'mimeType' <> 'video/mp4'
      OR pg_catalog.jsonb_typeof(v_video -> 'bytes') <> 'number'
      OR (v_video ->> 'bytes') !~ '^[1-9][0-9]*$'
      OR pg_catalog.jsonb_typeof(v_video -> 'providerOutputId') <> 'string' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid persisted video metadata';
    END IF;
    v_path := v_video ->> 'path';
    v_bytes := (v_video ->> 'bytes')::integer;
    IF v_path !~ ('^' || v_job.user_id::text || '/' || v_job.id::text || '/video-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.mp4$')
      OR v_bytes NOT BETWEEN 12 AND 52428800
      OR v_job.provider_job_id IS NULL
      OR p_result_metadata ->> 'providerRequestId' IS DISTINCT FROM v_job.provider_job_id THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Video output must be private and job-scoped';
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM storage.objects AS object
      WHERE object.bucket_id = 'generation-results'
        AND object.name = v_path
        AND object.metadata ->> 'mimetype' = 'video/mp4'
        AND object.metadata ->> 'size' = v_bytes::text
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Video output must be stored before completion';
    END IF;
  ELSIF p_next_status = 'failed' THEN
    IF v_job.status NOT IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
      OR p_error_message IS NULL
      OR pg_catalog.char_length(pg_catalog.btrim(p_error_message)) NOT BETWEEN 1 AND 2000
      OR p_result_metadata IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video failure transition';
    END IF;
  ELSIF p_next_status = 'cancelled' THEN
    IF v_job.status NOT IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
      OR v_job.cancel_requested_at IS NULL
      OR p_result_metadata IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Video cancellation was not requested';
    END IF;
  ELSIF p_next_status IN ('retry', 'poll') THEN
    IF p_retry_delay_seconds IS NULL OR p_retry_delay_seconds NOT BETWEEN 1 AND 3600
      OR p_result_metadata IS DISTINCT FROM '{}'::jsonb
      OR v_job.status NOT IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
      OR (v_job.provider_job_id IS NOT NULL AND p_provider_request_id IS DISTINCT FROM v_job.provider_job_id)
      OR (v_job.provider_job_id IS NULL AND p_next_status = 'poll') THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video schedule';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unsupported video job transition';
  END IF;

  RETURN QUERY
  UPDATE public.generation_jobs AS job
  SET status = CASE WHEN p_next_status IN ('retry', 'poll', 'submitted')
      THEN CASE WHEN p_next_status IN ('retry', 'poll') THEN job.status ELSE 'submitted'::public.generation_job_status END
      ELSE p_next_status::public.generation_job_status END,
    provider_job_id = CASE WHEN p_next_status = 'submitted' THEN p_provider_request_id ELSE job.provider_job_id END,
    submitted_at = CASE WHEN p_next_status = 'submitted' THEN pg_catalog.now() ELSE job.submitted_at END,
    result_metadata = CASE WHEN p_next_status = 'completed' THEN p_result_metadata ELSE job.result_metadata END,
    error_message = CASE WHEN p_next_status = 'failed' THEN p_error_message ELSE NULL END,
    completed_at = CASE WHEN p_next_status IN ('completed', 'failed', 'cancelled') THEN pg_catalog.now() ELSE NULL END,
    attempt_count = CASE WHEN p_next_status = 'retry' THEN job.attempt_count + 1 ELSE job.attempt_count END,
    available_at = CASE WHEN p_next_status IN ('retry', 'poll', 'processing')
      THEN pg_catalog.now() + pg_catalog.make_interval(secs => p_retry_delay_seconds) ELSE job.available_at END,
    lease_token = CASE WHEN p_next_status = 'submitted' THEN job.lease_token ELSE NULL END,
    lease_expires_at = CASE WHEN p_next_status = 'submitted' THEN job.lease_expires_at ELSE NULL END,
    updated_at = pg_catalog.now()
  WHERE job.id = p_job_id
  RETURNING job.*;
END;
$$;

CREATE OR REPLACE FUNCTION public.request_video_generation_cancellation(p_job_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
BEGIN
  IF v_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication is required';
  END IF;
  SELECT profile.role INTO v_role
  FROM public.profiles AS profile
  WHERE profile.id = v_user_id AND profile.is_active;
  IF NOT FOUND OR v_role NOT IN ('admin'::public.profile_role, 'operator'::public.profile_role) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'An active profile is required';
  END IF;
  UPDATE public.generation_jobs AS job
  SET cancel_requested_at = pg_catalog.now(), updated_at = pg_catalog.now()
  WHERE job.id = p_job_id
    AND ((job.provider = 'local_mock' AND job.model IN ('mock-video-standard', 'mock-video-studio'))
      OR (job.provider = 'higgsfield' AND job.model = 'higgsfield-kling-25-pro-i2v'))
    AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND (job.user_id = v_user_id OR v_role = 'admin'::public.profile_role);
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.create_video_generation_job(
  p_project_id uuid,
  p_model text,
  p_prompt text,
  p_settings jsonb,
  p_idempotency_key text
)
RETURNS SETOF public.generation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_source_job_id uuid;
  v_source_index integer;
  v_source public.generation_jobs%ROWTYPE;
  v_existing public.generation_jobs%ROWTYPE;
  v_source_image jsonb;
  v_provider text;
  v_is_kling boolean;
BEGIN
  IF v_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication is required';
  END IF;
  SELECT profile.role INTO v_role
  FROM public.profiles AS profile
  WHERE profile.id = v_user_id AND profile.is_active;
  IF NOT FOUND OR v_role NOT IN ('admin'::public.profile_role, 'operator'::public.profile_role) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'An active profile is required';
  END IF;
  v_is_kling := p_model = 'higgsfield-kling-25-pro-i2v';
  v_provider := CASE WHEN v_is_kling THEN 'higgsfield' ELSE 'local_mock' END;

  IF p_model IS NULL OR p_model NOT IN ('mock-video-standard', 'mock-video-studio', 'higgsfield-kling-25-pro-i2v')
    OR p_prompt IS NULL
    OR pg_catalog.char_length(pg_catalog.btrim(p_prompt)) NOT BETWEEN 1 AND 4000
    OR p_idempotency_key IS NULL
    OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$'
    OR p_settings IS NULL
    OR pg_catalog.jsonb_typeof(p_settings) <> 'object'
    OR pg_catalog.jsonb_typeof(p_settings -> 'sourceAsset') <> 'object'
    OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings -> 'sourceAsset')) <> 2
    OR pg_catalog.jsonb_typeof(p_settings #> '{sourceAsset,jobId}') <> 'string'
    OR pg_catalog.jsonb_typeof(p_settings #> '{sourceAsset,outputIndex}') <> 'number'
    OR p_settings ->> 'duration' IS NULL
    OR (NOT v_is_kling AND p_settings ->> 'duration' NOT IN ('5s', '8s', '10s', '12s'))
    OR (v_is_kling AND p_settings ->> 'duration' NOT IN ('5', '10'))
    OR (NOT v_is_kling AND (p_settings ->> 'aspectRatio' IS NULL OR p_settings ->> 'aspectRatio' NOT IN ('16:9', '9:16', '1:1')))
    OR (NOT v_is_kling AND (p_settings ->> 'resolution' IS NULL OR p_settings ->> 'resolution' NOT IN ('720p', '1080p')))
    OR (v_is_kling AND (pg_catalog.jsonb_typeof(p_settings -> 'duration') <> 'number'
      OR pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
      OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'))
    OR (v_is_kling AND p_settings ->> 'negative_prompt' IS NOT NULL AND pg_catalog.char_length(p_settings ->> 'negative_prompt') > 2000) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid mock video job request';
  END IF;

  IF (NOT v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 4 AND 5
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'aspectRatio', 'resolution', 'motionOption'))
    OR (p_settings ? 'motionOption' AND (pg_catalog.jsonb_typeof(p_settings -> 'motionOption') <> 'string'
      OR pg_catalog.char_length(p_settings ->> 'motionOption') > 64))))
    OR (v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 3 AND 4
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale', 'negative_prompt'))
    OR (p_settings ? 'negative_prompt' AND pg_catalog.jsonb_typeof(p_settings -> 'negative_prompt') <> 'string'))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Unsupported video settings';
  END IF;

  v_source_job_id := (p_settings #>> '{sourceAsset,jobId}')::uuid;
  v_source_index := (p_settings #>> '{sourceAsset,outputIndex}')::integer;
  IF v_source_index NOT BETWEEN 1 AND 4 THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid source asset index';
  END IF;
  SELECT job.* INTO v_source
  FROM public.generation_jobs AS job
  WHERE job.id = v_source_job_id AND job.user_id = v_user_id
    AND job.status = 'completed'::public.generation_job_status;
  IF NOT FOUND
    OR pg_catalog.jsonb_typeof(v_source.result_metadata -> 'images') <> 'array'
    OR pg_catalog.jsonb_array_length(v_source.result_metadata -> 'images') < v_source_index THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
  END IF;
  v_source_image := v_source.result_metadata -> 'images' -> (v_source_index - 1);
  IF v_source_image ->> 'path' IS NULL
    OR v_source_image ->> 'path' !~ ('^' || v_user_id::text || '/' || v_source_job_id::text || '/[1-4]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](png|jpg)$')
    OR v_source_image ->> 'mimeType' IS NULL
    OR v_source_image ->> 'mimeType' NOT IN ('image/png', 'image/jpeg')
    OR v_source_image ->> 'bytes' IS NULL
    OR (v_source_image ->> 'bytes') !~ '^[1-9][0-9]*$'
    OR (v_source_image ->> 'bytes')::integer NOT BETWEEN 1 AND 26214400 THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
  END IF;

  IF p_project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects AS project
    WHERE project.id = p_project_id AND project.status = 'active'::public.project_status
      AND (project.owner_id = v_user_id OR v_role = 'admin'::public.profile_role)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The project is unavailable';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key, 0)
  );

  SELECT job.* INTO v_existing
  FROM public.generation_jobs AS job
  WHERE job.user_id = v_user_id AND job.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.provider <> v_provider OR v_existing.model <> p_model
      OR v_existing.project_id IS DISTINCT FROM p_project_id
      OR v_existing.prompt <> p_prompt
      OR v_existing.settings IS DISTINCT FROM p_settings THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Idempotency key was used for another request';
    END IF;
    RETURN NEXT v_existing;
    RETURN;
  END IF;

  RETURN QUERY
  INSERT INTO public.generation_jobs (
    user_id, project_id, provider, model, prompt, settings, idempotency_key
  ) VALUES (
    v_user_id, p_project_id, v_provider, p_model, pg_catalog.btrim(p_prompt), p_settings, p_idempotency_key
  ) RETURNING *;
END;
$$;
ALTER FUNCTION public.claim_video_generation_job(integer, uuid) OWNER TO postgres;
ALTER FUNCTION public.advance_video_generation_job(uuid, uuid, text, text, jsonb, text, integer) OWNER TO postgres;
ALTER FUNCTION public.request_video_generation_cancellation(uuid) OWNER TO postgres;
ALTER FUNCTION public.create_video_generation_job(uuid, text, text, jsonb, text) OWNER TO postgres;
REVOKE ALL ON FUNCTION public.claim_video_generation_job(integer, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.advance_video_generation_job(uuid, uuid, text, text, jsonb, text, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.request_video_generation_cancellation(uuid) FROM PUBLIC, anon, service_role;
REVOKE ALL ON FUNCTION public.create_video_generation_job(uuid, text, text, jsonb, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.claim_video_generation_job(integer, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.advance_video_generation_job(uuid, uuid, text, text, jsonb, text, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.request_video_generation_cancellation(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_video_generation_job(uuid, text, text, jsonb, text) TO authenticated;

COMMENT ON FUNCTION public.claim_video_generation_job(integer, uuid) IS
  'Claims only active mock video and explicitly registered Higgsfield Kling Pro jobs; service-role only.';
COMMENT ON FUNCTION public.advance_video_generation_job(uuid, uuid, text, text, jsonb, text, integer) IS
  'Leased provider transitions with output metadata verified against private Storage before completion.';

COMMIT;
