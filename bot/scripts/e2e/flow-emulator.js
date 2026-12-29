#!/usr/bin/env node
/**
 * flow-emulator — plays Meta's side of a WhatsApp Flow from its stored FLOW_JSON.
 *
 * The WhatsApp client is the part of a Flow nobody can run locally: it renders screens, holds form
 * state, resolves `${data.x}` / `${form.x}` bindings, walks the routing model, and — for endpoint
 * Flows — encrypts every screen submit to the bot's `/api/flows/<path>` and decrypts the answer.
 * This module does exactly that much, from the JSON `flow-inventory.js` stored, and no more:
 *
 *   · it does NOT render pixels, so a "pass" here is `via: flow-emulator`, never a rendering pass;
 *   · a component it does not model (ImageCarousel …) is REFUSED at open, never faked;
 *   · PhotoPicker / DocumentPicker are modelled as the client does them: an optional picker
 *     can be left empty; `attach()` sends a REAL file the way WhatsApp's data_exchange delivers media — encrypted
 *     with its media scheme (AES-256-CBC + a 10-byte HMAC-SHA256, both hashes), uploaded to a CDN the caller
 *     hosts (https), and posted as {media_id, file_name, cdn_url, encryption_metadata}. With no host it is
 *     refused (NO_MEDIA_HOST), and a picker value in a `complete` payload is refused (Meta delivers it another way);
 *   · `If` conditions are evaluated (== != && || ! and parentheses over bindings and literals), not read as text;
 *   · an endpoint reply to the SAME screen keeps what was typed and shows `error-messages` under the fields;
 *   · `back()` is the client's back arrow: the previous screen, with its answers;
 *   · a transition the routing model forbids is refused (`ROUTING_REFUSED`), like the client;
 *   · the data-exchange transport is byte-for-byte the client's contract — RSA-OAEP(SHA-256) wrapped
 *     AES-128-GCM request, flipped-IV AES-GCM response — proven in tests against the bot's own
 *     flow-encryption.service.js.
 *
 * Probe shape mirrors the browser helper (flow-lib.cjs): { screen, text, items:[{text, disabled, kind, name}] }.
 */
'use strict';
const crypto = require('crypto');

const TEXT_TYPES = new Set(['TextHeading', 'TextSubheading', 'TextBody', 'TextCaption', 'RichText']);
const FIELD_TYPES = new Set(['TextInput', 'TextArea', 'Dropdown', 'RadioButtonsGroup', 'CheckboxGroup', 'ChipsSelector', 'OptIn', 'CalendarPicker', 'DatePicker']);
const OPTION_TYPES = new Set(['Dropdown', 'RadioButtonsGroup', 'CheckboxGroup', 'ChipsSelector']);
// Multi-selects hold an ARRAY of ids; a pick toggles one. ChipsSelector has CheckboxGroup's contract.
const MULTI_TYPES = new Set(['CheckboxGroup', 'ChipsSelector']);
const MEDIA_TYPES = new Set(['PhotoPicker', 'DocumentPicker']);
const SUPPORTED = new Set([...TEXT_TYPES, ...FIELD_TYPES, ...MEDIA_TYPES, 'Form', 'Footer', 'EmbeddedLink', 'NavigationList', 'If', 'Switch', 'Image']);
// A PhotoPicker takes images; a DocumentPicker takes what its allowed-mime-types names (any type when it names none).
const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic'];

// ── bindings ─────────────────────────────────────────────────────────────────
/** Resolve `${data.x}` / `${form.x}` / `${screen.S.form.x}` against the current state. A string that
 *  is ONLY a binding resolves to the bound VALUE (arrays, booleans…); mixed text interpolates. */
