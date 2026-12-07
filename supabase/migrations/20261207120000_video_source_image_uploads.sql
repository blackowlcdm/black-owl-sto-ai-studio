-- Allow authenticated I2V requests to use a validated, owner-scoped private image upload.
-- Existing Generation History source validation and RPC grants remain unchanged.
BEGIN;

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
  v_source_upload storage.objects%ROWTYPE;
  v_source_upload_count integer;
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
    OR p_prompt IS NULL OR pg_catalog.char_length(pg_catalog.btrim(p_prompt)) NOT BETWEEN 1 AND 4000
    OR p_idempotency_key IS NULL OR p_idempotency_key !~ '^[A-Za-z0-9._:-]{8,128}$'
    OR p_settings IS NULL OR pg_catalog.jsonb_typeof(p_settings) <> 'object'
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
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid video job request';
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
      OR CASE WHEN (v_source_upload.metadata ->> 'size') ~ '^[1-9][0-9]{0,7}$'
        THEN (v_source_upload.metadata ->> 'size')::bigint NOT BETWEEN 1 AND 26214400
        ELSE true END THEN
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
$$;

COMMIT;
