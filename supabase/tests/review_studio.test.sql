BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(15);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-8000-000000000601', 'authenticated', 'authenticated', 'review-a@example.invalid'),
  ('00000000-0000-4000-8000-000000000602', 'authenticated', 'authenticated', 'review-b@example.invalid'),
  ('00000000-0000-4000-8000-000000000603', 'authenticated', 'authenticated', 'review-off@example.invalid');
INSERT INTO public.profiles (id, role, is_active, display_name) VALUES
  ('00000000-0000-4000-8000-000000000601', 'operator', true, 'Ayu'),
  ('00000000-0000-4000-8000-000000000602', 'operator', true, 'Bima'),
  ('00000000-0000-4000-8000-000000000603', 'operator', false, 'Inactive');
INSERT INTO public.projects (id, name, owner_id) VALUES
  ('00000000-0000-4000-8000-000000000621', 'Autumn launch', '00000000-0000-4000-8000-000000000602');

-- Bima's completed video, Ayu's completed video, and jobs that must stay hidden.
INSERT INTO public.generation_jobs (id, user_id, project_id, provider, model, prompt, status, result_metadata, completed_at) VALUES
  ('00000000-0000-4000-8000-000000000611', '00000000-0000-4000-8000-000000000602', '00000000-0000-4000-8000-000000000621',
   'higgsfield', 'higgsfield-kling-30-pro-i2v', 'Bima video', 'completed',
   '{"video":{"path":"00000000-0000-4000-8000-000000000602/00000000-0000-4000-8000-000000000611/video-00000000-0000-4000-8000-000000000611.mp4","mimeType":"video/mp4","bytes":10}}',
   now() - interval '1 hour'),
  ('00000000-0000-4000-8000-000000000612', '00000000-0000-4000-8000-000000000601', NULL,
   'higgsfield', 'higgsfield-wan-30-i2v', 'Ayu video', 'completed',
   '{"video":{"path":"00000000-0000-4000-8000-000000000601/00000000-0000-4000-8000-000000000612/video-00000000-0000-4000-8000-000000000612.mp4","mimeType":"video/mp4","bytes":10}}',
   now()),
  ('00000000-0000-4000-8000-000000000613', '00000000-0000-4000-8000-000000000601', NULL,
   'higgsfield', 'higgsfield-wan-30-i2v', 'Still running', 'queued', '{}', NULL),
  ('00000000-0000-4000-8000-000000000614', '00000000-0000-4000-8000-000000000601', NULL,
   'google_gemini', 'gemini-3.1-flash-image', 'Image job', 'completed', '{"images":[]}', now());

-- record_video_job_context: trusted server only, write-once.
SET LOCAL ROLE service_role;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'service_role', true);
SELECT pg_catalog.set_config('request.jwt.claims', '{"role":"service_role"}', true);
SELECT ok(
  public.record_video_job_context('00000000-0000-4000-8000-000000000611', 0.42, 'Jakarta, JK, ID'),
  'the server records the estimate and location'
);
SELECT ok(
  public.record_video_job_context('00000000-0000-4000-8000-000000000611', 9, 'Elsewhere'),
  'a second call is accepted'
);
SELECT throws_ok(
  $$SELECT public.record_video_job_context('00000000-0000-4000-8000-000000000611', -1, NULL)$$,
  '22023', 'Invalid video job context',
  'negative estimates are rejected'
);
SELECT throws_ok(
  $$SELECT public.record_video_job_context('00000000-0000-4000-8000-000000000611', NULL, E'Bad\nline')$$,
  '22023', 'Invalid video job context',
  'control characters in the location are rejected'
);
SELECT ok(
  NOT public.record_video_job_context('00000000-0000-4000-8000-000000000614', 1, 'X'),
  'non-Higgsfield jobs are not updated'
);
RESET ROLE;

SELECT is(
  (SELECT estimated_cost_usd::text || '|' || request_location FROM public.generation_jobs
   WHERE id = '00000000-0000-4000-8000-000000000611'),
  '0.420000|Jakarta, JK, ID',
  'recorded values are write-once'
);

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
SELECT pg_catalog.set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000601"}', true);

SELECT throws_ok(
  $$SELECT public.record_video_job_context('00000000-0000-4000-8000-000000000612', 1, 'Fake')$$,
  '42501', NULL,
  'users cannot record cost or location'
);
SELECT throws_ok(
  $$UPDATE public.generation_jobs SET estimated_cost_usd = 0 WHERE id = '00000000-0000-4000-8000-000000000612'$$,
  '42501', NULL,
  'users cannot write the context columns directly'
);
SELECT is(
  (SELECT pg_catalog.array_agg(prompt ORDER BY completed_at DESC) FROM public.list_review_videos()),
  ARRAY['Ayu video', 'Bima video'],
  'an operator sees completed Higgsfield videos from the whole team, newest first'
);
SELECT is(
  (SELECT owner_name || '|' || project_name || '|' || estimated_cost_usd::text || '|' || request_location || '|' || total_count::text
   FROM public.list_review_videos(p_owner_id => '00000000-0000-4000-8000-000000000602')),
  'Bima|Autumn launch|0.420000|Jakarta, JK, ID|1',
  'rows carry PIC, project, estimate, location, and the filtered total'
);
SELECT is(
  (SELECT pg_catalog.count(*)::integer FROM public.list_review_videos(p_job_id => '00000000-0000-4000-8000-000000000613')),
  0,
  'unfinished jobs are not listed'
);
SELECT is(
  (SELECT pg_catalog.count(*)::integer FROM public.generation_jobs WHERE id = '00000000-0000-4000-8000-000000000611'),
  0,
  'direct table reads stay limited to the user''s own jobs'
);
SELECT is(
  (SELECT pg_catalog.array_agg(kind || ':' || COALESCE(label, value) ORDER BY kind, value) FROM public.list_review_video_filters()),
  ARRAY['model:higgsfield-kling-30-pro-i2v', 'model:higgsfield-wan-30-i2v', 'owner:Ayu', 'owner:Bima', 'project:Autumn launch'],
  'filters list people, projects, and models with videos'
);

SELECT pg_catalog.set_config('request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000603"}', true);
SELECT throws_ok(
  $$SELECT * FROM public.list_review_videos()$$,
  '42501', 'An active profile is required',
  'inactive profiles cannot list team videos'
);
RESET ROLE;

SET LOCAL ROLE anon;
SELECT throws_ok(
  $$SELECT * FROM public.list_review_videos()$$,
  '42501', NULL,
  'anonymous callers cannot list team videos'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
