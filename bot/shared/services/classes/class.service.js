'use strict';
/**
 * ClassService — the write surface for the classes model.
 *
 * A class belongs to a SCHOOL, sits for a SESSION, is at one GRADE, and is
 * taught by one-or-more TEACHERS across one-or-more SUBJECTS, at most one of
 * whom is the prime-responsible class teacher. Students are enrolled into it.
 *
 * THE MIRROR. This is the single teacher-facing way to create a class, but
 * attendance and the existing quizzes still read the legacy `student_lists`
 * roster. So `createClass()` also writes (or ADOPTS) a mirror roster row and
 * links it through `student_lists.class_id`. Two consequences worth stating:
 *
 *   - Adoption, not just insertion. `student_lists` is unique on
 *     (user_id, LOWER(class_name), academic_year) WHERE is_active, so a teacher
 *     who already added "Grade 4" the old way must have that row adopted — with
 *     its students intact — rather than hitting a duplicate-key error.
 *   - A failed mirror does not fail the class. Losing the class the teacher just
 *     created is unrecoverable; a missing mirror only degrades attendance
 *     visibility and is repairable. The caller is told via `mirrored: false`.
 *
 * The mirror, `student_lists.class_id`, and `MIRROR_LABELS` below all disappear
 * in the cutover PR that moves attendance onto class_id.
 *
 * ERRORS ARE VALUES. Every function resolves to a plain object carrying an
 * `error` string ('unknown_grade', 'unknown_session', 'class_teacher_exists',
 * 'unknown_subject', …) rather than throwing, because every caller is a
 * WhatsApp Flow endpoint or an HTTP route that must turn a failure into a screen
 * rather than a stack trace.
 */

const supabase = require('../../config/supabase');
const { logToFile } = require('../../utils/logger');
const vocabulary = require('./class-vocabulary.service');

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Sections are stored normalized (upper, trimmed, NULL when blank) so 'a', 'A '
 * and '' cannot become three classes. The DB CHECK enforces the same rule; this
 * is what makes the write satisfy it rather than fail it.
 */
function normalizeSection(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim().toUpperCase();
  return trimmed.length ? trimmed : null;
}

/**
 * The legacy roster's `class_name`. LEGACY MIRROR ONLY — this is not a source of
 * teacher-facing copy (that lives in ux-strings keyed by grade code); it exists
 * because student_lists.class_name is NOT NULL and attendance renders it today.
 */
function mirrorLabel(gradeOrdinal, section = null, shiftCode = 'morning') {
  const base = gradeOrdinal === 0 ? 'Early Years' : `Grade ${gradeOrdinal}`;
  const withSection = section ? `${base} - ${section}` : base;
  // student_lists is unique on (user_id, LOWER(class_name), academic_year). The
  // name used to be the GRADE alone, so one teacher's 4-A and 4-B collided and the
  // second class silently ADOPTED the first's roster. Shift would have made it
  // worse. Both axes are in the name now, so distinct classes stay distinct.
  return shiftCode === 'morning' ? withSection : `${withSection} (${shiftCode})`;
}

/**
 * Is this a seeded value in a small reference table? Sections and shifts are closed
 * vocabularies with no aliases, so a plain membership check is the whole job — the
 * alias machinery in class-vocabulary is for the legacy grade/subject spellings.
 */
async function isSeeded(table, code) {
  if (typeof code !== 'string' || !code.trim()) return false;
  const { data, error } = await supabase
    .from(table)
    .select('code')
    .eq('is_active', true);
  if (error || !data) {
    logToFile(`⚠️ ClassService: ${table} load failed`, { error: error && error.message }, 'error');
    return false;
  }
  return data.some((r) => r.code === code.trim());
}

async function findSession(sessionCode) {
  if (typeof sessionCode !== 'string' || !sessionCode.trim()) return null;
  const { data, error } = await supabase
    .from('academic_sessions')
    .select('code, kind, starts_on, ends_on')
    .eq('is_active', true);
  if (error || !data) {
    logToFile('⚠️ ClassService: academic_sessions load failed', { error: error && error.message });
    return null;
  }
  return data.find((s) => s.code === sessionCode.trim()) || null;
}

// ---------------------------------------------------------------------------
// createClass
// ---------------------------------------------------------------------------

/**
 * Create (or return) a class, and mirror it into the legacy roster.
 *
 * @param {object} p
 * @param {string} p.schoolId
 * @param {string} p.gradeCode      canonical `grade_levels.code`
 * @param {string} [p.section]      normalized to upper-case; blank → null
 * @param {string} p.sessionCode    `academic_sessions.code`
 * @param {string} p.teacherUserId  the teacher creating it — owns the mirror row
 * @returns {Promise<{class?: object, created?: boolean, mirrored?: boolean, error?: string}>}
 */
