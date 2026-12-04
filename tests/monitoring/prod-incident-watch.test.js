'use strict';
/**
 * The production incident watch — rule-based Slack alerts, no model anywhere in the path.
 *
 * Operator, 25 Nov 2026: "we need log monitoring (without the use of any LLM inference) to drop in
 * alerts in case of major errors in a slack channel." That morning the OpenRouter key hit its total
 * limit at 10:05 PKT; 150 jobs failed and each one told a teacher "please try again" before anyone saw it.
 *
 * What this file holds:
 *   1  no model   — the module (and what it requires) never loads an LLM client
 *   2  replay     — 25 Nov 05:00-06:00 UTC: the provider alert in the 05:05-05:10 check, the job
 *                   failures in its thread, one top-level post, an all-clear after 05:44
 *   3  quiet day  — a normal morning posts nothing
 *   4  each rule  — fires at its line and stays quiet just under it
 *   5  threads    — one incident = one post; updates at most every 30 min; all-clear after 2 clean checks
 *   6  key budget — the OpenRouter /key maths: under 10% or 3 days warns, under 3% or 1 day again, once a day
 *   7  one replica, kill switch — a held or unreadable claim never posts; nothing runs until enabled
 *   8  privacy    — only counts, scrubbed code-authored lines and regex-extracted amounts reach Slack
 *
 * Fixture: tests/monitoring/fixtures/niete-prod-2026-11-25-outage.json — per-minute counts per rule key
 * from niete-logs production (no ids, no phones, no message bodies).
 */
