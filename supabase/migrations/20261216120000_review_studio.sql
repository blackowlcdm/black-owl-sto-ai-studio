-- Review Studio: a team-wide list of completed Higgsfield videos.
--
-- 1. generation_jobs gains two write-once context columns: the Higgsfield cost
--    estimate (USD) taken when the job was created, and the approximate
--    request location (city, region, country from the hosting platform's IP
--    geolocation). Only the trusted server (service_role) can set them, through
--    record_video_job_context; users cannot write them.
-- 2. list_review_videos lets every active profile read completed Higgsfield
--    videos from the whole team without widening generation_jobs row-level
--    security, which still limits direct reads to a user's own jobs.

ALTER TABLE public.generation_jobs
  ADD COLUMN estimated_cost_usd numeric(12, 6)
    CONSTRAINT generation_jobs_estimated_cost_usd_check
    CHECK (estimated_cost_usd IS NULL OR estimated_cost_usd BETWEEN 0 AND 999999),
  ADD COLUMN request_location text
    CONSTRAINT generation_jobs_request_location_check
    CHECK (request_location IS NULL OR (
      pg_catalog.char_length(request_location) BETWEEN 1 AND 120
      AND request_location !~ '[[:cntrl:]]'
    ));

CREATE OR REPLACE FUNCTION public.record_video_job_context(
  p_job_id uuid,
  p_estimated_cost_usd numeric DEFAULT NULL,
  p_request_location text DEFAULT NULL
)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Video job context requires the trusted server role';
  END IF;
  IF p_job_id IS NULL
      OR (p_estimated_cost_usd IS NOT NULL AND p_estimated_cost_usd NOT BETWEEN 0 AND 999999)
      OR (p_request_location IS NOT NULL AND (
        pg_catalog.char_length(p_request_location) NOT BETWEEN 1 AND 120
        OR p_request_location ~ '[[:cntrl:]]')) THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid video job context';
  END IF;
  -- Each value is write-once: a later call cannot overwrite what was recorded.
  UPDATE public.generation_jobs AS job
  SET estimated_cost_usd = COALESCE(job.estimated_cost_usd, p_estimated_cost_usd),
      request_location = COALESCE(job.request_location, p_request_location)
  WHERE job.id = p_job_id AND job.provider = 'higgsfield';
  RETURN FOUND;
END;
$function$;

REVOKE ALL ON FUNCTION public.record_video_job_context(uuid, numeric, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_video_job_context(uuid, numeric, text) TO service_role;

CREATE OR REPLACE FUNCTION public.list_review_videos(
  p_job_id uuid DEFAULT NULL,
  p_owner_id uuid DEFAULT NULL,
  p_project_id uuid DEFAULT NULL,
  p_model text DEFAULT NULL,
  p_from timestamptz DEFAULT NULL,
  p_to timestamptz DEFAULT NULL,
  p_limit integer DEFAULT 24,
  p_offset integer DEFAULT 0
)
 RETURNS TABLE(
  id uuid,
  user_id uuid,
  owner_name text,
  project_id uuid,
  project_name text,
  model text,
  prompt text,
  video jsonb,
  estimated_cost_usd numeric,
  request_location text,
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

  RETURN QUERY
  SELECT job.id, job.user_id, owner.display_name, job.project_id, project.name,
    job.model, job.prompt, job.result_metadata -> 'video',
    job.estimated_cost_usd, job.request_location, job.created_at, job.completed_at,
    pg_catalog.count(*) OVER ()
  FROM public.generation_jobs AS job
  LEFT JOIN public.profiles AS owner ON owner.id = job.user_id
  LEFT JOIN public.projects AS project ON project.id = job.project_id
  WHERE job.provider = 'higgsfield'
    AND job.status = 'completed'::public.generation_job_status
    AND pg_catalog.jsonb_typeof(job.result_metadata -> 'video') = 'object'
    AND (p_job_id IS NULL OR job.id = p_job_id)
    AND (p_owner_id IS NULL OR job.user_id = p_owner_id)
    AND (p_project_id IS NULL OR job.project_id = p_project_id)
    AND (p_model IS NULL OR job.model = p_model)
    AND (p_from IS NULL OR job.completed_at >= p_from)
    AND (p_to IS NULL OR job.completed_at < p_to)
  ORDER BY job.completed_at DESC NULLS LAST, job.id DESC
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 24), 1), 48)
  OFFSET LEAST(GREATEST(COALESCE(p_offset, 0), 0), 100000);
END;
$function$;

REVOKE ALL ON FUNCTION public.list_review_videos(uuid, uuid, uuid, text, timestamptz, timestamptz, integer, integer) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_review_videos(uuid, uuid, uuid, text, timestamptz, timestamptz, integer, integer) TO authenticated;

-- Filter choices for Review Studio: people, projects, and models that have at
-- least one completed Higgsfield video.
CREATE OR REPLACE FUNCTION public.list_review_video_filters()
 RETURNS TABLE(kind text, value text, label text)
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

  RETURN QUERY
  WITH videos AS (
    SELECT job.user_id, job.project_id, job.model
    FROM public.generation_jobs AS job
    WHERE job.provider = 'higgsfield'
      AND job.status = 'completed'::public.generation_job_status
      AND pg_catalog.jsonb_typeof(job.result_metadata -> 'video') = 'object'
  )
  SELECT DISTINCT 'owner'::text, videos.user_id::text, owner.display_name
  FROM videos LEFT JOIN public.profiles AS owner ON owner.id = videos.user_id
  UNION
  SELECT DISTINCT 'project'::text, videos.project_id::text, project.name
  FROM videos JOIN public.projects AS project ON project.id = videos.project_id
  UNION
  SELECT DISTINCT 'model'::text, videos.model, NULL::text
  FROM videos;
END;
$function$;

REVOKE ALL ON FUNCTION public.list_review_video_filters() FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.list_review_video_filters() TO authenticated;
