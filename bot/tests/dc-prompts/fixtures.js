'use strict';
/**
 * q484 — every Digital Coach prompt, rendered from the CODE over fixed fixtures. The goldens in __goldens__/ are these
 * renders, written once from the code that shipped before the prompt store existed (node tests/dc-prompts/write-goldens.js).
 * A prompt is a golden when its text is byte-identical; code, the stored seed and the store's render must all equal it.
 *
 * One entry per prompt and fixture: render(name) returns the string. Fixed system prompts have one fixture ('system');
 * the templates have one per branch of their if/else sentences (levelled by a coach / by Rumi / without a reason or lines /
 * not covered; the next step or the top step; en and ur).
 */

const TRANSCRIPT = '[00:05] Teacher (UR): Aaj hum kasar parhein gay.\n[00:12] Student (UR): Ji.\n[01:03] Teacher (EN): What is half of ten?\n[01:09] Student (EN): Five.';
const LONG_TRANSCRIPT = `${TRANSCRIPT}\n${'[02:00] Teacher (EN): x\n'.repeat(1200)}`; // past every transcript cap

const evidence = [{ time: '01:03', quote: 'What is half of ten?' }, { time: '', quote: 'Aaj hum kasar parhein gay.' }];
const view = (over = {}) => ({
  name: 'Asking questions that make children think',
  definition: 'The teacher asks open questions and waits for several answers.',
  status: 'levelled',
  source: 'self',
  level: 2,
  levelName: 'Getting started',
  nextLevel: 'The teacher asks a follow-up question after the first answer.',
  evidence,
  because: 'She asked one question and took the first answer.',
  ladder: [1, 2, 3, 4].map((n) => ({ n, name: ['Not yet', 'Getting started', 'Growing', 'Strong'][n - 1], here: n === 2 })),
  ...over,
});

const VIEWS = {
  'self-reason-lines': view(),
  'self-bare': view({ because: '', evidence: [] }),
  'coach-reason-lines': view({ source: 'coach', because: 'I saw her ask three children in turn.' }),
  'coach-bare': view({ source: 'coach', because: '', evidence: [] }),
  'top-step': view({ level: 4, levelName: 'Strong', nextLevel: null, ladder: [1, 2, 3, 4].map((n) => ({ n, name: ['Not yet', 'Getting started', 'Growing', 'Strong'][n - 1], here: n === 4 })) }),
  'not-covered': view({ status: 'not_covered', level: null, levelName: null, nextLevel: null, evidence: [], because: '' }),
};

const CONTENT = { heard: 'You asked one question and a child answered.', try_this: 'Ask "who can add to that?" after the first answer.' };
const GAPS = { status: 'partial', period_minutes: 40, issues: [{ type: 'gap', from: '10:00', to: '16:00' }, { type: 'short', from: '30:00' }] };

const fw = () => require('../../shared/services/coaching/frameworks/fico17-v6-framework');
const ficoS = () => require('../../shared/services/coaching/frameworks/fico-s-framework');
// the observer-notes scorer is not on every branch (staging has none): its case exists only where the module does
const informed = () => { try { return require('../../shared/services/coaching/frameworks/fico17-v6/informed'); } catch (e) { if (e.code === 'MODULE_NOT_FOUND') return null; throw e; } };
const focusReport = () => require('../../shared/services/coaching/report-v2/focus-report/prompt.v1');
const focusVoice = () => require('../../shared/services/coaching/report-v2/focus-report/voice.v1');
const focusDebrief = () => require('../../shared/services/observe/focus-debrief/prompt.v1');

const CASES = {};
const add = (name, render) => { CASES[name] = render; };

// Fixed system prompts
add('v6-system-dc2/system', () => fw().getSystemPrompt());
add('v6-system-dc2s/system', () => fw().getStarredSystemPrompt());
add('v6-system-dc11/system', () => fw().dc11Variant().getSystemPrompt());
if (informed()) add('v6-system-notes/system', () => informed().getInformedSystemPrompt());
add('fico-s-system-dc4/system', () => ficoS().getSystemPrompt());

// The v6 user prompt (per lesson)
const META = { grade: '4', subject: 'Maths', duration: 2400 };
// A case is render(body): `body` is a stored template (absent = the code's). Fixed system prompts ignore it.
const tpl = (body) => body || fw().USER_TEMPLATE;
add('v6-user/bare', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT));
add('v6-user/context', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT, META));
add('v6-user/partial-gaps', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT, { ...META, transcriptQuality: GAPS }));
add('v6-user/retry', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT, { ...META, retry: true }));
add('v6-user-dc11/context', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT, META, { dc11: true }));
add('v6-user-dc11/partial-gaps-retry', (b) => fw().renderUserPrompt(tpl(b), TRANSCRIPT, { ...META, transcriptQuality: GAPS, retry: true }, { dc11: true }));

// The focused report, the voice note and the targeted debrief
for (const [vn, v] of Object.entries(VIEWS)) {
  for (const language of ['en', 'ur']) {
    add(`focus-report/${vn}.${language}`, (promptBody) => focusReport().buildFocusReportPrompt({ view: v, transcript: TRANSCRIPT, language, teacherName: 'Ayesha', promptBody }));
    add(`focus-voice/${vn}.${language}`, (promptBody) => focusVoice().buildFocusVoicePrompt({ view: v, content: vn === 'self-reason-lines' ? CONTENT : null, transcript: TRANSCRIPT, language, promptBody }));
    add(`focus-debrief/${vn}.${language}`, (promptBody) => focusDebrief().buildFocusDebriefPrompt({ view: v, transcript: TRANSCRIPT, language, promptBody }));
  }
}
add('focus-report/long-transcript.en', (promptBody) => focusReport().buildFocusReportPrompt({ view: VIEWS['self-reason-lines'], transcript: LONG_TRANSCRIPT, language: 'en', promptBody }));
add('focus-report/no-teacher-name.en', (promptBody) => focusReport().buildFocusReportPrompt({ view: VIEWS['self-reason-lines'], transcript: TRANSCRIPT, language: 'en', promptBody }));
add('focus-voice/content-top-step.en', (promptBody) => focusVoice().buildFocusVoicePrompt({ view: VIEWS['top-step'], content: CONTENT, transcript: LONG_TRANSCRIPT, language: 'en', promptBody }));
add('focus-voice/coach-with-content.ur', (promptBody) => focusVoice().buildFocusVoicePrompt({ view: VIEWS['coach-reason-lines'], content: CONTENT, transcript: TRANSCRIPT, language: 'ur', promptBody }));
add('focus-debrief/long-transcript.en', (promptBody) => focusDebrief().buildFocusDebriefPrompt({ view: VIEWS['self-reason-lines'], transcript: LONG_TRANSCRIPT, language: 'en', promptBody }));

/** The prompt store key a case's prompt lives under (the case name's prefix). */
const KEY_OF = {
  'v6-system-dc2': 'dc.v6.dc2', 'v6-system-dc2s': 'dc.v6.dc2s', 'v6-system-dc11': 'dc.v6.dc11', 'v6-system-notes': 'dc.v6.notes',
  'fico-s-system-dc4': 'dc.fico_s.dc4', 'v6-user': 'dc.v6.user', 'v6-user-dc11': 'dc.v6.user',
  'focus-report': 'dc.focus.report', 'focus-voice': 'dc.focus.voice', 'focus-debrief': 'dc.focus.debrief',
};
const keyOfCase = (name) => KEY_OF[name.split('/')[0]];

module.exports = { keyOfCase, CASES, VIEWS, TRANSCRIPT, META, GAPS, CONTENT, LONG_TRANSCRIPT };
