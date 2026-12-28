#!/usr/bin/env python3
"""Stdlib assert tests for niete_training_db env/creds resolution.
Run: python3 test_niete_training_db.py

Regression cover for bd-2759: the tool read NIETE-Rumi/.env unconditionally, so a
run whose e2e target was STAGING seeded the PROD Supabase — a wrong-DB write that
also silently did nothing to the bot under test.
"""
import os
import tempfile
import niete_training_db as t


def test_project_ref_parsed_from_url():
    assert t._project_ref("https://rpqkekcfvumypldbejhp.supabase.co") == "rpqkekcfvumypldbejhp"
    assert t._project_ref("https://ihzciabopbttygxxgrkm.supabase.co/") == "ihzciabopbttygxxgrkm"


def test_known_refs_are_pinned_per_env():
    assert t.ENV_REFS["staging"] == "rpqkekcfvumypldbejhp"
    assert t.ENV_REFS["prod"] == "ihzciabopbttygxxgrkm"


def test_default_env_follows_targets_yaml_default_profile():
    # whatsapp-targets.yaml default_profile: niete-sandbox -> env: sandbox (the landing
    # branch's environment since the sandbox -> staging -> main flow of 2026-09-09).
    assert t._default_env() == "sandbox"


def test_sandbox_is_a_known_env_with_its_own_ref_and_creds_file():
    """bd-yd11o: the suite drives the SANDBOX bot now. Its Supabase project is distinct from
    staging's and prod's, and its creds live in keys/niete-sandbox.env — never the staging file."""
    assert t.ENV_REFS["sandbox"] == "olvritwoqujtjvwfulbh"
    names = [os.path.basename(p) for p in t._env_candidates("sandbox")]
    assert "niete-sandbox.env" in names, names
    assert ".env.sandbox" in names, names
    assert "niete-staging.env" not in names, names
    t._assert_ref("sandbox", "https://olvritwoqujtjvwfulbh.supabase.co")   # no raise
    try:
        t._assert_ref("sandbox", "https://rpqkekcfvumypldbejhp.supabase.co")  # staging creds under --env sandbox
    except SystemExit as e:
        assert "staging" in str(e).lower() or "rpqkekcfvumypldbejhp" in str(e)
        return
    raise AssertionError("expected SystemExit when sandbox env resolves staging creds")


def test_ref_guard_accepts_matching_ref():
    t._assert_ref("staging", "https://rpqkekcfvumypldbejhp.supabase.co")   # no raise
    t._assert_ref("prod", "https://ihzciabopbttygxxgrkm.supabase.co")      # no raise


def test_ref_guard_aborts_on_wrong_db():
    """The bd-2759 bug: env=staging but the creds point at prod -> must abort."""
    try:
        t._assert_ref("staging", "https://ihzciabopbttygxxgrkm.supabase.co")
    except SystemExit as e:
        assert "prod" in str(e).lower() or "ihzciabopbttygxxgrkm" in str(e)
        return
    raise AssertionError("expected SystemExit when staging env resolves prod creds")


def test_env_file_candidates_differ_by_env():
    stg = [os.path.basename(p) for p in t._env_candidates("staging")]
    prd = [os.path.basename(p) for p in t._env_candidates("prod")]
    assert ".env.staging" in stg, stg
    assert ".env.staging" not in prd, prd
    assert ".env" in prd, prd


def test_keys_dir_is_searched_first():
    """Project convention (root CLAUDE.md): credentials live under keys/ at the
    project root, which is gitignored. That must win over the repo dotenvs."""
    for env, fname in (("staging", "niete-staging.env"), ("prod", "niete-prod.env")):
        cands = t._env_candidates(env)
        assert os.path.basename(cands[0]) == fname, cands
        assert os.path.basename(os.path.dirname(cands[0])) == "keys", cands


def test_upsert_path_carries_on_conflict():
    """bd-2760: PostgREST only treats `Prefer: resolution=merge-duplicates` as an
    upsert when the request also names the conflict target via `on_conflict`.
    Without it, seeding an account that already has progress rows 409s."""
    path = t._upsert_path("teacher_training_progress", ["user_id", "module_id"])
    assert path.startswith("/rest/v1/teacher_training_progress?"), path
    assert "on_conflict=user_id,module_id" in path, path


