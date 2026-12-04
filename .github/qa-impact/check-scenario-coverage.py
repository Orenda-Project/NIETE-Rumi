#!/usr/bin/env python3
"""check-scenario-coverage.py — does every Gherkin scenario have executable driver code, and vice versa?

WHY THIS EXISTS (bd-bufzl). Writing a scenario does not make it run. `feature-runner.cjs` loads
`<drivers_dir>/<feature>.cjs` and collects whatever its `rec()` calls report; it never
opens the `.feature` file. Nothing anywhere holds both numbers at once, so a PR can add prose,
satisfy the spec-freshness check in qa-impact.yml, go green, and ship a test that executes nothing.
Measured on 2026-09-22: coaching had 33 @e2e scenarios and 15 implemented, with no signal anywhere.

BOTH DIRECTIONS, because both drift:
  E-NODRIVER    a spec scenario whose id no driver records — the gap this was written for
  E-NOSCENARIO  a driver id with no scenario — an id that outlived a deleted or renamed scenario
  E-DUPID       two scenarios carrying one id — the driver records one result for the id, so the
                other scenario vanishes from every run (bd-7g913e: @COA72 and @COA84, twice each)
  E-NOID        a live @e2e scenario with no id tag — no driver can record it, so it is never driven
                and, before this, never reported either (bd-kbo9h0.8: 83 on NIETE sandbox, 2026-11-20;
                the lp612 receipt step went stale inside one). Live = not @wip/@draft/@obsolete/@manual
                and not @no-mock-driver. Keyed on the scenario name, so --base tells two of them apart.

ENROLMENT IS IMPLICIT. A feature is checked once its spec carries id tags. An untagged spec reports
I-NOTENROLLED and cannot fail. Backfilling nine specs in one commit would make this red on arrival
everywhere, and a gate that is red on arrival is one somebody switches off by Friday —
validate_specs.py already reasons this way about unknown tags, and it is right.

THE ESCAPE HATCH, AND WHAT IT COSTS. `@no-mock-driver` on a scenario excuses it, because some scenarios genuinely
cannot run on this lane: Flow screens are emulated rather than rendered, and COA14 needs a file larger than WhatsApp's
own upload ceiling. `@unit-only` (bd-q8wt5e.40) excuses it the same way for a scenario NO E2E lane can drive — a live AI
answer, the 24 h WhatsApp window, a scheduled job, an unapproved template — and that is covered by named unit tests.
Excused is not absent: it is declared, listed on every run, and reviewable in the diff. Mirrors
`Spec-Sync: <feature>=none-needed (<why>)`.
An excuse used to cost nothing: the block message offered the tag, no reason was asked, and nothing routed the scenario
to another lane — NIETE sandbox, 2026-11-30: 283 excused, ~110 on stale reasons ("until the page is live on sandbox",
weeks after it went live). So an excused scenario's comments — directly above its tags, between its tags and its
Scenario line, inside its body, or the section comment (`# ── … ──`) that governs it — must carry:
  E-EXCUSE-NOREASON  a reason: why the mock lane cannot drive it
  E-EXCUSE-NOCOVER   what does: a browser-lane driver (a web-lane id a web driver records — "Web lane: @TT04" — or a path
                     to one under the web drivers' directory) OR a named unit test ("Unit:" / "Asserted in" /
                     "Covered by" + a path, globs allowed) that exists in the tree judged. @unit-only needs the unit test.
These two are ratcheted (--base, or --excuse-base for a whole-repo run like the PR check): an excuse already on the base
prints as known, so the ~190 written before this rule do not turn the gate red on arrival; with no base at all they only
warn.

    python3 check-scenario-coverage.py [--root <repo>] [--only coaching,menu] [--json] [--base <rev> [--head <rev>]]
                                       [--excuse-base <rev>]

Exit 0 when nothing is missing (including "nothing is enrolled"); 1 on any E-.

THE RATCHET (--base, bd-jbj2w9). commit-e2e.sh and pre-push run this on every commit and every push, where a
whole-repo verdict is the wrong question: NIETE sandbox carried 23 gaps on 2026-11-11 (child-test, registration)
that nobody making a menu change can fix, and a gate that holds every run on them gets switched off. With --base
only a finding the change ADDS (code, feature, id not present at <rev>) is an error; one already there is printed
as `known` and does not fail. --head <rev> judges that commit (what a push sends); without it the working tree
(what a run drives).
"""
import argparse
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import tenants_lite as _tl  # noqa: E402


