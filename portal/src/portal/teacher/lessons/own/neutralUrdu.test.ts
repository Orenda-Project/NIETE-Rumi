import { describe, it, expect } from 'vitest';
import { collectCopy } from '../../../newui/checks/rules';
import { OWN } from './copy';
import { GOAL } from './goalCopy';
import { RATE } from './rateCopy';
import { UNIT } from './unitCopy';

/**
 * bd-gz8uro (Amena, 1 Dec: "neutral tones") — Make my own speaks to men and women teachers alike, and in one voice.
 * 1. No gendered second-person verb aimed at the teacher: آپ … سکتی/سکتے ہیں, چکی/چکے ہیں, پڑھائیں گی/گے, کرتی/کرتے ہیں.
 *    Use the آپ-imperative (چنیں، بدلیں) or an impersonal line (… ہو چکی ہیں، … جا سکتے ہیں) instead.
 * 2. No میرا / میری / میرے: every screen speaks to her as آپ (reflexive اپنا/اپنی/اپنے is fine). The phase name
 *    «میں کروں» (I do) is a fixed teaching term, not the app speaking.
 */
const ALL = { OWN: OWN.ur, GOAL: GOAL.ur, RATE: RATE.ur, UNIT: UNIT.ur };
const lines = () => Object.entries(ALL).flatMap(([name, ur]) => collectCopy(ur).map((c) => ({ at: `${name}.${c.path}`, text: c.text })));

// Second-person verb endings that carry a gender: -تی/-تے (habitual), -کی/-کے with چ (چکی/چکے), future -گی/-گے.
const GENDERED_YOU = /آپ[^۔؟]*?(?:سکتی|سکتے|سکیں گی|سکیں گے|چکی|چکے|[یئ]ں گی|[یئ]ں گے|تی ہیں|تے ہیں|رہی ہیں|رہے ہیں)/;
// A bare future in -یں گی (no آپ in the line, e.g. «دونوں کیسے پڑھائیں گی؟») still speaks to a woman.
const FEMININE_TO_HER = /(?:سکیں گی|ائیں گی|ئیں گی)(?=[\s۔؟،]|$)/;
// A quoted phase name («میں کروں، ہم کریں، آپ کریں») is a teaching term, not the app speaking to her.
const unquote = (t: string) => t.replace(/«[^»]*»/g, '…');
const FIRST_PERSON = /(?:^|\s)(?:میرا|میری|میرے)(?=\s|$)/;

describe('Make my own Urdu: neutral and in one voice (bd-gz8uro)', () => {
  it('no line speaks to the teacher with a gendered verb', () => {
    const bad = lines().filter((l) => GENDERED_YOU.test(unquote(l.text)) || FEMININE_TO_HER.test(l.text)).map((l) => `${l.at}: ${l.text}`);
    expect(bad).toEqual([]);
  });

  it('no line speaks as "I" (میرا/میری/میرے): آپ throughout', () => {
    const bad = lines().filter((l) => FIRST_PERSON.test(l.text)).map((l) => `${l.at}: ${l.text}`);
    expect(bad).toEqual([]);
  });

  it('the portal word for a plan stays «لیسن پلان» on the buttons that name it', () => {
    expect(OWN.ur.makeMyPlan).toContain('لیسن پلان');
    expect(OWN.ur.changeMyPlan).toContain('لیسن پلان');
    expect(OWN.ur.myOwnPlans).toContain('لیسن پلان');
  });
});
