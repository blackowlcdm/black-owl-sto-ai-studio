-- Projects are shared across the workspace: every active member can see every
-- project, generate into any active project, and see every completed result
-- filed under a project. Editing and archiving a project stay limited to its
-- owner and administrators, and generation jobs stay private outside the
-- project results list and Review Studio.

DROP POLICY projects_select_active_user ON public.projects;
CREATE POLICY projects_select_active_user
ON public.projects
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

DROP POLICY generation_jobs_insert_active_user ON public.generation_jobs;
CREATE POLICY generation_jobs_insert_active_user
ON public.generation_jobs
FOR INSERT
TO authenticated
WITH CHECK (
  user_id = (SELECT auth.uid())
  AND status = 'queued'::public.generation_job_status
  AND (
    project_id IS NULL
    OR EXISTS (
      SELECT 1
      FROM public.projects AS project
      WHERE project.id = generation_jobs.project_id
        AND project.status = 'active'::public.project_status
    )
  )
  AND EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND profile.role IN (
        'admin'::public.profile_role,
        'operator'::public.profile_role
      )
  )
);

-- Same as 20261216110000, except any active project may be chosen.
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

-- Completed results filed under one project, for every active member. Results
-- are signed by the trusted server, which accepts only the exact private paths
-- the generation pipeline writes.
CREATE FUNCTION public.list_project_results(
  p_project_id uuid,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0
)
 RETURNS TABLE(
  id uuid,
  user_id uuid,
  owner_name text,
  project_id uuid,
  provider text,
  model text,
  prompt text,
  negative_prompt text,
  settings jsonb,
  status public.generation_job_status,
  error_message text,
  result_metadata jsonb,
  created_at timestamptz,
  completed_at timestamptz,
  total_count bigint
 )
 LANGUAGE plpgsql
 STABLE
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_user_id uuid := auth.uid();
BEGIN
  IF v_user_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication is required';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.profiles AS profile
    WHERE profile.id = v_user_id AND profile.is_active
      AND profile.role IN ('admin'::public.profile_role, 'operator'::public.profile_role)
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'An active profile is required';
  END IF;
  IF p_project_id IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A project is required';
  END IF;

  RETURN QUERY
  SELECT job.id, job.user_id, owner.display_name, job.project_id, job.provider,
    job.model, job.prompt, job.negative_prompt, job.settings, job.status,
    job.error_message, job.result_metadata, job.created_at, job.completed_at,
    pg_catalog.count(*) OVER ()
  FROM public.generation_jobs AS job
  LEFT JOIN public.profiles AS owner ON owner.id = job.user_id
  WHERE job.project_id = p_project_id
    AND job.status = 'completed'::public.generation_job_status
  ORDER BY job.completed_at DESC NULLS LAST, job.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 24), 1), 48)
  OFFSET LEAST(GREATEST(COALESCE(p_offset, 0), 0), 100000);
END;
$function$;

REVOKE ALL ON FUNCTION public.list_project_results(uuid, integer, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_project_results(uuid, integer, integer) TO authenticated;
