BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(14);

INSERT INTO auth.users (id, aud, role, email)
VALUES
  ('00000000-0000-4000-8000-000000000201', 'authenticated', 'authenticated', 'generation-rpc-owner@example.invalid'),
  ('00000000-0000-4000-8000-000000000202', 'authenticated', 'authenticated', 'generation-rpc-other@example.invalid'),
  ('00000000-0000-4000-8000-000000000203', 'authenticated', 'authenticated', 'generation-rpc-admin@example.invalid'),
  ('00000000-0000-4000-8000-000000000204', 'authenticated', 'authenticated', 'generation-rpc-inactive@example.invalid');

INSERT INTO public.profiles (id, role, is_active)
VALUES
  ('00000000-0000-4000-8000-000000000201', 'operator', true),
  ('00000000-0000-4000-8000-000000000202', 'operator', true),
  ('00000000-0000-4000-8000-000000000203', 'admin', true),
  ('00000000-0000-4000-8000-000000000204', 'operator', false);

INSERT INTO public.generation_jobs (id, user_id, provider, model, prompt)
VALUES
  ('00000000-0000-4000-8000-000000000211', '00000000-0000-4000-8000-000000000201', 'google_gemini', 'gemini-3.1-flash-image', 'PostgREST RPC owner'),
  ('00000000-0000-4000-8000-000000000212', '00000000-0000-4000-8000-000000000202', 'google_gemini', 'gemini-3.1-flash-image', 'PostgREST RPC other'),
  ('00000000-0000-4000-8000-000000000213', '00000000-0000-4000-8000-000000000204', 'google_gemini', 'gemini-3.1-flash-image', 'PostgREST RPC inactive');

SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'anon', 'public.transition_generation_job(uuid,uuid,text,text,text,jsonb)', 'EXECUTE'
  ),
  'anon has no lifecycle RPC execution grant'
);
SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'authenticated', 'public.transition_generation_job(uuid,uuid,text,text,text,jsonb)', 'EXECUTE'
  ),
  'authenticated has no lifecycle RPC execution grant'
);
SELECT ok(
  pg_catalog.has_function_privilege(
    'service_role', 'public.transition_generation_job(uuid,uuid,text,text,text,jsonb)', 'EXECUTE'
  ),
  'service_role has the lifecycle RPC execution grant'
);
SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'service_role', 'black_owl_private.transition_generation_job_internal(uuid,uuid,text,text,text,jsonb)', 'EXECUTE'
  ),
  'service_role cannot invoke the private lifecycle implementation directly'
);

SET LOCAL ROLE anon;
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000211',
    '00000000-0000-4000-8000-000000000201', 'processing'
  )$$,
  '42501', NULL,
  'anon cannot invoke the lifecycle RPC'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000201"}',
  true
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000211',
    '00000000-0000-4000-8000-000000000201', 'processing'
  )$$,
  '42501', NULL,
  'authenticated cannot invoke the lifecycle RPC'
);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims', '{"role":"service_role"}', true
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000213',
    '00000000-0000-4000-8000-000000000204', 'processing'
  )$$,
  '42501', 'An authenticated active profile is required',
  'service_role cannot transition for an inactive profile'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000212',
    '00000000-0000-4000-8000-000000000201', 'processing'
  )$$,
  '42501', 'The active profile cannot transition this generation job',
  'an Operator cannot transition another owner job'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000211',
      '00000000-0000-4000-8000-000000000201', 'processing'
    ) AS job
  ),
  'processing',
  'an active owner can transition queued to processing'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000211',
    '00000000-0000-4000-8000-000000000201', 'completed', NULL, NULL,
    '{"images":[{"path":"00000000-0000-4000-8000-000000000201/00000000-0000-4000-8000-000000000211/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png","mimeType":"image/png","bytes":4096}],"providerResponseIds":[],"unexpected":true}'::jsonb
  )$$,
  '23514', 'Invalid completion metadata or transition',
  'completion metadata rejects unexpected fields'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000211',
      '00000000-0000-4000-8000-000000000201', 'completed', NULL, NULL,
      '{"images":[{"path":"00000000-0000-4000-8000-000000000201/00000000-0000-4000-8000-000000000211/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png","mimeType":"image/png","bytes":4096}],"providerResponseIds":[]}'::jsonb
    ) AS job
  ),
  'completed',
  'an active owner can complete a processing job with valid metadata'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000211',
    '00000000-0000-4000-8000-000000000201', 'failed', 'late failure'
  )$$,
  '23514', 'Invalid transition to failed',
  'a completed job cannot transition to failed'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000211',
    '00000000-0000-4000-8000-000000000201', 'completed', NULL, NULL,
    '{"images":[{"path":"00000000-0000-4000-8000-000000000201/00000000-0000-4000-8000-000000000211/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png","mimeType":"image/png","bytes":4096}],"providerResponseIds":[]}'::jsonb
  )$$,
  '23514', 'Invalid completion metadata or transition',
  'a completed job cannot be completed a second time'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000212',
      '00000000-0000-4000-8000-000000000203', 'failed', 'Admin failure'
    ) AS job
  ),
  'failed',
  'an active Admin may transition another owner job'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
