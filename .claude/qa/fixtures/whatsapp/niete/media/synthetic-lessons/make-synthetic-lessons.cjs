#!/usr/bin/env node
/* Generates the SYNTHETIC classroom recordings the coaching mock lane uploads for the v10 "thing to try" scenarios
 * (coaching.feature COA97–COA101, bd-kbo9h0.31.29):
 *   SYNTHETIC_g2_english_skip_partner.ogg — a Grade 2 English lesson taught from the plan grade_2_english_ch1_seg2
 *       ("Use phonics as their main strategy": Pinky and Aisha, Chunk-Blend-Check) with the We Do partner talk
 *       left out: the teacher reads, models chunking, then goes straight to individual work.
 *   SYNTHETIC_g2_english_did_partner.ogg  — the same lesson taught again WITH the partner talk: the warm-up's "tell
 *       your partner one sentence", and the We Do ("I'm ___. What do you like to eat?", the 'o'-word hunt together).
 *   SYNTHETIC_g5_english.ogg              — a Grade 5 English lesson (grade_5_english_ch1_seg1 topic, a different
 *       grade), for "a recording in another grade leaves my thing to try alone".
 *
 * Why synthetic: there is no real classroom recording of these lessons we may ship in a public repo, and a real
 * person's recording is never used. These are text-to-speech renderings of the fictional scripts below (one teacher
 * voice, two child voices), so the bot's real pipeline transcribes, analyses and grades them against the plan
 * (recorded once into the cassette library like any vendor answer). Nothing about the verdicts is scripted: the
 * fidelity grader and the thing-to-try judge decide from the transcript. No real teacher or child is named.
 * Rendered with macOS `say` (free, offline, unmistakably synthetic voices); TTS_ENGINE=openai uses gpt-4o-mini-tts with
 * OPENAI_API_KEY (or KEYS_FILE) instead. Regenerate with   node make-synthetic-lessons.cjs [name…]   (needs ffmpeg).
 * Guard: .claude/qa/shared/test_niete_synthetic_lessons.js. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const HERE = __dirname;
const ENGINE = process.env.TTS_ENGINE || 'say';
const VOICES = {
  say: { teacher: 'Samantha', child: 'Flo (English (US))', child2: 'Junior', class: 'Tessa' },
  openai: { teacher: 'sage', child: 'nova', child2: 'echo', class: 'shimmer' },
};
const VOICE = VOICES[ENGINE] || VOICES.say;
const PAUSE_S = 3;   // between turns: a classroom is not a podcast, and it lifts each lesson past five minutes

const OPENING = [
  ['teacher', 'Good morning, class two. Sit down please. Today we are reading the story of Pinky and Aisha on page three. Before we open the book, let us remember yesterday\'s four feeling words.'],
  ['teacher', 'I say the meaning, you all say the word together. Nervous about new people?'],
  ['class', 'Shy!'],
  ['teacher', 'A helpful piece of advice?'],
  ['class', 'Tip!'],
  ['teacher', 'Sad about someone who is far away?'],
  ['class', 'Miss!'],
  ['teacher', 'A person you trust?'],
  ['class', 'Friend!'],
  ['teacher', 'Very good. Look at the board. I have written three things: chunk it, blend it, check it. And three new words: chat, mango, and Multan. A chat is a short friendly talk between two people. A mango is the sweet yellow fruit we eat in summer. Multan is a city in Pakistan. Say them after me: chat.'],
  ['class', 'Chat.'],
  ['teacher', 'Man-go.'],
  ['class', 'Mango.'],
  ['teacher', 'Mul-tan.'],
  ['class', 'Multan.'],
  ['teacher', 'Today a new girl, Aisha, comes to Pinky\'s class. Why might Pinky feel shy to say hello? Who can guess? Yes, Sana.'],
  ['child', 'Because she does not know her.'],
  ['teacher', 'Good guess. Because she does not know her yet. Now open your books to page three and listen while I read.'],
  ['teacher', 'One sunny day, Aisha, a new girl, sat in Pinky\'s class. Pinky wanted to say hello but felt a bit shy. Sir Riaz gave Pinky a tip. Say your name, then ask her something about herself. So Pinky said, I am Pinky. Where is your home? Aisha smiled and said, my old home is in Multan, but now I live in Taleemabad.'],
  ['teacher', 'Now watch me. This is a long word: Taleemabad. When a word is hard, I do not guess from the picture. First I chunk it. Ta. Leem. A. Bad. Then I blend it together: Taleemabad. Then I check: does it make sense in the sentence? Now I live in Taleemabad. Yes, it is the name of a place. So it makes sense.'],
  ['teacher', 'What are the three things we do with a hard word? Chunk it, then what, then what? Bilal.'],
  ['child2', 'Chunk it, blend it, check it.'],
  ['teacher', 'Excellent. Chunk it, blend it, check it. Let us clap the chunks together. Ta, leem, a, bad.'],
  ['class', 'Ta, leem, a, bad. Taleemabad.'],
];

// the warm-up as the plan asks it (m1): after the chorus, each child tells a partner one sentence with one of the words
const WARMUP_PARTNER = [
  ['teacher', 'Now turn to your partner. Tell your partner one sentence about your own life using one of the four words. Shy, tip, miss or friend. Go.'],
  ['child', 'I miss my grandmother in the village.'],
  ['child2', 'My friend helps me with maths.'],
  ['teacher', 'I heard lovely sentences. Ayesha told her partner she misses her grandmother. Hamza said his friend helps him. Well done, everyone.'],
];
const at = (lines, after, insert) => { const i = lines.findIndex((l) => l[1] === after); return [...lines.slice(0, i + 1), ...insert, ...lines.slice(i + 1)]; };

const PARTNER = [
  ['teacher', 'Now we will practise together. Let us read the mango lines again and hunt for words with the letter o. Read with me: Do you like mangoes? Yes, I love mangoes, so let us share them at home.'],
  ['class', 'Do you like mangoes? Yes, I love mangoes, so let us share them at home.'],
  ['teacher', 'Which words have an o? I will circle them on the board. Sana?'],
  ['child', 'Do. And you. And mangoes.'],
  ['teacher', 'Yes. Bilal, any more?'],
  ['child2', 'So. And home.'],
  ['teacher', 'Very good. Six words: to, do, you, mangoes, so, home. Now turn to your partner. Partner A, say your own name like Pinky did, and ask your partner what they like to eat, like Aisha\'s mangoes. Partner B, listen first, then answer and ask back. I am Sana. What do you like to eat? Go.'],
  ['child', 'I am Sana. What do you like to eat?'],
  ['child2', 'I like rice! What about you?'],
  ['child', 'I like mangoes!'],
  ['teacher', 'I heard a lovely pair here. Sana said her name, then asked a question, and Bilal listened before he answered. Now swap. Partner B, you start this time.'],
  ['child2', 'I am Bilal. What do you like to eat?'],
  ['child', 'I like bread and eggs. What about you?'],
  ['teacher', 'Good listening, both of you. Everyone, how many o words did we find in just these two sentences? Say one of them.'],
  ['class', 'Six. Home! Mangoes!'],
];


// The rest of a real period: the bot analyses a lesson of 15 minutes or more (shorter is answered "send a longer
// recording"), so each lesson is a whole one — a second reading, a phonics drill, seat work with the teacher going
// round (['pause', s] is classroom quiet while children write), and a review.
const READ_AGAIN = [
  ['teacher', 'Now we will read the whole page together, one sentence at a time. I read first, then you read after me. One sunny day, Aisha, a new girl, sat in Pinky\'s class.'],
  ['class', 'One sunny day, Aisha, a new girl, sat in Pinky\'s class.'],
  ['teacher', 'Pinky wanted to say hello but felt a bit shy.'],
  ['class', 'Pinky wanted to say hello but felt a bit shy.'],
  ['teacher', 'At break time, Sir Riaz said, Pinky, here is a tip. Say your name first, then ask her a question about herself.'],
  ['class', 'At break time, Sir Riaz said, Pinky, here is a tip. Say your name first, then ask her a question about herself.'],
  ['teacher', 'Pinky walked to Aisha and said, Hello, I am Pinky. Where is your home?'],
  ['class', 'Hello, I am Pinky. Where is your home?'],
  ['teacher', 'Aisha smiled. My old home is in Multan. Now I live in Taleemabad. Do you like mangoes? Multan has the best mangoes.'],
  ['class', 'My old home is in Multan. Now I live in Taleemabad. Do you like mangoes? Multan has the best mangoes.'],
  ['teacher', 'Pinky laughed. Yes, I love mangoes! So they shared their lunch and talked until the bell rang. By the end of the day, they were good friends.'],
  ['class', 'Yes, I love mangoes! So they shared their lunch and talked until the bell rang. By the end of the day, they were good friends.'],
  ['teacher', 'Lovely reading. Who felt shy at the start of the story? Ayesha.'],
  ['child', 'Pinky felt shy.'],
  ['teacher', 'Yes. And who gave Pinky the tip? Hamza.'],
  ['child2', 'Sir Riaz.'],
  ['teacher', 'Good. And where did Aisha live before? Everyone.'],
  ['class', 'Multan!'],
];
const DRILL = [
  ['teacher', 'Now let us practise chunk it, blend it, check it with more long words from the page. The first word is classmate. Chunk it with me. Class.'],
  ['class', 'Class.'],
  ['teacher', 'Mate.'],
  ['class', 'Mate.'],
  ['teacher', 'Blend it.'],
  ['class', 'Classmate.'],
  ['teacher', 'Check it. Does classmate make sense? A classmate is a friend in your class. Yes. Next word: conversation. Con. Ver. Sa. Tion.'],
  ['class', 'Con, ver, sa, tion. Conversation.'],
  ['teacher', 'A conversation is when two people talk to each other, like Pinky and Aisha. Next word: Pakistan. Pa. Kis. Tan.'],
  ['class', 'Pa, kis, tan. Pakistan.'],
  ['teacher', 'Next word: sunny. Sun. Ny.'],
  ['class', 'Sun, ny. Sunny.'],
  ['teacher', 'And the last one, a hard one: friendship. Friend. Ship.'],
  ['class', 'Friend, ship. Friendship.'],
  ['teacher', 'Excellent. Now I will say a word in chunks and you blend it. Lunch. Time.'],
  ['class', 'Lunchtime.'],
  ['teacher', 'Break. Fast.'],
  ['class', 'Breakfast.'],
  ['teacher', 'Some. Times.'],
  ['class', 'Sometimes.'],
  ['teacher', 'Very good, class two. When you read alone and you find a hard word, what will you do? Ayesha.'],
  ['child', 'Chunk it, blend it, check it.'],
  ['teacher', 'And will you guess from the picture?'],
  ['class', 'No!'],
];
const SEATWORK = [
  ['teacher', 'Copies open. Write the date at the top. Write the answers in full sentences. I will come round to see your work.'],
  ['pause', 40],
  ['teacher', 'Good, Ayesha, your handwriting is neat. Remember the capital letter at the start.'],
  ['pause', 40],
  ['teacher', 'Hamza, which word are you stuck on? Multan. Chunk it. Mul. Tan. Good, now write it.'],
  ['pause', 40],
  ['teacher', 'Row two, sit properly please. Pencils, not pens.'],
  ['pause', 40],
  ['teacher', 'Zara, you circled the word old. Does old have an o? Yes it does. Well done.'],
  ['pause', 40],
  ['teacher', 'Five more minutes. If you have finished, read the story again quietly.'],
  ['pause', 40],
  ['teacher', 'Usman, read me your answer. Aisha felt sad because she missed her friends in Multan. Very good, that is a full sentence.'],
  ['pause', 40],
  ['teacher', 'Remember, a sentence starts with a capital letter and ends with a full stop.'],
  ['pause', 40],
  ['teacher', 'Two more minutes, class two.'],
  ['pause', 40],
  ['teacher', 'Pencils down please. Eyes on me.'],
];
const REVIEW = [
  ['teacher', 'Let us check the o words together. From where is your home to the end of the story. Hands up. Usman.'],
  ['child2', 'Home.'],
  ['teacher', 'Yes. Zara.'],
  ['child', 'Old, and Multan has no o. No, Multan has no o.'],
  ['teacher', 'Good checking, Zara. Multan has a u, not an o. Who has another?'],
  ['child2', 'Now. And good.'],
  ['teacher', 'Now and good. Well done. Ten o words altogether. Tick them in your copy if you found them.'],
  ['pause', 10],
  ['teacher', 'Now tell me, why was Aisha sad about Multan? Hamza.'],
  ['child2', 'Because she left her old friends there.'],
  ['teacher', 'Yes. Even with a new friend, she still misses her old home. Have you ever moved to a new school or a new house? How did you feel?'],
  ['child', 'I felt shy when I came to this school.'],
  ['teacher', 'Thank you for sharing, Ayesha. Many people feel shy when they are new.'],
];

const SKIP = [
  ['teacher', 'Good. We do not have much time today, so we will go straight to your own work. Everyone, work alone and quietly. No talking to your neighbour.'],
];

const CLOSING = [
  ['teacher', 'Read the last part about Multan quietly to yourself. Then answer in your copy: why do you think Aisha felt sad about Multan, even with a new friend? Circle every o word from where is your home to the end of the story.'],
  ['teacher', 'Bilal, you are stuck? Read one sentence at a time and ask yourself, do I see an o? Home. Is there an o?'],
  ['child2', 'Yes. Home has o.'],
  ['teacher', 'Good, circle it. Sana, why did Aisha feel sad?'],
  ['child', 'Because she misses her old home and her old friends.'],
  ['teacher', 'Very good. She still misses her old home. Now, in your own words, what was Sir Riaz\'s tip that helped Pinky? Not the book\'s words. Your own words. Bilal?'],
  ['child2', 'Say your name, then ask a question.'],
  ['teacher', 'Yes. Introduce yourself, then ask a question. Last question for everyone, write one letter. Which is the best way to help a shy new classmate? A, say your name and ask them something. B, wait for them to talk first. C, ignore them. D, laugh at them. Show me your copies.'],
  ['class', 'A!'],
  ['teacher', 'A. Say your name and ask them something. For homework, find three words with the letter o in the opening lines on page three. Hard word? Chunk it, blend it, check it makes sense. Well done today, class two.'],
];

const G5 = [
  ['teacher', 'Good morning, class five. Today we begin chapter one. Our lesson is about reading a story and finding its main idea. Open your books to the first story, please.'],
  ['teacher', 'Before we read, look at the title and the picture. What do you think this story is about? Hamza.'],
  ['child2', 'I think it is about a boy who helps his village.'],
  ['teacher', 'A good prediction, from the title and the picture. Let us read and check. I will read the first paragraph, then you will read the next one together.'],
  ['teacher', 'Ali lived in a small village near the river. Every morning he walked two kilometres to school. One day after the rain, the path was covered with mud, and the little children could not cross it.'],
  ['class', 'Ali found some old bricks and stones. With his friends, he laid them across the mud, one by one, until the children could walk to school again.'],
  ['teacher', 'Very good reading. Now, what is the main idea of this story? Not one small detail. The big idea. Think for a moment. Zainab?'],
  ['child', 'The main idea is that Ali helped the children cross the mud.'],
  ['teacher', 'Good. Can you say it in a bigger way? What does the story teach us?'],
  ['child', 'That we can solve a problem if we work together.'],
  ['teacher', 'Excellent. The detail is the bricks and stones. The main idea is working together to solve a problem. Write on the board with me: main idea, the big message. Details, the small facts that support it.'],
  ['teacher', 'Let us practise once more with the second paragraph. Listen. The next week, the village elders saw the brick path. They were proud of the children. They brought sand and cement, and together everyone built a strong path that would not wash away in the rain.'],
  ['teacher', 'Turn to the person next to you. Tell them the main idea of this paragraph in one sentence. Then tell them one detail. Thirty seconds each.'],
  ['child', 'The main idea is the whole village helped to make a strong path.'],
  ['child2', 'One detail is they brought sand and cement.'],
  ['teacher', 'I heard good answers. Who can tell me the difference between a main idea and a detail? Zainab.'],
  ['child', 'The main idea is what the whole paragraph is about. A detail is one small fact.'],
  ['teacher', 'Exactly right. Now some hard words from the story. Elders. Who are elders? Hamza.'],
  ['child2', 'The old people of the village who make decisions.'],
  ['teacher', 'Yes. And cement? Cement is a grey powder that becomes hard like stone when you mix it with water and sand. Read these words with me: elders, cement, village, kilometres.'],
  ['class', 'Elders, cement, village, kilometres.'],
  ['teacher', 'Now open your copies. Write the main idea in one sentence, and two details from the story that support it. You have ten minutes.'],
  ['teacher', 'Hamza, read me your main idea.'],
  ['child2', 'Ali and his friends worked together to make a path for the children.'],
  ['teacher', 'Good. And one detail?'],
  ['child2', 'The path was covered with mud after the rain.'],
  ['teacher', 'Yes, that is a supporting detail. Class, for homework, read the second story and write its main idea in one sentence. Well done today, class five.'],
];


const G5_MORE = [
  ['teacher', 'Before we finish, let us read the whole story once more, all together, with expression.'],
  ['class', 'Ali lived in a small village near the river. Every morning he walked two kilometres to school. One day after the rain, the path was covered with mud, and the little children could not cross it.'],
  ['class', 'Ali found some old bricks and stones. With his friends, he laid them across the mud, one by one, until the children could walk to school again.'],
  ['class', 'The next week, the village elders saw the brick path. They were proud of the children. They brought sand and cement, and together everyone built a strong path that would not wash away in the rain.'],
  ['teacher', 'Very good. Now some vocabulary work. I will say a meaning, you find the word in the story. Very old people who lead a village.'],
  ['class', 'Elders.'],
  ['teacher', 'Wet, soft earth after rain.'],
  ['class', 'Mud.'],
  ['teacher', 'A grey powder that becomes hard like stone.'],
  ['class', 'Cement.'],
  ['teacher', 'A small road for walking.'],
  ['class', 'Path.'],
  ['teacher', 'Good. Now write one sentence of your own with each of these four words. Work on your own.'],
  ['pause', 75],
  ['teacher', 'Hamza, read me your sentence with elders.'],
  ['child2', 'The elders of my village meet in the evening.'],
  ['teacher', 'A good sentence. Keep going.'],
  ['pause', 75],
  ['teacher', 'Zainab, remember the full stop.'],
  ['pause', 75],
  ['teacher', 'Three more minutes.'],
  ['pause', 75],
  ['teacher', 'Some of you wrote, the path was mud. Better: the path was covered with mud. Fix it if you need to.'],
  ['pause', 75],
  ['teacher', 'Pencils down. Who will read a sentence with cement? Zainab.'],
  ['child', 'My father used cement to fix our wall.'],
  ['teacher', 'Excellent. Now let us think about the story. Why do you think the elders were proud? Hamza.'],
  ['child2', 'Because the children solved the problem themselves.'],
  ['teacher', 'Yes. The children did not wait for someone else. What would you do if the path to our school was covered with mud?'],
  ['child', 'I would tell the teacher and help to put stones.'],
  ['teacher', 'A helpful answer. Remember, main idea is the big message. Details support it.'],
  ['pause', 60],
  ['teacher', 'Let us play a quick game. I will read a sentence. If it is a main idea, stand up. If it is a detail, stay sitting. Ali walked two kilometres to school.'],
  ['class', 'Detail!'],
  ['teacher', 'Working together can solve a big problem.'],
  ['class', 'Main idea!'],
  ['teacher', 'They brought sand and cement.'],
  ['class', 'Detail!'],
  ['teacher', 'Well done. You understand the difference very well. Now copy the homework from the board into your diaries.'],
  ['pause', 75],
  ['teacher', 'Homework: read the second story and write its main idea in one sentence, and two details that support it. Thank you, class five.'],
];

const SCRIPTS = {
  SYNTHETIC_g2_english_skip_partner: [...OPENING, ...READ_AGAIN, ...DRILL, ...SKIP, ...SEATWORK, ...CLOSING, ...REVIEW],
  SYNTHETIC_g2_english_did_partner: [...at(OPENING, 'Friend!', WARMUP_PARTNER), ...READ_AGAIN, ...DRILL, ...PARTNER, ...SEATWORK, ...CLOSING, ...REVIEW],
  SYNTHETIC_g5_english: [...G5, ...G5_MORE],
};
module.exports = { SCRIPTS, VOICE, PAUSE_S };

function key() {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  try { const m = fs.readFileSync(process.env.KEYS_FILE, 'utf8').match(/^OPENAI_API_KEY=["']?([^"'\n]+)/m); return m && m[1]; } catch (_) { return null; }
}

async function sayTts(text, voice, out) {
  const aiff = out.replace(/\.mp3$/, '.aiff');
  execFileSync('say', ['-v', voice, '-r', voice === VOICE.teacher ? '165' : '175', '-o', aiff, text]);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', aiff, '-ar', '24000', '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', out]);
}

async function tts(text, voice, out, KEY) {
  if (ENGINE === 'say') return sayTts(text, voice, out);
  const r = await fetch('https://api.openai.com/v1/audio/speech', {
    method: 'POST',
    headers: { Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice, input: text, response_format: 'mp3',
      instructions: voice === VOICE.teacher ? 'A primary-school teacher speaking clearly to a class of young children.' : 'A young child answering in class.' }),
  });
  if (!r.ok) throw new Error(`tts ${r.status}: ${(await r.text()).slice(0, 200)}`);
  fs.writeFileSync(out, Buffer.from(await r.arrayBuffer()));
}

if (require.main === module) {
  (async () => {
    const KEY = ENGINE === 'say' ? 'unused' : key();
    if (!KEY) { console.error('OPENAI_API_KEY (or KEYS_FILE with it) is required'); process.exit(2); }
    const only = process.argv.slice(2);
    const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'synthetic-lesson-'));
    const pause = path.join(tmp, 'pause.mp3');
    execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(PAUSE_S), '-c:a', 'libmp3lame', '-b:a', '64k', pause]);
    for (const [name, lines] of Object.entries(SCRIPTS)) {
      if (only.length && !only.includes(name)) continue;
      const parts = [];
      for (let i = 0; i < lines.length; i++) {
        const [who, text] = lines[i];
        if (who === 'pause') {   // classroom quiet: children writing
          const q = path.join(tmp, `${name}-${String(i).padStart(3, '0')}-quiet.mp3`);
          execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'anoisesrc=r=24000:a=0.002:c=pink', '-t', String(text), '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '64k', q]);
          parts.push(q); continue;
        }
        const f = path.join(tmp, `${name}-${String(i).padStart(3, '0')}.mp3`);
        await tts(text, VOICE[who], f, KEY);
        parts.push(f, pause);
      }
      const list = path.join(tmp, `${name}.txt`);
      fs.writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
      const out = path.join(HERE, `${name}.ogg`);
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
        '-c:a', 'libopus', '-b:a', '32k', '-ac', '1', '-ar', '48000', out]);
      console.log('wrote', path.relative(process.cwd(), out), fs.statSync(out).size, 'bytes');
    }
  })().catch((e) => { console.error(e.message); process.exit(1); });
}