function resolve(v, ctx) {
  if (Array.isArray(v)) return v.map((x) => resolve(x, ctx));
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = resolve(v[k], ctx); return o; }
  if (typeof v !== 'string') return v;
  const whole = /^\$\{([^}]+)\}$/.exec(v.trim());
  if (whole) return lookup(whole[1].trim(), ctx);
  return v.replace(/\$\{([^}]+)\}/g, (_, p) => { const r = lookup(p.trim(), ctx); return r == null ? '' : (typeof r === 'object' ? JSON.stringify(r) : String(r)); });
}
function lookup(pathExpr, ctx) {
  const parts = pathExpr.split('.');
  let root;
  if (parts[0] === 'data') root = ctx.data;
  else if (parts[0] === 'form') root = ctx.form;
  else if (parts[0] === 'screen' && parts.length > 2) { root = (ctx.screens[parts[1]] || {}); parts.splice(0, 2); if (parts[0] === 'form') { root = root.form || {}; parts.shift(); } else if (parts[0] === 'data') { root = root.data || {}; parts.shift(); } return dig(root, parts); }
  else return undefined;
  return dig(root, parts.slice(1));
}
const dig = (o, parts) => parts.reduce((acc, k) => (acc == null ? undefined : acc[k]), o);
const truthy = (v) => v === true || v === 'true' || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && v !== '' && v !== 'false');

// ── If conditions: Meta's expression grammar over bindings ───────────────────
// `${form.task} != 'none' && (${form.n} == '0' || !${data.strict})`. A binding is its VALUE (an unset field is
// undefined, which equals no literal), a quoted string or a number is a literal, and true/false are booleans.
// Anything the grammar does not cover throws, so a Flow that uses it is refused, never guessed.
function tokenize(src) {
  const out = []; let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) { i += 1; continue; }
    if (src.startsWith('${', i)) { const j = src.indexOf('}', i); if (j < 0) throw new Error('EXPR_UNCLOSED_BINDING'); out.push({ t: 'bind', v: src.slice(i + 2, j).trim() }); i = j + 1; continue; }
    if (ch === "'" || ch === '"') { const j = src.indexOf(ch, i + 1); if (j < 0) throw new Error('EXPR_UNCLOSED_STRING'); out.push({ t: 'lit', v: src.slice(i + 1, j) }); i = j + 1; continue; }
    const op = ['==', '!=', '>=', '<=', '&&', '||'].find((o) => src.startsWith(o, i)) || (['!', '>', '<', '(', ')'].includes(ch) ? ch : null);
    if (op) { out.push({ t: 'op', v: op }); i += op.length; continue; }
    const m = /^(-?\d+(?:\.\d+)?|true|false)/.exec(src.slice(i));
    if (m) { out.push({ t: 'lit', v: m[1] === 'true' ? true : m[1] === 'false' ? false : Number(m[1]) }); i += m[1].length; continue; }
    throw new Error('EXPR_UNSUPPORTED:' + src.slice(i, i + 12));
  }
  return out;
}
function evalCondition(src, ctx) {
  const toks = tokenize(String(src)); let k = 0;
  const peek = () => toks[k]; const isOp = (v) => peek() && peek().t === 'op' && peek().v === v;
  const loose = (a, b) => (a === undefined || a === null || b === undefined || b === null ? a === b : String(a) === String(b));
  function primary() {
    const tk = toks[k++];
    if (!tk) throw new Error('EXPR_TRUNCATED');
    if (tk.t === 'op' && tk.v === '!') return !truthy(primary());
    if (tk.t === 'op' && tk.v === '(') { const v = or(); if (!isOp(')')) throw new Error('EXPR_UNBALANCED'); k += 1; return v; }
    if (tk.t === 'bind') return lookup(tk.v, ctx);
    if (tk.t === 'lit') return tk.v;
    throw new Error('EXPR_UNEXPECTED:' + tk.v);
  }
  function cmp() {
    const a = primary();
    for (const op of ['==', '!=', '>=', '<=', '>', '<']) if (isOp(op)) {
      k += 1; const b = primary();
      if (op === '==') return loose(a, b); if (op === '!=') return !loose(a, b);
      const x = Number(a), y = Number(b);
      return op === '>=' ? x >= y : op === '<=' ? x <= y : op === '>' ? x > y : x < y;
    }
    return a;
  }
  function and() { let v = cmp(); while (isOp('&&')) { k += 1; const r = cmp(); v = truthy(v) && truthy(r); } return v; }
  function or() { let v = and(); while (isOp('||')) { k += 1; const r = and(); v = truthy(v) || truthy(r); } return v; }
  const v = or();
  if (k !== toks.length) throw new Error('EXPR_TRAILING:' + JSON.stringify(toks[k]));
  return truthy(v);
}
// A condition that is ONE binding keeps the old reading (its value's truthiness); anything else is an expression.
const condition = (c, ctx) => (typeof c === 'string' && !/^\s*\$\{[^}]+\}\s*$/.test(c) ? evalCondition(c, ctx) : truthy(resolve(c, ctx)));

