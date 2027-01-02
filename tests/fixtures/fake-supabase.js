'use strict';
/**
 * A tiny in-memory stand-in for the Supabase client.
 *
 * Hand-rolled chain mocks (`select: () => ({ eq: () => ({ ... }) })`) test the
 * shape of the calls rather than the behaviour of the code, and they go stale
 * silently the moment a filter is added. This fake stores rows and actually
 * applies the filters, so a test asserting "the mirror row was reused rather
 * than duplicated" is asserting something real.
 *
 * Supports only what this codebase's services use:
 *   .from(t).select(cols).eq(c,v).in(c,vals).is(c,null).not(c,'is',null)
 *            .order(c,{ascending}).limit(n).range(a,b).maybeSingle() / .single()
 *   .from(t).select(cols, { count: 'exact', head: true })   → { data: [], count }
 *   .from(t).insert(rowOrRows).select().single()
 *   .from(t).update(patch).eq(c,v)
 *   .from(t).upsert(rowOrRows[, { onConflict: 'a,b' }])
 *            .gt(c,v)             (bd-ehz254.69 — the stale-session sweep's live-sibling check)
 *            .gte(c,v).lte(c,v)   (bd-33wxxi.10 — date windows: the month's teacher_attendance_records)
 * A builder is thenable, so `await` without a terminal works like PostgREST.
 *
 * IT ALSO MODELS POSTGREST'S RESPONSE-ROW CAP. A real PostgREST answers at most
 * `db-max-rows` (1,000 on this project — verified live against class_enrollments:
 * an unbounded GET returned exactly 1,000 rows while `Prefer: count=exact` reported
 * 17,028) and says nothing about the rows it dropped. A fake with no cap makes the
 * whole truncation bug class untestable, which is how bd-p3bs1 shipped: a
 * school-wide enrolment read that loses a class the moment a school passes 1,000
 * children. `opts.maxRows` overrides it; every existing fixture seeds far fewer
 * rows than the cap, so the cap is inert unless a test is deliberately about it.
 */
const POSTGREST_MAX_ROWS = 1000;

let idCounter = 0;
function nextId(table) {
  idCounter += 1;
  return `${table}-${idCounter}`;
}

function matches(row, filters) {
  return filters.every(([kind, col, val]) => {
    if (kind === 'eq') return row[col] === val;
    if (kind === 'in') return val.includes(row[col]);
    if (kind === 'isNull') return row[col] === null || row[col] === undefined;
    if (kind === 'notNull') return row[col] !== null && row[col] !== undefined;
    if (kind === 'gte') return row[col] !== null && row[col] !== undefined && row[col] >= val;
    if (kind === 'gt') return row[col] !== null && row[col] !== undefined && row[col] > val;
    if (kind === 'lte') return row[col] !== null && row[col] !== undefined && row[col] <= val;
    return true;
  });
}