def _dirs(root):
    """(spec_dir, driver_dir) of the repo at `root`, from its tenants.yaml (bd-9157r.3). No manifest → no spec dir,
    so there is nothing to check (never a guessed path)."""
    try:
        m = _tl.load(root)
        return m.spec_dir, m.drivers_dir
    except _tl.ManifestError:
        return None, os.path.join(".claude", "qa", "shared", "features")


def _web_dir(root):
    """The web lane's directory (tenants.yaml web.drivers_dir's parent: features/ and flows/ both live under it), or
    None when the repo has none."""
    try:
        d = _tl.load(root).web.get("drivers_dir")
    except (_tl.ManifestError, AttributeError):
        return None
    return os.path.dirname(d.rstrip("/" + os.sep)) if d else None


def _default_root():
    try:
        return _tl.repo_root()
    except _tl.ManifestError:
        return os.getcwd()

# Mirrors SCENARIO_ID_RE in validate_specs.py and ID_TAG_RE in scaffold-driver.py: letters then digits.
ID_TAG_RE = re.compile(r"^[A-Za-z]{1,5}\d{1,3}$")
PRIORITY_TAGS = frozenset({"p0", "p1", "p2", "p3"})
# Any call whose FIRST argument is a scenario-id string literal. Not just `rec(` — coaching.cjs
# records 8 of its 17 scenarios through a `deepOnly(id, name, …)` wrapper, and a checker blind to
# wrappers reports all eight as missing on the day it lands. The id shape does the discriminating,
# so a future wrapper needs no change here.
# Uppercase prefix on purpose: getAttribute('aria-label') and ('data-id') match the same shape
# otherwise, and would surface as phantom scenarios the driver 'records'.
RECORDED_ID_RE = re.compile(r"\b[A-Za-z_$][\w$]*\(\s*'([A-Z]{1,5}(?:\d{1,3}|-[a-z]+))'")
NO_DRIVER_TAG = "no-mock-driver"
UNIT_ONLY_TAG = "unit-only"
EXCUSE_TAGS = (NO_DRIVER_TAG, UNIT_ONLY_TAG)
EXCUSE_CODES = ("E-EXCUSE-NOREASON", "E-EXCUSE-NOCOVER")
# bd-9157r.11: three ways a scenario was written, looked covered, and never ran (main bot, 17 Nov – 3 Dec 2026).
#   E-STUB        the driver records the id ONLY as a hard-coded 'BLOCKED' (a scaffold stub): it can never pass or fail
#   E-UNENROLLED  the driver records ids, but the spec's live scenarios carry none, so none is checked or driven
#   E-NOTENANT    a scenario names a tenant (@tenants:tz) that does not enrol its feature (tenants.yaml), so no run has it
# They ratchet like the excuse codes: a warning with no base, and only one a change ADDS fails (--base / --excuse-base),
# so the gaps already on a branch cannot turn the gate red on the day the rules land.
NEW_RULE_CODES = ("E-STUB", "E-UNENROLLED", "E-NOTENANT")
RATCHET_CODES = EXCUSE_CODES + NEW_RULE_CODES
# A section comment: a comment block whose first line is a rule (`# ── The web child quiz ──`, `# ═══`, `# ---`).
SECTION_RE = re.compile(r"^#\s*[─━═=\-]{2,}")
# A named unit test: a cue word, then (within the same breath) a repo path to a test file or a glob of them.
UNIT_CUE_RE = re.compile(r"(?i)\b(?:unit(?:\s+tests?)?\s*:|asserted\s+in\b|covered(?:\s+at\s+unit\s+level)?\s+by\b|"
                         r"pinned\s+by\b|executed\s+(?:with|in)\b|tested\s+in\b)")