jest.mock('../../bot/shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../bot/shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
// Loading an LLM client anywhere under the watcher fails the suite (section 1).
jest.mock('../../bot/shared/services/llm-client', () => { throw new Error('the incident watch loaded llm-client'); });

const fs = require('fs');
const path = require('path');
const { logEvent } = require('../../bot/shared/utils/structured-logger');
const W = require('../../bot/shared/services/monitoring/prod-incident-watch.service');
const FIX = require('./fixtures/niete-prod-2026-11-25-outage.json');
const FIX4 = require('./fixtures/niete-prod-2026-12-04-nudge-spike.json');

const MIN = 60 * 1000;
const iso = (ms) => new Date(ms).toISOString();
const utc = (hhmm, day = '2026-11-25') => new Date(`${day}T${hhmm}:00Z`);

/** An in-memory store with the railway-redis surface the watcher uses. */
function memStore() {
  const m = new Map();
  return {
    m,
    isAvailable: () => true,
    get: async (k) => (m.has(k) ? JSON.parse(JSON.stringify(m.get(k))) : null),
    set: async (k, v) => { m.set(k, typeof v === 'string' ? v : JSON.parse(JSON.stringify(v))); return true; },
    setNX: async (k, v) => { if (m.has(k)) return false; m.set(k, v); return true; },
  };
}

/** A query function that serves fixture rows the way Axiom would for [start, end). */
function fixtureQuery({ bins = [], baseline = FIX.baseline.rows, boots = [], sample = FIX.outage.refusalSample, top = FIX.outage.refusalTop } = {}) {
  const tOf = (r) => r.t || r._time;
  const inRange = (rows, s, e) => rows.filter((r) => { const t = Date.parse(tOf(r)); return t >= Date.parse(s) && t < Date.parse(e); });
  return jest.fn(async (name, apl, s, e) => {
    if (name === 'bins') return inRange(bins, s, e).map((r) => ({ _time: tOf(r), k: r.k, c: r.c }));
    if (name === 'baseline') return inRange(baseline, s, e).map((r) => ({ _time: tOf(r), k: r.k, c: r.c }));
    if (name === 'boots') return inRange(boots, s, e).map((r) => ({ _time: tOf(r), service: r.service, dep: r.dep || '', rep: r.rep || '' }));
    if (name === 'causes') return FIX4.outage25Causes;
    if (name === 'sample') return [{ k: 'refusal:key_limit', s: sample }];
    if (name === 'top') return top;
    if (name === 'portal_top') return [{ path: '/api/portal/config', c: 12 }, { path: '/teacher/lessons/0b8f3c1e-1111-4aaa-8aaa-aaaaaaaaaaaa', c: 5 }];
    return [];
  });
}

/** Run ticks every `stepMin` from `from` to `to` (inclusive) against one store; collect the posts. */
async function replay({ from, to, bins, boots, stepMin = 5, health = null, cfg = W.config({}) }) {
  const store = memStore();
  const posts = [];
  const post = jest.fn(async (msg) => { const ts = `${1000 + posts.length}.0001`; posts.push({ ...msg, ts, at: null }); return ts; });
  const query = fixtureQuery({ bins, boots });
  for (let t = from.getTime(); t <= to.getTime(); t += stepMin * MIN) {
    const now = new Date(t);
    const before = posts.length;
    // eslint-disable-next-line no-await-in-loop
    await W.tick({ now, cfg, query, store, post, checkHealth: health ? () => health(now) : null, env: 'production', dataset: 'niete-logs' });
    for (let i = before; i < posts.length; i += 1) posts[i].at = now.toISOString().slice(11, 16);
  }
  return { posts, store, query };
}

// ── 1 · no model ──────────────────────────────────────────────────────────────

describe('no model anywhere in the path', () => {
  const SRC = path.resolve(__dirname, '../../bot/shared/services/monitoring');
  const files = ['prod-incident-watch.service.js', 'quiz-funnel-watch.service.js'];
  it.each(files)('%s requires no LLM client, OpenAI or Anthropic SDK', (f) => {
    const src = fs.readFileSync(path.join(SRC, f), 'utf8');
    const requires = [...src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
    expect(requires.filter((r) => /llm|openai|anthropic|openrouter|gemini/i.test(r))).toEqual([]);
  });
  it('the CLI requires no LLM client either', () => {
    const src = fs.readFileSync(path.resolve(__dirname, '../../bot/scripts/prod-incident-watch.js'), 'utf8');
    const requires = [...src.matchAll(/require\(\s*['"]([^'"]+)['"]\s*\)/g)].map((m) => m[1]);
    expect(requires.filter((r) => /llm|openai|anthropic|openrouter|gemini/i.test(r))).toEqual([]);
  });
  it('the only OpenRouter call is the key-usage read (GET /api/v1/key), never a completion', () => {
    const src = fs.readFileSync(path.join(SRC, 'prod-incident-watch.service.js'), 'utf8');
    expect(src).toMatch(/openrouter\.ai\/api\/v1\/key/);
    expect(src).not.toMatch(/chat\/completions|\/completions|\/responses/);
  });
});

// ── 2 · the 25 Nov outage, replayed ───────────────────────────────────────────

describe('replaying 25 Nov 2026 (key limit at 10:05 PKT)', () => {
  let run;
  beforeAll(async () => {
    run = await replay({ from: utc('04:30'), to: utc('06:30'), bins: FIX.outage.bins });
  });

  it('posts ONE top-level message, in the 05:05-05:10 check: one line — what broke, how many, since when, one link', () => {
    const top = run.posts.filter((p) => !p.thread_ts);
    expect(top).toHaveLength(1);
    expect(top[0].at).toBe('05:10');
    expect(top[0].text).toBe('🔴 OpenRouter refusing calls (key limit): 24 since 10:05 PKT · <https://openrouter.ai/settings/keys|keys>\nCause: OpenRouter key limit reached');
    expect(top[0].color).toBeFalsy();
  });

  it('every post is short: one line, plus one "Cause:" line (5 words at most) on alerts and updates; resolved stays one line', () => {
    expect(run.posts.length).toBeGreaterThanOrEqual(4);
    for (const p of run.posts) {
      const [head, cause, ...more] = p.text.split('\n');
      expect(more).toEqual([]);
      expect(head.replace(/<[^|>]+\|([^>]+)>/g, '$1').length).toBeLessThanOrEqual(110);
      if (/^✅/.test(head)) expect(cause).toBeUndefined();
      else expect(cause).toMatch(/^Cause: \S+( \S+){0,4}$/);
    }
  });

  it('never posts the key URL or anything but the extracted status, phrase and amounts', () => {
    const all = run.posts.map((p) => p.text).join('\n');
    expect(all).not.toMatch(/openrouter\.ai\/workspaces/);
    expect(all).not.toMatch(/redacted/);
  });

  it('puts the job failures in that thread', () => {
    const top = run.posts.find((p) => !p.thread_ts);
    const jobs = run.posts.find((p) => p.thread_ts && /^🟠 Jobs failing: \d+ since 10:05 PKT( · <[^|]+\|logs>)?\nCause: OpenRouter key limit reached$/.test(p.text));
    expect(jobs).toBeDefined();
    expect(jobs.thread_ts).toBe(top.ts);
    expect(jobs.at <= '05:15').toBe(true);
  });

  it('gives an update at most every 30 minutes', () => {
    const updates = run.posts.filter((p) => /^Still on: \d+ refusals, \d+ failed jobs\nCause: OpenRouter key limit reached$/.test(p.text));
    expect(updates.length).toBeGreaterThanOrEqual(1);
    const mins = updates.map((p) => Number(p.at.slice(0, 2)) * 60 + Number(p.at.slice(3)));
    for (let i = 1; i < mins.length; i += 1) expect(mins[i] - mins[i - 1]).toBeGreaterThanOrEqual(30);
    expect(mins[0] - (5 * 60 + 10)).toBeGreaterThanOrEqual(30);
  });

  it('posts the all-clear in the thread (and to the channel) after the last refusal at 05:44', () => {
    const top = run.posts.find((p) => !p.thread_ts);
    const clear = run.posts.filter((p) => /^✅ Resolved after \d+ min · refusals \+ failed jobs cleared$/.test(p.text));
    expect(clear).toHaveLength(1);
    expect(clear[0].thread_ts).toBe(top.ts);
    expect(clear[0].broadcast).toBe(true);
    expect(clear[0].at > '05:44').toBe(true);
  });

  it('leaves no incident open at the end', async () => {
    const state = await run.store.get(W.STATE_KEY);
    expect(state && state.incident).toBeFalsy();
  });
});

// ── 3 · a normal morning ──────────────────────────────────────────────────────

describe('a normal morning (19 Nov 2026, same hours)', () => {
  it('posts nothing', async () => {
    const { posts } = await replay({ from: utc('04:30', '2026-11-19'), to: utc('06:30', '2026-11-19'), bins: FIX.quiet.bins });
    expect(posts).toEqual([]);
  });
});

// ── 4 · each rule at its line ─────────────────────────────────────────────────

/** `n` events of key `k` spread one per minute ending just before `end`. */
function burst(k, n, end, perMin = 1) {
  const rows = [];
  let left = n;
  for (let i = 1; left > 0; i += 1) {
    const c = Math.min(perMin, left);
    rows.push({ _time: new Date(end.getTime() - i * MIN).toISOString(), k, c });
    left -= c;
  }
  return rows;
}
const NOW = utc('10:00', '2026-11-26');   // 15:00 PKT
const usual = (n) => ({ error: Array(24).fill(n), job_failed: Array(24).fill(0), portal_5xx: Array(24).fill(1), rate_429: Array(24).fill(0) });
const evalAt = (bins, { baseline = usual(16), boots = [], health = null, cfg = W.config({}) } = {}) => W.evaluate({ bins, boots, baseline, health, now: NOW, cfg });

describe('each rule fires at its line and not below it', () => {
  it('provider refusal: on the first one seen', () => {
    expect(evalAt(burst('refusal:credits', 1, NOW)).provider_refusal.fire).toBe(true);
    expect(evalAt([]).provider_refusal.fire).toBe(false);
  });
  it('429s: 20 in 15 min fires, 19 does not (12 was the 30-day worst)', () => {
    expect(evalAt(burst('rate_429', 20, NOW, 2)).rate_limited.fire).toBe(true);
    expect(evalAt(burst('rate_429', 19, NOW, 2)).rate_limited.fire).toBe(false);
  });
  it('job failures: 5 in 30 min fires, 4 does not, 5 spread over 40 min does not', () => {
    expect(evalAt(burst('job_failed', 5, NOW)).job_failures.fire).toBe(true);
    expect(evalAt(burst('job_failed', 4, NOW)).job_failures.fire).toBe(false);
    const spread = [2, 10, 25, 33, 39].map((m) => ({ _time: new Date(NOW.getTime() - m * MIN).toISOString(), k: 'job_failed', c: 1 }));
    expect(evalAt(spread).job_failures.fire).toBe(false);
  });
  it('error lines: 75 in 15 min AND 3x the usual for the hour', () => {
    expect(evalAt(burst('error', 102, NOW, 7)).error_rate.fire).toBe(true);
    expect(evalAt(burst('error', 74, NOW, 5)).error_rate.fire).toBe(false);
    // 80 is over 75 but under 3x a usual of 30
    expect(evalAt(burst('error', 80, NOW, 6), { baseline: usual(30) }).error_rate.fire).toBe(false);
  });
  it('portal 5xx: 50 in 15 min fires, 49 does not', () => {
    expect(evalAt(burst('portal_5xx', 50, NOW, 4)).portal_5xx.fire).toBe(true);
    expect(evalAt(burst('portal_5xx', 49, NOW, 4)).portal_5xx.fire).toBe(false);
  });
  it('the clear line sits below the fire line', () => {
    const cfg = W.config({});
    expect(cfg.rate429ClearMax).toBeLessThan(cfg.rate429Min);
    expect(cfg.jobFailClearMax).toBeLessThan(cfg.jobFailMin);
    expect(cfg.errorClearMax).toBeLessThan(cfg.errorMin);
    expect(cfg.portal5xxClearMax).toBeLessThan(cfg.portal5xxMin);
  });
  it('thresholds can be overridden by PROD_ALERTS_THRESHOLDS, and junk is ignored', () => {
    const cfg = W.config({ PROD_ALERTS_THRESHOLDS: '{"errorMin": 120, "nope": 3, "jobFailMin": "x"}' });
    expect(cfg.errorMin).toBe(120);
    expect(cfg.jobFailMin).toBe(W.DEFAULTS.jobFailMin);
    expect(cfg.nope).toBeUndefined();
    expect(W.config({ PROD_ALERTS_THRESHOLDS: '{not json' }).errorMin).toBe(W.DEFAULTS.errorMin);
  });
});

describe('the usual for this hour (baseline)', () => {
  it('is the median 15-minute count for that PKT hour over the look-back, missing slots counted as 0', () => {
    const rows = [];
    // 4 days x 4 slots at 15:00 PKT (10:00 UTC): 10, 10, 10, 200 per slot → median 10
    for (let d = 1; d <= 4; d += 1) {
      for (let q = 0; q < 4; q += 1) {
        rows.push({ _time: new Date(Date.UTC(2026, 10, 20 + d, 10, q * 15)).toISOString(), k: 'error', c: d === 4 ? 200 : 10 });
      }
    }
    const b = W.buildBaseline(rows, { days: 4 });
    expect(b.error[15]).toBe(10);
    expect(b.error[3]).toBe(0);
  });
  it('on the real 14 days before 25 Nov, the 10:00 PKT error usual is small (p90 16 overall)', () => {
    const b = W.buildBaseline(FIX.baseline.rows.map((r) => ({ _time: r.t, k: r.k, c: r.c })), { days: 14 });
    expect(b.error[10]).toBeLessThan(20);
  });
});

describe('hysteresis: the clear line is judged on its own, and a cleared rule needs NEW events to fire', () => {
  const cfg = W.config({});
  const ev = (over) => ({ ...Object.fromEntries(W.RULES.map((r) => [r, { fire: false, clean: true, count: 0 }])), ...over });
  it('a rule still over its fire line on a long window, but under its clear line, counts a clean check', () => {
    let s = W.step({}, ev({ job_failures: { fire: true, clean: false, count: 20, lastAt: iso(NOW) } }), NOW, cfg).state;
    const stale = ev({ job_failures: { fire: true, clean: true, count: 20, lastAt: iso(NOW) } });
    s = W.step(s, stale, new Date(NOW.getTime() + 5 * MIN), cfg).state;
    const r = W.step(s, stale, new Date(NOW.getTime() + 10 * MIN), cfg);
    expect(r.actions.map((a) => a.type)).toEqual(['clear']);
    // The same stale window one check later does not open a new incident…
    expect(W.step(r.state, stale, new Date(NOW.getTime() + 15 * MIN), cfg).actions).toEqual([]);
    // …but a new event after the all-clear does.
    const fresh = ev({ job_failures: { fire: true, clean: false, count: 4, lastAt: iso(NOW.getTime() + 16 * MIN) } });
    expect(W.step(r.state, fresh, new Date(NOW.getTime() + 20 * MIN), cfg).actions.map((a) => a.type)).toEqual(['open']);
  });
});

describe('a service that stops answering', () => {
  it('fires after 2 failed checks in a row and clears on the first good one', async () => {
    const down = new Set(['10:00', '10:05', '10:10']);
    const health = (now) => [{ name: 'portal', ok: !down.has(now.toISOString().slice(11, 16)), status: 502 }];
    const { posts } = await replay({ from: utc('09:55', '2026-11-26'), to: utc('10:20', '2026-11-26'), bins: [], health });
    const top = posts.filter((p) => !p.thread_ts);
    expect(top).toHaveLength(1);
    expect(top[0].at).toBe('10:05');
    expect(top[0].text).toBe('🔴 Portal down: /health failed 2× since 15:00 PKT\nCause: Returning 502 errors');
    const clear = posts.find((p) => /^✅ Resolved/.test(p.text));
    expect(clear.text).toMatch(/^✅ Resolved after \d+ min · portal down cleared$/);
    expect(clear.at).toBe('10:15');
  });
});

describe('a crash loop', () => {
  const boot = (min, dep, rep) => ({ t: new Date(NOW.getTime() - min * MIN).toISOString(), service: 'sqs-worker', dep, rep });
  const ev = (boots) => W.evaluate({ bins: [], boots: boots.map((b) => ({ _time: b.t, ...b })), baseline: usual(16), health: null, now: NOW, cfg: W.config({}) });
  it('a deploy (each of 10 replicas boots once) is not one', () => {
    expect(ev(Array.from({ length: 10 }, (_, i) => boot(3, 'dep1', `r${i}`))).crash_loop.fire).toBe(false);
  });
  it('two deploys in 30 minutes are not one either', () => {
    const two = [...Array.from({ length: 10 }, (_, i) => boot(20, 'dep1', `r${i}`)), ...Array.from({ length: 10 }, (_, i) => boot(5, 'dep2', `r${i}`))];
    expect(ev(two).crash_loop.fire).toBe(false);
  });
  it('replicas of one deployment booting again and again is', () => {
    const loop = [];
    for (let k = 0; k < 4; k += 1) for (let i = 0; i < 3; i += 1) loop.push(boot(2 + k * 6, 'dep1', `r${i}`));
    const e = ev(loop);
    expect(e.crash_loop.fire).toBe(true);
    expect(e.crash_loop.count).toBe(9);
  });
  it('old boot lines with no deployment id fall back to a total far above any deploy day (max 80 in 30 min)', () => {
    expect(ev(Array.from({ length: 80 }, (_, i) => boot(1 + (i % 29), '', ''))).crash_loop.fire).toBe(false);
    expect(ev(Array.from({ length: 120 }, (_, i) => boot(1 + (i % 29), '', ''))).crash_loop.fire).toBe(true);
  });
});

// ── 5 · threads, updates, all-clear ───────────────────────────────────────────

describe('one incident, one thread', () => {
  const ev = (over) => ({ ...Object.fromEntries(W.RULES.map((r) => [r, { fire: false, clean: true, count: 0 }])), ...over });
  it('a rule that keeps firing gets a thread update at most every 30 minutes', () => {
    const cfg = W.config({});
    let state = {};
    const kinds = [];
    for (let m = 0; m <= 60; m += 5) {
      const r = W.step(state, ev({ job_failures: { fire: true, clean: false, count: 5 } }), new Date(NOW.getTime() + m * MIN), cfg);
      state = r.state;
      kinds.push(...r.actions.map((a) => `${m}:${a.type}`));
    }
    expect(kinds).toEqual(['0:open', '30:update', '60:update']);
  });
  it('the all-clear needs 2 clean checks in a row; a dirty check in between resets it', () => {
    const cfg = W.config({});
    const fire = ev({ job_failures: { fire: true, clean: false, count: 5 } });
    const dirty = ev({ job_failures: { fire: false, clean: false, count: 2 } });
    const clean = ev({});
    let s = W.step({}, fire, NOW, cfg).state;
    const seq = [clean, dirty, clean, clean];
    const out = [];
    seq.forEach((e, i) => { const r = W.step(s, e, new Date(NOW.getTime() + (i + 1) * 5 * MIN), cfg); s = r.state; out.push(r.actions.map((a) => a.type).join(',')); });
    expect(out).toEqual(['', '', '', 'clear']);
    expect(s.incident).toBeNull();
  });
  it('a second rule while the incident is open goes in the thread as "also", once', () => {
    const cfg = W.config({});
    let s = W.step({}, ev({ provider_refusal: { fire: true, clean: false, count: 3 } }), NOW, cfg).state;
    const both = ev({ provider_refusal: { fire: true, clean: false, count: 3 }, error_rate: { fire: true, clean: false, count: 90 } });
    const a = W.step(s, both, new Date(NOW.getTime() + 5 * MIN), cfg);
    expect(a.actions.map((x) => `${x.type}:${x.rule || ''}`)).toEqual(['also:error_rate']);
    s = a.state;
    expect(W.step(s, both, new Date(NOW.getTime() + 10 * MIN), cfg).actions).toEqual([]);
  });
  it('a problem back within an hour of its all-clear continues that thread, shown in the channel', () => {
    const cfg = W.config({});
    let s = W.step({}, ev({ error_rate: { fire: true, clean: false, count: 90 } }), NOW, cfg).state;
    s.incident.ts = '7.7';
    s = W.step(s, ev({}), new Date(NOW.getTime() + 5 * MIN), cfg).state;
    const closed = W.step(s, ev({}), new Date(NOW.getTime() + 10 * MIN), cfg);
    expect(closed.actions.map((a) => a.type)).toEqual(['clear']);
    const back = W.step(closed.state, ev({ portal_5xx: { fire: true, clean: false, count: 80 } }), new Date(NOW.getTime() + 40 * MIN), cfg);
    expect(back.actions.map((a) => a.type)).toEqual(['reopen']);
    expect(back.state.incident.ts).toBe('7.7');
    const later = W.step(closed.state, ev({ portal_5xx: { fire: true, clean: false, count: 80 } }), new Date(NOW.getTime() + 75 * MIN), cfg);
    expect(later.actions.map((a) => a.type)).toEqual(['open']);
    expect(later.state.incident.ts).toBeNull();
  });
  it('a reopen posts in the old thread and broadcasts', async () => {
    const store = memStore();
    await store.set(W.STATE_KEY, { incident: null, lastIncident: { ts: '3.3', clearedAt: new Date(NOW.getTime() - 20 * MIN).toISOString() } });
    const post = jest.fn().mockResolvedValue('4.4');
    await W.tick({ now: NOW, cfg: W.config({}), query: fixtureQuery({ bins: burst('refusal:key_limit', 3, NOW) }), store, post, env: 'production', dataset: 'niete-logs' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toMatchObject({ type: 'reopen', thread_ts: '3.3', broadcast: true });
    expect(post.mock.calls[0][0].text).toMatch(/^🔁 Back: 🔴 OpenRouter refusing calls \(key limit\): 3 since 14:57 PKT · </);
  });
  it('a failed top-level post opens nothing, so the next check tries again', async () => {
    const store = memStore();
    const post = jest.fn().mockRejectedValueOnce(new Error('slack channel_not_found')).mockResolvedValue('9.1');
    const query = fixtureQuery({ bins: burst('refusal:key_limit', 5, NOW) });
    await W.tick({ now: NOW, cfg: W.config({}), query, store, post, env: 'production', dataset: 'niete-logs' });
    expect((await store.get(W.STATE_KEY) || {}).incident || null).toBeNull();
    await W.tick({ now: new Date(NOW.getTime() + 60 * 1000), cfg: W.config({}), query, store, post, env: 'production', dataset: 'niete-logs' });
    expect((await store.get(W.STATE_KEY)).incident.ts).toBe('9.1');
  });
});

// ── 6 · the OpenRouter key budget ─────────────────────────────────────────────

describe('the OpenRouter key budget', () => {
  const cfg = W.config({});
  const reading = (o) => ({ limit: 2000, usage: 1824, remaining: 176, weekly: 434, daily: 60, reset: null, ...o });
  it('reads remaining %, burn per day (7-day) and days left', () => {
    const v = W.keyBudgetVerdict(reading({}), NOW, cfg);
    expect(v.level).toBe('warn');
    expect(v.pctUsed).toBe(91);
    expect(v.burnPerDay).toBeCloseTo(62, 0);
    expect(v.daysLeft).toBeCloseTo(2.84, 1);
  });
  it('is quiet with plenty left', () => {
    expect(W.keyBudgetVerdict(reading({ usage: 1000, remaining: 1000, weekly: 70 }), NOW, cfg)).toBeNull();
  });
  it('warns on days left alone (under 3 at the 7-day burn) even with over 10% left', () => {
    expect(W.keyBudgetVerdict(reading({ usage: 1500, remaining: 500, weekly: 1400 }), NOW, cfg).level).toBe('warn');
  });
  it('goes critical at 97% used or under 1 day left', () => {
    expect(W.keyBudgetVerdict(reading({ usage: 1950, remaining: 50, weekly: 70 }), NOW, cfg).level).toBe('critical');
    expect(W.keyBudgetVerdict(reading({ usage: 1700, remaining: 300, weekly: 2800 }), NOW, cfg).level).toBe('critical');
  });
  it('a key with no limit never warns', () => {
    expect(W.keyBudgetVerdict(reading({ limit: null, remaining: null }), NOW, cfg)).toBeNull();
  });
  it('the warning is one line: how much is used, how long is left, the link', () => {
    const v = W.keyBudgetVerdict(reading({}), NOW, cfg);
    const m = W.buildKeyBudget(reading({}), v, NOW);
    expect(m.text).toBe('🟡 OpenRouter key 91% used, ~3 days left · <https://openrouter.ai/settings/keys|keys>');
    const crit = reading({ usage: 1700, remaining: 300, weekly: 2800 });
    expect(W.buildKeyBudget(crit, W.keyBudgetVerdict(crit, NOW, cfg), NOW).text)
      .toBe('🔴 OpenRouter key 85% used, <1 day left · <https://openrouter.ai/settings/keys|keys>');
  });
  it('a key already at its limit says so plainly (calls are being refused), not "days left"', () => {
    const spent = reading({ limit: 300, usage: 300.3, remaining: 0, weekly: 0 });
    const v = W.keyBudgetVerdict(spent, NOW, cfg);
    expect(v.level).toBe('critical');
    const m = W.buildKeyBudget(spent, v, NOW, cfg);
    expect(m.text).toBe('🔴 OpenRouter key at its limit: calls refused · <https://openrouter.ai/settings/keys|keys>');
  });
  it('posts at most once a day per level, logs every reading', async () => {
    const store = memStore();
    const post = jest.fn().mockResolvedValue('5.5');
    const read = jest.fn().mockResolvedValue(reading({}));
    await W.keyBudgetCheck({ now: NOW, cfg, store, post, read });
    await W.keyBudgetCheck({ now: new Date(NOW.getTime() + 30 * MIN), cfg, store, post, read });
    expect(post).toHaveBeenCalledTimes(1);
    read.mockResolvedValue(reading({ usage: 1990, remaining: 10 }));
    await W.keyBudgetCheck({ now: new Date(NOW.getTime() + 60 * MIN), cfg, store, post, read });
    expect(post).toHaveBeenCalledTimes(2);
    const logged = logEvent.mock.calls.filter((c) => c[0] === 'prod_incident_watch.key_budget');
    expect(logged.length).toBeGreaterThanOrEqual(3);
    expect(Object.keys(logged[0][1]).sort()).toEqual(['burn_per_day', 'days_left', 'limit', 'pct_used', 'remaining', 'usage']);
  });
  it('parses the OpenRouter /api/v1/key reply', async () => {
    const fetchImpl = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ data: { limit: 2000, usage: 1824.5, limit_remaining: 175.5, usage_daily: 60, usage_weekly: 434, usage_monthly: 1500, limit_reset: null } }),
    });
    const r = await W.readKeyBudget({ key: 'k', fetchImpl });
    expect(r).toEqual({ limit: 2000, usage: 1824.5, remaining: 175.5, weekly: 434, daily: 60, reset: null });
    expect(fetchImpl.mock.calls[0][0]).toBe('https://openrouter.ai/api/v1/key');
    expect(fetchImpl.mock.calls[0][1].method || 'GET').toBe('GET');
  });
});