async function createClass({
  schoolId, gradeCode, section, shiftCode = 'morning', sessionCode, teacherUserId,
} = {}) {
  if (!schoolId) return { error: 'missing_school' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const grade = await vocabulary.resolveGradeLevel(gradeCode);
  if (!grade || grade.code !== gradeCode) return { error: 'unknown_grade' };

  const session = await findSession(sessionCode);
  if (!session) return { error: 'unknown_session' };

  const normalizedSection = normalizeSection(section);

  // Sections are a CLOSED set (A–O as seeded; F–O added 7 Sep 2026 for the ten-section
  // schools). A teacher wanting another asks
  // support, who adds a row — storing free text here would recreate exactly the
  // problem this model exists to remove.
  if (normalizedSection && !(await isSeeded('sections', normalizedSection))) {
    return { error: 'unknown_section', section: normalizedSection };
  }

  const shift = typeof shiftCode === 'string' && shiftCode.trim() ? shiftCode.trim() : 'morning';
  if (!(await isSeeded('shifts', shift))) return { error: 'unknown_shift', shift };

  // Idempotent by class identity. Re-adding is a teacher repeating herself, not
  // an error to show her.
  const existingQuery = supabase
    .from('classes')
    .select('id, school_id, grade_code, section, shift_code, session_code, is_active')
    .eq('school_id', schoolId)
    .eq('grade_code', grade.code)
    .eq('session_code', session.code)
    .eq('shift_code', shift)
    .eq('is_active', true);

  const { data: candidates, error: findErr } = await existingQuery;
  if (findErr) {
    logToFile('⚠️ ClassService.createClass: lookup failed', { error: findErr.message });
    return { error: 'lookup_failed' };
  }

  const rows = candidates || [];
  let existing = rows.find((c) => (c.section || null) === normalizedSection);

  // bd-3hvng.7 — a request with no section never forks a grade that already has
  // sectioned classes: with one section it IS that class; with several we cannot
  // guess which, so ask rather than insert a section-less duplicate.
  if (!existing && !normalizedSection) {
    const sectioned = rows.filter((c) => c.section);
    if (sectioned.length === 1) [existing] = sectioned;
    else if (sectioned.length > 1) {
      return { error: 'section_required', sections: sectioned.map((c) => c.section).sort() };
    }
  }

  let classRow = existing;
  let created = false;

  if (!classRow) {
    const { data: inserted, error: insErr } = await supabase
      .from('classes')
      .insert({
        school_id: schoolId,
        grade_code: grade.code,
        section: normalizedSection,
        shift_code: shift,
        session_code: session.code,
        created_by_user_id: teacherUserId,
        is_active: true,
      })
      .select()
      .single();

    if (insErr || !inserted) {
      logToFile('⚠️ ClassService.createClass: insert failed', { error: insErr && insErr.message });
      return { error: 'insert_failed' };
    }
    classRow = inserted;
    created = true;
  }

  const mirrored = await mirrorToRoster({
    classRow,
    teacherUserId,
    gradeOrdinal: grade.ordinal,
    section: normalizedSection,
    shiftCode: shift,
    sessionCode: session.code,
  });

  return { class: classRow, created, mirrored };
}

/**
 * Write or adopt the legacy `student_lists` row for a class.
 * @returns {Promise<boolean>} false when the mirror could not be written — the
 *          class still stands.
 */
async function mirrorToRoster({ classRow, teacherUserId, gradeOrdinal, section, shiftCode, sessionCode }) {
  const className = mirrorLabel(gradeOrdinal, section, shiftCode);

  try {
    const { data: rosters, error: readErr } = await supabase
      .from('student_lists')
      .select('id, user_id, class_name, academic_year, class_id, is_active')
      .eq('user_id', teacherUserId)
      .eq('academic_year', sessionCode)
      .eq('is_active', true);

    if (readErr) {
      logToFile('⚠️ ClassService: mirror lookup failed — class kept, attendance will not see it yet', {
        classId: classRow.id, error: readErr.message,
      });
      return false;
    }

    // Same teacher, same year, same name (case-insensitively) = the row the
    // unique index would collide with. Adopt it, students and all.
    const collision = (rosters || []).find(
      (r) => String(r.class_name || '').toLowerCase() === className.toLowerCase(),
    );

    if (collision) {
      const { error: updErr } = await supabase
        .from('student_lists')
        .update({ class_id: classRow.id, updated_at: new Date().toISOString() })
        .eq('id', collision.id);

      if (updErr) {
        logToFile('⚠️ ClassService: adopting the legacy roster failed', { error: updErr.message });
        return false;
      }
      return true;
    }

    const { error: insErr } = await supabase
      .from('student_lists')
      .insert({
        user_id: teacherUserId,
        class_name: className,
        section,
        academic_year: sessionCode,
        class_id: classRow.id,
        is_active: true,
      })
      .select()
      .single();

    if (insErr) {
      logToFile('⚠️ ClassService: mirror insert failed — class kept', {
        classId: classRow.id, error: insErr.message,
      });
      return false;
    }
    return true;
  } catch (err) {
    logToFile('⚠️ ClassService: mirror threw — class kept', { error: err.message });
    return false;
  }
}

// ---------------------------------------------------------------------------
// assignTeacher
// ---------------------------------------------------------------------------

/**
 * Assign a teacher to a class, with a role and any number of subjects.
 *
 * ONE row per (class, teacher) — the role lives on that row, and the subjects
 * hang off it. A teacher taking Math AND Science who is also the class teacher
 * is one row plus two subject rows, never two rows with an ambiguous flag.
 *
 * @param {object} p
 * @param {string} p.classId
 * @param {string} p.teacherUserId
 * @param {boolean} [p.isClassTeacher=false]  prime-responsible for the class
 * @param {string[]} [p.subjectCodes=[]]      canonical `subjects.code` values
 * @returns {Promise<{assignment?: object, created?: boolean, error?: string}>}
 */
async function assignTeacher({ classId, teacherUserId, isClassTeacher = false, subjectCodes = [] } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  // Validate every subject BEFORE writing anything — all-or-nothing, so a typo
  // in the third code cannot leave the first two assigned.
  const resolved = [];
  for (const code of subjectCodes) {
    const hit = await vocabulary.resolveSubject(code);
    if (!hit || hit !== code) return { error: 'unknown_subject', subject: code };
    resolved.push(hit);
  }

  const { data: assignments, error: readErr } = await supabase
    .from('class_teachers')
    .select('id, class_id, teacher_user_id, is_class_teacher, is_active')
    .eq('class_id', classId)
    .eq('is_active', true);

  if (readErr) {
    logToFile('⚠️ ClassService.assignTeacher: lookup failed', { error: readErr.message });
    return { error: 'lookup_failed' };
  }

  const mine = (assignments || []).find((a) => a.teacher_user_id === teacherUserId);

  // At most one prime-responsible teacher. Caught here so the caller can show a
  // sentence rather than surfacing a 23505 from the partial unique index.
  //
  // A REFUSED ROLE MUST NOT COST HER THE CLASS. This used to return early, which
  // meant a teacher joining a colleague's existing class while ticking "I am the
  // class teacher" got no assignment row at all, lost the subjects she picked, and
  // could not see the class — found on staging by creating the same class twice as
  // two teachers. Now the role is simply declined and the rest proceeds, with
  // `classTeacherTaken` telling the caller what to say.
  let classTeacherTaken = false;
  let wantsRole = Boolean(isClassTeacher);

  if (wantsRole) {
    const other = (assignments || []).find(
      (a) => a.is_class_teacher && a.teacher_user_id !== teacherUserId,
    );
    if (other) {
      classTeacherTaken = true;
      wantsRole = false;
    }
  }

  let assignment = mine;
  let created = false;

  if (!assignment) {
    const { data: inserted, error: insErr } = await supabase
      .from('class_teachers')
      .insert({
        class_id: classId,
        teacher_user_id: teacherUserId,
        is_class_teacher: wantsRole,
        assigned_on: new Date().toISOString().slice(0, 10),
        is_active: true,
      })
      .select()
      .single();

    if (insErr || !inserted) {
      logToFile('⚠️ ClassService.assignTeacher: insert failed', { error: insErr && insErr.message });
      return { error: 'insert_failed' };
    }
    assignment = inserted;
    created = true;
  } else if (wantsRole && !assignment.is_class_teacher) {
    // Promoting an existing subject teacher to prime-responsible.
    const { error: updErr } = await supabase
      .from('class_teachers')
      .update({ is_class_teacher: true, updated_at: new Date().toISOString() })
      .eq('id', assignment.id);
    if (updErr) return { error: 'update_failed' };
    assignment.is_class_teacher = true;
  }

  // ONE TEACHER PER SUBJECT PER CLASS. Read every subject claim on this class, not
  // just this teacher's, so a subject a COLLEAGUE already teaches is declined.
  //
  // Declined, not fatal — the same reasoning as the class-teacher role above: a
  // conflict on one subject must not discard the rest of her request. Note this
  // differs deliberately from `unknown_subject`, which IS all-or-nothing: that is a
  // caller bug, whereas this is a legitimate real-world clash between colleagues.
  const subjectsTaken = [];

  if (resolved.length) {
    const { data: claims, error: subReadErr } = await supabase
      .from('class_teacher_subjects')
      .select('class_teacher_id, subject_code, class_id')
      .eq('class_id', classId);

    if (subReadErr) {
      logToFile('⚠️ ClassService.assignTeacher: subject lookup failed', { error: subReadErr.message });
      return { error: 'lookup_failed' };
    }

    const byTeacher = new Map((assignments || []).map((a) => [a.id, a.teacher_user_id]));
    const mineAlready = new Set();
    const heldByOthers = new Map();

    for (const claim of claims || []) {
      if (claim.class_teacher_id === assignment.id) {
        mineAlready.add(claim.subject_code);
      } else {
        heldByOthers.set(claim.subject_code, byTeacher.get(claim.class_teacher_id) || null);
      }
    }

    const toAdd = [];
    for (const code of resolved) {
      if (heldByOthers.has(code)) {
        subjectsTaken.push({ code, heldBy: heldByOthers.get(code) });
        continue;
      }
      if (!mineAlready.has(code)) toAdd.push(code);
    }

    for (const code of toAdd) {
      const { error: subInsErr } = await supabase
        .from('class_teacher_subjects')
        // class_id is what the unique index spans, so it must be stamped here and
        // not left to the backfill.
        .insert({ class_teacher_id: assignment.id, subject_code: code, class_id: classId })
        .select()
        .single();
      if (subInsErr) {
        logToFile('⚠️ ClassService.assignTeacher: subject insert failed', {
          subject: code, error: subInsErr.message,
        });
        return { error: 'insert_failed' };
      }
    }
  }

  return { assignment, created, classTeacherTaken, subjectsTaken };
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

/**
 * The classes a teacher is assigned to.
 *
 * Fails to an EMPTY LIST rather than an error: an empty "my classes" screen is a
 * recoverable state a teacher can act on, whereas an error screen is a dead end.
 * Contrast with the vocabulary resolver, which fails closed because a wrong
 * grade is worse than no answer.
 *
 * @param {string} teacherUserId
 * @returns {Promise<Array<{classId, schoolId, gradeCode, section, sessionCode, isClassTeacher, subjectCodes}>>}
 */
async function listClassesForTeacher(teacherUserId) {
  if (!teacherUserId) return [];

  const { data: assignments, error: aErr } = await supabase
    .from('class_teachers')
    .select('id, class_id, teacher_user_id, is_class_teacher, is_active')
    .eq('teacher_user_id', teacherUserId)
    .eq('is_active', true);

  if (aErr || !assignments || !assignments.length) {
    if (aErr) logToFile('⚠️ ClassService.listClassesForTeacher: lookup failed', { error: aErr.message });
    return [];
  }

  const classIds = assignments.map((a) => a.class_id);

  const { data: classes, error: cErr } = await supabase
    .from('classes')
    .select('id, school_id, grade_code, section, shift_code, session_code, is_active')
    .in('id', classIds)
    .eq('is_active', true);

  if (cErr || !classes) {
    if (cErr) logToFile('⚠️ ClassService.listClassesForTeacher: class read failed', { error: cErr.message });
    return [];
  }

  const { data: subjectRows } = await supabase
    .from('class_teacher_subjects')
    .select('class_teacher_id, subject_code')
    .in('class_teacher_id', assignments.map((a) => a.id));

  const subjectsByAssignment = new Map();
  for (const row of subjectRows || []) {
    const list = subjectsByAssignment.get(row.class_teacher_id) || [];
    list.push(row.subject_code);
    subjectsByAssignment.set(row.class_teacher_id, list);
  }

  const byId = new Map(classes.map((c) => [c.id, c]));

  return assignments
    .filter((a) => byId.has(a.class_id))
    .map((a) => {
      const cls = byId.get(a.class_id);
      return {
        classId: cls.id,
        schoolId: cls.school_id,
        gradeCode: cls.grade_code,
        section: cls.section || null,
        shiftCode: cls.shift_code || 'morning',
        sessionCode: cls.session_code,
        isClassTeacher: Boolean(a.is_class_teacher),
        subjectCodes: (subjectsByAssignment.get(a.id) || []).sort(),
      };
    });
}

/**
 * Enroll a student into a class. Membership is a ROW with a date range, not a
 * pointer on the student — which is what lets a child be promoted or retained
 * at session rollover without being duplicated.
 *
 * @returns {Promise<{enrollment?: object, created?: boolean, error?: string}>}
 */
async function enrollStudent({ classId, studentId, rollNumber = null, enrolledOn = null } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!studentId) return { error: 'missing_student' };

  const { data: existing, error: readErr } = await supabase
    .from('class_enrollments')
    .select('id, class_id, student_id, is_active')
    .eq('class_id', classId)
    .eq('student_id', studentId)
    .eq('is_active', true);

  if (readErr) {
    logToFile('⚠️ ClassService.enrollStudent: lookup failed', { error: readErr.message });
    return { error: 'lookup_failed' };
  }
  if (existing && existing.length) return { enrollment: existing[0], created: false };

  const { data: inserted, error: insErr } = await supabase
    .from('class_enrollments')
    .insert({
      class_id: classId,
      student_id: studentId,
      roll_number: rollNumber,
      enrolled_on: enrolledOn,
      is_active: true,
    })
    .select()
    .single();

  if (insErr || !inserted) {
    logToFile('⚠️ ClassService.enrollStudent: insert failed', {
      classId, studentId, rollNumber, code: insErr && insErr.code, error: insErr && insErr.message,
    }, 'error');
    // 23505 = the unique index on (class_id, roll) said another child holds this roll. A caller
    // that picked the roll itself can re-read the roster and pick again.
    return { error: 'insert_failed', rollClash: Boolean(insErr && insErr.code === '23505') };
  }
  return { enrollment: inserted, created: true };
}

// ---------------------------------------------------------------------------
// Editing, leaving, removing
//
// A teacher may change HER RELATIONSHIP to a class. She may not change the CLASS.
// Identity — school, grade, section, shift, session — is all a class is, so
// "editing the class" means changing what other teachers' assignments, students'
// enrollments and attendance sessions already point at. That is a school-level
// action with no surface here, deliberately (operator, 2026-08-14).
//
// Nothing below ever hard-deletes a class. Every table referencing classes(id)
// cascades, so a DELETE would take enrollments with it, and the legacy mirror —
// which is where attendance history actually hangs today — would survive with a
// null link as a ghost roster still offered to the teacher. Soft delete also frees
// the identity slot, because the identity index is partial on is_active.
// ---------------------------------------------------------------------------

/** Her active assignment on a class, or null. */
async function findAssignment(classId, teacherUserId) {
  const { data, error } = await supabase
    .from('class_teachers')
    .select('id, class_id, teacher_user_id, is_class_teacher, is_active')
    .eq('class_id', classId)
    .eq('teacher_user_id', teacherUserId)
    .eq('is_active', true);
  if (error) {
    logToFile('⚠️ ClassService: assignment lookup failed', { error: error.message }, 'error');
    return null;
  }
  return (data || [])[0] || null;
}

/** Deactivate the legacy mirror rows for a class — optionally just one teacher's. */
async function deactivateMirrors(classId, teacherUserId = null) {
  let q = supabase
    .from('student_lists')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('class_id', classId);
  if (teacherUserId) q = q.eq('user_id', teacherUserId);
  const { error } = await q;
  if (error) {
    logToFile('⚠️ ClassService: could not deactivate the legacy mirror', { classId, error: error.message }, 'error');
    return false;
  }
  return true;
}

/**
 * Change what a teacher teaches on a class, and whether she is its class teacher.
 *
 * `subjectCodes`, when given, is the COMPLETE set she teaches — subjects missing
 * from it are removed, which is what frees them for a colleague. Omit it to leave
 * her subjects alone. Likewise omit `isClassTeacher` to leave the role alone;
 * `false` releases it.
 *
 * Any identity fields passed in are IGNORED. See the note above.
 *
 * @returns {Promise<{assignment?, subjectsTaken?, classTeacherTaken?, error?}>}
 */
async function updateAssignment({ classId, teacherUserId, subjectCodes, isClassTeacher } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const assignment = await findAssignment(classId, teacherUserId);
  if (!assignment) return { error: 'not_assigned' };

  const { data: peers, error: peerErr } = await supabase
    .from('class_teachers')
    .select('id, teacher_user_id, is_class_teacher, is_active')
    .eq('class_id', classId)
    .eq('is_active', true);
  if (peerErr) return { error: 'lookup_failed' };

  // ---- the role ----
  let classTeacherTaken = false;
  if (isClassTeacher === true && !assignment.is_class_teacher) {
    const holder = (peers || []).find((p) => p.is_class_teacher && p.teacher_user_id !== teacherUserId);
    if (holder) {
      classTeacherTaken = true;
    } else {
      const { error } = await supabase
        .from('class_teachers')
        .update({ is_class_teacher: true, updated_at: new Date().toISOString() })
        .eq('id', assignment.id);
      if (error) return { error: 'update_failed' };
      assignment.is_class_teacher = true;
    }
  } else if (isClassTeacher === false && assignment.is_class_teacher) {
    const { error } = await supabase
      .from('class_teachers')
      .update({ is_class_teacher: false, updated_at: new Date().toISOString() })
      .eq('id', assignment.id);
    if (error) return { error: 'update_failed' };
    assignment.is_class_teacher = false;
  }

  // ---- the subjects ----
  const subjectsTaken = [];
  if (Array.isArray(subjectCodes)) {
    const resolved = [];
    for (const code of subjectCodes) {
      const hit = await vocabulary.resolveSubject(code);
      if (!hit || hit !== code) return { error: 'unknown_subject', subject: code };
      resolved.push(hit);
    }

    const { data: claims, error: claimErr } = await supabase
      .from('class_teacher_subjects')
      .select('class_teacher_id, subject_code, class_id')
      .eq('class_id', classId);
    if (claimErr) return { error: 'lookup_failed' };

    const byTeacher = new Map((peers || []).map((p) => [p.id, p.teacher_user_id]));
    const mine = new Set();
    const others = new Map();
    for (const c of claims || []) {
      if (c.class_teacher_id === assignment.id) mine.add(c.subject_code);
      else others.set(c.subject_code, byTeacher.get(c.class_teacher_id) || null);
    }

    const want = new Set();
    for (const code of resolved) {
      if (others.has(code) && !mine.has(code)) {
        subjectsTaken.push({ code, heldBy: others.get(code) });
        continue;
      }
      want.add(code);
    }

    // Removals FIRST: dropping a subject is what unlocks it, and the documented
    // consequence of (class, subject) uniqueness is that a row left behind keeps
    // the subject bound to a teacher who no longer teaches it.
    for (const code of mine) {
      if (want.has(code)) continue;
      const { error } = await supabase
        .from('class_teacher_subjects')
        .delete()
        .eq('class_teacher_id', assignment.id)
        .eq('subject_code', code);
      if (error) return { error: 'update_failed' };
    }

    for (const code of want) {
      if (mine.has(code)) continue;
      const { error } = await supabase
        .from('class_teacher_subjects')
        .insert({ class_teacher_id: assignment.id, subject_code: code, class_id: classId })
        .select()
        .single();
      if (error) return { error: 'update_failed' };
    }
  }

  return { assignment, subjectsTaken, classTeacherTaken };
}

/**
 * Remove a teacher from a class. The class survives for everyone else.
 *
 * Her subject rows are DELETED rather than left inert, so a colleague can pick those
 * subjects up. Her mirror row is deactivated so attendance stops offering the class.
 *
 * @returns {Promise<{left: boolean, error?: string}>} left:false when she was not on it.
 */
async function leaveClass({ classId, teacherUserId } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const assignment = await findAssignment(classId, teacherUserId);
  if (!assignment) return { left: false };

  const { error: subErr } = await supabase
    .from('class_teacher_subjects')
    .delete()
    .eq('class_teacher_id', assignment.id);
  if (subErr) {
    logToFile('⚠️ ClassService.leaveClass: could not free her subjects', { error: subErr.message }, 'error');
    return { error: 'update_failed' };
  }

  const { error: aErr } = await supabase
    .from('class_teachers')
    .update({
      is_active: false,
      ended_on: new Date().toISOString().slice(0, 10),
      is_class_teacher: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', assignment.id);
  if (aErr) return { error: 'update_failed' };

  await deactivateMirrors(classId, teacherUserId);
  return { left: true };
}

/**
 * Retire a class — soft, and only when it is hers alone and nobody is enrolled.
 *
 * Refuses with a NAMED reason so the caller can offer "leave" instead:
 *   not_assigned    she is not on this class
 *   other_teachers  someone else still teaches it; retiring it would remove theirs
 *   has_students    enrollments exist, and a hard delete would cascade them away
 *
 * @returns {Promise<{deactivated?: boolean, error?: string, count?: number}>}
 */
async function deactivateClass({ classId, teacherUserId } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const assignment = await findAssignment(classId, teacherUserId);
  if (!assignment) return { error: 'not_assigned' };

  const { data: peers, error: peerErr } = await supabase
    .from('class_teachers')
    .select('id, teacher_user_id, is_active')
    .eq('class_id', classId)
    .eq('is_active', true);
  if (peerErr) return { error: 'lookup_failed' };

  const others = (peers || []).filter((p) => p.teacher_user_id !== teacherUserId);
  if (others.length) return { error: 'other_teachers', count: others.length };

  const { data: enrolled, error: enrErr } = await supabase
    .from('class_enrollments')
    .select('id')
    .eq('class_id', classId)
    .eq('is_active', true);
  if (enrErr) return { error: 'lookup_failed' };
  if ((enrolled || []).length) return { error: 'has_students', count: enrolled.length };

  const { error: clsErr } = await supabase
    .from('classes')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('id', classId);
  if (clsErr) return { error: 'update_failed' };

  // Her assignment goes with it, and her subjects are freed — if this class is ever
  // recreated it starts clean rather than inheriting a stale claim.
  await supabase.from('class_teacher_subjects').delete().eq('class_id', classId);
  await supabase
    .from('class_teachers')
    .update({ is_active: false, ended_on: new Date().toISOString().slice(0, 10) })
    .eq('class_id', classId);
  await deactivateMirrors(classId);

  return { deactivated: true };
}

/**
 * Take a class off her list — the teacher app's ONE "Remove class" action, which picks
 * the half above that fits:
 *
 *   hers alone, nobody enrolled  → retired (deactivateClass): she added it by mistake
 *   a colleague on it, or pupils → she leaves (leaveClass): the class, its roster and its
 *                                  attendance history stand, and adding the same class
 *                                  again re-joins it, roster and all
 *
 * Idempotent: a class she is not on is `{ removed: false }`, not an error — a second tap
 * or a stale page must not tell her something went wrong.
 *
 * @returns {Promise<{removed?: boolean, how?: 'retired'|'left', error?: string}>}
 */
async function removeClassForTeacher({ classId, teacherUserId } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const retired = await deactivateClass({ classId, teacherUserId });
  if (retired.deactivated) return { removed: true, how: 'retired' };
  if (retired.error === 'not_assigned') return { removed: false };
  if (retired.error !== 'other_teachers' && retired.error !== 'has_students') return { error: retired.error };

  const left = await leaveClass({ classId, teacherUserId });
  if (left.error) return { error: left.error };
  return left.left ? { removed: true, how: 'left' } : { removed: false };
}

// ---------------------------------------------------------------------------
// The roster
//
// Students belong to the CLASS, so every teacher assigned to it sees the same
// children. That is the payoff of enrollment-as-a-row, and the reason a removal
// must be SOFT: a hard delete would remove the child for every teacher at once and
// orphan the attendance records that reference her. `left_on` and `outcome` exist
// for exactly this.
//
// ONE KNOWN LIMIT, deliberate. The legacy mirror is per-teacher and
// `students.list_id` is a single FK, so a shared roster cannot be mirrored into
// every teacher's legacy list. A new child is attached to the list of the teacher
// who added her, which preserves exactly today's attendance behaviour for that
// teacher. Colleagues see the child in the class roster but not yet in their own
// legacy attendance — that closes when attendance moves onto class_id.
// ---------------------------------------------------------------------------

/**
 * The children currently enrolled in a class.
 *
 * Returns [] for a teacher who is not assigned to the class — a roster is not
 * public, and an empty list is a state the caller can render, unlike an error.
 */
async function listStudents({ classId, teacherUserId } = {}) {
  if (!classId || !teacherUserId) return [];
  if (!(await findAssignment(classId, teacherUserId))) return [];

  const { data: enrollments, error } = await supabase
    .from('class_enrollments')
    .select('id, student_id, roll_number, enrolled_on, is_active')
    .eq('class_id', classId)
    .eq('is_active', true);

  if (error || !enrollments || !enrollments.length) {
    if (error) logToFile('⚠️ ClassService.listStudents: lookup failed', { error: error.message }, 'error');
    return [];
  }

  const { data: kids, error: kidErr } = await supabase
    .from('students')
    .select('id, student_name, father_name, roll_number, is_active')
    .in('id', enrollments.map((e) => e.student_id));

  if (kidErr || !kids) {
    logToFile('⚠️ ClassService.listStudents: student read failed', { error: kidErr && kidErr.message }, 'error');
    return [];
  }

  const byId = new Map(kids.map((k) => [k.id, k]));
  return enrollments
    .filter((e) => byId.has(e.student_id))
    .map((e) => {
      const kid = byId.get(e.student_id);
      return {
        studentId: kid.id,
        studentName: kid.student_name,
        fatherName: kid.father_name || null,
        rollNumber: e.roll_number != null ? e.roll_number : (kid.roll_number != null ? kid.roll_number : null),
        enrolledOn: e.enrolled_on || null,
      };
    })
    .sort((a, b) => {
      if (a.rollNumber != null && b.rollNumber != null) return a.rollNumber - b.rollNumber;
      if (a.rollNumber != null) return -1;
      if (b.rollNumber != null) return 1;
      return String(a.studentName).localeCompare(String(b.studentName));
    });
}

/** The teacher's legacy list for this class (the mirror attendance reads), or null. */
async function mirrorListId(classId, teacherUserId) {
  const { data: mirrors } = await supabase
    .from('student_lists')
    .select('id, user_id, class_id, is_active')
    .eq('class_id', classId)
    .eq('user_id', teacherUserId)
    .eq('is_active', true);
  return (mirrors || [])[0] ? mirrors[0].id : null;
}

/**
 * Enrol a child who ALREADY has a `students` row (a child who typed their name on a
 * web quiz the class list did not have) — addStudent without the insert: the
 * enrolment, then the attachment to the teacher's legacy list when the row has none.
 *
 * The child gets the class's next free list number (highest + 1), on the enrolment and
 * on the students row when it has none: a child with no number cannot answer the next
 * quiz's "list number" question and shows on the register with a blank. Picking the
 * number is a read-then-insert, so it takes the same per-class lock and the same
 * roll-clash retry as a pasted list (enrolAtNextRoll). A child already on the class
 * keeps the enrolment and number they have.
 *
 * @returns {Promise<{enrollment?, created?, listId?, rollNumber?, error?}>}
 */
async function enrollExistingStudent({ classId, teacherUserId, studentId } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };
  if (!studentId) return { error: 'missing_student' };
  if (!(await findAssignment(classId, teacherUserId))) return { error: 'not_assigned' };
  const enrolled = await withClassLock(classId, () => enrolAtNextRoll({
    classId, teacherUserId, studentId, enrolledOn: new Date().toISOString().slice(0, 10),
  }));
  if (enrolled.error) return { error: enrolled.error, rollClash: Boolean(enrolled.rollClash) };
  const rollNumber = enrolled.enrollment && enrolled.enrollment.roll_number != null ? enrolled.enrollment.roll_number : null;
  if (enrolled.created && rollNumber != null) {
    // The students row's own number, which the legacy list and older readers use. Only a row
    // without one: a number the child already carries elsewhere is not overwritten.
    const { error } = await supabase.from('students').update({ roll_number: rollNumber }).eq('id', studentId).is('roll_number', null);
    if (error) logToFile('⚠️ ClassService.enrollExistingStudent: list number not copied to the student row', { studentId, error: error.message });
  }
  const listId = await mirrorListId(classId, teacherUserId);
  if (listId) {
    const { error } = await supabase.from('students').update({ list_id: listId }).eq('id', studentId).is('list_id', null);
    if (error) logToFile('⚠️ ClassService.enrollExistingStudent: list attach failed', { studentId, error: error.message });
  }
  return { enrollment: enrolled.enrollment, created: enrolled.created, listId, rollNumber };
}

// "Add to class" (one child): its own retry budget, so it never depends on the paste path's constants.
const ENROL_RETRIES = 5;

/**
 * enrollStudent at the class's next free list number: highest in use + 1, and on a roll clash
 * (another writer took it — the partial unique index is the arbiter) a re-read and the next
 * number, up to ENROL_RETRIES times. A child already enrolled comes back as they are.
 */
async function enrolAtNextRoll({ classId, teacherUserId, studentId, enrolledOn }) {
  let nextRoll = (await readRoster({ classId, teacherUserId })).maxRoll;
  let res = null;
  for (let attempt = 0; attempt <= ENROL_RETRIES; attempt += 1) {
    nextRoll += 1;
    // eslint-disable-next-line no-await-in-loop
    res = await enrollStudent({ classId, studentId, rollNumber: nextRoll, enrolledOn });
    if (!res.error || !res.rollClash) break;
    // eslint-disable-next-line no-await-in-loop
    const fresh = await readRoster({ classId, teacherUserId });
    nextRoll = Math.max(nextRoll, fresh.maxRoll);
  }
  return res;
}

/**
 * Add a child to a class: one `students` row, one enrollment, and an attachment to
 * the adding teacher's legacy list (see the limit noted above).
 *
 * @returns {Promise<{student?, enrollment?, error?}>}
 */
async function addStudent({
  classId, teacherUserId, studentName, fatherName = null, rollNumber = null,
} = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };

  const name = typeof studentName === 'string' ? studentName.trim() : '';
  if (!name) return { error: 'missing_name' };

  if (!(await findAssignment(classId, teacherUserId))) return { error: 'not_assigned' };

  // Her legacy list for this class, so attendance keeps working for her.
  const listId = await mirrorListId(classId, teacherUserId);

  const student = await writeStudentRow({ name, fatherName, rollNumber, listId });
  if (!student) return { error: 'insert_failed' };

  const enrolled = await enrollStudent({
    classId,
    studentId: student.id,
    rollNumber,
    enrolledOn: new Date().toISOString().slice(0, 10),
  });

  if (enrolled.error) {
    logToFile('⚠️ ClassService.addStudent: enrolled failed after the student row was written', {
      studentId: student.id, error: enrolled.error,
    }, 'error');
    await takeBackStudentRow(student.id);
    return { error: enrolled.error, rollClash: Boolean(enrolled.rollClash) };
  }

  return { student, enrollment: enrolled.enrollment };
}

/** One new `students` row, or null (logged). */
async function writeStudentRow({ name, fatherName = null, rollNumber = null, listId = null }) {
  const { data: student, error: insErr } = await supabase
    .from('students')
    .insert({
      student_name: name,
      father_name: fatherName || null,
      roll_number: rollNumber,
      list_id: listId,
      is_active: true,
    })
    .select()
    .single();

  if (insErr || !student) {
    logToFile('⚠️ ClassService.addStudent: insert failed', { error: insErr && insErr.message }, 'error');
    return null;
  }
  return student;
}

/**
 * Take a students row that never got its enrolment back out of service. An ACTIVE student with
 * no enrolment is a same-name twin on the teacher's legacy list. Soft-deactivate (never DELETE:
 * row history hangs off students).
 */
async function takeBackStudentRow(studentId) {
  const { error: undoErr } = await supabase
    .from('students')
    .update({ is_active: false, updated_at: new Date().toISOString() })
    .eq('id', studentId);
  if (undoErr) {
    logToFile('⚠️ ClassService.addStudent: could not take back the student row', {
      studentId, error: undoErr.message,
    }, 'error');
  }
}

/**
 * Take a child off a class roster — SOFTLY.
 *
 * Closes the enrollment (`left_on`, `outcome`) and leaves both the child and the
 * history intact. Any teacher on the class may do it, because the roster is the
 * class's, not hers.
 *
 * The default outcome is `roster_correction`, and that is the whole point: no
 * surface that calls this asks a teacher WHY. It used to default to 'left', which
 * asserts a child left school — 865 rows on NIETE prod said so on 2026-09-08 and
 * not one of them came from anybody saying it. 'roster_correction' claims only what
 * is certainly true: a person took her off this roster and no reason was recorded.
 * A caller that genuinely knows (a promotion sweep, a real leaver flow) passes its
 * own value and this default never applies.
 *
 * @returns {Promise<{removed: boolean, error?: string}>}
 */
async function removeStudent({
  classId, teacherUserId, studentId, outcome = 'roster_correction',
} = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };
  if (!studentId) return { error: 'missing_student' };

  if (!(await findAssignment(classId, teacherUserId))) return { error: 'not_assigned' };

  const { data: rows, error: readErr } = await supabase
    .from('class_enrollments')
    .select('id, class_id, student_id, is_active')
    .eq('class_id', classId)
    .eq('student_id', studentId)
    .eq('is_active', true);

  if (readErr) return { error: 'lookup_failed' };
  if (!rows || !rows.length) return { removed: false };

  const { error: updErr } = await supabase
    .from('class_enrollments')
    .update({
      is_active: false,
      left_on: new Date().toISOString().slice(0, 10),
      outcome,
      updated_at: new Date().toISOString(),
    })
    .eq('id', rows[0].id);

  if (updErr) return { error: 'update_failed' };
  return { removed: true };
}

