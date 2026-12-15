-- 20261207110000 intended service_role to hold only SELECT, INSERT and DELETE on
-- the Higgsfield delivery tables, but its REVOKE ALL omitted service_role, so the
-- platform default privileges (UPDATE, TRUNCATE, REFERENCES, TRIGGER) remained.
-- The application only reads higgsfield_submission_payloads directly; every write
-- goes through SECURITY DEFINER functions owned by postgres, which are unaffected.
REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.higgsfield_submission_payloads
  FROM service_role;

REVOKE UPDATE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.higgsfield_webhook_events
  FROM service_role;
