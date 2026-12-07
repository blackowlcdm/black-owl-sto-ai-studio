CREATE TYPE public.generation_job_status AS ENUM (
  'queued',
  'processing',
  'completed',
  'failed',
  'cancelled'
);

CREATE TABLE public.generation_jobs (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  project_id uuid REFERENCES public.projects (id) ON DELETE SET NULL,
  provider text NOT NULL CHECK (provider = 'google_gemini'),
  model text NOT NULL,
  prompt text NOT NULL,
  negative_prompt text,
  settings jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_catalog.jsonb_typeof(settings) = 'object'),
  status public.generation_job_status NOT NULL DEFAULT 'queued',
  error_message text,
  provider_job_id text,
  result_metadata jsonb NOT NULL DEFAULT '{}'::jsonb
    CHECK (pg_catalog.jsonb_typeof(result_metadata) = 'object'),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  completed_at timestamptz,
  CONSTRAINT generation_jobs_prompt_length CHECK (
    pg_catalog.char_length(pg_catalog.btrim(prompt)) BETWEEN 1 AND 4000
  ),
  CONSTRAINT generation_jobs_model_check CHECK (
    model IN ('gemini-3.1-flash-image', 'gemini-3-pro-image')
  ),
  CONSTRAINT generation_jobs_negative_prompt_length CHECK (
    negative_prompt IS NULL OR pg_catalog.char_length(negative_prompt) <= 2000
  )
);

COMMENT ON TABLE public.generation_jobs IS
  'Authenticated image generation requests and provider results. Jobs are retained; result images are stored privately.';

CREATE INDEX generation_jobs_user_created_at_idx
  ON public.generation_jobs (user_id, created_at DESC);
CREATE INDEX generation_jobs_project_created_at_idx
  ON public.generation_jobs (project_id, created_at DESC);
CREATE INDEX generation_jobs_status_created_at_idx
  ON public.generation_jobs (status, created_at DESC);

CREATE TRIGGER generation_jobs_set_updated_at
BEFORE UPDATE ON public.generation_jobs
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.set_profile_updated_at();

ALTER TABLE public.generation_jobs ENABLE ROW LEVEL SECURITY;

CREATE POLICY generation_jobs_select_active_user
ON public.generation_jobs
FOR SELECT
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND user_id = (SELECT auth.uid())
        )
      )
  )
);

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
        AND (
          (SELECT profile.role FROM public.profiles AS profile
           WHERE profile.id = (SELECT auth.uid()) AND profile.is_active)
            = 'admin'::public.profile_role
          OR project.owner_id = (SELECT auth.uid())
        )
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

CREATE POLICY generation_jobs_update_active_user
ON public.generation_jobs
FOR UPDATE
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND user_id = (SELECT auth.uid())
        )
      )
  )
)
WITH CHECK (
  EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = (SELECT auth.uid())
      AND profile.is_active
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND user_id = (SELECT auth.uid())
        )
      )
  )
);

REVOKE ALL ON TYPE public.generation_job_status
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE public.generation_job_status TO authenticated;

REVOKE ALL ON TABLE public.generation_jobs
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.generation_jobs TO authenticated;
GRANT INSERT (
  user_id,
  project_id,
  provider,
  model,
  prompt,
  negative_prompt,
  settings
) ON TABLE public.generation_jobs TO authenticated;
GRANT UPDATE (
  status,
  error_message,
  provider_job_id,
  result_metadata,
  completed_at
) ON TABLE public.generation_jobs TO authenticated;

INSERT INTO storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
VALUES (
  'generation-results',
  'generation-results',
  false,
  26214400,
  ARRAY['image/png', 'image/jpeg']
)
ON CONFLICT (id) DO UPDATE
SET name = EXCLUDED.name,
    public = false,
    file_size_limit = EXCLUDED.file_size_limit,
    allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY generation_results_select_active_user
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'generation-results'
  AND EXISTS (
    SELECT 1
    FROM public.generation_jobs AS job
    WHERE job.id::text = (storage.foldername(name))[2]
      AND job.user_id::text = (storage.foldername(name))[1]
      AND job.status = 'completed'::public.generation_job_status
  )
);

CREATE POLICY generation_results_insert_processing_owner
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'generation-results'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1
    FROM public.generation_jobs AS job
    WHERE job.id::text = (storage.foldername(name))[2]
      AND job.user_id = (SELECT auth.uid())
      AND job.status = 'processing'::public.generation_job_status
  )
);

CREATE POLICY generation_results_delete_processing_owner
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'generation-results'
  AND (storage.foldername(name))[1] = (SELECT auth.uid())::text
  AND EXISTS (
    SELECT 1
    FROM public.generation_jobs AS job
    WHERE job.id::text = (storage.foldername(name))[2]
      AND job.user_id = (SELECT auth.uid())
      AND job.status = 'processing'::public.generation_job_status
  )
);