/** The longest name a child may be given by hand (bd-mx822w); a register line, not a paragraph. */
const MAX_NAME_LENGTH = 100;

/**
 * Fix a child's name from the class page (bd-mx822w). Only `students.student_name` changes: the
 * child, the enrolment and its roll number stay as they are, so attendance history still points at her.
 *
 * Any teacher on the class may do it (the roster is the class's, as removeStudent), and only for a
 * child ACTIVELY enrolled in this class: a student id from another class, or one already taken off,
 * is refused rather than renamed.
 *
 * @returns {Promise<{renamed?: true, studentName?: string, error?: string}>}
 *   error: missing_class | missing_teacher | missing_student | missing_name | name_too_long |
 *          not_assigned | not_enrolled | lookup_failed | update_failed
 */
async function renameStudent({ classId, teacherUserId, studentId, name } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };
  if (!studentId) return { error: 'missing_student' };
  const studentName = typeof name === 'string' ? name.trim() : '';
  if (!studentName) return { error: 'missing_name' };
  if (studentName.length > MAX_NAME_LENGTH) return { error: 'name_too_long' };

  if (!(await findAssignment(classId, teacherUserId))) return { error: 'not_assigned' };

  const { data: rows, error: readErr } = await supabase
    .from('class_enrollments')
    .select('id')
    .eq('class_id', classId)
    .eq('student_id', studentId)
    .eq('is_active', true);
  if (readErr) return { error: 'lookup_failed' };
  if (!rows || !rows.length) return { error: 'not_enrolled' };

  const { error: updErr } = await supabase
    .from('students')
    .update({ student_name: studentName })
    .eq('id', studentId);
  if (updErr) {
    logToFile('⚠️ ClassService.renameStudent: write failed', { classId, studentId, error: updErr.message }, 'error');
    return { error: 'update_failed' };
  }
  return { renamed: true, studentName };
}

