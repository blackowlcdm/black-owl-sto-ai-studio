BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(16);

INSERT INTO auth.users (id, aud, role, email)
VALUES ('00000000-0000-4000-8000-000000000301', 'authenticated', 'authenticated', 'video-worker@example.invalid');
INSERT INTO public.profiles (id, role, is_active)
VALUES ('00000000-0000-4000-8000-000000000301', 'operator', true);
INSERT INTO public.generation_jobs (id, user_id, provider, model, prompt)
VALUES (
  '00000000-0000-4000-8000-000000000311',
  '00000000-0000-4000-8000-000000000301',
  'local_mock', 'mock-video-standard', 'A controlled mock video job'
);
INSERT INTO storage.objects (bucket_id, name, metadata)
VALUES (
  'generation-results',
  '00000000-0000-4000-8000-000000000301/00000000-0000-4000-8000-000000000311/video-00000000-0000-4000-8000-000000000311.mp4',
  '{"mimetype":"video/mp4","size":20}'::jsonb
);

SELECT ok(NOT pg_catalog.has_function_privilege(
  'anon', 'public.claim_video_generation_job(integer,uuid,text)', 'EXECUTE'
), 'anon cannot claim video jobs');
SELECT ok(NOT pg_catalog.has_function_privilege(
  'authenticated', 'public.claim_video_generation_job(integer,uuid,text)', 'EXECUTE'
), 'authenticated cannot claim video jobs');
SELECT ok(pg_catalog.has_function_privilege(
  'service_role', 'public.claim_video_generation_job(integer,uuid,text)', 'EXECUTE'
), 'service_role can claim video jobs');
SELECT ok(NOT pg_catalog.has_function_privilege(
  'authenticated', 'public.advance_video_generation_job(uuid,uuid,text,text,jsonb,text,integer)', 'EXECUTE'
), 'authenticated cannot advance video jobs directly');
SELECT ok(pg_catalog.has_function_privilege(
  'service_role', 'public.advance_video_generation_job(uuid,uuid,text,text,jsonb,text,integer)', 'EXECUTE'
), 'service_role can advance leased video jobs');
SELECT ok((SELECT procedure.prosecdef
  FROM pg_catalog.pg_proc AS procedure
  WHERE procedure.oid = 'public.claim_video_generation_job(integer,uuid,text)'::regprocedure
), 'claim function is SECURITY DEFINER');

SET LOCAL ROLE anon;
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"anon"}', true);
SELECT throws_ok(
  $$SELECT * FROM public.claim_video_generation_job(60, NULL, 'all')$$,
  '42501', NULL,
  'anon cannot invoke the worker claim function'
);
RESET ROLE;

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000301"}',
  true
);
SELECT throws_ok(
  $$SELECT * FROM public.claim_video_generation_job(60, NULL, 'all')$$,
  '42501', NULL,
  'authenticated cannot invoke the worker claim function'
);
RESET ROLE;

SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT is(
  (SELECT job.status::text FROM public.claim_video_generation_job(60, NULL, 'all') AS job),
  'processing',
  'an eligible queued video job is leased into processing'
);
SELECT ok((SELECT job.lease_token IS NOT NULL
  FROM public.generation_jobs AS job
  WHERE job.id = '00000000-0000-4000-8000-000000000311'),
  'claim assigns an opaque lease token');
SELECT throws_ok(
  $$SELECT * FROM public.advance_video_generation_job(
    '00000000-0000-4000-8000-000000000311',
    (SELECT lease_token FROM public.generation_jobs WHERE id = '00000000-0000-4000-8000-000000000311'),
    'completed', NULL,
    '{"video":{"path":"bad/path.mp4","mimeType":"video/mp4","bytes":100,"providerOutputId":"x"},"providerRequestId":"missing"}'::jsonb
  )$$,
  '23514', NULL,
  'completion cannot skip provider submission or forge metadata'
);
SELECT is(
  (SELECT job.status::text FROM public.advance_video_generation_job(
    '00000000-0000-4000-8000-000000000311',
    (SELECT lease_token FROM public.generation_jobs WHERE id = '00000000-0000-4000-8000-000000000311'),
    'submitted', 'mock-request-311', '{}'::jsonb
  ) AS job),
  'submitted',
  'a leased job can record provider submission exactly once'
);
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000301"}',
  true
);
SELECT is(
  public.request_video_generation_cancellation('00000000-0000-4000-8000-000000000311'),
  true,
  'the active owner may request cancellation'
);
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT throws_ok(
  $$SELECT * FROM public.advance_video_generation_job(
    '00000000-0000-4000-8000-000000000311',
    (SELECT lease_token FROM public.generation_jobs WHERE id = '00000000-0000-4000-8000-000000000311'),
    'completed', 'mock-request-311',
    '{"video":{"path":"00000000-0000-4000-8000-000000000301/00000000-0000-4000-8000-000000000311/video-00000000-0000-4000-8000-000000000311.mp4","mimeType":"video/mp4","bytes":20,"providerOutputId":"mock-request-311"},"providerRequestId":"mock-request-311"}'::jsonb
  )$$,
  '23514', 'A cancellation request prevents generation completion',
  'a recorded cancellation wins over a later completion'
);
SELECT is(
  (SELECT job.status::text FROM public.advance_video_generation_job(
    '00000000-0000-4000-8000-000000000311',
    (SELECT lease_token FROM public.generation_jobs WHERE id = '00000000-0000-4000-8000-000000000311'),
    'cancelled', NULL, '{}'::jsonb
  ) AS job),
  'cancelled',
  'the worker can settle the requested cancellation'
);
SELECT ok(
  (SELECT 'video/mp4' = ANY(bucket.allowed_mime_types)
    AND bucket.public = false
    AND bucket.file_size_limit = 52428800
   FROM storage.buckets AS bucket WHERE bucket.id = 'generation-results'),
  'video output remains private and constrained to the configured size limit'
);

SELECT * FROM finish();
ROLLBACK;
