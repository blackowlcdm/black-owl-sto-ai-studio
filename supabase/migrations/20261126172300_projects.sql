CREATE TYPE public.project_status AS ENUM ('active', 'archived');

CREATE TABLE public.projects (
  id uuid PRIMARY KEY DEFAULT pg_catalog.gen_random_uuid(),
  name text NOT NULL,
  description text,
  status public.project_status NOT NULL DEFAULT 'active',
  owner_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  archived_at timestamptz,
  CONSTRAINT projects_name_length CHECK (
    pg_catalog.char_length(pg_catalog.btrim(name)) BETWEEN 1 AND 120
  ),
  CONSTRAINT projects_description_length CHECK (
    description IS NULL OR pg_catalog.char_length(description) <= 2000
  ),
  CONSTRAINT projects_archive_state CHECK (
    (status = 'active' AND archived_at IS NULL)
    OR (status = 'archived' AND archived_at IS NOT NULL)
  )
);

COMMENT ON TABLE public.projects IS
  'Projects are retained when archived. Project ownership is immutable to authenticated users.';
COMMENT ON COLUMN public.projects.owner_id IS
  'Auth user who created the project; never accepted from an untrusted client.';

CREATE INDEX projects_owner_created_at_idx
  ON public.projects (owner_id, created_at DESC);
CREATE INDEX projects_status_created_at_idx
  ON public.projects (status, created_at DESC);

CREATE TRIGGER projects_set_updated_at
BEFORE UPDATE ON public.projects
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.set_profile_updated_at();

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;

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
      AND (
        profile.role = 'admin'::public.profile_role
        OR (
          profile.role = 'operator'::public.profile_role
          AND owner_id = (SELECT auth.uid())
        )
      )
  )
);

CREATE POLICY projects_insert_active_user
ON public.projects
FOR INSERT
TO authenticated
WITH CHECK (
  owner_id = (SELECT auth.uid())
  AND status = 'active'::public.project_status
  AND archived_at IS NULL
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

CREATE POLICY projects_update_active_user
ON public.projects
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
          AND owner_id = (SELECT auth.uid())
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
          AND owner_id = (SELECT auth.uid())
        )
      )
  )
);

REVOKE ALL ON TYPE public.project_status
  FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE public.project_status TO authenticated;

REVOKE ALL ON TABLE public.projects
  FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.projects TO authenticated;
GRANT INSERT (name, description, owner_id)
  ON TABLE public.projects TO authenticated;
GRANT UPDATE (name, description, status, archived_at)
  ON TABLE public.projects TO authenticated;