def test_no_hardcoded_driver_number_anywhere():
    """bd-2767 / bd-2748: the driver is resolved at runtime from the runner's own linked
    session. A hardcoded phone default meant a bare `lookup` silently read one specific
    person's account — and would keep doing so on a teammate's machine."""
    src = open(os.path.join(os.path.dirname(os.path.abspath(t.__file__)),
                            "niete_training_db.py"), encoding="utf-8").read()
    import re as _re
    hits = _re.findall(r"\b92\d{10}\b", src)
    assert not hits, "hardcoded driver number(s) in niete_training_db.py: %s" % sorted(set(hits))


def test_lookup_requires_an_explicit_phone():
    """`lookup` must not fall back to anyone's number."""
    import argparse
    parser = None
    try:
        t.main.__globals__  # noqa - just asserting the module imported
    except Exception:
        pass
    src = open(os.path.join(os.path.dirname(os.path.abspath(t.__file__)),
                            "niete_training_db.py"), encoding="utf-8").read()
    assert 'sub.add_parser("lookup"' in src
    line = next(l for l in src.splitlines() if 'sub.add_parser("lookup"' in l)
    assert "default=" not in line, "lookup --phone must have no default: %s" % line.strip()
    assert "required=True" in line, "lookup --phone must be required: %s" % line.strip()


def test_creds_read_from_explicit_file():
    with tempfile.NamedTemporaryFile("w", suffix=".env", delete=False) as fh:
        fh.write("SUPABASE_URL=https://rpqkekcfvumypldbejhp.supabase.co\n")
        fh.write("SUPABASE_SERVICE_ROLE_KEY=fake-key-value\n")
        path = fh.name
    try:
        url, key = t._read_env_file(path)
        assert url == "https://rpqkekcfvumypldbejhp.supabase.co"
        assert key == "fake-key-value"
    finally:
        os.unlink(path)


def test_sandbox_env_is_pinned_to_its_own_project_and_creds_file():
    # The local mock E2E lane runs the bot against the SANDBOX Supabase (keys/niete-sandbox.env),
    # never staging or prod. The ref guard must know it, and the creds search must find it.
    assert t.ENV_REFS["sandbox"] == "olvritwoqujtjvwfulbh"
    t._assert_ref("sandbox", "https://olvritwoqujtjvwfulbh.supabase.co")   # no raise
    cands = t._env_candidates("sandbox")
    assert any(c.endswith(os.path.join("keys", "niete-sandbox.env")) for c in cands), cands


def test_module_answer_key_resolves_the_correct_option_text_per_question():
    # The module-check driver (training.cjs) answers each served question from this key: it matches
    # the question text, then taps the list row whose text is the correct option. Multi-answer keys
    # ("1,3") come back as a list so the driver picks every option and then Done.
    import io, contextlib, json as _json
    calls = []
    def fake_get(creds, table, q):
        calls.append((table, q))
        if table == "training_modules":
            return [{"id": 12, "title": "Entry & Exit Routines"}]
        if table == "training_questions":
            return [{"id": 1, "question_text": "Which routine comes first?", "options": ["Planning", "Entry and exit procedures", "Grading"], "correct_option": "2"},
                    {"id": 2, "question_text": "Pick every classroom rule.", "options": [{"text": "Be kind"}, {"text": "Shout"}, {"text": "Listen"}], "correct_option": "1,3"}]
        raise AssertionError("unexpected table " + table)
    orig = t._get; t._get = fake_get
    try:
        buf = io.StringIO()
        class A: module = None; title = "Entry & Exit"
        with contextlib.redirect_stdout(buf):
            t.cmd_module_answer_key(("u", "k"), A())
        out = _json.loads(buf.getvalue())
    finally:
        t._get = orig
    assert out["module"] == {"id": 12, "title": "Entry & Exit Routines"}
    assert out["questions"][0] == {"q": "Which routine comes first?", "correct": ["Entry and exit procedures"], "correct_index": [2], "multi": False}
    assert out["questions"][1] == {"q": "Pick every classroom rule.", "correct": ["Be kind", "Listen"], "correct_index": [1, 3], "multi": True}
    assert any("title=ilike" in q for tbl, q in calls if tbl == "training_modules")   # resolved by title prefix, as the picker shows it