PATH_RE = re.compile(r"(?<![\w./*-])((?:[\w@*.-]+/)+[\w@*.-]*\.(?:[cm]?[jt]sx?|py|sh))(?![\w])")
# A browser-lane driver named by id: "Web lane: @TT04", "Browser driver TT04", "web: TT04, TT05".
WEB_CUE_RE = re.compile(r"(?i)\b(?:web|browser)(?:[- ]lane)?(?:\s+drivers?)?\s*:|\b(?:web|browser)[- ]lane\b|"
                        r"\b(?:web|browser)\s+drivers?\b")
WEB_ID_RE = re.compile(r"@?\b([A-Z]{1,5}\d{1,3})\b")
# What a web-lane driver records: `id: 'TT04'` (flows/*.cjs) or a first-argument literal (`pagesScenario("TT01", …)`).
WEB_RECORDED_RE = re.compile(r"(?:\bid\s*:\s*|\b[A-Za-z_$][\w$]*\(\s*)['\"]([A-Z]{1,5}\d{1,3})['\"]")
# A path shaped like a test needs no cue word: specs write "Proven against the real scheduler in tests/quiz/x.test.js" and
# "(dashboard/tests/sa-r8-counts.service.test.js)" as often as "Unit: …". Any other path needs the cue.
TEST_SHAPE_RE = re.compile(r"(?:^|/)(?:tests?|__tests__)/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|/)test_[^/]*\.py$|_test\.py$")
_WINDOW = 240   # how far after a cue word its path or id may sit (a wrapped comment line or two)
# Scenarios not meant to run on any lane today. E-NOID skips them: on NIETE they are 165 untagged scenarios
# nobody intends to drive, and listing them would bury the 83 live ones (bd-kbo9h0.8).
NOT_LIVE_TAGS = frozenset({"wip", "draft", "obsolete", "manual"})


def _finding(code, feature, sid, msg):
    return {"code": code, "feature": feature, "id": sid, "msg": msg}


def _reader(root, rev=None):
    """read(relpath) -> text, or None when the file is not there: the working tree, or the tree of <rev>."""
    if not rev:
        def read(rel):
            p = os.path.join(root, rel)
            if not os.path.isfile(p):
                return None
            try:
                return open(p, encoding="utf-8").read()
            except OSError:
                return None
        return read

    def read_rev(rel):
        r = subprocess.run(["git", "-C", root, "show", "%s:./%s" % (rev, rel.replace(os.sep, "/"))],
                           capture_output=True)
        return r.stdout.decode("utf-8", "replace") if r.returncode == 0 else None
    return read_rev


def _lister(root, rev=None):
    """files() -> every file path in the tree judged (the working tree, or the tree of <rev>), repo-relative, '/'."""
    cache = []

    def files():
        if cache:
            return cache[0]
        if rev:
            r = subprocess.run(["git", "-C", root, "ls-tree", "-r", "--name-only", rev], capture_output=True, text=True)
            out = r.stdout.split("\n") if r.returncode == 0 else []
        else:
            r = subprocess.run(["git", "-C", root, "ls-files", "-co", "--exclude-standard"], capture_output=True, text=True)
            if r.returncode == 0:
                out = r.stdout.split("\n")
            else:   # not a git tree (a test fixture): walk it
                out = []
                for d, dirs, fs in os.walk(root):
                    dirs[:] = [x for x in dirs if x not in (".git", "node_modules")]
                    out += [os.path.relpath(os.path.join(d, f), root).replace(os.sep, "/") for f in fs]
        cache.append(frozenset(x for x in out if x))
        return cache[0]
    return files


def _path_exists(files, rel):
    rel = rel.lstrip("./") if rel.startswith("./") else rel
    if any(c in rel for c in "*?["):
        rx = re.compile("^" + re.escape(rel).replace(r"\*\*/", "(?:.*/)?").replace(r"\*", "[^/]*").replace(r"\?", "[^/]") + "$")
        return any(rx.match(f) for f in files)
    return rel in files


def spec_scenarios(path, prefix_hint=""):
    """[(id, name, excused)] for every @e2e scenario carrying an id tag."""
    return _spec_scenarios_text(open(path, encoding="utf-8").read(), prefix_hint)