// ── 7 · one replica, and the switch ───────────────────────────────────────────

describe('run(): the switch and the one-replica claim', () => {
  const env = {
    PROD_ALERTS_ENABLED: 'true', PROD_ALERTS_SLACK_TOKEN: 'xoxb-test', PROD_ALERTS_SLACK_CHANNEL: 'C1', AXIOM_TOKEN: 'ax',
  };
  it('does nothing at all until PROD_ALERTS_ENABLED=true', async () => {
    const query = jest.fn();
    expect(await W.run({ env: {}, query })).toEqual({ skipped: 'disabled' });
    expect(query).not.toHaveBeenCalled();
  });
  it('skips, unconfigured, without a Slack token or channel (unless it is a dry run)', async () => {
    expect(await W.run({ env: { PROD_ALERTS_ENABLED: 'true', AXIOM_TOKEN: 'ax' }, query: jest.fn() })).toEqual({ skipped: 'unconfigured' });
  });
  it('another replica holding the tick: no query, no post', async () => {
    const store = memStore();
    await store.setNX(W.TICK_KEY, 'someone-else');
    const query = jest.fn();
    const post = jest.fn();
    expect(await W.run({ env, redis: store, query, post })).toEqual({ skipped: 'another_replica' });
    expect(query).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
  });
  it('an unreadable claim (Redis down) is a skip, never ten posts', async () => {
    const redis = { isAvailable: () => false };
    const post = jest.fn();
    expect(await W.run({ env, redis, query: jest.fn(), post })).toEqual({ skipped: 'lock_unavailable' });
    expect(post).not.toHaveBeenCalled();
  });
  it('the owner logs prod_incident_watch.tick every check, even when all is well', async () => {
    logEvent.mockClear();
    const out = await W.run({ env, redis: memStore(), query: fixtureQuery({ bins: [] }), post: jest.fn(), now: NOW, checkHealth: async () => [], readKey: async () => null });
    expect(out.posts).toBe(0);
    expect(logEvent.mock.calls.some((c) => c[0] === 'prod_incident_watch.tick')).toBe(true);
  });
  it('a dry run (PROD_ALERTS_DRY_RUN=true) logs what it would post and never posts', async () => {
    logEvent.mockClear();
    const post = jest.fn();
    const dry = { PROD_ALERTS_ENABLED: 'true', PROD_ALERTS_DRY_RUN: 'true', AXIOM_TOKEN: 'ax' };
    await W.run({ env: dry, redis: memStore(), query: fixtureQuery({ bins: burst('refusal:key_limit', 4, NOW) }), post, now: NOW, checkHealth: async () => [], readKey: async () => null });
    expect(post).not.toHaveBeenCalled();
    expect(logEvent.mock.calls.some((c) => c[0] === 'prod_incident_watch.would_post')).toBe(true);
  });
});

