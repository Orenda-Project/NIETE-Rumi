// The coach's Learning assessment (child test, SA engine). Mirrors what the relay
// returns under /api/portal/leader/child-test/sa; nothing here adds a default.

export type SaSchool = {
  schoolId: string;
  name: string;
  visitId: string | null;
  observedGrade: number | null;
  visitToday: boolean;
  /** the school's EMIS and sector, for the search box and the row's second line (null when the school has none) */
  emis?: string | null;
  region?: string | null;
  /** sa_all_grades: the grade the coach named for this school's list (1–5); absent = today's grade rotation */
  grade?: number;
  /** sa_r19_practice_first: a practice (test) school, listed first; absent with the switch off */
  practice?: boolean;
  /** sa_rdf_auto_only: the school's programme is on the switch's list (ICT): no part to pick, the child takes RDF auto; absent with it off */
  rdfAutoOnly?: boolean;
};

export type SaOutcome = "present" | "absent" | "refused";

export type SaBlock = "B1" | "B2" | "B3" | "B4" | "B5" | "full" | "rdf" | "rdf_auto" | "rdf_manual";

/** The page's switches for this coach (GET …/sa/switches); each is off unless its row names them. */
export type SaSwitches = {
  handbackV2: boolean;
  micRequired: boolean;
  coachPicksBlock: boolean;
  rdfForm: boolean;
  resultsView: boolean;
  /** sa_rdf_w3_forms: the RDF entry is two, RDF auto and RDF manual */
  rdfW3Forms?: boolean;
  /** A child the engine refused (its voice was not ready) is not Stopped: the row stays open (RULING #51). */
  voiceGateV2: boolean;
  /** round 8 (components/assess/offlineReady.ts): sa_r8_offline_first, sa_r8_offline_prep, sa_r8_fast_start */
  r8OfflineFirst?: boolean;
  r8OfflinePrep?: boolean;
  r8FastStart?: boolean;
  /** sa_r8_ios_mic (components/assess/AssessPreflight.tsx): the mic check's AudioContext made in the tap; Play it again */
  iosMic?: boolean;
  /** sa_r12_rdf_mic_check (pages/LeaderAssess.tsx): RDF greyed for want of a heard microphone offers the check again */
  rdfMicCheck?: boolean;
  /** sa_r28_mic_unknown (components/assess/AssessPreflight.tsx): "I heard it" only above the level floor */
  r28MicUnknown?: boolean;
  /** sa_resume_repick: a resumed child's part can be chosen again on the card; the visit clock skips earlier sittings */
  resumeRepick?: boolean;
  /** sa_all_grades: the coach names Grade 1–5 after the school */
  allGrades?: boolean;
  /** sa_add_child: the coach can add a child who is not on the roster to the open list */
  addChild?: boolean;
  /** sa_ur_fit: every Urdu word whole and inside its box on these pages (lib/assess/urFit.ts) */
  urFit?: boolean;
  /** sa_example_dashboard: the example results dashboard (synthetic students); the server reports it on sandbox only */
  exampleDashboard?: boolean;
  /** sa_real_dashboard: the same dashboard on this tier's real sessions (the coach's own; a results admin's every coach's) */
  realDashboard?: boolean;
  /** sa_review_page: the visit review, one session item by item with a reviewer's mark per item */
  reviewPage?: boolean;
  /** sa_end_test_restart: the corner End test works; an ended child stays on the list with Restart test */
  endTestRestart?: boolean;
  /** sa_end_section: coach-led (RDF manual) End this section skips to the next section */
  endSection?: boolean;
  /** sa_r20_auto_end_section: End this section in RDF auto too (with endSection) */
  r20AutoEndSection?: boolean;
  /** sa_dash_filters: the dashboard's mode / date / coach filters and every skip and stop by type and coach */
  dashFilters?: boolean;
  /** sa_cwpm: every words-per-minute number is labelled CWPM (correct words per minute), with its formula */
  cwpm?: boolean;
  /** sa_voice_stream: the engine streams clips a phone cannot keep; "Get ready for offline" on an iPhone in WhatsApp offers Safari */
  voiceStream?: boolean;
  /** sa_resend_unknown: a session the server never made (the drain's unknown_session) gets its child's Present re-sent once */
  resendUnknown?: boolean;
};