def test_local_env_is_known_and_only_ever_localhost():
    """bd-z3ze4: the mock lane's per-run local database. `--env local` resolves ONLY from
    NIETE_LOCAL_SUPABASE_* (set by run-suite.sh from the run's db.env) and only a 127.0.0.1 /
    localhost URL passes — a sandbox, staging or prod URL under --env local is refused, and a
    localhost URL under --env sandbox is refused too."""
    assert "local" in t.ENV_REFS
    assert t._project_ref("http://127.0.0.1:54321") == "local"
    assert t._project_ref("http://localhost:54321/") == "local"
    assert t._env_candidates("local") == []      # never keys/niete-local.env: that file carries the SANDBOX url
    t._assert_ref("local", "http://127.0.0.1:54321")   # no raise
    for env, url in (("local", "https://olvritwoqujtjvwfulbh.supabase.co"),
                     ("local", "https://ihzciabopbttygxxgrkm.supabase.co"),
                     ("sandbox", "http://127.0.0.1:54321")):
        try:
            t._assert_ref(env, url)
        except SystemExit:
            continue
        raise AssertionError("%s accepted %s" % (env, url))


def test_local_env_creds_come_from_env_vars_only():
    saved = {k: os.environ.pop(k, None) for k in ("NIETE_LOCAL_SUPABASE_URL", "NIETE_LOCAL_SUPABASE_SERVICE_ROLE_KEY")}
    try:
        try:
            t._creds("local")
            raise AssertionError("resolved local creds with no NIETE_LOCAL_* set")
        except SystemExit:
            pass
        os.environ["NIETE_LOCAL_SUPABASE_URL"] = "http://127.0.0.1:54321/"
        os.environ["NIETE_LOCAL_SUPABASE_SERVICE_ROLE_KEY"] = "k"
        assert t._creds("local") == ("http://127.0.0.1:54321", "k")
    finally:
        for k, v in saved.items():
            os.environ.pop(k, None)
            if v is not None:
                os.environ[k] = v


def _seed_class_quiz_rows(**flags):
    """Run cmd_seed_class_quiz against a fake REST layer; return the quiz_questions rows it POSTs."""
    import io, contextlib
    posted = {}
    def fake_req(method, path, creds, body=None, prefer=None):
        table = path.split("/rest/v1/")[1].split("?")[0]
        if method == "POST": posted.setdefault(table, []).extend(body or [])
        if table == "quizzes" and method == "POST": return [{"id": "11111111-1111-4111-8111-111111111111"}], 201
        if table == "quiz_share_codes": return [{"id": "22222222-2222-4222-8222-222222222222"}], 201
        return None, 204
    o_req, o_get, o_uid = t._req, t._get, t._uid
    t._req = fake_req; t._get = lambda c, tbl, q: [{"name": "E2E Driver"}]; t._uid = lambda c, p: "u1"
    try:
        class A: phone = "923000000000"; restore = False; yes_write = True; broken_q = False; topic = None; child_prefix = None; language = flags.get("language", "ur"); media_language = flags.get("media_language", False)
        with contextlib.redirect_stdout(io.StringIO()):
            t.cmd_seed_class_quiz(("u", "k"), A())
    finally:
        t._req, t._get, t._uid = o_req, o_get, o_uid
    return posted["quiz_questions"]


def test_seed_class_quiz_media_language_stamps_rows_like_a_generated_quiz():
    # bd-kbo9h0.31.11: a generated quiz's rows carry media.language (transcript-quiz-generate applyMedia), and the child's
    # wrong-answer line is picked by it (video-quiz-render finishAnswerPhase vqWrongFallback). The seed wrote media NULL,
    # so its Urdu quiz answered a wrong tap in English — a seed artifact, not what an Urdu child of a real quiz sees.
    rows = _seed_class_quiz_rows(language="ur", media_language=True)
    assert all((r["media"] or {}).get("language") == "ur" for r in rows), [r["media"] for r in rows]


def test_seed_class_quiz_rows_unchanged_without_the_flag():
    # training.cjs (T38-T58) seeds without the flag and is judged against today's rows: they must stay media NULL.
    rows = _seed_class_quiz_rows(language="ur")
    assert all(r["media"] is None for r in rows), [r["media"] for r in rows]


