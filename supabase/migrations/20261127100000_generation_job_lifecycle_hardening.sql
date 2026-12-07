-- Lifecycle and result fields must only be changed by the trusted server route.
REVOKE UPDATE (
  status,
  error_message,
  provider_job_id,
  result_metadata,
  completed_at
)
ON TABLE public.generation_jobs
FROM authenticated;

DROP POLICY generation_jobs_update_active_user
  ON public.generation_jobs;

CREATE FUNCTION public.transition_generation_job(
  p_job_id uuid,
  p_actor_id uuid,
  p_next_status text,
  p_error_message text DEFAULT NULL,
  p_provider_job_id text DEFAULT NULL,
  p_result_metadata jsonb DEFAULT '{}'::jsonb
)
RETURNS SETOF public.generation_jobs
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_role public.profile_role;
  v_job public.generation_jobs%ROWTYPE;
  v_image jsonb;
  v_path text;
  v_mime_type text;
  v_image_count integer;
BEGIN
  IF pg_catalog.current_setting('request.jwt.claim.role', true)
      IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Generation job transitions require the trusted server role';
  END IF;

  IF p_actor_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An authenticated active profile is required';
  END IF;

  SELECT profile.role
  INTO v_actor_role
  FROM public.profiles AS profile
  WHERE profile.id = p_actor_id
    AND profile.is_active;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'An authenticated active profile is required';
  END IF;

  SELECT job.*
  INTO v_job
  FROM public.generation_jobs AS job
  WHERE job.id = p_job_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002',
      MESSAGE = 'Generation job not found';
  END IF;

  IF v_job.user_id <> p_actor_id
      AND v_actor_role <> 'admin'::public.profile_role THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'The active profile cannot transition this generation job';
  END IF;

  IF p_next_status = 'processing' THEN
    IF v_job.status <> 'queued'
        OR p_error_message IS NOT NULL
        OR p_provider_job_id IS NOT NULL
        OR p_result_metadata IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Invalid transition to processing';
    END IF;
  ELSIF p_next_status = 'failed' THEN
    IF v_job.status NOT IN (
        'queued'::public.generation_job_status,
        'processing'::public.generation_job_status
      )
        OR p_error_message IS NULL
        OR pg_catalog.char_length(pg_catalog.btrim(p_error_message)) NOT BETWEEN 1 AND 2000
        OR p_provider_job_id IS NOT NULL
        OR p_result_metadata IS DISTINCT FROM '{}'::jsonb THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Invalid transition to failed';
    END IF;
  ELSIF p_next_status = 'completed' THEN
    IF v_job.status <> 'processing'
        OR p_error_message IS NOT NULL
        OR (p_provider_job_id IS NOT NULL
            AND pg_catalog.char_length(p_provider_job_id) > 512)
        OR p_result_metadata IS NULL
        OR pg_catalog.jsonb_typeof(p_result_metadata) <> 'object'
        OR (
          SELECT pg_catalog.count(*)
          FROM pg_catalog.jsonb_object_keys(p_result_metadata)
        ) <> 2
        OR pg_catalog.jsonb_typeof(p_result_metadata -> 'images') <> 'array'
        OR pg_catalog.jsonb_typeof(p_result_metadata -> 'providerResponseIds') <> 'array' THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Invalid completion metadata or transition';
    END IF;

    v_image_count := pg_catalog.jsonb_array_length(p_result_metadata -> 'images');
    IF v_image_count < 1 OR v_image_count > 4 THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Completion must contain between one and four images';
    END IF;

    FOR v_image IN
      SELECT element.value
      FROM pg_catalog.jsonb_array_elements(p_result_metadata -> 'images') AS element(value)
    LOOP
      IF pg_catalog.jsonb_typeof(v_image) <> 'object'
          OR (
            SELECT pg_catalog.count(*)
            FROM pg_catalog.jsonb_object_keys(v_image)
          ) <> 3
          OR pg_catalog.jsonb_typeof(v_image -> 'path') <> 'string'
          OR pg_catalog.jsonb_typeof(v_image -> 'mimeType') <> 'string'
          OR pg_catalog.jsonb_typeof(v_image -> 'bytes') <> 'number'
          OR (v_image ->> 'bytes') !~ '^[1-9][0-9]*$' THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
          MESSAGE = 'Invalid generated image metadata';
      END IF;

      v_path := v_image ->> 'path';
      v_mime_type := v_image ->> 'mimeType';

      IF v_path !~ (
          '^' || v_job.user_id::text || '/' || v_job.id::text ||
          '/[1-4]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(png|jpg)$'
        )
          OR NOT (
            (v_mime_type = 'image/png' AND v_path ~ '\.png$')
            OR (v_mime_type = 'image/jpeg' AND v_path ~ '\.jpg$')
          ) THEN
        RAISE EXCEPTION USING ERRCODE = '23514',
          MESSAGE = 'Generated image path must belong to this job';
      END IF;
    END LOOP;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_array_elements(p_result_metadata -> 'providerResponseIds') AS response(value)
      WHERE pg_catalog.jsonb_typeof(response.value) <> 'string'
    ) THEN
      RAISE EXCEPTION USING ERRCODE = '23514',
        MESSAGE = 'Invalid provider response identifiers';
    END IF;
  ELSE
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'Unsupported generation job transition';
  END IF;

  RETURN QUERY
  UPDATE public.generation_jobs AS job
  SET status = p_next_status::public.generation_job_status,
      error_message = p_error_message,
      provider_job_id = p_provider_job_id,
      result_metadata = CASE
        WHEN p_next_status = 'completed' THEN p_result_metadata
        ELSE '{}'::jsonb
      END,
      completed_at = CASE
        WHEN p_next_status IN ('completed', 'failed') THEN pg_catalog.now()
        ELSE NULL
      END
  WHERE job.id = p_job_id
  RETURNING job.*;
