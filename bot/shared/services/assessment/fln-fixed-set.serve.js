'use strict';
/**
 * Serve an FLN placement round or practice pack as the donor of an assessment request (TASK-399, bd-zf49au).
 * Behind app_settings `assessment_fln_fixed_sets` (OFF by default, fails closed) and only for
 * job.scope.kind === 'fln'. Every failure is null, so the caller falls back to today's path. No model call.
 */
const Fixed = require('./fln-fixed-set');
const Practice = require('./fln-practice-pack');
const { clean } = require('./paper-reuse');

const defaultFlag = (key) => require('../../config/feature-flags').isFlagEnabled(key);

function practiceDonor({ grade, subject, read }) {
  const key = Practice.practiceKey({ grade, subject });
  const exam = key && Practice.buildPracticePack({ file: Practice.loadPractice(key, read ? { read } : undefined) });
  return exam ? { id: `fln:${key}`, examJson: clean(exam), questionCount: exam._oral.tasks.length, model: 'fixed-fln', pageReference: null } : null;
}

function roundDonor({ grade, subject, scope, read }) {
  const key = Fixed.setKey({ grade, subject, digits: scope.digits });
  if (!key) return null;
  const sets = Fixed.listSets(key, read ? { read } : undefined);
  return Fixed.toDonor(Fixed.buildRoundPack({ sets, round: scope.round, setKey: key }));
}

/** {id, examJson, questionCount, model, pageReference} or null. `flag` and `read` are injectable for tests. */
async function serveFlnSet({ scope, grade, subject, flag = defaultFlag, read } = {}) {
  if (!scope || scope.kind !== 'fln') return null;
  try {
    if (!(await flag(Fixed.FLN_SWITCH))) return null;
    return scope.part === 'practice' ? practiceDonor({ grade, subject, read }) : roundDonor({ grade, subject, scope, read });
  } catch (_e) {
    return null;
  }
}

module.exports = { serveFlnSet };