def _spec_scenarios_text(text, prefix_hint=""):
    out, tags = [], []
    for ln in text.splitlines():
        t = ln.strip()
        if t.startswith("@"):
            tags = t.split()
        elif (t.startswith("Scenario:") or t.startswith("Scenario Outline:")) and "@e2e" in tags:
            bare = [x[1:] for x in tags]
            cands = [c for c in bare if ID_TAG_RE.match(c) and c.lower() not in PRIORITY_TAGS]
            sid = next((c for c in cands if c.lower().startswith(prefix_hint.lower())), None) \
                or next(iter(cands), None)
            if sid:
                out.append((sid, t.split(":", 1)[1].strip(), next((x for x in EXCUSE_TAGS if x in bare), None)))
            tags = []
        elif t and not t.startswith("#"):
            tags = []
    return out


def _unidentified_live_text(text):
    """Names of live @e2e scenarios with no id tag: no driver can record them, so no run ever sees them."""
    out, tags = [], []
    for ln in text.splitlines():
        t = ln.strip()
        if t.startswith("@"):
            tags = t.split()
        elif t.startswith("Scenario:") or t.startswith("Scenario Outline:"):
            bare = {x[1:].lower() for x in tags}
            ids = [c for c in bare if ID_TAG_RE.match(c) and c not in PRIORITY_TAGS]
            if "e2e" in bare and not ids and not bare & set(EXCUSE_TAGS) and not bare & NOT_LIVE_TAGS:
                out.append(t.split(":", 1)[1].strip())
            tags = []
        elif t and not t.startswith("#"):
            tags = []
    return out


def _excused_scenarios(text):
    """[{tag, sid, name, comments}] for every @e2e scenario carrying an excuse tag. `comments` is the text that governs
    it: the comment block directly above its tags, comments between its tags and its Scenario line, comments in its
    body up to the first blank line, and the section comment (a block opening with a `# ── … ──` rule) it sits under."""
    out, lines = [], text.splitlines()
    section, in_section, block, tags, inline, above = [], False, [], [], [], []
    cur = None   # the excused scenario whose body comments are being collected
    for ln in lines:
        t = ln.strip()
        if t.startswith("#"):
            c = t[1:].strip()
            if tags:
                inline.append(c)
                continue
            if cur is not None:
                cur["comments"].append(c)
            if not block and SECTION_RE.match(t):
                section, in_section = [c], True
            elif in_section:
                section.append(c)
            block.append(c)
            continue
        if not t:
            block, in_section, cur = [], False, None
            continue
        if t.startswith("@"):
            if not tags:
                above = block
            tags, block, cur = t.split(), [], None
            continue
        if t.startswith("Scenario:") or t.startswith("Scenario Outline:"):
            bare = [x[1:] for x in tags]
            low = {x.lower() for x in bare}
            tag = next((x for x in EXCUSE_TAGS if x in low), None)
            cur = None
            if "e2e" in low and tag:
                cands = [c for c in bare if ID_TAG_RE.match(c) and c.lower() not in PRIORITY_TAGS]
                cur = {"tag": tag, "sid": next(iter(cands), None), "name": t.split(":", 1)[1].strip(),
                       "comments": [x for x in section if x not in above] + above + inline}
                out.append(cur)
            tags, inline, above, block, in_section = [], [], [], [], False
            continue
        if t.startswith("Feature:") or t.startswith("Rule:"):
            section, in_section = [], False
        tags, inline, block = [], [], []
    return out


def _web_ids(read, files, web_dir):
    """Ids the browser lane records: every .cjs under the web lane's directory."""
    if not web_dir:
        return set()
    pre = web_dir.replace(os.sep, "/").rstrip("/") + "/"
    ids = set()
    for f in files():
        if f.startswith(pre) and f.endswith(".cjs"):
            ids |= set(WEB_RECORDED_RE.findall(read(f) or ""))
    return ids


