#!/usr/bin/env python3
"""none_needed_policy — may this change skip its scenarios? One answer for every path that accepts a skip (bd-9157r.21).

A feature whose code changed owes its Gherkin. Three paths let an agent say it does not: a `Spec-Sync:
<feature>=none-needed (<why>)` commit trailer (spec_gate.py for commit-e2e, impact.py for the PR check), and
`e2e-autorun.sh --declare` (the Stop hook). Until this module they only checked that a reason EXISTED. In December
2026 three whatsapp-ai-bot PRs (#2801, #2855, #2870) shipped child-test behaviour a teacher and a child see with no
scenario, on reasons like "covered by Jest suites", "the switch is default OFF" and "the spec covers only the
WhatsApp door". Each was read as a pass.

A skip now names a CATEGORY, and the category is checked against the diff where it can be:

    test-only, docs   every changed file is a test / doc / ledger          verified from the paths
    logging           every changed code line is a log or telemetry call   verified from the diff
    comments          every changed code line is a comment or blank        verified from the diff (no category needed)
    refactor, revert  no behaviour change claimed                          accepted, NOT verified: listed every week

A change of tests and docs only, or of comments only, needs no category at all. Whatever the category, these
excuses are refused, because each one says the behaviour changed and the scenario was not written:
    covered by unit tests / Jest · a switch or flag that is off (scenarios run with it on) · on staging only ·
    the spec does not cover it (then the spec grows) · the feature has no E2E driver (then one is written)

    judge(reason, files, diff) -> {"ok", "category", "verified", "why"[, "warned"]}

ROLLOUT. QA_SKIP_POLICY=warn (the default until the team switches it) lets a refused skip through with
"warned": True and the refusal in "why", so the gates and the PR check SHOW what would be refused without stopping
anyone; QA_SKIP_POLICY=block refuses it. On 2026-12-15, 36 of the 37 skips on whatsapp-ai-bot staging in the past
week would have been refused, most for naming no category: a team-wide change is announced before it blocks.
"""
import os
import re

CATEGORIES = ("refactor", "logging", "test-only", "docs", "revert")
UNVERIFIED = ("refactor", "revert")

TEST_PATH = re.compile(r"(?:^|/)(?:tests?|__tests__|__mocks__)/|\.(?:test|spec)\.[cm]?[jt]sx?$|(?:^|/)test_[^/]*\.py$|_test\.py$"
                       r"|(?:^|/)\.claude/qa/(?:ledgers|fixtures)/|\.feature$")
DOC_PATH = re.compile(r"\.(?:md|mdx|txt|rst)$|(?:^|/)docs?/|(?:^|/)CHANGELOG|(?:^|/)README", re.I)
# The harness, CI and test stack are not product: a change to them alone is never a behaviour change for a teacher.
HARNESS_PATH = re.compile(r"^(?:\.github|\.claude|\.beads|scripts/e2e|scripts/qa)/")

# Each says: the behaviour changed, and the scenario was not written.
BANNED = [
    (re.compile(r"covered\s+(?:at\s+unit\s+level\s+)?by\s+(?:the\s+)?(?:jest|unit|[\w-]*\.test|tests?\b)|"
                r"\b(?:jest|unit[- ]tests?)\s+(?:suites?\s+)?(?:covers?|pins?|proves?)\b", re.I),
     "unit tests do not replace a scenario for behaviour someone sees: write the scenario"),
    (re.compile(r"\b(?:default\s+off|(?:switch|flag|setting|toggle)\w*\b[^.;]{0,40}\b(?:off|not\s+(?:yet\s+)?on|disabled)|"
                r"behind\s+a\s+(?:flag|switch)|until\s+it\s+is\s+switched\s+on)", re.I),
     "a switch that is off today is on tomorrow: write the scenario with the switch on (api.setAppSetting)"),
    (re.compile(r"\bonly\s+on\s+(?:\w+[_ -])?staging\b|\bstaging[- ]only\b", re.I),
     "staging is where the scenario runs: on staging only is the reason to write it"),
    (re.compile(r"\bspec\s+(?:only\s+)?covers?\s+only\b|\bspec\s+covers\s+only\b|\bnot\s+in\s+the\s+spec\b|"
                r"\bspec\s+does\s*n[o']t\s+cover\b|\bspec\s+covers\s+only\b|\bspec\s+covers\s+just\b", re.I),
     "a spec that does not cover the changed behaviour grows a scenario for it"),
    (re.compile(r"\bno\s+(?:e2e|mock[- ]lane|mock)?\s*driver\b|\bhas\s+no\s+(?:e2e|driver)\b", re.I),
     "a feature with no driver gets one: drive the scenario"),
]

LOG_CALL = re.compile(r"^\s*(?:await\s+)?(?:\w+\.)*(?:logToFile|logEvent|logError|logWarn|logInfo|logDebug|log|"
                      r"logger\.\w+|console\.\w+|recordModelCost|trace|metrics?\.\w+)\s*\(")
COMMENT = re.compile(r"^\s*(?://|#|/\*|\*/|\*(?:\s|$)|<!--)")


