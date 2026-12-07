-- The lifecycle implementation's original role guard reads the legacy
-- request.jwt.claim.role setting. PostgREST supplies the verified role in the
-- JWT claims document instead. Keep the implementation private and expose a
-- narrow wrapper that validates both Supabase JWT helpers before adapting the
-- legacy setting for the internal function.
ALTER FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) SET SCHEMA black_owl_private;

ALTER FUNCTION black_owl_private.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) RENAME TO transition_generation_job_internal;

ALTER FUNCTION black_owl_private.transition_generation_job_internal(
  uuid, uuid, text, text, text, jsonb
) OWNER TO postgres;

REVOKE ALL ON FUNCTION black_owl_private.transition_generation_job_internal(
  uuid, uuid, text, text, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;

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
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
      OR auth.jwt() ->> 'role' IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION USING ERRCODE = '42501',
      MESSAGE = 'Generation job transitions require the trusted server role';
  END IF;

  -- The internal implementation retains its historical guard. Set this only
  -- after both helpers confirm the PostgREST-verified service-role JWT claim.
  PERFORM pg_catalog.set_config(
    'request.jwt.claim.role', 'service_role', true
  );

  RETURN QUERY
  SELECT *
  FROM black_owl_private.transition_generation_job_internal(
    p_job_id,
    p_actor_id,
    p_next_status,
    p_error_message,
    p_provider_job_id,
    p_result_metadata
  );
END;
$$;

ALTER FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) OWNER TO postgres;

REVOKE ALL ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) FROM PUBLIC, anon, authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) TO service_role;

COMMENT ON FUNCTION public.transition_generation_job(
  uuid, uuid, text, text, text, jsonb
) IS
  'Service-role-only PostgREST wrapper. It validates Supabase JWT role helpers before delegating to the private lifecycle implementation, which checks active profile, ownership or Admin role, transitions, and result metadata.';

NOTIFY pgrst, 'reload schema';
