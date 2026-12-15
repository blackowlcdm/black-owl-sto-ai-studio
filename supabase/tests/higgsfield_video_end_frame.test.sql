BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(10);

INSERT INTO auth.users (id, aud, role, email) VALUES
  ('00000000-0000-4000-8000-000000000501', 'authenticated', 'authenticated', 'endframe@example.invalid'),
  ('00000000-0000-4000-8000-000000000502', 'authenticated', 'authenticated', 'endframe-other@example.invalid');
INSERT INTO public.profiles (id, role, is_active) VALUES
  ('00000000-0000-4000-8000-000000000501', 'operator', true),
  ('00000000-0000-4000-8000-000000000502', 'operator', true);
-- Uploaded source images: two for the actor, one for another user.
INSERT INTO storage.objects (bucket_id, name, metadata) VALUES
  ('generation-results',
   '00000000-0000-4000-8000-000000000501/00000000-0000-4000-8000-000000000511/1-00000000-0000-4000-8000-000000000511.png',
   '{"mimetype":"image/png","size":100}'::jsonb),
  ('generation-results',
   '00000000-0000-4000-8000-000000000501/00000000-0000-4000-8000-000000000512/1-00000000-0000-4000-8000-000000000512.jpg',
   '{"mimetype":"image/jpeg","size":200}'::jsonb),
  ('generation-results',
   '00000000-0000-4000-8000-000000000502/00000000-0000-4000-8000-000000000513/1-00000000-0000-4000-8000-000000000513.png',
   '{"mimetype":"image/png","size":100}'::jsonb);

SELECT ok(
  NOT has_function_privilege('authenticated', 'public.video_source_asset_is_available(uuid, uuid, integer)', 'EXECUTE')
    AND NOT has_function_privilege('anon', 'public.video_source_asset_is_available(uuid, uuid, integer)', 'EXECUTE'),
  'the ownership helper is not callable by API roles'
);

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000501"}',
  true
);

SELECT is(
  (SELECT job.settings #>> '{endAsset,jobId}' FROM public.create_video_generation_job(
    NULL, 'higgsfield-kling-30-pro-i2v', 'Turn to camera',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000512","outputIndex":1},
      "duration":5,"sound":"on","cfg_scale":0.5}'::jsonb,
    'endframe-create-0001') AS job),
  '00000000-0000-4000-8000-000000000512',
  'an owned end frame is stored with the higgsfield job'
);
SELECT is(
  (SELECT job.provider FROM public.create_video_generation_job(
    NULL, 'higgsfield-kling-30-pro-i2v', 'No end frame',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},"duration":5}'::jsonb,
    'endframe-create-0002') AS job),
  'higgsfield',
  'jobs without an end frame still work'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Not mine',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000513","outputIndex":1}}'::jsonb,
    'endframe-create-0003')$$,
  '42501', 'The end frame image is unavailable',
  'another user''s image cannot be the end frame'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Missing',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000599","outputIndex":1}}'::jsonb,
    'endframe-create-0004')$$,
  '42501', 'The end frame image is unavailable',
  'a missing end frame image is rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Bad index',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000512","outputIndex":5}}'::jsonb,
    'endframe-create-0005')$$,
  '23514', 'Invalid end frame asset',
  'out-of-range end frame indexes are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Bad id',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"not-a-uuid","outputIndex":1}}'::jsonb,
    'endframe-create-0006')$$,
  '23514', 'Invalid end frame asset',
  'malformed end frame job ids are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Extra key',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000512","outputIndex":1,"x":1}}'::jsonb,
    'endframe-create-0007')$$,
  '23514', 'Invalid end frame asset',
  'end frame objects with extra keys are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'mock-video-standard', 'Mock end frame',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000511","outputIndex":1},
      "endAsset":{"jobId":"00000000-0000-4000-8000-000000000512","outputIndex":1},
      "duration":"5s","aspectRatio":"16:9","resolution":"720p"}'::jsonb,
    'endframe-create-0008')$$,
  '23514', 'Unsupported video settings',
  'mock video jobs cannot carry an end frame'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-kling-30-pro-i2v', 'Source not mine',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000513","outputIndex":1}}'::jsonb,
    'endframe-create-0009')$$,
  '42501', 'The source image is unavailable',
  'source ownership checks still apply through the helper'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