/** One drawn child. Never a roll number or student id (operator: "Name · Grade 3 - A · Teacher: …"). */
export type SaChild = {
  drawId: string;
  name: string;
  nameUr: string | null;
  firstName: string;
  firstNameUr: string | null;
  grade: number;
  section: string | null;
  classLabel: string | null;
  classLabelUr: string | null;
  teacherName: string | null;
  status: "listed" | "tested" | "absent" | "refused" | "absent_final" | "pending";
  childNo: number;
  role: "new" | "returning";
  namesake: boolean;
  sessionId?: string;
  sessionStatus?: string;
  /** the block the server holds for the child's session, and when it started */
  sessionBlock?: SaBlock;
  sessionStartedAt?: string;
};

export type SaList = {
  visit: { visitId: string | null; visitKey: string | null };
  cycleId: string;
  grade: number;
  gradeFallback: boolean;
  /** sa_per_visit: the size the list was drawn at, only when it was not 5 */
  perVisit?: number;
  reused: boolean;
  children: SaChild[];
  alternates: SaChild[];
};

export type SaSessionStatus = {
  session: { id: string; status: string; grade: number; form: string };
  block?: SaBlock;
  tasksDone: string[];
  lastSeq: number;
  audio: string[];
  /** spoken subtasks whose answers arrived but whose recording is still on the phone */
  audioWaiting?: string[];
};

/** How the child answered a task (child_test_blocks.response_mode). */
export type SaResponseMode = "tap" | "keypad" | "keyboard" | "record" | "oral";

/**
 * One task of a session's results: the SA scale for tap / keypad (never EGRA's clpm / cwpm), and for a spoken
 * task whether the recording is kept and scored later or already scored (`score`: that scorer's numbers).
 */
export type SaTaskResult = {
  taskId: string;
  /** the battery's own name for the task; absent for a task the battery no longer has */
  title?: { en: string | null; ur: string | null } | null;
  mode: SaResponseMode | null;
  attempted: number | null;
  correct: number | null;
  optionsN: number | null;
  chanceCorrected: number | null;
  itemsPerMin: number | null;
  stopReason: string | null;
  /** sa_stop_rules: why a reading task stopped early by rule ('first_row' | 'first_line') */
  stopWhy?: string | null;
  recording: "none" | "scored_later" | "scored";
  score: Record<string, number> | null;
  /** the scorer heard another person (an adult, another child) in the recording: the score may include their help */
  secondVoice?: boolean;
  /** round 28 (tap picker / MCQ): too few items heard to rate; Results says "not rated", the dashboard leaves it out */
  unrated?: boolean;
  /** round 28 (O-46): why it is unrated when not too few heard: 'ended' = the coach ended the picker early */
  unratedWhy?: 'ended';
  /** round 28: how many items the child heard (lost clips are not presented) */
  presented?: number;
  /** round 28 (ceiling): the scorer's first N items, today's scale, shown beside the rate */
  firstN?: { correct: number; of: number };
  /** round 28 (MCQ): the question ids the gate allowed */
  asked?: string[];
  /** round 28 (tap): items whose clips were lost (out of every denominator) */
  unavailable?: number;
  /** round 28 (MCQ, picker): the items of the variant the phone served, before lost clips (a 5-question story: 5) */
  ofAll?: number;
  /** round 28 (voice check 'r28'): the other voice was an adult helping, another child, or neither */
  secondVoiceKind?: 'help' | 'other_child' | 'other_voice' | (string & {});
  /** round 28 (tap): answers tapped before the prompt's sound ended (n), of the answers the phone timed (of) */
  tapBeforeSound?: { n: number; of: number };
  /**
   * round 29 (server switch sa_r29_story_read_on): the story's questions scored two ways. correct of `of`: the standard
   * EGRA score, only the questions about the text read in the first minute (`reached` of them; `words` read in that
   * minute); all: today's score, every question. Absent when the switch is off or the story is not scored yet.
   */
  egra?: { correct: number; of: number; reached: number; words: number; all: { correct: number; of: number } };
};

/** Round 20 level vocabulary (as sent for review): reading and maths ladders, plus Beginner. */
export type SaLevel = "beginner" | "letters" | "words" | "story" | "comprehension" | "numbers" | "comparing" | "add" | "sub_mul";

/**
 * Round 20 (server switch sa_r20_level): one subject's line. `reached` is the last part the child did (not skipped);
 * `level` the highest rung met (null while the first is waiting for its score); `pending` more scores may raise it;
 * `stop` why the subject ended: no answer (silence) or the coach.
 */
