-- V1.10.23 — the one way the seven-day clean-up may change a saved row.
-- Applied per environment, in order, from infrastructure/supabase/migrations. Rollback: ROLLBACK_V1.10.23__seven_day_cleanup.sql
--
-- WHAT. No table, no column, no row is changed by this file. It adds:
--   seven_day_only_emptied(old, new)  true when the only difference between two JSON values is texts that became ''
--   seven_day_clear(table, ids, patch, seen)  empties recordings' links and words of the given rows, and nothing else:
--     a fixed list of tables and columns; a column may only become NULL, '' or [] as listed; report data may only lose
--     texts, so a score, a date, a name of a field or the order of a list cannot change, whatever the caller sends.
--     `seen` is the updated_at the caller read: a row touched since then is left alone. Returns the rows changed.
--     For a lesson it also takes the chat about it out of record_history (the older history trigger copies it there).
-- and it teaches four existing rules to step aside for that function, and only for it:
--   child_test_blocks_keep_marks and observation_field_forms_keep_seal refuse every change once a test is marked or a
--     form is sealed, so a child's recording or a lesson quote in a sealed form could never be removed;
--   the updated_at triggers would say an old lesson was touched today: the undelivered-report sweep and the stuck-lesson
--     watchdog go by that time, so a clean-up would send a coach reminders about a visit from last month.
--
-- WHY A FUNCTION. The job runs unattended at night. Checked against the live schema: no existing function does this.
-- The setting app.seven_day_cleanup lives for one call of the function: nothing else sets it, and PostgREST cannot.
--
-- LOCKS. CREATE TRIGGER takes a short lock on eight tables, under a 3 s lock_timeout: if a table is busy the statement
-- gives up and the file is run again. IDEMPOTENT.
-- ORDER: before the job is switched on (app_settings seven_day_cleanup, no row today). Without this file the job refuses
-- to delete anything; its dry run works either way.

SET LOCAL lock_timeout = '3s';

CREATE OR REPLACE FUNCTION public.seven_day_only_emptied(o jsonb, n jsonb) RETURNS boolean
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF o = n THEN RETURN true; END IF;
  IF o IS NULL OR n IS NULL OR jsonb_typeof(o) <> jsonb_typeof(n) THEN RETURN false; END IF;
  CASE jsonb_typeof(o)
    WHEN 'string' THEN
      RETURN n = '""'::jsonb;
    WHEN 'array' THEN
      RETURN jsonb_array_length(o) = jsonb_array_length(n) AND NOT EXISTS (
        SELECT 1 FROM jsonb_array_elements(o) WITH ORDINALITY a(v, i)
        JOIN jsonb_array_elements(n) WITH ORDINALITY b(v, i) USING (i)
        WHERE NOT public.seven_day_only_emptied(a.v, b.v));
    WHEN 'object' THEN
      RETURN (SELECT count(*) FROM jsonb_object_keys(o)) = (SELECT count(*) FROM jsonb_object_keys(n)) AND NOT EXISTS (
        SELECT 1 FROM jsonb_each(o) a LEFT JOIN jsonb_each(n) b ON b.key = a.key
        WHERE b.key IS NULL OR NOT public.seven_day_only_emptied(a.value, b.value));
    ELSE
      RETURN false;
  END CASE;
END $$;

COMMENT ON FUNCTION public.seven_day_only_emptied(jsonb, jsonb) IS
  '[Internal] True when the only difference between two JSON values is texts that became empty. Used by seven_day_clear.';

CREATE OR REPLACE FUNCTION public.seven_day_clear(p_table text, p_ids uuid[], p_patch jsonb, p_seen timestamptz DEFAULT NULL)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  -- null / empty / list: the only value the column may get. words: texts inside may become '', nothing else changes.
  -- mark: {"removed_at": "<time>"}, which also says the lesson is done. The same list in the code:
  -- bot/shared/services/seven-day-cleanup/places.js and lessons.js (a test keeps them the same).
  allowed CONSTANT jsonb := '{
    "coaching_sessions": {"audio_url": "null", "audio_id": "null", "transcript_text": "null", "tokens_raw": "null",
      "silence_markers": "null", "voice_debrief_url": "null", "report_pdf_url": "null", "classroom_photos": "list",
      "analysis_data": "words", "autofill_analysis_data": "words", "conversation_state": "words",
      "prioritized_action": "words", "diarization_data": "mark"},
    "quizzes": {"meta": "words"},
    "observation_field_forms": {"answers": "words", "rumi_moments": "words", "evidence_review": "words", "photos": "list"},
    "video_recommendations": {"moment_quote": "null", "reason_en": "words", "reason_ur": "words", "step_text_query": "words"},
    "audio_sessions": {"audio_url": "null", "transcript": "null"},
    "conversations": {"content": "empty"},
    "lesson_plan_requests": {"full_message": "null"},
    "feature_suggestions": {"message_context": "null"},
    "calls": {"transcript": "null", "context_snapshot": "null"},
    "child_test_blocks": {"audio_r2_key": "null", "audio_r2_keys": "null", "photo_r2_key": "null", "transcript": "null"},
    "pic_lp_sessions": {"pages": "list", "caption": "null", "detected": "null"},
    "exam_check_sessions": {"original_images": "list"},
    "exam_submissions": {"image_urls": "list", "annotated_image_urls": "null", "thumbnail_urls": "null",
      "extracted_text": "null", "extracted_answers": "null"},
    "image_analysis_requests": {"image_url": "empty", "analysis_result": "null"},
    "reading_assessments": {"audio_url": "null", "transcript_text": "null", "word_timestamps": "null",
      "pronunciation_data": "null", "errors": "null", "comprehension_answers": "null", "voice_feedback_url": "null"},
    "attendance_sessions": {"audio_url": "null", "transcript": "null"},
    "report_disputes": {"voice_note_key": "null"}
  }';
  columns jsonb := allowed -> p_table;
  col text;
  val jsonb;
  ok boolean;
  before jsonb;
  names text;
  seen text := '';
  n integer;