/**
 * The most a single paste may add. Carried over from the attendance flow, where a
 * mis-paste — a whole school, a copied spreadsheet column — could otherwise write
 * thousands of rows. The caller is told what was dropped rather than left guessing.
 */
const MAX_PASTE = 300;

/**
 * Add a whole class from one pasted block.
 *
 * The attendance flow's own source records why this shape matters: the version it
 * replaced added one student per screen round-trip, "which is why no class was ever
 * finished on this deployment". A register is pasted.
 *
 * Parsing is StudentListService.parseStudentText — it already handles what teachers
 * actually paste ("Name, Father", "Name s/o Father", numbered and bulleted lines) and
 * returns the two columns we store. It has no dedupe and no cap, so those two guards
 * are applied here; attendance's parser has them but drops father names. Reusing one
 * parser and carrying the other's guards beats writing a third.
 *
 * `names` (an array) is the portal's add-students screen: one row per child, so each name is
 * taken exactly as typed — nothing is parsed out of it, a comma stays in the name. Blank rows
 * are skipped. The roll numbers, dedupe, cap and lock are the paste's own.
 *
 * @returns {Promise<{added, duplicates, dropped, students?, error?, notAdded?}>}
 *   `notAdded` (with `error`) is how many of the paste did not land, for the teacher's screen.
 */
