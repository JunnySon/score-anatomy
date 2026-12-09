#!/usr/bin/env python3
"""verify_first034.py 의 단위 테스트. 임시 git 저장소에 결과 문서와 관련 파일을 커밋해 돌릴지 건너뛸지 본다. Xcode 없이 돈다.
verify.sh 는 이 테스트를 부르지 않는다. 혼자 돌릴 때: python3 -B ios/scripts/verify_first034_test.py
"""
import os
import subprocess
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_first034 as vf  # noqa: E402

ARGS = ("26.4.1", "17E202", "26.4.1", "18.4")


def doc(commit, extras="22번 통과.", repo_note="", row=None):
    row = row or "| 22 | 요소별 | 통과 | held18 통과. first034-16-18/A 원본 10/10. first034-16-26/A 원본 10/10. first034-17-26/A 원본 10/10 | 기준 |"
    return "\n".join([
        "# iOS 앱 껍데기 검증 결과", "",
        f"결론: 13개 항목 가운데 통과 13, 실패 0, 확인하지 못함 0. 추가 확인은 14번 통과, 21번 기록, {extras} 끝.", "",
        "- 맥: macOS 26.6.2 (25G83), Xcode 26.4.1(빌드 17E202), SDK s",
        f"- 저장소: 브랜치 b, 커밋 {commit}{repo_note}",
        "- 시뮬레이터(검증에 쓰려고 새로 만들고 끝나면 지움): iPhone 17 (iOS 26.4.1), iPhone 16 (iOS 18.4, 최소 버전)",
        "", row, ""])


class DecideTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.repo = tmp.name
        self.git("init", "-q")
        self.git("config", "user.email", "test@example.invalid")
        self.git("config", "user.name", "test")
        self.write("ios/ScoreAnatomy/App.swift", "a")
        self.write("README.md", "a")
        self.base = self.commit("기준")

    def git(self, *args):
        return subprocess.run(["git", "-C", self.repo, *args], check=True, capture_output=True, text=True).stdout.strip()

    def write(self, rel, text):
        path = os.path.join(self.repo, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            f.write(text)

    def commit(self, message):
        self.git("add", "-A")
        self.git("commit", "-q", "-m", message)
        return self.git("rev-parse", "--short", "HEAD")

    def record(self, text):
        self.write(vf.DOC, text)
        self.commit("검증 기록")

    def test_skips_when_only_other_files_changed(self):
        self.record(doc(self.base))
        self.write("README.md", "b")
        self.commit("문서")
        mode, reason, base = vf.decide(self.repo, *ARGS)
        self.assertEqual((mode, base), ("skip", self.base), reason)

    def test_runs_when_related_file_changed(self):
        self.record(doc(self.base))
        for rel in ("ios/ScoreAnatomy/App.swift", "ios/ScoreAnatomyUITests/Support/X.swift", "src/tapGuard.ts", "index.html"):
            with self.subTest(rel=rel):
                self.write(rel, "changed " + rel)
                self.commit("바꿈")
                mode, reason, _ = vf.decide(self.repo, *ARGS)
                self.assertEqual(mode, "run")
                self.assertIn("바뀐 관련 파일", reason)

    def test_runs_when_related_file_is_dirty(self):
        self.record(doc(self.base))
        self.write("ios/ScoreAnatomy/App.swift", "dirty")
        self.assertEqual(vf.decide(self.repo, *ARGS)[0], "run")

    def test_runs_when_doc_is_not_a_full_first034_pass(self):
        cases = {
            "22번 실패": doc(self.base, extras="22번 실패."),
            "22번 건너뜀": doc(self.base, extras="22번 통과(첫 누름 재측정 건너뜀)."),
            "바뀜 있음": doc(self.base, repo_note=" (커밋하지 않은 바뀜이나 추적하지 않는 파일: 시작 있음)"),
            "first034 없음": doc(self.base, row="| 22 | 요소별 | 통과 | held18 통과. 첫 누름 재측정(first034) 건너뜀: x | 기준 |"),
            "없는 커밋": doc("abcdef1"),
        }
        for name, text in cases.items():
            with self.subTest(name=name):
                self.record(text)
                self.assertEqual(vf.decide(self.repo, *ARGS)[0], "run")

    def test_runs_when_xcode_or_runtime_differs(self):
        self.record(doc(self.base))
        self.assertEqual(vf.decide(self.repo, "26.5", "17F1", "26.4.1", "18.4")[0], "run")
        self.assertEqual(vf.decide(self.repo, "26.4.1", "17E202", "26.5", "18.4")[0], "run")
        # 문서의 26.4.1 과 지금 26.4 는 다른 런타임이다(부분 문자열로 같다고 보지 않는다).
        self.assertEqual(vf.decide(self.repo, "26.4.1", "17E202", "26.4", "18.4")[0], "run")

    def test_force(self):
        self.record(doc(self.base))
        self.assertEqual(vf.decide(self.repo, *ARGS, force="1")[0], "run")
        self.write("ios/ScoreAnatomy/App.swift", "dirty")
        self.assertEqual(vf.decide(self.repo, *ARGS, force="0"), ("skip", "SA_FIRST034=0 으로 손으로 건너뜀", ""))

    def test_no_doc_runs(self):
        self.assertEqual(vf.decide(self.repo, *ARGS)[0], "run")


if __name__ == "__main__":
    unittest.main()