// ── 8 · what reaches Slack ────────────────────────────────────────────────────

describe('each rule, one line', () => {
  const inc = (first) => ({ totals: { job_failed: 9, error: 400, portal_5xx: 600, rate_429: 25 }, first, rules: {} });
  const at = new Date('2026-11-26T10:05:00Z').toISOString();
  const line = (rule, ev) => W.buildOpen(rule, ev, { incident: inc({ job_failed: at, refusal: at }), cfg: W.config({}), axiomOrg: 'org-x', linkApl: "['ds'] | take 1" }).text;
  it('jobs, errors, 5xx, 429s, crash loop: count, window or since, and a logs link', () => {
    expect(line('job_failures', { count: 6 })).toMatch(/^🟠 Jobs failing: 9 since 15:05 PKT · <https:\/\/app\.axiom\.co\/org-x\/query\?initForm=[^|]+\|logs>$/);
    expect(line('error_rate', { count: 102, usual: 16 })).toMatch(/^🟠 Errors: 102 in 15 min \(usual 16\) · <[^|]+\|logs>$/);
    expect(line('portal_5xx', { count: 544, usual: 0 })).toMatch(/^🟠 Portal 5xx: 544 in 15 min · <[^|]+\|logs>$/);
    expect(line('rate_limited', { count: 25 })).toMatch(/^🟠 429s: 25 in 15 min · <[^|]+\|logs>$/);
    expect(line('crash_loop', { count: 9, service: 'sqs-worker' })).toMatch(/^🔴 sqs-worker restarting in a loop: 9 restarts in 30 min · <[^|]+\|logs>$/);
  });
  it('a refusal links to the thing to fix, not the logs, when OpenRouter says what it is', () => {
    expect(line('provider_refusal', { count: 3, sub: 'credits' })).toMatch(/^🔴 OpenRouter refusing calls \(out of credits\): 3 since .* · <https:\/\/openrouter\.ai\/settings\/credits\|credits>$/);
    expect(line('provider_refusal', { count: 3, sub: 'bad_key' })).toMatch(/^🔴 Model provider refusing calls \(bad key\): 3 since .* · <[^|]+\|logs>$/);
  });
  it('a service down links to the /health it checked', () => {
    const ev = { targets: [{ name: 'bot', fails: 2, failedAt: [at], url: 'https://bot.example/health' }] };
    expect(line('health_down', ev)).toBe('🔴 Bot down: /health failed 2× since 15:05 PKT · <https://bot.example/health|/health>');
  });
  it('without an Axiom org there is no link, never a broken one', () => {
    expect(W.buildOpen('portal_5xx', { count: 60 }, { incident: inc({}), cfg: W.config({}) }).text).toBe('🟠 Portal 5xx: 60 in 15 min');
  });
});