async function addStudents({ classId, teacherUserId, rawText, names } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };
  if (!(await findAssignment(classId, teacherUserId))) return { error: 'not_assigned' };

  let parsed;
  if (Array.isArray(names)) {
    parsed = names
      .map((n) => (typeof n === 'string' ? n.trim() : ''))
      .filter(Boolean)
      .map((studentName) => ({ studentName, fatherName: null }));
  } else {
    // Required lazily: student-list.service is a heavier legacy module and this keeps
    // the classes services loadable without it.
    const StudentListService = require('../student-list.service');
    parsed = StudentListService.parseStudentText(typeof rawText === 'string' ? rawText : '');
  }
  if (!parsed.length) return { error: 'no_names' };

  // bd-ehz254.60: a "name" longer than a register line (often a whole list typed on one line) cannot be
  // stored (students.student_name is varchar(200)) and used to fail as insert_failed, which the portal
  // shows as "try again". Refuse the save before writing anything, so she fixes that line and re-saves.
  const tooLong = parsed.filter((r) => String(r.studentName).trim().length > MAX_NAME_LENGTH).length;
  if (tooLong) return { error: 'name_too_long', tooLong };

  // A paste submitted twice is two callers on one class. Serialise them inside this process so the
  // common case (same replica) never contends; the roll clash handling below covers replicas.
  return withClassLock(classId, () => addParsedStudents({ classId, teacherUserId, parsed }));
}

