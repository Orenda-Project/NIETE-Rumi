#!/usr/bin/env python3
"""Red-first (bd-kbo9h0.31.29): seed-prior-target gives the driver an OPEN feedback-loop target from a lesson before.

COA104/105/107 read "a wait-time card" / "a think-pair-share card": a commitment card whose ask is that move alone. The
card is written about ONE fixed target (commitment-card.service targetBlock) — the scorer's focus_area, or, with
UPTAKE_LOOP_ENABLED, the open target carried from her previous lesson (coaching-trend loadPriorAction: the newest
completed session with a prioritized_action whose target has an indicator, framework fico). The donor lesson's focus is
student reasoning, so every card fused "a full-sentence reason" into the ask (8 Dec, 3 reflections each). This command
writes that previous lesson: one completed stub session of hers whose prioritized_action carries the open target, marked
qa-vidrec so purge-video-reco archives it with the other copies."""
import os, sys, json, io, contextlib, unittest.mock as m
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import niete_coaching_db as mod


class A:  # argparse stand-in
    def __init__(self, **kw): self.__dict__.update(kw)


def run_writes_open_fico_target():
    posts = []
    def fake_post(creds, path, body, prefer="return=representation"):
        posts.append((path, body)); return 201, [{"id": "S-1"}]
    def fake_donor(creds, uid, donor_id): return {"id": "D-1", "session_id": "W-1"}
    assert "seed-prior-target" in mod.EXT_CMDS, "no seed-prior-target command"
    assert "seed-prior-target" in mod.EXT_WRITES, "seed-prior-target is a write and must need --yes-write"
    out = io.StringIO()
    with m.patch.object(mod, "_post_soft", fake_post), m.patch.object(mod, "_donor", fake_donor), contextlib.redirect_stdout(out):
        mod.EXT_CMDS["seed-prior-target"]({"url": "u", "key": "k"}, "UID-1",
                                          A(indicator="F5", domain="teacher_subject_knowledge", name="Problem-Solving & Productive Struggle", yes_write=True))
    res = json.loads(out.getvalue().strip().splitlines()[-1])
    assert res.get("created") is True and res.get("id") == "S-1", res
    assert len(posts) == 1, posts
    path, body = posts[0]
    row = body[0]
    assert path.endswith("/coaching_sessions"), path
    assert row["user_id"] == "UID-1" and row["status"] == "completed", row
    assert row["conversation_state"].get("qa_seed") == mod.VIDREC_MARK, row
    pa = row["prioritized_action"]
    assert pa["framework"] == "fico" and pa["target_status"] == "open" and pa["attempt"] == 1, pa
    assert pa["target"] == {"indicator": "F5", "domain": "teacher_subject_knowledge", "name": "Problem-Solving & Productive Struggle"}, pa
    print("PASS seed-prior-target writes one completed session with an open FICO loop target")


def run_dry_run_writes_nothing():
    posts = []
    out = io.StringIO()
    with m.patch.object(mod, "_post_soft", lambda *a, **k: posts.append(a) or (201, [{}])), \
         m.patch.object(mod, "_donor", lambda *a: {"id": "D-1"}), contextlib.redirect_stdout(out):
        mod.EXT_CMDS["seed-prior-target"]({"url": "u", "key": "k"}, "UID-1", A(indicator="C1", domain="high_leverage_practices", name="Q", yes_write=False))
    assert not posts and json.loads(out.getvalue().strip())["dry_run"] is True
    print("PASS seed-prior-target without --yes-write is a dry run")


if __name__ == "__main__":
    run_writes_open_fico_target()
    run_dry_run_writes_nothing()