def _cover(comments, files, web_dir, web_ids):
    """(unit_paths_found, unit_paths_missing, browser_refs) named in an excuse's comments."""
    text = " ".join(comments)
    unit_ok, unit_missing, web = [], [], []
    pre = (web_dir.replace(os.sep, "/").rstrip("/") + "/") if web_dir else None
    named = [p for m in UNIT_CUE_RE.finditer(text) for p in PATH_RE.findall(text[m.end():m.end() + _WINDOW])]
    named += [p for p in PATH_RE.findall(text) if TEST_SHAPE_RE.search(p) and not (pre and p.startswith(pre))]
    for p in named:
        p = p.rstrip(".")
        (unit_ok if _path_exists(files(), p) else unit_missing).append(p)
    for p in PATH_RE.findall(text):
        if pre and p.startswith(pre) and _path_exists(files(), p):
            web.append(p)
    for m in WEB_CUE_RE.finditer(text):
        web += [i for i in WEB_ID_RE.findall(text[m.end():m.end() + _WINDOW]) if i in web_ids]
    return sorted(set(unit_ok)), sorted(set(unit_missing) - set(unit_ok)), sorted(set(web))


def _has_reason(comments, tag):
    """A reason: some words of explanation once the tag, the cue phrases, paths, ids and rule characters are gone."""
    text = " ".join(comments)
    text = PATH_RE.sub(" ", text)
    text = UNIT_CUE_RE.sub(" ", text)
    text = WEB_CUE_RE.sub(" ", text)
    text = re.sub(r"@[\w:-]+|\b[A-Z]{1,5}\d{1,3}\b", " ", text)
    text = re.sub(r"\bno[- ]mock[- ]driver\b|\bunit[- ]only\b", " ", text, flags=re.I)
    words = re.findall(r"[^\W\d_]{2,}", text)
    return len(words) >= 3


def excuse_findings(feature, spec_text, have, read, files, web_dir):
    """E-EXCUSE-NOREASON / E-EXCUSE-NOCOVER for each excused scenario the mock driver does not record."""
    out, web_ids = [], None
    for sc in _excused_scenarios(spec_text):
        if sc["sid"] and sc["sid"] in have:
            continue   # driven anyway: the tag excuses nothing
        tag, label = sc["tag"], sc["sid"] and "@" + sc["sid"] or repr(sc["name"])

        def mk(code, msg):
            f = _finding(code, feature, sc["sid"], msg)
            if not sc["sid"]:
                f["scenario"] = sc["name"]
            return f
        if not _has_reason(sc["comments"], tag):
            out.append(mk("E-EXCUSE-NOREASON",
                          "%s %r is @%s with no reason. Say in the comment above it why the mock lane cannot drive it "
                          "(and write the driver if it can)." % (label, sc["name"], tag)))
        if web_ids is None:
            web_ids = _web_ids(read, files, web_dir)
        ok, missing, web = _cover(sc["comments"], files, web_dir, web_ids)
        if ok or (web and tag == NO_DRIVER_TAG):
            continue
        gone = (" — named but not in the repo: %s" % ", ".join(missing)) if missing else ""
        if tag == UNIT_ONLY_TAG:
            need = "@unit-only needs the unit test that covers it: a comment line 'Unit: <path to the test>'"
        else:
            need = ("name what covers it instead: the browser-lane driver ('Web lane: @<web id>' or its path under %s) "
                    "or the unit test ('Unit: <path to the test>'); a scenario no E2E lane can drive is @unit-only"
                    % (web_dir or "the web lane"))
        out.append(mk("E-EXCUSE-NOCOVER", "%s %r is @%s but names nothing that drives it%s — %s."
                      % (label, sc["name"], tag, gone, need)))
    return out


def _stub_call_re(sid):
    """A call recording `sid` whose verdict argument is the LITERAL 'BLOCKED' (third argument): rec('X', name, 'BLOCKED'.
    The name may be a string literal or an expression (NAME.X, NAME[sid]). A verdict decided at run time
    (`ch ? 'FAIL' : 'BLOCKED'`, `...V(ok, ev)`) does not match."""
    lit = r"""'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`"""
    return re.compile(r"\b[A-Za-z_$][\w$]*\(\s*'%s'\s*,\s*(?:%s|[\w$.]+(?:\[[^\]]*\])?)\s*,\s*'BLOCKED'\s*[,)]"
                      % (re.escape(sid), lit))


