-- V1.10.16 — the A/B tracker reads child_quiz_objectives_secured for a phone_group test (bd-ek4vxb.3). Needs V1.10.15.
-- Versioned migration. Applied per environment, in order, from infrastructure/supabase/migrations.
--
-- WHY. ict-quiz-practice-door (unit phone_group) guards on child_quiz_objectives_secured, but that branch finds its
-- children through ab_tracker_unit_teachers, which returns nothing for a phone_group test, so the guard read zero rows.
-- WHAT. ab_tracker_metric_rows is replaced, unchanged except for one new branch ahead of the school/teacher one:
-- child_quiz_objectives_secured when the test's unit_kind is phone_group. The school/teacher branch and every other
-- measure are byte for byte as in V1.10.15. Signature, STABLE / SECURITY INVOKER / 30 s and grants unchanged.
--   Children: the test's ledger rows (ab_assignment, unit_id = the child); unit = the phone group, keyed as in
--   child_came_back_7d. Sessions: after the child's arm was set, on a teacher's quiz, never a practice quiz, never an
--   invited player or the teacher's own preview. Value in points (0-100), the unit the card's SD and margin use.
--   A group whose children sit in two arms gives no row rather than a split one.
-- WRITES. None: a read function, run on the replica by the rollup (bot/shared/services/ab-tracker/).
-- DATA CLASSIFICATION (D6): '[Internal]' — test ids, unit ids, arm labels and counts. No name, phone or mark.
-- OWNER (D7): the workspace A/B tracker (ab-testing skill), on the NIETE-Rumi platform.
-- IDEMPOTENT. CREATE OR REPLACE. Rollback: ROLLBACK_V1.10.16__ab_tracker_objectives_phone_group.sql
-- One RPC call from the migration runner = one transaction; no BEGIN/COMMIT.

