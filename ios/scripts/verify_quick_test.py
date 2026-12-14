#!/usr/bin/env python3
"""verify_quick.py 의 단위 테스트. 바뀐 화면 테스트 묶음 찾기와 quick.md 쓰기를 본다. Xcode 없이 돈다.
verify.sh 는 이 테스트를 부르지 않는다. 혼자 돌릴 때: python3 -B ios/scripts/verify_quick_test.py
"""
import json
import os
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_quick as vq  # noqa: E402


class ClassesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = tmp.name
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "test")
        self.write("ios/ScoreAnatomyUITests/A.swift", "final class ATests: XCTestCase {}\n")
        self.write("ios/ScoreAnatomyUITests/B.swift", "final class BTests: XCTestCase {}\nfinal class CTests: XCTestCase {}\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "기준")
        self.git("branch", "base")

    def git(self, *args):
        return subprocess.run(["git", "-C", self.repo, *args], check=True, capture_output=True, text=True).stdout

    def write(self, rel, text):
        path = os.path.join(self.repo, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)

    def test_changed_files_give_their_classes(self):
        self.assertEqual(vq.classes(self.repo, "base"), [])
        self.write("ios/ScoreAnatomyUITests/B.swift", "final class BTests: XCTestCase {}\nfinal class CTests: XCTestCase {}\n// x\n")
        self.git("commit", "-qam", "바꿈")
        self.assertEqual(vq.classes(self.repo, "base"), ["BTests", "CTests"])
        self.write("ios/ScoreAnatomyUITests/Support/S.swift", "x")
        self.assertEqual(vq.classes(self.repo, "base"), ["BTests", "CTests", "Support"])

    def test_missing_base(self):
        self.assertEqual(vq.classes(self.repo, "no-such-ref"), ["기준없음"])


class ReportTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name

    def run_report(self, result):
        meta = {"quickBuild": "ok", "quickRuns": "unit main", "unitExit": "0", "mainExit": "0", "commit": "abc1234"}
        with open(os.path.join(self.dir, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        for name in ("unit.json", "ui-main.json"):
            with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
                json.dump({"ok": True, "device": "iphone17", "tests": [{"suite": "S", "name": "t", "result": result, "messages": ["m~1 n~2"]}]}, f)
        ok = vq.report(self.dir)
        with open(os.path.join(self.dir, "quick.md"), encoding="utf-8") as f:
            return ok, f.read()

    def test_pass_still_says_not_merge_gate(self):
        ok, text = self.run_report("Passed")
        self.assertTrue(ok)
        self.assertIn("빠른 확인 결과: 통과.", text)
        self.assertIn("병합 조건(전체 verify 통과)을 채우지 않아요", text)

    def test_failure(self):
        ok, text = self.run_report("Failed")
        self.assertFalse(ok)
        self.assertIn("빠른 확인 결과: 실패.", text)
        self.assertIn("## 통과하지 못한 테스트", text)
        self.assertNotIn(" m~1 n~2", text)


if __name__ == "__main__":
    unittest.main()
