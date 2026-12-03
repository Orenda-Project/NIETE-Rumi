/**
 * The video after a practice round (A/B test ict-quiz-practice-door, arm B; bd-ek4vxb.5.2). When finish names a
 * reviewed, topic-matched video (result.video), the round's result offers "Watch a short video"; a tap opens it the
 * way the quiz page's own video list does (videos/start → /q/<code>). No video named, no button. Sends nothing.
 * Runs the whole shipped page in the harness's vm.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { page, flush } = require('./wq-page-harness');

const PD_JS = path.join(__dirname, '..', 'public', 'wq', 'wq-practice.js');
const CHILD = { first: 'Zara', chip: 'c1', animal: 'owl' };
const RESULT = { card: { first: 'Zara', animal: 'owl', correct: 3, total: 5, stars: 3 }, challenge_code: 'CHAL12', score: { correct: 3, total: 5 }, practice_door: { rounds_left: 2 } };
const store = { wq_s_TEST: { st: 's1', child: CHILD, answers: {}, queue: [], result: RESULT, vdone: true } };
const Q = (i) => ({ qid: `p${i}`, text: `Which word in line ${i} describes a thing?`, options: { A: 'red', B: 'run', C: 'cat' } });
const ROUND = { round_id: 'r1', questions: [1, 2, 3, 4, 5].map(Q), rounds_left: 1 };
const VID = '434359d2-7cdb-4366-8477-c07be166faea';
const items = [1, 2, 3, 4, 5].map((i) => ({ qid: `p${i}`, chosen: 'A', correct: 'A', right: true, worked: null }));
const RES = { score: 5, total: 5, items };
const RES_V = { ...RES, video: { vid: VID, title: 'Words That Describe Nouns' } };
const START = (url, init) => (JSON.parse(init.body).topics ? ROUND : { topics: ['Adjectives'], rounds_left: 2 });

async function finished(lang, res, extra = {}) {
  const p = page({ lang, store, api: { 'practice/start': START, 'practice/finish': res, ...extra } });
  vm.runInContext(fs.readFileSync(PD_JS, 'utf8'), p.ctx);
  p.wq.card();
  p.els['#wq-pd-go'].fire('click');
  await flush(); await flush();
  p.els['#wq-pd-start'].fire('click');
  await flush(); await flush();
  for (let i = 1; i <= 5; i += 1) p.els['#wq-pd-o-A'].fire('click');
  await flush(); await flush();
  return p;
}
const posts = (p) => p.fetches.filter((f) => f.url === '/api/wq/videos/start').map((f) => JSON.parse(f.init.body));

test('EN: a named video → "Watch a short video" with its title; a tap opens it', async () => {
  const p = await finished('en', RES_V, { 'videos/start': { code: 'VID123' } });
  const h = p.html();
  expect(h).toContain('id="wq-pd-video"');
  expect(h).toContain('Watch a short video');
  expect(h).toContain('Words That Describe Nouns');
  p.els['#wq-pd-video'].fire('click');
  await flush(); await flush();
  expect(posts(p)).toEqual([{ code: 'TEST', st: 's1', vid: VID }]);
  expect(p.hist.assigned).toEqual(['/q/VID123']);
});
test('UR: the label in Urdu', async () => {
  expect((await finished('ur', RES_V)).html()).toContain('ایک چھوٹی ویڈیو دیکھیں');
});
test('no video named: no button, nothing asked', async () => {
  const p = await finished('en', RES);
  expect(p.html()).not.toContain('wq-pd-video');
  expect(posts(p)).toEqual([]);
});
test('the video cannot be opened: a toast, and the result stays', async () => {
  const p = await finished('en', RES_V, { 'videos/start': { __status: 404, error: 'not_found' } });
  p.els['#wq-pd-video'].fire('click');
  await flush(); await flush();
  expect(p.toasts().length).toBe(1);
  expect(p.hist.assigned).toEqual([]);
  expect(p.html()).toContain('id="wq-pd-video"');
});
