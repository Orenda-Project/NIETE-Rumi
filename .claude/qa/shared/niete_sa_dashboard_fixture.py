#!/usr/bin/env python3
"""niete_sa_dashboard_fixture.py — copy the web lane's results-dashboard rows from the NIETE SANDBOX, read-only
(bd-kbo9h0.31.16).

    python3 .claude/qa/shared/niete_sa_dashboard_fixture.py <keys/niete-sandbox.env> > .claude/qa/shared/niete_sa_dashboard_sessions.json

The portal demo network (bot/scripts/e2e/portal-demo-seed.js) has no finished self-administered session, so the
results dashboard on the web lane reads "Live data: 0 sessions" and leader-portal LP07-LP11 and LP33 cannot be driven.
This copies a fixed set of REAL self-administered sessions (child_test_sessions item_bank_version 'sa-battery'),
their draws (how each child came onto the list) and their task rows (child_test_blocks) from the sandbox with GET
requests only, and one real Gilgit-Baltistan school (leader-portal LP30/LP31). niete_sa_dashboard_seed.cjs puts them
on a run's own database for one scenario, re-pointed at the demo network's coach, schools, classes and children, and
takes them back after.

What is NOT copied, so the file can sit in a public repo: no child's name, student, class, school or coach id (the
seed re-points them), no transcript, no recording or photo key, nothing a child said (`heard` is blanked in the marks),
no visit, client or device id. Scores, verdicts, task ids, timings and the skip/stop events are copied as they are.
"""
import json
import os
import re
import sys
import urllib.parse
import urllib.request

# The sessions, picked once (bd-kbo9h0.31.16) to give the dashboard every view its scenarios read:
#   coach "a" (every one of these is one sandbox coach): 10 coach-led (rdf_manual) and 5 auto (rdf_auto) sessions with
#     tasks on 2026-10-27 .. 2026-11-21, children added on the spot and from the draw, with every skip and stop type
#     (back, end_section, end_test, restart, silence_repeat, incomplete_move_on) between them; one session ended
#     before its first task (a stop and no task: the stops view only)
#   coach "b" (another sandbox coach): 6 sessions, coach-led and auto, all from the draw, 25-26 Oct
SESSIONS = {
    'a': ['f9135948', '7b1cee04', '665dbc0d', '6015c494', '48f3595a', '3f9f9eaa', 'ce590302', 'b403a30b', '0d339c37',
          'cd2ee606', '707b0c7a', '7e9bd160', 'd13bcb65', '10d55913', '0e10d7fb', '5f994095'],
    'b': ['f278916a', '9d193708', '50503789', '3820dfeb', 'cc6ce3ed', '347d6dfd'],
}
# a real Gilgit-Baltistan school (schools.region 'Gilgit-Baltistan', the region registry's moawin region)
GB_SCHOOL_EMIS = '479701'

SESSION_COLS = ['id', 'draw_id', 'coach_user_id', 'grade', 'form', 'channel', 'selection_method', 'frame_size',
                'item_bank_version', 'status', 'started_at', 'finished_at', 'timings', 'created_at', 'updated_at',
                'admin_mode', 'client_started_at', 'client_finished_at', 'synced_at', 'device']
DRAW_COLS = ['id', 'cycle_id', 'region', 'grade', 'frame_size', 'draw_rank', 'seed_digest', 'algo_version',
             'sample_role', 'form', 'status', 'list_slot', 'attempts', 'outcome_at', 'tested_at', 'created_at', 'updated_at']
BLOCK_COLS = ['id', 'session_id', 'block', 'ai_marks', 'ai_status', 'ai_reason', 'ai_model_versions', 'ai_scored_at',
              'coach_marks', 'coach_edits', 'checked_at', 'created_at', 'updated_at', 'responses', 'lang', 'response_mode']
