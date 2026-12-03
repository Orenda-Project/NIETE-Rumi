/**
 * bd-t9mxp.1 — a document sent to a teacher whose 24-hour window has closed.
 *
 * Meta ACCEPTS a free-form document outside the window and refuses it later, on
 * the status webhook, with 131047. sendDocument therefore answers true, and the
 * caller files the sheet as sent. Measured (queue #457, prod, 23-30 Nov): 453 of
 * 1,782 documents refused — 417 quiz sheets, 37 attendance registers.
 *
 * The guard checks the window BEFORE the send (the same check quiz invites and
 * observe reports use, 131047 cache first) and, when it is closed, sends the
 * approved "tap to get it" template instead; the tap opens the window and
 * re-runs the delivery. No template configured = nothing is sent and the caller
 * hears `window_closed`, never a doomed send reported as delivered.
 */

const mockHasOpen = jest.fn();
const mockSendTemplate = jest.fn();
let mockSetting = null;

jest.mock('../../shared/services/quiz/quiz-delivery.service', () => ({
  _hasOpenMessageWindow: (...a) => mockHasOpen(...a),
}));
jest.mock('../../shared/services/whatsapp.service', () => ({
  sendTemplate: (...a) => mockSendTemplate(...a),
}));
jest.mock('../../shared/utils/logger', () => ({ logToFile: jest.fn() }));
jest.mock('../../shared/utils/structured-logger', () => ({ logEvent: jest.fn() }));
jest.mock('../../shared/config/supabase', () => ({
  from: jest.fn(() => {
    const chain = {
      select: () => chain,
      in: async () => (mockSetting === 'throw'
        ? { data: null, error: { message: 'down' } }
        : { data: mockSetting == null ? [] : [{ key: 'document_ready_window_template', value: mockSetting }], error: null }),
    };
    return chain;
  }),
}));

const Guard = require('../../shared/services/document-window-guard');

// Opaque to the guard: the letters form (no phone-shaped digit literal in fixtures).
const PHONE = '+92300FIXTURE1';
const base = (over = {}) => ({
  phone: PHONE, kind: 'quiz', ref: 'q-1', label: 'the quiz for Fractions', language: 'en',
  sendFree: jest.fn(async () => true), ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  Guard._resetCache();
  mockSetting = null;
  mockSendTemplate.mockResolvedValue(true);
});

describe('window open', () => {
  it('sends the document free-form, exactly as before', async () => {
    mockHasOpen.mockResolvedValue(true);
    const args = base();
    const out = await Guard.deliverDocument(args);
    expect(args.sendFree).toHaveBeenCalledTimes(1);
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(out).toEqual({ route: 'free', sent: true });
  });

  it('passes a refused free send through as not sent', async () => {
    mockHasOpen.mockResolvedValue(true);
    const out = await Guard.deliverDocument(base({ sendFree: jest.fn(async () => false) }));
    expect(out).toEqual({ route: 'free', sent: false });
  });
});

describe('window closed', () => {
  beforeEach(() => mockHasOpen.mockResolvedValue(false));

  it('never sends the document free-form', async () => {
    mockSetting = 'document_ready_v1';
    const args = base();
    await Guard.deliverDocument(args);
    expect(args.sendFree).not.toHaveBeenCalled();
  });

  it('sends the tap-to-get template with the label and a payload naming the document', async () => {
    mockSetting = 'document_ready_v1';
    const out = await Guard.deliverDocument(base());
    expect(out).toEqual({ route: 'template', sent: true });
    const [to, name, lang, components] = mockSendTemplate.mock.calls[0];
    expect(to).toBe(PHONE);
    expect(name).toBe('document_ready_v1');
    expect(lang).toBe('en');
    expect(components).toEqual([
      { type: 'body', parameters: [{ type: 'text', text: 'the quiz for Fractions' }] },
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: 'doc_ready_quiz_q-1' }] },
    ]);
  });

  it('sends Urdu teachers the ur template and anything else en', async () => {
    mockSetting = 'document_ready_v1';
    await Guard.deliverDocument(base({ language: 'ur' }));
    await Guard.deliverDocument(base({ language: 'sw' }));
    expect(mockSendTemplate.mock.calls[0][2]).toBe('ur');
    expect(mockSendTemplate.mock.calls[1][2]).toBe('en');
  });

  it('reports a refused template as not sent', async () => {
    mockSetting = 'document_ready_v1';
    mockSendTemplate.mockResolvedValue(false);
    const out = await Guard.deliverDocument(base());
    expect(out).toEqual({ route: 'template', sent: false, reason: 'template_refused' });
  });

  it('with no template switched on, sends nothing and says window_closed', async () => {
    const out = await Guard.deliverDocument(base());
    expect(mockSendTemplate).not.toHaveBeenCalled();
    expect(out).toEqual({ route: 'skipped', sent: false, reason: 'window_closed' });
  });

  it('treats an unreadable setting or a bad template name as off', async () => {
    mockSetting = 'throw';
    expect((await Guard.deliverDocument(base())).reason).toBe('window_closed');
    Guard._resetCache();
    mockSetting = 'Not A Name!';
    expect((await Guard.deliverDocument(base())).reason).toBe('window_closed');
    expect(mockSendTemplate).not.toHaveBeenCalled();
  });
});