export type SaSubjectLevel = {
  subject: "ur" | "en" | "ma";
  reached: { taskId: string; title: { en: string | null; ur: string | null } | null } | null;
  level: SaLevel | null;
  pending: boolean;
  stop: "no_answer" | "coach" | null;
};

/** GET …/sa/session/:id/results (switch sa_results_view; 404 when off or not this coach's session). No names. */
export type SaResults = {
  session: {
    id: string;
    grade: number;
    form: string;
    /** B1–B5, full, rdf — or a block this page does not know yet */
    block: SaBlock | "rdf" | (string & {}) | null;
    status: string;
    startedAt: string | null;
    endedAt: string | null;
    lang: "ur" | "en" | null;
  };
  tasks: SaTaskResult[];
  /** round 20: present only when the server's sa_r20_level is ON */
  levels?: SaSubjectLevel[];
};

/** The six skips and stops the dashboard audits (round 7b; the bot's STOP_TYPES). */
export type SaStopType = "back" | "end_section" | "end_test" | "restart" | "silence_repeat" | "incomplete_move_on" | "under20_move_on"
  | "skip_instructions"; // round 9 item 3: the coach skipped a part's instructions (coach-led RDF)

/** One skip or stop kept on a session (sa_dash_filters): its subtask, when (the phone's clock) and who did it. */
export type SaStop = {
  type: SaStopType | (string & {});
  taskId: string | null;
  at: string | null;
  /** child, coach or app */
  by: string | null;
  data: Record<string, unknown> | null;
};

/** One session on the results dashboard (GET …/sa/sessions, switch sa_real_dashboard): its school, sub-region and results. No names. */
export type SaDashboardSession = {
  schoolId: string | null;
  schoolName: string | null;
  /** schools.region; null when the school has none */
  sector: string | null;
  grade: number;
  results: SaResults;
  /** sa_dash_filters (round 7b): coach-led (RDF manual) or auto (every other block), the block, the coach (staff, never a child), the start and every skip/stop */
  mode?: "coach_led" | "auto";
  block?: string | null;
  coachId?: string | null;
  coachName?: string | null;
  startedAt?: string | null;
  stops?: SaStop[];
  /** item 15: the child came from the system's random draw, or was added on the spot ("Add a child"); null when unknown */
  origin?: "drawn" | "added" | null;
  /** round 8 (sa_r8_hide_practice): the school is a practice (SIM, is_probable_test) school */
  practice?: boolean;
};

/** A mark of one scoring agent (or their consensus): correct, wrong, no response, silent. */
export type SaAgentMark = "c" | "w" | "n" | "s" | null;
export type SaEarMark = "correct" | "wrong" | "unclear";

/** One spoken item on the visit review. Never what the child said. */
export type SaReviewItem = {
  key: string;
  /** what the phone showed (a letter, a word) or the question's id */
  ref: string | null;
  app: { verdict: string | null; conf: number | null; noSpeech: boolean; secondVoice?: boolean };
  agents: {
    consensus: SaAgentMark; flash: SaAgentMark; pro: SaAgentMark; stt: SaAgentMark;
    confidence: number | null; noSpeech: boolean; disputed: boolean; lowTrust: boolean;
  } | null;
  /** an app "correct" on a clip with no speech, or an answer under 1 s */
  suspect: boolean;
  ear: { mark: SaEarMark | null; note: string | null; at: string | null; mine: boolean } | null;
  /** the app's mark judged by the ear */
  appRight: "right" | "wrong" | "unclear" | null;
};

export type SaReviewTask = {
  taskId: string;
  mode: SaResponseMode | null;
  timeUsedS: number | null;
  app: { correct: number | null; attempted: number | null; of: number | null; perMinute: number | null };
  scoredAt: string | null;
  scoredAfterFix: boolean | null;
  /** 1-hour links to the task's recordings */
  clips: { label: string; url: string }[];
  items: SaReviewItem[];
  /** the scorer heard another person in this task's recording */
  secondVoice?: boolean;
  agreement: { reviewed: number; earAgreesWithApp: number; agentsAgreeWithApp: number; withAgents: number };
};

/** GET …/sa/session/:id/review (switch sa_review_page). No names. */
export type SaReview = {
  session: { id: string; grade: number; block: string | null; status: string; startedAt: string | null; endedAt: string | null; minutes: number | null };
  fixAt: string | null;
  tasks: SaReviewTask[];
};
