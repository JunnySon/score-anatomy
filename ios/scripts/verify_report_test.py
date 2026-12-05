#!/usr/bin/env python3
"""verify_report.py 가 결과 문서에 취소선이 될 맨 물결표를 남기지 않는지 보는 단위 테스트. Xcode 없이 돈다.

GitHub 은 한 문단이나 표 칸에 코드 표기 밖 물결표가 둘 있으면 그 사이를 취소선으로 보여 준다.
verify.sh 는 이 테스트를 부르지 않는다. 혼자 돌릴 때: python3 -B ios/scripts/verify_report_test.py
"""
import os
import re
import sys
import time
import unittest

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import verify_report as vr  # noqa: E402


def open_tildes(text):
    """코드 표기 밖에서 백슬래시로 막지 않은 물결표 수(GitHub 이 취소선 짝으로 쓸 수 있는 것)."""
    return len(vr.OPEN_TILDE.findall(vr.CODE_SPAN.sub("", text)))


def parts(line):
    """GitHub 이 따로 보는 덩어리. 표 줄이면 칸마다, 아니면 줄 하나."""
    return line.split("|") if line.lstrip().startswith("|") else [line]


class MdCodeTest(unittest.TestCase):
    def test_wraps_with_longer_fence(self):
        self.assertEqual(vr.md_code("1~2"), "`1~2`")
        self.assertEqual(vr.md_code("a`b"), "``a`b``")
        self.assertEqual(vr.md_code("`a"), "`` `a ``")
        self.assertEqual(vr.md_code(" a "), "`  a  `")

    def test_no_strike_keeps_wrapped_line(self):
        line = "- " + vr.md_code('{"chip": "1등급 컷 88~92점", "range": "3~7"}')
        self.assertEqual(vr.no_strike(line), line)


class NoStrikeTest(unittest.TestCase):
    def check(self, line, expected):
        out = vr.no_strike(line)
        self.assertEqual(out, expected)
        for part in parts(out):
            self.assertEqual(open_tildes(part), 0, part)

    def test_paragraph_words_become_code(self):
        self.check("칩 1등급 컷 88~92점, 2등급 80~87점", "칩 1등급 컷 `88~92점`, 2등급 `80~87점`")

    def test_line_without_tilde_is_unchanged(self):
        self.check("| 3 | 화면 | 통과 | 흐름 `값 |", "| 3 | 화면 | 통과 | 흐름 `값 |")

    def test_table_cells_are_separate(self):
        # 다른 칸의 백틱끼리는 코드 표기가 되지 않는다(GitHub 은 칸을 먼저 나눈다).
        self.check("| a`b | c~d~e | f`g |", "| a`b | `c~d~e` | f`g |")

    def test_code_in_other_cell_gets_no_backslash(self):
        line = "| 3 | 화면 | 통과 | 흐름 `값 | 1개 통과(78점, `3~7점`, 약 75점, `6~10점`) |"
        self.check(line, line)

    def test_stray_backtick_uses_backslash(self):
        self.check("흐름 `값 3~7점 과 6~10점", "흐름 `값 3\\~7점 과 6\\~10점")

    def test_word_touching_code_uses_backslash(self):
        self.check("`code`~x 와 y~z", "`code`\\~x 와 y\\~z")

    def test_escaped_tilde_is_not_escaped_again(self):
        self.check("`a b\\~c d~e", "`a b\\~c d\\~e")
        self.check("`a b\\\\~c", "`a b\\\\\\~c")

    def test_long_word_is_quick(self):
        line = "x" * 50000 + " a~b"
        start = time.monotonic()
        out = vr.no_strike(line)
        self.assertLess(time.monotonic() - start, 2)
        self.assertTrue(out.endswith(" `a~b`"))


class SpanTest(unittest.TestCase):
    def test_span(self):
        self.assertEqual(vr.span(279, 308), "279부터 308까지")
        self.assertEqual(vr.span("0.39", "0.40", "초"), "0.39초부터 0.40초까지")
        self.assertEqual(vr.span("0.38", "0.38", "초"), "0.38초")
        self.assertNotIn("~", vr.span(1, 2))


if __name__ == "__main__":
    unittest.main()
