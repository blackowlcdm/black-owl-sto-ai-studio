-- Optional end (last) frame for Higgsfield first-to-last-frame video.
--
-- The source-image ownership checks move unchanged into an internal helper so
-- create_video_generation_job can apply the same checks to an optional
-- settings.endAsset {jobId, outputIndex}. Only Higgsfield jobs may carry an end
-- frame; the server checks the model supports it before calling this RPC and
-- again before every provider submission.

CREATE OR REPLACE FUNCTION public.video_source_asset_is_available(p_user_id uuid, p_job_id uuid, p_index integer)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
DECLARE
  v_source public.generation_jobs%ROWTYPE;
  v_source_image jsonb;
  v_source_upload storage.objects%ROWTYPE;
  v_source_upload_count integer;
BEGIN
  IF p_user_id IS NULL OR p_job_id IS NULL OR p_index IS NULL OR p_index NOT BETWEEN 1 AND 4 THEN
    RETURN false;
  END IF;
  SELECT job.* INTO v_source
  FROM public.generation_jobs AS job
  WHERE job.id = p_job_id AND job.user_id = p_user_id
    AND job.status = 'completed'::public.generation_job_status;
  IF FOUND THEN
    IF pg_catalog.jsonb_typeof(v_source.result_metadata -> 'images') <> 'array'
      OR pg_catalog.jsonb_array_length(v_source.result_metadata -> 'images') < p_index THEN
      RETURN false;
    END IF;
    v_source_image := v_source.result_metadata -> 'images' -> (p_index - 1);
    IF v_source_image ->> 'path' IS NULL
      OR v_source_image ->> 'path' !~ ('^' || p_user_id::text || '/' || p_job_id::text || '/[1-4]-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}[.](png|jpg)$')
      OR v_source_image ->> 'mimeType' IS NULL
      OR v_source_image ->> 'mimeType' NOT IN ('image/png', 'image/jpeg')
      OR v_source_image ->> 'bytes' IS NULL
      OR (v_source_image ->> 'bytes') !~ '^[1-9][0-9]*$'
      OR (v_source_image ->> 'bytes')::integer NOT BETWEEN 1 AND 26214400 THEN
      RETURN false;
    END IF;
  ELSE
    IF p_index <> 1 THEN
      RETURN false;
    END IF;
    SELECT pg_catalog.count(*) INTO v_source_upload_count
    FROM storage.objects AS stored_object
    WHERE stored_object.bucket_id = 'generation-results'
      AND stored_object.name IN (
        p_user_id::text || '/' || p_job_id::text || '/1-' || p_job_id::text || '.png',
        p_user_id::text || '/' || p_job_id::text || '/1-' || p_job_id::text || '.jpg'
      )
      AND stored_object.metadata ->> 'mimetype' IN ('image/png', 'image/jpeg')
      AND CASE WHEN (stored_object.metadata ->> 'size') ~ '^[1-9][0-9]{0,7}$'
        THEN (stored_object.metadata ->> 'size')::bigint BETWEEN 1 AND 26214400
        ELSE false END
      AND ((stored_object.metadata ->> 'mimetype' = 'image/png' AND stored_object.name ~ '[.]png$')
        OR (stored_object.metadata ->> 'mimetype' = 'image/jpeg' AND stored_object.name ~ '[.]jpg$'));
    IF v_source_upload_count <> 1 THEN
      RETURN false;
    END IF;
    SELECT stored_object.* INTO v_source_upload
    FROM storage.objects AS stored_object
    WHERE stored_object.bucket_id = 'generation-results'
      AND stored_object.name IN (
        p_user_id::text || '/' || p_job_id::text || '/1-' || p_job_id::text || '.png',
        p_user_id::text || '/' || p_job_id::text || '/1-' || p_job_id::text || '.jpg'
      )
    LIMIT 1;
    IF NOT FOUND
      OR v_source_upload.metadata ->> 'mimetype' NOT IN ('image/png', 'image/jpeg')
      OR (v_source_upload.metadata ->> 'mimetype' = 'image/png' AND v_source_upload.name !~ '[.]png$')
      OR (v_source_upload.metadata ->> 'mimetype' = 'image/jpeg' AND v_source_upload.name !~ '[.]jpg$')
      OR (CASE WHEN (v_source_upload.metadata ->> 'size') ~ '^[1-9][0-9]{0,7}$'
        THEN (v_source_upload.metadata ->> 'size')::bigint NOT BETWEEN 1 AND 26214400
        ELSE true END) THEN
      RETURN false;
    END IF;
  END IF;

  RETURN true;
END;
$function$;

REVOKE ALL ON FUNCTION public.video_source_asset_is_available(uuid, uuid, integer) FROM PUBLIC, anon, authenticated, service_role;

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
  v_existing public.generation_jobs%ROWTYPE;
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
        WHERE setting.name NOT IN ('sourceAsset', 'endAsset') AND (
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
  IF NOT public.video_source_asset_is_available(v_user_id, v_source_job_id, v_source_index) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The source image is unavailable';
  END IF;

  -- Optional end (last) frame for Higgsfield first-to-last-frame models. The
  -- server checks the model supports it; here it must be an owned image.
  IF p_settings ? 'endAsset' THEN
    IF NOT v_is_higgsfield
      OR pg_catalog.jsonb_typeof(p_settings -> 'endAsset') <> 'object'
      OR (SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings -> 'endAsset')) <> 2
      OR pg_catalog.jsonb_typeof(p_settings #> '{endAsset,jobId}') IS DISTINCT FROM 'string'
      OR (p_settings #>> '{endAsset,jobId}') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
      OR pg_catalog.jsonb_typeof(p_settings #> '{endAsset,outputIndex}') IS DISTINCT FROM 'number'
      OR (p_settings #>> '{endAsset,outputIndex}') !~ '^[1-4]$' THEN
      RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'Invalid end frame asset';
    END IF;
    IF NOT public.video_source_asset_is_available(v_user_id,
      (p_settings #>> '{endAsset,jobId}')::uuid, (p_settings #>> '{endAsset,outputIndex}')::integer) THEN
      RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'The end frame image is unavailable';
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
