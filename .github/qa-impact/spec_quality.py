#!/usr/bin/env python3
"""spec_quality — a rubric score for Gherkin scenarios: would this scenario catch a bug? (bd-kbo9h0.1)

    sync writes specs → validate_specs (is the file well-formed?) → spec_quality (is each scenario a TEST?) → run

    python3 .claude/qa/engine/bin/spec_quality.py                  # every spec dir in this repo's tenants.yaml
    python3 .claude/qa/engine/bin/spec_quality.py --only menu,status
    python3 .claude/qa/engine/bin/spec_quality.py --json
    python3 .claude/qa/engine/bin/spec_quality.py --spec-dir <dir> [--spec-dir <dir> …]

EXIT: 0 always once it could read specs (advisory: a score, never a gate) · 3 could not decide (no spec dir).

validate_specs answers "will this file run the way it reads". It cannot see a scenario that runs perfectly and can
never fail: a Then that only checks a page opened, a refusal that never checks the success stayed away, a @wip
scenario counted as coverage. Those are what this scores, per scenario:

  live            not @wip / @draft / @obsolete / @skip (feature-level tags included) — anything else never runs
  acts            some When does something (taps, types, sends, saves…); "opens <page>" alone is a visit
  outcome         some Then checks a result: a saved/listed/sent/counted state, or exact text after an action;
                  "X opens", "lands on", "greets" are not results
  refusal         the title says something is refused, wrong, blocked or never happens
  absent_checked  (refusals only) some Then says the success did NOT happen ("no …", "not …", "never …")
  traced          the scenario's own comment block, tags or title cite a bead (bd-…); a feature header does not count
  no_then         the scenario has no Then at all

The words are heuristics and are documented as such: the score ranks scenarios for a reviewer and shows a trend.
Whether a scenario actually catches a bug is measured by mutate.sh, not here.
"""
import argparse, json, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
CANNOT_DECIDE = 3

NOT_LIVE = {"@wip", "@draft", "@obsolete", "@skip"}
ID_TAG = re.compile(r"^@([A-Z]{1,5}\d{2,}[a-z]?)$")   # M06, PL01, T445b; never a priority tag like @P1
ACT = re.compile(r"\b(taps?|tapped|press(es|ed)?|types?|typed|enters?|sends?|sent|submits?|picks?|marks?|adds?|removes?|"
                 r"saves?|records?|uploads?|chooses?|choose|replies|answers?|signs? (in|out)|selects?|switch(es)?|"
                 r"fills?|clicks?|plays?|deletes?|edits?|confirms?|scans?|shares?|forwards?|reloads?|retries|retry)\b", re.I)
STRONG = re.compile(r"\b(listed|not listed|saved|stored|recorded|written|count(s|ed)?|total|score[sd]?|sent|receives?|"
                    r"replies|reply|message|row|is still|no longer|fewer|exactly|refused|rejected|disabled|"
                    r"status|redirect(s|ed)?|PDF|downloads?|charged|billed|deleted|removed|added|marked|appears once|"
                    r"only|none|nothing)\b", re.I)
WEAK = re.compile(r"\b(opens?|loads?|healthy|is shown|are shown|shows|appears|lands on|settles on|greets|is visible)\b", re.I)
REFUSAL = re.compile(r"\b(wrong|refus\w*|reject\w*|invalid|malformed|not allowed|cannot|can't|denied|unknown|expired|"
                     r"tampered|forbidden|blocked|outside|no account|never|not (shown|sent|counted|offered|asked))\b", re.I)
ABSENT = re.compile(r"\b(no|not|never|nothing|none|without|absent|hidden|isn't|doesn't|stays? (off|away|out))\b", re.I)
BEAD = re.compile(r"\bbd-[a-z0-9]+(\.\d+)*\b", re.I)
STEP = re.compile(r"^(Given|When|Then|And|But)\b")


def _then_line_is_outcome(line, acts):
    if STRONG.search(line):
        return True
    if '"' in line and acts:          # exact expected text, after the scenario did something
        return True
    if WEAK.search(line) or '"' in line:
        return False
    return True                      # some other concrete assertion ("a tray asks first")


def parse(text):
    """Yield one dict per scenario: id, title, tags, comments (contiguous block above it), steps."""
    feature_tags, pending_tags, block, seen_feature, cur = [], [], [], False, None
    for raw in text.splitlines():
        s = raw.strip()
        if not s:
            block = []                # a comment counts only when it touches the scenario
            continue
        if s.startswith("#"):
            block.append(s); continue
        if s.startswith("@"):
            pending_tags += s.split(); continue
        if s.startswith("Feature:"):
            feature_tags, pending_tags, block, seen_feature = pending_tags, [], [], True
            continue
        if s.startswith(("Scenario:", "Scenario Outline:", "Scenario Template:")):
            if cur: yield cur
            tags = feature_tags + pending_tags
            sid = next((ID_TAG.match(t).group(1) for t in pending_tags if ID_TAG.match(t)), None)
            title = s.split(":", 1)[1].strip()
            cur = {"id": sid or title[:60], "title": title, "tags": tags, "comments": block, "steps": []}
            pending_tags, block = [], []
            continue
        if s.startswith(("Background:", "Rule:", "Examples:", "Scenarios:")):
            if s.startswith("Background:") and cur: yield cur; cur = None
            continue
        if cur is not None and STEP.match(s):
            cur["steps"].append(s)
    if cur: yield cur


