#!/usr/bin/env python3
"""Red-first (bd-kbo9h0.31.22): reset-history must take the archived sessions out of BOTH audio-hash lookups.

The bot's in-flight duplicate guard (audio-hash-cache.findInFlightCopies, bd-r2uzg1.18.15) treats every status that is
not completed/cancelled/abandoned/failed as "still being checked" for 4 hours. The lane-only status 'archived' is none
of those, so after cleanSlate (cancel-stuck + reset-history) the next upload of the same fixture was closed with "You
sent me this recording a little earlier and it is already being checked" and the pipeline never started: COA19, COA20,
COA27-COA29, COA10, COA66 "no progress for 90s at steps []" on the 8 Dec sweep. Archiving must also drop the
audio_hash, and cancel-stuck must leave an archived row alone (it is terminal for the lane)."""
import os, sys, unittest.mock as m
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import niete_coaching_db as mod


def run_reset_history_drops_hash():
    calls = []
    def fake_req(method, path, creds, body=None, prefer=None):
        calls.append((method, path, body)); return None
    def fake_get(creds, table, q):
        return [] if any(c[0] == "PATCH" for c in calls) else [{"id": "a"}]
    with m.patch.object(mod, "_req", fake_req), m.patch.object(mod, "_get", fake_get):
        mod.reset_history({"url": "u", "key": "k"}, "UID-1", yes_write=True)
    patches = [(p, b) for meth, p, b in calls if meth == "PATCH"]
    assert patches, "reset_history issued no PATCH"
    p, b = patches[0]
    assert "user_id=eq.UID-1" in p and "status=eq.completed" in p, p
    assert b.get("status") == "archived", b
    assert "audio_hash" in b and b["audio_hash"] is None, "archived rows keep their audio_hash: %r" % b
    print("PASS reset_history archives completed sessions AND clears their audio_hash")


def run_archived_is_terminal():
    assert "archived" in mod.TERMINAL, "cancel-stuck would flip an archived row to cancelled: %r" % (mod.TERMINAL,)
    print("PASS 'archived' is terminal for cancel-stuck")


if __name__ == "__main__":
    run_reset_history_drops_hash()
    run_archived_is_terminal()
