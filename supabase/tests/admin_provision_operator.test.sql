BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-8000-000000000701', 'authenticated', 'authenticated', 'prov-admin@example.invalid'),
  ('00000000-0000-4000-8000-000000000702', 'authenticated', 'authenticated', 'prov-operator@example.invalid'),
  ('00000000-0000-4000-8000-000000000703', 'authenticated', 'authenticated', 'prov-admin-off@example.invalid'),
  ('00000000-0000-4000-8000-000000000704', 'authenticated', 'authenticated', 'prov-new@example.invalid'),
  ('00000000-0000-4000-8000-000000000705', 'authenticated', 'authenticated', 'prov-other@example.invalid');
INSERT INTO public.profiles (id, role, is_active, display_name) VALUES
  ('00000000-0000-4000-8000-000000000701', 'admin', true, 'Admin'),
  ('00000000-0000-4000-8000-000000000702', 'operator', true, 'Operator'),
  ('00000000-0000-4000-8000-000000000703', 'admin', false, 'Disabled admin');

SELECT ok(
  NOT pg_catalog.has_function_privilege('anon', 'public.admin_provision_operator(uuid, text)', 'EXECUTE'),
  'anon cannot call admin_provision_operator'
);
SELECT ok(
  NOT pg_catalog.has_function_privilege('service_role', 'public.admin_provision_operator(uuid, text)', 'EXECUTE'),
  'service_role cannot call admin_provision_operator'
);
SELECT ok(
  pg_catalog.has_function_privilege('authenticated', 'public.admin_provision_operator(uuid, text)', 'EXECUTE'),
  'authenticated may call it (the body checks the administrator)'
);

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);

-- An operator is refused.
SELECT pg_catalog.set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000702"}', true);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000704', 'New person')$$,
  '42501', NULL,
  'operators cannot provision accounts'
);

-- A disabled administrator is refused.
SELECT pg_catalog.set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000703"}', true);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000704', 'New person')$$,
  '42501', NULL,
  'disabled administrators cannot provision accounts'
);

-- An active administrator.
SELECT pg_catalog.set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000701"}', true);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000799', 'Ghost')$$,
  'P0002', NULL,
  'an unknown account is refused'
);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000704', '   ')$$,
  '22023', NULL,
  'a blank display name is refused'
);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000704', E'Bad\nname')$$,
  '22023', NULL,
  'control characters in the display name are refused'
);
SELECT throws_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000702', 'Again')$$,
  '23505', NULL,
  'an account that already has a profile is refused'
);
SELECT lives_ok(
  $$SELECT public.admin_provision_operator('00000000-0000-4000-8000-000000000704', '  Citra  ')$$,
  'an active administrator provisions an operator'
);
SELECT throws_ok(
  $$INSERT INTO public.profiles (id, role) VALUES ('00000000-0000-4000-8000-000000000705', 'admin')$$,
  '42501', NULL,
  'direct profile inserts stay forbidden'
);
RESET ROLE;

SELECT is(
  (SELECT role::text || '|' || is_active::text || '|' || display_name
   FROM public.profiles WHERE id = '00000000-0000-4000-8000-000000000704'),
  'operator|true|Citra',
  'the new profile is an active operator with a trimmed name'
);
SELECT is(
  (SELECT actor_id::text FROM public.audit_events
   WHERE target_user_id = '00000000-0000-4000-8000-000000000704'
     AND event_type = 'profile_provisioning'),
  '00000000-0000-4000-8000-000000000701',
  'the audit event names the administrator as actor'
);
SELECT is(
  (SELECT count(*)::int FROM public.profiles WHERE id = '00000000-0000-4000-8000-000000000705'),
  0,
  'no other profile was created'
);

SELECT * FROM finish();
ROLLBACK;