-- One test x one measure x a window of Pakistan days -> jsonb rows {arm, unit_id, block, period_kind, period, n, s, ss}.
-- The measures (workspace catalogue .claude/skills/ab-testing/reference/metrics/<id>.sql says the same):
--   plan_fidelity                  unit x day: scored lesson-plan fidelity of AI-coach and coach-visit sessions (0-100)
--   teachers_coming_back           unit x week (Monday): a weekly SHARE in points. n = the unit's teachers, s = 100 x
--                                  those who took a plan (WhatsApp send or app open); a row for every week, zeros kept
--   child_quiz_objectives_secured  unit x day, child level: each child's share of quiz objectives secured that day
--   send_failures                  unit x day: lesson-plan sends, 1 = failed (a stop-rule measure)
--   child_came_back_7d             phone group x day of first finish (phone_group tests only): per child, 100 if they
--                                  finished another quiz on the 7 days after the day their arm was assigned, else 0.
--                                  Only days whose 7 follow-up days are over (d0 + 7 < today): never a partial value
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

  ELSIF p_metric_id = 'child_quiz_objectives_secured' AND v_kind = 'phone_group' THEN
    -- A phone_group test has no teacher roster (ab_tracker_unit_teachers gives it nothing): its children are its
    -- ledger rows (ab_assignment, unit_id = the child). Unit = the phone group, keyed as in child_came_back_7d.
    -- Only sessions after the child's arm was set (the first quiz is played before it), on teachers' quizzes, never
    -- a practice quiz (that is what arm B adds). Value in points: 100 = every objective secured that day.
    WITH a AS (
      SELECT x.arm, x.unit_id AS student_id, x.assigned_at, coalesce(x.block, 'st:' || x.unit_id::text) AS block,
             CASE WHEN x.block ~ '^pg:[0-9a-f]{32}$' THEN substr(x.block, 4)::uuid
                  WHEN x.block ~ '^st:[0-9a-f-]{36}$' THEN substr(x.block, 4)::uuid
                  WHEN x.block IS NULL THEN x.unit_id
                  ELSE md5(x.block)::uuid END AS group_id
        FROM public.ab_assignment x
       WHERE x.test_id = p_test_id AND x.assigned_at < v_to
    ), s AS (
      SELECT a.arm, a.group_id, a.block, qs.id AS session_id, a.student_id,
             (qs.created_at AT TIME ZONE 'Asia/Karachi')::date AS d
        FROM a JOIN public.quiz_sessions qs ON qs.student_id = a.student_id
        JOIN public.quizzes q ON q.id = qs.quiz_id
       WHERE qs.created_at >= v_from AND qs.created_at < v_to
         AND qs.created_at > a.assigned_at
         AND qs.invited_by_student_id IS NULL AND q.teacher_id IS NOT NULL
         AND (qs.user_id IS NULL OR qs.user_id <> q.teacher_id)
         AND coalesce(q.meta->>'kind', '') <> 'practice'
    ), obj AS (
      SELECT s.arm, s.group_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3) AS objective,
             bool_and(coalesce(ans.is_correct, false)) AS secured
        FROM s JOIN public.quiz_answers ans ON ans.session_id = s.session_id
        JOIN public.quiz_questions qq ON qq.id = ans.question_id
       WHERE qq.external_id LIKE 'tq:%'
       GROUP BY s.arm, s.group_id, s.block, s.d, s.student_id, split_part(qq.external_id, ':', 3)
    ), kid AS (
      SELECT obj.arm, obj.group_id, obj.block, obj.d, obj.student_id,
             (100.0 * avg(CASE WHEN obj.secured THEN 1.0 ELSE 0.0 END))::double precision AS v
        FROM obj GROUP BY obj.arm, obj.group_id, obj.block, obj.d, obj.student_id
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT min(kid.arm) AS arm, kid.group_id AS unit_id, kid.block, 'day' AS period_kind, kid.d AS period, count(*) AS n,
             sum(kid.v) AS s, sum(kid.v * kid.v) AS ss
        FROM kid GROUP BY kid.group_id, kid.block, kid.d HAVING count(DISTINCT kid.arm) = 1) r;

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

  ELSIF p_metric_id = 'child_came_back_7d' THEN
    -- The ledger row (ab_assignment, unit_id = the child) is written at the end of the child's first finished quiz,
    -- so d0, the Pakistan day of assigned_at, is the first-finish day. The card's unit is the phone group (block
    -- 'pg:<32 hex>', or 'st:<child uuid>' when the child has no bound phone): that key is the row's unit_id.
    WITH a AS (
      SELECT x.arm, x.unit_id AS student_id, coalesce(x.block, 'st:' || x.unit_id::text) AS block,
             CASE WHEN x.block ~ '^pg:[0-9a-f]{32}$' THEN substr(x.block, 4)::uuid
                  WHEN x.block ~ '^st:[0-9a-f-]{36}$' THEN substr(x.block, 4)::uuid
                  WHEN x.block IS NULL THEN x.unit_id
                  ELSE md5(x.block)::uuid END AS group_id,
             (x.assigned_at AT TIME ZONE 'Asia/Karachi')::date AS d0
        FROM public.ab_assignment x
       WHERE v_kind = 'phone_group' AND x.test_id = p_test_id
         AND x.assigned_at >= v_from AND x.assigned_at < v_to
         AND (x.assigned_at AT TIME ZONE 'Asia/Karachi')::date + 7 < (now() AT TIME ZONE 'Asia/Karachi')::date
    ), back AS (
      SELECT DISTINCT a.student_id
        FROM a JOIN public.quiz_sessions qs ON qs.student_id = a.student_id
        JOIN public.quizzes q ON q.id = qs.quiz_id
       WHERE qs.status = 'completed'
         AND qs.completed_at >= ((a.d0 + 1)::timestamp AT TIME ZONE 'Asia/Karachi')
         AND qs.completed_at < ((a.d0 + 8)::timestamp AT TIME ZONE 'Asia/Karachi')
         AND qs.invited_by_student_id IS NULL AND q.teacher_id IS NOT NULL
         AND (qs.user_id IS NULL OR qs.user_id <> q.teacher_id)
         AND coalesce(q.meta->>'kind', '') <> 'practice'
    ), kid AS (
      SELECT a.arm, a.group_id, a.block, a.d0, CASE WHEN b.student_id IS NULL THEN 0.0 ELSE 1.0 END::double precision AS v
        FROM a LEFT JOIN back b ON b.student_id = a.student_id
    )
    SELECT coalesce(jsonb_agg(r ORDER BY r.unit_id, r.period), '[]'::jsonb) INTO v_out FROM (
      SELECT min(kid.arm) AS arm, kid.group_id AS unit_id, kid.block, 'day' AS period_kind, kid.d0 AS period, count(*) AS n,
             100.0 * sum(kid.v) AS s, 10000.0 * sum(kid.v) AS ss
        FROM kid GROUP BY kid.group_id, kid.block, kid.d0 HAVING count(DISTINCT kid.arm) = 1) r;

  ELSE
    RAISE EXCEPTION 'ab_tracker_metric_rows: unknown metric %', p_metric_id;
  END IF;
  RETURN v_out;
END;
$$;

REVOKE ALL ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.ab_tracker_metric_rows(text, text, date, date) TO service_role;

NOTIFY pgrst, 'reload schema';
