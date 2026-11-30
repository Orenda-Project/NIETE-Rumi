-- ROLLBACK V1.10.15 — puts back ab_tracker_metric_rows exactly as V1.10.7 made it (no child_came_back_7d branch).
-- Same signature, STABLE / SECURITY INVOKER / 30 s, same grants. Rows already written for child_came_back_7d stay in
-- ab_rollup_unit_period; the rollup then gets an error for that measure and leaves them as they are.
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.

-- One test x one measure x a window of Pakistan days -> jsonb rows {arm, unit_id, block, period_kind, period, n, s, ss}.
-- The measures (workspace catalogue .claude/skills/ab-testing/reference/metrics/<id>.sql says the same):
--   plan_fidelity                  unit x day: scored lesson-plan fidelity of AI-coach and coach-visit sessions (0-100)
--   teachers_coming_back           unit x week (Monday): a weekly SHARE in points. n = the unit's teachers, s = 100 x
--                                  those who took a plan (WhatsApp send or app open); a row for every week, zeros kept
--   child_quiz_objectives_secured  unit x day, child level: each child's share of quiz objectives secured that day
--   send_failures                  unit x day: lesson-plan sends, 1 = failed (a stop-rule measure)
CREATE OR REPLACE FUNCTION public.ab_tracker_metric_rows(p_test_id text, p_metric_id text, p_from date, p_to date)
  RETURNS jsonb
  LANGUAGE plpgsql STABLE SECURITY INVOKER SET statement_timeout = '30s'
  AS $$
DECLARE
  v_kind text;
  v_from timestamptz := (p_from::timestamp AT TIME ZONE 'Asia/Karachi');
  v_to   timestamptz := ((p_to + 1)::timestamp AT TIME ZONE 'Asia/Karachi');
  v_out  jsonb;