SCHOOL_COLS = ['id', 'name', 'region', 'emis', 'source_system', 'is_active', 'is_probable_test']
DEVICE_DROP = {'client_session_id', 'device_id', 'ua', 'user_agent'}


def env(path):
    out = {}
    for line in open(path, encoding='utf-8'):
        m = re.match(r'^([A-Z0-9_]+)=(.*)$', line.strip())
        if m:
            out[m.group(1)] = m.group(2).strip().strip('"')
    return out


def get(cfg, table, query):
    url = cfg['SUPABASE_URL'].rstrip('/') + '/rest/v1/' + table + '?' + query
    req = urllib.request.Request(url, method='GET', headers={
        'apikey': cfg['SUPABASE_SERVICE_ROLE_KEY'], 'Authorization': 'Bearer ' + cfg['SUPABASE_SERVICE_ROLE_KEY']})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read().decode('utf-8'))


def blank_heard(v):
    """Nothing a child said: every `heard` in the marks becomes ''."""
    if isinstance(v, dict):
        return {k: ('' if k == 'heard' and isinstance(x, str) else blank_heard(x)) for k, x in v.items()}
    if isinstance(v, list):
        return [blank_heard(x) for x in v]
    return v


def main():
    if len(sys.argv) != 2:
        sys.exit('usage: niete_sa_dashboard_fixture.py <keys/niete-sandbox.env>')
    cfg = env(sys.argv[1])
    host = urllib.parse.urlparse(cfg.get('SUPABASE_URL', '')).hostname or ''
    if not host:
        sys.exit('no SUPABASE_URL in ' + sys.argv[1])
    sessions = []
    for coach, prefixes in SESSIONS.items():
        for p in prefixes:
            lo, hi = p + '-0000-0000-0000-000000000000', p + '-ffff-ffff-ffff-ffffffffffff'
            got = get(cfg, 'child_test_sessions', 'select=' + ','.join(SESSION_COLS)
                      + '&item_bank_version=eq.sa-battery&id=gte.' + lo + '&id=lte.' + hi)
            if len(got) != 1:
                sys.exit('session %s: %d rows on the sandbox' % (p, len(got)))
            s = got[0]
            s['coach'] = coach
            s.pop('coach_user_id')
            s['device'] = {k: v for k, v in (s.get('device') or {}).items() if k not in DEVICE_DROP}
            sessions.append(s)
    ids = [s['id'] for s in sessions]
    draws = get(cfg, 'child_test_draws', 'select=' + ','.join(DRAW_COLS) + '&id=in.(' + ','.join(s['draw_id'] for s in sessions) + ')')
    blocks = get(cfg, 'child_test_blocks', 'select=' + ','.join(BLOCK_COLS) + '&session_id=in.(' + ','.join(ids) + ')&order=created_at')
    for b in blocks:
        for k in ('ai_marks', 'coach_marks', 'coach_edits', 'responses'):
            b[k] = blank_heard(b.get(k))
    school = get(cfg, 'schools', 'select=' + ','.join(SCHOOL_COLS) + '&emis=eq.' + GB_SCHOOL_EMIS + "&region=eq.Gilgit-Baltistan")
    if len(school) != 1:
        sys.exit('Gilgit-Baltistan school %s: %d rows on the sandbox' % (GB_SCHOOL_EMIS, len(school)))
    json.dump({
        '_comment': 'Copied read-only from the NIETE sandbox by niete_sa_dashboard_fixture.py (bd-kbo9h0.31.16). '
                    'No names, people, transcripts, recordings or anything a child said. Seeded per scenario by niete_sa_dashboard_seed.cjs.',
        'sessions': sorted(sessions, key=lambda s: s['created_at']),
        'draws': sorted(draws, key=lambda d: d['id']),
        'blocks': blocks,
        'gbSchool': school[0],
    }, sys.stdout, separators=(',', ':'), ensure_ascii=False, sort_keys=True)
    sys.stdout.write('\n')


if __name__ == '__main__':
    main()