/** Per-class queue: one bulk add at a time per process. */
const classLocks = new Map();
function withClassLock(classId, fn) {
  const prev = classLocks.get(classId) || Promise.resolve();
  const run = prev.then(fn, fn);
  const tail = run.catch(() => {});
  classLocks.set(classId, tail);
  tail.then(() => { if (classLocks.get(classId) === tail) classLocks.delete(classId); });
  return run;
}

/** One re-read of who is on the class: the names taken and the highest roll in use. */
async function readRoster({ classId, teacherUserId }) {
  const onRoster = await listStudents({ classId, teacherUserId });
  return {
    seen: new Set(onRoster.map((s) => String(s.studentName).trim().toLowerCase())),
    maxRoll: onRoster.reduce((m, s) => Math.max(m, s.rollNumber || 0), 0),
  };
}

/**
 * Roll clashes. A roll (list no.) is the child's register position: identity asks children for
 * it, and a gap reads as a missing child. So a clash is retried GAP-FREE first: wait a short
 * random jitter, re-read the class, and take max + 1 again. The writer we clashed with is usually
 * still going (a longer paste on another replica), and the jitter lets it get ahead or finish.
 * Only after JITTER_RETRIES for a child, or once the paste has waited JITTER_BUDGET_MS in total,
 * does a child jump past it (max + 2, + 4, + 8 ...), so a paste never fails on contention alone.
 * The unique index (class_id, roll) is the arbiter throughout; nothing is ever renumbered.
 *
 * The total cap exists because /class adds run inside a WhatsApp Flow data_exchange, which Meta
 * times out at about 10 s: 20 x 300 ms (6 s) of waiting would not fit beside the writes.
 * Worst case added wait for a whole paste: JITTER_BUDGET_MS = 3 s.
 */
const JITTER_RETRIES = 20;
const JITTER_BUDGET_MS = 3000;
const LEAP_RETRIES = 5;
const JITTER_MIN_MS = 50;
const JITTER_MAX_MS = 300;

/** How far past the class's highest roll a child jumps on its `n`-th last-resort retry: 2, 4, 8 ... */
function rollLeap(n) {
  return 2 ** n;
}

/**
 * Time seam, so tests can run the jittered path without waiting. Production never touches it.
 * Tests replace `sleep` (and may replace `random`) on the exported `_timing` object.
 */
const timing = {
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  random: () => Math.random(),
};
function jitterMs() {
  return Math.round(JITTER_MIN_MS + timing.random() * (JITTER_MAX_MS - JITTER_MIN_MS));
}

async function addParsedStudents({ classId, teacherUserId, parsed }) {
  // Who is already on the roster, so a re-paste is not a duplicate.
  const roster = await readRoster({ classId, teacherUserId });
  const seen = new Set(roster.seen);   // grows with this paste's own names, for the within-paste dedupe
  let nextRoll = roster.maxRoll;

  let duplicates = 0;
  const wanted = [];
  for (const row of parsed) {
    const key = String(row.studentName).trim().toLowerCase();
    if (!key) continue;
    if (seen.has(key)) { duplicates += 1; continue; }   // keeps the first spelling
    seen.add(key);
    wanted.push(row);
  }

  const dropped = Math.max(0, wanted.length - MAX_PASTE);
  const toAdd = wanted.slice(0, MAX_PASTE);

  // Her legacy list for this class, so attendance keeps working for her.
  const listId = await mirrorListId(classId, teacherUserId);
  const enrolledOn = new Date().toISOString().slice(0, 10);

  // Names on the class as of the LAST read. It starts as the roster we began with and is replaced
  // after every clash, so a child another writer has since added is skipped, not added twice.
  let taken = roster.seen;
  let skippedHere = 0;   // duplicates found while adding, so the not-added count excludes them
  let sleptMs = 0;       // jitter waited by this whole paste, capped at JITTER_BUDGET_MS
  const students = [];
  for (const row of toAdd) {
    const key = String(row.studentName).trim().toLowerCase();
    if (taken.has(key)) { duplicates += 1; skippedHere += 1; continue; }

    nextRoll += 1;
    // ONE students row per child, whatever happens to its roll. A clash re-tries only the
    // enrolment, so a lost race no longer leaves a taken-back row behind per attempt.
    // eslint-disable-next-line no-await-in-loop
    const student = await writeStudentRow({
      name: String(row.studentName).trim(), fatherName: row.fatherName || null, rollNumber: nextRoll, listId,
    });
    let enrolled = student ? null : { error: 'insert_failed' };
    let skipped = false;
    for (let jitters = 0, leaps = 0; student; ) {
      // eslint-disable-next-line no-await-in-loop
      enrolled = await enrollStudent({ classId, studentId: student.id, rollNumber: nextRoll, enrolledOn });
      if (!enrolled.error || !enrolled.rollClash || leaps >= LEAP_RETRIES) break;
      // Another writer (a second submit, another replica) took this roll. The unique index is the
      // arbiter. Gap-free while the budgets last: wait a little, re-read, take max + 1. After that,
      // leap. Either way the child may be on the class now (skip, it is theirs).
      const gapFree = jitters < JITTER_RETRIES && sleptMs < JITTER_BUDGET_MS;
      if (gapFree) {
        jitters += 1;
        const ms = Math.min(jitterMs(), JITTER_BUDGET_MS - sleptMs);
        sleptMs += ms;
        // eslint-disable-next-line no-await-in-loop
        await timing.sleep(ms);
      } else {
        leaps += 1;
        if (leaps === 1) {
          logToFile('⚠️ ClassService.addStudents: jittered roll retries exhausted, leaping', {
            classId, jitters, sleptMs,
          });
        }
      }
      // eslint-disable-next-line no-await-in-loop
      const fresh = await readRoster({ classId, teacherUserId });
      taken = fresh.seen;
      if (fresh.seen.has(key)) { skipped = true; break; }
      nextRoll = gapFree ? fresh.maxRoll + 1 : Math.max(nextRoll, fresh.maxRoll) + rollLeap(leaps);
    }

    if (student && (skipped || enrolled.error)) {
      // eslint-disable-next-line no-await-in-loop
      await takeBackStudentRow(student.id);
    }
    if (skipped) { duplicates += 1; skippedHere += 1; continue; }
    if (enrolled.error) {
      const notAdded = toAdd.length - students.length - skippedHere;
      logToFile('⚠️ ClassService.addStudents: stopped part-way', {
        classId, added: students.length, notAdded, error: enrolled.error, rollClash: Boolean(enrolled.rollClash),
      }, 'error');
      // Report what DID land and what did not, rather than pretending none of it did — the
      // teacher needs to know what to re-paste.
      return { error: enrolled.error, added: students.length, notAdded, duplicates, dropped, students };
    }
    if (student.roll_number !== nextRoll) {
      // The enrolment holds the roll it won; keep the students row's copy in step.
      // eslint-disable-next-line no-await-in-loop
      const { error: rollErr } = await supabase
        .from('students')
        .update({ roll_number: nextRoll, updated_at: new Date().toISOString() })
        .eq('id', student.id);
      if (rollErr) {
        logToFile('⚠️ ClassService.addStudents: roll copy not updated', { studentId: student.id, error: rollErr.message });
      } else {
        student.roll_number = nextRoll;
      }
    }
    students.push(student);
  }

  return { added: students.length, duplicates, dropped, students };
}