function createFakeSupabase(seed = {}, opts = {}) {
  const maxRows = opts.maxRows === undefined ? POSTGREST_MAX_ROWS : opts.maxRows;

  /** table → rows */
  const tables = {};
  for (const [name, rows] of Object.entries(seed)) {
    tables[name] = rows.map((r) => ({ ...r }));
  }

  /** Tables whose next operation should fail, e.g. { classes: 'boom' }. */
  const failures = { ...(opts.failOn || {}) };

  /** RPCs whose next call should fail, e.g. { roster_import_students: { code: '55P03' } }. */
  const rpcFailures = { ...(opts.failRpc || {}) };

  /** Every rpc call, in order — so a test can assert the write was ONE call. */
  const rpcCalls = [];

  /** Every write, in order — so a test can assert what was actually written. */
  const writes = [];

  function table(name) {
    if (!tables[name]) tables[name] = [];
    return tables[name];
  }

  function builder(name) {
    const filters = [];
    let mode = 'select';
    let payload = null;
    let order = null;
    let limitN = null;
    let rangeFrom = null;
    let rangeTo = null;
    let countMode = null;
    let headOnly = false;
    let conflictCols = null;

    const fail = () => (failures[name] ? { data: null, error: { message: failures[name] } } : null);

    function resolveRows() {
      const failed = fail();
      if (failed) return failed;

      if (mode === 'insert' || mode === 'upsert') {
        const incoming = Array.isArray(payload) ? payload : [payload];
        const inserted = incoming.map((r) => ({ id: r.id || nextId(name), ...r }));
        for (const row of inserted) {
          if (mode === 'upsert') {
            // With { onConflict: 'a,b' } (bd-33wxxi.10): the row sharing those columns is
            // replaced, as PostgREST's ON CONFLICT does. Without one, crude but sufficient:
            // replace a row sharing every key of the payload except timestamps.
            const keys = conflictCols || Object.keys(r0Keys(row));
            const existing = table(name).find((e) => keys.every((k) => e[k] === row[k]));
            if (existing) {
              Object.assign(existing, row);
              continue;
            }
          }
          table(name).push(row);
        }
        writes.push({ table: name, op: mode, rows: inserted });
        return { data: inserted, error: null };
      }

      if (mode === 'delete') {
        const hit = table(name).filter((r) => matches(r, filters));
        const keep = table(name).filter((r) => !matches(r, filters));
        tables[name] = keep;
        writes.push({ table: name, op: 'delete', count: hit.length });
        return { data: hit, error: null };
      }

      if (mode === 'update') {
        const hit = table(name).filter((r) => matches(r, filters));
        for (const row of hit) Object.assign(row, payload);
        writes.push({ table: name, op: 'update', patch: payload, count: hit.length });
        return { data: hit, error: null };
      }

      let rows = table(name).filter((r) => matches(r, filters));
      if (order) {
        const { col, ascending } = order;
        rows = [...rows].sort((a, b) => {
          if (a[col] === b[col]) return 0;
          const cmp = a[col] > b[col] ? 1 : -1;
          return ascending ? cmp : -cmp;
        });
      }
      // `count` is computed BEFORE any limit/range/cap — that is what
      // `Prefer: count=exact` means, and it is the whole reason a count-only
      // read is immune to the row cap.
      const total = rows.length;
      if (rangeFrom !== null) rows = rows.slice(rangeFrom, rangeTo + 1);
      if (limitN !== null) rows = rows.slice(0, limitN);
      // PostgREST's own ceiling, applied last and silently — exactly as the real
      // server does. Nothing in the response says rows were dropped.
      if (maxRows !== null && rows.length > maxRows) rows = rows.slice(0, maxRows);
      if (headOnly) return { data: [], count: total, error: null };
      return countMode ? { data: rows, count: total, error: null } : { data: rows, error: null };
    }

    function r0Keys(row) {
      const { id, created_at: _c, updated_at: _u, ...rest } = row;
      return rest;
    }

    const api = {
      select(_cols, o = {}) {
        if (mode === 'select') mode = 'select';
        if (o && o.count) countMode = o.count;
        if (o && o.head) headOnly = true;
        return api;
      },
      insert(p) { mode = 'insert'; payload = p; return api; },
      upsert(p, o = {}) {
        mode = 'upsert'; payload = p;
        if (o && typeof o.onConflict === 'string') conflictCols = o.onConflict.split(',').map((c) => c.trim()).filter(Boolean);
        return api;
      },
      update(p) { mode = 'update'; payload = p; return api; },
      delete() { mode = 'delete'; return api; },  // removes matching rows, see resolveRows
      eq(col, val) { filters.push(['eq', col, val]); return api; },
      in(col, vals) { filters.push(['in', col, vals]); return api; },
      gt(col, val) { filters.push(['gt', col, val]); return api; },
      gte(col, val) { filters.push(['gte', col, val]); return api; },
      lte(col, val) { filters.push(['lte', col, val]); return api; },
      is(col) { filters.push(['isNull', col, null]); return api; },
      not(col) { filters.push(['notNull', col, null]); return api; },
      order(col, o = {}) { order = { col, ascending: o.ascending !== false }; return api; },
      limit(n) { limitN = n; return api; },
      range(from, to) { rangeFrom = from; rangeTo = to; return api; },
      async maybeSingle() {
        const res = resolveRows();
        if (res.error) return res;
        return { data: res.data.length ? res.data[0] : null, error: null };
      },
      async single() {
        const res = resolveRows();
        if (res.error) return res;
        if (res.data.length !== 1) {
          // PostgREST answers PGRST116 when a single-object read matches 0 or >1.
          return { data: null, error: { code: 'PGRST116', message: 'not exactly one row' } };
        }
        return { data: res.data[0], error: null };
      },
      then(onFulfilled, onRejected) {
        return Promise.resolve(resolveRows()).then(onFulfilled, onRejected);
      },
    };
    return api;
  }

  /**
   * Faithful in-memory twin of bot/database/migrations/roster_import_students.sql.
   * The SQL is the truth; this mirrors its OBSERVABLE contract (normalise, in-payload
   * first-occurrence, run-id replay guard, committed-state dedupe by roll-else-name,
   * bulk insert with provenance, list count maintenance) so behavioural tests stay
   * meaningful. The lock itself is proven on the staging DB, not here.
   */
  function rosterImportStudents({ p_class_id, p_list_id, p_run_id, p_enrolled_by, p_students, p_school_id = null }) {
    const students = table('students');
    const enrollments = table('class_enrollments');

    const named = [];
    const seenRolls = new Set();
    // How many times each name has been seen SO FAR in this payload. A roll is an
    // identity, so a repeated roll is one child; a name is only a locator, so the
    // second `Abdul Rehman` down a register with no roll column is a second child
    // (bd-dz6qb.1). Its occurrence number is what gets matched against the class.
    const nameSeq = new Map();
    for (const raw of p_students || []) {
      const name = String(raw.student_name || '').trim();
      if (!name) continue;
      const rollStr = raw.roll_number === null || raw.roll_number === undefined ? '' : String(raw.roll_number).trim();
      const roll = /^\d{1,3}$/.test(rollStr) ? Number(rollStr) : null;
      const key = name.toLowerCase();
      const nth = (nameSeq.get(key) || 0) + 1;
      nameSeq.set(key, nth);
      const dupInPayload = roll !== null && seenRolls.has(roll);
      if (roll !== null) seenRolls.add(roll);
      named.push(dupInPayload ? null : {
        student_name: name,
        father_name: (raw.father_name && String(raw.father_name).trim()) || null,
        parent_phone: (raw.parent_phone && String(raw.parent_phone).trim()) || null,
        admission_no: (raw.admission_no && String(raw.admission_no).trim()) || null,
        date_of_birth: (raw.date_of_birth && String(raw.date_of_birth).trim()) || null,
        roll,
        nth,
      });
    }

    if (students.some((s) => s.import_run_id === p_run_id)) {
      return { added: 0, skipped: named.length, replay: true };
    }

    const active = enrollments.filter((e) => e.class_id === p_class_id && e.is_active);
    const takenRolls = new Set(active.map((e) => e.roll_number).filter((r) => r !== null && r !== undefined));
    const activeIds = new Set(active.map((e) => e.student_id));
    // Not a Set — a COUNT per name, fixed at the start of the write exactly as the
    // SQL's `existing` CTE is. The Nth incoming child of a name is new whenever the
    // class holds fewer than N of that name already.
    const nameCount = new Map();
    for (const s of students) {
      if (!activeIds.has(s.id)) continue;
      const k = String(s.student_name || '').trim().toLowerCase();
      nameCount.set(k, (nameCount.get(k) || 0) + 1);
    }

    let added = 0;
    for (const v of named) {
      if (!v) continue;
      const hit = v.roll !== null
        ? takenRolls.has(v.roll)
        : v.nth <= (nameCount.get(v.student_name.toLowerCase()) || 0);
      if (hit) continue;

      // RECOGNITION (mirrors the SQL): same school + same admission number is
      // the SAME child — enrol her here, fill her blanks, never duplicate or
      // overwrite.
      if (p_school_id && v.admission_no) {
        const known = students.find((s) => s.school_id === p_school_id
          && s.admission_no === v.admission_no
          && (s.status || 'active') === 'active' && s.is_active !== false);
        if (known) {
          const enrolledHere = enrollments.some((e) => e.class_id === p_class_id
            && e.student_id === known.id && e.is_active);
          if (!enrolledHere) {
            if (!known.father_name && v.father_name) known.father_name = v.father_name;
            if (!known.parent_phone && v.parent_phone) known.parent_phone = v.parent_phone;
            if (!known.date_of_birth && v.date_of_birth) known.date_of_birth = v.date_of_birth;
            enrollments.push({
              id: nextId('class_enrollments'), class_id: p_class_id, student_id: known.id,
              roll_number: v.roll, enrolled_on: new Date().toISOString().slice(0, 10), is_active: true,
            });
            if (v.roll !== null) takenRolls.add(v.roll);
            added += 1;
          }
          continue;
        }
      }

      const id = nextId('students');
      students.push({
        id, student_name: v.student_name, father_name: v.father_name,
        parent_phone: v.parent_phone, roll_number: v.roll, list_id: p_list_id,
        enrolled_by_user_id: p_enrolled_by, import_run_id: p_run_id, is_active: true,
        school_id: p_school_id, admission_no: v.admission_no,
        date_of_birth: v.date_of_birth, status: 'active',
      });
      enrollments.push({
        id: nextId('class_enrollments'), class_id: p_class_id, student_id: id,
        roll_number: v.roll, enrolled_on: new Date().toISOString().slice(0, 10), is_active: true,
      });
      // Only the roll set grows as we insert. The name counts are a snapshot of the
      // committed class, the way the SQL's `existing` CTE is — incrementing here would
      // make the second same-name child of one payload match the first and vanish again.
      if (v.roll !== null) takenRolls.add(v.roll);
      added += 1;
    }

    if (p_list_id) {
      const list = table('student_lists').find((l) => l.id === p_list_id);
      if (list) list.student_count = students.filter((s) => s.list_id === p_list_id && s.is_active).length;
    }
    // `skipped` counts rows this write did NOT create. The SAVED screen adds it to
    // `added` to say how many are on the roster, so it must only ever cover children
    // that are genuinely already there — never a child we dropped (bd-dz6qb.1).
    return { added, skipped: named.length - added, replay: false };
  }

  /** In-memory twin of roster_apply_edits.sql — same observable contract. */
  function rosterApplyEdits({ p_class_id, p_run_id, p_edited_by, p_updates = [], p_moves = [], p_adds = [], p_removes = [] }) {
    const students = table('students');
    const enrollments = table('class_enrollments');
    if (students.some((s) => s.import_run_id === p_run_id)) {
      return { updated: 0, moved: 0, added: 0, removed: 0, replay: true };
    }
    const enrolledHere = (id) => enrollments.some((e) => e.class_id === p_class_id && e.student_id === id && e.is_active);
    let updated = 0;
    for (const u of p_updates) {
      const s = students.find((x) => x.id === u.id);
      if (s && enrolledHere(u.id)) {
        if (u.student_name) s.student_name = String(u.student_name).trim();
        s.father_name = (u.father_name && String(u.father_name).trim()) || null;
        updated += 1;
      }
    }
    let moved = 0;
    for (const m of p_moves) {
      const roll = /^\d{1,3}$/.test(String(m.roll || '')) ? Number(m.roll) : null;
      const e = enrollments.find((x) => x.class_id === p_class_id && x.student_id === m.id && x.is_active);
      const taken = roll !== null && enrollments.some((x) => x.class_id === p_class_id && x.is_active && x.roll_number === roll && x.student_id !== m.id);
      if (e && roll !== null && !taken) {
        e.roll_number = roll;
        const s = students.find((x) => x.id === m.id);
        if (s) s.roll_number = roll;
        moved += 1;
      }
    }
    let added = 0;
    for (const a of p_adds) {
      const name = String(a.student_name || '').trim();
      if (!name) continue;
      const roll = /^\d{1,3}$/.test(String(a.roll || '')) ? Number(a.roll) : null;
      if (roll !== null && enrollments.some((x) => x.class_id === p_class_id && x.is_active && x.roll_number === roll)) continue;
      const id = nextId('students');
      students.push({ id, student_name: name, father_name: a.father_name || null, roll_number: roll,
        enrolled_by_user_id: p_edited_by, import_run_id: p_run_id, is_active: true, status: 'active' });
      enrollments.push({ id: nextId('class_enrollments'), class_id: p_class_id, student_id: id,
        roll_number: roll, enrolled_on: new Date().toISOString().slice(0, 10), is_active: true });
      added += 1;
    }
    let removed = 0;
    for (const r of p_removes) {
      const e = enrollments.find((x) => x.class_id === p_class_id && x.student_id === r.id && x.is_active);
      if (e) {
        e.is_active = false;
        e.left_on = new Date().toISOString().slice(0, 10);
        removed += 1;
        const s = students.find((x) => x.id === r.id);
        if (s && !enrollments.some((x) => x.student_id === r.id && x.is_active)) {
          s.is_active = false; s.status = 'inactive';
        }
      }
    }
    return { updated, moved, added, removed, replay: false };
  }

  /**
   * In-memory twin of bot/database/migrations/roster_hand_over_class.sql — same
   * observable contract: scope checks, the role moves, her list is linked-or-
   * adopted-or-written, the children follow it, the fallback mirrors retire.
   */
  // bd-37lyd — LEADER_ROLES minus 'principal', exactly as the SQL now reads. A
  // principal can be a class teacher; a coach, supervisor, AEO or school leader
  // cannot. Diverging from the function here would make the whole suite assert
  // against a contract production does not have.
  const LEADER_ROLES = ['school_leader', 'supervisor', 'coach', 'aeo'];
  function rosterHandOverClass({ p_class_id, p_school_id = null, p_teacher_user_id, p_actor }) {
    if (!p_class_id || !p_teacher_user_id || !p_actor) {
      throw new Error('roster_hand_over_class: p_class_id, p_teacher_user_id and p_actor are required');
    }
    const cls = table('classes').find((c) => c.id === p_class_id && c.is_active !== false);
    if (!cls) return { error: 'unknown_class' };
    if (p_school_id && cls.school_id !== p_school_id) return { error: 'wrong_school' };
    const teacher = table('users').find((u) => u.id === p_teacher_user_id);
    if (!teacher) return { error: 'unknown_teacher' };
    if (LEADER_ROLES.includes(teacher.role)) return { error: 'not_a_teacher' };
    const grade = table('grade_levels').find((g) => g.code === cls.grade_code);
    if (!grade || grade.ordinal === undefined || grade.ordinal === null) return { error: 'unknown_grade' };

    let label = grade.ordinal === 0 ? 'Early Years' : `Grade ${grade.ordinal}`;
    if (cls.section) label += ` - ${cls.section}`;
    const shift = cls.shift_code || 'morning';
    if (shift !== 'morning') label += ` (${shift})`;

    const cts = table('class_teachers');
    const prevRow = cts.find((r) => r.class_id === p_class_id && r.is_active && r.is_class_teacher
      && r.teacher_user_id !== p_teacher_user_id);
    const prev = prevRow ? prevRow.teacher_user_id : null;
    if (prevRow) prevRow.is_class_teacher = false;
    let mine = cts.find((r) => r.class_id === p_class_id && r.teacher_user_id === p_teacher_user_id && r.is_active);
    let already = false;
    if (!mine) {
      mine = { id: nextId('class_teachers'), class_id: p_class_id, teacher_user_id: p_teacher_user_id,
        is_class_teacher: true, assigned_on: new Date().toISOString().slice(0, 10), is_active: true };
      cts.push(mine);
    } else if (mine.is_class_teacher) {
      already = true;
    } else {
      mine.is_class_teacher = true;
    }

    const lists = table('student_lists');
    let list = lists.find((l) => l.user_id === p_teacher_user_id && l.class_id === p_class_id && l.is_active);
    let adopted = false; let adoptedFrom = null;
    if (!list) {
      list = lists.find((l) => l.user_id === p_teacher_user_id && l.is_active
        && l.academic_year === cls.session_code
        && String(l.class_name || '').toLowerCase() === label.toLowerCase());
      if (list) { adoptedFrom = list.class_id || null; list.class_id = p_class_id; adopted = true; } else {
        list = { id: nextId('student_lists'), user_id: p_teacher_user_id, class_name: label, section: cls.section || null,
          academic_year: cls.session_code, class_id: p_class_id, is_active: true, student_count: 0 };
        lists.push(list);
      }
    }

    let repointed = 0;
    const enrolled = table('class_enrollments').filter((e) => e.class_id === p_class_id && e.is_active).map((e) => e.student_id);
    for (const s of table('students')) {
      if (enrolled.includes(s.id) && s.list_id !== list.id) { s.list_id = list.id; repointed += 1; }
    }

    let retired = 0;
    for (const l of lists) {
      if (l.class_id !== p_class_id || !l.is_active || l.id === list.id) continue;
      const owner = table('users').find((u) => u.id === l.user_id);
      if (!owner) continue;
      if (LEADER_ROLES.includes(owner.role) || (prev && owner.id === prev)) { l.is_active = false; retired += 1; }
    }
    for (const l of lists) {
      if (l.id === list.id || l.class_id === p_class_id) {
        l.student_count = table('students').filter((s) => s.list_id === l.id && s.is_active !== false).length;
      }
    }
    return {
      class_id: p_class_id, teacher_user_id: p_teacher_user_id, assignment_id: mine.id,
      already_class_teacher: already, previous_class_teacher_user_id: prev,
      list_id: list.id, list_adopted: adopted, list_adopted_from_class_id: adoptedFrom,
      repointed, retired_mirrors: retired, label,
    };
  }

  /** In-memory twin of bot/database/migrations/roster_change_class_details.sql. */
  function rosterChangeClassDetails({ p_class_id, p_school_id = null, p_grade_code, p_section = null, p_shift_code = 'morning', p_actor, p_merge = false }) {
    if (!p_class_id || !p_actor) throw new Error('roster_change_class_details: p_class_id and p_actor are required');
    const classes = table('classes');
    const cls = classes.find((c) => c.id === p_class_id && c.is_active !== false);
    if (!cls) return { error: 'unknown_class' };
    if (p_school_id && cls.school_id !== p_school_id) return { error: 'wrong_school' };
    const grade = table('grade_levels').find((g) => g.code === p_grade_code && g.is_active !== false);
    if (!grade) return { error: 'unknown_grade' };
    const section = p_section ? String(p_section).trim().toUpperCase() : null;
    if (section && !table('sections').some((x) => x.code === section && x.is_active !== false)) return { error: 'unknown_section' };
    const shift = (p_shift_code && String(p_shift_code).trim()) || 'morning';
    if (!table('shifts').some((x) => x.code === shift && x.is_active !== false)) return { error: 'unknown_shift' };
    let label = grade.ordinal === 0 ? 'Early Years' : `Grade ${grade.ordinal}`;
    if (section) label += ` - ${section}`;
    if (shift !== 'morning') label += ` (${shift})`;
    if (cls.grade_code === p_grade_code && (cls.section || '') === (section || '') && (cls.shift_code || 'morning') === shift) {
      return { action: 'unchanged', class_id: p_class_id, label };
    }
    const enr = table('class_enrollments');
    const active = (id) => enr.filter((e) => e.class_id === id && e.is_active);
    const sourceCount = active(p_class_id).length;
    const target = classes.find((c) => c.id !== p_class_id && c.is_active !== false && c.school_id === cls.school_id
      && c.grade_code === p_grade_code && (c.section || '') === (section || '') && (c.shift_code || 'morning') === shift
      && c.session_code === cls.session_code);
    const lists = table('student_lists');
    if (!target) {
      cls.grade_code = p_grade_code; cls.section = section; cls.shift_code = shift;
      let renamed = 0;
      for (const l of lists) {
        if (l.class_id !== p_class_id || !l.is_active) continue;
        const clash = lists.some((o) => o.user_id === l.user_id && o.is_active && o.id !== l.id
          && o.academic_year === l.academic_year && String(o.class_name).toLowerCase() === label.toLowerCase());
        if (!clash) { l.class_name = label; l.section = section; renamed += 1; }
      }
      writes.push({ table: 'classes', op: 'update', patch: { grade_code: p_grade_code, section, shift_code: shift }, count: 1 });
      return { action: 'renamed', class_id: p_class_id, label, mirrors_renamed: renamed, source_count: sourceCount };
    }
    const targetCount = active(target.id).length;
    if (!p_merge) {
      return { action: 'collision', class_id: p_class_id, existing_class_id: target.id, existing_label: label,
        existing_count: targetCount, source_count: sourceCount };
    }
    let closed = 0; let moved = 0;
    const inTarget = new Set(active(target.id).map((e) => e.student_id));
    const rollsTaken = new Set(active(target.id).map((e) => e.roll_number).filter((r) => r !== null && r !== undefined));
    for (const e of active(p_class_id)) {
      if (inTarget.has(e.student_id)) {
        e.is_active = false; e.left_on = new Date().toISOString().slice(0, 10); e.outcome = 'roster_correction'; closed += 1;
      } else {
        if (e.roll_number !== null && e.roll_number !== undefined && rollsTaken.has(e.roll_number)) e.roll_number = null;
        e.class_id = target.id; moved += 1;
      }
    }
    const cts = table('class_teachers');
    const targetCt = cts.find((r) => r.class_id === target.id && r.is_active && r.is_class_teacher);
    let targetList = lists.filter((l) => l.class_id === target.id && l.is_active)
      .sort((a, b) => ((b.user_id === (targetCt && targetCt.teacher_user_id)) - (a.user_id === (targetCt && targetCt.teacher_user_id))))[0] || null;
    if (!targetList) {
      targetList = lists.find((l) => l.class_id === p_class_id && l.is_active) || null;
      if (targetList) { targetList.class_id = target.id; targetList.class_name = label; targetList.section = section; }
    }
    const sourceListIds = new Set(lists.filter((l) => l.class_id === p_class_id).map((l) => l.id));
    if (targetList) {
      const targetKids = new Set(active(target.id).map((e) => e.student_id));
      for (const st of table('students')) {
        if (targetKids.has(st.id) && (st.list_id === null || st.list_id === undefined || sourceListIds.has(st.list_id))) st.list_id = targetList.id;
      }
    }
    for (const l of lists) if (l.class_id === p_class_id && l.is_active && (!targetList || l.id !== targetList.id)) l.is_active = false;
    for (const l of lists) if (l.class_id === p_class_id || l.class_id === target.id) l.student_count = table('students').filter((s) => s.list_id === l.id && s.is_active !== false).length;
    let teachersMoved = 0;
    for (const r of cts.filter((x) => x.class_id === p_class_id && x.is_active)) {
      if (!cts.some((t) => t.class_id === target.id && t.teacher_user_id === r.teacher_user_id && t.is_active)) {
        cts.push({ id: nextId('class_teachers'), class_id: target.id, teacher_user_id: r.teacher_user_id,
          is_class_teacher: !targetCt && r.is_class_teacher, assigned_on: new Date().toISOString().slice(0, 10), is_active: true });
        teachersMoved += 1;
      }
    }
    for (const r of cts) if (r.class_id === p_class_id && r.is_active) { r.is_active = false; r.is_class_teacher = false; r.ended_on = new Date().toISOString().slice(0, 10); }
    cls.is_active = false; cls.merged_into_class_id = target.id;
    writes.push({ table: 'classes', op: 'update', patch: { is_active: false, merged_into_class_id: target.id }, count: 1 });
    return { action: 'merged', class_id: p_class_id, target_class_id: target.id, label, moved, closed_duplicates: closed,
      teachers_moved: teachersMoved, target_count: active(target.id).length, target_list_id: targetList ? targetList.id : null };
  }

  return {
    from: (name) => builder(name),
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (rpcFailures[name]) return { data: null, error: rpcFailures[name] };
      if (name === 'roster_import_students') return { data: rosterImportStudents(args || {}), error: null };
      if (name === 'roster_apply_edits') return { data: rosterApplyEdits(args || {}), error: null };
      if (name === 'roster_hand_over_class') return { data: rosterHandOverClass(args || {}), error: null };
      if (name === 'roster_change_class_details') return { data: rosterChangeClassDetails(args || {}), error: null };
      return { data: null, error: { code: 'PGRST202', message: `unknown rpc ${name}` } };
    },
    /** Test helpers — not part of the Supabase surface. */
    _tables: tables,
    _writes: writes,
    _rpcCalls: rpcCalls,
    _failOn: (t, msg) => { failures[t] = msg; },
    _failRpc: (name, errObj) => { rpcFailures[name] = errObj; },
    _clearFailures: () => {
      for (const k of Object.keys(failures)) delete failures[k];
      for (const k of Object.keys(rpcFailures)) delete rpcFailures[k];
    },
  };
}

module.exports = { createFakeSupabase };