describe('postToSlack: thread and colour bar (shared with the quiz watcher)', () => {
  const Q = require('../../bot/shared/services/monitoring/quiz-funnel-watch.service');
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  it('a plain call is unchanged', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ ok: true, ts: '1.2' }) });
    await Q.postToSlack('hi', { token: 't', channel: 'C' });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body)).toEqual({ channel: 'C', text: 'hi', unfurl_links: false });
  });
  it('colour, thread and broadcast ride as attachments + thread_ts + reply_broadcast', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ ok: true, ts: '1.3' }) });
    const ts = await Q.postToSlack('*head*\nbody', { token: 't', channel: 'C' }, { color: '#d93f0b', thread_ts: '1.0', reply_broadcast: true });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(ts).toBe('1.3');
    expect(body.thread_ts).toBe('1.0');
    expect(body.reply_broadcast).toBe(true);
    expect(body.attachments[0]).toMatchObject({ color: '#d93f0b', text: '*head*\nbody', fallback: 'head' });
  });
});

describe('the APL', () => {
  it('reads one env and dataset, and leaves the two known-noise lines out of the error count', () => {
    const apl = W.aplFor({ env: 'production', dataset: 'niete-logs' });
    expect(apl.bins).toMatch(/^\['niete-logs'\] \| where env == 'production'/);
    expect(apl.bins).toMatch(/The AWS SDK for JavaScript \(v2\) has reached end-of-support/);
    expect(apl.bins).toMatch(/lp612 render produced defects/);
    expect(apl.bins).toMatch(/bin\(_time, 1m\)/);
    expect(apl.baseline).toMatch(/bin\(_time, 15m\)/);
  });
  it('matches provider phrases on error or warn lines only — bare 401/402/429 text is not a refusal', () => {
    const apl = W.aplFor({ env: 'production', dataset: 'niete-logs' }).bins;
    expect(apl).not.toMatch(/contains '40[12] '/);
    expect(apl).toMatch(/level in \('error', 'warn'\) and s contains 'Key limit exceeded'/);
  });
});

