Feature: Teacher assessment
  # Web lane (bd-hnhlgn.8): `npm run e2e:web -- teacher-assessment`. Covers: portal/src/portal/teacher/assessment/**, PortalAssessment.tsx, ClassicAssessment.tsx, newui/assessment/**.
  # Runs on the local stack with the demo school network (password Demo2026). Each page must be HEALTHY: it settles
  # where expected (not bounced to /portal/login), throws no page error, gets no 5xx from the API, shows no error
  # screen, and renders its own heading/content.

  @TA01
  Scenario: Teacher app v2: Assessment opens
    Given the teacher app v2 is on and the coach app v2 is off
    And demo teacher 03000000911 is signed in
    When she opens /portal/teacher/assessment
    Then Assessment opens

  @TA02
  Scenario: Classic portal: Assessment opens
    Given the teacher app v2 and the coach app v2 are off
    And demo teacher 03000000911 is signed in
    When she opens /portal/assessment
    Then Assessment opens

  # FDE board pattern (Grade 5). Shown only while /assessment/options carries `patternGrades` / `patterns` (the bot's
  # app_settings flag assessment_fde_pattern_enabled); with the flag off every screen above is unchanged. Test ids:
  # fde-door, fde-door-again, fde-held-note, fde-side-door, fde-row-{style,class,syllabus,inside,youadd},
  # fde-{style,syllabus,inside}-tray, fde-style-next, step-hint, step-next, fde-ready-{paper,scheme}, fde-if-no-download.

  @TA03 @fde
  Scenario: FDE door: Class, then one Check screen
    Given the board-pattern flag is on
    And a Grade 5 teacher is signed in to the teacher app v2
    When the teacher taps "FDE pattern papers" on Assessment
    Then the Class step says "Step 1 of 2"
    And its picker offers only Grade 5's subjects, with no grade to choose
    When the teacher picks Grade 5 Maths
    Then Check and make opens at "Step 2 of 2" with the rows Paper style, Class, Syllabus and Inside
    And the hint over Make my paper reads "Ready in about 3 min"

  @TA04 @fde
  Scenario: FDE Check: the three trays
    Given Check and make is open for a Grade 5 Science FDE paper
    Then the amber line says what the teacher adds before photocopying
    When the teacher opens Inside
    Then the tray lists each section, "Paper + marking scheme · two PDFs" and "Practice paper · not an official FDE paper"
    When the teacher opens Syllabus and unticks one unit
    Then the Syllabus row says "customised" and Inside offers "Use FDE syllabus"
    When the units kept are 1, 2, 3, 4, 6, 7 and 8
    Then the Syllabus row reads "Units 1–4, 6–8 · customised" (Urdu: «یونٹ 1–4، 6–8 · حسبِ ضرورت»)
    When the teacher opens Paper style, picks "My own paper" and taps Next
    Then today's Questions step opens at "Step 3 of 4" with the FDE units ticked

  @TA05 @fde
  Scenario: FDE Make: the request and the wait
    Given Check and make is open for a Grade 5 Maths FDE paper on the FDE syllabus
    When the teacher taps Make my paper
    Then the request carries pattern "fde_g5_2027" and scope "fde", and no totalMarks
    And the wait screen shows "~3 min", "This page checks by itself." and only My papers in the dock
    And Make my paper is off with "A paper for this class is being made" for the same class until it is ready

  @TA06 @fde
  Scenario: FDE Ready: two named files
    Given an FDE paper is ready
    Then Ready shows "Question paper · 4 pages · for the class" and "Marking scheme · 4 pages · for the teacher", each its own download
    And there is no "With marking scheme" chip, and at 360×740 the Open and Make another tiles clear the dock
    And the dock is Send on WhatsApp and Open in another app
    And inside WhatsApp's browser on Android, tapping Marking scheme hands the marking scheme's own file to the phone's browser, and Question paper its own (the same on the paper page)
    And outside WhatsApp's browser, and in WhatsApp on iPhone, each row downloads as today
    And inside WhatsApp's browser the line "If Download does nothing here, use Open in another app" is shown
    And the paper page labels the key "Marking scheme" and offers no Edit

  @TA07 @fde
  Scenario: FDE refusals in the teacher's language
    Given Check and make is open for a Grade 5 FDE paper
    When the server answers PATTERN_OFF, ALREADY_GENERATING or RATE_LIMITED
    Then the error line above the rows says it in the page's language (English or Urdu)

  @TA08 @fde
  Scenario: Nothing new without the pattern
    Given the board-pattern flag is off, or the class is Grade 3 Science, or Grade 5 Islamiat
    When the teacher opens the Chapters step
    Then there is no FDE card and the screen is pixel-identical to today's
    And on the FDE door's Class step Islamiat shows "FDE pattern for Islamiat: after review" and its row is off from the first paint, before any read answers

  @TA09 @fde
  Scenario: Editing an FDE paper keeps its shape
    Given an FDE Maths paper is open in Edit paper
    Then the top line says "Changes the paper and the marking scheme"
    And the questions are grouped as Section A, Section B and Section C
    And under each of Q2's questions the line says "Q2 will then say: any eight of eleven"
    When the teacher removes one of Q2's questions
    Then the others say "any eight of ten", the removed one says "any eight of twelve", and the marks chip stays the same
    And Add question is off with "Board-pattern papers keep their shape", also when the server answers PATTERN_NO_ADD

  @TA10 @fde
  Scenario: Versions of an FDE paper
    Given an FDE paper has two ready versions
    When the teacher opens Versions
    Then the page shows the FDE pattern chip and a "Marking scheme" row under each ready version that opens its key file
    And a plain paper's Versions and Edit paper screens are pixel-identical to today's
    And when the My papers read fails, Versions shows "Could not load" with Try again and no Edit until it is read

  @TA11 @fde
  Scenario: The marks of an FDE paper's questions are the board's
    Given an FDE Maths paper is open in Edit paper
    When the teacher opens one of its questions
    Then there is no Marks box; the question and its answer can still be changed
    And when the server answers PATTERN_FIXED_MARKS the line says "Board-pattern papers fix each question's marks." in the page's language
    And a plain paper's question still shows its Marks box

  # A plain New paper is four steps (Class, Chapters or pages, Questions, Check and make). Questions is one screen: the
  # seen count, only the unseen types she chose with a count each, Add a type for the rest, and an optional total marks;
  # the paper is what they add up to. Test ids: count-seen, type-count-<type>, add-type, types-tray, total-marks,
  # questions-total, step-next, button-reason.

  @TA13
  Scenario: A plain paper is chosen on one Questions screen and checked in four steps
    Given a Grade 4 Science teacher is signed in to the teacher app v2
    And she has picked Chapter 1 on a plain New paper
    When Questions opens for the first time
    Then it says "Step 3 of 4" and "Please select the number of questions"
    And Seen questions shows 5 and Unseen questions shows only MCQs 4, True/False 3 and Fill in the Blanks 3
    And the line above Next reads "15 questions · 5 seen · 10 unseen"
    When she taps Add a type, ticks Brief Answers and taps Done
    Then Brief Answers appears under Unseen questions at 1 and the line reads "16 questions"
    When she types 2 in the True/False box, then taps its minus once and its bin
    Then True/False is no longer on the page
    When she taps Next
    Then Check and make shows one Questions row "13 questions" with "5 seen · 8 unseen" and its types, a Total marks row and an Answer lines switch, and no File row
    When she turns Answer lines off and taps Make my paper
    Then the request carries questionCount 13, contentSource "both", seenCount 5, the three types with their counts and answerLines false

  @TA14
  Scenario: Questions holds Next, and says why, until the paper can be made
    Given Questions is open for a Grade 4 Science paper with 5 seen and MCQs 4
    When she empties the Seen box and removes MCQs
    Then Next is off with "Add at least 1 question"
    When the seen and unseen boxes add up to more than 50
    Then Next is off with "Questions: 1 to 50" and the boxes that count are red
    When the paper has 12 questions and she types 5 in Total marks
    Then Next is off with "At least 12 marks for 12 questions"
    When she types 24 in Total marks
    Then Next goes on to Check and make, and the line above it ends "24 marks"

  # The Question types drawer (bd-5icld3): on a phone its cards used to shrink to fit 88% of the screen and hide their
  # rows (Grade 1 English: 4 of 18 shown, nothing scrolled). It now opens up to 24px from the top, only its list
  # scrolls under sticky Objective / Written names, and the count and Done stay on one row below. Test ids:
  # types-tray, types-list, types-foot.
  @TA19
  Scenario: On a phone, every question type in the drawer can be reached and Done never scrolls away
    Given a Grade 1 English teacher is on Questions on a 360 x 640 phone, offered 12 objective and 6 written types
    When she taps Add a type
    Then the drawer shows Objective and Written, and its list scrolls while the title, close, count and Done stay on screen
    And every one of the 18 types can be scrolled into view inside the list and ticked
    When she scrolls to the end, ticks Simple Writing and taps Done
    Then the drawer closes and Simple Writing is on the page at 1

  # Seen (book) questions by type (bd-e5n2jf, Mubashar Zia 20 Nov): the single "as in the book" box stays until she adds
  # a book type; the first type takes that count, each type then steps on its own, and removing the last brings the
  # single box back. Test ids: count-seen, add-seen-type, seen-types-tray, seen-type-count-<Type>, questions-total.
  @TA20
  Scenario: Teacher splits her book questions by type and the paper's total holds
    Given a Grade 4 Science teacher is on Questions with 5 book questions and 4 MCQs
    When she taps Add a book type and ticks MCQs
    Then the single book box is gone, book MCQs shows 5, and the total still reads 9 questions
    When she adds True/False from the book and taps its plus
    Then book True/False shows 2 and the total reads 11 questions
    When she removes both book types
    Then the single "as in the book" box is back
    When she adds MCQs and True/False again and taps the True/False plus
    Then Check and make lists the book types as "MCQs 5 · True/False 2" and the request carries them as seenTypes

  @TA21
  Scenario: The stem choice offers "NIETE Teaching Assistant chooses", never "Rumi chooses"
    Given a Grade 1 English teacher has picked topics whose MCQs carry question stems
    When she opens Questions
    Then the stem chips start on "NIETE Teaching Assistant chooses"
    And the word Rumi appears nowhere on the screen

  @TA22
  Scenario: Paper ready asks the teacher to check the answers before she uses them
    Given a plain Grade 4 Science paper with an answer key is ready
    When she opens the paper
    Then under the paper it says "Please check the answers before you use them. Some may be wrong."

  @TA15
  Scenario: The old Question types and Marks and lines links land on Questions
    Given a plain New paper is under way for a Grade 4 Science class
    When she opens /portal/teacher/assessment/new/types, or /portal/teacher/assessment/new/extras
    Then she is on Questions, with her choices kept

  # Paper ready for a plain paper (bd-7tgiyc): the paper itself in the portal's PDF viewer (the lesson plan one, read through
  # GET /api/portal/assessment/paper/:id/file), Edit and Answer key above it, Send on WhatsApp and Download PDF docked.
  # Test ids: lesson-plan-viewer.

  @TA16
  Scenario: A plain paper that is ready opens in the app, with no Make another and no Word
    Given a Grade 4 Science teacher's plain paper of 15 questions and 30 marks has just been made
    When Paper ready opens
    Then it shows the chips Ready, "15 questions" and "30 marks"
    And the paper's pages are drawn in the app under them, with zoom buttons, and nothing opens in another app
    And Edit (when editing is on) and Answer key sit above the paper
    And the dock holds Send on WhatsApp and Download PDF
    And there is no Make another and no Word anywhere on the page

  @TA17
  Scenario: Answer key shows the key in the same viewer, and Back to paper shows the paper again
    Given Paper ready is open for a plain paper that has an answer key
    When she taps Answer key
    Then the viewer shows the answer key and the button reads "Back to paper"
    When she taps Back to paper
    Then the viewer shows the paper again
    Given Paper ready is open for a paper made before answer keys were kept
    When she taps Answer key
    Then the app says "No answer key" and the viewer shows the paper

  # Topics (Task 8, bd-6clakk): after Chapters, when exactly one chapter is picked and it has topics, a Topics step asks
  # Whole chapter or Select topics. English and Urdu topics sit under their skill headings, in teacher words, never SLO
  # codes. A strict subset of the topics is sent as topicIds and starts at 10 marks; every topic ticked is the whole
  # chapter, sent as today. Write-only here: the driver mocks /assessment/topics and catches /assessment/generate.

  @TA18
  Scenario: Teacher makes a grammar-only paper on topics taught
    Given a Grade 1 English teacher is signed in to the teacher app v2
    And she has picked Chapter 1 on a plain New paper, and the chapter has Reading, Vocabulary & grammar and Writing topics
    When she taps Next on Chapters
    Then Topics opens at "Step 3 of 5" with Whole chapter and Select topics, and no list yet
    When she taps Select topics
    Then the topics show under the headings Reading, Vocabulary & grammar and Writing, nothing ticked, and no SLO code
    And Next is off with "Tick at least one topic"
    When she taps Tick all under Vocabulary & grammar and taps Next
    Then Questions opens at "Step 4 of 5" with 10 marks, no seen questions, and grammar question types
    When she taps Next and Make my paper
    Then Check and make shows a Topics row "2 selected"
    And the request carries topicIds for the two grammar topics only, and no seen questions

  # The soft paper limit (dashboard flag assessment_rate_limit_enabled) counts plain papers too. Run on sandbox by the QA
  # agent with a teacher's ten requests of the last hour seeded and the flag on for the run only.
  @TA23 @sandbox
  Scenario: A plain paper refused for the hour's limit says so above the rows
    Given the soft paper limit is on
    And the teacher has asked for 10 papers in the last hour
    When the teacher taps Make my paper on a plain Check and make
    Then the screen says "Paper limit reached · try again at" with the time, above the rows, in the teacher's language

  # The A/B source tag (bd-pw1ccr.1). Run on sandbox by the QA agent, reading the request row after each paper.
  @TA24 @sandbox
  Scenario: A paper made from the class report's button is marked as one; the next paper she starts is not
    Given the demo teacher opened the paper maker from the report link for Grade 3, English, chapter 4
    When she taps Make my paper
    Then the stored request says it came from the report
    When she starts a new paper from the paper maker's own door and makes it
    Then that request carries no report mark
    And a request whose grade has no such subject keeps her on Class, still marked as from the report

  @TA25 @sandbox @real-paper
  # bd-zrdvmi.24 — ICT Feedback sheet, Assessment Generator rows 6-7 (an RM asked to see Bloom's levels while choosing).
  Scenario: Edit paper shows each question's Bloom's level and a summary that follows Remove
    Given a plain paper whose questions carry Bloom's levels is open in Edit paper
    Then each question shows its level, such as "Remember" or "Apply", beside its marks
    And above the questions a summary shows each level's share of the paper, such as "Remember 50%", and each question type's count, such as "MCQs 2"
    When the teacher removes a question
    Then the summary's shares and counts change to match the questions still on the paper
    And in Urdu the levels and headings show in Urdu
    And the printed paper and answer key show no levels and no summary
    And a paper whose questions carry no level shows no summary, as before

  @TA26 @sandbox @real-paper
  # bd-zrdvmi.50.2 — ICT Feedback sheet, Assessment Generator row 7 point 7 (Amena 21 Nov): FDE's expected mix to compare.
  Scenario: Edit paper shows FDE's target thinking-level mix for Grades 1-5 beside the paper's own mix by marks
    Given a Grade 5 Maths paper whose questions carry Bloom's levels is open in Edit paper
    Then the summary shows "FDE target" with "Remember 10%", "Understand 50%" and "Apply 40%"
    And it shows "This paper, by marks" with the paper's own shares in the same three bands
    When the teacher removes a question
    Then "This paper, by marks" changes and the FDE target stays the same
    And a Grade 1-4 paper shows FDE's target for its grade and subject from FDE's 2023-24 tables
    And a Grade 6-12 paper, or a subject FDE gives no table for, shows no FDE target
    And nothing stops the teacher keeping a paper that differs from the target

  @TA27 @sandbox
  # bd-zrdvmi.50.3 — ICT Feedback sheet, Assessment Generator row 12 (Saba Kokab; Amena 21 Nov): a group of MCQs or
  # blanks under one heading counts as one question toward the 50.
  Scenario: A group of MCQs, blanks or true/false counts as one question toward the 50
    Given a teacher on Questions for a Grade 5 Science paper
    When she asks for 20 MCQs, 10 Fill in the Blanks, 10 True/False and 25 Short Questions
    Then the total reads 28 questions and Next is open
    And she can still add more MCQs while the paper prints fewer than 100 items
    When she asks for 51 Short Questions
    Then Next is held with "Questions: 1 to 50"
    When her types add up to more than 100 printed items
    Then Next is held with "Printed items: up to 100"
    And on WhatsApp the same paper is accepted on the counts screen, and 51 written questions are refused naming 50

  @TA28 @sandbox @real-paper
  # bd-zrdvmi.50.4 — ICT Feedback sheet, Assessment Generator row 21 (Hafsa; Amena 21 Nov: a tick-list): after
  # choosing a chapter she sees that chapter's own questions and picks the ones she wants. Behind
  # app_settings assessment_book_picker_enabled.
  Scenario: Teacher ticks the chapter's own book questions and the paper prints exactly those
    Given the book picker is on
    And a teacher on Questions for a Grade 4 Science paper on one chapter
    When she taps "Select from the book"
    Then a list opens with that chapter's exercise questions, grouped under the book's exercise headings
    And every question in the list is printed on that chapter's pages
    When she ticks 3 questions and taps "Done"
    Then the seen card reads "Book · 3 selected" with "Change" and "Clear selection"
    And the total counts those 3 as seen questions
    And Check shows "Book · 3 selected"
    When she makes the paper
    Then the paper's seen questions are those 3, word for word, each with marks and an answer

  @TA29 @sandbox
  Scenario: Select from the book follows the chapters on the paper and the switch
    Given the book picker is on
    And a teacher on Questions for a Grade 4 Urdu paper on two chapters
    When she taps "Select from the book"
    Then both chapters' questions are listed, each under its chapter, in Urdu right to left
    When the book picker is switched off
    Then Questions shows no "Select from the book" and the seen card is today's
    And a paper by pages, or a board-pattern paper, never shows "Select from the book"

  @TA30 @sandbox
  # bd-nr8mrm.8 — FEAT-209: before the paper is made, Check and make says when her questions need more pages than she
  # set. A warning only: Make still sends her page count. Behind app_settings assessment_page_fit.
  Scenario: Check and make says when her questions need more pages than she set, and Make still sends
    Given the page-fit setting is on
    And a teacher on Check and make for a Grade 4 Science paper of 10 long questions
    When the Pages box is empty, or she sets 4 pages
    Then Check shows no page warning
    When she sets 2 pages
    Then Check says "These questions need about 4 pages. Make it 4, or remove some questions."
    And Make still sends the paper with her 2 pages
    And in Urdu the same warning reads with the number 4
    When the page-fit setting is switched off
    Then Check shows no Pages box and no warning

  @TA32 @sandbox @real-paper
  # bd-nr8mrm.4 — Notion FEAT-209 "EG page-count option" (Ramisha Riaz): the teacher says how many pages the paper may
  # take. Behind app_settings assessment_page_fit (off = no box, papers print as before).
  Scenario: Teacher sets a page limit and the paper is tightened to fit it, never cutting a question
    Given the page-fit setting is on
    And a teacher on Check and make for a Grade 4 Science paper of 15 MCQs and 5 Short Questions
    Then Check shows a "Pages" box that is empty, reading "Empty = no limit"
    When she types 7 in Pages
    Then it reads "1 to 5 pages" and Make paper does not send
    When she types 1 in Pages and makes the paper
    Then the paper prints on 1 page if Save paper, two columns for choices and one line fewer on short answers can fit it
    And every question she asked for is on the paper
    When the page-fit setting is switched off
    Then Check shows no "Pages" box and the paper prints as before

  @TA31
  # bd-nr8mrm.10 — FEAT-209 follow-up: when the question writer is busy (MODEL_UNAVAILABLE) the same choices will work in
  # a minute, so the not-made page says so and does not send her back to change them. Other reasons keep Change choices.
  Scenario: A paper not made because the question writer is busy says try again in a minute, with no Change choices
    Given a teacher makes a Grade 4 Science paper from Check and make
    When the paper comes back not made because the question writer is busy
    Then the page shows "Busy now" and "Try again in a minute"
    And it offers Try again and Dismiss, and no Change choices
    When a paper comes back not made because the chapter has no text
    Then the page shows "No chapter text" with Change choices, and no "Try again in a minute"

  # bd-nr8mrm.11 — a tab left open across a deploy ran the old app: a 40-question 1-page paper got no "needs N
  # pages" heads-up a day after it shipped. @unit-only: it needs a deploy between opening the tab and reaching New
  # paper, which no local lane can stage. Unit: portal/src/lib/staleBuild.test.ts
  @unit-only
  Scenario: A tab open across a deploy starts and makes her paper on the new app
    Given a teacher's tab has been open since before the last portal deploy
    When she opens the Class step, or Check, of a new paper
    Then the page reloads once onto the new app
    And her picks so far are still there
    And a tab already on the new app, or offline, does not reload

  @sandbox @real-paper
  # bd-ylyr8f (queue #473) — ICT Feedback sheet, Assessment Generator rows 19 (Javeria Nayyab: a picture-description
  # question printed with no picture) and 27 (Rabia Javed, point 1: pictures and diagrams to label). Amena 1 Dec: "a
  # teacher can add her own picture to a question". Behind app_settings assessment_teacher_pictures_enabled.
  Scenario: Teacher adds her own picture to a question and it prints in the paper and the answer key
    Given teacher pictures are on
    And a teacher editing a Grade 4 Science paper she made
    When she opens question 2 and taps "Choose picture" and picks a photo from her phone
    Then the photo shows under the question with "Remove picture"
    When she taps "Done" and saves the paper
    Then the new version prints her photo under question 2, inside the page, and the answer key prints a small copy beside its answer
    When she does the same on a Grade 4 Urdu paper using "Take photo"
    Then the Urdu paper prints her photo under the question, right to left around it

  @sandbox
  Scenario: Drawing questions need her picture, and pictures follow the switch
    Given teacher pictures are on
    And a teacher editing a Grade 4 Science paper she made
    When she adds a "Label the Diagram" question without a picture and taps "Done"
    Then she sees "Picture needed" and the question is not added
    When teacher pictures are switched off
    Then no question shows "Choose picture" and "Label the Diagram" is not offered under New question
    And a board-pattern paper never shows "Choose picture"
