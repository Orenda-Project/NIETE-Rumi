#!/usr/bin/env python3
"""Reusable NIETE training DB tool for the @destructive/@seed e2e scenarios.

Encodes the repeatable procedure used to drive training.feature #3 (finish-all ->
grand quiz -> certify), #4 (certificate by code), #9 (fail exam -> cooldown), and
the vendor-programme scenarios (#2/#5/#6/#15). No third-party deps (urllib + REST).

Creds are resolved PER ENVIRONMENT (bd-2759). `--env staging|prod`; the default
follows whatsapp-targets.yaml `default_profile`, so the tool talks to the same DB
the e2e suite is driving (currently STAGING). Sources, first hit wins:
  staging -> NIETE_STAGING_SUPABASE_URL/_SERVICE_ROLE_KEY, else keys/niete-staging.env, else .env.staging
  prod    -> NIETE_PROD_SUPABASE_URL/_SERVICE_ROLE_KEY,    else keys/niete-prod.env,    else .env
  (all paths relative to THIS repo's root; a worktree also checks its main checkout)
The resolved project ref is asserted against ENV_REFS and the run ABORTS before any
request on a mismatch — previously this file read NIETE-Rumi/.env unconditionally, so
seeding during a staging run wrote to PROD and did nothing to the bot under test.
The service_role key is never printed (only the project ref + file name).
READS run freely. WRITES are GATED behind `--yes-write` (a dry-run prints the intended
change and exits) so the operator keeps control of prod-DB writes (root CLAUDE Rule 7).

Usage (run from repo root) — `--env staging|prod` is accepted on EVERY subcommand and
defaults to the env of whatsapp-targets.yaml `default_profile` (currently staging):
  python .claude/qa/shared/niete_training_db.py lookup             [--env E] --phone <driver>
  python .claude/qa/shared/niete_training_db.py answer-key         [--env E] --level <level_id>
  python .claude/qa/shared/niete_training_db.py answer-key         [--env E] --grand-quiz <gq_id>
  python .claude/qa/shared/niete_training_db.py seed-level-complete [--env E] --phone P --level <id> [--yes-write]
  python .claude/qa/shared/niete_training_db.py revert-level        [--env E] --phone P --level <id> [--yes-write]
  python .claude/qa/shared/niete_training_db.py activate-program    [--env E] --phone P --program-key niete_standard [--yes-write]
  python .claude/qa/shared/niete_training_db.py seed-module-pass    [--env E] --phone P --module <id> [--program-key niete_standard] [--yes-write]

Answer-key output feeds the browser exam-driver (see grandquiz_exam_drive.js):
each row is {q, correct} — resolve the served question by `q` (substring),
select the option whose TEXT matches `correct` (correct_option is 1-based).
"""
import argparse, subprocess, json, os, re, sys, uuid, datetime, urllib.request, urllib.parse, urllib.error
import socket

# The machine's router DNS has dropped mid-run (gaierror 'nodename nor servname provided'); when the OS
# resolver fails, answer from 1.1.1.1 through dig and keep going. Off with E2E_DNS_FALLBACK=off.
_getaddrinfo = socket.getaddrinfo
_dns_cache = {}
def _getaddrinfo_fallback(host, port, *args, **kw):
    try:
        return _getaddrinfo(host, port, *args, **kw)
    except socket.gaierror:
        if os.environ.get("E2E_DNS_FALLBACK", "on").lower() == "off" or not isinstance(host, str) or re.match(r"^[\d.]+$", host): raise
        ips = _dns_cache.get(host)
        if not ips:
            try: ips = [l.strip() for l in subprocess.run(["dig", "+short", "+time=3", "+tries=2", "@1.1.1.1", host, "A"], capture_output=True, text=True, timeout=30).stdout.splitlines() if re.match(r"^\d+\.\d+\.\d+\.\d+$", l.strip())]
            except Exception: ips = []
            if not ips: raise
            _dns_cache[host] = ips
        return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (ip, port)) for ip in ips]
socket.getaddrinfo = _getaddrinfo_fallback

# sandbox = the landing branch's environment since 2026-09-09 (sandbox -> staging -> main);
# staging is cut from main and is a regression check, not where new work lands (bd-yd11o).
ENV_REFS = {"sandbox": "olvritwoqujtjvwfulbh", "staging": "rpqkekcfvumypldbejhp", "prod": "ihzciabopbttygxxgrkm", "local": "local"}
# "local" is the mock lane's per-run database (bot/scripts/e2e/local-db.sh, bd-z3ze4): a 127.0.0.1 URL whose
# ref reads as "local". Its creds come ONLY from NIETE_LOCAL_SUPABASE_* (run-suite.sh exports the run's db.env).

def _repo_root():
    here = os.path.dirname(os.path.abspath(__file__))
    return os.path.abspath(os.path.join(here, "..", "..", ".."))

def _main_checkout():
    """The MAIN checkout, even when this file is running from a git worktree.

    `keys/` is gitignored, so it exists only in the main checkout — but root
    CLAUDE.md rule 21 says do all work in a worktree, where `_repo_root()`
    resolves to the worktree and the creds look absent. That made every DB op
    fail with a bare 'no SUPABASE_URL' from exactly the place people are told to
    work. `--git-common-dir` points at the main repo's .git from anywhere inside
    it; its parent is the main checkout. Same trick beads-ledger.py uses to reach
    the canonical ledger. Returns None outside a repo."""
    try:
        out = subprocess.run(["git", "rev-parse", "--git-common-dir"],
                             cwd=_repo_root(), capture_output=True, text=True, timeout=5)
        if out.returncode != 0:
            return None
        gitdir = out.stdout.strip()
        if not os.path.isabs(gitdir):
            gitdir = os.path.abspath(os.path.join(_repo_root(), gitdir))
        return os.path.dirname(gitdir)
    except (OSError, subprocess.SubprocessError):
        return None   # not a repo / git unavailable — a NameError here must NOT be swallowed

def _project_ref(url):
    """https://<ref>.supabase.co -> <ref>; http://127.0.0.1|localhost[:port] -> "local"; None if unparseable."""
    if re.match(r"http://(127\.0\.0\.1|localhost)(:\d+)?/?$", (url or "").strip()):
        return "local"
    m = re.match(r"https?://([a-z0-9]+)\.supabase\.co", (url or "").strip().rstrip("/"))
    return m.group(1) if m else None

def _default_env():
    """Follow whatsapp-targets.yaml `default_profile` -> that profile's `env`.

    So the seed tool defaults to the SAME environment the e2e suite drives. Falls
    back to staging (the safer of the two) if the config can't be read."""
    path = os.path.join(_repo_root(), ".claude", "qa", "config", "whatsapp-targets.yaml")
    if not os.path.isfile(path):
        return "staging"
    lines = open(path, encoding="utf-8").read().splitlines()
    prof = next((m.group(1) for m in (re.match(r"^default_profile:\s*(\S+)", l) for l in lines) if m), None)
    if not prof:
        return "staging"
    in_profiles = in_prof = False
    for l in lines:
        if re.match(r"^profiles:\s*$", l):
            in_profiles = True; continue
        if in_profiles and re.match(r"^\S", l):
            in_profiles = False
        if not in_profiles:
            continue
        if re.match(r"^  %s:\s*$" % re.escape(prof), l):
            in_prof = True; continue
        if in_prof and re.match(r"^  \S", l):
            in_prof = False
        if in_prof:
            m = re.match(r"^\s+env:\s*(\S+)", l)
            if m:
                return m.group(1)
    return "staging"

def _env_candidates(env):
    """Per-env dotenv search path, most-canonical first. Each env's creds live in
    a SEPARATE file (keys/niete-<env>.env, then .env.<env>) so a sandbox or staging
    run can never pick up another project's service_role key by accident.

    `keys/` at the repo root is the documented credential home and is gitignored
    (so is every `.env.*`), so it wins over the dotenvs. Everything is resolved
    from THIS repo's root — the QA tooling ships inside NIETE-Rumi and must work
    from any clone on any machine, so no path here may reach for a parent
    workspace. A git worktree additionally checks its main checkout, because
    gitignored files exist only there."""
    if env == "local":
        return []   # never a file: keys/niete-local.env carries the SANDBOX url, the run's db.env is exported
    name = ".env" if env == "prod" else ".env.%s" % env     # .env.sandbox / .env.staging; prod keeps .env
    roots, seen = [], set()
    for r in (_repo_root(), _main_checkout()):   # worktree first, then the main checkout
        if r and r not in seen:
            seen.add(r); roots.append(r)
    out = []
    for root in roots:
        out += [os.path.join(root, "keys", "niete-%s.env" % env),
                os.path.join(root, name),
                os.path.join(root, "bot", name)]
    return out

def _read_env_file(path):
    url = key = None
    with open(path, encoding="utf-8") as fh:
        for line in fh:
            m = line.strip()
            if m.startswith("SUPABASE_URL="):
                url = m.split("=", 1)[1].strip().strip('"\'')
            elif m.startswith("SUPABASE_SERVICE_ROLE_KEY="):
                key = m.split("=", 1)[1].strip().strip('"\'')
    return url, key

def _assert_ref(env, url):
    """Abort BEFORE any request if the creds point at a different project than the
    chosen env (bd-2759 / the bd-2533 wrong-prod-DB class)."""
    want, got = ENV_REFS.get(env), _project_ref(url)
    if want and got != want:
        other = next((e for e, r in ENV_REFS.items() if r == got), None)
        sys.exit("REFUSING TO RUN: --env %s expects Supabase project %s, but the resolved "
                 "creds point at %s%s.\n  Fix the creds file for this env, or pass the correct "
                 "--env. (bd-2759)" % (env, want, got or "<unparseable>",
                                       " — that is %s" % other if other else ""))