// ── media: what WhatsApp does with a file picked in a Flow ────────────────────
/** Encrypt bytes with WhatsApp's media scheme: AES-256-CBC (PKCS#7), then a 10-byte HMAC-SHA256 over iv||ciphertext
 *  appended; the CDN holds ciphertext||mac. The metadata is what the endpoint verifies (roster-media.decryptMedia). */
function encryptMedia(data) {
  const key = crypto.randomBytes(32), hmacKey = crypto.randomBytes(32), iv = crypto.randomBytes(16);
  const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
  const ct = Buffer.concat([cipher.update(data), cipher.final()]);
  const mac = crypto.createHmac('sha256', hmacKey).update(Buffer.concat([iv, ct])).digest().subarray(0, 10);
  const cdnFile = Buffer.concat([ct, mac]);
  const b64 = (b) => b.toString('base64');
  const sha = (b) => b64(crypto.createHash('sha256').update(b).digest());
  return { cdnFile, encryption_metadata: { encryption_key: b64(key), hmac_key: b64(hmacKey), iv: b64(iv), plaintext_hash: sha(data), encrypted_hash: sha(cdnFile) } };
}
const pickerMin = (c) => Number(c[c.type === 'PhotoPicker' ? 'min-uploaded-photos' : 'min-uploaded-documents']) || 0;
const pickerMax = (c) => Number(c[c.type === 'PhotoPicker' ? 'max-uploaded-photos' : 'max-uploaded-documents']) || 30;

// ── transport: the client's encryption, against the bot's endpoint ───────────
class FlowTransport {
  /** @param {{publicKeyPem:string, fetch?:Function}} opts — the PUBLIC half of the keypair whose private half the bot holds. */
  constructor(opts) {
    if (!opts || !opts.publicKeyPem) throw new Error('FlowTransport needs publicKeyPem (the bot decrypts with the matching FLOW_PRIVATE_KEY)');
    this.publicKeyPem = opts.publicKeyPem; this.fetch = opts.fetch || globalThis.fetch;
  }
  encrypt(payload) {
    const aesKey = crypto.randomBytes(16), iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-128-gcm', aesKey, iv);
    const ct = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final(), cipher.getAuthTag()]);
    const encKey = crypto.publicEncrypt({ key: this.publicKeyPem, padding: crypto.constants.RSA_PKCS1_OAEP_PADDING, oaepHash: 'sha256' }, aesKey);
    return { body: { encrypted_flow_data: ct.toString('base64'), encrypted_aes_key: encKey.toString('base64'), initial_vector: iv.toString('base64') }, aesKey, iv };
  }
  decrypt(b64, aesKey, iv) {
    const flipped = Buffer.from(iv.map((b) => b ^ 0xff));
    const buf = Buffer.from(b64, 'base64');
    const decipher = crypto.createDecipheriv('aes-128-gcm', aesKey, flipped);
    decipher.setAuthTag(buf.subarray(buf.length - 16));
    return JSON.parse(Buffer.concat([decipher.update(buf.subarray(0, buf.length - 16)), decipher.final()]).toString('utf8'));
  }
  /** One round trip. Returns the DECRYPTED response object; throws on transport/HTTP failure. */
  async exchange(url, payload) {
    const { body, aesKey, iv } = this.encrypt(payload);
    const res = await this.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) throw new Error(`ENDPOINT_HTTP_${res.status}:${text.slice(0, 200)}`);
    return this.decrypt(text.trim(), aesKey, iv);
  }
}