def stub_ids(driver_text, ids):
    """The ids the driver records ONLY through hard-coded 'BLOCKED' calls: a scaffold stub, not a driver."""
    out = set()
    for sid in ids:
        calls = len(re.findall(r"\b[A-Za-z_$][\w$]*\(\s*'%s'" % re.escape(sid), driver_text))
        if calls and len(_stub_call_re(sid).findall(driver_text)) == calls:
            out.add(sid)
    return out


def _tenant_features(root):
    """{tenant: {features it enrols}} from tenants.yaml, or None when the repo has no manifest (the rule is off)."""
    try:
        return {tid: set(td.get("features") or []) for tid, td in _tl.load(root).tenants.items()}
    except (_tl.ManifestError, AttributeError):
        return None


def _parked_ids(text):
    """The ids of scenarios not meant to run yet (@wip, @draft, @obsolete, @manual — NOT_LIVE_TAGS)."""
    out, tags = set(), []
    for ln in text.splitlines():
        t = ln.strip()
        if t.startswith("@"):
            tags = t.split()
        elif t.startswith("Scenario:") or t.startswith("Scenario Outline:"):
            bare = {x[1:].lower() for x in tags}
            sid = next((c for c in (x[1:] for x in tags) if ID_TAG_RE.match(c) and c.lower() not in PRIORITY_TAGS), None)
            if sid and bare & NOT_LIVE_TAGS:
                out.add(sid)
            tags = []
        elif t and not t.startswith("#"):
            tags = []
    return out


def _scenario_tenants(text):
    """{sid: [tenant ids]} for every @e2e scenario carrying @tenants:<a,b>."""
    out, tags = {}, []
    for ln in text.splitlines():
        t = ln.strip()
        if t.startswith("@"):
            tags = t.split()
        elif t.startswith("Scenario:") or t.startswith("Scenario Outline:"):
            bare = [x[1:] for x in tags]
            sid = next((c for c in bare if ID_TAG_RE.match(c) and c.lower() not in PRIORITY_TAGS), None)
            ten = next((c.split(":", 1)[1] for c in bare if c.startswith("tenants:")), None)
            if sid and ten:
                out[sid] = [x.strip() for x in ten.split(",") if x.strip()]
            tags = []
        elif t and not t.startswith("#"):
            tags = []
    return out


def driver_ids(path):
    if not os.path.isfile(path):
        return set()
    return set(RECORDED_ID_RE.findall(open(path, encoding="utf-8").read()))


