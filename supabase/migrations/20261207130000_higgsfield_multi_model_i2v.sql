BEGIN;
-- Keep the provider/model boundary explicit: these are the only new Higgsfield
-- model IDs accepted by the shared video-job lifecycle.
ALTER TABLE public.generation_jobs
  DROP CONSTRAINT generation_jobs_model_check,
  DROP CONSTRAINT generation_jobs_higgsfield_pair_check;
ALTER TABLE public.generation_jobs
  ADD CONSTRAINT generation_jobs_model_check CHECK (model IN (
    'gemini-3.1-flash-image', 'gemini-3-pro-image', 'mock-video-standard', 'mock-video-studio',
    'higgsfield-kling-25-pro-i2v', 'higgsfield-kling-25-standard-i2v',
    'higgsfield-kling-30-standard-i2v', 'higgsfield-kling-30-pro-i2v',
    'higgsfield-kling-30-4k-i2v', 'higgsfield-kling-30-turbo-i2v',
    'higgsfield-seedance-25-i2v', 'higgsfield-kling-40-i2v', 'higgsfield-magi-2-i2v'
  )),
  ADD CONSTRAINT generation_jobs_higgsfield_pair_check CHECK (
    (provider = 'higgsfield') = (model IN (
      'higgsfield-kling-25-pro-i2v', 'higgsfield-kling-25-standard-i2v',
      'higgsfield-kling-30-standard-i2v', 'higgsfield-kling-30-pro-i2v',
      'higgsfield-kling-30-4k-i2v', 'higgsfield-kling-30-turbo-i2v',
      'higgsfield-seedance-25-i2v', 'higgsfield-kling-40-i2v', 'higgsfield-magi-2-i2v'
    ))
  );
DROP INDEX public.generation_jobs_video_claim_idx;
CREATE INDEX generation_jobs_video_claim_idx
  ON public.generation_jobs (available_at, created_at)
  WHERE (provider = 'local_mock' AND model IN ('mock-video-standard', 'mock-video-studio'))
     OR provider = 'higgsfield';
ALTER TABLE public.higgsfield_submission_payloads
  DROP CONSTRAINT higgsfield_submission_payloads_request_url_check;
ALTER TABLE public.higgsfield_submission_payloads
  ADD CONSTRAINT higgsfield_submission_payloads_request_url_check CHECK (
    request_url ~ '^https://api[.]higgsfield[.]ai/(kling-video/v2[.]5-turbo/(standard|pro)/image-to-video|kling-video/v3[.]0/(std|pro|4k)/image-to-video|kling-video/v3[.]0-turbo/image-to-video|bytedance/seedance-2[.]5/image-to-video|kling-video/v4[.]0/image-to-video|sand/magi-2/image-to-video)([?]hf_webhook=https%3A%2F%2F[^[:space:]]+)?$'
  );
-- Replace only the exact model predicates in the already-installed lifecycle
-- functions. Abort transactionally if the installed definitions differ from
-- the reviewed migrations this forward migration depends on.
DO $migration$
DECLARE
  v_definition text;
  v_original text;
  v_model_ids constant text := '''higgsfield-kling-25-pro-i2v'', ''higgsfield-kling-25-standard-i2v'', ''higgsfield-kling-30-standard-i2v'', ''higgsfield-kling-30-pro-i2v'', ''higgsfield-kling-30-4k-i2v'', ''higgsfield-kling-30-turbo-i2v'', ''higgsfield-seedance-25-i2v'', ''higgsfield-kling-40-i2v'', ''higgsfield-magi-2-i2v''';
  v_old text;
  v_new text;
  v_proc regprocedure;
  v_name text;
  v_function_count integer;
