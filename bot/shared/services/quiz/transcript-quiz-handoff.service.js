'use strict';
/**
 * Transcript quiz — HAND-OFF: mint (or reuse) the share code, get the teacher
 * the PDF, and send the forwardable link — once from generate(), and again,
 * link-for-link the same, whenever they tap "resend the link" from /quiz.
 *
 * The share code is minted AT MOST ONCE, ever: once `meta.share_code_id` and
 * `meta.student_message` exist, every later call reuses them verbatim. A
 * resend never rewrites `status`/`sent_at`, never re-promises a report the
 * teacher already has, and never schedules a second nudge — only the very first
 * send (`firstSend: true`, always from generate()'s process()) does that.
 *
 * A quiz made in the report's page (report-page-quiz.js) reaches here with the
 * phone PAGE_NO_SEND: the code, the class message and the PDF are made and
 * stored exactly as above, nothing is sent and no nudge is queued; the page
 * shows them (meta.delivered_via 'page').
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const supabase = require('../../config/supabase');
const WhatsAppService = require('../whatsapp.service');
const { logToFile } = require('../../utils/logger');
const { logEvent } = require('../../utils/structured-logger');
const { resolveUx, digitsFor } = require('../../config/ux-strings');
const { teacherLanguageFor, formatLessonDate, lessonLabel } = require('./transcript-quiz-language');
const { isPlanQuiz, lessonSessionFor, handoffIntroKey } = require('./quiz-sources');
const Funnel = require('./quiz-funnel');

const GAP_MS = 1200;
// Meta's caption cap on a document, in code points.
const CAPTION_MAX = 1024;
// The nudge's wait belongs to the nudge service (one number for "when it is due"
// and "which nudges are due"); re-exported below for existing readers.
const { NUDGE_AFTER_MS } = require('./transcript-quiz-nudge.service');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const QUIZ_QUESTIONS_SELECT = 'external_id, question_text, option_a, option_b, option_c, correct_option, '
  + 'explanation, distractor_misconceptions, option_feedback, media, render_pattern, sort_order';

async function updateQuiz(quizId, patch) {
  const { error } = await supabase.from('quizzes').update(patch).eq('id', quizId);
  if (error) throw new Error(`quizzes update failed: ${error.message}`);
}

/**
 * Everything sendHandoff needs when the caller does NOT already hold it in
 * memory — the /quiz resend path, which only has a quizId and a phone.
 */
async function load(quizId) {
  const { data: quiz } = await supabase.from('quizzes')
    .select('id, teacher_id, topic, subject, language, grade, status, meta, coaching_session_id, quiz_source')
    .eq('id', quizId).maybeSingle();
  if (!quiz) return null;
  const meta = quiz.meta || {};
  // A quiz written from a lesson PLAN (lp_v8, lp612) has no coaching session:
  // its "session" is the lesson date it carries.
  const sessionQuery = isPlanQuiz(quiz.quiz_source)
    ? Promise.resolve({ data: lessonSessionFor(quiz) })
    : supabase.from('coaching_sessions').select('created_at').eq('id', quiz.coaching_session_id).maybeSingle();

  const [{ data: session }, { data: user }, { data: storedQs }] = await Promise.all([
    sessionQuery,
    supabase.from('users').select('preferred_language, name').eq('id', quiz.teacher_id).maybeSingle(),
    supabase.from('quiz_questions').select(QUIZ_QUESTIONS_SELECT).eq('quiz_id', quizId).order('sort_order', { ascending: true }),
  ]);

  const teacherLang = teacherLanguageFor({ preferredLanguage: user?.preferred_language });
  const teacherName = user?.name || null;

  return {
    quiz, session: session || {}, questions: null, qRows: storedQs || [],
    digest: meta.digest, meta, language: quiz.language, teacherLang, teacherName,
  };
}

/**
 * @returns {Promise<{ok:true,code:string,pdfSent:boolean,reused:boolean}|{ok:false,reason:string}>}
 */
