-- Rollback of V1.10.23. Switch the job off first (app_settings seven_day_cleanup). Rows it already emptied stay empty.
SET LOCAL lock_timeout = '3s';

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['coaching_sessions', 'observation_field_forms', 'child_test_blocks', 'pic_lp_sessions',
    'exam_check_sessions', 'exam_submissions', 'image_analysis_requests', 'reading_assessments'] LOOP
    CONTINUE WHEN to_regclass('public.' || t) IS NULL;
    EXECUTE format('DROP TRIGGER IF EXISTS zz_seven_day_keep_updated_at ON public.%I', t);
  END LOOP;
END $$;
DROP FUNCTION IF EXISTS public.seven_day_keep_updated_at();

DROP TRIGGER IF EXISTS child_test_blocks_keep_marks ON public.child_test_blocks;
CREATE TRIGGER child_test_blocks_keep_marks BEFORE UPDATE ON public.child_test_blocks FOR EACH ROW
  EXECUTE FUNCTION public.child_test_blocks_keep_marks();

DROP TRIGGER IF EXISTS observation_field_forms_keep_seal ON public.observation_field_forms;
CREATE TRIGGER observation_field_forms_keep_seal BEFORE UPDATE ON public.observation_field_forms FOR EACH ROW
  EXECUTE FUNCTION public.observation_field_forms_keep_seal();

DROP FUNCTION IF EXISTS public.seven_day_clear(text, uuid[], jsonb, timestamptz);
DROP FUNCTION IF EXISTS public.seven_day_only_emptied(jsonb, jsonb);

NOTIFY pgrst, 'reload schema';