describe('the tap payload', () => {
  it('round-trips kind and ref, and ignores other buttons', () => {
    expect(Guard.payloadFor('reg', 'staff_2026-11')).toBe('doc_ready_reg_staff_2026-11');
    expect(Guard.parseTap('doc_ready_quiz_q-1')).toEqual({ kind: 'quiz', ref: 'q-1' });
    expect(Guard.parseTap('doc_ready_reg_list-9_2026-11')).toEqual({ kind: 'reg', ref: 'list-9_2026-11' });
    expect(Guard.parseTap('observe_report_x')).toBeNull();
    expect(Guard.parseTap('doc_ready_quiz_')).toBeNull();
    expect(Guard.parseTap(undefined)).toBeNull();
  });
});

describe('a free send that throws', () => {
  it('is passed through to the caller, whose error handling it already was', async () => {
    mockHasOpen.mockResolvedValue(true);
    await expect(Guard.deliverDocument(base({ sendFree: jest.fn(async () => { throw new Error('media upload failed'); }) })))
      .rejects.toThrow('media upload failed');
  });
});

describe('the document_ready_v1 drafts (infrastructure/templates/drafts)', () => {
  const path = require('path');
  const load = (l) => require(path.join(__dirname, '../../../infrastructure/templates/drafts', `document_ready_v1_${l}.json`));
  it.each(['en', 'ur'])('%s: UTILITY, one variable inside the body, one QUICK_REPLY, inside Meta\'s caps', (l) => {
    const t = load(l);
    expect(t).toMatchObject({ name: 'document_ready_v1', category: 'UTILITY', language: l });
    const body = t.components.find((c) => c.type === 'BODY');
    expect(body.text.match(/\{\{\d+\}\}/g)).toEqual(['{{1}}']);
    expect(body.text).not.toMatch(/^\s*\{\{|\}\}\s*$/);
    expect(body.example.body_text).toHaveLength(1);
    expect([...body.text].length).toBeLessThanOrEqual(1024);
    const footer = t.components.find((c) => c.type === 'FOOTER');
    expect([...footer.text].length).toBeLessThanOrEqual(60);
    const buttons = t.components.find((c) => c.type === 'BUTTONS').buttons;
    expect(buttons).toHaveLength(1);
    expect(buttons[0].type).toBe('QUICK_REPLY');
    expect([...buttons[0].text].length).toBeLessThanOrEqual(25);
  });
  it('the catalog labels fill {{1}} in both languages', () => {
    expect(Guard.labelFor('docReadyQuizSheet', 'en', { topic: 'Fractions' })).toBe('Quiz sheet — Fractions');
    expect(Guard.labelFor('docReadyQuizSheet', 'ur', { topic: 'کسریں' })).toBe('سبق کی quiz شیٹ — کسریں');
    expect(Guard.labelFor('docReadyRegister', 'xx', { label: 'GGPS', month: 'November', year: 2026 }))
      .toBe('Attendance register — GGPS, November 2026');
  });
});