def _creds(env=None):
    env = env or _default_env()
    if env not in ENV_REFS:
        sys.exit("unknown --env %r (expected one of: %s)" % (env, ", ".join(sorted(ENV_REFS))))
    prefix = "NIETE_%s_SUPABASE_" % env.upper()
    url, key = os.environ.get(prefix + "URL"), os.environ.get(prefix + "SERVICE_ROLE_KEY")
    source = prefix + "*"
    if not (url and key):
        for cand in _env_candidates(env):
            if os.path.isfile(cand):
                u, k = _read_env_file(cand)
                if u and k:
                    url, key, source = u, k, cand
                    break
    if not url or not key:
        sys.exit("no SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY for env=%s.\n  Looked in: %s\n"
                 "  ...and env vars %sURL / %sSERVICE_ROLE_KEY.\n"
                 "  Creds: railway link -p 'NIETE-Rumi Staging' -e %s && railway variables --service bot"
                 % (env, ", ".join(_env_candidates(env)), prefix, prefix, env))
    _assert_ref(env, url)
    sys.stderr.write("[niete_training_db] env=%s project=%s source=%s\n"
                     % (env, _project_ref(url), os.path.basename(str(source))))
    return url.rstrip("/"), key

def _req(method, path, key, body=None, prefer=None):
    url, k = key
    headers = {"apikey": k, "Authorization": "Bearer " + k, "Content-Type": "application/json"}
    if prefer: headers["Prefer"] = prefer
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(url + path, data=data, headers=headers, method=method)
    import time
    for attempt in range(1, 5):   # a DNS/socket blip (run 20260928-0837: gaierror mid-run) is retried, not fatal
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read().decode()
                return json.loads(raw) if raw.strip() else None, r.status
        except urllib.error.HTTPError as e:
            sys.exit("HTTP %s on %s %s: %s" % (e.code, method, path, e.read().decode()[:300]))
        except (urllib.error.URLError, OSError) as e:
            if attempt >= 4: raise
            time.sleep(3 * attempt)

def _upsert_path(table, conflict_cols):
    """PostgREST upsert target. `Prefer: resolution=merge-duplicates` is only honoured
    when the request also names the unique constraint via `on_conflict` — without it an
    INSERT over existing rows fails with 409 / 23505 (bd-2760)."""
    return "/rest/v1/%s?on_conflict=%s" % (table, ",".join(conflict_cols))

def _get(creds, table, q):  return _req("GET", "/rest/v1/%s?%s" % (table, q), creds)[0]

def cmd_lookup(creds, a):
    phone = a.phone
    u = _get(creds, "users", "phone_number=eq.%s&select=id,phone_number,name,registration_completed,registration_state,preferred_language,language_locked,role" % phone)
    print("USER:", json.dumps(u, ensure_ascii=False, indent=1))
    print("PROGRAMS:", json.dumps(_get(creds, "training_programs", "select=id,key,name,is_active&order=key"), ensure_ascii=False, indent=1))
    print("VENDORS:", json.dumps(_get(creds, "training_vendors", "select=id,key,name,passing_pct,unlock_logic&order=key"), ensure_ascii=False, indent=1))
    print("LEVELS:", json.dumps(_get(creds, "training_levels", "select=id,name,order_index,vendor_id&order=vendor_id,order_index"), ensure_ascii=False, indent=1))
    print("GRAND_QUIZZES:", json.dumps(_get(creds, "training_grand_quizzes", "select=id,level_id,quiz_type,is_active"), ensure_ascii=False, indent=1))
    if u:
        print("ASSIGNMENTS:", json.dumps(_get(creds, "teacher_training_assignments", "user_id=eq.%s&select=id,program_id,assigned_by,is_active" % u[0]["id"]), ensure_ascii=False, indent=1))

def _resolve_gq(creds, level_id):
    gq = _get(creds, "training_grand_quizzes", "level_id=eq.%s&quiz_type=eq.grand_quiz&select=id" % level_id)
    if not gq: sys.exit("no grand_quiz for level %s" % level_id)
    return gq[0]["id"]

def cmd_answer_key(creds, a):
    gq = a.grand_quiz or _resolve_gq(creds, a.level)
    qs = _get(creds, "training_questions", "grand_quiz_id=eq.%s&is_active=eq.true&select=question_text,options,correct_option&order=order_index" % gq)
    out = []
    for q in qs:
        opts = q["options"]
        texts = [o if isinstance(o, str) else (o.get("text") or o.get("label") or "") for o in opts]
        co = str(q["correct_option"]).strip()
        idx = int(co) - 1 if co.isdigit() and 0 <= int(co) - 1 < len(texts) else None
        if idx is None:
            for j, o in enumerate(opts):
                if isinstance(o, dict) and str(o.get("key")) == co: idx = j; break
        out.append({"q": (q["question_text"] or "").strip(), "correct": texts[idx] if idx is not None else None,
                    "correct_index": (idx + 1) if idx is not None else None})   # 1-based: image-option rows are titled "Option N"
    print(json.dumps(out, ensure_ascii=False))
    sys.stderr.write("resolved %d/%d answers for grand_quiz %s\n" % (sum(1 for o in out if o["correct"]), len(out), gq))

def _option_texts(opts):
    return [o if isinstance(o, str) else (o.get("text") or o.get("label") or o.get("title") or "") for o in (opts or [])]

def cmd_module_media(creds, a):
    """Which of the picker's module titles is delivered as a PDF, and which as a video. Read-only.

    T04 asserts that a PDF module arrives as a DOCUMENT. The driver only knows the titles the Flow
    picker showed, and 191 of the 438 modules in this environment carry PDF media — so picking one
    blind is a coin toss that makes the scenario non-deterministic. This resolves title -> media
    kind so the driver can open a module it KNOWS should arrive as a document (bd-xub4s).
    """
    out = []
    for title in (a.title or []):
        t = (title or "").replace("\u2026", "").strip()
        if not t:
            continue
        mods = _get(creds, "training_modules",
                    "title=ilike.%s*&is_active=eq.true&select=id,title,video_url,source_media_url&limit=1"
                    % urllib.parse.quote(t, safe=""))
        if not mods:
            out.append({"title": title, "found": False}); continue
        m = mods[0]
        src = str(m.get("video_url") or m.get("source_media_url") or "")
        out.append({"title": m.get("title"), "id": m.get("id"), "found": True,
                    "kind": "pdf" if src.lower().endswith(".pdf") or ".pdf" in src.lower() else "video",
                    "media": src[-60:]})
    print(json.dumps(out, ensure_ascii=False))


def cmd_level_modules(creds, a):
    """Every active module of a level, in the order the ladder opens them. Read-only.

    T08 seeds all-but-the-last module of the Oxbridge level and drives the last one live. Hardcoding
    the module ids in the driver would rot the moment the catalogue is re-imported, so the driver
    asks for them by LEVEL (bd-2ug2s).
    """
    courses = sorted(
        [c for c in (_get(creds, "training_courses",
                          "level_id=eq.%s&select=id,title,order_index,is_active" % a.level) or [])
         if c.get("is_active")],
        key=lambda c: (c.get("order_index") or 0, c["id"]))
    out = []
    for c in courses:
        mods = sorted(
            [x for x in (_get(creds, "training_modules",
                              "course_id=eq.%s&select=id,title,order_index,video_url,source_media_url,is_active" % c["id"]) or [])
             if x.get("is_active")],
            key=lambda x: (x.get("order_index") or 0, x["id"]))
        for x in mods:
            src_url = str(x.get("video_url") or x.get("source_media_url") or "")
            out.append({"id": x["id"], "title": x.get("title"), "course": c.get("title"),
                        "kind": "pdf" if ".pdf" in src_url.lower() else "video"})
    print(json.dumps(out, ensure_ascii=False))


def _isaps_exam_courses(creds, level_id):
    """The level's per-module exams (source_quiz_id > 900) paired with its courses, both in order:
    exam k <-> course k. The bot keys the pairing on 'Module N' in the course title and 90N in the
    source id, so ordering both is the same mapping."""
    exams = sorted([q for q in (_get(creds, "training_grand_quizzes",
                     "level_id=eq.%s&is_active=eq.true&select=id,source_quiz_id,quiz_type" % level_id) or [])
                    if q.get("quiz_type") == "grand_quiz" and int(q.get("source_quiz_id") or 0) > 900],
                   key=lambda q: int(q["source_quiz_id"]))
    courses = sorted([c for c in (_get(creds, "training_courses",
                       "level_id=eq.%s&is_active=eq.true&select=id,title,order_index" % level_id) or [])],
                     key=lambda c: (c.get("order_index") or 0, c["id"]))
    return list(zip(exams, courses))

