BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(21);

INSERT INTO auth.users (id, aud, role, email)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'generation-owner-a@example.invalid'),
  ('00000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'generation-owner-b@example.invalid'),
  ('00000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'generation-admin@example.invalid');

INSERT INTO public.profiles (id, role, is_active)
VALUES
  ('00000000-0000-4000-8000-000000000001', 'operator', true),
  ('00000000-0000-4000-8000-000000000002', 'operator', true),
  ('00000000-0000-4000-8000-000000000003', 'admin', true);

INSERT INTO public.generation_jobs (
  id, user_id, provider, model, prompt
)
VALUES
  (
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001',
    'google_gemini', 'gemini-3.1-flash-image', 'Test owner completion'
  ),
  (
    '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000002',
    'google_gemini', 'gemini-3.1-flash-image', 'Test admin failure'
  ),
  (
    '00000000-0000-4000-8000-000000000013',
    '00000000-0000-4000-8000-000000000001',
    'google_gemini', 'gemini-3.1-flash-image', 'Test owner failure'
  );

SELECT ok(
  NOT pg_catalog.has_column_privilege(
    'authenticated', 'public.generation_jobs', 'status', 'UPDATE'
  ),
  'authenticated cannot directly update job status'
);
SELECT ok(
  NOT pg_catalog.has_column_privilege(
    'authenticated', 'public.generation_jobs', 'result_metadata', 'UPDATE'
  ),
  'authenticated cannot directly update result metadata'
);
SELECT ok(
  NOT pg_catalog.has_column_privilege(
    'authenticated', 'public.generation_jobs', 'provider_job_id', 'UPDATE'
  )
  AND NOT pg_catalog.has_column_privilege(
    'authenticated', 'public.generation_jobs', 'error_message', 'UPDATE'
  )
  AND NOT pg_catalog.has_column_privilege(
    'authenticated', 'public.generation_jobs', 'completed_at', 'UPDATE'
  ),
  'authenticated cannot directly update provider or completion fields'
);
SELECT ok(
  NOT pg_catalog.has_function_privilege(
    'authenticated',
    'public.transition_generation_job(uuid,uuid,text,text,text,jsonb)',
    'EXECUTE'
  ),
  'authenticated cannot call the lifecycle RPC'
);
SELECT ok(
  pg_catalog.has_function_privilege(
    'service_role',
    'public.transition_generation_job(uuid,uuid,text,text,text,jsonb)',
    'EXECUTE'
  ),
  'service_role can call the lifecycle RPC'
);

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config(
  'request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true
);
SELECT throws_ok(
  $$UPDATE public.generation_jobs
    SET status = 'completed', result_metadata = '{"forged":true}'::jsonb
    WHERE id = '00000000-0000-4000-8000-000000000011'$$,
  '42501', NULL,
  'authenticated cannot forge lifecycle fields directly'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001',
    'processing'
  )$$,
  '42501', NULL,
  'authenticated cannot invoke the privileged RPC'
);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims', '{"role":"service_role"}', true
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000001',
    'processing'
  )$$,
  '42501', 'The active profile cannot transition this generation job',
  'an Operator cannot transition another user job'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001',
    'completed', NULL, NULL,
    '{"images":[],"providerResponseIds":[]}'::jsonb
  )$$,
  '23514', 'Invalid completion metadata or transition',
  'a queued job cannot transition directly to completed'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000001',
      'processing'
    ) AS job
  ),
  'processing',
  'the active owner can start a queued job'
);
SELECT throws_ok(
  $$SELECT * FROM public.transition_generation_job(
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001',
    'completed', NULL, NULL,
    '{"images":[{"path":"00000000-0000-4000-8000-000000000002/00000000-0000-4000-8000-000000000011/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png","mimeType":"image/png","bytes":4096}],"providerResponseIds":[]}'::jsonb
  )$$,
  '23514', 'Generated image path must belong to this job',
  'completion metadata cannot reference another user path'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000011',
      '00000000-0000-4000-8000-000000000001',
      'completed', NULL, NULL,
      '{"images":[{"path":"00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000011/1-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png","mimeType":"image/png","bytes":4096}],"providerResponseIds":["provider-result"]}'::jsonb
    ) AS job
  ),
  'completed',
  'the active owner can complete a processing job with job-scoped metadata'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000012',
      '00000000-0000-4000-8000-000000000003',
      'failed', 'Admin marked failure'
    ) AS job
  ),
  'failed',
  'an active Admin can transition another user job'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000013',
      '00000000-0000-4000-8000-000000000001',
      'processing'
    ) AS job
  ),
  'processing',
  'the active owner can start a second queued job'
);
SELECT is(
  (
    SELECT job.status::text
    FROM public.transition_generation_job(
      '00000000-0000-4000-8000-000000000013',
      '00000000-0000-4000-8000-000000000001',
      'failed', 'Provider failure'
    ) AS job
  ),
  'failed',
  'a processing job can transition to failed'
);
RESET ROLE;

SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies AS policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'generation_results_select_active_user'
      AND policy.cmd = 'SELECT'
  ),
  'the completed-job Storage read policy remains installed'
);
SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies AS policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'generation_results_server_only_insert'
      AND policy.permissive = 'RESTRICTIVE'
      AND policy.cmd = 'INSERT'
  ),
  'generation output Storage inserts are restricted for browser roles'
);
SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies AS policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'generation_results_completed_read_guard'
      AND policy.permissive = 'RESTRICTIVE'
      AND policy.cmd = 'SELECT'
  ),
  'other permissive Storage policies cannot expose incomplete generation results'
);
SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies AS policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'generation_results_server_only_update'
      AND policy.permissive = 'RESTRICTIVE'
      AND policy.cmd = 'UPDATE'
  ),
  'browser roles cannot mutate generation output objects'
);
SELECT ok(
  EXISTS (
    SELECT 1
    FROM pg_catalog.pg_policies AS policy
    WHERE policy.schemaname = 'storage'
      AND policy.tablename = 'objects'
      AND policy.policyname = 'generation_results_server_only_delete'
      AND policy.permissive = 'RESTRICTIVE'
      AND policy.cmd = 'DELETE'
  ),
  'browser roles cannot delete generation output objects'
);
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config(
  'request.jwt.claim.sub', '00000000-0000-4000-8000-000000000001', true
);
SELECT throws_ok(
  $$INSERT INTO storage.objects (bucket_id, name)
    VALUES (
      'generation-results',
      '00000000-0000-4000-8000-000000000001/00000000-0000-4000-8000-000000000011/2-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb.png'
    )$$,
  '42501', NULL,
  'authenticated cannot upload to the generation-results bucket'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