// ── the emulator ─────────────────────────────────────────────────────────────
function createEmulator(flowJson, opts) {
  const o = Object.assign({ action: 'navigate', screen: null, data: null, flowId: 'unknown', flowToken: '', onComplete: null, onExchange: null }, opts || {});
  const screensById = Object.fromEntries((flowJson.screens || []).map((s) => [s.id, s]));
  const routing = flowJson.routing_model || {};
  const st = { open: false, screen: null, data: {}, form: {}, screens: {}, log: [], pending: null, stack: [] };
  const settle = async () => { const p = st.pending; st.pending = null; return p ? p : { ok: true }; };

  const screenDef = () => screensById[st.screen];
  const ctx = () => ({ data: st.data, form: st.form, screens: st.screens });

  /** Walk visible components of the current screen, in order, resolving bindings. */
  function components(screen = screenDef()) {
    const out = [];
    const walk = (nodes, inForm) => {
      for (const c of nodes || []) {
        if (!c || typeof c !== 'object') continue;
        if (c.type && !SUPPORTED.has(c.type)) throw new Error('UNSUPPORTED_COMPONENT:' + c.type);
        if (c.visible !== undefined && !condition(c.visible, ctx())) continue;
        if (c.type === 'If') { walk(condition(c.condition, ctx()) ? c.then : c.else, inForm); continue; }
        if (c.type === 'Switch') { const v = String(resolve(c.value, ctx())); walk((c.cases || {})[v] || [], inForm); continue; }
        if (c.type === 'Form') {
          // init-values prefill the form once per screen visit
          if (c['init-values'] && !st.form.__init) { const iv = resolve(c['init-values'], ctx()); for (const k of Object.keys(iv)) if (st.form[k] === undefined && iv[k] !== undefined) st.form[k] = iv[k]; st.form.__init = true; }
          walk(c.children, true); continue;
        }
        out.push(c);
        if (c.children) walk(c.children, inForm);
      }
    };
    walk(screen.layout && screen.layout.children);
    return out;
  }
  const optionsOf = (c) => (resolve(c['data-source'], ctx()) || []).map((x) => ({ id: x.id, title: x.title, description: x.description, enabled: x.enabled !== false }));
  const label = (c) => resolve(c.label, ctx());
  function requiredUnmet() {
    return components().filter((c) => {
      if (!c.name) return false;
      const v = st.form[c.name];
      if (MEDIA_TYPES.has(c.type)) return (Array.isArray(v) ? v.length : 0) < pickerMin(c);   // min-uploaded-* ≥ 1 is "required"
      return FIELD_TYPES.has(c.type) && truthy(resolve(c.required, ctx())) && (v === undefined || v === '' || (Array.isArray(v) && !v.length));
    });
  }
  /** The Form's `error-messages` as they stand ({field: message}); {} when none. */
  function fieldErrors() {
    const out = {};
    const walk = (nodes) => { for (const c of nodes || []) if (c && c.type === 'Form' && c['error-messages']) Object.assign(out, resolve(c['error-messages'], ctx()) || {}); };
    walk(screenDef() && screenDef().layout && screenDef().layout.children);
    for (const k of Object.keys(out)) if (out[k] == null || out[k] === '') delete out[k];
    return out;
  }

  function probe() {
    if (!st.open) return { screen: null, text: '', items: [] };
    const texts = [], items = [];
    const s = screenDef();
    if (s.title) texts.push(String(s.title));
    const unmet = requiredUnmet().length > 0;
    const errors = fieldErrors();
    for (const c of components()) {
      if (TEXT_TYPES.has(c.type)) { const t = resolve(c.text, ctx()); if (t != null && t !== '') texts.push(Array.isArray(t) ? t.join('\n') : String(t)); }
      else if (OPTION_TYPES.has(c.type)) { const l = label(c); if (l) texts.push(String(l)); const cur = st.form[c.name]; for (const op of optionsOf(c)) { const row = op.description ? `${op.title} · ${op.description}` : op.title; items.push({ text: row, title: op.title, hay: row, disabled: !op.enabled, kind: 'option', name: c.name, id: op.id, selected: Array.isArray(cur) ? cur.includes(op.id) : cur === op.id }); } }
      else if (c.type === 'TextInput' || c.type === 'TextArea' || c.type === 'CalendarPicker' || c.type === 'DatePicker') items.push({ text: label(c) || c.name, disabled: false, kind: 'input', name: c.name, value: st.form[c.name] });
      else if (c.type === 'OptIn') items.push({ text: label(c) || c.name, disabled: false, kind: 'optin', name: c.name, value: !!st.form[c.name] });
      else if (MEDIA_TYPES.has(c.type)) { const v = st.form[c.name]; items.push({ text: label(c) || c.name, hay: [label(c), resolve(c.description, ctx())].filter(Boolean).join('\n'), disabled: false, kind: 'media', name: c.name, picker: c.type, required: pickerMin(c) > 0, count: Array.isArray(v) ? v.length : 0, value: Array.isArray(v) ? v.map((m) => m.file_name) : undefined }); }
      else if (c.type === 'EmbeddedLink') items.push({ text: resolve(c.text, ctx()), disabled: false, kind: 'link', action: c['on-click-action'] });
      else if (c.type === 'NavigationList') for (const it of resolve(c['list-items'], ctx()) || []) {
        // `text` is the row's title (what a probe reports); `hay` is EVERY string on the row — the
        // browser helper clicks whatever text it finds, and scripts tap a description ("Day 1 · p.2").
        const mc = it['main-content'] || {};
        const title = mc.title || it.title || it.id;
        items.push({ text: title, hay: [title, mc.description, mc.metadata, it.description].filter(Boolean).join('\n'), disabled: it.enabled === false, kind: 'nav', id: it.id, action: it['on-click-action'] || c['on-click-action'] });
      }
      else if (c.type === 'Footer') items.push({ text: label(c), disabled: unmet || truthy(resolve(c.enabled === undefined ? false : !c.enabled, ctx())), kind: 'footer', action: c['on-click-action'] });
    }
    // A refused answer's message sits under its field, as the client shows `error-messages`.
    for (const i of items) if (i.name && errors[i.name] && i.kind !== 'option') i.error = String(errors[i.name]);
    // `text` mirrors the browser dialog's innerText: the rows and options are on screen too, so a
    // script asserting on the screen text reads the same thing on both lanes.
    for (const i of items) texts.push(i.hay || String(i.text || ''));
    for (const k of Object.keys(errors)) texts.push(String(errors[k]));
    return { screen: st.screen, text: texts.join('\n'), items, errors };
  }

  const norm = (s) => String(s || '').trim().toLowerCase();
  // `id` picks a row by its own id — the quiz LESSONS list titles every row "28 Sep · Mathematics",
  // so a title click lands on the first of them (run 20260927-1742: eleven scenarios opened the wrong lesson).
  // `field` keeps the search to one component's options: the seal screen's three Dropdowns carry the same titles.
  function findItem(text, { exact = false, kinds = null, id = null, field = null } = {}) {
    const want = norm(text);
    const inField = (i) => field == null || i.name === field;
    if (id != null) return probe().items.find((i) => (!kinds || kinds.includes(i.kind)) && inField(i) && String(i.id) === String(id)) || null;
    return probe().items.find((i) => (!kinds || kinds.includes(i.kind)) && inField(i) && (exact ? (norm(i.text) === want || (i.title != null && norm(i.title) === want)) : (norm(i.text).includes(want) || norm(i.hay).includes(want))));
  }

  function enterScreen(id, data) {
    if (!screensById[id]) throw new Error('NO_SCREEN:' + id);
    if (st.screen) st.screens[st.screen] = { form: { ...st.form }, data: st.data };
    // The endpoint answering the screen the coach is on (a refused answer) refreshes its data in place: what was
    // typed stays, as on the phone. Any other screen is a new one on the stack, which back() pops.
    if (st.screen === id) { st.data = data || {}; st.log.push({ screen: id, refreshed: true }); components(); return; }
    if (st.screen) st.stack.push({ screen: st.screen, data: st.data, form: { ...st.form } });
    st.screen = id; st.data = data || {}; st.form = {};
    st.log.push({ screen: id });
    components();   // validates component support + applies init-values
  }

  /** The endpoint call every data_exchange / INIT makes. Applies {screen,data} or surfaces an error. */
  async function exchange(payload, action = 'data_exchange') {
    if (!o.transport || !o.endpointUrl) return { ok: false, err: 'NO_ENDPOINT:this Flow is data_exchange but no transport/endpointUrl was given' };
    const req = { version: '3.0', action, flow_token: o.flowToken, ...(action === 'data_exchange' ? { screen: st.screen, data: payload || {} } : {}) };
    let res;
    try { res = await o.transport.exchange(o.endpointUrl, req); } catch (e) { return { ok: false, err: 'ENDPOINT_FAILED:' + e.message.slice(0, 160) }; }
    if (o.onExchange) o.onExchange(req, res);
    // Meta's error reply is data.error_message (the bot's createErrorResponse), or an `error` with no screen. A reply that
    // names a screen is that screen, whatever its data holds: the field form refuses an answer with the same screen and
    // its own `error` / `has_error` text under the fields.
    if (res && res.data && (res.data.error_message || (res.data.error && !res.screen))) return { ok: false, err: 'ENDPOINT_ERROR:' + (res.data.error_message || res.data.error) };
    if (res && res.screen === 'SUCCESS' && (!screensById.SUCCESS || ((screensById.SUCCESS.data || {}).extension_message_response && res.data && res.data.extension_message_response))) {
      // Meta's reserved terminal screen, answered by an endpoint whose Flow JSON defines no SUCCESS
      // screen of its own: the client closes the Flow and sends a completion whose response_json is
      // extension_message_response.params (the transcript-quiz LESSON answers make/remake/done this
      // way). A Flow that DOES define SUCCESS (Settings: a Done footer) is entered like any screen, unless that screen
      // DECLARES extension_message_response (registration v5.1/v6, rules 11 + 14): WhatsApp closes on that too.
      const params = (res.data && res.data.extension_message_response && res.data.extension_message_response.params) || {};
      const done = { flowId: o.flowId, flowToken: o.flowToken, name: `flow_${o.flowId}`, response_json: params };
      st.open = false; st.log.push({ complete: params, via: 'SUCCESS' });
      if (o.onComplete) await o.onComplete(done);
      return { ok: true, screen: 'SUCCESS', completed: done };
    }
    if (res && res.screen) {
      if (st.screen && routing[st.screen] && !routing[st.screen].includes(res.screen) && res.screen !== st.screen) return { ok: false, err: `ROUTING_REFUSED:${st.screen}→${res.screen}` };
      enterScreen(res.screen, res.data || {});
      return { ok: true, screen: res.screen };
    }
    if (res && res.data) { st.data = { ...st.data, ...res.data }; return { ok: true, screen: st.screen }; }
    return { ok: false, err: 'ENDPOINT_RESPONSE_SHAPE:' + JSON.stringify(res).slice(0, 120) };
  }

  async function runAction(action) {
    if (!action || !action.name) return { ok: false, err: 'NO_ACTION' };
    const payload = resolve(action.payload || {}, ctx());
    if (action.name === 'navigate') {
      const next = action.next && action.next.name;
      if (!next) return { ok: false, err: 'NAVIGATE_NO_TARGET' };
      if (!(routing[st.screen] || []).includes(next)) return { ok: false, err: `ROUTING_REFUSED:${st.screen}→${next}` };
      enterScreen(next, { ...(st.data || {}), ...payload });
      return { ok: true, screen: next };
    }
    if (action.name === 'data_exchange') return exchange(payload, 'data_exchange');
    if (action.name === 'complete') {
      const pickers = components().filter((c) => MEDIA_TYPES.has(c.type) && Array.isArray(st.form[c.name]) && st.form[c.name].length).map((c) => c.name);
      const carried = pickers.filter((n) => JSON.stringify(action.payload || {}).includes('${form.' + n + '}'));
      if (carried.length) return { ok: false, err: 'PICKER_IN_COMPLETE_NOT_MODELLED:' + carried.join(',') };
      const params = (st.data && st.data.extension_message_response && st.data.extension_message_response.params) || null;
      const response_json = Object.keys(payload).length ? payload : (params || {});
      const done = { flowId: o.flowId, flowToken: o.flowToken, name: `flow_${o.flowId}`, response_json };
      st.open = false; st.log.push({ complete: response_json });
      if (o.onComplete) await o.onComplete(done);
      return { ok: true, completed: done };
    }
    if (action.name === 'open_url') return { ok: true, url: resolve(action.url, ctx()) };
    return { ok: false, err: 'UNKNOWN_ACTION:' + action.name };
  }

  return {
    async open() {
      st.open = true;
      if (o.action === 'data_exchange') {
        const r = await exchange(null, 'INIT');
        if (!r.ok) { st.open = false; throw new Error('FLOW_INIT_FAILED:' + r.err); }
      } else {
        const first = o.screen || (flowJson.screens[0] && flowJson.screens[0].id);
        enterScreen(first, o.data || {});
      }
      return probe();
    },
    isOpen: () => st.open,
    /** The current screen's data (read-only copy): what the endpoint sent, e.g. a check's session_id. */
    data: () => ({ ...(st.data || {}) }),
    /** A RAW data_exchange from the current screen with a payload no rendered control would send — what a
     *  stale or tampered client could post (a grade the picker no longer offers). Returns the endpoint's
     *  reply as-is and never moves the Flow; the screen-driving methods above stay the normal path. */
    async raw(payload) {
      if (!o.transport || !o.endpointUrl) return { ok: false, err: 'NO_ENDPOINT' };
      const req = { version: '3.0', action: 'data_exchange', flow_token: o.flowToken, screen: st.screen, data: payload || {} };
      try { return { ok: true, res: await o.transport.exchange(o.endpointUrl, req) }; }
      catch (e) { return { ok: false, err: 'ENDPOINT_FAILED:' + e.message.slice(0, 160) }; }
    },
    probe,
    /** Click a footer / link / nav item by (substring, case-insensitive) text — like flow-lib.clickText. */
    async click(text, opts = {}) {
      if (!st.open) return { ok: false, err: 'FLOW_CLOSED' };
      await settle();
      // Tapping a Dropdown / radio group's LABEL opens the picker on the phone; the options are
      // already in the probe here, so it is a successful no-op — scripts do this before picking.
      const want = norm(text);
      const field = components().find((c) => OPTION_TYPES.has(c.type) && norm(label(c)) && (opts.exact ? norm(label(c)) === want : norm(label(c)).includes(want)));
      if (field && !opts.id && !findItem(text, { exact: !!opts.exact, kinds: ['footer', 'link', 'nav', 'optin'] })) return { ok: true, clicked: String(label(field)) };
      // Footer/link/nav first (an action), then an option (a selection) — the browser helper clicks
      // whichever element carries the text, so scripts drive lists with flowClick as well as flowPick.
      const it = findItem(text, { exact: !!opts.exact, kinds: ['footer', 'link', 'nav', 'optin'], id: opts.id }) || findItem(text, { exact: !!opts.exact, kinds: ['option'], id: opts.id });
      if (!it) return { ok: false, err: 'NO_ITEM:' + text, seen: probe().items.map((i) => i.text) };   // what WAS on screen
      if (it.disabled) return { ok: false, err: 'DISABLED:' + it.text };
      if (it.kind === 'option') { const r = this.pick(it.text, { exact: true }); if (!r.ok) return r; const a = await settle(); return a.ok ? { ok: true, clicked: it.text } : a; }
      if (it.kind === 'optin') { st.form[it.name] = !st.form[it.name]; return { ok: true, clicked: it.text }; }
      if (it.kind === 'nav' && !it.action) return { ok: false, err: 'NAV_NO_ACTION:' + it.text };
      if (it.kind === 'nav' && it.id) st.form.__nav = it.id;
      const r = await runAction(it.action);
      // Same shape as flow-lib.clickText: {ok, clicked}. Where the click took the Flow is read
      // back through probe(); a completion is delivered through onComplete.
      return r.ok ? { ok: true, clicked: it.text } : r;
    },
    /** Select an option of a Dropdown / RadioButtonsGroup / CheckboxGroup / ChipsSelector by title — like flow-lib.pickOption.
     *  opts.field names the component when several carry the same titles. */
    pick(want, opts = {}) {
      if (!st.open) return { ok: false, err: 'FLOW_CLOSED' };
      const it = findItem(want, { exact: !!opts.exact, kinds: ['option'], field: opts.field || null });
      if (!it) return { ok: false, err: 'OPTION_ABSENT:' + want };
      if (it.disabled) return { ok: false, err: 'OPTION_DISABLED:' + it.text };
      const c = components().find((x) => x.name === it.name);
      if (c && MULTI_TYPES.has(c.type)) { const cur = Array.isArray(st.form[it.name]) ? st.form[it.name] : []; st.form[it.name] = cur.includes(it.id) ? cur.filter((x) => x !== it.id) : [...cur, it.id]; }
      else st.form[it.name] = it.id;
      // A component whose selection IS the submit (Teacher Training's module picker): run its
      // on-select-action now; settle()/click() await it, exactly as the phone submits on select.
      const sel = c && c['on-select-action'];
      if (sel && sel.name) { st.log.push({ select: it.name, id: it.id }); st.pending = runAction(sel); }
      return { ok: true, picked: it.text };
    },
    /** Type into the first EMPTY text input (or the one named/labelled in opts.field). */
    type(text, opts = {}) {
      if (!st.open) return { ok: false, err: 'FLOW_CLOSED' };
      const inputs = probe().items.filter((i) => i.kind === 'input');
      const target = opts.field ? inputs.find((i) => norm(i.name) === norm(opts.field) || norm(i.text) === norm(opts.field)) : inputs.find((i) => i.value === undefined || i.value === '');
      if (!target) return { ok: false, err: 'NO_EMPTY_INPUT' };
      st.form[target.name] = text;
      return { ok: true, typed: text };   // same shape as the browser api's flowType
    },
    /** The state of a button by label regex — like the browser api's flowState. */
    state(labelRe) {
      if (!st.open) return { found: false };
      const re = labelRe instanceof RegExp ? labelRe : new RegExp(labelRe, 'i');
      const it = probe().items.find((i) => i.kind === 'footer' && re.test(i.text));
      return it ? { found: true, text: it.text, disabled: it.disabled } : { found: false };
    },
    /** Pick files in a PhotoPicker / DocumentPicker on the current screen, as the coach does on the phone: each file
     *  is checked against the picker (count, size, type), encrypted with WhatsApp's media scheme, uploaded to
     *  `host` (opts.host, else the emulator's mediaHost: { put(buffer) → https url }), and held as the media
     *  object the client posts in data_exchange. files: [{ data?: Buffer, path?: string, fileName?, mime }]. */
    async attach(name, files, opts = {}) {
      if (!st.open) return { ok: false, err: 'FLOW_CLOSED' };
      const c = components().find((x) => MEDIA_TYPES.has(x.type) && x.name === name);
      if (!c) return { ok: false, err: 'NO_PICKER:' + name };
      const host = opts.host || o.mediaHost;
      if (!host || typeof host.put !== 'function') return { ok: false, err: 'NO_MEDIA_HOST:' + name };
      const list = Array.isArray(files) ? files : [files];
      if (list.length > pickerMax(c)) return { ok: false, err: `TOO_MANY:${list.length}>${pickerMax(c)}` };
      const allowed = c.type === 'PhotoPicker' ? PHOTO_MIMES : (c['allowed-mime-types'] || null);
      const capKb = Number(c['max-file-size-kb']) || 25600;
      const prepared = [];
      for (const f of list) {
        const data = f.data ? Buffer.from(f.data) : require('fs').readFileSync(f.path);
        const fileName = f.fileName || (f.path ? require('path').basename(f.path) : 'file');
        if (allowed && !allowed.includes(f.mime)) return { ok: false, err: 'MIME_NOT_ALLOWED:' + f.mime };
        if (data.length > capKb * 1024) return { ok: false, err: 'TOO_LARGE:' + fileName };
        prepared.push({ data, fileName });
      }
      const media = [];
      for (const f of prepared) {
        const { cdnFile, encryption_metadata } = encryptMedia(f.data);
        const cdn_url = await host.put(cdnFile, { fileName: f.fileName });
        media.push({ media_id: String(crypto.randomInt(1e9, 9e9)) + String(crypto.randomInt(1e6, 9e6)), file_name: f.fileName, cdn_url, encryption_metadata });
      }
      st.form[name] = media;
      st.log.push({ attach: name, files: media.length });
      return { ok: true, attached: media.length };
    },
    /** The labels of the required answers still empty on this screen — what holds the footer. */
    missing() { return st.open ? requiredUnmet().map((c) => String(label(c) || c.name)) : []; },
    /** The same, as { name, label, type }: a screen whose required fields share a label ("Level") is filled by name. */
    missingFields() { return st.open ? requiredUnmet().map((c) => ({ name: c.name, label: String(label(c) || c.name), type: c.type })) : []; },
    /** The client's back arrow: the previous screen with what was typed there. No request reaches the endpoint. */
    back() {
      if (!st.open) return { ok: false, err: 'FLOW_CLOSED' };
      const prev = st.stack.pop();
      if (!prev) return { ok: false, err: 'NO_BACK:' + st.screen };
      st.screens[st.screen] = { form: { ...st.form }, data: st.data };
      st.screen = prev.screen; st.data = prev.data; st.form = prev.form;
      st.log.push({ back: prev.screen });
      return { ok: true, screen: prev.screen };
    },
    exchange,
    settle,
    close() { st.open = false; },
    log: () => st.log.slice(),
    _debugSetScreen(id) { st.screen = id; st.data = st.data || {}; },
  };
}

module.exports = { createEmulator, FlowTransport, resolve, SUPPORTED, encryptMedia, evalCondition };