// ---------------------------------------------------------------------------
// importRoster — a whole class, scanned off a register by someone who is not
// the class teacher
// ---------------------------------------------------------------------------

/**
 * Write a scanned register into the classes model, as ONE class with ONE roster.
 *
 * This is /roster's only write path. It exists because the first version of that
 * feature wrote `classes`, `students` and `class_enrollments` itself, making it the
 * fourth independent writer of this model — and it skipped the legacy `student_lists`
 * mirror, which is the thing that decides whether attendance can see a child.
 * Measured on a real save: 16 children correctly enrolled, `list_id` null on every
 * one, and the teacher who teaches that class saw an empty roster. The coach's work
 * was invisible to the only person who needed it.
 *
 * WHOSE LIST. The mirror is per-teacher and `students.list_id` is a single FK, so a
 * roster can live in exactly one person's legacy list. It goes to the class teacher
 * the coach named, because she is the one who will mark the attendance. With no
 * teacher named it falls back to the coach: the class and the children are still
 * written and nothing is lost, they are simply not in anyone's attendance yet.
 *
 * IDEMPOTENT AND SERIALIZED — IN THE DATABASE, NOT HERE. The first live day
 * (2026-08-31) proved the JS version wrong: the save took 25-38s (2N sequential
 * round-trips), coaches pressed Save again, both passes read the class before
 * either had committed, and 460 children were written twice. The student write
 * is now ONE call to roster_import_students() (bot/database/migrations/), which
 * takes a per-class advisory lock, refuses to apply the same runId twice, and
 * does the whole insert as two bulk statements inside one transaction. A re-scan
 * of the same page is still deduped there — on roll where the register gave one,
 * on name where it did not.
 *
 * @param {object} p
 * @param {string} p.runId  minted at PHOTOS, stable across every Save press of
 *                          one scan — the idempotency key. Required.
 * @param {Array<{roll_number: string|null, student_name: string,
 *                father_name?: string|null, parent_phone?: string|null}>} p.students
 * @returns {Promise<{classId?, added?, skipped?, replay?, mirrored?, classTeacherAssigned?, error?}>}
 */
async function importRoster({
  runId, schoolId, gradeCode, section, shiftCode = 'morning', sessionCode,
  classTeacherUserId = null, createdByUserId, students = [],
} = {}) {
  if (!createdByUserId) return { error: 'missing_teacher' };
  // No run id, no write: an unidentifiable save cannot be made idempotent, and
  // a non-idempotent save is exactly the P0 this function exists to end.
  if (!runId) return { error: 'missing_run' };

  const incoming = (students || [])
    .map((s) => ({
      roll_number: s.roll_number === null || s.roll_number === undefined || s.roll_number === ''
        ? null : String(s.roll_number).trim(),
      student_name: String(s.student_name || '').trim(),
      father_name: (s.father_name && String(s.father_name).trim()) || null,
      parent_phone: (s.parent_phone && String(s.parent_phone).trim()) || null,
      admission_no: (s.admission_no && String(s.admission_no).trim()) || null,
      date_of_birth: (s.date_of_birth && String(s.date_of_birth).trim()) || null,
    }))
    .filter((s) => s.student_name);

  // Refuse BEFORE creating the class. An empty scan that leaves an empty class
  // behind is worse than no scan: the next run adopts it and looks successful.
  if (!incoming.length) return { error: 'no_students' };

  // The mirror owner. Named teacher first — see WHOSE LIST above.
  const mirrorOwner = classTeacherUserId || createdByUserId;

  const made = await createClass({
    schoolId, gradeCode, section, shiftCode, sessionCode, teacherUserId: mirrorOwner,
  });
  if (made.error) return { error: made.error, section: made.section, shift: made.shift };
  const classId = made.class.id;

  let classTeacherAssigned = false;
  if (classTeacherUserId) {
    const assigned = await assignTeacher({
      classId, teacherUserId: classTeacherUserId, isClassTeacher: true,
    });
    // A refused role must not cost the roster — same rule assignTeacher itself
    // follows. The class and the children matter more than the flag.
    classTeacherAssigned = !assigned.error;
    if (assigned.error) {
      logToFile('⚠️ ClassService.importRoster: teacher not assigned — roster kept', {
        classId, error: assigned.error,
      });
    }
  }

  // The mirror row createClass just wrote or adopted, so every child lands in it.
  const { data: mirrors } = await supabase
    .from('student_lists')
    .select('id, user_id, class_id, is_active')
    .eq('class_id', classId)
    .eq('user_id', mirrorOwner)
    .eq('is_active', true);
  const listId = (mirrors || [])[0] ? mirrors[0].id : null;

  // The student write itself: one call, one transaction, serialized per class,
  // idempotent per run. All the dedupe lives in the function (see the migration).
  const { data: result, error: rpcErr } = await supabase.rpc('roster_import_students', {
    p_class_id: classId,
    p_list_id: listId,
    p_run_id: runId,
    p_enrolled_by: createdByUserId,
    p_students: incoming,
    // Recognition scope: an incoming admission number is matched against active
    // children of THIS school, so a re-scan next term finds the same child.
    p_school_id: schoolId || null,
  });

  if (rpcErr) {
    // 55P03 = lock_not_available: another save of THIS class is mid-flight.
    // Not a failure — someone is doing the work; the coach gets honest copy.
    const locked = rpcErr.code === '55P03' || /lock timeout/i.test(rpcErr.message || '');
    logToFile('⚠️ ClassService.importRoster: bulk write refused', {
      classId, runId, code: rpcErr.code, error: rpcErr.message, locked,
    }, 'error');
    return {
      classId, added: 0, skipped: 0, mirrored: made.mirrored, classTeacherAssigned,
      error: locked ? 'save_in_progress' : 'insert_failed',
    };
  }

  const out = result || {};
  return {
    classId,
    added: Number(out.added) || 0,
    skipped: Number(out.skipped) || 0,
    replay: out.replay === true,
    created: made.created,
    mirrored: made.mirrored, mirrorOwnerUserId: mirrorOwner, classTeacherAssigned,
  };
}


// ---------------------------------------------------------------------------
// applyRosterEdits — a coach corrects a saved roster (the edit half of the
// one-writer rule)
// ---------------------------------------------------------------------------

/**
 * Apply a reconciled edit diff to one class's roster, as ONE database call.
 * Same guarantees as importRoster and the same per-class lock, so an edit and
 * an import can never interleave on one class. See roster_apply_edits.sql.
 *
 * @param {object} p
 * @param {string} p.runId  minted when the editor opened — the idempotency key
 * @returns {Promise<{updated?, moved?, added?, removed?, replay?, error?}>}
 */