BEGIN
  v_proc := 'public.create_video_generation_job(uuid,text,text,jsonb,text)'::regprocedure;
  v_definition := pg_catalog.pg_get_functiondef(v_proc);
  v_original := v_definition;

  v_old := E'  v_is_kling boolean;';
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected Kling model declaration was not found';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old,
    E'  v_is_kling boolean;\n  v_is_higgsfield boolean;');

  v_old := E'  v_is_kling := p_model = ''higgsfield-kling-25-pro-i2v'';\n  v_provider := CASE WHEN v_is_kling THEN ''higgsfield'' ELSE ''local_mock'' END;';
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected provider assignment was not found';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old,
    E'  v_is_higgsfield := p_model IN (' || v_model_ids || E');\n  v_is_kling := p_model = ''higgsfield-kling-25-pro-i2v'';\n  v_provider := CASE WHEN v_is_higgsfield THEN ''higgsfield'' ELSE ''local_mock'' END;');

  v_old := '''mock-video-standard'', ''mock-video-studio'', ''higgsfield-kling-25-pro-i2v''';
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected model allowlist was not found';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old,
    '''mock-video-standard'', ''mock-video-studio'', ' || v_model_ids);

  v_old := $old$
    OR (NOT v_is_kling AND p_settings ->> 'duration' NOT IN ('5s', '8s', '10s', '12s'))
    OR (v_is_kling AND p_settings ->> 'duration' NOT IN ('5', '10'))
    OR (NOT v_is_kling AND (p_settings ->> 'aspectRatio' IS NULL OR p_settings ->> 'aspectRatio' NOT IN ('16:9', '9:16', '1:1')))
    OR (NOT v_is_kling AND (p_settings ->> 'resolution' IS NULL OR p_settings ->> 'resolution' NOT IN ('720p', '1080p')))
    OR (v_is_kling AND (pg_catalog.jsonb_typeof(p_settings -> 'duration') <> 'number'
      OR pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
      OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'))
    OR (v_is_kling AND p_settings ->> 'negative_prompt' IS NOT NULL AND pg_catalog.char_length(p_settings ->> 'negative_prompt') > 2000) THEN
$old$;
  v_new := $new$
    OR (NOT v_is_higgsfield AND p_settings ->> 'duration' NOT IN ('5s', '8s', '10s', '12s'))
    OR (v_is_higgsfield AND CASE
      WHEN pg_catalog.jsonb_typeof(p_settings -> 'duration') = 'number' AND (p_settings ->> 'duration') ~ '^[0-9]{1,2}$'
        THEN (p_settings ->> 'duration')::integer NOT BETWEEN 3 AND 30
      ELSE true END)
    OR (v_is_kling AND p_settings ->> 'duration' NOT IN ('5', '10'))
    OR (NOT v_is_higgsfield AND (p_settings ->> 'aspectRatio' IS NULL OR p_settings ->> 'aspectRatio' NOT IN ('16:9', '9:16', '1:1')))
    OR (NOT v_is_higgsfield AND (p_settings ->> 'resolution' IS NULL OR p_settings ->> 'resolution' NOT IN ('720p', '1080p')))
    OR (v_is_kling AND (pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
      OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'))
    OR (v_is_kling AND p_settings ->> 'negative_prompt' IS NOT NULL AND pg_catalog.char_length(p_settings ->> 'negative_prompt') > 2000)
    OR (p_model = 'higgsfield-kling-25-standard-i2v' AND (
      p_settings ->> 'duration' NOT IN ('5', '10')
      OR pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
      OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'
      OR (p_settings ? 'negative_prompt' AND (pg_catalog.jsonb_typeof(p_settings -> 'negative_prompt') <> 'string'
        OR pg_catalog.char_length(p_settings ->> 'negative_prompt') > 2000))))
    OR (p_model IN ('higgsfield-kling-30-standard-i2v', 'higgsfield-kling-30-pro-i2v', 'higgsfield-kling-30-4k-i2v') AND (
      CASE WHEN (p_settings ->> 'duration') ~ '^[0-9]{1,2}$'
        THEN (p_settings ->> 'duration')::integer NOT BETWEEN 3 AND 15 ELSE true END
      OR (p_settings ? 'cfg_scale' AND (pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
        OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'))))
    OR (p_model = 'higgsfield-kling-30-turbo-i2v' AND (
      CASE WHEN (p_settings ->> 'duration') ~ '^[0-9]{1,2}$'
        THEN (p_settings ->> 'duration')::integer NOT BETWEEN 3 AND 15 ELSE true END
      OR (p_settings ? 'cfg_scale' AND (pg_catalog.jsonb_typeof(p_settings -> 'cfg_scale') <> 'number'
        OR (p_settings ->> 'cfg_scale') !~ '^(0([.][0-9]{1,2})?|1([.]0{1,2})?)$'))
      OR (p_settings ? 'resolution' AND p_settings ->> 'resolution' NOT IN ('720p', '1080p'))))
    OR (p_model = 'higgsfield-seedance-25-i2v' AND (
      CASE WHEN (p_settings ->> 'duration') ~ '^[0-9]{1,2}$'
        THEN (p_settings ->> 'duration')::integer NOT BETWEEN 4 AND 30 ELSE true END
      OR (p_settings ? 'resolution' AND p_settings ->> 'resolution' NOT IN ('480p', '720p', '1080p'))
      OR (p_settings ? 'bitrate_mode' AND p_settings ->> 'bitrate_mode' NOT IN ('standard', 'high'))
      OR (p_settings ? 'generate_audio' AND pg_catalog.jsonb_typeof(p_settings -> 'generate_audio') <> 'boolean')))
    OR (p_model = 'higgsfield-kling-40-i2v' AND (
      (p_settings ? 'resolution' AND p_settings ->> 'resolution' NOT IN ('720p', '1080p'))))
    OR (p_model = 'higgsfield-magi-2-i2v' AND (
      CASE WHEN (p_settings ->> 'duration') ~ '^[0-9]{1,2}$'
        THEN (p_settings ->> 'duration')::integer NOT BETWEEN 4 AND 30 ELSE true END
      OR (p_settings ? 'aspect_ratio' AND p_settings ->> 'aspect_ratio' NOT IN ('21:9', '16:9', '4:3', '1:1', '3:4', '9:16'))
      OR (p_settings ? 'generate_audio' AND pg_catalog.jsonb_typeof(p_settings -> 'generate_audio') <> 'boolean')
      OR (p_settings ? 'seed' AND (pg_catalog.jsonb_typeof(p_settings -> 'seed') <> 'number'
        OR (p_settings ->> 'seed') !~ '^[0-9]{1,10}$'
        OR CASE WHEN (p_settings ->> 'seed') ~ '^[0-9]{1,10}$'
          THEN (p_settings ->> 'seed')::numeric > 4294967295 ELSE true END)))) THEN
$new$;
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected video model validation block was not found';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);

  v_old := $old$IF (NOT v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 4 AND 5
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'aspectRatio', 'resolution', 'motionOption'))
    OR (p_settings ? 'motionOption' AND (pg_catalog.jsonb_typeof(p_settings -> 'motionOption') <> 'string'
      OR pg_catalog.char_length(p_settings ->> 'motionOption') > 64))))
    OR (v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 3 AND 4
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale', 'negative_prompt'))
    OR (p_settings ? 'negative_prompt' AND pg_catalog.jsonb_typeof(p_settings -> 'negative_prompt') <> 'string'))) THEN$old$;
  v_new := $new$IF (NOT v_is_higgsfield AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 4 AND 5
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'aspectRatio', 'resolution', 'motionOption'))
    OR (p_settings ? 'motionOption' AND (pg_catalog.jsonb_typeof(p_settings -> 'motionOption') <> 'string'
      OR pg_catalog.char_length(p_settings ->> 'motionOption') > 64))))
    OR (v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 3 AND 4
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale', 'negative_prompt'))
    OR (p_settings ? 'negative_prompt' AND pg_catalog.jsonb_typeof(p_settings -> 'negative_prompt') <> 'string')))
    OR (v_is_higgsfield AND NOT v_is_kling AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 8
    OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
      WHERE key.name NOT IN ('sourceAsset', 'duration', 'resolution', 'aspect_ratio', 'cfg_scale', 'negative_prompt', 'generate_audio', 'bitrate_mode', 'seed'))))
    OR (p_model = 'higgsfield-kling-25-standard-i2v' AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 4
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale', 'negative_prompt'))))
    OR (p_model IN ('higgsfield-kling-30-standard-i2v', 'higgsfield-kling-30-pro-i2v', 'higgsfield-kling-30-4k-i2v') AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 3
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale'))))
    OR (p_model = 'higgsfield-kling-30-turbo-i2v' AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 4
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'cfg_scale', 'resolution'))))
    OR (p_model = 'higgsfield-seedance-25-i2v' AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 5
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'resolution', 'bitrate_mode', 'generate_audio'))))
    OR (p_model = 'higgsfield-kling-40-i2v' AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 3
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'resolution'))))
    OR (p_model = 'higgsfield-magi-2-i2v' AND ((SELECT pg_catalog.count(*) FROM pg_catalog.jsonb_object_keys(p_settings)) NOT BETWEEN 2 AND 5
      OR EXISTS (SELECT 1 FROM pg_catalog.jsonb_object_keys(p_settings) AS key(name)
        WHERE key.name NOT IN ('sourceAsset', 'duration', 'aspect_ratio', 'generate_audio', 'seed')))) THEN$new$;
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
    RAISE EXCEPTION 'Expected video settings allowlist was not found';
  END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, v_new);
  IF v_definition = v_original THEN RAISE EXCEPTION 'No video RPC changes were produced'; END IF;
  EXECUTE v_definition;

  SELECT pg_catalog.count(*) INTO v_function_count
  FROM pg_catalog.pg_proc AS p
  JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = p.pronamespace
  WHERE namespace.nspname = 'public'
    AND p.proname IN (
      'advance_video_generation_job', 'request_video_generation_cancellation',
      'store_higgsfield_submission_payload', 'record_higgsfield_provider_metadata',
      'resolve_video_generation_cancellation_race', 'settle_higgsfield_cancellation',
      'record_higgsfield_webhook_event'
    );
  IF v_function_count <> 7 THEN
    RAISE EXCEPTION 'Expected 7 Higgsfield lifecycle functions; found %', v_function_count;
  END IF;

  FOR v_proc IN
    SELECT p.oid::regprocedure
    FROM pg_catalog.pg_proc AS p
    JOIN pg_catalog.pg_namespace AS namespace ON namespace.oid = p.pronamespace
    WHERE namespace.nspname = 'public'
      AND p.proname IN (
        'advance_video_generation_job', 'request_video_generation_cancellation',
        'store_higgsfield_submission_payload', 'record_higgsfield_provider_metadata',
        'resolve_video_generation_cancellation_race', 'settle_higgsfield_cancellation',
        'record_higgsfield_webhook_event'
      )
  LOOP
    v_definition := pg_catalog.pg_get_functiondef(v_proc);
    v_original := v_definition;
    SELECT proc.proname INTO v_name
    FROM pg_catalog.pg_proc AS proc
    WHERE proc.oid = v_proc::oid;
    v_old := 'job.model = ''higgsfield-kling-25-pro-i2v''';
    IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
      RAISE EXCEPTION 'Expected model predicate was not found in %', v_proc;
    END IF;
    v_definition := pg_catalog.replace(v_definition, v_old,
      'job.model IN (' || v_model_ids || ')');
    IF v_name = 'store_higgsfield_submission_payload' THEN
      v_old := 'kling-video/v2[.]5-turbo/pro/image-to-video';
      IF pg_catalog.strpos(v_definition, v_old) = 0 THEN
        RAISE EXCEPTION 'Expected endpoint validator was not found in %', v_proc;
      END IF;
      v_definition := pg_catalog.replace(v_definition, v_old,
        '(kling-video/v2[.]5-turbo/(standard|pro)/image-to-video|kling-video/v3[.]0/(std|pro|4k)/image-to-video|kling-video/v3[.]0-turbo/image-to-video|bytedance/seedance-2[.]5/image-to-video|kling-video/v4[.]0/image-to-video|sand/magi-2/image-to-video)');
    END IF;
    IF v_definition = v_original THEN RAISE EXCEPTION 'No model predicate changed for %', v_proc; END IF;
    EXECUTE v_definition;
  END LOOP;

  v_proc := 'public.claim_video_generation_job(integer,uuid,text)'::regprocedure;
  v_definition := pg_catalog.pg_get_functiondef(v_proc);
  v_old := 'OR (job.provider = ''higgsfield'' AND job.model = ''higgsfield-kling-25-pro-i2v'')';
  IF pg_catalog.strpos(v_definition, v_old) = 0 THEN RAISE EXCEPTION 'Expected worker claim predicate was not found'; END IF;
  v_definition := pg_catalog.replace(v_definition, v_old, 'OR job.provider = ''higgsfield''');
  EXECUTE v_definition;
END;
$migration$;
COMMENT ON FUNCTION public.create_video_generation_job(uuid, text, text, jsonb, text) IS
  'Creates owner-authorized mock or explicitly registered Higgsfield I2V jobs with a validated private source image and idempotency lock.';
COMMIT;
