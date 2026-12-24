#!/usr/bin/env python3
"""test_niete_feature_map_child_assess.py — a change to the child's assessment page, or to the coach app's Learning
assessment, selects its web spec (bd-9n41kf).

Run: python3 .claude/qa/shared/test_niete_feature_map_child_assess.py

child-assess-engine.feature and child-assess-coach.feature each name the code they cover in their header ("Covers:"),
but neither was a web feature in the map, and the child's page (dashboard/sa) was outside web.scope. So no commit to
that code ever asked for a spec sync or a run: the EGRA sheet's row 4 (a child had to press twice for the practice
sound) was fixed in dashboard/sa with no scenario. The recorded clips and pictures under dashboard/sa/v*/ and img/
are content, not the page, and stay out of scope (no portal-smoke fallback for a clip swap).

Red-first: fails while dashboard/sa is out of scope and the two features are unmapped.
"""
import os
import sys
import unittest

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", "..", ".."))
BIN = os.path.join(ROOT, ".claude", "qa", "engine", "bin")
sys.path.insert(0, BIN)
import select_e2e  # noqa: E402

MAP = os.path.join(ROOT, ".claude", "qa", "config", "feature-map.yaml")
AGENTS = os.path.join(ROOT, ".claude", "qa", "agents")

# The child's page and its two routes (child-assess-engine.feature, "Covers:").
ENGINE = [
    "dashboard/sa/sa-engine.js",
    "dashboard/sa/sa-voice.js",
    "dashboard/sa/play.html",
    "dashboard/sa/sw.js",
    "dashboard/sa/sa.css",
    "dashboard/sa/demo-battery.json",
    "dashboard/routes/sa-engine.routes.js",
    "dashboard/routes/sa-battery-switches.js",
]
# The coach app's Learning assessment and Results (child-assess-coach.feature, "Covers:").
COACH = [
    "portal/src/portal/pages/LeaderAssess.tsx",
    "portal/src/portal/pages/LeaderAssessResults.tsx",
    "portal/src/portal/components/assess/AssessActions.tsx",
    "bot/shared/services/child-test/app/sa-api.service.js",
    "bot/shared/services/child-test/app/story-read-on-switch.js",
    "bot/shared/services/child-test/sa/egra-comp.js",
    "bot/shared/services/child-test/draw/cycle.js",
]
# Recorded clips and pictures: content, not code.
ASSETS = [
    "dashboard/sa/v4/en/00189f57ab17.mp3",
    "dashboard/sa/v4/en/00189f57ab17.json",
    "dashboard/sa/img/vocab/ur.vocabulary.01.webp",
]


class ChildAssessIsWatched(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fmap = select_e2e.load_map(MAP, AGENTS)

    def test_the_childs_page_selects_child_assess_engine(self):
        for path in ENGINE:
            with self.subTest(path=path):
                self.assertIn("child-assess-engine", self.fmap.web_match(path))

    def test_the_coach_app_assessment_selects_child_assess_coach(self):
        for path in COACH:
            with self.subTest(path=path):
                self.assertIn("child-assess-coach", self.fmap.web_match(path))

    def test_clips_and_pictures_select_nothing(self):
        for path in ASSETS:
            with self.subTest(path=path):
                self.assertEqual(self.fmap.web_match(path), [])


if __name__ == "__main__":
    unittest.main()