async function applyRosterEdits({
  classId, runId, editedByUserId,
  updates = [], moves = [], adds = [], removes = [],
} = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!editedByUserId) return { error: 'missing_teacher' };
  if (!runId) return { error: 'missing_run' };

  const { data: result, error: rpcErr } = await supabase.rpc('roster_apply_edits', {
    p_class_id: classId,
    p_run_id: runId,
    p_edited_by: editedByUserId,
    p_updates: updates,
    p_moves: moves,
    p_adds: adds,
    p_removes: removes,
  });

  if (rpcErr) {
    const locked = rpcErr.code === '55P03' || /lock timeout/i.test(rpcErr.message || '');
    logToFile('⚠️ ClassService.applyRosterEdits: refused', {
      classId, runId, code: rpcErr.code, error: rpcErr.message, locked,
    }, 'error');
    return { error: locked ? 'save_in_progress' : 'insert_failed' };
  }
  return result || {};
}

// ---------------------------------------------------------------------------
// handOverClass — a coach names the class teacher of a class that is already
// saved, from the saved-roster view of /roster (bd-dz6qb.5 part b)
// ---------------------------------------------------------------------------

/**
 * Hand a saved class to its teacher: her class_teachers row (is_class_teacher),
 * her attendance mirror, the children repointed to her legacy list, the coach's
 * fallback mirror retired — as ONE database call, or nothing. The SQL is
 * bot/database/migrations/roster_hand_over_class.sql; it takes the same per-class
 * advisory lock as the import and the edit, so a hand-over cannot interleave with
 * either.
 *
 * WHY ONE CALL. importRoster already learned this the hard way (see above): four
 * separate PostgREST writes are four chances to stop half-way, and a class with an
 * assignment but no mirror is exactly the invisible-to-attendance state this repair
 * exists to end.
 *
 * SCOPE. `schoolId` is the school the caller is working in; the function refuses a
 * class at any other school ('wrong_school'), so a class id that arrived in a Flow
 * payload cannot reach another school's roster. A leader cannot be made a class
 * teacher ('not_a_teacher').
 *
 * LEDGER. `actorUserId` is REQUIRED and is passed as `p_actor`: the function sets
 * it into `app.actor` for the transaction so the row-history triggers stamp every
 * changed row with the real person. No actor, no write.
 *
 * @returns {Promise<{classId?, teacherUserId?, listId?, listAdopted?, repointed?,
 *   retiredMirrors?, previousClassTeacherUserId?, alreadyClassTeacher?, label?, error?}>}
 */
async function handOverClass({ classId, schoolId = null, teacherUserId, actorUserId } = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!teacherUserId) return { error: 'missing_teacher' };
  if (!actorUserId) return { error: 'missing_actor' };

  const { data: result, error: rpcErr } = await supabase.rpc('roster_hand_over_class', {
    p_class_id: classId,
    p_school_id: schoolId,
    p_teacher_user_id: teacherUserId,
    p_actor: actorUserId,
  });

  if (rpcErr) {
    const locked = rpcErr.code === '55P03' || /lock timeout/i.test(rpcErr.message || '');
    logToFile('⚠️ ClassService.handOverClass: refused', {
      classId, teacherUserId, code: rpcErr.code, error: rpcErr.message, locked,
    }, 'error');
    return { error: locked ? 'save_in_progress' : 'update_failed' };
  }

  const out = result || {};
  if (out.error) return { error: out.error };
  return {
    classId: out.class_id,
    teacherUserId: out.teacher_user_id,
    assignmentId: out.assignment_id,
    alreadyClassTeacher: out.already_class_teacher === true,
    previousClassTeacherUserId: out.previous_class_teacher_user_id || null,
    listId: out.list_id,
    listAdopted: out.list_adopted === true,
    listAdoptedFromClassId: out.list_adopted_from_class_id || null,
    repointed: Number(out.repointed) || 0,
    retiredMirrors: Number(out.retired_mirrors) || 0,
    label: out.label,
  };
}

// ---------------------------------------------------------------------------
// changeClassDetails — grade / section / shift of a saved class, from the
// saved-roster view of /roster, with the twin-class refuse-or-merge
// ---------------------------------------------------------------------------

/**
 * Change a saved class's identity — grade, section, shift — as ONE database
 * call: bot/database/migrations/roster_change_class_details.sql.
 *
 * Those three fields ARE the identity (classes is unique on school + grade +
 * section + shift + session), so the outcome is one of:
 *   'unchanged' — the same identity was submitted; nothing written.
 *   'renamed'   — the target identity is free: the row is updated in place and
 *                 children, attendance history and class_teachers follow, because
 *                 they key on the class id. Legacy mirrors are renamed.
 *   'collision' — an active class with that identity already exists. NOTHING is
 *                 written; the caller gets `existingClassId`, `existingLabel`,
 *                 `existingCount` and `sourceCount` to put on a screen and ASK.
 *   'merged'    — only with `merge: true`: active enrolments move into the
 *                 existing class (a child already there has her source enrolment
 *                 closed as a roster_correction; a roll the target holds is
 *                 dropped from the moved row), the source's teachers get a foothold
 *                 on the target, its mirrors retire or one is re-linked, and the
 *                 source is CLOSED with merged_into_class_id set. Nothing deleted.
 *
 * Never merge without the coach having seen the collision: the endpoint calls
 * this twice, once without `merge` (to be told) and once with it (to act).
 *
 * `actorUserId` is REQUIRED and reaches the function as p_actor, which it sets
 * into app.actor so the row-history ledger names the real person.
 *
 * @returns {Promise<{action?, classId?, label?, existingClassId?, existingLabel?,
 *   existingCount?, sourceCount?, targetClassId?, moved?, closedDuplicates?,
 *   teachersMoved?, targetCount?, mirrorsRenamed?, error?}>}
 */
async function changeClassDetails({
  classId, schoolId = null, gradeCode, section = null, shiftCode = 'morning', actorUserId, merge = false,
} = {}) {
  if (!classId) return { error: 'missing_class' };
  if (!gradeCode) return { error: 'unknown_grade' };
  if (!actorUserId) return { error: 'missing_actor' };

  const { data: result, error: rpcErr } = await supabase.rpc('roster_change_class_details', {
    p_class_id: classId,
    p_school_id: schoolId,
    p_grade_code: gradeCode,
    p_section: normalizeSection(section),
    p_shift_code: shiftCode || 'morning',
    p_actor: actorUserId,
    p_merge: merge === true,
  });

  if (rpcErr) {
    const locked = rpcErr.code === '55P03' || /lock timeout/i.test(rpcErr.message || '');
    logToFile('⚠️ ClassService.changeClassDetails: refused', {
      classId, code: rpcErr.code, error: rpcErr.message, locked, merge,
    }, 'error');
    return { error: locked ? 'save_in_progress' : 'update_failed' };
  }

  const out = result || {};
  if (out.error) return { error: out.error };
  return {
    action: out.action,
    classId: out.class_id,
    label: out.label,
    existingClassId: out.existing_class_id || null,
    existingLabel: out.existing_label || null,
    existingCount: out.existing_count === undefined ? null : Number(out.existing_count),
    sourceCount: out.source_count === undefined ? null : Number(out.source_count),
    targetClassId: out.target_class_id || null,
    moved: Number(out.moved) || 0,
    closedDuplicates: Number(out.closed_duplicates) || 0,
    teachersMoved: Number(out.teachers_moved) || 0,
    targetCount: out.target_count === undefined ? null : Number(out.target_count),
    mirrorsRenamed: Number(out.mirrors_renamed) || 0,
  };
}

module.exports = {
  _timing: timing,
  createClass,
  importRoster,
  applyRosterEdits,
  handOverClass,
  changeClassDetails,
  assignTeacher,
  updateAssignment,
  leaveClass,
  deactivateClass,
  removeClassForTeacher,
  listClassesForTeacher,
  enrollStudent,
  enrollExistingStudent,
  listStudents,
  addStudent,
  addStudents,
  removeStudent,
  renameStudent,
  MAX_PASTE,
  MAX_NAME_LENGTH,
  // Exported for tests and for the cutover PR that removes the mirror.
  normalizeSection,
  mirrorLabel,
};