// ── 9 · who is tagged ─────────────────────────────────────────────────────────
// Operator, 26 Nov 2026: tag the operator and Amena on every top-level incident post and on the key
// warnings; thread updates and all-clears tag nobody (noise). Ids come from PROD_ALERTS_MENTION, never code.

describe('mentions: top-level incident posts and key warnings only', () => {
  const U1 = 'U0TESTAAA1';
  const U2 = 'U0TESTBBB2';
  it('reads the ids from PROD_ALERTS_MENTION, keeping only Slack user ids', () => {
    expect(W.mentionsFrom({ PROD_ALERTS_MENTION: `${U1}, ${U2} , not-an-id, <@U0X>` })).toBe(`<@${U1}> <@${U2}>`);
    expect(W.mentionsFrom({})).toBe('');
  });
  it('replaying 25 Nov: only the top-level post carries the mention', async () => {
    const store = memStore();
    const posts = [];
    const post = jest.fn(async (m) => { posts.push(m); return `${posts.length}.0`; });
    const query = fixtureQuery({ bins: FIX.outage.bins });
    for (let t = utc('04:30').getTime(); t <= utc('06:30').getTime(); t += 5 * MIN) {
      // eslint-disable-next-line no-await-in-loop
      await W.tick({ now: new Date(t), cfg: W.config({}), query, store, post, env: 'production', dataset: 'niete-logs', mention: `<@${U1}> <@${U2}>` });
    }
    const top = posts.filter((p) => !p.thread_ts);
    expect(top).toHaveLength(1);
    expect(top[0].mention).toBe(`<@${U1}> <@${U2}>`);
    const replies = posts.filter((p) => p.thread_ts);
    expect(replies.length).toBeGreaterThanOrEqual(3);
    for (const r of replies) expect(r.mention).toBeFalsy();
  });
  it('a key-budget warning carries the mention', async () => {
    const post = jest.fn().mockResolvedValue('1.0');
    const read = jest.fn().mockResolvedValue({ limit: 2000, usage: 1824, remaining: 176, weekly: 434, daily: 60, reset: null });
    await W.keyBudgetCheck({ now: NOW, cfg: W.config({}), store: memStore(), post, read, mention: `<@${U1}>` });
    expect(post.mock.calls[0][0].mention).toBe(`<@${U1}>`);
  });
  it('run() passes PROD_ALERTS_MENTION through to the top-level post', async () => {
    const env = {
      PROD_ALERTS_ENABLED: 'true', PROD_ALERTS_SLACK_TOKEN: 'xoxb-test', PROD_ALERTS_SLACK_CHANNEL: 'C1', AXIOM_TOKEN: 'ax', PROD_ALERTS_MENTION: U1,
    };
    const post = jest.fn().mockResolvedValue('2.0');
    await W.run({ env, redis: memStore(), query: fixtureQuery({ bins: burst('refusal:key_limit', 3, NOW) }), post, now: NOW, checkHealth: async () => [], readKey: async () => null });
    expect(post.mock.calls[0][0]).toMatchObject({ type: 'open', mention: `<@${U1}>` });
  });
});