def test_seed_class_quiz_unsent_is_a_ready_quiz_with_no_share_code():
    # bd-kbo9h0.35.1: T100/T164/T943 judge the FIRST hand-out (transcript-quiz-handoff sendHandoff firstSend), which
    # only a quiz_generate job on a quiz with no code runs. A quiz already status 'ready' / meta.step 'ready' skips
    # authoring (transcript-quiz-generate processQuiz), so --unsent seeds exactly that: questions, no code, no message.
    import io, contextlib
    posted, patched = {}, []
    def fake_req(method, path, creds, body=None, prefer=None):
        table = path.split("/rest/v1/")[1].split("?")[0]
        if method == "POST": posted.setdefault(table, []).extend(body or [])
        if method == "PATCH": patched.append(table)
        if table == "quizzes" and method == "POST": return [{"id": "11111111-1111-4111-8111-111111111111"}], 201
        if table == "quiz_share_codes": return [{"id": "22222222-2222-4222-8222-222222222222"}], 201
        return None, 204
    o_req, o_get, o_uid = t._req, t._get, t._uid
    t._req = fake_req; t._get = lambda c, tbl, q: [{"name": "E2E Driver"}]; t._uid = lambda c, p: "u1"
    try:
        class A: phone = "923000000000"; restore = False; yes_write = True; broken_q = False; topic = None; child_prefix = None; language = "en"; media_language = False; unsent = True
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            t.cmd_seed_class_quiz(("u", "k"), A())
    finally:
        t._req, t._get, t._uid = o_req, o_get, o_uid
    q = posted["quizzes"][0]
    assert q["status"] == "ready" and q["meta"]["step"] == "ready", q
    assert "share_code_id" not in q["meta"] and "student_message" not in q["meta"], q["meta"]
    # a made quiz carries its digest: without one, quiz_generate digests again and an lp_v8 row with no plan fails there
    d = q["meta"].get("digest") or {}
    assert d.get("subject") == "maths" and d.get("topic_as_taught") == q["topic"] and d.get("grade_band"), q["meta"]
    assert "quiz_share_codes" not in posted and "quizzes" not in patched, (list(posted), patched)
    assert len(posted["quiz_questions"]) == 4
    import json as _j
    assert _j.loads(out.getvalue())["code"] is None


def test_seed_class_quiz_plays_writes_finished_sessions_on_its_own_code():
    # bd-kbo9h0.35.2: T332 ("My quiz reports") counts finished sessions on the quiz's class code
    # (teacher-report.data countedSessions: status completed, one per child, never an invited friend's).
    import io, contextlib
    posted = {}
    def fake_req(method, path, creds, body=None, prefer=None):
        table = path.split("/rest/v1/")[1].split("?")[0]
        if method == "POST": posted.setdefault(table, []).extend(body or [])
        if table == "quizzes" and method == "POST": return [{"id": "11111111-1111-4111-8111-111111111111"}], 201
        if table == "quiz_share_codes": return [{"id": "22222222-2222-4222-8222-222222222222"}], 201
        return None, 204
    o_req, o_get, o_uid = t._req, t._get, t._uid
    t._req = fake_req; t._get = lambda c, tbl, q: [{"name": "E2E Driver"}]; t._uid = lambda c, p: "u1"
    try:
        class A: phone = "923000000000"; restore = False; yes_write = True; broken_q = False; topic = None; child_prefix = None; language = "en"; media_language = False; plays = 2
        with contextlib.redirect_stdout(io.StringIO()):
            t.cmd_seed_class_quiz(("u", "k"), A())
    finally:
        t._req, t._get, t._uid = o_req, o_get, o_uid
    ss = posted.get("quiz_sessions") or []
    assert len(ss) == 2, ss
    assert all(x["status"] == "completed" and x["share_code_id"] == "22222222-2222-4222-8222-222222222222" for x in ss), ss
    assert len({x["student_name"] for x in ss}) == 2 and all(x["total_questions_answered"] == 4 for x in ss), ss
    assert all("invited_by_student_id" not in x for x in ss), ss


class _FakeRest:
    """Records every write; answers reads from a {table: rows} map (filters on eq./like. only, which is all the
    commands below send). Stands in for _get/_req, the helper's one network boundary."""
    def __init__(self, tables):
        self.tables = tables; self.writes = []
    def _match(self, table, q):
        import fnmatch, urllib.parse as up
        rows = list(self.tables.get(table, []))
        for part in q.split("&"):
            if "=" not in part: continue
            k, v = part.split("=", 1)
            if k in ("select", "order", "limit"): continue
            if v.startswith("eq."): rows = [r for r in rows if str(r.get(k)).lower() == up.unquote(v[3:]).lower()]
            elif v.startswith("like."): rows = [r for r in rows if fnmatch.fnmatchcase(str(r.get(k)), up.unquote(v[5:]))]
        return rows
    def get(self, creds, table, q):
        return self._match(table, q)
    def req(self, method, path, creds, body=None, prefer=None):
        self.writes.append((method, path, body))
        table = path.split("/rest/v1/")[1].split("?")[0]
        if method == "POST":
            out = [dict(r, id=r.get("id") or "new-%s-%d" % (table, len(self.writes))) for r in body]
            self.tables.setdefault(table, []).extend(out)
            return out, None
        return [], None


