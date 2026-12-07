CREATE FUNCTION black_owl_private.prevent_cancelled_generation_completion()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF OLD.cancel_requested_at IS NOT NULL
      AND NEW.status = 'completed'::public.generation_job_status THEN
    RAISE EXCEPTION USING ERRCODE = '23514',
      MESSAGE = 'A cancellation request prevents generation completion';
  END IF;
  RETURN NEW;
END;
$$;

ALTER FUNCTION black_owl_private.prevent_cancelled_generation_completion()
  OWNER TO postgres;
REVOKE ALL ON FUNCTION black_owl_private.prevent_cancelled_generation_completion()
  FROM PUBLIC, anon, authenticated, service_role;

CREATE TRIGGER generation_jobs_prevent_cancelled_completion
BEFORE UPDATE OF status ON public.generation_jobs
FOR EACH ROW
EXECUTE FUNCTION black_owl_private.prevent_cancelled_generation_completion();

COMMENT ON FUNCTION black_owl_private.prevent_cancelled_generation_completion() IS
  'Prevents a lifecycle transition from completing a job after an owner cancellation request has been recorded.';