def score(sc):
    whens, thens, kind = [], [], None
    for st in sc["steps"]:
        k = st.split()[0]
        if k in ("Given", "When", "Then"): kind = k
        if kind == "When": whens.append(st)
        elif kind == "Then": thens.append(st)
    tags = {t.lower() for t in sc["tags"]}
    acts = any(ACT.search(w) for w in whens)
    refusal = bool(REFUSAL.search(sc["title"]))
    return {
        "id": sc["id"], "title": sc["title"],
        "live": not (tags & NOT_LIVE),
        "acts": acts,
        "outcome": bool(thens) and any(_then_line_is_outcome(t, acts) for t in thens),
        "refusal": refusal,
        "absent_checked": (any(ABSENT.search(t) for t in thens) if refusal else None),
        "traced": bool(BEAD.search(" ".join(sc["comments"] + sc["tags"] + [sc["title"]]))),
        "no_then": not thens,
    }


def score_file(path):
    with open(path, encoding="utf-8") as fh:
        return [score(sc) for sc in parse(fh.read())]


def _pct(n, d):
    return round(100 * n / d) if d else None


def summarise(rows):
    live = [r for r in rows if r["live"]]
    refusals = [r for r in live if r["refusal"]]
    return {
        "scenarios": len(rows), "live": len(live), "live_pct": _pct(len(live), len(rows)),
        "acts_pct": _pct(sum(r["acts"] for r in live), len(live)),
        "outcome_pct": _pct(sum(r["outcome"] for r in live), len(live)),
        "refusals": len(refusals), "refusal_absent_pct": _pct(sum(bool(r["absent_checked"]) for r in refusals), len(refusals)),
        "traced_pct": _pct(sum(r["traced"] for r in live), len(live)),
        "no_then": sum(r["no_then"] for r in rows),
    }


def collect(spec_dirs, only=None):
    feats, names = {}, {}
    for d in spec_dirs:
        for f in sorted(os.listdir(d)):
            if not f.endswith(".feature"): continue
            name = f[: -len(".feature")]
            if only and name not in only: continue
            key = name if name not in names else "%s/%s" % (os.path.basename(os.path.normpath(d)), name)
            names[name] = d
            feats[key] = score_file(os.path.join(d, f))
    return feats


def report(feats):
    allrows = [r for rs in feats.values() for r in rs]
    weakest = [{"feature": k, "id": r["id"], "title": r["title"]} for k, rs in feats.items() for r in rs
               if r["live"] and not r["acts"] and not r["outcome"]]
    return {"features": {k: summarise(rs) for k, rs in feats.items()}, "total": summarise(allrows), "weakest": weakest}


def _fmt(v):
    return "   -" if v is None else "%4d" % v


def print_table(rep):
    hdr = "%-28s %5s %5s %6s %6s %8s %6s %6s" % ("feature", "n", "live%", "acts%", "outc%", "refusal", "abs%", "trace%")
    print(hdr); print("-" * len(hdr))
    rows = list(rep["features"].items()) + [("TOTAL", rep["total"])]
    for k, s in rows:
        if k == "TOTAL": print("-" * len(hdr))
        print("%-28s %5d  %s   %s   %s %8d   %s   %s" % (k[:28], s["scenarios"], _fmt(s["live_pct"]), _fmt(s["acts_pct"]),
              _fmt(s["outcome_pct"]), s["refusals"], _fmt(s["refusal_absent_pct"]), _fmt(s["traced_pct"])))
    t = rep["total"]
    print("\nlive = runs at all · acts/outc/abs/trace are over LIVE scenarios · abs = refusals that check the success is absent")
    if t["no_then"]: print("%d scenario(s) have no Then at all" % t["no_then"])
    if rep["weakest"]:
        print("\n%d live scenario(s) neither act nor check an outcome, e.g.:" % len(rep["weakest"]))
        for w in rep["weakest"][:8]:
            label = w["title"][:90] if w["id"] == w["title"][:60] else "%s: %s" % (w["id"], w["title"][:90])
            print("  %s · %s" % (w["feature"], label))


def default_dirs():
    try:
        import tenants_lite as _tl
        m = _tl.load(_tl.repo_root())
    except Exception:
        return []
    dirs = [m.spec_abs]
    web = getattr(m, "web", None) or {}
    if web.get("spec_dir"):
        dirs.append(os.path.join(m.root, web["spec_dir"]))
    return [d for d in dirs if os.path.isdir(d)]


def main(argv):
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--spec-dir", action="append", default=[])
    ap.add_argument("--only", default="")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv[1:])
    dirs = a.spec_dir or default_dirs()
    missing = [d for d in dirs if not os.path.isdir(d)]
    if not dirs or missing:
        print("[spec-quality] cannot decide: no spec dir %s" % (", ".join(missing) or "(no tenants.yaml found)"), file=sys.stderr)
        return CANNOT_DECIDE
    only = {x.strip() for x in a.only.split(",") if x.strip()} or None
    rep = report(collect(dirs, only))
    if a.json: print(json.dumps(rep, indent=1))
    else: print_table(rep)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
