/**
 * The stalled-paper sweep (bd-g2fsng): a generated paper left `generating` or `queued` by a run that
 * died is failed with its own code, STALLED, so the teacher sees it was not made and asks again.
 *
 * Why 30 minutes: a live run touches its row every minute (touchGeneratingPaper), and a handed-back
 * row (`queued`) is taken over at once, or after its message's 15-minute visibility window at worst.
 * A row silent for 30 minutes has no run and no message left. Prod 4 Dec held 13 `generating` and 78
 * `queued` such rows (Sep to 2 Dec); their job payload is not stored, so they cannot be rebuilt.
 *
 * One conditional UPDATE: every replica may run it at once, and a row a run takes over or finishes
 * in the meantime no longer matches. Only generated papers (edited_from null), as the heartbeat and
 * the hand-back. Nothing is sent to the teacher: the row says it and the portal shows it.
 * PAPER_STALL_SWEEP=off switches it off. Never throws.
 */
const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');

const STALL_CODE = 'STALLED';
const STALL_AFTER_MS = 30 * 60 * 1000;

async function failStalledPapers({ now = Date.now(), afterMs = STALL_AFTER_MS } = {}) {
  if (String(process.env.PAPER_STALL_SWEEP || '').toLowerCase() === 'off') return { failed: 0, ids: [], off: true };
  const cutoff = new Date(now - afterMs).toISOString();
  const ids = [];
  try {
    // One write per state, so the stored detail names the state the paper was stuck in.
    for (const state of ['generating', 'queued']) {
      // eslint-disable-next-line no-await-in-loop
      const { data, error } = await supabase.from('assessment_papers')
        .update({
          status: 'failed',
          error_code: STALL_CODE,
          error_detail: `stalled: no write for ${Math.round(afterMs / 60000)}+ min while ${state}`,
          updated_at: new Date(now).toISOString(),
        })
        .eq('status', state)
        .is('edited_from', null)
        .lt('updated_at', cutoff)
        .select('id');
      if (error) throw new Error(error.message || String(error));
      (data || []).forEach((r) => ids.push(r.id));
    }
  } catch (err) {
    logToFile('[assessment] stalled-paper sweep failed', { error: err.message, failedSoFar: ids.length }, 'error');
    return { failed: ids.length, ids, error: err.message };
  }
  if (ids.length) logToFile('[assessment] stalled papers failed', { count: ids.length, ids, code: STALL_CODE });
  return { failed: ids.length, ids };
}

module.exports = { failStalledPapers, STALL_CODE, STALL_AFTER_MS };