def _category(reason):
    m = re.match(r"^\s*([A-Za-z-]+)\s*(?::|—|–|-\s)", reason or "")
    if not m:
        return None
    c = m.group(1).lower()
    return c if c in CATEGORIES else None


def _code_lines(diff, code_files):
    """the changed (+/-) lines of code files, blank lines dropped, as (file, text)"""
    out, cur = [], None
    for ln in (diff or "").splitlines():
        if ln.startswith("+++ "):
            p = ln[4:].strip()
            cur = p[2:] if p.startswith("b/") else (None if p == "/dev/null" else p)
            continue
        if ln.startswith("--- "):
            if cur is None:
                p = ln[4:].strip()
                cur = p[2:] if p.startswith("a/") else None
            continue
        if ln.startswith("diff --git"):
            cur = None
            continue
        if ln[:1] in "+-" and cur in code_files and ln[1:].strip():
            out.append((cur, ln[1:]))
    return out


def mode():
    return "block" if os.environ.get("QA_SKIP_POLICY", "warn").strip().lower() == "block" else "warn"


def judge(reason, files, diff="", policy=None):
    """the verdict, softened to a warning in warn mode (see ROLLOUT)"""
    v = _judge(reason, files, diff)
    if not v["ok"] and (policy or mode()) == "warn":
        return dict(v, ok=True, warned=True, why="would be refused (QA_SKIP_POLICY=block): " + v["why"])
    return v


def _judge(reason, files, diff=""):
    reason = " ".join(str(reason or "").split())
    files = [f for f in (files or []) if f]
    code = [f for f in files if not TEST_PATH.search(f) and not DOC_PATH.search(f) and not HARNESS_PATH.search(f)]
    if not code:
        return {"ok": True, "category": "test-only" if any(TEST_PATH.search(f) for f in files) else "docs",
                "verified": True, "why": "only tests, specs, ledgers or docs changed"}
    lines = _code_lines(diff, set(code))
    if diff and not lines:
        return {"ok": True, "category": "comments", "verified": True, "why": "no code line changed"}
    if diff and all(COMMENT.match(t) for _, t in lines):
        return {"ok": True, "category": "comments", "verified": True, "why": "only comments changed"}
    for rx, why in BANNED:
        m = rx.search(reason)
        if m:
            return {"ok": False, "category": None, "verified": False,
                    "why": "refused: '%s' — %s." % (m.group(0), why)}
    cat = _category(reason)
    if not cat:
        return {"ok": False, "category": None, "verified": False,
                "why": "refused: a skip names its category first — %s: <why>. These code files changed: %s. "
                       "If the behaviour someone sees changed, none of the categories fits: write the scenario."
                       % (" | ".join(CATEGORIES), ", ".join(code[:5]))}
    if cat in ("test-only", "docs"):
        return {"ok": False, "category": cat, "verified": False,
                "why": "refused: '%s' but these files are code, not tests or docs: %s." % (cat, ", ".join(code[:5]))}
    if cat == "logging":
        if not diff:
            return {"ok": False, "category": cat, "verified": False, "why": "refused: 'logging' needs the diff to check"}
        bad = [(f, t.strip()) for f, t in lines if not LOG_CALL.match(t) and not COMMENT.match(t)
               and not re.match(r"^\s*[\w$.]+\s*:\s*[^;]*,?\s*$|^\s*[})\],;]+\s*$", t)]
        if bad:
            f, t = bad[0]
            return {"ok": False, "category": cat, "verified": False,
                    "why": "refused: 'logging' but %s changes a line that is not a log call: %s" % (f, t[:120])}
        return {"ok": True, "category": cat, "verified": True, "why": "every changed code line is a log call"}
    return {"ok": True, "category": cat, "verified": False,
            "why": "accepted as %s, not checked against the diff: listed in the weekly skip report" % cat}


def diff_for(repo, rng_or_sha, only=None, git=None):
    """(files, diff) for a commit or a range, with git -C repo, limited to `only` (a feature's own files) when given.
    Used by the gates that hold a repo and a sha."""
    import subprocess
    run = git or (lambda *a: subprocess.run(["git", "-C", repo, *a], capture_output=True, text=True).stdout)
    rng = rng_or_sha if (".." in rng_or_sha) else "%s^..%s" % (rng_or_sha, rng_or_sha)
    tail = ["--", *only] if only else []
    files = [l.strip() for l in run("diff", "--name-only", rng, *tail).splitlines() if l.strip()]
    return files, run("diff", "-U0", rng, *tail)


if __name__ == "__main__":
    import argparse
    import json
    ap = argparse.ArgumentParser(description="judge a none-needed reason against a commit or range")
    ap.add_argument("--repo", default=".")
    ap.add_argument("--rev", required=True, help="a commit sha or a range A..B")
    ap.add_argument("--reason", required=True)
    ap.add_argument("--files", default="", help="the feature's own files, one per line (default: every changed file)")
    a = ap.parse_args()
    fs, d = diff_for(a.repo, a.rev, [x for x in a.files.splitlines() if x.strip()])
    v = judge(a.reason, fs, d)
    print(json.dumps(v))
    raise SystemExit(0 if v["ok"] else 1)