BEGIN
  SELECT c.unit_kind INTO v_kind FROM public.ab_card_lock c WHERE c.test_id = p_test_id;
  IF v_kind IS NULL THEN RAISE EXCEPTION 'ab_tracker_metric_rows: unknown test %', p_test_id; END IF;
  IF p_to < p_from OR p_to - p_from > 62 THEN RAISE EXCEPTION 'ab_tracker_metric_rows: the window must be 1 to 63 days'; END IF;

  IF p_metric_id = 'plan_fidelity' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), x AS (
      SELECT t.arm, t.unit_id, t.block, (c.created_at AT TIME ZONE 'Asia/Karachi')::date AS d,
             (c.analysis_data #>> '{lp_fidelity,fidelity_pct}')::double precision AS v
        FROM t JOIN public.coaching_sessions c ON c.user_id = t.teacher_id
       WHERE c.created_at >= v_from AND c.created_at < v_to
         AND (c.observation_type IS NULL OR c.observation_type = 'leader_observation')
         AND c.analysis_data #>> '{lp_fidelity,status}' = 'ok'
         AND jsonb_typeof(c.analysis_data #> '{lp_fidelity,fidelity_pct}') = 'number'
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT x.arm, x.unit_id, x.block, 'day' AS period_kind, x.d AS period, count(*) AS n, sum(x.v) AS s, sum(x.v * x.v) AS ss
        FROM x GROUP BY x.arm, x.unit_id, x.block, x.d) r;

  ELSIF p_metric_id = 'teachers_coming_back' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), took AS (
      SELECT d.user_id AS teacher_id, d.created_at AS at
        FROM t JOIN public.niete_lp_downloads d ON d.user_id = t.teacher_id
       WHERE d.status = 'sent' AND d.created_at >= v_from AND d.created_at < v_to
      UNION ALL
      SELECT o.user_id, o.opened_at
        FROM t JOIN public.niete_lp_opens o ON o.user_id = t.teacher_id
       WHERE o.plan_kind = 'k5' AND o.source IN ('viewer', 'external') AND o.opened_at >= v_from AND o.opened_at < v_to
    ), wk AS (
      SELECT DISTINCT took.teacher_id, date_trunc('week', took.at AT TIME ZONE 'Asia/Karachi')::date AS wk FROM took
    ), hit AS (
      SELECT t.unit_id, wk.wk, count(*) AS takers FROM wk JOIN t ON t.teacher_id = wk.teacher_id GROUP BY t.unit_id, wk.wk
    ), roster AS (
      SELECT t.arm, t.unit_id, t.block, count(*) AS teachers FROM t GROUP BY t.arm, t.unit_id, t.block
    ), weeks AS (
      SELECT g::date AS wk FROM generate_series(date_trunc('week', p_from::timestamp), p_to::timestamp, interval '1 week') g
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT ro.arm, ro.unit_id, ro.block, 'week' AS period_kind, weeks.wk AS period, ro.teachers AS n,
             (100.0 * coalesce(h.takers, 0))::double precision AS s, (10000.0 * coalesce(h.takers, 0))::double precision AS ss
        FROM roster ro CROSS JOIN weeks LEFT JOIN hit h ON h.unit_id = ro.unit_id AND h.wk = weeks.wk) r;

  ELSIF p_metric_id = 'child_quiz_objectives_secured' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), s AS (
      SELECT t.arm, t.unit_id, t.block, qs.id AS session_id, qs.student_id,
             (qs.created_at AT TIME ZONE 'Asia/Karachi')::date AS d
        FROM t JOIN public.quizzes q ON q.teacher_id = t.teacher_id
        JOIN public.quiz_sessions qs ON qs.quiz_id = q.id
       WHERE qs.created_at >= v_from AND qs.created_at < v_to
         AND qs.invited_by_student_id IS NULL AND qs.student_id IS NOT NULL
         AND (qs.user_id IS NULL OR qs.user_id <> q.teacher_id)
    ), obj AS (
      SELECT s.arm, s.unit_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3) AS objective,
             bool_and(coalesce(a.is_correct, false)) AS secured
        FROM s JOIN public.quiz_answers a ON a.session_id = s.session_id
        JOIN public.quiz_questions qq ON qq.id = a.question_id
       WHERE qq.external_id LIKE 'tq:%'
       GROUP BY s.arm, s.unit_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3)
    ), kid AS (
      SELECT obj.arm, obj.unit_id, obj.block, obj.d, obj.student_id,
             avg(CASE WHEN obj.secured THEN 1.0 ELSE 0.0 END)::double precision AS v
        FROM obj GROUP BY obj.arm, obj.unit_id, obj.block, obj.d, obj.student_id
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT kid.arm, kid.unit_id, kid.block, 'day' AS period_kind, kid.d AS period, count(*) AS n,
             sum(kid.v) AS s, sum(kid.v * kid.v) AS ss
        FROM kid GROUP BY kid.arm, kid.unit_id, kid.block, kid.d) r;

  ELSIF p_metric_id = 'send_failures' THEN
    WITH t AS (SELECT * FROM public.ab_tracker_unit_teachers(p_test_id, v_kind)), x AS (
      SELECT t.arm, t.unit_id, t.block, (d.created_at AT TIME ZONE 'Asia/Karachi')::date AS d,
             CASE WHEN d.status = 'sent' THEN 0.0 ELSE 1.0 END::double precision AS v
        FROM t JOIN public.niete_lp_downloads d ON d.user_id = t.teacher_id
       WHERE d.created_at >= v_from AND d.created_at < v_to
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT x.arm, x.unit_id, x.block, 'day' AS period_kind, x.d AS period, count(*) AS n, sum(x.v) AS s, sum(x.v * x.v) AS ss
        FROM x GROUP BY x.arm, x.unit_id, x.block, x.d) r;

  ELSE
    RAISE EXCEPTION 'ab_tracker_metric_rows: unknown metric %', p_metric_id;
  END IF;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