END;
$$;

REVOKE ALL ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE public.generation_job_status TO service_role;
GRANT EXECUTE ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) TO service_role;

-- Do not allow a browser caller to upload or delete objects merely by observing
-- a job in processing state. Server-side service_role access bypasses these
-- user policies and is used only by the generation endpoint for its known paths.
DROP POLICY generation_results_insert_processing_owner
  ON storage.objects;
DROP POLICY generation_results_delete_processing_owner
  ON storage.objects;

CREATE POLICY generation_results_server_only_insert
ON storage.objects
AS RESTRICTIVE
FOR INSERT
TO anon, authenticated
WITH CHECK (bucket_id <> 'generation-results');

CREATE POLICY generation_results_server_only_delete
ON storage.objects
AS RESTRICTIVE
FOR DELETE
TO anon, authenticated
USING (bucket_id <> 'generation-results');

CREATE POLICY generation_results_completed_read_guard
ON storage.objects
AS RESTRICTIVE
FOR SELECT
TO authenticated
USING (
  bucket_id <> 'generation-results'
  OR EXISTS (
    SELECT 1
    FROM public.generation_jobs AS job
    WHERE job.id::text = (storage.foldername(name))[2]
      AND job.user_id::text = (storage.foldername(name))[1]
      AND job.status = 'completed'::public.generation_job_status
  )
);

CREATE POLICY generation_results_no_anon_read
ON storage.objects
AS RESTRICTIVE
FOR SELECT
TO anon
USING (bucket_id <> 'generation-results');

CREATE POLICY generation_results_server_only_update
ON storage.objects
AS RESTRICTIVE
FOR UPDATE
TO anon, authenticated
USING (bucket_id <> 'generation-results')
WITH CHECK (bucket_id <> 'generation-results');

COMMENT ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) IS
  'Service-role-only generation job lifecycle transition. The server must verify the actor session first; the function validates the active profile, job ownership or Admin role, state transition, and completed image metadata.';