def _run(cmd, fake, **args):
    import io, contextlib, json as _json
    og, orq = t._get, t._req
    t._get, t._req = fake.get, fake.req
    try:
        buf = io.StringIO()
        A = type("A", (), dict({"phone": "923000000000", "restore": False, "yes_write": True}, **args))
        with contextlib.redirect_stdout(buf):
            cmd(("u", "k"), A())
        return _json.loads(buf.getvalue().strip().splitlines()[-1])
    finally:
        t._get, t._req = og, orq


DRIVER = {"id": "drv", "phone_number": "923000000000"}


def test_seed_lp612_delivery_with_no_delivery_to_copy_hangs_one_on_the_fixture_segment():
    """bd-kbo9h0.31.6: the mock lane's seed holds no teacher's 6-12 delivery and no Grade 8 maths segment, so the
    helper exited and T71-T73 were BLOCKED SEED_612:null. Now it inserts the fixture's segment (restore-marked) and a
    delivery on it with no render, under the driver's own --template-version."""
    fake = _FakeRest({"users": [DRIVER], "niete_lp612_deliveries": [], "niete_lp612_segments": []})
    out = _run(t.cmd_seed_lp612_delivery, fake, segment_like="grade_8_mathematics*", template_version="qa-v1")
    seg = [b for m, p, b in fake.writes if m == "POST" and "niete_lp612_segments" in p]
    dl = [b for m, p, b in fake.writes if m == "POST" and "niete_lp612_deliveries" in p]
    assert len(seg) == 1 and seg[0][0]["segment_id"] == "grade_8_mathematics.c06.p097-099", seg
    assert seg[0][0]["notes"] == t.QA_LP612_SEGMENT_MARK
    assert dl[0][0]["render_id"] is None and dl[0][0]["segment_id"] == "grade_8_mathematics.c06.p097-099", dl
    assert dl[0][0]["lang"] == "en" and dl[0][0]["template_version"] == "qa-v1" and dl[0][0]["user_id"] == "drv", dl
    assert out["id"] and out["segment_id"] == "grade_8_mathematics.c06.p097-099" and out["segment_added"] is True, out
    assert out["title"] == "Laws of Exponents: Power Law, Zero and Negative Exponents", out   # what the /quiz row shows


def test_seed_lp612_delivery_uses_a_segment_the_database_already_has():
    have = {"segment_id": "grade_7_mathematics.c01.p009-010", "language": "en", "subtopic_title": "Integers", "menu_title": "Integers",
            "is_current": True, "lp_type": "content", "is_religious": False}
    fake = _FakeRest({"users": [DRIVER], "niete_lp612_deliveries": [], "niete_lp612_segments": [have]})
    out = _run(t.cmd_seed_lp612_delivery, fake, segment_like="grade_7_mathematics*", template_version="qa-v1")
    assert not [1 for m, p, b in fake.writes if m == "POST" and "niete_lp612_segments" in p]
    assert out["segment_id"] == "grade_7_mathematics.c01.p009-010" and out["segment_added"] is False, out


def test_seed_lp612_delivery_restore_takes_out_the_segments_it_added():
    fake = _FakeRest({"users": [DRIVER]})
    _run(t.cmd_seed_lp612_delivery, fake, segment_like="grade_8_mathematics*", template_version=None, restore=True)
    deletes = [p for m, p, b in fake.writes if m == "DELETE"]
    assert any("niete_lp612_deliveries?user_id=eq.drv" in p for p in deletes), deletes
    assert any("niete_lp612_segments?notes=eq.%s" % t.QA_LP612_SEGMENT_MARK in p for p in deletes), deletes


def _sent_quiz(**meta):
    m = {"lessons": [{"lesson_id": "grade_4_math_ch5_seg3", "version_stamp": "v", "content_hash": "h"}], "digest": {"x": 1}, "question_count": 6,
         "key_verify": {"status": "clean"}, "key_check": {"status": "passed"}}
    m.update(meta)
    return {"id": "q1", "teacher_id": "drv", "quiz_source": "lp_v8", "status": "sent", "language": "en", "meta": m, "created_at": "2026-12-03T10:00:00Z"}