def check_feature(root, feature, read=None, files=None):
    """Findings for one feature. `read` (from _reader) and `files` (from _lister) pick the tree: the working tree by
    default."""
    read = read or _reader(root)
    files = files or _lister(root)
    spec_dir, driver_dir = _dirs(root)
    spec_rel = os.path.join(spec_dir, feature + ".feature")
    driver_rel = os.path.join(driver_dir, feature + ".cjs")
    driver = os.path.join(root, driver_rel)
    spec_text = read(spec_rel)
    if spec_text is None:
        return [_finding("I-NOSPEC", feature, None, "no .feature file")]
    driver_text = read(driver_rel)

    # The prefix to SUGGEST comes from the driver's own ids where there are any: menu's driver uses
    # M09, not MEN09, so guessing from the feature name would hand someone the wrong instruction.
    existing = set(RECORDED_ID_RE.findall(driver_text)) if driver_text is not None else set()
    px = next((re.match(r"^([A-Za-z]{1,5})\d", i).group(1) for i in sorted(existing)
               if re.match(r"^([A-Za-z]{1,5})\d", i)), feature[:3].upper())

    scen = _spec_scenarios_text(spec_text, px)
    if not scen and existing:
        # bd-9157r.11 (menu, 1–3 Dec): menu.cjs recorded M01–M04 while none of menu.feature's scenarios carried an id,
        # so ten new Kenya scenarios were added with no driver and nothing said so. A driver that records ids has
        # enrolled the feature; each untagged live scenario beside it is a gap.
        un = [dict(_finding("E-UNENROLLED", feature, None,
                            "%r is @e2e with no id tag, but %s.cjs records ids (%s), so this scenario is never checked "
                            "or driven. Tag every scenario in %s.feature with its id (the ones the driver records, "
                            "the next free @%s## for new ones) and drive it."
                            % (name, feature, ", ".join(sorted(existing)[:4]), feature, px.upper())), scenario=name)
              for name in _unidentified_live_text(spec_text)]
        if un:
            return un
    if not scen:
        return [_finding("I-NOTENROLLED", feature, None,
                         "no scenario carries an id tag — not enrolled in the coverage gate. "
                         "Tag them (@%s01 …, matching the ids the driver already records) to enrol "
                         "this feature." % px.upper())]

    # bd-9157r.11 (training, 17 Nov): a scaffold stub — rec('TRN05', …, 'BLOCKED', …) — is not a driver. Counting it as
    # one hid 22 training scenarios for weeks, and made each excuse look "driven anyway", skipping its reason check.
    stubbed = stub_ids(driver_text or "", existing)
    parked = _parked_ids(spec_text)   # @wip/@draft: not meant to run yet, so neither rule below applies
    have, out = existing - stubbed, []
    by_id = {}
    for sid, name, _ in scen:
        by_id.setdefault(sid, []).append(name)
    for sid, names in sorted(by_id.items()):
        if len(names) > 1:
            out.append(_finding("E-DUPID", feature, sid,
                                "%d scenarios carry @%s (%s) — a run records one result for the id, "
                                "so the others are absent. Give each its own unused id."
                                % (len(names), sid, "; ".join(repr(n) for n in names))))
    # E-NOID carries the scenario's name, not an id: it is what tells two of them apart in the --base ratchet.
    used = [int(m.group(1)) for i in set(by_id) | existing
            for m in [re.match(r"^%s(\d+)$" % re.escape(px), i, re.I)] if m]
    nxt = max(used or [0]) + 1
    for name in _unidentified_live_text(spec_text):
        out.append(dict(_finding("E-NOID", feature, None,
                                 "%r is @e2e but has no id tag, so no driver can record it and no run ever sees "
                                 "it. Tag it (next free id: @%s%02d) and drive it, or mark it @wip."
                                 % (name, px.upper(), nxt)), scenario=name))
        nxt += 1
    out += excuse_findings(feature, spec_text, have, read, files, _web_dir(root))
    if driver_text is None:
        return [_finding("E-NODRIVERFILE", feature, None,
                         "%d tagged scenario(s) but no driver at %s. Create one: "
                         "python3 .claude/qa/engine/bin/scaffold-driver.py %s"
                         % (len(scen), os.path.relpath(driver, root), feature))] + \
            [f for f in out if f["code"] == "E-NOID" or f["code"] in EXCUSE_CODES]

    for sid, name, excused in scen:
        if sid in have:
            continue
        if excused:
            out.append(_finding("I-EXCUSED", feature, sid,
                                "@%s: %r is declared unrunnable on this lane" % (excused, name)))
        elif sid in stubbed and sid in parked:
            continue
        elif sid in stubbed:
            out.append(_finding("E-STUB", feature, sid,
                                "%r is recorded only as a hard-coded 'BLOCKED' (a scaffold stub) — it can never pass "
                                "or fail, so it tests nothing. Drive it and record V(<pass?>, evidence), or, if the "
                                "mock lane truly cannot, tag it @no-mock-driver with its own reason and cover."
                                % name))
        else:
            out.append(_finding("E-NODRIVER", feature, sid,
                                "%r has no driver — it can never pass, fail or block, so it is "
                                "absent from every run. Write it: "
                                "python3 .claude/qa/engine/bin/scaffold-driver.py %s --sync"
                                % (name, feature)))

    # bd-9157r.11 (training on tz, 3 Dec): a scenario only runs on a tenant that enrols its feature in tenants.yaml.
    tmap = _tenant_features(root)
    if tmap:
        tenants_of = _scenario_tenants(spec_text)
        for sid, name, excused in scen:
            if excused or sid in parked:
                continue
            for tid in tenants_of.get(sid, []):
                if tid in tmap and feature not in tmap[tid]:
                    out.append(_finding("E-NOTENANT", feature, sid,
                                        "%r is @tenants:%s but tenant %s does not enrol %s (tenants.yaml "
                                        "tenants.%s.features), so no run ever drives it there. Add %s to that list."
                                        % (name, ",".join(tenants_of[sid]), tid, feature, tid, feature)))

    spec_ids = {sid for sid, _, _ in scen}
    for sid in sorted(existing - spec_ids):
        # Harness-level ids (COA-preflight) are not scenarios and carry a dash.
        if "-" in sid:
            continue
        out.append(_finding("E-NOSCENARIO", feature, sid,
                            "the driver records %s but no @e2e scenario carries that id — it "
                            "outlived a deleted or renamed scenario" % sid))
    return out


