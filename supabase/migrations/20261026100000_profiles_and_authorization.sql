-- Profiles are provisioned by the database-owner bootstrap or future
-- narrowly authorized database functions.
CREATE TYPE public.profile_role AS ENUM ('admin', 'operator');

CREATE TABLE public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users (id) ON DELETE CASCADE,
  display_name text,
  role public.profile_role NOT NULL DEFAULT 'operator',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now(),
  updated_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

COMMENT ON TABLE public.profiles IS
  'Application profile and authorization state. Authenticated users can read only their own row; writes are reserved for the database-owner bootstrap and narrowly authorized database functions.';
COMMENT ON COLUMN public.profiles.role IS
  'Only admin and operator are valid. Never accept role changes from browser clients.';
COMMENT ON COLUMN public.profiles.is_active IS
  'Inactive profiles must be rejected by server-side authorization checks.';

CREATE SCHEMA black_owl_private;
REVOKE ALL ON SCHEMA black_owl_private FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE black_owl_private.admin_bootstrap_state (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  completed boolean NOT NULL DEFAULT false,
  pending_admin_id uuid
);

COMMENT ON TABLE black_owl_private.admin_bootstrap_state IS
  'Private one-time bootstrap state. Only the database-owner bootstrap function can set the pending target; the audit trigger consumes it transactionally.';

INSERT INTO black_owl_private.admin_bootstrap_state (singleton, completed)
VALUES (true, false);

REVOKE ALL ON TABLE black_owl_private.admin_bootstrap_state
  FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION black_owl_private.set_profile_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  NEW.updated_at := pg_catalog.now();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION black_owl_private.set_profile_updated_at()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER profiles_set_updated_at
BEFORE UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.set_profile_updated_at();

CREATE TABLE public.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  event_type text NOT NULL CHECK (
    event_type IN (
      'invitation',
      'profile_provisioning',
      'activation',
      'role_change',
      'disable',
      'admin_bootstrap'
    )
  ),
  actor_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  target_user_id uuid NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (
    pg_catalog.jsonb_typeof(details) = 'object'
  ),
  created_at timestamptz NOT NULL DEFAULT pg_catalog.now()
);

DO $sequence_privileges$
DECLARE
  v_sequence regclass := pg_catalog.pg_get_serial_sequence(
    'public.audit_events',
    'id'
  )::regclass;
BEGIN
  IF v_sequence IS NULL THEN
    RAISE EXCEPTION 'Could not resolve public.audit_events identity sequence';
  END IF;

  EXECUTE pg_catalog.format(
    'REVOKE ALL PRIVILEGES ON SEQUENCE %s FROM PUBLIC, anon, authenticated, service_role',
    v_sequence
  );
END;
$sequence_privileges$;

COMMENT ON TABLE public.audit_events IS
  'Append-only audit trail. Profile insert/update triggers write events; application roles cannot insert or alter audit records.';
COMMENT ON COLUMN public.audit_events.actor_id IS
  'Null for trusted service-role or initial database-owner actions with no end-user JWT identity.';
COMMENT ON COLUMN public.audit_events.target_user_id IS
  'Intentionally not a foreign key so audit history survives auth-user deletion.';
COMMENT ON COLUMN public.audit_events.details IS
  'Role and activation state changes only; do not store credentials, tokens, or unnecessary personal data.';

CREATE FUNCTION black_owl_private.audit_profile_changes()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_actor_id uuid := auth.uid();
  v_is_bootstrap boolean := false;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.role = 'admin'::public.profile_role THEN
      UPDATE black_owl_private.admin_bootstrap_state
      SET pending_admin_id = NULL
      WHERE singleton
        AND completed
        AND pending_admin_id = NEW.id;

      v_is_bootstrap := FOUND;
    END IF;

    INSERT INTO public.audit_events (event_type, actor_id, target_user_id, details)
    VALUES (
      CASE WHEN v_is_bootstrap THEN 'admin_bootstrap' ELSE 'profile_provisioning' END,
      v_actor_id,
      NEW.id,
      pg_catalog.jsonb_build_object(
        'role', NEW.role,
        'is_active', NEW.is_active
      )
    );

    RETURN NEW;
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    INSERT INTO public.audit_events (event_type, actor_id, target_user_id, details)
    VALUES (
      'role_change',
      v_actor_id,
      NEW.id,
      pg_catalog.jsonb_build_object(
        'old_role', OLD.role,
        'new_role', NEW.role
      )
    );
  END IF;

  IF NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    INSERT INTO public.audit_events (event_type, actor_id, target_user_id, details)
    VALUES (
      CASE WHEN NEW.is_active THEN 'activation' ELSE 'disable' END,
      v_actor_id,
      NEW.id,
      pg_catalog.jsonb_build_object(
        'old_is_active', OLD.is_active,
        'new_is_active', NEW.is_active
      )
    );
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION black_owl_private.audit_profile_changes()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER profiles_audit_changes
AFTER INSERT OR UPDATE ON public.profiles
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.audit_profile_changes();

CREATE FUNCTION black_owl_private.bootstrap_initial_admin(
  p_user_id uuid,
  p_display_name text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_completed boolean;
BEGIN
  IF session_user <> 'postgres' THEN
    RAISE EXCEPTION 'Initial Admin bootstrap is restricted to the database owner';
  END IF;

  PERFORM pg_catalog.pg_advisory_xact_lock(20261026, 1);

  SELECT completed
  INTO v_completed
  FROM black_owl_private.admin_bootstrap_state
  WHERE singleton
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Initial Admin bootstrap state is missing';
  END IF;

  IF v_completed THEN
    RAISE EXCEPTION 'Initial Admin bootstrap has already completed';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.profiles
    WHERE role = 'admin'::public.profile_role
  ) THEN
    RAISE EXCEPTION 'An Admin profile already exists; refusing bootstrap';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM auth.users
    WHERE id = p_user_id
  ) THEN
    RAISE EXCEPTION 'No auth user matched the designated UUID';
  END IF;

  UPDATE black_owl_private.admin_bootstrap_state
  SET completed = true,
      pending_admin_id = p_user_id
  WHERE singleton;

  INSERT INTO public.profiles (id, display_name, role, is_active)
  VALUES (
    p_user_id,
    p_display_name,
    'admin'::public.profile_role,
    true
  );
END;
$$;

COMMENT ON FUNCTION black_owl_private.bootstrap_initial_admin(uuid, text) IS
  'Database-owner-only, serialized initial Admin provisioning. The private state row authorizes exactly one bootstrap audit event in the same transaction.';

REVOKE ALL ON FUNCTION black_owl_private.bootstrap_initial_admin(uuid, text)
  FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION black_owl_private.bootstrap_initial_admin(uuid, text)
  TO postgres;

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_events ENABLE ROW LEVEL SECURITY;

-- No write policies are intentional: a user's own row is readable, never
-- writable through an authenticated browser session. Administrators use a
-- trusted server-side path which verifies the active administrator first.
CREATE POLICY profiles_select_own
ON public.profiles
FOR SELECT
TO authenticated
USING ((SELECT auth.uid()) = id);

-- No audit_events policies are intentional. The trusted trigger can append
-- events; browser roles cannot read, insert, update, or delete audit records.

REVOKE ALL ON TYPE public.profile_role FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON TYPE public.profile_role TO authenticated, service_role;

REVOKE ALL ON TABLE public.profiles FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.profiles TO authenticated;
GRANT SELECT ON TABLE public.profiles TO service_role;

REVOKE ALL ON TABLE public.audit_events FROM PUBLIC, anon, authenticated, service_role;
GRANT SELECT ON TABLE public.audit_events TO service_role;
