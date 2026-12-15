BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;
SELECT plan(12);

INSERT INTO auth.users (id, aud, role, email)
VALUES ('00000000-0000-4000-8000-000000000401', 'authenticated', 'authenticated', 'catalog@example.invalid');
INSERT INTO public.profiles (id, role, is_active)
VALUES ('00000000-0000-4000-8000-000000000401', 'operator', true);
INSERT INTO storage.objects (bucket_id, name, metadata)
VALUES (
  'generation-results',
  '00000000-0000-4000-8000-000000000401/00000000-0000-4000-8000-000000000411/1-00000000-0000-4000-8000-000000000411.png',
  '{"mimetype":"image/png","size":100}'::jsonb
);

-- Table constraints (as the migration owner).
SELECT lives_ok(
  $$INSERT INTO public.generation_jobs (id, user_id, provider, model, prompt)
    VALUES ('00000000-0000-4000-8000-000000000421', '00000000-0000-4000-8000-000000000401',
      'higgsfield', 'higgsfield-wan-30-i2v', 'Catalog model job')$$,
  'a well-formed catalog model id is accepted for the higgsfield provider'
);
SELECT throws_ok(
  $$INSERT INTO public.generation_jobs (user_id, provider, model, prompt)
    VALUES ('00000000-0000-4000-8000-000000000401', 'local_mock', 'higgsfield-wan-30-i2v', 'Wrong provider')$$,
  '23514', NULL,
  'a higgsfield model cannot be stored under another provider'
);
SELECT throws_ok(
  $$INSERT INTO public.generation_jobs (user_id, provider, model, prompt)
    VALUES ('00000000-0000-4000-8000-000000000401', 'higgsfield', 'higgsfield-Bad_Model', 'Malformed')$$,
  '23514', NULL,
  'malformed higgsfield model ids are rejected'
);
SELECT lives_ok(
  $$INSERT INTO public.higgsfield_submission_payloads (job_id, idempotency_key, request_url, request_body, source_url_expires_at)
    VALUES ('00000000-0000-4000-8000-000000000421', 'catalog-key-0001',
      'https://api.higgsfield.ai/alibaba/wan-3.0/image-to-video?hf_webhook=https%3A%2F%2Fexample.invalid%2Fhook',
      '{}', now() + interval '1 hour')$$,
  'any api.higgsfield.ai catalog endpoint path is accepted'
);
SELECT throws_ok(
  $$UPDATE public.higgsfield_submission_payloads
    SET request_url = 'https://api.higgsfield.ai/../requests/x'
    WHERE job_id = '00000000-0000-4000-8000-000000000421'$$,
  '23514', NULL,
  'dot-dot path segments are rejected'
);
SELECT throws_ok(
  $$UPDATE public.higgsfield_submission_payloads
    SET request_url = 'https://evil.example/wan/v2.6/image-to-video'
    WHERE job_id = '00000000-0000-4000-8000-000000000421'$$,
  '23514', NULL,
  'request URLs on other hosts are rejected'
);

SET LOCAL ROLE authenticated;
SELECT pg_catalog.set_config('request.jwt.claim.role', 'authenticated', true);
SELECT pg_catalog.set_config(
  'request.jwt.claims',
  '{"role":"authenticated","sub":"00000000-0000-4000-8000-000000000401"}',
  true
);

SELECT is(
  (SELECT job.provider FROM public.create_video_generation_job(
    NULL, 'higgsfield-wan-30-i2v', 'Slow push in',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1},
      "duration":5,"resolution":"1080p","aspect_ratio":"adaptive","generate_audio":true,"enable_thinking":false}'::jsonb,
    'catalog-create-0001') AS job),
  'higgsfield',
  'catalog settings with new field names create a higgsfield job'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-wan-30-i2v', 'Nested',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1},"elements":{"a":1}}'::jsonb,
    'catalog-create-0002')$$,
  '23514', 'Unsupported video settings',
  'nested setting values are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-wan-30-i2v', 'Bad key',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1},"Bad-Key":1}'::jsonb,
    'catalog-create-0003')$$,
  '23514', 'Unsupported video settings',
  'setting names outside the snake_case shape are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'higgsfield-wan-30-i2v', 'Long text',
    pg_catalog.jsonb_build_object(
      'sourceAsset', '{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1}'::jsonb,
      'negative_prompt', pg_catalog.repeat('x', 2001)),
    'catalog-create-0004')$$,
  '23514', 'Unsupported video settings',
  'oversized text settings are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'other-provider-model', 'Unknown',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1},"duration":5}'::jsonb,
    'catalog-create-0005')$$,
  '23514', 'Invalid video job request',
  'models outside the higgsfield pattern and mock list are rejected'
);
SELECT throws_ok(
  $$SELECT * FROM public.create_video_generation_job(NULL, 'mock-video-standard', 'Mock still strict',
    '{"sourceAsset":{"jobId":"00000000-0000-4000-8000-000000000411","outputIndex":1},
      "duration":"7s","aspectRatio":"16:9","resolution":"720p"}'::jsonb,
    'catalog-create-0006')$$,
  '23514', 'Invalid video job request',
  'mock video settings keep their strict allowlist'
);
RESET ROLE;

SELECT * FROM finish();
ROLLBACK;