def features(root, only=None, rev=None):
    spec_dir, _ = _dirs(root)
    if not spec_dir:
        return []
    if rev:
        r = subprocess.run(["git", "-C", root, "ls-tree", "--name-only", rev, "./" + spec_dir.replace(os.sep, "/") + "/"],
                           capture_output=True, text=True)
        files = [os.path.basename(x) for x in r.stdout.split()] if r.returncode == 0 else []
    else:
        d = os.path.join(root, spec_dir)
        files = os.listdir(d) if os.path.isdir(d) else []
    names = sorted(f[:-len(".feature")] for f in files if f.endswith(".feature"))
    return [n for n in names if not only or n in only]


def _key(f):
    return (f["code"], f["feature"], f["id"] or f.get("scenario"))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--root", default=None, help="repo root (default: the guarded repo this runs in)")
    ap.add_argument("--only", default="", help="comma-separated feature names")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--base", default=None,
                    help="only a finding not already present at this rev fails (the ratchet); the rest print as known")
    ap.add_argument("--head", default=None, help="judge this rev's tree instead of the working tree (needs --base)")
    ap.add_argument("--excuse-base", default=None,
                    help="ratchet only the excuse findings (E-EXCUSE-*) against this rev, the rest whole-repo — the PR "
                         "check; --base implies it. With neither, an excuse finding only warns")
    a = ap.parse_args(argv)
    if a.head and not a.base:
        ap.error("--head needs --base")
    ex_base = a.base or a.excuse_base

    only = {x.strip() for x in a.only.split(",") if x.strip()}
    found = []
    a.root = a.root or _default_root()
    head_read, head_files = _reader(a.root, a.head), _lister(a.root, a.head)
    for f in features(a.root, only, a.head):
        found.extend(check_feature(a.root, f, head_read, head_files))
    if ex_base:
        base_read, base_files = _reader(a.root, ex_base), _lister(a.root, ex_base)
        names = sorted({f["feature"] for f in found if a.base or f["code"] in RATCHET_CODES})
        known = {_key(f) for n in names for f in check_feature(a.root, n, base_read, base_files)
                 if f["code"].startswith("E-")}
        for f in found:
            if f["code"].startswith("E-") and (a.base or f["code"] in RATCHET_CODES) and _key(f) in known:
                f["known"] = True
    else:
        for f in found:   # whole-repo with no base: an excuse (or a bd-9157r.11 gap) written before the rule must not turn the gate red
            if f["code"] in RATCHET_CODES:
                f["warn"] = True

    def new_err(f):
        return f["code"].startswith("E-") and not f.get("known") and not f.get("warn")

    if a.json:
        print(json.dumps(found, indent=1))
    else:
        for f in sorted(found, key=lambda x: (not new_err(x), not x["code"].startswith("E-"), x["feature"], x["id"] or "")):
            if f.get("known") or f.get("warn"):
                print("  %s %-15s %-12s %s" % ("known" if f.get("known") else "warn", f["code"], f["feature"], f["msg"]))
            else:
                print("  %-15s %-12s %s" % (f["code"], f["feature"], f["msg"]))
        errs = [f for f in found if new_err(f)]
        nk = sum(1 for f in found if f.get("known"))
        nw = sum(1 for f in found if f.get("warn"))
        tail = " (%d known — already on %s, not this change's)" % (nk, ex_base) if ex_base and nk else ""
        tail += " (%d excuse warning(s) — no base to ratchet against)" % nw if nw else ""
        print("\n%d problem(s)%s%s" % (len(errs), "" if errs or nk else " — every enrolled scenario has driver code", tail))
    return 1 if any(new_err(f) for f in found) else 0


if __name__ == "__main__":
    sys.exit(main())