describe('postToSlack with a mention', () => {
  const Q = require('../../bot/shared/services/monitoring/quiz-funnel-watch.service');
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  it('the mention and the headline ride in the message text (so Slack notifies); the rest in the colour bar', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ ok: true, ts: '1.4' }) });
    await Q.postToSlack('🔴 *Head*\nline two\nline three', { token: 't', channel: 'C' }, { color: '#d0021b', mention: '<@U0TESTAAA1>' });
    const body = JSON.parse(global.fetch.mock.calls[0][1].body);
    expect(body.text).toBe('<@U0TESTAAA1> 🔴 *Head*');
    expect(body.attachments[0]).toMatchObject({ color: '#d0021b', text: 'line two\nline three', fallback: '🔴 Head' });
  });
  it('without a colour, the mention leads the text', async () => {
    global.fetch = jest.fn().mockResolvedValue({ json: async () => ({ ok: true, ts: '1.5' }) });
    await Q.postToSlack('hello', { token: 't', channel: 'C' }, { mention: '<@U0TESTAAA1>' });
    expect(JSON.parse(global.fetch.mock.calls[0][1].body).text).toBe('<@U0TESTAAA1> hello');
  });
});


// ── 10 · "Cause: <=5 words" (operator, 4 Dec 2026) ───────────────────────────────
// "also give a one liner (5 or so words max) on the cause as well so we know what went wrong" — no model
// (his 25 Nov rule stands): a known-cause table first, then the top error signature from the same Axiom
// window, trimmed to 5 words.

const wordsIn = (t) => String(t).trim().split(/\s+/).filter(Boolean).length;
const row = (o) => ({ service: 'sqs-worker', k: 'error', mc: null, c: 10, sig: 'x', sn: '', ...o });
const boots = (n) => Array.from({ length: n }, (_, i) => ({ _time: new Date(NOW.getTime() - (5 + i) * MIN).toISOString(), service: 'sqs-worker' }));
const cause = (rule, rows, extra = {}) => W.causeOf(rule, { sub: null, ...(extra.ev || {}) }, { rows, boots: extra.boots || [], now: NOW, cfg: W.config({}), ...extra });

describe('causeOf: the known-cause table', () => {
  it('provider refusals name the key, credits, quota or bad key', () => {
    expect(cause('provider_refusal', [], { ev: { sub: 'key_limit' } })).toBe('OpenRouter key limit reached');
    expect(cause('provider_refusal', [], { ev: { sub: 'credits' } })).toBe('OpenRouter out of credits');
    expect(cause('provider_refusal', [], { ev: { sub: 'quota' } })).toBe('Provider quota used up');
    expect(cause('provider_refusal', [], { ev: { sub: 'bad_key' } })).toBe('Provider rejected API key');
  });
  it('a sweep that cannot claim its row is a race, "after restart" when workers rebooted in the last 30 min', () => {
    const rows = [row({ sig: '❌ teacher_nudges sweep: could not mark the row started; not sending it this tick', c: 83 })];
    expect(cause('error_rate', rows)).toBe('Nudges sweep race');
    expect(cause('error_rate', rows, { boots: boots(10) })).toBe('Nudges sweep race after restart');
    expect(cause('error_rate', [row({ sig: '❌ Failed to send reminder sweep: row claim failed', c: 9 })], { boots: boots(10) })).toBe('Reminder sweep race after restart');
    expect(cause('error_rate', [row({ sig: 'lp quiz sweep: could not claim the offer', c: 9 })])).toBe('Quiz sweep race');
  });
  it('one stray boot is not a restart burst', () => {
    const rows = [row({ sig: '❌ teacher_nudges sweep: could not mark the row started', c: 40 })];
    expect(cause('error_rate', rows, { boots: boots(1) })).toBe('Nudges sweep race');
  });
  it('database timeouts, an unreachable database and an exhausted pool', () => {
    expect(cause('error_rate', [row({ sig: 'x failed', sn: 'x failed {"error":"canceling statement due to statement timeout"}', c: 30 })])).toBe('Database timeouts');
    expect(cause('error_rate', [row({ sig: '❌ User lookup failed — database unreachable', c: 30 })])).toBe('Database unreachable');
    expect(cause('portal_5xx', [row({ service: 'portal', sig: 'pool', sn: 'remaining connection slots are reserved / timeout acquiring pool connection', c: 30 })])).toBe('DB connection pool exhausted');
    expect(cause('error_rate', [row({ sig: 'x failed', sn: 'x failed {"error":"canceling statement due to statement timeout"}', c: 30 })], { boots: boots(10) })).toBe('Database timeouts after restart');
  });
  it('Meta refusals name the code', () => {
    expect(cause('rate_limited', [row({ k: 'rate_429', sig: 'whatsapp.rate_limited', mc: '131056', c: 30 })])).toBe('Meta pair rate limit');
    expect(cause('rate_limited', [row({ k: 'rate_429', sig: 'whatsapp.rate_limited', mc: '130429', c: 30 })])).toBe('Meta throughput limit');
    expect(cause('rate_limited', [row({ k: 'rate_429', sig: 'whatsapp.rate_limited', mc: '131999', c: 30 })])).toBe('Meta refusal 131999');
    expect(cause('rate_limited', [row({ k: 'rate_429', sig: '❌ lp quiz: key check call failed', sn: '429 Provider returned error', c: 30 })])).toBe('Provider rate limiting');
  });
  it('model-provider 5xx and R2 download failures', () => {
    expect(cause('error_rate', [row({ sig: '❌ transcript quiz: digest failed', sn: 'digest failed {"error":"503 Provider returned error"}', c: 40 })])).toBe('Model provider server errors');
    expect(cause('error_rate', [row({ sig: '❌ Error downloading from R2:', c: 140 })])).toBe('R2 storage download failures');
  });
  it('a service that stops answering: its last status, or a timeout', () => {
    const t = (o) => ({ ev: { targets: [{ name: 'portal', fails: 2, ...o }] } });
    expect(cause('health_down', [], t({ status: 502 }))).toBe('Returning 502 errors');
    expect(cause('health_down', [], t({ status: null }))).toBe('Not answering (timed out)');
  });
});

