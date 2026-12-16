-- Lets an active administrator give an existing Auth account an operator
-- profile. The trusted server creates the Auth account first (service role,
-- Auth admin API), then calls this function with the administrator's own
-- session so the existing audit trigger records the administrator as actor.
-- The role is always operator: this path can never create an administrator.

CREATE FUNCTION public.admin_provision_operator(
  p_user_id uuid,
  p_display_name text
)
RETURNS void
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_actor_id uuid := auth.uid();
  v_display_name text := pg_catalog.btrim(p_display_name);
BEGIN
  IF v_actor_id IS NULL OR auth.role() IS DISTINCT FROM 'authenticated' THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Authentication is required';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles AS profile
    WHERE profile.id = v_actor_id
      AND profile.is_active
      AND profile.role = 'admin'::public.profile_role
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'An active administrator is required';
  END IF;

  IF v_display_name IS NULL
    OR pg_catalog.char_length(v_display_name) NOT BETWEEN 1 AND 80
    OR v_display_name ~ '[[:cntrl:]]'
  THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Display name must be 1 to 80 printable characters';
  END IF;

  IF p_user_id IS NULL OR NOT EXISTS (
    SELECT 1 FROM auth.users WHERE id = p_user_id
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'No account matched the given id';
  END IF;

  IF EXISTS (SELECT 1 FROM public.profiles WHERE id = p_user_id) THEN
    RAISE EXCEPTION USING ERRCODE = '23505', MESSAGE = 'This account already has a profile';
  END IF;

  INSERT INTO public.profiles (id, display_name, role, is_active)
  VALUES (p_user_id, v_display_name, 'operator'::public.profile_role, true);
END;
$function$;

COMMENT ON FUNCTION public.admin_provision_operator(uuid, text) IS
  'Active administrators only: creates an active operator profile for an existing Auth account without one. Audited by the profile trigger with the administrator as actor.';

REVOKE ALL ON FUNCTION public.admin_provision_operator(uuid, text) FROM PUBLIC, anon, service_role;
GRANT EXECUTE ON FUNCTION public.admin_provision_operator(uuid, text) TO authenticated;
