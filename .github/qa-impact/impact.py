#!/usr/bin/env python3
"""impact — the QA impact of a commit range, run locally by the pre-push hook.

The git pre-push hook (.githooks/pre-push) runs this over exactly the commits a
push is about to send — any branch — and prints the result in the terminal. The
GitHub workflow .github/workflows/qa-impact.yml runs the SAME analysis on every PR
into sandbox/staging/main and fails the PR on a stale spec (the "hooks only, no
CI" decision of 2026-09-07 was reversed on 2026-09-09 after PRs #835/#836 reached
sandbox unseen — see the workflow's header). By hand: `npm run qa:impact`.

It answers three questions, deterministically, and stops:

  1. WHICH FEATURES did the range touch?        select_e2e + feature-map.yaml
  2. WERE THEIR GHERKIN SPECS SYNCED?           for every feature whose OWN files
     changed (not only a shared fan-out file): did tests/features/whatsapp/niete/
     <feature>.feature change in the same range, or did a commit / the PR body
     carry an explicit `Spec-Sync: <feature>=none-needed (<why>)` trailer?
  3. WAS AN E2E RUN RECORDED?                   did the range append rows for
     those features to .claude/qa/ledgers/runs.jsonl (the durable proof the
     runner writes)? Or a row in .claude/qa/ledgers/none-needed.jsonl — the
     per-feature reason `e2e-autorun.sh --declare` commits (bd-9157r.13.11).
     That record answers questions 2 and 3; a `Spec-Sync:` trailer alone
     answers only question 2, so a blanket excuse no longer clears the E2E.

What it deliberately does NOT do: author a scenario (an agent following
.claude/skills/gherkin-spec-sync does, because it is a judgement) or drive
WhatsApp (a linked browser session is a human precondition). It reports; the
next Claude Code session in the clone does the work.

Modes, per question, from --freshness / --proof (or the QA_SPEC_FRESHNESS /
QA_E2E_PROOF env vars):  off | warn | block.  `warn` reports and exits 0;
`block` exits 1 on `stale` / `missing`. The pre-push hook uses block (bd-jbj2w9);
QA_HOOKS_SOFT=1 makes one push warn instead.

An undecidable range (unknown sha, shallow clone) is REPORTED and exits 0: it is
not evidence against the PR.

    python3 .claude/qa/engine/bin/impact.py --repo . --base <sha> --head <sha> [--pr-body-file f]
                                    [--target-branch develop] [--format md|text|json]
                                    [--freshness warn] [--proof warn] [--md-out f] [--json-out f]
Tests: python3 .claude/qa/engine/bin/test_impact.py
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

# ROOT is the repo under analysis — the one carrying tenants.yaml — never this vendored file's ancestors
# (which are .claude/qa/engine/bin). Falls back to four levels up only for a manifest-less checkout, and
# analyse() then reports "not a guarded repo" before anything is computed (bd-9157r).
try:
    ROOT = _tl.repo_root()
except _tl.ManifestError:
    ROOT = os.path.abspath(os.path.join(HERE, "..", "..", "..", ".."))
SHARED = os.path.join(ROOT, ".claude", "qa", "shared")
if SHARED not in sys.path:
    sys.path.insert(0, SHARED)

LEDGER = os.path.join(".claude", "qa", "ledgers", "runs.jsonl")

# Everything repo-specific comes from that repo's tenants.yaml (bd-9157r). `_manifest(repo)` fills this
# at the top of analyse(); the renderers read it. The placeholders below are only what a manifest-less
# repo would see, and analyse() reports such a repo as "not guarded" before any of them are printed.
import tenants_lite as _tl  # noqa: E402

_M = {"marker": "<!-- qa-impact -->", "spec_dir": "", "command": "/e2e",
      "drivers_dir": os.path.join(".claude", "qa", "shared", "features"), "root": "",
      "web_spec_dir": os.path.join("tests", "features", "web")}
COMMENT_MARKER = _M["marker"]      # module-level alias kept for callers/tests that read `impact.COMMENT_MARKER`


def _manifest(repo):
    global COMMENT_MARKER
    m = _tl.load(_tl.repo_root(repo))
    _M.update({"marker": m.comment_marker, "spec_dir": m.spec_dir, "command": m.command,
               "drivers_dir": m.drivers_dir, "root": m.root, "web_spec_dir": m.web["spec_dir"]})
    COMMENT_MARKER = _M["marker"]
    return m


# ── engine version drift (bd-9157r) ──────────────────────────────────────────────────────────────────────────
# The engine is vendored from rumi-agent-home. A checkout whose ENGINE_VERSION lags the upstream is running an old
# pipeline; one that is AHEAD was edited locally (the drift that took the pipeline down on 2026-09-09). Verdict:
# ok · warn (one minor behind, or upstream unreadable — offline CI must never fail on this) · fail. `fail` only
# affects the exit code when QA_ENGINE_DRIFT=block (default warn), so P2 can land before the check is tightened.
ENGINE_HOME_REPO = "hyasin270/rumi-agent-home"


def _vtuple(s):
    m = re.match(r"^\s*(\d+)\.(\d+)\.(\d+)", s or "")
    return tuple(int(x) for x in m.groups()) if m else None


def drift_verdict(downstream, upstream):
    a, b = _vtuple(downstream), _vtuple(upstream)
    if a is None:
        return "fail"
    if b is None:
        return "warn"
    if a == b:
        return "ok"
    if a > b or a[0] != b[0]:
        return "fail"
    return "warn" if (b[1] - a[1]) <= 1 else "fail"


def engine_versions(repo):
    """{downstream, upstream, verdict}. Downstream is the engine this run uses: a bot repo's committed copy that is
    running now (.github/qa-impact/SOURCE, bd-9157r.7), else the repo's linked or vendored engine, else the engine
    checkout running now. Upstream is read via `gh api` only in CI (GITHUB_ACTIONS) or when QA_ENGINE_UPSTREAM is set
    (tests); anywhere else it is None → warn at worst."""
    down = None
    for p, prefix in ((os.path.join(HERE, "SOURCE"), "engine "),
                      (os.path.join(repo, ".claude", "qa", "engine", "ENGINE_VERSION"), ""),
                      (os.path.join(HERE, "..", "ENGINE_VERSION"), "")):
        if os.path.isfile(p):
            with open(p, encoding="utf-8") as fh:
                first = fh.readline().strip()
            if first.startswith(prefix) and first[len(prefix):].strip():
                down = first[len(prefix):].strip()
                break
    up = (os.environ.get("QA_ENGINE_UPSTREAM") or "").strip() or None
    if up is None and os.environ.get("GITHUB_ACTIONS"):
        try:
            r = subprocess.run(["gh", "api", "-H", "Accept: application/vnd.github.raw",
                                "repos/%s/contents/.claude/qa/engine/ENGINE_VERSION" % ENGINE_HOME_REPO],
                               capture_output=True, text=True, timeout=20)
            up = r.stdout.strip() if r.returncode == 0 and r.stdout.strip() else None
        except (OSError, subprocess.TimeoutExpired):
            up = None
    return {"downstream": down, "upstream": up, "verdict": drift_verdict(down, up)}
TRAILER_RE = re.compile(r"^[ \t]*Spec-Sync:[ \t]*(.+?)[ \t]*$", re.M | re.I)
MODES = ("off", "warn", "block")


def _git(repo, *args):
    return subprocess.run(["git", "-C", repo] + list(args), capture_output=True, text=True)


def _exists(repo, sha):
    return _git(repo, "cat-file", "-e", "%s^{commit}" % sha).returncode == 0


def resolve_range(repo, base, head):
    """(range, error). Three-dot when the shas share history — the PR shape —
    else two-dot (a push's before..after)."""
    if not _exists(repo, base):
        return None, "base commit %s is not in this checkout (shallow clone? wrong sha?)" % base[:12]
    if not _exists(repo, head):
        return None, "head commit %s is not in this checkout" % head[:12]
    if _git(repo, "merge-base", base, head).returncode == 0:
        return "%s...%s" % (base, head), ""
    return "%s..%s" % (base, head), ""


def changed_paths(repo, rng):
    r = _git(repo, "diff", "--name-only", rng)
    return [l.strip() for l in r.stdout.splitlines() if l.strip()] if r.returncode == 0 else []


def trailers(repo, rng, pr_body=""):
    """{feature or '*': reason} from `Spec-Sync:` lines in the range's commit
    messages and the PR body. Forms: `menu=none-needed (why)`,
    `menu,status=none-needed (why)`, `none-needed (why)` (= all features)."""
    text = _git(repo, "log", "--format=%B", rng).stdout + "\n" + (pr_body or "")
    out = {}
    for line in TRAILER_RE.findall(text):
        m = re.match(r"^(?:([A-Za-z0-9_,\- ]+?)\s*=\s*)?none-needed\s*(?:\((.*)\))?\s*$", line.strip(), re.I)
        if not m:
            continue
        reason = (m.group(2) or "").strip() or "no reason given"
        names = [n.strip() for n in (m.group(1) or "*").split(",") if n.strip()]
        for n in names:
            out[n] = reason
    return out


def _row_key(row):
    return (row.get("run_id"), row.get("feature"), row.get("ts"), row.get("surface"))


def _ledger_rows_in_range(repo, rng, name="runs.jsonl"):
    """The rows of ledger `name` (runs.jsonl, none-needed.jsonl) that belong to this range, oldest first.
    repo mode      the ledger is tracked in the bot repo → the rows ADDED by the range (`git diff rng -- runs.jsonl`).
                   A '+' row whose run also sits on a '-' line of the same diff is that row rewritten in place
                   (bd-5gyspy.3 masked phones and paths across the whole file), not a new run, so it is never proof.
    workspace mode the ledger lives in the tenant layer above the clone (another git repo) → every row in the file
                   whose commit_sha is one of the range's commits"""
    try:
        m = _tl.load(repo)
    except _tl.ManifestError:
        m = None
    rows = []
    if m is not None and m.workspace_mode:
        shas = set(_git(repo, "rev-list", rng).stdout.split())
        path = os.path.join(m.ledgers_abs, name)
        if os.path.isfile(path):
            for line in open(path, encoding="utf-8"):
                line = line.strip()
                if not line:
                    continue
                try:
                    row = json.loads(line)
                except ValueError:
                    continue
                if isinstance(row, dict) and (row.get("commit_sha") or "") in shas:
                    rows.append(row)
        return rows
    r = _git(repo, "diff", rng, "--", os.path.join(os.path.dirname(LEDGER), name))
    added, removed = [], set()
    for line in r.stdout.splitlines():
        if line.startswith(("+++", "---")) or line[:1] not in ("+", "-"):
            continue
        try:
            row = json.loads(line[1:])
        except ValueError:
            continue
        if not isinstance(row, dict):
            continue
        if line[0] == "-":
            removed.add(_row_key(row))
        else:
            added.append(row)
    return [row for row in added if _row_key(row) not in removed]


NN_MIN_REASON = 30   # the --declare minimum (hooks/e2e-autorun.sh E2E_DECLARE_MIN_REASON)


def none_needed_records(repo, rng):
    """{feature: reason} from .claude/qa/ledgers/none-needed.jsonl rows in the range — what `--declare` commits
    (bd-9157r.13.11). The same bar the declare enforces, so a hand-written row cannot do what the CLI refuses: one
    named feature per row, a reason of at least NN_MIN_REASON characters, and never the same reason as another
    feature's (case and spacing ignored) — a shared reason disqualifies every feature that shares it."""
    out, by_reason = {}, {}
    for row in _ledger_rows_in_range(repo, rng, "none-needed.jsonl"):
        if not isinstance(row, dict):
            continue
        f = str(row.get("feature") or "").strip()
        why = " ".join(str(row.get("reason") or "").split())
        if not re.match(r"^[A-Za-z0-9_-]+$", f) or len(why) < NN_MIN_REASON:
            continue
        out[f] = why
        by_reason.setdefault(why.lower(), set()).add(f)
    shared = {f for fs in by_reason.values() if len(fs) > 1 for f in fs}
    return {f: w for f, w in out.items() if f not in shared}


def judge_skip(repo, rng, files, reason):
    """bd-9157r.21: a none-needed reason judged against the feature's OWN changed files (none_needed_policy). Before
    this, any reason passed: three child-test PRs (#2801, #2855, #2870) skipped their scenarios on "covered by Jest",
    "the switch is default OFF" and "the spec covers only the WhatsApp door"."""
    import none_needed_policy as nnp
    files = list(files or [])
    diff = _git(repo, "diff", "-U0", rng, "--", *files).stdout if files else ""
    return nnp.judge(reason, files, diff)


def none_needed_gaps(repo, rng, nn, files_of):
    """{feature: [short sha]} of the range's commits that changed a declared feature's files with no record of their
    own (bd-pgx91z). A record names the commit it was declared on (commit_sha), and covers that commit only: on
    whatsapp-ai-bot #2869 a none-needed written for a one-word copy commit also passed the earlier commit that added a
    whole quiz step. A record whose commit is no longer in the range (rebased, amended) cannot be matched to one and
    covers the whole range, as every record did before. files_of(feature) is the feature's changed files."""
    shas = {}
    for row in _ledger_rows_in_range(repo, rng, "none-needed.jsonl"):
        if isinstance(row, dict) and str(row.get("feature") or "").strip() in nn:
            shas.setdefault(str(row["feature"]).strip(), set()).add(str(row.get("commit_sha") or "")[:12])
    commits = _git(repo, "rev-list", "--reverse", rng).stdout.split()
    same = lambda c, d: len(d) >= 7 and c.startswith(d)
    gaps = {}
    for f, declared in shas.items():
        if not any(same(c, d) for c in commits for d in declared):
            continue
        files = set(files_of(f))
        bare = [c[:9] for c in commits if not any(same(c, d) for d in declared)
                and files & set(_git(repo, "diff-tree", "--no-commit-id", "--name-only", "-r", c).stdout.split())]
        if bare:
            gaps[f] = bare
    return gaps


def ledger_rows_added(repo, rng):
    """{feature: status} for runs.jsonl rows ADDED in the range — the proof an
    E2E run was driven for this change and recorded the way every run is."""
    out = {}
    for row in _ledger_rows_in_range(repo, rng):
        if isinstance(row, dict) and row.get("feature"):
            out[row["feature"]] = row.get("status") or "recorded"
    return out


def web_rows_added(repo, rng):
    """{web feature: row} for runs.jsonl rows ADDED in the range with surface "web" — the web lane's proof, kept
    apart from the WhatsApp proof so a portal row can never stand in for a WhatsApp run (or the reverse)."""
    out = {}
    for row in _ledger_rows_in_range(repo, rng):
        if isinstance(row, dict) and row.get("surface") == "web" and row.get("feature"):
            out[row["feature"]] = row
    return out


def _web_scenario_count(repo, name):
    path = os.path.join(repo, _M["web_spec_dir"], name + ".feature")
    try:
        return len(re.findall(r"^\s*@[A-Z]{2}\d+\b", open(path).read(), re.M))
    except OSError:
        return 0


def ledger_reasons(repo, rng):
    """{feature: why its latest added row has that status}. Rows written before ledger_row stamped
    `status_reason` get it derived from their own counts, so old rows read the same way."""
    import ledger
    out = {}
    for row in _ledger_rows_in_range(repo, rng):
        if isinstance(row, dict) and row.get("feature"):
            out[row["feature"]] = row.get("status_reason") or ledger.status_reason(row)
    return out


def ledger_misses(repo, rng):
    """{feature: misses} for the MOST RECENT runs.jsonl row of each feature in the range whose latest
    run still has missing cassettes. A mock-lane run that could not replay a vendor answer records the
    count under the nested `cassette.misses` (see ledger_row.py — there is no
    top-level `cassette_misses`); the PR comment turns it into an @-mention so the cassette owner
    records/updates the fixture. Last row wins, matching ledger_rows_added: a later clean run (misses 0)
    means the cassettes were recorded since, so the feature drops out and we do not nag."""
    latest = {}
    for row in _ledger_rows_in_range(repo, rng):
        if isinstance(row, dict) and row.get("feature"):
            latest[row["feature"]] = int((row.get("cassette") or {}).get("misses") or 0)
    return {f: m for f, m in latest.items() if m}


def ledger_regression(repo, rng):
    """{feature: regression dict} from the MOST RECENT row per feature that carries the known-findings
    verdict (ledger_row.py stamps `regression` = {gate, new_failures, known, fixed}). Rows without it
    (chrome runs, rows written before this field) contribute nothing, so the report simply falls back
    to the raw status for those. Last row wins, matching ledger_rows_added."""
    out = {}
    for row in _ledger_rows_in_range(repo, rng):
        if isinstance(row, dict) and row.get("feature") and isinstance(row.get("regression"), dict):
            out[row["feature"]] = row["regression"]
    return out


def _empty(base, head, error=""):
    return {"base": base, "head": head, "range": None, "error": error, "paths": [],
            "features": [], "commands": [], "fallback": False, "unmapped": [], "unowned": [],
            "full_suite": None, "per_feature": {}, "cassette_misses": {},
            "web_features": [], "web_per_feature": {},
            "verdict": {"spec_freshness": "n/a", "e2e_proof": "n/a", "web_e2e_proof": "n/a"}}


def _analyse(repo, base, head, pr_body="", target_branch=""):
    repo = os.path.abspath(repo)
    try:
        _manifest(repo)
    except _tl.ManifestError as e:
        return _empty(base, head, "not a guarded repo: %s" % e)
    rng, err = resolve_range(repo, base, head)
    if err:
        return _empty(base, head, err)
    try:
        import select_e2e as se
        import spec_sync as ss
    except ImportError as e:  # PyYAML missing, most likely
        return _empty(base, head, "QA tooling unavailable: %s" % e)

    _lm = _tl.load(repo)
    map_path = os.path.join(_lm.config_abs, "feature-map.yaml")
    agents_dir = _lm.agents_abs
    if not os.path.isfile(map_path):
        return _empty(base, head, "no feature map at %s" % map_path)

    paths = changed_paths(repo, rng)
    try:
        # the manifest of the repo under analysis, not whatever CLAUDE_PROJECT_DIR names (its coverage: decides)
        fmap = se.load_map(map_path, agents_dir, manifest=_lm)
        order = se.load_feature_order(agents_dir)
        sel = se.select(paths, fmap, order)
        if target_branch:
            remote = _git(repo, "remote", "get-url", "origin").stdout.strip()
            full = se.wants_full_suite(fmap, remote, target_branch)
            if full:
                sel.full_suite = full
    except Exception as e:  # noqa: BLE001 — a map problem is reported, never a crash
        return _empty(base, head, "selector failed: %s" % e)

    seld = sel.to_dict()
    brief = ss.build_brief(seld, os.path.join(repo, _M["spec_dir"]), lambda p: "", repo=repo, rev_range=rng)
    tr = trailers(repo, rng, pr_body)
    nn = none_needed_records(repo, rng)
    files_of = {f["feature"]: [c["path"] for c in f["changed_files"]] for f in brief["features"]}
    gaps = none_needed_gaps(repo, rng, nn, lambda n: files_of.get(n) or [])
    nn = {n: w for n, w in nn.items() if n not in gaps}
    proof = ledger_rows_added(repo, rng)
    regr = ledger_regression(repo, rng)
    why = ledger_reasons(repo, rng)

    res = _empty(base, head)
    res["engine"] = engine_versions(repo)
    res.update({"range": rng, "paths": paths, "features": seld["features"], "commands": seld["commands"],
                "fallback": seld["fallback"], "unmapped": seld["unmapped"], "full_suite": seld["full_suite"],
                "cassette_misses": ledger_misses(repo, rng), "none_needed_gaps": gaps})
    for f in brief["features"]:
        if f.get("lane") == "web":
            continue   # reported in web_per_feature below
        name = f["feature"]
        spec_changed = "%s/%s.feature" % (_M["spec_dir"].replace(os.sep, "/"), name) in paths
        reason, skip = "", None
        if f["only_shared"]:
            status = "only-shared"
        elif f["action"] == ss.VALIDATE_ONLY or spec_changed:
            status = "synced"
        elif name in tr or "*" in tr or name in nn:
            claimed = tr.get(name) or tr.get("*") or nn.get(name)
            skip = judge_skip(repo, rng, [c["path"] for c in f["changed_files"]], claimed)
            status, reason = ("none-needed", claimed) if skip["ok"] else ("stale", skip["why"])
        else:
            status = "stale"
        refused = bool(skip) and not skip["ok"]
        res["per_feature"][name] = {
            "only_shared": f["only_shared"], "spec_changed": spec_changed, "action": f["action"],
            "scenario_count": f["scenario_count"], "spec_status": status, "spec_reason": reason,
            "changed_files": [c["path"] for c in f["changed_files"]],
            # Only a committed none-needed RECORD answers the E2E column (bd-9157r.13.11, replacing bd-481a2c's
            # "a Spec-Sync declaration answers it too"): one feature, its own reason, in this PR's commits.
            "e2e_proof": proof.get(name, "not-needed" if name in nn and not refused else "missing"),
            "e2e_reason": why.get(name, "") if name in proof else ("" if refused else nn.get(name, "")),
            "regression": regr.get(name),
            "skip_category": (skip or {}).get("category") if skip and skip["ok"] else None,
            "skip_verified": bool(skip and skip["ok"] and skip["verified"]),
            "skip_refused": refused,
            "skip_warned": bool(skip and skip.get("warned")),
            "skip_why": (skip or {}).get("why", "") if skip and skip.get("warned") else "",
        }
    # The web lane (bd-hnhlgn.9): portal features, reported beside the WhatsApp ones. Never gates the spec check —
    # web specs are not authored by the sync pipeline; the E2E proof follows the same --proof mode.
    web = web_rows_added(repo, rng)
    res["web_features"] = list(seld.get("web_features") or [])
    web_brief = {f["feature"]: f for f in brief["features"] if f.get("lane") == "web"}
    for name in res["web_features"]:
        spec_rel = "%s/%s.feature" % (_M["web_spec_dir"].replace(os.sep, "/"), name)
        row = web.get(name)
        summ = (row or {}).get("summary") or {}
        # Phase 1 for the portal is the WhatsApp rule exactly (bd-hnhlgn.10): a fan-out is only-shared; the spec (or
        # the test code) being the change, or the spec changing with the code, is synced; a Spec-Sync declaration is
        # none-needed; otherwise the code moved under an unchanged spec — stale.
        b = web_brief.get(name) or {}
        spec_reason, skip = "", None
        if b.get("only_shared"):
            spec_status = "only-shared"
        elif b.get("action") == ss.VALIDATE_ONLY or spec_rel in paths:
            spec_status = "synced"
        elif name in tr or "*" in tr or name in nn:
            claimed = tr.get(name) or tr.get("*") or nn.get(name)
            skip = judge_skip(repo, rng, list((seld.get("web_reasons") or {}).get(name) or []), claimed)
            spec_status, spec_reason = ("none-needed", claimed) if skip["ok"] else ("stale", skip["why"])
        else:
            spec_status = "stale"
        refused = bool(skip) and not skip["ok"]
        res["web_per_feature"][name] = {
            "spec_status": spec_status, "spec_reason": spec_reason, "only_shared": bool(b.get("only_shared")),
            "changed_files": list((seld.get("web_reasons") or {}).get(name) or []),
            "spec": spec_rel, "spec_changed": spec_rel in paths,
            "scenario_count": _web_scenario_count(repo, name),
            "e2e_proof": (row.get("status") or "recorded") if row else (
                "not-needed" if name in nn and not refused else "missing"),
            "e2e_reason": "" if row or refused else nn.get(name, ""),
            "skip_category": (skip or {}).get("category") if skip and skip["ok"] else None,
            "skip_verified": bool(skip and skip["ok"] and skip["verified"]),
            "skip_refused": refused,
            "skip_warned": bool(skip and skip.get("warned")),
            "skip_why": (skip or {}).get("why", "") if skip and skip.get("warned") else "",
            "passed": summ.get("passed"), "total": summ.get("total"),
        }
    _missing_reasons(repo, rng, res)
    if res["web_features"]:
        res["verdict"]["web_e2e_proof"] = _proof_verdict(res["web_per_feature"].values())
    pf = res["per_feature"]
    statuses = [v["spec_status"] for v in pf.values()] + [w["spec_status"] for w in res["web_per_feature"].values()]
    # A `coverage: strict` repo (bd-8x4vmn.1): runtime code no feature owns is a spec nobody has written yet, so it
    # counts like a stale one — unless the PR declares it (`Spec-Sync: none-needed (<why>)`).
    if _lm.coverage == "strict" and seld["unmapped"]:
        res["unowned"] = list(seld["unmapped"])
        res["unowned_declared"] = tr.get("*") if "*" in tr else ""
        statuses.append("none-needed" if "*" in tr else "stale")
    if statuses:
        res["verdict"]["spec_freshness"] = "stale" if "stale" in statuses else "synced"
    if pf:
        required = [v for v in pf.values() if not v["only_shared"]]
        if required:
            res["verdict"]["e2e_proof"] = _proof_verdict(required)
    return res


def _missing_reasons(repo, rng, res):
    """WHY each missing E2E run is missing (bd-9157r.13.7) — the cell used to say only "missing". A feature with no
    @mock-lane driver cannot be run by anyone, so that comes first; otherwise the reason is what the PR's commits'
    hook notes say (hook_notes.py: refs/notes/qa-remote/* that qa-impact.yml fetches, plus this clone's own notes).
    Never fails the analysis: a reason it cannot work out is simply not shown."""
    missing = [n for n, v in res["per_feature"].items() if v.get("e2e_proof") == "missing"]
    web_missing = [n for n, v in (res.get("web_per_feature") or {}).items() if v.get("e2e_proof") == "missing"]
    if not missing and not web_missing:
        return
    try:
        import hook_notes
        commits = hook_notes.commits_in(repo, rng)
        by_commit = hook_notes.events_by_commit(repo, commits)
    except Exception:  # noqa: BLE001 — a reason is a nicety; the verdict stands without it
        return
    try:
        mock_set = mock_feature_set()
    except Exception:  # noqa: BLE001
        mock_set = None
    gaps = res.get("none_needed_gaps") or {}
    for n in missing:
        if n in gaps:
            res["per_feature"][n]["e2e_reason"] = _GAP % (", ".join(gaps[n]), n)
            continue
        if res["per_feature"][n].get("spec_status") == "none-needed":
            res["per_feature"][n]["e2e_reason"] = _NO_RECORD % n
            continue
        if mock_set is not None and n not in mock_set:
            why = "not on the mock lane (no `@mock-lane` driver), so no run can record it"
        else:
            why = hook_notes.why_no_run(by_commit, n)
        res["per_feature"][n]["e2e_reason"] = why
    for n in web_missing:   # the portal lane has no @mock-lane marker; its reason is the notes' alone
        if n in gaps:
            res["web_per_feature"][n]["e2e_reason"] = _GAP % (", ".join(gaps[n]), n)
            continue
        if res["web_per_feature"][n].get("spec_status") == "none-needed":
            res["web_per_feature"][n]["e2e_reason"] = _NO_RECORD % n
            continue
        res["web_per_feature"][n]["e2e_reason"] = hook_notes.why_no_run(by_commit, n)
    res["hook_notes"] = {"commits": len(commits), "with_notes": sum(1 for c in commits if by_commit.get(c))}


_GAP = ("the none-needed record covers only the commit it was declared on; %s also changed %s with no run and no "
        "record of its own: drive the run, or declare that commit too")
_NO_RECORD = ("no new scenarios declared, but no E2E none-needed record for %s is in this PR: drive the run, or "
              "`e2e-autorun.sh --declare --session <id> '<feature>=none-needed (<its own why>)'` and push the commit "
              "it makes (a Spec-Sync line alone no longer answers this column)")


def _proof_verdict(feats):
    """missing if any feature still owes a run; not-needed if every one was declared none-needed; else recorded."""
    proofs = [f["e2e_proof"] for f in feats]
    if "missing" in proofs:
        return "missing"
    return "not-needed" if proofs and all(p == "not-needed" for p in proofs) else "recorded"


def exit_code(res, freshness="warn", proof="warn", parked="warn"):
    if os.environ.get("QA_ENGINE_DRIFT", "warn") == "block" and (res.get("engine") or {}).get("verdict") == "fail":
        return 1
    if res.get("error"):
        return 0
    if parked == "block" and res["verdict"].get("new_parked") == "unexplained":
        return 1
    if freshness == "block" and res["verdict"]["spec_freshness"] == "stale":
        return 1
    if proof == "block" and res["verdict"]["e2e_proof"] == "missing":
        return 1
    if proof == "block" and res["verdict"].get("web_e2e_proof") == "missing":
        return 1
    return 0


def _shown(status):
    """How an E2E status reads on the PR comment: not-needed → "not needed"."""
    return "not needed" if status == "not-needed" else status


def _icon(status):
    return {"synced": "✅", "none-needed": "✅", "only-shared": "➖", "stale": "❌",
            "HEALTHY": "✅", "DEGRADED": "⚠️", "CRITICAL": "❌", "recorded": "✅", "missing": "⬜", "not-needed": "➖"}.get(status, "")


# What a person reads for each spec status (bd-u8r04u). The keys stay the machine contract —
# analyse(), exit_code() and the QA dashboard read them; only these words are for people.
_SPEC_WORDS = {"synced": "Scenarios updated", "none-needed": "No update needed",
               "only-shared": "Only shared code changed, no update expected"}
_SPEC_SHORT = {"synced": "updated", "none-needed": "not needed", "only-shared": "shared only",
               "stale": "NOT UPDATED"}


def _spec_cell(name, status, reason="", row=None):
    """The PR comment's Gherkin-spec cell: what happened and, when stale, what to do. A refused skip says why; an
    accepted skip that could not be checked against the diff (refactor, revert) shows as a skip, never as a tick."""
    row = row or {}
    if status == "stale" and row.get("skip_refused"):
        return ("❌ **Skip refused** — %s Write the scenarios for `%s.feature`, or give a skip category the diff "
                "supports: `Spec-Sync: %s=none-needed (<category>: <why>)`." % (reason, name, name))
    if status == "none-needed" and row.get("skip_warned"):
        return "⚠️ Skipped — _%s_ — %s" % (reason, row.get("skip_why") or "would be refused once the stricter skip rule is on")
    if status == "none-needed" and row.get("skip_category") and not row.get("skip_verified"):
        return "⚠️ Skipped (%s, not checked against the diff) — _%s_" % (row["skip_category"], reason)
    if status == "stale":
        return ("❌ **Test scenarios not updated** — the %s code changed, but `%s.feature` didn't. "
                "Add or update its scenarios, or, if nothing a teacher sees changed, add "
                "`Spec-Sync: %s=none-needed (<category>: <why>)` to the PR description — the category is one of "
                "refactor, logging, test-only, docs, revert." % (name, name, name))
    cell = "%s %s" % (_icon(status), _SPEC_WORDS.get(status, status))
    if reason:
        cell += " — _%s_" % reason
    return cell


def _cassette_owner():
    owner = (os.environ.get("QA_CASSETTE_OWNER") or "@mah-noor1").strip()
    return owner if owner.startswith("@") else "@" + owner


def _regression_note(reg):
    """One line reconciling a raw run status against the known-findings gate. '' when the row carries
    no verdict (a chrome run, or a row written before the field existed) — the report then shows the
    raw status alone, as before. A CRITICAL run is CLEAN when its only FAILs are documented findings."""
    if not reg:
        return ""
    if reg.get("gate") == "fail":
        return "❌ NEW REGRESSION: %s" % ", ".join(reg.get("new_failures") or ["?"])
    note = "✅ no new regressions"
    if reg.get("known"):
        note += " (%d known: %s)" % (len(reg["known"]), ", ".join(reg["known"]))
    if reg.get("fixed"):
        note += " · ✓ now fixed: %s" % ", ".join(reg["fixed"])
    return note


def regressed_features(res):
    """Features whose most recent recorded run has a NEW regression (unlisted FAIL)."""
    return [n for n in res.get("features", [])
            if (res["per_feature"].get(n, {}).get("regression") or {}).get("gate") == "fail"]


def _any_regression_verdict(res):
    return any(res["per_feature"].get(n, {}).get("regression") for n in res.get("features", []))


def mock_feature_set():
    """Features enrolled in the mock lane (layer 1): those whose driver
    <drivers_dir>/<f>.cjs carries a `@mock-lane` marker in its first 5 lines. This mirrors
    .claude/qa/engine/hooks/lib/mock-lane.sh exactly, so the pre-push report and the commit-time hooks cannot
    disagree about which lane a feature is on. E2E_MOCK_FEATURES overrides for a one-off. ROOT is the
    repo impact.py lives in, which is always the repo it analyses (`--repo .` from the checkout root)."""
    override = os.environ.get("E2E_MOCK_FEATURES")
    if override:
        return {f.strip() for f in override.split(",") if f.strip()}
    d = os.path.join(_M["root"] or ROOT, _M["drivers_dir"])
    out = set()
    try:
        names = sorted(os.listdir(d))
    except OSError:
        return out
    for fn in names:
        if not fn.endswith(".cjs"):
            continue
        try:
            with open(os.path.join(d, fn), encoding="utf-8") as fh:
                head = [next(fh, "") for _ in range(5)]
        except OSError:
            continue
        if any(re.match(r"^//\s*@mock-lane", ln) for ln in head):
            out.add(fn[:-4])
    return out


def chrome_paused():
    """The chrome lane (layer 2) is paused unless E2E_CHROME_ON=1 — same switch as mock-lane.sh."""
    return os.environ.get("E2E_CHROME_ON", "0") != "1"


def _drive_block(res):
    """The 'how to drive the E2E' recommendation, lane-aware. Mock-capable features go to the mock
    lane (layer 1: commit-e2e.sh, no browser, tests THIS commit). Chrome-only features are layer 2:
    noted as paused (with the scaffold hint that would move them onto the mock lane) unless
    E2E_CHROME_ON=1, in which case their WhatsApp-Web commands (the manifest's slash command) are shown."""
    feats = res.get("features") or []
    mock_set = mock_feature_set()
    mock = [f for f in feats if f in mock_set]
    chrome = [f for f in feats if f not in mock_set]
    head = (res.get("head") or "HEAD")[:12]
    L = []
    if mock:
        L += ["### Then drive the targeted E2E — mock lane (layer 1)",
              "Tests THIS commit, no browser, no WhatsApp number:",
              "```",
              "bash .claude/qa/engine/bin/commit-e2e.sh %s --features %s" % (head, ",".join(mock)),
              "```",
              "It boots the bot from a detached worktree at this commit behind a mock Graph API, drives the",
              "feature scripts, and appends `.claude/qa/ledgers/runs.jsonl` — the row this check reads as proof.",
              "Vendors are cassette replay-strict: a miss fails loudly and names the scenario. Commit the",
              "`runs.jsonl` row (and any new fixtures).", ""]
    if chrome:
        if chrome_paused():
            L += ["> **Chrome lane (layer 2) is paused** — %s not auto-driven here (no `@mock-lane` driver yet)."
                  % ", ".join("`%s`" % c for c in chrome),
                  "> Scaffold a mock driver to move it onto layer 1: `python3 .claude/qa/engine/bin/scaffold-driver.py <feature>`",
                  "> (then fill in the interactions). Or set `E2E_CHROME_ON=1` to drive it on WhatsApp Web against staging.", ""]
        else:
            L += ["### Then drive the targeted E2E — chrome lane (layer 2)",
                  "```"] + ["%s %s" % (_M["command"], c) for c in chrome] + ["```",
                  "Against staging, from a Claude Code session with a linked WhatsApp Web tab (`%s` checks the" % _M["command"],
                  "preconditions). The run appends to `.claude/qa/ledgers/runs.jsonl`.", ""]
    if not L:  # no features split either way — fall back to whatever the selector emitted
        L += ["### Then drive the targeted E2E", "```"] + (res.get("commands") or []) + ["```", ""]
    return L


def _web_markdown(res, proof="warn"):
    """The 'Portal — web lane' section: which portal features this range touched, their spec, and whether a
    web-lane run (runs.jsonl, surface web) was recorded for it. [] when the range touched no portal feature."""
    feats = res.get("web_features") or []
    if not feats:
        return []
    wp = res["web_per_feature"]
    L = ["### Portal — web lane (headless browser, local stack)", "",
         "| Web feature | Pulled in by | Gherkin spec | E2E run recorded |", "|---|---|---|---|"]
    for name in feats:
        w = wp[name]
        files = w["changed_files"]
        via = ", ".join("`%s`" % os.path.basename(p) for p in files[:3]) + (" +%d" % (len(files) - 3) if len(files) > 3 else "")
        spec = _spec_cell(name, w["spec_status"], w.get("spec_reason") or "", w)
        cell = "%s %s" % (_icon(w["e2e_proof"]), _shown(w["e2e_proof"]))
        if w.get("total"):
            cell += " — %s/%s" % (w.get("passed"), w["total"])
        elif w.get("e2e_reason"):
            cell += " — %s" % w["e2e_reason"]
        L.append("| **%s** (%d scenarios) | %s | %s | %s |" % (name, w["scenario_count"], via or "—", spec, cell))
    v = res["verdict"].get("web_e2e_proof", "n/a")
    L += ["", "**Web E2E proof: %s** (mode: %s)" % (_shown(v), proof), ""]
    stale = [n for n in feats if wp[n]["spec_status"] == "stale"]
    if stale:
        L += ["#### Sync the portal specs first",
              "Own files of **%s** changed but the matching `tests/features/web/*.feature` did not. In Claude Code, in this clone:"
              % ", ".join(stale), "", "```", "/sync-specs %s" % " ".join(stale), "```",
              "Then `python3 .claude/qa/engine/bin/validate_specs.py --only %s` — a new scenario also needs its driver code "
              "(a page area: a row in `.claude/qa/web/gen_page_features.py`, re-run it)." % ",".join(stale), "",
              "If the change genuinely alters nothing a user sees, declare it in a commit trailer or the PR body:", "",
              "```", "Spec-Sync: %s=none-needed (<why>)" % ",".join(stale), "```", ""]
    if v == "missing":
        head = (res.get("head") or "HEAD")[:12]
        L += ["Drive it (tests THIS commit, headless, on a local stack — no deploy, no WhatsApp number):", "", "```",
              "bash .claude/qa/engine/bin/commit-e2e.sh %s" % head, "```",
              "or one feature: `npm run e2e:web -- %s` (add `--headed` to watch). Commit the `runs.jsonl` row it appends."
              % feats[0], ""]
    return L


def _unowned_markdown(res):
    """The strict-coverage block (bd-8x4vmn.1): runtime code no feature owns changed, so its spec does not exist yet."""
    if not res.get("unowned"):
        return []
    files = res["unowned"]
    shown = ", ".join("`%s`" % u for u in files[:8]) + (" and %d more" % (len(files) - 8) if len(files) > 8 else "")
    L = ["### Code no feature owns",
         "This repo is `coverage: strict`: every runtime file belongs to a feature with a `.feature` spec. "
         "This range changed %d that no feature owns: %s." % (len(files), shown), ""]
    if res.get("unowned_declared"):
        L += ["Declared none-needed in the PR: %s" % res["unowned_declared"], ""]
    else:
        L += ["In Claude Code, in this clone, run `/sync-specs`: it adds each file to the feature that owns it in "
              "`feature-map.yaml` (a new feature when none does) and creates or updates that feature's `.feature`.",
              "If the change alters no teacher-visible behaviour, declare it in a commit trailer or the PR body:", "",
              "```", "Spec-Sync: none-needed (<why>)", "```", ""]
    return L


def _render_markdown(res, freshness="warn", proof="warn"):
    L = [_M["marker"], "## QA impact — Gherkin sync + targeted E2E", ""]
    eng = res.get("engine") or {}
    # Only a line that says something: a comparison with upstream, or no engine version at all. A machine that cannot
    # read upstream (GitHub's, for a private engine home) would otherwise print the same warning on every PR.
    if eng.get("upstream") is not None or eng.get("verdict") == "fail":
        icon = {"ok": "✅", "warn": "⚠️", "fail": "❌"}.get(eng.get("verdict"), "⚠️")
        up = ("v" + eng["upstream"]) if eng.get("upstream") else "unknown"
        L += ["%s Engine: this repo v%s · upstream %s · %s" % (icon, eng.get("downstream") or "?", up, eng.get("verdict")), ""]
    if res.get("error"):
        L += ["⚠️ Could not analyse this range: %s" % res["error"], ""]
        return "\n".join(L)
    if not res["features"] and res.get("unowned") and not res.get("web_features"):
        L += ["Range `%s`" % res["range"], "",
              "**Spec freshness: %s** (mode: %s)" % (res["verdict"]["spec_freshness"], freshness), ""]
        return "\n".join(L + _unowned_markdown(res))
    if not res["features"]:
        if res.get("web_features"):
            L += ["Range `%s` — no WhatsApp-bot feature affected." % res["range"], "",
                  "**Spec freshness: %s** (mode: %s)" % (res["verdict"]["spec_freshness"], freshness), ""]
            return "\n".join(L + _web_markdown(res, proof))
        L += ["No WhatsApp-bot or portal feature is affected by this range (docs, infra, tests, or ignored paths only).",
              "Nothing to sync, nothing to drive.", ""]
        return "\n".join(L)
    v = res["verdict"]
    L += ["Range `%s`" % res["range"], "",
          "| Feature | Pulled in by | Gherkin spec | E2E run recorded | Cassette |", "|---|---|---|---|---|"]
    for name in res["features"]:
        f = res["per_feature"][name]
        via = "shared file only" if f["only_shared"] else ", ".join("`%s`" % os.path.basename(p) for p in f["changed_files"][:3])
        if len(f["changed_files"]) > 3 and not f["only_shared"]:
            via += " +%d" % (len(f["changed_files"]) - 3)
        spec = _spec_cell(name, f["spec_status"], f["spec_reason"] or "", f)
        # E2E-run cell answers only "did the mock run for this commit" (+ any regression note).
        proof_cell = "%s %s" % (_icon(f["e2e_proof"]), _shown(f["e2e_proof"]))
        if f.get("e2e_reason"):
            proof_cell += " — %s" % f["e2e_reason"]
        note = _regression_note(f.get("regression"))
        if note:
            proof_cell += "<br>%s" % note
        # Cassette is its OWN column: a miss is a fixture-recording gap, not the run failing, so it
        # never sits in the E2E cell (where it read like a CRITICAL break). ✅ recorded once a run
        # landed and every vendor answer replayed; — when no run recorded (nothing to say yet).
        cm = (res.get("cassette_misses") or {}).get(name)
        if cm:
            cassette_cell = "📼 %d missing — %s record" % (cm, _cassette_owner())
        elif f["e2e_proof"] not in ("missing", "not-needed"):
            cassette_cell = "✅ recorded"
        else:
            cassette_cell = "—"
        L.append("| **%s** (%d scenarios) | %s | %s | %s | %s |" % (
            name, f["scenario_count"], via, spec, proof_cell, cassette_cell))
    L += ["", "**Spec freshness: %s** (mode: %s) · **E2E proof: %s** (mode: %s)" % (
        v["spec_freshness"], freshness, _shown(v["e2e_proof"]), proof), ""]
    hn = res.get("hook_notes")
    if hn and v.get("e2e_proof") == "missing":
        L += ["<sub>Why a run is missing comes from the hook notes each author's machine publishes (`refs/qa-hooks/*`): "
              "%d of this PR's %d commit(s) have one.</sub>" % (hn["with_notes"], hn["commits"]), ""]
    regressed = regressed_features(res)
    if regressed:
        L += ["**❌ New regressions in %s** — a scenario broke that is not a documented known finding "
              "(see the E2E column). This is separate from a run being CRITICAL: a CRITICAL run can still "
              "be regression-clean." % ", ".join(regressed), ""]
    elif _any_regression_verdict(res):
        L += ["**✅ No new regressions** — every recorded FAIL is a documented known finding, so a "
              "CRITICAL status here is expected debt, not a break this range introduced.", ""]
    stale = [n for n, f in res["per_feature"].items() if f["spec_status"] == "stale"]
    if stale:
        L += ["### Sync the specs first",
              "Own files of **%s** changed but the matching `.feature` did not. In Claude Code, in this clone:" % ", ".join(stale),
              "", "```", "/sync-specs %s" % " ".join(stale), "```",
              "It authors through `gherkin-spec-sync` → `gherkin-test-cases`, never deletes (tags `@obsolete`), then gates on",
              "`python3 .claude/qa/engine/bin/validate_specs.py --only %s`." % ",".join(stale), "",
              "If the change genuinely alters no teacher-visible behaviour, say so where this check can read it — a commit trailer",
              "or a line in the PR body:", "", "```", "Spec-Sync: %s=none-needed (<why>)" % ",".join(stale), "```", ""]
    L += _unowned_markdown(res)
    # The how-to-drive block is a fix instruction: show it ONLY when something is actionable — a stale
    # spec, an un-recorded E2E run, or missing cassettes. On a fully-green range the developer already
    # drove it (that is what "recorded" means), so the block is noise — collapse it to one line.
    actionable = v["spec_freshness"] == "stale" or v.get("e2e_proof") == "missing" or bool(res.get("cassette_misses"))
    if actionable:
        L += _drive_block(res)
    else:
        L += ["✅ Nothing to drive — specs synced and the E2E run is recorded for this range.", ""]
    if res["fallback"]:
        L += ["> ⚠️ Unmapped in-scope files pulled in the SAFE subset: %s — add them to `feature-map.yaml`." % ", ".join("`%s`" % u for u in res["unmapped"]), ""]
    if res["full_suite"]:
        L += ["> This range targets a promotion branch: the map asks for `%s` (the whole suite)." % res["full_suite"], ""]
    L += _web_markdown(res, proof)
    return "\n".join(L)


def _render_text(res, freshness="warn", proof="warn"):
    """Terminal form for the pre-push hook. Empty when there is nothing to say."""
    if res.get("error"):
        return "qa: could not analyse the pushed range — %s" % res["error"]
    if not res["features"] and not res.get("web_features") and not res.get("unowned"):
        return ""
    v = res["verdict"]
    L = ["┌ QA · pushing %s → touches: %s" % (res["range"], ", ".join(
        res["features"] + ["portal: %s" % f for f in res.get("web_features") or []]))]
    for name in res["features"]:
        f = res["per_feature"][name]
        extra = ""
        cm = (res.get("cassette_misses") or {}).get(name)
        if cm:
            extra += " 📼%d missing" % cm
        why = " (%s)" % f["e2e_reason"] if f.get("e2e_reason") else ""
        L.append("│   %-13s spec: %-12s e2e: %s%s%s" % (
            name, _SPEC_SHORT.get(f["spec_status"], f["spec_status"]), f["e2e_proof"], why, extra))
    stale = [n for n, f in res["per_feature"].items() if f["spec_status"] == "stale"]
    if stale:
        L.append("│ specs STALE for %s → in Claude Code: /sync-specs %s" % (", ".join(stale), " ".join(stale)))
        L.append("│   or declare it: commit trailer  Spec-Sync: %s=none-needed (<why>)" % ",".join(stale))
        if freshness == "block":
            L.append("│ BLOCKED until the specs are synced (committed) or declared. Warn only, this push: QA_HOOKS_SOFT=1")
    mock_set = mock_feature_set()
    feats = res["features"]
    mock = [f for f in feats if f in mock_set]
    chrome = [f for f in feats if f not in mock_set]
    head = (res.get("head") or "HEAD")[:12]
    if mock:
        L.append("│ mock lane (layer 1 — tests this commit, no browser):")
        L.append("│   bash .claude/qa/engine/bin/commit-e2e.sh %s --features %s" % (head, ",".join(mock)))
    if chrome:
        if chrome_paused():
            L.append("│ chrome lane (layer 2) PAUSED — %s not auto-driven "
                     "(scaffold-driver.py <feature> to move it onto mock, or E2E_CHROME_ON=1)" % ",".join(chrome))
        else:
            L.append("│ chrome lane (layer 2): " + "   ".join("%s %s" % (_M["command"], c) for c in chrome))
    if not mock and not chrome:
        L.append("│ then: " + "   ".join(res["commands"]))
    regressed = regressed_features(res)
    if regressed:
        L.append("│ ❌ NEW REGRESSIONS: " + ", ".join(
            "%s(%s)" % (n, ",".join(res["per_feature"][n]["regression"]["new_failures"] or ["?"])) for n in regressed))
    elif _any_regression_verdict(res):
        L.append("│ ✅ no new regressions — recorded FAILs are all documented known findings")
    for name in res.get("web_features") or []:
        w = res["web_per_feature"][name]
        L.append("│   %-18s web lane  spec: %-12s e2e: %s" % (
            name, _SPEC_SHORT.get(w["spec_status"], w["spec_status"]), w["e2e_proof"]))
    wstale = [n for n in res.get("web_features") or [] if res["web_per_feature"][n]["spec_status"] == "stale"]
    if wstale:
        L.append("│ portal specs STALE for %s → in Claude Code: /sync-specs %s" % (", ".join(wstale), " ".join(wstale)))
    if res["verdict"].get("web_e2e_proof") == "missing":
        L.append("│ web lane (portal, headless — tests this commit):")
        L.append("│   bash .claude/qa/engine/bin/commit-e2e.sh %s" % (res.get("head") or "HEAD")[:12])
    if res.get("unowned"):
        L.append("│ code NO FEATURE OWNS (coverage: strict): %s" % ", ".join(res["unowned"][:5])
                 + (" +%d more" % (len(res["unowned"]) - 5) if len(res["unowned"]) > 5 else ""))
        L.append("│   → in Claude Code: /sync-specs (maps it to a feature and creates its .feature), "
                 "or Spec-Sync: none-needed (<why>)")
    L.append("└ re-run any time: npm run qa:impact")
    return "\n".join(L)


# ── new parked scenarios need a reason (bd-kbo9h0.18) ─────────────────────────────────────────────────────────────────
# A scenario born @wip/@draft stayed parked forever: 879 of NIETE's 881 parked scenarios were parked from birth. The
# spec-writing skills now write a scenario live when its code and driver exist; parking is for spec-ahead-of-code or
# a lane that cannot drive it, and says so in a `# parked: <reason>` line. This lists the scenarios a range newly
# parks without that line. Mode: --parked / QA_NEW_PARKED (warn first; block once the warn period showed it is right).
PARKED_TAGS = {"@wip", "@draft"}
PARKED_REASON = re.compile(r"^\s*#\s*parked:\s*(\S.*?)\s*$", re.I)


def _parked_mode_default():
    m = os.environ.get("QA_NEW_PARKED", "warn")
    return m if m in MODES else "warn"


def _parked_in(text, feature):
    """{key: (id, title, reason)} for the scenarios parked in this feature file. key is the id tag, else the title.
    The reason is a `# parked:` comment touching the scenario: among its tag/comment lines above, or in its body."""
    import spec_quality as sq
    lines = text.splitlines()
    out = {}
    starts = [i for i, l in enumerate(lines) if re.match(r"^\s*Scenario( Outline| Template)?:", l)]
    for sc in sq.parse(text):
        tags = {t.lower() for t in sc["tags"]}
        if not tags & PARKED_TAGS:
            continue
        sid = next((m.group(1) for m in map(sq.ID_TAG.match, sc["tags"]) if m), None)
        i = next((k for k in starts if lines[k].split(":", 1)[1].strip() == sc["title"]), None)
        reason = None
        if i is not None:
            j = i - 1
            while j >= 0 and lines[j].strip().startswith(("@", "#")):
                j -= 1
            nxt = next((k for k in starts if k > i), len(lines))
            body = lines[j + 1:nxt]
            # the next scenario's own tag/comment block belongs to it, not to this one
            while body and body[-1].strip().startswith(("@", "#")) and nxt < len(lines):
                body.pop()
            for l in body:
                m = PARKED_REASON.match(l)
                if m:
                    reason = m.group(1); break
        out[sid or sc["title"]] = (sid, sc["title"], reason)
    return out


def new_parked(repo, rng):
    """[{feature, id, title, reason}] for scenarios parked at the range's head that did not exist, or were live, at
    its base. reason is the `# parked:` text, or None."""
    if "..." in rng:
        a, head = rng.split("...", 1)
        base = (_git(repo, "merge-base", a, head).stdout or "").strip() or a
    else:
        base, head = rng.split("..", 1)
    out = []
    changed = [p for p in changed_paths(repo, rng) if p.endswith(".feature")]
    if not changed:
        return out
    # parked at base in ANY feature file: renaming or moving a parked scenario does not park it anew
    before = {}
    for path in _git(repo, "ls-tree", "-r", "--name-only", base).stdout.splitlines():
        if path.endswith(".feature"):
            before.update(_parked_in(_git(repo, "show", "%s:%s" % (base, path)).stdout, ""))
    for path in changed:
        feature = os.path.basename(path)[: -len(".feature")]
        now = _git(repo, "show", "%s:%s" % (head, path))
        if now.returncode:
            continue
        for key, (sid, title, reason) in sorted(_parked_in(now.stdout, feature).items()):
            if key not in before:
                out.append({"feature": feature, "id": sid, "title": title, "reason": reason})
    return out


def analyse(repo, base, head, pr_body="", target_branch=""):
    res = _analyse(repo, base, head, pr_body=pr_body, target_branch=target_branch)
    res.setdefault("verdict", {})
    if res.get("error") or not res.get("range"):
        res["new_parked"] = []; res["verdict"]["new_parked"] = "n/a"
        return res
    res["new_parked"] = new_parked(os.path.abspath(repo), res["range"])
    res["verdict"]["new_parked"] = "unexplained" if any(x["reason"] is None for x in res["new_parked"]) else "ok"
    return res


def _parked_lines(res, parked, prefix):
    bare = [x for x in res.get("new_parked") or [] if x["reason"] is None]
    if not bare or parked == "off":
        return []
    L = [prefix + "%s %d new parked scenario(s) with no reason (mode: %s) — add a `# parked: <reason>` line to each, "
         "or drop @wip/@draft if its code and driver exist (promote-auto makes a passing one live):" % (
             "❌" if parked == "block" else "⚠️", len(bare), parked)]
    L += [prefix + "  - %s `%s` %s" % (x["feature"], x["id"] or "(no id)", x["title"][:90]) for x in bare]
    return L


def render_markdown(res, freshness="warn", proof="warn", parked="warn"):
    md = _render_markdown(res, freshness, proof)
    extra = _parked_lines(res, parked, "")
    return md + ("\n\n" + "\n".join(extra) if extra else "")


def render_text(res, freshness="warn", proof="warn", parked="warn"):
    txt = _render_text(res, freshness, proof)
    extra = _parked_lines(res, parked, "│ ")
    return (txt + "\n" if txt else "") + "\n".join(extra) if extra else txt


def main(argv):
    ap = argparse.ArgumentParser(description="QA impact of a commit range: features, spec freshness, E2E proof")
    ap.add_argument("--repo", default="", help="repo root (default: the tenants.yaml repo above the cwd)")
    ap.add_argument("--base", required=True)
    ap.add_argument("--head", required=True)
    ap.add_argument("--pr-body-file", default="")
    ap.add_argument("--target-branch", default="")
    ap.add_argument("--format", choices=("md", "text", "json"), default="md")
    ap.add_argument("--freshness", choices=MODES, default=os.environ.get("QA_SPEC_FRESHNESS", "warn"))
    ap.add_argument("--proof", choices=MODES, default=os.environ.get("QA_E2E_PROOF", "warn"))
    ap.add_argument("--parked", choices=MODES, default=_parked_mode_default())
    ap.add_argument("--md-out", default="")
    ap.add_argument("--json-out", default="")
    a = ap.parse_args(argv[1:])
    body = ""
    if a.pr_body_file and os.path.isfile(a.pr_body_file):
        with open(a.pr_body_file, encoding="utf-8", errors="replace") as fh:
            body = fh.read()
    repo = a.repo
    if not repo:
        try:
            repo = _tl.repo_root()
        except _tl.ManifestError as e:
            print("[qa-impact] %s" % e, file=sys.stderr)
            return 0          # not a guarded repo: nothing to report, never a failed check
    res = analyse(repo, a.base, a.head, pr_body=body, target_branch=a.target_branch)
    md = render_markdown(res, a.freshness, a.proof, a.parked)
    if a.md_out:
        with open(a.md_out, "w", encoding="utf-8") as fh:
            fh.write(md + "\n")
    if a.json_out:
        with open(a.json_out, "w", encoding="utf-8") as fh:
            json.dump(res, fh, indent=1)
    out = {"md": md, "text": render_text(res, a.freshness, a.proof, a.parked), "json": json.dumps(res, indent=1)}[a.format]
    if out:
        print(out)
    return exit_code(res, a.freshness, a.proof, a.parked)


if __name__ == "__main__":
    sys.exit(main(sys.argv))
