BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

SELECT plan(14);

-- Exact service_role table privileges: reads only where the worker needs them,
-- writes only through checked SECURITY DEFINER functions.
SELECT table_privs_are('public', 'generation_jobs', 'service_role', ARRAY['SELECT'],
  'service_role can only read generation_jobs; lifecycle writes stay behind RPCs');
SELECT table_privs_are('public', 'higgsfield_submission_payloads', 'service_role', ARRAY['SELECT', 'INSERT', 'DELETE'],
  'service_role holds only the intended privileges on higgsfield_submission_payloads');
SELECT table_privs_are('public', 'higgsfield_webhook_events', 'service_role', ARRAY['SELECT', 'INSERT', 'DELETE'],
  'service_role holds only the intended privileges on higgsfield_webhook_events');
SELECT table_privs_are('public', 'profiles', 'service_role', ARRAY['SELECT'],
  'service_role can only read profiles');
SELECT table_privs_are('public', 'audit_events', 'service_role', ARRAY['SELECT'],
  'service_role can only read audit_events');
SELECT table_privs_are('public', 'projects', 'service_role', ARRAY[]::text[],
  'service_role has no direct projects privileges');
SELECT table_privs_are('public', 'prompt_templates', 'service_role', ARRAY[]::text[],
  'service_role has no direct prompt_templates privileges');
SELECT table_privs_are('public', 'prompt_template_favorites', 'service_role', ARRAY[]::text[],
  'service_role has no direct prompt_template_favorites privileges');

-- Schema-wide guards.
SELECT is(
  (SELECT count(*)::int FROM information_schema.role_table_grants
   WHERE grantee = 'anon' AND table_schema IN ('public', 'black_owl_private')),
  0, 'anon has no table privileges in application schemas');
SELECT is(
  (SELECT count(*)::int FROM information_schema.role_table_grants
   WHERE grantee = 'service_role' AND table_schema = 'public'
     AND privilege_type IN ('UPDATE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
  0, 'service_role cannot update, truncate, reference or trigger any public table directly');
SELECT is(
  (SELECT count(*)::int FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity),
  0, 'every public table has row level security enabled');
SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'black_owl_private') AND p.prosecdef
     AND NOT coalesce(p.proconfig @> ARRAY['search_path=""'], false)),
  0, 'every SECURITY DEFINER function pins an empty search_path');
SELECT is(
  (SELECT count(*)::int FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname IN ('public', 'black_owl_private')
     AND has_function_privilege('anon', p.oid, 'EXECUTE')),
  0, 'anon cannot execute any application function');
SELECT is(
  (SELECT public FROM storage.buckets WHERE id = 'generation-results'),
  false, 'generation-results storage bucket is private');

SELECT * FROM finish();
ROLLBACK;
