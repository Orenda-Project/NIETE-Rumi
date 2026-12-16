'use strict';
/**
 * Queue #444 (bd-edo026) — the focused Digital Coach report: ONE indicator, for a teacher on the skill-focus switch
 * (teacher-development/focus-config). generateHeroReport calls this ONLY when focusForAnalysis names a focus; every other
 * teacher never reaches it and gets the hero report exactly as before.
 *
 * generateFocusReport(session, analysis, opts, focus) → { png, caption, narrative: null, partialNote: null, focus }
 *   The same shape the hero report returns, so the caller's send path is unchanged. `narrative` is null on purpose: the
 *   app report page's narrative store holds the full-report copy (strength, horizon, per-section whys), none of which
 *   exists here. What this report said is stored beside the analysis (analysis_data.sd_focus_report), for the experiment.
 *
 * The words come from ONE model call (prompt.v1: the focus skill only, one retry); if it fails twice the page is built
 * from the rubric's own words and the DC's own sentence, so a focused teacher always gets her report.
 */

const { logToFile } = require('../../../../utils/logger');
const { urduScriptOnly } = require('../../urdu-script-only');
const { buildFocusView } = require('./view');
const { versionFor } = require('./versions');

async function writeOnce(prompt, language, attempt) {
  try {
    const GPT5MiniService = require('../../../gpt5-mini.service');
    const { modelFor } = require('../../../../config/model-registry');
    const response = await GPT5MiniService.openai.chat.completions.create({
      model: modelFor('coaching.narrative'),
      job: 'coaching.narrative',
      messages: [{ role: 'user', content: prompt }],
      response_format: { type: 'json_object' },
    });
    const parsed = urduScriptOnly(JSON.parse(response.choices[0].message.content), 'report_narrative');
    const fix = language === 'ur' ? require('../narrative.service').fixCodeswitch : (s) => s;
    const text = (s) => (typeof s === 'string' ? fix(s.trim()) : '');
    return {
      topic: text(parsed.topic),
      heard: text(parsed.heard),
      quotes: (Array.isArray(parsed.quotes) ? parsed.quotes : []).slice(0, 2)
        .map((q) => ({ quote: typeof q.quote === 'string' ? q.quote.trim() : '', note: text(q.note) })).filter((q) => q.quote),
      try_this: text(parsed.try_this),
      encouragement: text(parsed.encouragement),
    };
  } catch (err) {
    logToFile('❌ focus report writer failed', { error: err.message, language, attempt }, 'error');
    return null;
  }
}

/** The page's words from the rubric and the DC's own record alone: no model. */
function rubricContent(view, analysis) {
  return {
    topic: (analysis && analysis.topic) || '',
    heard: view.status === 'levelled' ? view.because : '',
    quotes: view.evidence.slice(0, 1).map((e) => ({ quote: e.quote, note: '' })),
    try_this: view.nextLevel || '',
    encouragement: '',
  };
}

async function persistFocusReport(sessionId, record) {
  if (!sessionId) return false;
  try {
    const supabase = require('../../../../config/supabase');
    const { data: row, error } = await supabase.from('coaching_sessions').select('analysis_data').eq('id', sessionId).single();
    if (error || !row) throw new Error(`read failed: ${error && error.message}`);
    const { error: upErr } = await supabase.from('coaching_sessions')
      .update({ analysis_data: { ...(row.analysis_data || {}), sd_focus_report: record } }).eq('id', sessionId);
    if (upErr) throw new Error(`write failed: ${upErr.message}`);
    return true;
  } catch (err) {
    logToFile('⚠️ focus report record not stored (non-fatal)', { coachingSessionId: sessionId, error: err.message }, 'warn');
    return false;
  }
}

async function generateFocusReport(session, analysis, opts = {}, focus) {
  const { teacherName = 'Teacher', brand = 'niete' } = opts;
  const language = opts.language === 'ur' ? 'ur' : 'en';
  const version = versionFor(focus.reportVersion);
  const view = buildFocusView(analysis, focus.indicator, language);

  let content = null;
  let promptSource = null;
  if (view.status === 'levelled') {
    // q484: the stored template for this teacher when dc_prompt_source says so (the same words as the code's until someone edits one).
    const store = require('../../../prompts/prompt-store');
    const built = await store.buildWithStore(store.KEYS.FOCUS_REPORT, { userId: session.user_id },
      (promptBody) => version.prompt.buildFocusReportPrompt({ view, transcript: session.transcript_text, language, teacherName, ...(promptBody && version.id === 'sd_focus_report_v1' ? { promptBody } : {}) }));
    const prompt = built.prompt;
    promptSource = built.source;
    content = (await writeOnce(prompt, language, 1)) || (await writeOnce(prompt, language, 2));
  }
  const written = Boolean(content);
  if (!content) content = rubricContent(view, analysis);

  const vm = { language, brand, teacherName, date: String(session.created_at || '').slice(0, 10), view, content };
  const { htmlToImage } = require('../../../../utils/html-to-pdf');
  const png = await htmlToImage(version.template.buildFocusReportHtml(vm), { selector: '.report', width: 480, deviceScaleFactor: 2 });

  await persistFocusReport(session.id, {
    prompt_id: version.id, version: focus.reportVersion, indicator: focus.indicator, level: view.level, status: view.status,
    written_by_model: written, ...(view.source ? { source: view.source } : {}), ...(promptSource ? { prompt_source: promptSource } : {}), content, generated_at: new Date().toISOString(),
  });
  logToFile('[sd-focus] focused DC report rendered', { coachingSessionId: session.id, indicator: focus.indicator, version: version.id, level: view.level, written });
  return { png, caption: version.template.buildFocusCaption(vm), narrative: null, partialNote: null, focus: { indicator: focus.indicator, prompt_id: version.id } };
}

module.exports = { generateFocusReport, rubricContent };