def test_hand_to_donor_moves_the_drivers_sent_quiz_and_its_download_to_a_qa_teacher():
    """T66 needs another teacher's sent quiz on the same lesson version (the lp quiz cache's donor). The lane holds no
    teacher's quizzes, so the driver makes one through the product and this hands it, with the download it was made
    from, to a QA teacher: the quiz row, its share code and the download change owner; nothing else is rewritten."""
    fake = _FakeRest({"users": [DRIVER], "quizzes": [_sent_quiz()]})
    out = _run(t.cmd_seed_lp_download, fake, lesson_id="grade_4_math_ch5_seg3", hand_to_donor=True, donor_version=False, created_at=None)
    donor = [b for m, p, b in fake.writes if m == "POST" and p.endswith("/users")][0][0]
    assert donor["phone_number"] == t.QA_DONOR_PHONE, donor
    patches = {p.split("?")[0]: (p, b) for m, p, b in fake.writes if m == "PATCH"}
    did = out["donor_user_id"]
    assert patches["/rest/v1/quizzes"] == ("/rest/v1/quizzes?id=eq.q1", {"teacher_id": did}), patches
    assert patches["/rest/v1/quiz_share_codes"][1]["teacher_user_id"] == did
    p, b = patches["/rest/v1/niete_lp_downloads"]
    assert "user_id=eq.drv" in p and "lesson_id=eq.grade_4_math_ch5_seg3" in p and "correlation_id=eq.%s" % t.QA_LP_DOWNLOAD_CID in p and b == {"user_id": did}, patches
    assert out["handed"] is True and out["can_donate"] is True and out["why_not"] == [] and out["quiz_id"] == "q1", out


def test_hand_to_donor_says_why_a_quiz_cannot_donate():
    fake = _FakeRest({"users": [DRIVER], "quizzes": [_sent_quiz(key_verify={"status": "error"}, soft_faults=["x"])]})
    out = _run(t.cmd_seed_lp_download, fake, lesson_id="grade_4_math_ch5_seg3", hand_to_donor=True, donor_version=False, created_at=None)
    assert out["can_donate"] is False and "key_verify error" in out["why_not"] and any("soft faults" in w for w in out["why_not"]), out


def test_hand_to_donor_with_no_quiz_says_so_and_writes_nothing():
    fake = _FakeRest({"users": [DRIVER], "quizzes": []})
    out = _run(t.cmd_seed_lp_download, fake, lesson_id="grade_4_math_ch5_seg3", hand_to_donor=True, donor_version=False, created_at=None)
    assert out["handed"] is False and not fake.writes, (out, fake.writes)


def test_donor_version_takes_a_quiz_the_cache_would_take_including_a_fixed_blind_solve():
    """Run 20261203-2009: the handed quiz shipped with key_verify "fixed", which lp-quiz-cache.eligibleDonor accepts
    (clean / fixed / dropped), but --donor-version only took clean/passed/ok and found no donor. It now applies the
    cache's own rules."""
    src = [{"asset_id": "a", "lesson_id": "grade_4_math_ch5_seg3", "version_stamp": "v", "content_hash": "h", "t": "Fractions", "g": "4", "s": "math"}]
    q = dict(_sent_quiz(key_verify={"status": "fixed"}), teacher_id="dn")
    fake = _FakeRest({"users": [DRIVER], "niete_lp_asset_sources": src, "quizzes": [q]})
    out = _run(t.cmd_seed_lp_download, fake, lesson_id="grade_4_math_ch5_seg3", hand_to_donor=False, donor_version=True, created_at=None)
    assert out["donor"] and out["donor"]["quiz_id"] == "q1" and out["donor"]["key_verify"] == "fixed", out


def test_seed_lp_download_restore_also_deletes_the_qa_donor_teacher():
    fake = _FakeRest({"users": [DRIVER, {"id": "dn", "phone_number": t.QA_DONOR_PHONE}]})
    out = _run(t.cmd_seed_lp_download, fake, lesson_id=None, hand_to_donor=False, donor_version=False, created_at=None, restore=True)
    deletes = [p for m, p, b in fake.writes if m == "DELETE"]
    assert "/rest/v1/users?id=eq.dn" in deletes and out["donors"] == 1, (deletes, out)


if __name__ == "__main__":
    fns = [v for k, v in sorted(globals().items()) if k.startswith("test_") and callable(v)]
    failed = 0
    for fn in fns:
        try:
            fn()
            print("PASS", fn.__name__)
        except Exception as e:
            failed += 1
            print("FAIL", fn.__name__, "->", type(e).__name__, e)
    print("\n%d/%d passed" % (len(fns) - failed, len(fns)))
    raise SystemExit(1 if failed else 0)
