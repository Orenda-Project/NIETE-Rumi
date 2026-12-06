-- Lane overrides, applied to the local golden database AFTER the seed snapshot (bd-z3ze4).
--
-- The snapshot copies app_settings from the sandbox as it stands, including GLOBAL switches someone set
-- there. The lane decides those itself: a scenario that tests a switch turns it on for its own run (safe —
-- every run has a private database), and everything else runs with it off.
--
-- app_redirect_*: on on the sandbox since 2026-10-01 18:22 PKT, which sends every /lesson-plan to a
-- Play Store card (lesson-plan L01–L10 and language LANG16 cannot reach the WhatsApp flow).
update public.app_settings set value = to_jsonb(false), updated_at = now() where key like 'app_redirect\_%';

-- The quiz switches are the 8 Oct seed's (bd-kbo9h0.29). The 2 Dec seed carries 197 quiz_*, web_quiz_* and
-- teacher_report* rows from the sandbox, where the 8 Oct one held 18; the training scenarios are written against
-- those 18. The other 179 reshape the teacher's /quiz home and the quiz offer (quiz_teacher_home, quiz_one_door, ...),
-- so on 3 Dec the scenarios found no "make a fresh quiz" button. A scenario that tests a newer switch turns it on
-- for its own run; deleting the row lets the code default (off) decide everything else.
-- web_quiz_teachers: "all" in the 2 Dec seed, a list of seven teachers in the 8 Oct one. With "all" the driver's own
-- teacher gets the web quiz, so a child's QUIZ-<code> text is answered with a "Start quiz" link button only a
-- browser can open. tests/setup/mock-lane-web-quiz-teachers.test.js keeps both.
delete from public.app_settings
 where (key like 'quiz\_%' or key like 'web\_quiz\_%' or key like 'teacher\_report%')
   and key not in ('quiz_author_gates_v2', 'teacher_report_teachers', 'teacher_report_template', 'web_quiz_challenge', 'web_quiz_challenge_listen', 'web_quiz_challenge_questions', 'web_quiz_challenge_realtime', 'web_quiz_enabled', 'web_quiz_handset_link', 'web_quiz_handset_merge', 'web_quiz_hub', 'web_quiz_hub_door', 'web_quiz_identity', 'web_quiz_items_v2', 'web_quiz_library', 'web_quiz_old_link_redirect', 'web_quiz_roster_id', 'web_quiz_teachers');
update public.app_settings set value = '["ed213762-a989-4507-a938-6321e3a7645e", "2aef02a3-08ee-4d81-a79f-be499dc0c4c8", "eef30381-7a42-4f28-a1e3-0f29c0aef4cb", "cd0ea217-7a87-4c38-993c-c9c18102b5b1", "906b0199-7686-4551-bb59-8e4d98e3cf67", "66e6e730-d989-4ed7-8186-572040bc207d", "d70ca2cc-8e0d-42c0-80b7-081b64b92f99"]'::jsonb, updated_at = now() where key = 'web_quiz_teachers';

-- Region registry rows (bd-qg6j5s). The snapshot (8 Oct) predates V1.8.8__region_registry.sql and holds only the
-- deployment-wide 'niete' row, so on the lane region-registry.js found no region and book-curriculum read every
-- Gilgit-Baltistan teacher as ICT. These are V1.8.8's rows, as the live sandbox has them on 2026-11-05: GB's
-- curriculum_key is 'nbf_snc' there (V1.8.6 renamed V1.8.8's 'gb'). book_keys stays NULL (= the default ICT list):
-- the lane's book list is the code's to decide. tests/setup/mock-lane-region-registry.test.js keeps the rows equal
-- to V1.8.8's.
INSERT INTO public.region_features (region, organization, display_name, sort_order) VALUES
  ('b.k', 'niete', 'B.K', 1),
  ('sihala', 'niete', 'Sihala', 2),
  ('urban-i', 'niete', 'Urban-I', 3),
  ('nilore', 'niete', 'Nilore', 4),
  ('urban-ii', 'niete', 'Urban-II', 5),
  ('tarnol', 'niete', 'Tarnol', 6)
ON CONFLICT (region) DO UPDATE SET
  organization = EXCLUDED.organization,
  display_name = EXCLUDED.display_name,
  sort_order = EXCLUDED.sort_order,
  updated_at = now();
INSERT INTO public.region_features (region, organization, display_name, sort_order, curriculum_key, pic_lp_enabled)
VALUES ('gilgit-baltistan', 'moawin', 'Gilgit-Baltistan', 1, 'nbf_snc', false)
ON CONFLICT (region) DO NOTHING;

-- The FLN (Reading Hour + Numeracy) bundle the lane reads (bd-kbo9h0.31.14). The snapshot carries the sandbox's
-- fln_corpus_version, a bundle on the sandbox's own public bucket, which a local stack's file store cannot reach. A
-- web-lane stack reads the corpus through its file store (scripts/dev-portal.sh FLN_CORPUS_BASE → local-r2.js, read
-- through to the upstream content bucket), and this is that bucket's newest bundle (built from the same 19 Oct source
-- as the sandbox's). The mock lane's bot has no FLN_CORPUS_BASE, so this row changes nothing there.
-- Guard: tests/setup/web-lane-lessons-seed.test.js.
update public.app_settings set value = to_jsonb('v2-20261129-c8851c67'::text), updated_at = now() where key = 'fln_corpus_version';