def cmd_seed_isaps_exams(creds, a):
    """T26: "passed eight of the nine module exams and has NOT finished every unit". For every course but
    --skip-course: one PASSED module-exam attempt (2 scenario MCQs correct + the CRQ at 10/10, the
    paper the bot builds) with its answers. Plus, for every UNIT of the level, a passed unit-quiz
    attempt with every question correct — the formative component has a 50% bar and is counted from
    answers, not from teacher_training_progress, so no unit is marked finished. Prints the live
    course's exam id so the driver can fetch its answer key. Undo: revert-level 26 (bd-w3cb9.3)."""
    level_id = 26
    uid = _uid(creds, a.phone)
    prog = _get(creds, "training_programs", "key=eq.niete_isaps_pilot&select=id")
    if not prog: sys.exit("no niete_isaps_pilot program")
    pid = prog[0]["id"]
    pairs = _isaps_exam_courses(creds, level_id)
    now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    attempts, answers, seeded = [], [], []
    live = None
    for exam, course in pairs:
        if course["id"] == a.skip_course:
            live = {"exam": exam["id"], "course": course["id"], "title": course["title"]}
            continue
        qs = sorted(_get(creds, "training_questions",
                         "grand_quiz_id=eq.%s&is_active=eq.true&select=id,order_index" % exam["id"]) or [],
                    key=lambda q: (q.get("order_index") or 0, q["id"]))
        mcqs = [q for q in qs if (q.get("order_index") or 0) < 901][:2]
        crqs = [q for q in qs if (q.get("order_index") or 0) >= 901][:1]
        aid = str(uuid.uuid4())
        attempts.append({"id": aid, "user_id": uid, "program_id": pid, "quiz_kind": "grand", "grand_quiz_id": exam["id"],
                         "level_id": level_id, "current_question_index": 3, "total_questions": 3, "total_score": 12,
                         "score": 12, "is_passed": True, "status": "passed", "completed_at": now, "last_activity_at": now})
        for i, q in enumerate(mcqs):
            answers.append({"attempt_id": aid, "question_index": i, "question_id": q["id"], "chosen_option": "1", "is_correct": True})
        for q in crqs:
            answers.append({"attempt_id": aid, "question_index": 2, "question_id": q["id"], "answer_text": "QA seed", "answer_score": 10})
        seeded.append({"exam": exam["id"], "course": course["id"]})
    units = _level_module_ids(creds, level_id)
    unit_answers = 0
    for mid in units:
        qs = _get(creds, "training_questions", "training_module_id=eq.%s&is_active=eq.true&select=id&order=order_index" % mid) or []
        if not qs: continue
        aid = str(uuid.uuid4())
        attempts.append({"id": aid, "user_id": uid, "program_id": pid, "quiz_kind": "training_module", "training_module_id": mid,
                         "level_id": level_id, "current_question_index": len(qs), "total_questions": len(qs), "total_score": len(qs),
                         "score": len(qs), "is_passed": True, "status": "passed", "completed_at": now, "last_activity_at": now})
        for i, q in enumerate(qs):
            answers.append({"attempt_id": aid, "question_index": i, "question_id": q["id"], "chosen_option": "1", "is_correct": True}); unit_answers += 1
    def _uniform(rows):
        keys = sorted({k for r in rows for k in r})          # PostgREST: "All object keys must match"
        return [{k: r.get(k) for k in keys} for r in rows]
    if a.yes_write:
        _req("POST", "/rest/v1/training_assessment_attempts", creds, body=_uniform(attempts), prefer="return=minimal")
        ua = _uniform(answers)
        for i in range(0, len(ua), 200):
            _req("POST", "/rest/v1/training_assessment_answers", creds, body=ua[i:i+200], prefer="return=minimal")
    print(json.dumps({"exams": len(seeded), "seeded": seeded, "liveExam": live and live["exam"], "liveCourse": live,
                      "units": len(units), "unitAnswers": unit_answers, "attempts": len(attempts), "dry_run": not a.yes_write}, ensure_ascii=False))