BEGIN
  IF columns IS NULL THEN
    RAISE EXCEPTION 'seven_day_clear: table % is not on the list', p_table USING ERRCODE = 'check_violation';
  END IF;
  IF to_regclass('public.' || quote_ident(p_table)) IS NULL OR coalesce(cardinality(p_ids), 0) = 0 THEN
    RETURN 0;
  END IF;

  SELECT string_agg(quote_ident(k), ', ') INTO names FROM jsonb_object_keys(p_patch) k;
  IF names IS NULL THEN RETURN 0; END IF;

  IF p_seen IS NOT NULL THEN seen := ' AND updated_at = $2'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_object_keys(p_patch) k WHERE columns ->> k = 'words') THEN
    IF cardinality(p_ids) <> 1 THEN
      RAISE EXCEPTION 'seven_day_clear: report data is changed one row at a time' USING ERRCODE = 'check_violation';
    END IF;
    EXECUTE format('SELECT to_jsonb(x) FROM (SELECT %s FROM public.%I WHERE id = $1%s FOR UPDATE) x', names, p_table, seen)
      INTO before USING p_ids[1], p_seen;
    IF before IS NULL THEN RETURN 0; END IF;
  END IF;

  FOR col, val IN SELECT * FROM jsonb_each(p_patch) LOOP
    ok := CASE columns ->> col
      WHEN 'null' THEN val = 'null'::jsonb
      WHEN 'empty' THEN val = '""'::jsonb
      WHEN 'list' THEN val = '[]'::jsonb
      WHEN 'words' THEN public.seven_day_only_emptied(before -> col, val)
      WHEN 'mark' THEN jsonb_typeof(val) = 'object' AND val - 'removed_at' = '{}'::jsonb
        AND (val ->> 'removed_at') ~ '^\d{4}-\d{2}-\d{2}T[0-9:.]+Z$'
      ELSE false
    END;
    IF ok IS NOT TRUE THEN
      RAISE EXCEPTION 'seven_day_clear: %.% may not get this value', p_table, col USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;

  PERFORM set_config('app.seven_day_cleanup', 'on', true);
  EXECUTE format('UPDATE public.%I SET (%s) = (SELECT %s FROM jsonb_populate_record(NULL::public.%I, $3)) WHERE id = ANY ($1)%s',
    p_table, names, names, p_table, seen) USING p_ids, p_seen, p_patch;
  GET DIAGNOSTICS n = ROW_COUNT;
  PERFORM set_config('app.seven_day_cleanup', '', true);

  IF p_table = 'coaching_sessions' AND n > 0 AND to_regclass('public.record_history') IS NOT NULL THEN
    UPDATE record_history SET old_vals = old_vals - 'conversation_state', new_vals = new_vals - 'conversation_state'
     WHERE table_name = 'coaching_sessions' AND row_id = ANY (SELECT x::text FROM unnest(p_ids) x)
       AND (old_vals ? 'conversation_state' OR new_vals ? 'conversation_state');
  END IF;
  RETURN n;
END $$;

COMMENT ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) IS
  '[Internal] Empties recordings'' links and words of the given rows: fixed tables and columns, scores cannot change. Called only by the seven-day clean-up (bot/shared/services/seven-day-cleanup).';

REVOKE ALL ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.seven_day_only_emptied(jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.seven_day_clear(text, uuid[], jsonb, timestamptz) TO service_role;

-- The two rules that lock a marked test and a sealed form. Their functions are untouched.
DROP TRIGGER IF EXISTS child_test_blocks_keep_marks ON public.child_test_blocks;
CREATE TRIGGER child_test_blocks_keep_marks BEFORE UPDATE ON public.child_test_blocks FOR EACH ROW
  WHEN (current_setting('app.seven_day_cleanup', true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.child_test_blocks_keep_marks();

DROP TRIGGER IF EXISTS observation_field_forms_keep_seal ON public.observation_field_forms;
CREATE TRIGGER observation_field_forms_keep_seal BEFORE UPDATE ON public.observation_field_forms FOR EACH ROW
  WHEN (current_setting('app.seven_day_cleanup', true) IS DISTINCT FROM 'on')
  EXECUTE FUNCTION public.observation_field_forms_keep_seal();

-- A cleaned row keeps the time it was last touched. BEFORE triggers run in the order of their names, so this one runs
-- after the table's own updated_at trigger.
CREATE OR REPLACE FUNCTION public.seven_day_keep_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := OLD.updated_at;
  RETURN NEW;
END $$;
COMMENT ON FUNCTION public.seven_day_keep_updated_at() IS
  '[Internal] Trigger: a row emptied by seven_day_clear keeps its updated_at, so no reminder or watchdog takes it for new.';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coaching_sessions', 'observation_field_forms', 'child_test_blocks', 'pic_lp_sessions',
    'exam_check_sessions', 'exam_submissions', 'image_analysis_requests', 'reading_assessments'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS zz_seven_day_keep_updated_at ON public.%I', t);
    EXECUTE format('CREATE TRIGGER zz_seven_day_keep_updated_at BEFORE UPDATE ON public.%I FOR EACH ROW
      WHEN (current_setting(''app.seven_day_cleanup'', true) = ''on'') EXECUTE FUNCTION public.seven_day_keep_updated_at()', t);
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