describe('causeOf: the fallback is the top error signature, trimmed to 5 words', () => {
  it('service + module + first words of the message', () => {
    expect(cause('error_rate', [row({ service: 'bot', sig: '[assessment] exercises read failed', c: 8 })])).toBe('bot [assessment] exercises read failed');
    expect(cause('error_rate', [row({ service: 'sqs-worker', sig: '❌ Transcript returned in Devanagari — Urdu speech identified as Hindi', c: 8 })]))
      .toBe('sqs-worker Transcript returned in Devanagari');
  });
  it('causes of the same kind add up before the top is picked (238 key-limit lines across many messages)', () => {
    const rows = FIX4.outage25Causes;
    expect(cause('job_failures', rows)).toBe('OpenRouter key limit reached');
  });
  it('never more than 5 words, never an id, a phone number, an email or a link', () => {
    const nasty = [
      'bot Send failed for 923001234567 (a@b.co) quiz 0b8f3c1e-1111-4aaa-8aaa-aaaaaaaaaaaa https://x.example/y',
      '❌ A very long message that goes on and on for far more than five words',
      '', 'x',
    ];
    for (const sig of nasty) {
      const c = cause('error_rate', [row({ sig, c: 5 })]);
      if (c === null) continue;
      expect(wordsIn(c)).toBeLessThanOrEqual(5);
      expect(c).not.toMatch(/923001234567|a@b\.co|0b8f3c1e|https?:/);
    }
  });
  it('no rows: no cause, never a guess', () => {
    expect(cause('error_rate', [])).toBeNull();
    expect(cause('job_failures', null)).toBeNull();
  });
  it('a portal 5xx names its busiest path, with ids folded', () => {
    const rows = [row({ service: 'portal', k: 'portal_5xx', sig: '5xx /api/portal/config', c: 96 }), row({ service: 'portal', k: 'portal_5xx', sig: '5xx /teacher/lessons/0b8f3c1e-1111-4aaa-8aaa-aaaaaaaaaaaa', c: 5 })];
    expect(cause('portal_5xx', rows)).toBe('5xx mostly on /api/portal/config');
    expect(cause('portal_5xx', [rows[1]])).toBe('5xx mostly on /teacher/lessons/:id');
  });
  it('the sources the table reads never reach Slack', () => {
    const q = W.aplFor({ env: 'production', dataset: 'niete-logs' }).causes(['error', 'refusal']);
    expect(q).not.toMatch(/project .*data_json/);
    expect(q).toMatch(/take 12/);
  });
});

describe('4 Dec 2026: the 83-error nudge sweep spike, replayed', () => {
  const querier = () => jest.fn(async (name, apl, s, e) => {
    const a = Date.parse(s);
    const b = Date.parse(e);
    const inR = (rows) => rows.filter((r) => { const t = Date.parse(r.t); return t >= a && t < b; });
    if (name === 'bins') return inR(FIX4.bins).map((r) => ({ _time: r.t, k: r.k, c: r.c }));
    if (name === 'baseline') return FIX4.baseline.map((r) => ({ _time: r.t, k: r.k, c: r.c }));
    if (name === 'boots') return inR(FIX4.boots).map((r) => ({ _time: r.t, service: r.service, dep: r.dep, rep: r.rep }));
    if (name === 'causes') return FIX4.causes;
    return [];
  });
  it('one alert at 15:20 PKT that says what happened, a thread update that repeats the cause, and a resolved that names what cleared', async () => {
    const store = memStore();
    const posts = [];
    const post = jest.fn(async (m) => { posts.push({ ...m, ts: `${posts.length + 1}.0` }); return `${posts.length}.0`; });
    const query = querier();
    for (let t = Date.parse('2026-12-04T10:00:00Z'); t <= Date.parse('2026-12-04T11:00:00Z'); t += 5 * MIN) {
      // eslint-disable-next-line no-await-in-loop
      await W.tick({ now: new Date(t), cfg: W.config({}), query, store, post, env: 'production', dataset: 'niete-logs', axiomOrg: 'org-x', mention: '<@U0TESTAAA1>' });
    }
    const top = posts.filter((p) => !p.thread_ts);
    expect(top).toHaveLength(1);
    expect(top[0].mention).toBe('<@U0TESTAAA1>');
    expect(top[0].text).toMatch(/^🟠 Errors: 83 in 15 min \(usual \d+\) · <https:\/\/app\.axiom\.co\/org-x\/query\?initForm=[^|]+\|logs>\nCause: Nudges sweep race after restart$/);
    const resolved = posts.find((p) => /^✅ Resolved/.test(p.text));
    expect(resolved.text).toMatch(/^✅ Resolved after \d+ min · errors cleared$/);
    expect(resolved.thread_ts).toBe(top[0].ts);
    for (const p of posts) expect(p.text).not.toMatch(/model|AI/);
  });
  it('a thread update carries the incident\'s cause without asking Axiom again', () => {
    const cfg = W.config({});
    const incident = { rules: { error_rate: { active: true, cause: 'Nudges sweep race after restart' } }, totals: { error: 120 }, first: {}, last: {} };
    expect(W.buildUpdate(incident, {}, 'Nudges sweep race after restart').text).toBe('Still on: 120 errors\nCause: Nudges sweep race after restart');
    expect(W.buildUpdate(incident, {}, null).text).toBe('Still on: 120 errors');
    expect(cfg).toBeDefined();
  });
});

describe('the cause line is best-effort: a failed cause query still posts the alert, with no Cause line', () => {
  it('posts the alert without a Cause line, never with a wrong one', async () => {
    const store = memStore();
    const post = jest.fn().mockResolvedValue('1.0');
    const base = fixtureQuery({ bins: burst('error', 102, NOW, 7), baseline: [] });
    const query = jest.fn(async (name, ...rest) => { if (name === 'causes') throw new Error('axiom 500'); return base(name, ...rest); });
    await W.tick({ now: NOW, cfg: W.config({}), query, store, post, env: 'production', dataset: 'niete-logs' });
    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0].text).toMatch(/^🟠 Errors: 102 in 15 min/);
    expect(post.mock.calls[0][0].text).not.toMatch(/Cause/);
  });
});