def _restore_seeded_quizzes(creds, uid, tag, yes_write, child_prefix=None):
    quizzes = _get(creds, "quizzes", "teacher_id=eq.%s&meta->>qa_seed=eq.%s&select=id" % (uid, tag)) or []
    qids = [q["id"] for q in quizzes]
    out = {"quizzes": qids, "sessions": 0, "dry_run": not yes_write}
    if yes_write and qids:
        inq = "in.(%s)" % ",".join(qids)
        sess = _get(creds, "quiz_sessions", "quiz_id=%s&select=id" % inq) or []
        sids = [x["id"] for x in sess]
        for i in range(0, len(sids), 60):
            _req("DELETE", "/rest/v1/quiz_answers?session_id=in.(%s)" % ",".join(sids[i:i+60]), creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_sessions?quiz_id=%s" % inq, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_share_codes?quiz_id=%s" % inq, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_questions?quiz_id=%s" % inq, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/teacher_nudges?quiz_id=%s" % inq, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quizzes?id=%s" % inq, creds, prefer="return=minimal")
        pass

        out["sessions"] = len(sids)
    if yes_write and child_prefix:
        out["children"] = _purge_children(creds, child_prefix)
    return out

def _delete_quizzes(creds, qids, child_prefix=None):
    out = {"quizzes": qids, "sessions": 0}
    if not qids: return out
    inq = "in.(%s)" % ",".join(qids)
    sess = _get(creds, "quiz_sessions", "quiz_id=%s&select=id" % inq) or []
    sids = [x["id"] for x in sess]
    for i in range(0, len(sids), 60):
        _req("DELETE", "/rest/v1/quiz_answers?session_id=in.(%s)" % ",".join(sids[i:i+60]), creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/quiz_sessions?quiz_id=%s" % inq, creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/quiz_share_codes?quiz_id=%s" % inq, creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/quiz_questions?quiz_id=%s" % inq, creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/teacher_nudges?quiz_id=%s" % inq, creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/quizzes?id=%s" % inq, creds, prefer="return=minimal")
    if child_prefix:
        _purge_children(creds, child_prefix)
    out["sessions"] = len(sids)
    return out


def _purge_children(creds, child_prefix):
    """The QA children (phones under child_prefix) and everything hanging off them, whichever quiz
    they took: answers → sessions → students. A student still referenced by a session of a quiz the
    run did not make (a friend's invite, an older day) blocked the plain delete with 23503."""
    kids = _get(creds, "students", "phone=like.%s*&select=id" % child_prefix) or []
    ids = [k["id"] for k in kids]
    for i in range(0, len(ids), 60):
        chunk = ",".join(ids[i:i+60])
        sess = _get(creds, "quiz_sessions", "student_id=in.(%s)&select=id" % chunk) or []
        sids = [x["id"] for x in sess]
        for j in range(0, len(sids), 60):
            _req("DELETE", "/rest/v1/quiz_answers?session_id=in.(%s)" % ",".join(sids[j:j+60]), creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_sessions?student_id=in.(%s)" % chunk, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_sessions?invited_by_student_id=in.(%s)" % chunk, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/quiz_share_codes?invited_by_student_id=in.(%s)" % chunk, creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/students?id=in.(%s)" % chunk, creds, prefer="return=minimal")
    return len(ids)


def cmd_purge_run_quizzes(creds, a):
    """Delete every quiz the DRIVER made through the real product since --since (ISO): the quizzes a
    /quiz tap, a cache hit, a remake or a video share created during a run are not qa_seed-tagged, and
    left behind they make the next run's lists, nudges and claims lie ("already made"). Driver-only:
    teacher_id = the driver; share codes minted for the driver's video quizzes since then go too."""
    uid = _uid(creds, a.phone)
    since = a.since
    rows = _get(creds, "quizzes", "teacher_id=eq.%s&created_at=gte.%s&select=id,quiz_source,status" % (uid, since)) or []
    qids = [r["id"] for r in rows]
    if not a.yes_write:
        print(json.dumps({"dry_run": True, "would_delete": rows})); return
    out = _delete_quizzes(creds, qids, a.child_prefix)
    _req("DELETE", "/rest/v1/quiz_share_codes?teacher_user_id=eq.%s&created_at=gte.%s" % (uid, since), creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/video_quiz_deliveries?user_id=eq.%s&created_at=gte.%s" % (uid, since), creds, prefer="return=minimal")
    out["sources"] = sorted(set(r["quiz_source"] for r in rows))
    print(json.dumps(out))


def cmd_driver_user(creds, a):
    """Read-only, one JSON line: the driver's users row (id, name, language, role) for a driver to key on."""
    u = _get(creds, "users", "phone_number=eq.%s&select=id,phone_number,name,preferred_language,role,language_locked" % a.phone) or [{}]
    print(json.dumps(u[0], ensure_ascii=False))


def cmd_quizzes_for_lesson(creds, a):
    """Read-only: the driver's quizzes whose meta.lessons cover --lesson-id (how many quizzes one tapped
    lesson produced: T65), newest first."""
    uid = _uid(creds, a.phone)
    rows = _get(creds, "quizzes", "teacher_id=eq.%s&quiz_source=in.(lp_v8,lp612,transcript)&select=id,status,language,topic,meta,coaching_session_id,created_at&order=created_at.desc&limit=60" % uid) or []
    hit = [r for r in rows if r.get("coaching_session_id") == a.lesson_id or any((l or {}).get("lesson_id") == a.lesson_id or (l or {}).get("segment_id") == a.lesson_id for l in ((r.get("meta") or {}).get("lessons") or []))]
    print(json.dumps({"lesson_id": a.lesson_id, "count": len(hit), "quizzes": [{"id": r["id"], "status": r["status"], "language": r["language"], "topic": r["topic"], "created_at": r["created_at"],
                       "cache_donor": (r.get("meta") or {}).get("cache_donor"), "error": (r.get("meta") or {}).get("error")} for r in hit]}, ensure_ascii=False))


def cmd_seed_lp_quiz(creds, a):
    """A lesson-plan (lp_v8) quiz row in a chosen state, tagged meta.qa_seed=true so --restore deletes it
    and everything hanging off it. --state sent (default: listed, T24) | offered (awaiting its language,
    T35) | failed (model_failed, T36) | queue_failed (T41). --lessons-from auto borrows meta.lessons from
    the newest real lp_v8 quiz on the given subject so "Make it" can actually generate (bd-5d294)."""
    uid = _uid(creds, a.phone)
    if getattr(a, "lookup", False):
        rows = _get(creds, "quizzes", "teacher_id=eq.%s&quiz_source=eq.lp_v8&meta->>qa_seed=eq.true&select=id,topic,status,meta&order=created_at.desc&limit=1" % uid) or []
        print(json.dumps(rows[0] if rows else {}, ensure_ascii=False)); return
    if a.restore:
        print(json.dumps(_restore_seeded_quizzes(creds, uid, "true", a.yes_write))); return
    today = datetime.date.today().isoformat()
    state = getattr(a, "state", None) or "sent"
    subject = getattr(a, "subject", None) or "maths"
    lessons, topic = None, "QA seeded lesson-plan quiz"
    if getattr(a, "lesson_id", None):
        src = _get(creds, "niete_lp_asset_sources", "lesson_id=eq.%s&select=asset_id,lesson_id,version_stamp,content_hash,t:slide_script->meta->>topic&order=ingested_at.desc&limit=1" % a.lesson_id) or []
        if not src: sys.exit("no slide script for lesson %s" % a.lesson_id)
        r = src[0]; lessons = [{"lesson_id": r["lesson_id"], "asset_id": r["asset_id"], "version_stamp": r["version_stamp"], "content_hash": r["content_hash"], "delivered_at": datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"}]
        topic = getattr(a, "topic", None) or r.get("t") or topic
    elif getattr(a, "lessons_from", None):
        q = "quiz_source=eq.lp_v8&meta->lessons=not.is.null&status=in.(sent,report_sent)&subject=eq.%s&select=id,topic,grade,meta&order=created_at.desc&limit=1" % subject
        src = _get(creds, "quizzes", q) or []
        if src:
            lessons = (src[0].get("meta") or {}).get("lessons"); topic = src[0].get("topic") or topic
    meta = {"source": "lp_offer", "lesson_date": today, "qa_seed": True}
    if lessons: meta["lessons"] = lessons
    if state == "offered":   status = "offered"; meta.update({"step": "awaiting_language", "awaiting_language": True})
    elif state == "failed":  status = "failed";  meta.update({"step": "author", "error": getattr(a, "error", None) or "model_failed", "remakes": 0})
    elif state == "queue_failed": status = "failed"; meta.update({"step": "queue", "error": "queue_failed", "remakes": 0})
    else:                    status = "sent";    meta.update({"step": "done"})
    body = {"teacher_id": uid, "quiz_source": "lp_v8", "coaching_session_id": None, "lesson_plan_id": None,
            "topic": topic, "grade": (re.sub(r"^grade_(\d+)_.*$", r"\1", lessons[0]["lesson_id"]) if lessons else "3"), "subject": subject, "language": getattr(a, "language", None) or "en", "status": status,
            "total_students_sent": 0, "total_students_completed": 0, "meta": meta}
    if not a.yes_write:
        print(json.dumps({"dry_run": True, "would_insert": body}, ensure_ascii=False)); return
    created, _status = _req("POST", "/rest/v1/quizzes", creds, body=[body], prefer="return=representation")
    row = (created or [{}])[0] if isinstance(created, list) else {}
    print(json.dumps({"id": row.get("id"), "topic": topic, "status": status, "lesson_date": today, "lessons": len(lessons or [])}, ensure_ascii=False))


def cmd_quiz_rows(creds, a):
    """Read-only: a quiz row + its questions (for judging a GENERATED quiz's text) and its share code."""
    q = _get(creds, "quizzes", "id=eq.%s&select=id,status,language,topic,subject,grade,meta,report_pdf_url" % a.quiz) or [{}]
    qs = _get(creds, "quiz_questions", "quiz_id=eq.%s&select=sort_order,question_text,option_a,option_b,option_c,option_d,correct_option,option_feedback,explanation,media&order=sort_order" % a.quiz) or []
    sc = _get(creds, "quiz_share_codes", "quiz_id=eq.%s&select=id,code,language,topic&order=created_at.desc&limit=1" % a.quiz) or []
    print(json.dumps({"quiz": q[0], "questions": qs, "share": sc[0] if sc else None}, ensure_ascii=False))


def cmd_seed_class_quiz(creds, a):
    """A SENT class quiz the children can open from its QUIZ-<code> link, with hand-written questions so
    no generation runs: quizzes row + 4 quiz_questions + one quiz_share_codes row (the code the link
    carries), meta.share_code_id set so the report can count sessions. --language en|ur. --broken-q
    gives question 3 a media card URL that cannot be fetched (T42). --restore removes everything this
    seed and the children's sessions/answers/students created, keyed on meta.qa_seed (bd-5d294)."""
    uid = _uid(creds, a.phone)
    if a.restore:
        print(json.dumps(_restore_seeded_quizzes(creds, uid, "class", a.yes_write, a.child_prefix))); return
    lang = a.language or "en"
    topic = "QA class quiz \u2014 tens and ones" if lang == "en" else "QA \u06a9\u0644\u0627\u0633 quiz \u2014 \u062f\u06c1\u0627\u0626\u06cc \u0627\u0648\u0631 \u0627\u06a9\u0627\u0626\u06cc"
    if getattr(a, "topic", None): topic = a.topic
    body = {"teacher_id": uid, "quiz_source": "lp_v8", "coaching_session_id": None, "lesson_plan_id": None,
            "topic": topic, "grade": "3", "subject": "maths", "language": lang, "status": "sent",
            "total_students_sent": 0, "total_students_completed": 0,
            "meta": {"step": "done", "source": "lp_offer", "lesson_date": datetime.date.today().isoformat(), "qa_seed": "class"}}
    # --video-quiz: a quiz that BELONGS to a library video (quiz_source 'video', video_id) — what
    # video-quiz.service quizForVideo finds when a child picks that video from the library (training T96).
    vq_video = None
    if getattr(a, "video_quiz", False):
        # --video-like: the video a driver picks in the /videos Flow by its title (T59/T60 pick "Renewable…"), else the first
        # the /videos Flow lists only live videos (superseded_by NULL) of one grade and subject: match the same row
        like = getattr(a, "video_like", None)
        flt = "&clean_title=ilike.*%s*&superseded_by=is.null" % urllib.parse.quote(like, safe="") if like else ""
        if like and getattr(a, "video_grade", None): flt += "&grade=eq.%s" % urllib.parse.quote(a.video_grade, safe="")
        if like and getattr(a, "video_subject", None): flt += "&subject=ilike.%s" % urllib.parse.quote(a.video_subject, safe="")
        v = _get(creds, "student_videos", "migration_status=eq.done&r2_url=not.is.null%s&select=id,grade,subject,clean_title&order=id&limit=1" % flt) or []
        if not v: sys.exit("--video-quiz: no migrated student_videos row%s on this database" % (" titled like %r" % like if like else ""))
        vq_video = v[0]
        body["quiz_source"] = "video"; body["video_id"] = vq_video["id"]
    # --unsent: made but never handed out — status/step 'ready', no share code, no message. A quiz_generate job on it
    # skips authoring and runs the FIRST hand-out (mint, link, forward message, caption): T100/T164/T943.
    unsent = getattr(a, "unsent", False)
    if unsent:
        body["status"] = "ready"; body["meta"]["step"] = "ready"
        # what the digest left on a made quiz: without it quiz_generate digests again (and an lp_v8 row with no plan fails)
        body["meta"]["digest"] = {"subject": "maths", "topic": topic, "topic_as_taught": topic, "grade_band": "3"}
    if not a.yes_write:
        print(json.dumps({"dry_run": True, "would_insert": body}, ensure_ascii=False)); return
    created, _ = _req("POST", "/rest/v1/quizzes", creds, body=[body], prefer="return=representation")
    qid = created[0]["id"]
    if lang == "en":
        qs = [("What is 3 tens and 7 ones?", "37", "73", "10", "307", "A"),
              ("Which number has 5 in the tens place?", "15", "51", "5", "105", "B"),
              ("How many ones are in 42?", "4", "42", "2", "24", "C"),
              ("Which is the largest number?", "29", "92", "19", "91", "B")]
    else:
        qs = [("3 \u062f\u06c1\u0627\u0626\u06cc\u0627\u06ba \u0627\u0648\u0631 7 \u0627\u06a9\u0627\u0626\u06cc\u0627\u06ba \u06a9\u0648\u0646 \u0633\u0627 \u0646\u0645\u0628\u0631 \u06c1\u06d2\u061f", "37", "73", "10", "307", "A"),
              ("\u06a9\u0633 \u0646\u0645\u0628\u0631 \u0645\u06cc\u06ba \u062f\u06c1\u0627\u0626\u06cc \u06a9\u06cc \u062c\u06af\u06c1 \u067e\u0631 5 \u06c1\u06d2\u061f", "15", "51", "5", "105", "B"),
              ("42 \u0645\u06cc\u06ba \u06a9\u062a\u0646\u06cc \u0627\u06a9\u0627\u0626\u06cc\u0627\u06ba \u06c1\u06cc\u06ba\u061f", "4", "42", "2", "24", "C"),
              ("\u0633\u0628 \u0633\u06d2 \u0628\u0691\u0627 \u0646\u0645\u0628\u0631 \u06a9\u0648\u0646 \u0633\u0627 \u06c1\u06d2\u061f", "29", "92", "19", "91", "B")]
    rows = _class_quiz_rows(qid, qs, broken_q=a.broken_q, card_qs=_card_qs(a), card_url=getattr(a, "card_url", None) or QA_CARD_URL,
                           media_language=lang if getattr(a, "media_language", False) else None)
    _req("POST", "/rest/v1/quiz_questions", creds, body=rows, prefer="return=minimal")
    if unsent:
        print(json.dumps({"quizId": qid, "code": None, "topic": topic, "language": lang, "questions": len(rows),
                          "key": [r["correct_option"] for r in rows], "unsent": True}, ensure_ascii=False)); return
    import random, string
    code = "".join(random.choice(string.ascii_uppercase + string.digits) for _ in range(6))
    # --with-video: the lesson goes first (video-quiz-share sendLessonFirst) — any migrated student video will do
    video_id = None
    if getattr(a, "with_video", False):
        v = _get(creds, "student_videos", "migration_status=eq.done&r2_url=not.is.null&select=id&order=id&limit=1") or []
        if not v: sys.exit("--with-video: no migrated student_videos row on this database")
        video_id = v[0]["id"]
    tn = _get(creds, "users", "id=eq.%s&select=name" % uid)   # NIETE users carry `name`
    teacher_name = (tn and tn[0].get("name")) or "Teacher"
    sc, _ = _req("POST", "/rest/v1/quiz_share_codes", creds, body=[{
        "code": code, "quiz_id": qid, "teacher_user_id": uid, "video_id": video_id, "teacher_name": teacher_name,
        "topic": topic, "language": lang, "active": True,
        # --report-sent: the teacher's class report is already out, so a child finishing now is a late finisher
        "report_sent_at": (datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z") if getattr(a, "report_sent", False) else None,
        "expires_at": (datetime.datetime.utcnow() + datetime.timedelta(days=30)).replace(microsecond=0).isoformat() + "Z"}],
        prefer="return=representation")
    scid = sc[0]["id"]
    body["meta"]["share_code_id"] = scid
    # the "Resend link" action needs the message the link was published with (baseActions)
    body["meta"]["student_message"] = "%s has sent you a quiz on %s. Send QUIZ-%s to start." % (teacher_name, topic, code)
    _req("PATCH", "/rest/v1/quizzes?id=eq.%s" % qid, creds, body={"meta": body["meta"]}, prefer="return=minimal")
    # --plays N: N children finished it on its class code (what "My quiz reports" counts, T332); --restore drops them
    plays = int(getattr(a, "plays", 0) or 0)
    if plays > 0:
        now = datetime.datetime.utcnow().replace(microsecond=0)
        scores = [3, 4, 2, 1]
        sess = [{"quiz_id": qid, "share_code_id": scid, "student_name": "QA Player %d" % (i + 1), "student_class": "4",
                 "source": "share_link", "parent_phone": "92300996%04d" % (i + 1), "status": "completed",
                 "total_questions_answered": 4, "correct_answers": scores[i % 4], "mastery_percentage": scores[i % 4] * 25,
                 "completed_at": (now - datetime.timedelta(minutes=10 * (plays - i))).isoformat() + "Z",
                 "created_at": (now - datetime.timedelta(minutes=10 * (plays - i) + 5)).isoformat() + "Z",
                 "expires_at": (now + datetime.timedelta(days=1)).isoformat() + "Z"} for i in range(plays)]
        _req("POST", "/rest/v1/quiz_sessions", creds, body=sess, prefer="return=minimal")
    print(json.dumps({"quizId": qid, "code": code, "shareCodeId": scid, "plays": plays, "topic": topic, "language": lang,
                      "questions": len(rows), "key": [r["correct_option"] for r in rows],
                      "cards": [r["sort_order"] for r in rows if (r.get("media") or {}).get("question_card")],
                      "videoId": video_id, "reportSent": bool(getattr(a, "report_sent", False)), "libraryVideo": vq_video}, ensure_ascii=False))


# The default card link. The bot DOWNLOADS a card before it sends it (r2.downloadMedia: from our bucket when the
# link is a bucket URL, else from the public web), so a driver that needs the card to arrive passes --card-url with
# a bucket URL of a file it put in the run's own file store (training-fewer-bubbles.cjs). A question with a card
# opens with a PICTURE: the training T94/T96 variants where the verdict / greeting may not ride on it (bd-kbo9h0.31.5).
QA_CARD_URL = "https://example.com/qa-seed-question-card.png"

def _card_qs(a):
    """--card-q 1,3 → {1, 3}: the 1-based questions that carry a picture card."""
    raw = getattr(a, "card_q", None) or ""
    return {int(x) for x in str(raw).split(",") if x.strip().isdigit()}

def _class_quiz_rows(qid, qs, broken_q=False, card_qs=(), card_url=None, media_language=None):
    """The quiz_questions rows of a seeded class quiz. Pure (no I/O) so a guard test can read them."""
    rows = []
    for i, (q, oa, ob, oc, od, corr) in enumerate(qs, 1):
        r = {"quiz_id": qid, "sort_order": i, "external_id": "tq:%s:S1:%d" % (qid, i), "question_text": q,
             "option_a": oa, "option_b": ob, "option_c": oc, "option_d": od, "correct_option": corr,
             "explanation": "QA seed", "difficulty_level": 1, "media": None}   # integer column (run 1458: 22P02 on "easy")
        if media_language:
            r["media"] = {"language": media_language}   # as a generated quiz's rows carry it (applyMedia); the child's feedback reads it
        if broken_q and i == 3:
            r["media"] = {"question_card": "https://example.invalid/qa-missing-card.png"}
        elif i in set(card_qs or ()):
            r["media"] = {"question_card": card_url or QA_CARD_URL}
        rows.append(r)
    return rows


QA_LP_DOWNLOAD_CID = "qa-seed-lp-download"          # niete_lp_downloads.correlation_id — the restore key
QA_COACHING_MARK = "QA_SEED_COACHING_SESSION"       # coaching_sessions.lesson_plan_excerpt — the restore key
# The "other teacher" a lesson-plan quiz cache donor belongs to (T66). Not a phone anyone holds: it is never
# messaged, and --restore deletes the user, which cascades to its quizzes and share codes.
QA_DONOR_PHONE = "100000000466"
QA_DONOR_NAME = "QA donor teacher"
# The cache's own donor rules (bot/shared/services/quiz/lp-quiz-cache.js eligibleDonor), so a hand-off that
# cannot donate says why instead of leaving the driver to find no donor.
DONOR_KEY_VERIFY = ("clean", "fixed", "dropped")
DONOR_FAILED_CHECK = ("failed", "error")


def _donor_problems(q):
    """Why this quiz cannot be the lp quiz cache's donor (empty = it can) — lp-quiz-cache.eligibleDonor."""
    m = q.get("meta") or {}
    out = []
    if q.get("status") not in ("sent", "report_sent"): out.append("status %s, not sent" % q.get("status"))
    if m.get("cache_donor"): out.append("itself a cache copy")
    if m.get("teacher_edited"): out.append("teacher-edited")
    if m.get("soft_faults"): out.append("shipped soft faults %s" % m.get("soft_faults"))
    kv = (m.get("key_verify") or {}).get("status")
    if kv not in DONOR_KEY_VERIFY: out.append("key_verify %s" % kv)
    kc = (m.get("key_check") or {}).get("status")
    if not m.get("key_check") or kc in DONOR_FAILED_CHECK: out.append("key_check %s" % kc)
    if not m.get("digest"): out.append("no digest")
    if not m.get("question_count"): out.append("no question_count")
    return out


def _restore_donor(creds):
    donor = _get(creds, "users", "phone_number=eq.%s&select=id" % QA_DONOR_PHONE) or []
    for d in donor:
        _req("DELETE", "/rest/v1/niete_lp_downloads?user_id=eq.%s" % d["id"], creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/users?id=eq.%s" % d["id"], creds, prefer="return=minimal")   # cascades: quizzes, share codes
    return len(donor)


def _hand_to_donor(creds, uid, lesson_id):
    """The driver's newest SENT lp_v8 quiz on lesson_id, and the download it was made from, become a QA
    teacher's: the 'another teacher already made this quiz' of T66, made by the real product on this lane
    (authored, keyed, pictures in this run's bucket) instead of a row typed by hand."""
    qs = _get(creds, "quizzes", "teacher_id=eq.%s&quiz_source=eq.lp_v8&select=id,status,language,meta,created_at&order=created_at.desc&limit=30" % uid) or []
    qs = [q for q in qs if ((q.get("meta") or {}).get("lessons") or [{}])[0].get("lesson_id") == lesson_id]
    if not qs:
        print(json.dumps({"handed": False, "lesson_id": lesson_id, "why": "the driver has no lp_v8 quiz on this lesson to hand over"})); return
    q = qs[0]
    problems = _donor_problems(q)
    _restore_donor(creds)
    created, _ = _req("POST", "/rest/v1/users", creds, body=[{"phone_number": QA_DONOR_PHONE, "name": QA_DONOR_NAME}], prefer="return=representation")
    did = (created or [{}])[0].get("id")
    _req("PATCH", "/rest/v1/quizzes?id=eq.%s" % q["id"], creds, body={"teacher_id": did}, prefer="return=minimal")
    _req("PATCH", "/rest/v1/quiz_share_codes?quiz_id=eq.%s" % q["id"], creds, body={"teacher_user_id": did, "teacher_name": QA_DONOR_NAME}, prefer="return=minimal")
    _req("PATCH", "/rest/v1/niete_lp_downloads?user_id=eq.%s&lesson_id=eq.%s&correlation_id=eq.%s" % (uid, lesson_id, QA_LP_DOWNLOAD_CID), creds, body={"user_id": did}, prefer="return=minimal")
    m = q.get("meta") or {}
    print(json.dumps({"handed": True, "quiz_id": q["id"], "donor_user_id": did, "lesson_id": lesson_id, "status": q.get("status"), "language": q.get("language"),
                      "key_verify": (m.get("key_verify") or {}).get("status"), "key_check": (m.get("key_check") or {}).get("status"),
                      "question_count": m.get("question_count"), "can_donate": not problems, "why_not": problems}, ensure_ascii=False))


def cmd_seed_lp_download(creds, a):
    """A lesson plan the driver took TODAY: one niete_lp_downloads row (status sent) on the newest served
    version of --lesson-id that has a slide script, so lp-v8-lesson-provider lists it in /quiz as
    "From lesson plan" with no quiz yet. Tagged by correlation_id so --restore deletes exactly ours.
    --hand-to-donor moves the driver's sent quiz on --lesson-id (and its download) to a QA teacher, so a
    later --donor-version finds another teacher's quiz to donate; --restore deletes that teacher too."""
    uid = _uid(creds, a.phone)
    if a.restore:
        if not a.yes_write: print(json.dumps({"dry_run": True})); return
        _req("DELETE", "/rest/v1/niete_lp_downloads?user_id=eq.%s&correlation_id=eq.%s" % (uid, QA_LP_DOWNLOAD_CID), creds, prefer="return=minimal")
        print(json.dumps({"restored": True, "donors": _restore_donor(creds)})); return
    lesson_id = a.lesson_id or "grade_1_maths_ch2_seg3"
    if getattr(a, "hand_to_donor", False):
        if not a.yes_write: print(json.dumps({"dry_run": True})); return
        _hand_to_donor(creds, uid, lesson_id); return
    src = _get(creds, "niete_lp_asset_sources", "lesson_id=eq.%s&select=asset_id,lesson_id,version_stamp,content_hash,t:slide_script->meta->>topic,g:slide_script->meta->>grade,s:slide_script->meta->>subject&order=ingested_at.desc&limit=40" % lesson_id) or []
    if not src: sys.exit("no slide script for lesson %s" % lesson_id)
    r = src[0]
    donor = None
    if getattr(a, "donor_version", False):
        # the version ANOTHER teacher's sent quiz was written from, whose checks all passed — a cache donor
        for q in _get(creds, "quizzes", "quiz_source=eq.lp_v8&status=in.(sent,report_sent)&teacher_id=neq.%s&meta->>key_verify=not.is.null&select=id,teacher_id,status,language,meta,created_at&order=created_at.desc&limit=60" % uid) or []:
            m = q.get("meta") or {}; l = (m.get("lessons") or [{}])[0]
            kv = (m.get("key_verify") or {}).get("status"); kc = (m.get("key_check") or {}).get("status")
            # the cache's own rules (_donor_problems = lp-quiz-cache.eligibleDonor): a "fixed" blind solve donates too
            if l.get("lesson_id") != lesson_id or _donor_problems(q): continue
            match = [x for x in src if x["version_stamp"] == l.get("version_stamp") and x["content_hash"] == l.get("content_hash")]
            if match: r = match[0]; donor = {"quiz_id": q["id"], "language": q["language"], "key_verify": kv, "key_check": kc}; break
        if not donor: sys.exit("no cache donor for %s: no other teacher's SENT quiz with a clean key_verify on a version that has a slide script" % lesson_id)
    m = re.match(r"^grade_(\d+)_([a-z]+)_ch(\d+)_seg(\d+)$", lesson_id)
    body = {"user_id": uid, "lesson_id": r["lesson_id"], "asset_id": r["asset_id"], "version_stamp": r["version_stamp"], "content_hash": r["content_hash"],
            "phone": a.phone, "status": "sent", "grade": str(r.get("g") or (m.group(1) if m else "1")), "subject": str(r.get("s") or (m.group(2) if m else "maths")),
            "chapter_number": int(m.group(3)) if m else None, "segment_index": int(m.group(4)) if m else None, "correlation_id": QA_LP_DOWNLOAD_CID}
    if getattr(a, "created_at", None): body["created_at"] = a.created_at
    if not a.yes_write: print(json.dumps({"dry_run": True, "would_insert": body})); return
    created, _ = _req("POST", "/rest/v1/niete_lp_downloads", creds, body=[body], prefer="return=representation")
    row = (created or [{}])[0]
    print(json.dumps({"id": row.get("id"), "lesson_id": lesson_id, "topic": r.get("t"), "grade": body["grade"], "subject": body["subject"], "asset_id": r["asset_id"], "version_stamp": r["version_stamp"], "donor": donor}, ensure_ascii=False))


def cmd_seed_coaching_session(creds, a):
    """A COMPLETED coaching session of the driver with a transcript, so /quiz lists it "From transcript"
    and a quiz can be written from it. The transcript comes from --transcript-file (>= 1500 chars, the
    provider's floor). Marked in lesson_plan_excerpt so --restore deletes ours and nothing else."""
    uid = _uid(creds, a.phone)
    if a.restore:
        if not a.yes_write: print(json.dumps({"dry_run": True})); return
        rows = _get(creds, "coaching_sessions", "user_id=eq.%s&lesson_plan_excerpt=eq.%s&select=id" % (uid, QA_COACHING_MARK)) or []
        for r in rows:
            _req("DELETE", "/rest/v1/quizzes?coaching_session_id=eq.%s" % r["id"], creds, prefer="return=minimal")
        _req("DELETE", "/rest/v1/coaching_sessions?user_id=eq.%s&lesson_plan_excerpt=eq.%s" % (uid, QA_COACHING_MARK), creds, prefer="return=minimal")
        print(json.dumps({"restored": True, "deleted": len(rows)})); return
    text = open(a.transcript_file, encoding="utf-8").read() if a.transcript_file else ""
    if len(text) < 1500: sys.exit("transcript must be >= 1500 chars (got %d)" % len(text))
    now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    # session_id is a FK into chat_sessions: reuse the driver's own chat session (users.session_id),
    # else the one their newest coaching session used.
    urow = (_get(creds, "users", "id=eq.%s&select=session_id" % uid) or [{}])[0]
    sid = urow.get("session_id")
    if not sid:
        prev = _get(creds, "coaching_sessions", "user_id=eq.%s&session_id=not.is.null&select=session_id&order=created_at.desc&limit=1" % uid) or []
        sid = prev[0]["session_id"] if prev else None
    if not sid:
        cs = _get(creds, "chat_sessions", "user_id=eq.%s&select=id&order=created_at.desc&limit=1" % uid) or []
        sid = cs[0]["id"] if cs else None
    if not sid: sys.exit("no chat session to hang the coaching session on (users.session_id empty, no chat_sessions row)")
    body = {"user_id": uid, "session_id": sid, "status": "completed", "transcript_text": text,
            "transcript_language": a.language, "analysis_data": {"topic": a.topic, "subject": a.subject, "framework": "fico"},
            "lesson_plan_excerpt": QA_COACHING_MARK, "has_lesson_plan": False, "completed_at": now, "created_at": now}
    if not a.yes_write: print(json.dumps({"dry_run": True, "chars": len(text)})); return
    created, _ = _req("POST", "/rest/v1/coaching_sessions", creds, body=[body], prefer="return=representation")
    row = (created or [{}])[0]
    print(json.dumps({"id": row.get("id"), "chars": len(text), "language": a.language, "topic": a.topic}, ensure_ascii=False))


QA_LP612_SEGMENT_MARK = "QA_SEED_LP612_SEGMENT"    # niete_lp612_segments.notes — the restore key
LP612_SEGMENTS_FIXTURE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "fixtures", "whatsapp", "niete", "quiz", "lp612-segments.json")


def _lp612_segment_for(creds, like):
    """The segment a seeded delivery points at, when the database holds no real delivery to copy (the mock
    lane: its seed keeps no teacher's deliveries, and only Grade 6 plus single segments of the 6-12 corpus).
    A current content segment the database already has, else the fixture's row for that book, inserted
    under QA_LP612_SEGMENT_MARK so --restore takes it out again. None when neither has one."""
    have = _get(creds, "niete_lp612_segments", "segment_id=like.%s&is_current=eq.true&lp_type=eq.content&is_religious=eq.false&select=segment_id,language&order=segment_id&limit=1" % like) or []
    if have: return have[0]["segment_id"], have[0].get("language") or "en", False
    import fnmatch
    rows = json.load(open(LP612_SEGMENTS_FIXTURE, encoding="utf-8"))["segments"]
    row = next((r for r in rows if fnmatch.fnmatchcase(r["segment_id"], like)), None)
    if not row: return None, None, False
    _req("POST", "/rest/v1/niete_lp612_segments", creds, body=[dict(row, notes=QA_LP612_SEGMENT_MARK)], prefer="return=minimal")
    return row["segment_id"], row.get("language") or "en", True


def cmd_seed_lp612_delivery(creds, a):
    """A Grades 6-12 lesson plan the driver received: one niete_lp612_deliveries row copying a REAL
    delivery's render_id/segment_id/lang (so the worker's lp612-quiz-source finds the stored lp_doc), or,
    where no teacher's delivery exists to copy (the mock lane), one on a segment of that book with no render:
    the driver puts the document itself under --template-version (bot/scripts/e2e/lp612-doc.js).
    Every lp612 delivery on the QA driver is ours, so --restore deletes them all, and the segments it added."""
    uid = _uid(creds, a.phone)
    if a.restore:
        if not a.yes_write: print(json.dumps({"dry_run": True})); return
        _req("DELETE", "/rest/v1/niete_lp612_deliveries?user_id=eq.%s" % uid, creds, prefer="return=minimal")   # the QA driver holds no real 6-12 deliveries
        _req("DELETE", "/rest/v1/niete_lp612_segments?notes=eq.%s" % QA_LP612_SEGMENT_MARK, creds, prefer="return=minimal")
        print(json.dumps({"restored": True})); return
    src = _get(creds, "niete_lp612_deliveries", "segment_id=like.%s&select=render_id,segment_id,lang,template_version&order=delivered_at.desc&limit=1" % a.segment_like) or []
    added = False
    if src:
        r = src[0]
    else:
        if not a.yes_write: print(json.dumps({"dry_run": True, "would_seed_segment_like": a.segment_like})); return
        if not getattr(a, "template_version", None): sys.exit("no lp612 delivery matching %s to copy: --template-version names where the driver puts the document" % a.segment_like)
        seg_id, lang, added = _lp612_segment_for(creds, a.segment_like)
        if not seg_id: sys.exit("no lp612 delivery or segment matching %s (and none in %s)" % (a.segment_like, LP612_SEGMENTS_FIXTURE))
        r = {"render_id": None, "segment_id": seg_id, "lang": lang, "template_version": None}
    seg = (_get(creds, "niete_lp612_segments", "segment_id=eq.%s&select=grade,subject,menu_title,subtopic_title" % r["segment_id"]) or [{}])[0]
    now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    body = {"user_id": uid, "render_id": r["render_id"], "segment_id": r["segment_id"], "lang": r["lang"], "template_version": getattr(a, "template_version", None) or r.get("template_version"), "surface": "backfill", "delivered_at": now}   # surface is CHECK-constrained; the driver's rows are all ours
    if not a.yes_write: print(json.dumps({"dry_run": True, "would_insert": body})); return
    created, _ = _req("POST", "/rest/v1/niete_lp612_deliveries", creds, body=[body], prefer="return=representation")
    row = (created or [{}])[0]
    print(json.dumps({"id": row.get("id"), "segment_id": r["segment_id"], "lang": r["lang"], "template_version": body["template_version"], "grade": seg.get("grade"), "subject": seg.get("subject"),
                      "title": seg.get("subtopic_title") or seg.get("menu_title"), "segment_added": added}, ensure_ascii=False))   # the title the /quiz row shows (lp612.provider toItem)


def cmd_module_answer_key(creds, a):
    """Answer key for ONE module's check, as the driver needs it: per served question, the correct
    option TEXT(s) and canonical 1-based index(es). Resolves the module by id, or by the (possibly
    truncated) title the Flow's picker showed — hence the prefix match. Read-only."""
    if getattr(a, "module", None):
        mods = _get(creds, "training_modules", "id=eq.%s&select=id,title" % a.module)
    else:
        title = (getattr(a, "title", "") or "").replace("…", "").strip()
        if not title: sys.exit("module-answer-key needs --module <id> or --title <prefix>")
        mods = _get(creds, "training_modules", "title=ilike.%s*&is_active=eq.true&select=id,title&order=id&limit=2" % urllib.parse.quote(title, safe=""))
    if not mods: sys.exit("no module matches")
    mod = mods[0]
    qs = _get(creds, "training_questions", "training_module_id=eq.%s&is_active=eq.true&select=id,question_text,options,correct_option&order=order_index" % mod["id"]) or []
    out = []
    for q in qs:
        texts = _option_texts(q.get("options"))
        keys = [k.strip() for k in str(q.get("correct_option") or "").split(",") if k.strip()]
        idx = [int(k) for k in keys if k.isdigit() and 1 <= int(k) <= len(texts)]
        out.append({"q": (q.get("question_text") or "").strip(), "correct": [texts[i - 1] for i in idx], "correct_index": idx, "multi": len(keys) > 1,
                    "options": texts})   # T23 judges long options against these
    print(json.dumps({"module": {"id": mod["id"], "title": mod["title"]}, "questions": out}, ensure_ascii=False))

def _uid(creds, phone):
    u = _get(creds, "users", "phone_number=eq.%s&select=id" % phone)
    if not u: sys.exit("no user for phone %s" % phone)
    return u[0]["id"]

def _level_module_ids(creds, level_id):
    courses = _get(creds, "training_courses", "level_id=eq.%s&select=id" % level_id)
    cids = ",".join(str(c["id"]) for c in courses)
    if not cids: return []
    mods = _get(creds, "training_modules", "course_id=in.(%s)&is_active=eq.true&select=id" % cids)
    return [m["id"] for m in mods]

def cmd_seed_level_complete(creds, a):
    uid, mids = _uid(creds, a.phone), _level_module_ids(creds, a.level)
    if not a.yes_write:
        print("DRY-RUN: would INSERT %d teacher_training_progress rows (all modules of level %s) for user %s." % (len(mids), a.level, uid))
        print("Re-run with --yes-write to apply. Reversible via revert-level.")
        return
    body = [{"user_id": uid, "module_id": m} for m in mids]
    _req("POST", _upsert_path("teacher_training_progress", ["user_id", "module_id"]), creds, body=body, prefer="resolution=merge-duplicates,return=minimal")
    print("SEEDED %d modules done for level %s (user %s). Grand quiz should now unlock." % (len(mids), a.level, uid))

def cmd_revert_level(creds, a):
    uid, mids = _uid(creds, a.phone), _level_module_ids(creds, a.level)
    if not a.yes_write:
        print("DRY-RUN: would DELETE this user's teacher_training_progress for level %s modules, plus training_certificates + training_assessment_attempts for level %s." % (a.level, a.level))
        print("Re-run with --yes-write to apply.")
        return
    inlist = "in.(%s)" % ",".join(str(m) for m in mids)
    # answers hang off attempts: clear them first, chunked, so an .in() never outgrows the URL
    atts = _get(creds, "training_assessment_attempts", "user_id=eq.%s&level_id=eq.%s&select=id" % (uid, a.level)) or []
    ids = [x["id"] for x in atts]
    for i in range(0, len(ids), 60):
        _req("DELETE", "/rest/v1/training_assessment_answers?attempt_id=in.(%s)" % ",".join(ids[i:i+60]), creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/teacher_training_progress?user_id=eq.%s&module_id=%s" % (uid, inlist), creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/training_certificates?user_id=eq.%s&level_id=eq.%s" % (uid, a.level), creds, prefer="return=minimal")
    _req("DELETE", "/rest/v1/training_assessment_attempts?user_id=eq.%s&level_id=eq.%s" % (uid, a.level), creds, prefer="return=minimal")
    print("REVERTED level %s for user %s (progress + certificate + attempts)." % (a.level, uid))

def _module_level_and_count(creds, module_id):
    """module -> course -> level_id, plus the active question count for the module."""
    mod = _get(creds, "training_modules", "id=eq.%s&select=id,course_id" % module_id)
    if not mod: sys.exit("no module %s" % module_id)
    course = _get(creds, "training_courses", "id=eq.%s&select=level_id" % mod[0]["course_id"])
    if not course: sys.exit("no course for module %s" % module_id)
    qs = _get(creds, "training_questions", "training_module_id=eq.%s&is_active=eq.true&select=id" % module_id) or []
    return course[0]["level_id"], len(qs)

def cmd_seed_module_pass(creds, a):
    """Mark ONE training module as done + insert a PASSED module-quiz attempt (100%),
    so certificate.service.maybeIssueQuizScoreCertificate sees it clear the 70% bar.
    Used to amortize the Oxbridge 'certified from module scores, no exam' drive
    (training.feature): seed all-but-the-last module, then drive the last one LIVE
    so the real grading path issues the certificate. Reversible via revert-level."""
    uid = _uid(creds, a.phone)
    prog = _get(creds, "training_programs", "key=eq.%s&select=id" % a.program_key)
    if not prog: sys.exit("no program with key %s" % a.program_key)
    pid = prog[0]["id"]
    level_id, qcount = _module_level_and_count(creds, a.module)
    total = qcount or 10
    if not a.yes_write:
        print("DRY-RUN: would mark module %s done + INSERT a PASSED training_module attempt "
              "(score %d/%d, level %s, program %s) for user %s." % (a.module, total, total, level_id, a.program_key, uid))
        print("Re-run with --yes-write. Reversible via revert-level --level %s." % level_id)
        return
    now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    _req("POST", _upsert_path("teacher_training_progress", ["user_id", "module_id"]), creds,
         body=[{"user_id": uid, "module_id": a.module}], prefer="resolution=merge-duplicates,return=minimal")
    _req("POST", "/rest/v1/training_assessment_attempts", creds, body=[{
        "id": str(uuid.uuid4()), "user_id": uid, "program_id": pid, "quiz_kind": "training_module",
        "training_module_id": a.module, "level_id": level_id, "current_question_index": total,
        "total_questions": total, "total_score": total, "score": total, "is_passed": True,
        "status": "passed", "completed_at": now, "last_activity_at": now,
    }], prefer="return=minimal")
    print("SEEDED module %s PASSED (%d/%d) for user %s (level %s). Certifiable once every module clears 70%%." % (
        a.module, total, total, uid, level_id))

def cmd_seed_training_inflight(creds, a):
    """Insert ONE in-progress training module attempt (question 3 of N, active now), so /status has a
    durable second kind of work to list beside a coaching analysis (status.feature STA04). Training is
    listed from this table (teacher-state.service listActiveResources), never from the conversation
    store. Reversible via clear-training-inflight."""
    uid = _uid(creds, a.phone)
    prog = _get(creds, "training_programs", "key=eq.%s&select=id" % a.program_key)
    if not prog: sys.exit("no program with key %s" % a.program_key)
    level_id, qcount = _module_level_and_count(creds, a.module)
    total = qcount or 10
    if not a.yes_write:
        print("DRY-RUN: would INSERT an in_progress training_module attempt (module %s, question 3 of %d) for user %s."
              % (a.module, total, uid))
        return
    now = datetime.datetime.utcnow().replace(microsecond=0).isoformat() + "Z"
    _req("POST", "/rest/v1/training_assessment_attempts", creds, body=[{
        "id": str(uuid.uuid4()), "user_id": uid, "program_id": prog[0]["id"], "quiz_kind": "training_module",
        "training_module_id": a.module, "level_id": level_id, "current_question_index": 2,
        "total_questions": total, "total_score": total, "status": "in_progress", "last_activity_at": now,
    }], prefer="return=minimal")
    print("SEEDED an in_progress training attempt (module %s, question 3 of %d) for user %s." % (a.module, total, uid))

def cmd_clear_training_inflight(creds, a):
    """Delete this driver's in_progress training attempts (what seed-training-inflight leaves)."""
    uid = _uid(creds, a.phone)
    if not a.yes_write:
        print("DRY-RUN: would DELETE in_progress training attempts for user %s." % uid); return
    _req("DELETE", "/rest/v1/training_assessment_attempts?user_id=eq.%s&status=eq.in_progress&completed_at=is.null" % uid,
         creds, prefer="return=minimal")
    print("CLEARED in_progress training attempts for user %s." % uid)

def cmd_activate_program(creds, a):
    uid = _uid(creds, a.phone)
    prog = _get(creds, "training_programs", "key=eq.%s&select=id" % a.program_key)
    if not prog: sys.exit("no program with key %s" % a.program_key)
    pid = prog[0]["id"]
    existing = _get(creds, "teacher_training_assignments", "user_id=eq.%s&program_id=eq.%s&select=id,is_active" % (uid, pid))
    if not a.yes_write:
        print("DRY-RUN: would set is_active=true on assignment %s (or INSERT) linking user %s -> program %s (%s)." % (
            existing[0]["id"] if existing else "(new)", uid, pid, a.program_key))
        print("Re-run with --yes-write. Reversible: set is_active=false.")
        return
    if getattr(a, "deactivate", False):
        if existing:
            _req("PATCH", "/rest/v1/teacher_training_assignments?id=eq.%s" % existing[0]["id"], creds, body={"is_active": False}, prefer="return=minimal")
        print("DEACTIVATED assignment %s (user %s -> %s)." % (existing[0]["id"] if existing else "(none)", uid, a.program_key)); return
    if existing:
        _req("PATCH", "/rest/v1/teacher_training_assignments?id=eq.%s" % existing[0]["id"], creds, body={"is_active": True}, prefer="return=minimal")
        print("ACTIVATED existing assignment %s (user %s -> %s)." % (existing[0]["id"], uid, a.program_key))
    else:
        _req("POST", "/rest/v1/teacher_training_assignments", creds, body=[{"user_id": uid, "program_id": pid, "assigned_by": "qa_seed", "is_active": True}], prefer="return=minimal")
        print("INSERTED assignment (user %s -> %s)." % (uid, a.program_key))

def main():
    p = argparse.ArgumentParser(description="NIETE training DB tool (reads free; writes gated by --yes-write).")
    common = argparse.ArgumentParser(add_help=False)
    common.add_argument("--env", choices=sorted(ENV_REFS),
                        help="which NIETE Supabase to talk to (default: the env of "
                             "whatsapp-targets.yaml default_profile — currently %s)" % _default_env())
    sub = p.add_subparsers(dest="cmd", required=True)
    lp = sub.add_parser("lookup", parents=[common]); lp.add_argument("--phone", required=True, help="driver to inspect (digits, no +) — resolved at runtime from the runner's own linked session; never hardcoded (bd-2748/bd-2767)")
    ak = sub.add_parser("answer-key", parents=[common]); ak.add_argument("--grand-quiz", type=int, dest="grand_quiz"); ak.add_argument("--level", type=int)
    ak.add_argument("--phone")   # api.db always passes it; answer-key does not use it
    for name in ("seed-level-complete", "revert-level"):
        s = sub.add_parser(name, parents=[common]); s.add_argument("--phone", required=True); s.add_argument("--level", type=int, required=True); s.add_argument("--yes-write", action="store_true")
    mak = sub.add_parser("module-answer-key", parents=[common]); mak.add_argument("--phone"); mak.add_argument("--module", type=int); mak.add_argument("--title"); mak.add_argument("--yes-write", action="store_true")
    sie = sub.add_parser("seed-isaps-exams", parents=[common]); sie.add_argument("--skip-course", type=int, required=True, dest="skip_course")
    sie.add_argument("--phone", required=True); sie.add_argument("--yes-write", action="store_true")
    slq = sub.add_parser("seed-lp-quiz", parents=[common]); slq.add_argument("--phone", required=True)
    slq.add_argument("--restore", action="store_true"); slq.add_argument("--yes-write", action="store_true"); slq.add_argument("--lookup", action="store_true")
    slq.add_argument("--state", choices=["sent","offered","failed","queue_failed"]); slq.add_argument("--lessons-from", dest="lessons_from"); slq.add_argument("--subject"); slq.add_argument("--language")
    slq.add_argument("--error", choices=["model_failed","validator_failed","source_unusable","source_missing","key_disagreement"], help="the persisted failure reason for --state failed (T70: source_unusable reads Didn't work)")
    slq.add_argument("--lesson-id", dest="lesson_id", help="borrow meta.lessons from THIS catalog lesson's newest asset source instead of --lessons-from auto")
    slq.add_argument("--topic")
    qr = sub.add_parser("quiz-rows", parents=[common]); qr.add_argument("--quiz", required=True); qr.add_argument("--phone")
    scq = sub.add_parser("seed-class-quiz", parents=[common]); scq.add_argument("--phone", required=True); scq.add_argument("--language", choices=["en","ur"])
    scq.add_argument("--broken-q", action="store_true", dest="broken_q"); scq.add_argument("--restore", action="store_true"); scq.add_argument("--child-prefix", dest="child_prefix"); scq.add_argument("--yes-write", action="store_true")
    scq.add_argument("--topic", help="the quiz title verbatim (T61 seeds Urdu-only titles)")
    scq.add_argument("--card-q", dest="card_q", help="1-based questions (comma list) that open with a picture card (T94/T96)")
    scq.add_argument("--card-url", dest="card_url", help="the card link for --card-q (default: QA_CARD_URL)")
    scq.add_argument("--plays", type=int, default=0, help="N children finished it on its class code (T332)")
    scq.add_argument("--unsent", action="store_true", help="a ready quiz never handed out: no share code (T100/T164/T943)")
    scq.add_argument("--with-video", action="store_true", dest="with_video", help="the share code carries a lesson video that goes first (T96)")
    scq.add_argument("--report-sent", action="store_true", dest="report_sent", help="the class report is already out (T97's late finisher)")
    scq.add_argument("--video-quiz", action="store_true", dest="video_quiz", help="the quiz belongs to a library video (quiz_source video) — T96's library clause")
    scq.add_argument("--video-like", dest="video_like", help="with --video-quiz: the library video whose title contains this (T59/T60 pick it in /videos)")
    scq.add_argument("--video-grade", dest="video_grade", help="with --video-like: the video's grade as stored (e.g. 4)")
    scq.add_argument("--video-subject", dest="video_subject", help="with --video-like: the video's subject (e.g. Science)")
    scq.add_argument("--media-language", action="store_true", dest="media_language", help="stamp media.language on every row, as a generated quiz has it (language LANG44)")
    # seed-lp-download: a lesson plan the driver "took today" (niete_lp_downloads status sent, the exact served
    # version that has a slide script) so /quiz lists it "From lesson plan" with no quiz yet (T64/T65/T67).
    sld = sub.add_parser("seed-lp-download", parents=[common]); sld.add_argument("--phone", required=True); sld.add_argument("--lesson-id", dest="lesson_id")
    sld.add_argument("--restore", action="store_true"); sld.add_argument("--yes-write", action="store_true"); sld.add_argument("--created-at", dest="created_at", help="ISO timestamp the download was taken (lp-quiz-offer cohorts are built per PKT day)")
    sld.add_argument("--donor-version", action="store_true", dest="donor_version", help="serve the version another teacher's clean SENT quiz was written from, so the lp quiz cache can donate (T66)")
    sld.add_argument("--hand-to-donor", action="store_true", dest="hand_to_donor", help="move the driver's sent quiz on --lesson-id, and its download, to a QA teacher: the donor --donor-version then finds (T66)")
    # seed-coaching-session: a COMPLETED coaching session with a transcript the driver can make a quiz from
    # (T47/T79–T83). --transcript-file holds the text (>= 1500 chars); analysis_data carries topic/subject.
    scs = sub.add_parser("seed-coaching-session", parents=[common]); scs.add_argument("--phone", required=True); scs.add_argument("--transcript-file", dest="transcript_file")
    scs.add_argument("--language", default="en"); scs.add_argument("--topic", default="Proper and improper fractions"); scs.add_argument("--subject", default="maths")
    scs.add_argument("--restore", action="store_true"); scs.add_argument("--yes-write", action="store_true")
    # seed-lp612-delivery: a Grades 6-12 lesson plan the driver received (niete_lp612_deliveries), copying a real
    # delivery's render so the worker can read the stored lp_doc (T71–T73).
    s6 = sub.add_parser("seed-lp612-delivery", parents=[common]); s6.add_argument("--phone", required=True); s6.add_argument("--segment-like", dest="segment_like", default="grade_8_mathematics*")
    s6.add_argument("--restore", action="store_true"); s6.add_argument("--yes-write", action="store_true")
    s6.add_argument("--template-version", dest="template_version", help="qa-v1: the seed's own doc key (bot/scripts/e2e/lp612-doc.js puts the document there)")
    prq = sub.add_parser("purge-run-quizzes", parents=[common]); prq.add_argument("--phone", required=True); prq.add_argument("--since", required=True)
    prq.add_argument("--child-prefix", dest="child_prefix"); prq.add_argument("--yes-write", action="store_true")
    qfl = sub.add_parser("quizzes-for-lesson", parents=[common]); qfl.add_argument("--phone", required=True); qfl.add_argument("--lesson-id", dest="lesson_id", required=True)
    du = sub.add_parser("driver-user", parents=[common]); du.add_argument("--phone", required=True)
    lm = sub.add_parser("level-modules", parents=[common]); lm.add_argument("--level", type=int, required=True)
    lm.add_argument("--phone")   # api.db always passes it; level-modules does not use it
    mm = sub.add_parser("module-media", parents=[common]); mm.add_argument("--title", action="append")
    mm.add_argument("--phone")   # api.db always passes it; module-media does not use it
    apg = sub.add_parser("activate-program", parents=[common]); apg.add_argument("--phone", required=True); apg.add_argument("--program-key", required=True, dest="program_key"); apg.add_argument("--yes-write", action="store_true"); apg.add_argument("--deactivate", action="store_true")
    smp = sub.add_parser("seed-module-pass", parents=[common]); smp.add_argument("--phone", required=True); smp.add_argument("--module", type=int, required=True); smp.add_argument("--program-key", default="niete_standard", dest="program_key"); smp.add_argument("--yes-write", action="store_true")
    sti = sub.add_parser("seed-training-inflight", parents=[common]); sti.add_argument("--phone", required=True); sti.add_argument("--module", type=int, default=1); sti.add_argument("--program-key", default="niete_standard", dest="program_key"); sti.add_argument("--yes-write", action="store_true")
    cti = sub.add_parser("clear-training-inflight", parents=[common]); cti.add_argument("--phone", required=True); cti.add_argument("--yes-write", action="store_true")
    a = p.parse_args()
    creds = _creds(getattr(a, "env", None))
    {"lookup": cmd_lookup, "answer-key": cmd_answer_key, "seed-level-complete": cmd_seed_level_complete,
     "revert-level": cmd_revert_level, "activate-program": cmd_activate_program,
     "seed-module-pass": cmd_seed_module_pass, "seed-training-inflight": cmd_seed_training_inflight,
     "clear-training-inflight": cmd_clear_training_inflight, "module-answer-key": cmd_module_answer_key,
     "module-media": cmd_module_media, "level-modules": cmd_level_modules,
     "seed-isaps-exams": cmd_seed_isaps_exams,
     "seed-lp-quiz": cmd_seed_lp_quiz,
     "seed-class-quiz": cmd_seed_class_quiz, "quiz-rows": cmd_quiz_rows,
     "seed-lp-download": cmd_seed_lp_download, "seed-coaching-session": cmd_seed_coaching_session,
     "seed-lp612-delivery": cmd_seed_lp612_delivery, "purge-run-quizzes": cmd_purge_run_quizzes,
     "quizzes-for-lesson": cmd_quizzes_for_lesson, "driver-user": cmd_driver_user}[a.cmd](creds, a)

if __name__ == "__main__":
    main()
