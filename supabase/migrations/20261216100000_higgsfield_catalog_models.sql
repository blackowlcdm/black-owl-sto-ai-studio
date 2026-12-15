-- Generalize Higgsfield video jobs from a fixed model list to the server-side
-- model catalog (src/lib/generation/providers/higgsfield-i2v-catalog.ts).
--
-- The database now accepts any well-formed higgsfield-* model id and any
-- api.higgsfield.ai endpoint path, and checks Higgsfield settings for shape
-- only. Model, endpoint, and per-field validation is enforced by the server:
-- when a job is created and again before every provider submission, where the
-- stored request must equal the request rebuilt from the catalog.
--
-- Function bodies are full definitions taken from the migrated database with
-- only the model/URL checks changed; CREATE OR REPLACE keeps owners and grants.

ALTER TABLE public.generation_jobs
  DROP CONSTRAINT generation_jobs_model_check,
  DROP CONSTRAINT generation_jobs_higgsfield_pair_check;

ALTER TABLE public.generation_jobs
  ADD CONSTRAINT generation_jobs_model_check CHECK (
    model IN ('gemini-3.1-flash-image', 'gemini-3-pro-image', 'mock-video-standard', 'mock-video-studio')
    OR (pg_catalog.char_length(model) <= 64 AND model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$')
  ),
  ADD CONSTRAINT generation_jobs_higgsfield_pair_check CHECK (
    (provider = 'higgsfield') = (model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$')
  );

ALTER TABLE public.higgsfield_submission_payloads
  DROP CONSTRAINT higgsfield_submission_payloads_request_url_check;

ALTER TABLE public.higgsfield_submission_payloads
  ADD CONSTRAINT higgsfield_submission_payloads_request_url_check CHECK (
    pg_catalog.char_length(request_url) <= 4096
    AND request_url ~ '^https://api[.]higgsfield[.]ai/[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*){0,7}([?]hf_webhook=https%3A%2F%2F[^[:space:]]+)?$'
  );

CREATE OR REPLACE FUNCTION public.create_video_generation_job(p_project_id uuid, p_model text, p_prompt text, p_settings jsonb, p_idempotency_key text)
 RETURNS SETOF generation_jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
  v_role public.profile_role;
  v_source_job_id uuid;
  v_source_index integer;
  v_source public.generation_jobs%ROWTYPE;
  v_existing public.generation_jobs%ROWTYPE;
  v_source_image jsonb;
  v_source_upload storage.objects%ROWTYPE;
  v_source_upload_count integer;
  v_provider text;
  v_is_higgsfield boolean;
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
  v_is_higgsfield := p_model IS NOT NULL AND pg_catalog.char_length(p_model) <= 64
    AND p_model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$';
  v_provider := CASE WHEN v_is_higgsfield THEN 'higgsfield' ELSE 'local_mock' END;

  -- Higgsfield settings are checked here only for shape. The server validates
  -- them against its model catalog when creating the job and again before every
  -- provider submission, so an unsupported value is never sent to Higgsfield.
  IF p_model IS NULL OR (NOT v_is_higgsfield AND p_model NOT IN ('mock-video-standard', 'mock-video-studio'))
    OR p_prompt IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_prompt)) NOT BETWEEN 1 AND 4000
    OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$'
    OR p_settings IS NULL OR pg_catalog.jsonb_typeof(p_settings) <> 'object'
    OR pg_catalog.jsonb_typeof(p_settings -> 'sourceAsset') <> 'object'
    OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings -> 'sourceAsset')) <> 2
    OR pg_catalog.jsonb_typeof(p_settings #> '{sourceAsset,jobId}') <> 'string'
    OR pg_catalog.jsonb_typeof(p_settings #> '{sourceAsset,outputIndex}') <> 'number'
    OR (NOT v_is_higgsfield AND (p_settings ->> 'duration' IS NULL
      OR p_settings ->> 'duration' NOT IN ('5s', '8s', '10s', '12s')))
    OR (NOT v_is_higgsfield AND (p_settings ->> 'aspectRatio' IS NULL OR p_settings ->> 'aspectRatio' NOT IN ('16:9', '9:16', '1:1')))
    OR (NOT v_is_higgsfield AND (p_settings ->> 'resolution' IS NULL OR p_settings ->> 'resolution' NOT IN ('720p', '1080p'))) THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video job request';
  END IF;

  IF (NOT v_is_higgsfield AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 4 AND 5
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'aspectRatio', 'resolution', 'motionOption'))
    OR (p_settings ? 'motionOption' AND (pg_catalog.jsonb_typeof(p_settings -> 'motionOption') <> 'string'
      OR pg_catalog.char_length(p_settings ->> 'motionOption') > 64))))
    OR (v_is_higgsfield AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 1 AND 16
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_each(p_settings) AS setting(name, value)
        WHERE setting.name <> 'sourceAsset' AND (
          setting.name !~ '^[a-z][a-z0-9_]{0,31}$'
          OR pg_catalog.jsonb_typeof(setting.value) NOT IN ('string', 'number', 'boolean')
          OR (pg_catalog.jsonb_typeof(setting.value) = 'string'
            AND pg_catalog.char_length(setting.value #>> '{}') > 2000)
          OR (pg_catalog.jsonb_typeof(setting.value) = 'number'
            AND pg_catalog.abs((setting.value #>> '{}')::numeric) > 4294967295))))) THEN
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
  IF FOUND THEN
    IF pg_catalog.jsonb_typeof(v_source.result_metadata -> 'images') <> 'array'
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
  ELSE
    IF v_source_index <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
    END IF;
    SELECT pg_catalog.count(*) INTO v_source_upload_count
    FROM storage.objects AS stored_object
    WHERE stored_object.bucket_id = 'generation-results'
      AND stored_object.name IN (
        v_user_id::text || '/' || v_source_job_id::text || '/1-' || v_source_job_id::text || '.png',
        v_user_id::text || '/' || v_source_job_id::text || '/1-' || v_source_job_id::text || '.jpg'
      )
      AND stored_object.metadata ->> 'mimetype' IN ('image/png', 'image/jpeg')
      AND CASE WHEN (stored_object.metadata ->> 'size') ~ '^[1-9][0-9]{0,7}$'
        THEN (stored_object.metadata ->> 'size')::bigint BETWEEN 1 AND 26214400
        ELSE false END
      AND ((stored_object.metadata ->> 'mimetype' = 'image/png' AND stored_object.name ~ '[.]png$')
        OR (stored_object.metadata ->> 'mimetype' = 'image/jpeg' AND stored_object.name ~ '[.]jpg$'));
    IF v_source_upload_count <> 1 THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
    END IF;
    SELECT stored_object.* INTO v_source_upload
    FROM storage.objects AS stored_object
    WHERE stored_object.bucket_id = 'generation-results'
      AND stored_object.name IN (
        v_user_id::text || '/' || v_source_job_id::text || '/1-' || v_source_job_id::text || '.png',
        v_user_id::text || '/' || v_source_job_id::text || '/1-' || v_source_job_id::text || '.jpg'
      )
    LIMIT 1;
    IF NOT FOUND
      OR v_source_upload.metadata ->> 'mimetype' NOT IN ('image/png', 'image/jpeg')
      OR (v_source_upload.metadata ->> 'mimetype' = 'image/png' AND v_source_upload.name !~ '[.]png$')
      OR (v_source_upload.metadata ->> 'mimetype' = 'image/jpeg' AND v_source_upload.name !~ '[.]jpg$')
      OR (CASE WHEN (v_source_upload.metadata ->> 'size') ~ '^[1-9][0-9]{0,7}$'
        THEN (v_source_upload.metadata ->> 'size')::bigint NOT BETWEEN 1 AND 26214400
        ELSE true END) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
    END IF;
  END IF;

  IF p_project_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM public.projects AS project
    WHERE project.id = p_project_id AND project.status = 'active'::public.project_status
      AND (project.owner_id = v_user_id OR v_role = 'admin'::public.profile_role)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The project is unavailable';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_user_id::text || ':' || p_idempotency_key, 0));
  SELECT job.* INTO v_existing FROM public.generation_jobs AS job
  WHERE job.user_id = v_user_id AND job.idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.provider <> v_provider OR v_existing.model <> p_model
      OR v_existing.project_id IS DISTINCT FROM p_project_id OR v_existing.prompt <> p_prompt
      OR v_existing.settings IS DISTINCT FROM p_settings THEN
      RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'Idempotency key was used for another request';
    END IF;
    RETURN NEXT v_existing;
    RETURN;
  END IF;

  RETURN QUERY INSERT INTO public.generation_jobs (
    user_id, project_id, provider, model, prompt, settings, idempotency_key
  ) VALUES (
    v_user_id, p_project_id, v_provider, p_model, pg_catalog.btrim(p_prompt), p_settings, p_idempotency_key
  ) RETURNING *;
END;
$function$;

CREATE OR REPLACE FUNCTION public.advance_video_generation_job(p_job_id uuid, p_lease_token uuid, p_next_status text, p_provider_request_id text DEFAULT NULL::text, p_result_metadata jsonb DEFAULT '{}'::jsonb, p_error_message text DEFAULT NULL::text, p_retry_delay_seconds integer DEFAULT NULL::integer)
 RETURNS SETOF generation_jobs
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      OR (job.provider = 'higgsfield' AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'))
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
$function$;

CREATE OR REPLACE FUNCTION public.request_video_generation_cancellation(p_job_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
      OR (job.provider = 'higgsfield' AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'))
    AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND (job.user_id = v_user_id OR v_role = 'admin'::public.profile_role);
  IF NOT FOUND THEN RETURN false; END IF;
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_higgsfield_provider_metadata(p_job_id uuid, p_lease_token uuid, p_correlation_id text DEFAULT NULL::text, p_expires_at timestamp with time zone DEFAULT NULL::timestamp with time zone)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.resolve_video_generation_cancellation_race(p_job_id uuid, p_lease_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.cancel_requested_at IS NOT NULL
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.settle_higgsfield_cancellation(p_job_id uuid, p_lease_token uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'
    AND job.status IN ('processing'::public.generation_job_status, 'submitted'::public.generation_job_status)
    AND job.lease_token = p_lease_token
    AND job.lease_expires_at > pg_catalog.now();
  RETURN FOUND;
END;
$function$;

CREATE OR REPLACE FUNCTION public.record_higgsfield_webhook_event(p_webhook_id text, p_request_id uuid, p_status text, p_expires_at timestamp with time zone, p_payload_sha256 text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'
    AND job.provider_job_id = p_request_id::text
    AND job.status IN ('queued'::public.generation_job_status, 'processing'::public.generation_job_status, 'submitted'::public.generation_job_status);
  RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.store_higgsfield_submission_payload(p_job_id uuid, p_lease_token uuid, p_idempotency_key text, p_request_url text, p_request_body text, p_source_url_expires_at timestamp with time zone)
 RETURNS TABLE(request_url text, request_body text, source_url_expires_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
    AND job.model ~ '^higgsfield-[a-z0-9]+(-[a-z0-9]+)*$'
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
      OR p_request_url !~ '^https://api[.]higgsfield[.]ai/[a-z0-9][a-z0-9._-]*(/[a-z0-9][a-z0-9._-]*){0,7}([?]hf_webhook=https%3A%2F%2F[^[:space:]]+)?$'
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
$function$;