async function sendHandoff(quizId, phone, { firstSend = false, prepared = null } = {}) {
  const api = module.exports;
  const bundle = prepared || await api.load(quizId);
  if (!bundle) return { ok: false, reason: 'quiz_not_found' };
  const {
    quiz, session, questions, qRows, digest, teacherName, teacherLang, language,
  } = bundle;
  const meta = bundle.meta || {};
  const quiet = phone === require('./page-no-send').PAGE_NO_SEND;
  const funnel = {
    quiz_id: quizId, teacher_id: quiz.teacher_id, source: quiz.quiz_source || 'transcript',
    channel: Funnel.channelOf(meta.source),
  };

  // ── the share code — minted once, reused forever ──────────────────────────
  const share = require('./video-quiz-share.service');
  let code;
  let shareCodeId;
  let link;
  let forwardable;
  let reused = false;
  let resolved = null;   // which class this hand-out is for — only resolved on a first mint
  if (meta.share_code_id && meta.student_message) {
    code = meta.share_code;
    shareCodeId = meta.share_code_id;
    link = meta.link;
    forwardable = meta.student_message;
    reused = true;
  } else if (!firstSend) {
    // A RESEND has nothing to mint from. Reaching here means the row is missing
    // one half of the pair (a `student_message` written without a
    // `share_code_id`, or the reverse) — and minting would hand the teacher a
    // SECOND code for a class that already has a link. "The link, as agreed,
    // should be the same one that was originally used": only the first send
    // ever mints, and that is enforced here rather than at each caller.
    logToFile('⚠️ transcript quiz: resend asked for on a quiz with no code to reuse', {
      quizId, hasCodeId: Boolean(meta.share_code_id), hasMessage: Boolean(meta.student_message),
    });
    logEvent('transcript_quiz.resend_without_code', { quizId });
    return { ok: false, reason: 'no_code_to_reuse' };
  } else {
    // Bound at mint when the class is KNOWN; when it is ambiguous the hand-out
    // goes out unbound and the class question follows the link (below).
    const HandoutClass = require('./handout-class.service');
    resolved = await HandoutClass.resolveClass({ teacherUserId: quiz.teacher_id, quizId });
    const minted = await share.mintCode({
      quizId, userId: quiz.teacher_id, videoId: null, language, classId: HandoutClass.classIdToMint(resolved),
    });
    if (!minted) {
      await updateQuiz(quizId, { meta: { ...meta, step: 'ready', handoff_error: 'mint_failed' } });
      if (quiet) logEvent('transcript_quiz.page_make_failed', { quizId, reason: 'generate_failed', cause: 'mint_failed', step: 'handoff' });
      else await WhatsAppService.sendMessage(phone, resolveUx('tqCouldNotSend', { language: teacherLang }));
      Funnel.emit('send_failed', { ...funnel, reason: 'mint_failed' });
      return { ok: false, reason: 'mint_failed' };
    }
    code = minted.code;
    shareCodeId = minted.id;
    // The web quiz page when it is switched on for this teacher, else wa.me.
    const waLink = `https://wa.me/${share.botNumber()}?text=QUIZ-${code}`;
    link = await require('./web-quiz-link').quizLink(code, { teacherUserId: quiz.teacher_id, whatsapp: waLink, quizId });
    const lessonDate = formatLessonDate(session.created_at, language);
    const Gen = require('./transcript-quiz-generate.service');
    forwardable = Gen.studentMessage({
      teacherName: minted.teacherName || teacherName, topic: quiz.topic, date: lessonDate, link, language, web: link !== waLink,
    });
  }

  // ── the PDF — the SAME object the teacher was sent, best effort ────────────
  // meta.pdf_key is the document already on R2; only when it is absent, or the
  // object is gone, do we pay to re-render it (and re-upload so the next
  // resend gets the cheap path too). A PDF that cannot be produced at all is
  // still not a reason to withhold the link.
  let pdfKey = meta.pdf_key || null;
  let tempPath = null;
  let rerendered = false;
  if (pdfKey) {
    try {
      const { downloadFromR2 } = require('../../storage/r2');
      const buffer = await downloadFromR2(pdfKey);
      tempPath = path.join(os.tmpdir(), `transcript-quiz-${quizId}.pdf`);
      fs.writeFileSync(tempPath, buffer);
    } catch (err) {
      logToFile('⚠️ transcript quiz: stored PDF could not be fetched from R2, re-rendering', { quizId, error: err.message });
      tempPath = null;
      pdfKey = null;
    }
  }
  if (!tempPath) {
    try {
      const Gen = require('./transcript-quiz-generate.service');
      const buffer = await Gen.renderPdf({
        quiz, questions: Gen.withFigureSvgs(qRows, questions, language), digest, teacherName,
        grade: quiz.grade || meta.grade || null,
        // bd-2yyry.7 — the authored one-liner when the quiz has one; the
        // template's own cap covers older quizzes.
        lessonSummary: meta.lesson_summary_short || meta.lesson_summary || '',
        // D1: one language for the whole document, and it is the quiz's.
        language, contentLanguage: language,
        date: formatLessonDate(session.created_at, language, { year: true }), link,
      });
      try {
        const { uploadBuffer } = require('../../storage/r2');
        pdfKey = `transcript_quizzes/${quiz.teacher_id}/${quizId}.pdf`;
        await uploadBuffer(buffer, pdfKey, 'application/pdf');
        rerendered = true;
      } catch (upErr) {
        pdfKey = null;
        logToFile('⚠️ transcript quiz: PDF upload to R2 failed (continuing)', { quizId, error: upErr.message });
      }
      tempPath = path.join(os.tmpdir(), `transcript-quiz-${quizId}.pdf`);
      fs.writeFileSync(tempPath, buffer);
    } catch (err) {
      logToFile('⚠️ transcript quiz: PDF render failed (sending the link without it)', { quizId, error: err.message });
    }
  }

  // ── send: document (or its text fallback), THEN the link alone, THEN (first
  // send only) the report promise — paced exactly as process() always paced it.
  // Made in the page: nothing is sent; the page shows the message and the PDF.
  let pdfSent = false;
  let linkSent = false;
  let windowClosed = null;   // bd-t9mxp.1: 'template' | 'window_closed' | 'template_refused' | 'error'
  if (!quiet) {
    // "what you taught" is true only of a recorded lesson; an lp_v8 quiz was planned.
    const intro = resolveUx(handoffIntroKey(quiz.quiz_source), {
      language: teacherLang,
      params: { lesson: lessonLabel({ digest, quizLanguage: language, teacherLanguage: teacherLang }), n: digitsFor(qRows.length, teacherLang) },
    });
    // The report promise (first send only) rides in the PDF's caption — or in the
    // text that stands in for it — instead of costing a message of its own after
    // the link. The forwardable stays alone and LAST. Only past Meta's 1,024-
    // code-point caption cap does it go separately, after the link, as before.
    const promise = firstSend ? resolveUx('tqReportPromise', { language: teacherLang }) : null;
    // The teacher's own preview of the web quiz page, when it is on for them —
    // in the caption only, so it is never forwarded to the class.
    const preview = await require('./web-quiz-link').previewLink(code, { shareCodeId, teacherUserId: quiz.teacher_id });
    const previewLine = preview ? resolveUx('tqWebPreview', { language: teacherLang, params: { link: preview } }) : null;
    const head0 = previewLine && [...`${intro}\n\n${previewLine}`].length <= CAPTION_MAX ? `${intro}\n\n${previewLine}` : intro;
    // One tap to the class group (quiz_forward_button): a teacher-only line, so it rides the caption, never the
    // forwardable; null (switch off, no link) → the caption is today's.
    const forwardLine = await require('../first-touch/quiz-forward').lineFor({ quizId, surface: 'wa_handout', lang: teacherLang });
    const head = forwardLine && [...`${head0}\n\n${forwardLine}`].length <= CAPTION_MAX ? `${head0}\n\n${forwardLine}` : head0;
    const promiseInCaption = Boolean(promise) && [...`${head}\n\n${promise}`].length <= CAPTION_MAX;
    const caption = promiseInCaption ? `${head}\n\n${promise}` : head;
    // bd-t9mxp.1 — the hand-out goes only inside the 24 h window. Outside it Meta ACCEPTS the PDF (and the
    // stand-in text, and the link) and refuses each later with 131047: 417 sheets in the week to 30 Nov
    // were filed as sent and never arrived. Closed → nothing free-form; the guard sends the tap-to-get
    // template, and her tap resends this hand-out (firstSend false, same code — doc-ready-tap.js).
    const Guard = require('../document-window-guard');
    const outcome = await Guard.deliverDocument({
      phone, kind: 'quiz', ref: quizId, language: teacherLang,
      label: Guard.labelFor('docReadyQuizSheet', teacherLang, { topic: quiz.topic || '' }),
      sendFree: async () => {
        if (!tempPath) return false;
        const { pdfFilename } = require('./transcript-quiz-generate.service');
        return WhatsAppService.sendDocument(phone, tempPath, pdfFilename(quiz.topic), caption);
      },
    });
    if (tempPath) { try { fs.unlinkSync(tempPath); } catch { /* not worth failing over */ } }
    if (outcome.route !== 'free') {
      windowClosed = outcome.route === 'template' && outcome.sent ? 'template' : (outcome.reason || 'window_closed');
    } else {
      pdfSent = outcome.sent;
    }
    if (!windowClosed) {
      if (!pdfSent) {
        await WhatsAppService.sendMessage(phone, `${caption}\n\n${resolveUx('tqForwardThis', { language: teacherLang })}`);
      }
      await api.sleep(GAP_MS);
      // THE forwardable message, alone — the one thing the class needs. Whether it
      // arrived is recorded: `sent` used to be logged either way.
      linkSent = Boolean(await WhatsAppService.sendMessage(phone, forwardable));
      if (promise && !promiseInCaption) {
        await api.sleep(GAP_MS);
        await WhatsAppService.sendMessage(phone, promise);
      }
      // "Which class is this quiz for?" — only after the hand-out is out, so it can
      // never hold the quiz back; a tap binds this code late.
      if (resolved && resolved.state === 'ambiguous') {
        await api.sleep(GAP_MS);
        await require('./handout-class.service').askAfterHandout(phone, {
          shareCodeId, quizId, userId: quiz.teacher_id, language: teacherLang,
        }, resolved.classes);
      }
    }
  } else if (tempPath) {
    try { fs.unlinkSync(tempPath); } catch { /* not worth failing over */ }
  }

  // ── bookkeeping — only the first send owns status/sent_at/the nudge ────────
  if (firstSend) {
    const newMeta = {
      ...meta, step: 'sent', share_code: code, share_code_id: shareCodeId, link,
      student_message: forwardable, pdf_key: pdfKey, pdf_sent: pdfSent, link_sent: linkSent, sent_at: new Date().toISOString(),
      ...(quiet ? { delivered_via: 'page' } : {}),
      ...(windowClosed ? { window_closed: windowClosed } : {}),
    };
    await updateQuiz(quizId, { status: 'sent', meta: newMeta });
    logEvent('transcript_quiz.sent', {
      quizId, userId: quiz.teacher_id, code, language, pdfSent, costUsd: meta.cost_usd, quiz_source: quiz.quiz_source || 'transcript',
    });
    Funnel.emit('sent', { ...funnel, pdf_sent: pdfSent, link_sent: linkSent });
    if (quiet) {
      // The page is the delivery: no nudge (it is a WhatsApp message), and the time from the tap to ready.
      const tapped = Date.parse(meta.page_make_at || '');
      logEvent('transcript_quiz.page_make_ready', {
        quizId, coachingSessionId: quiz.coaching_session_id || null, ms: Number.isFinite(tapped) ? Date.now() - tapped : null,
        surface: meta.page_surface || null, pdf: Boolean(pdfKey),
      });
      return { ok: true, code, pdfSent, reused, ...(windowClosed ? { windowClosed: true } : {}) };
    }
    // The row is `sent` (the teacher has the document, and /quiz can resend the
    // link), but a class cannot join without the link: that is a failure to see.
    if (!linkSent) Funnel.emit('send_failed', { ...funnel, reason: windowClosed ? `window_closed:${windowClosed}` : 'link_not_delivered' });

    try {
      const SQSQueueService = require('../queue');
      // Six hours, pushed out of the 21:00-07:00 PKT quiet window rather than
      // dropped — the worker re-queues until this instant.
      const { nudgeTargetUtc } = require('./transcript-quiz-nudge.service');
      const targetAt = nudgeTargetUtc(new Date(Date.now() + NUDGE_AFTER_MS)).toISOString();
      await SQSQueueService.queueJob(quizId, 'quiz_nudge_teacher', { quizId, targetAt }, {
        delaySeconds: 900, deduplicationId: `${quizId}-quiz_nudge_teacher`,
      });
    } catch (err) {
      logToFile('⚠️ transcript quiz: nudge scheduling failed (non-fatal)', { quizId, error: err.message });
    }
  } else {
    // A resend that had to re-render the PDF still saves the new key so the
    // NEXT resend gets the cheap R2 download — and touches nothing else.
    if (rerendered && pdfKey) {
      await updateQuiz(quizId, { meta: { ...meta, pdf_key: pdfKey } });
    }
    logEvent('transcript_quiz.handoff_resent', { quizId, code, pdfSent, windowClosed });
  }

  return { ok: true, code, pdfSent, reused, ...(windowClosed ? { windowClosed: true } : {}) };
}

module.exports = {
  sendHandoff, load, lessonSessionFor, sleep, GAP_MS, NUDGE_AFTER_MS,
};
