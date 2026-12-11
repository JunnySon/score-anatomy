#!/usr/bin/env python3
"""verify_report.py 가 결과 문서에 취소선이 될 맨 물결표를 남기지 않는지 보는 단위 테스트. Xcode 없이 돈다.

GitHub 은 한 문단이나 표 칸에 코드 표기 밖 물결표가 둘 있으면 그 사이를 취소선으로 보여 준다.
기대 출력은 이 맥의 cmark-gfm 0.29.0.gfm.13 으로 그려 취소선이 없음을 확인한 것이다. 이 라이브러리가 GitHub 과 같게 그린다는
것은 2026-12-05 에 GitHub 의 /markdown 과 함께 300줄을 그려 견줘 확인했다. 그 라이브러리를 읽을 수 있으면 GfmTest 와 다른
시험 몇이 직접 그려 취소선이 없는지 본다. 없으면 GfmTest 를 건너뛰고, 다른 시험은 그려 보는 확인만 빼고 돈다.
RenderTest 는 가짜 verify 폴더로 render 전체를 돌린다.
verify.sh 는 이 테스트를 부르지 않는다. 혼자 돌릴 때: python3 -B ios/scripts/verify_report_test.py
"""
import contextlib
import ctypes
import html
import io
import json
import os
import random
import re
import string
import sys
import tempfile
import time
import unittest

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import verify_report as vr  # noqa: E402


def open_tildes(text):
    """GitHub 이 취소선 짝으로 쓸 수 있는 물결표 수. 모듈의 정규식을 쓰지 않고 CommonMark 대로 훑는다.
    백슬래시 뒤 문장 부호는 글자이고, 백틱 줄은 길이가 같은 다음 백틱 줄까지 코드 표기이며, 짝이 없으면 글자다.
    HTML 과 자동 링크는 모르므로 그것이 없는 글에만 쓴다."""
    count, i = 0, 0
    while i < len(text):
        if text[i] == "\\" and i + 1 < len(text) and text[i + 1] in string.punctuation:
            i += 2
        elif text[i] == "`":
            j = i
            while j < len(text) and text[j] == "`":
                j += 1
            run = text[i:j]
            k = text.find(run, j)
            while k != -1 and (text[k - 1] == "`" or text[k + len(run):k + len(run) + 1] == "`"):
                k = text.find(run, k + 1)
            i = j if k == -1 else k + len(run)
        else:
            count += text[i] == "~"
            i += 1
    return count


def parts(line):
    """GitHub 이 따로 보는 덩어리. 표 줄이면 칸마다(앞에 백슬래시가 없는 세로 막대에서 나눔), 아니면 줄 하나."""
    return re.split(r"(?<!\\)\|", line) if line.lstrip().startswith("|") else [line]


class MdCodeTest(unittest.TestCase):
    def test_wraps_with_longer_fence(self):
        self.assertEqual(vr.md_code("1~2"), "`1~2`")
        self.assertEqual(vr.md_code("a`b"), "``a`b``")
        self.assertEqual(vr.md_code("`a"), "`` `a ``")
        self.assertEqual(vr.md_code(" a "), "`  a  `")

    def test_no_strike_keeps_wrapped_line(self):
        line = "- " + vr.md_code('{"chip": "1등급 컷 88~92점", "range": "3~7"}')
        self.assertEqual(vr.no_strike(line), line)

    def test_truncated_json_ending_in_backslash_is_unchanged(self):
        # 숫자 기록은 500자에서 잘리므로 JSON 의 \\ 가운데에서 잘려 백슬래시 하나로 끝날 수 있다. 코드 표기 안의 백슬래시는
        # 글자라서 다음 백틱이 코드 표기를 닫는다.
        line = "- " + vr.md_code('{"chip": "88~92", "msg": "a\\')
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

    def test_escaped_backtick_blocks_every_tilde(self):
        # 백슬래시 뒤 백틱은 코드 표기를 열지 않는다.
        self.check("메시지 \\`a~b~c`", "메시지 \\`a\\~b\\~c`")
        self.check("| x | \\`a~b~c` | y |", "| x | \\`a\\~b\\~c` | y |")
        self.check("\\`x `a~b` c~d", "\\`x `a~b` c\\~d")

    def test_escaped_pipe_does_not_split_cell(self):
        line = "| x | `a\\|b~c~d` | y |"
        self.check(line, line)

    def test_escaped_pipe_is_read_as_pipe_in_cell(self):
        # GitHub 은 칸 안의 \| 를 | 로 바꾼 뒤 읽는다. 그러면 <a|`b@c.d> 는 메일 자동 링크라서 그 안의 백틱은 코드 표기를 열지 않는다.
        # \| 앞의 낱말은 백슬래시 없이 감싸고, 칸을 가르지 않게 \| 는 그대로 둔다. open_tildes 는 자동 링크를 몰라 꼴 안의 백틱을
        # 코드 표기로 보고 막지 않은 줄의 맨 물결표도 세지 못하므로, 자동 링크가 든 앞 두 줄은 기대 출력과 그려 보기로만 본다.
        for line, expected in (("| <a\\|`b@c.d> x~y z~w` |", "| <a\\|`b@c.d> x\\~y z\\~w` |"),
                               ("| <a`b\\|c@d.e> x~y z~w` |", "| <a`b\\|c@d.e> x\\~y z\\~w` |"),
                               ("| a~b\\|c~d |", "| `a~b`\\|`c~d` |"),
                               ("| a~b\\\\|c~d |", "| a\\~b\\\\|c\\~d |")):
            if "<" in line:
                self.assertEqual(vr.no_strike(line), expected)
            else:
                self.check(line, expected)
            if CMARK:
                page = gfm("| h |\n| --- |\n" + expected + "\n")
                self.assertNotIn("<del>", page, line)
                self.assertEqual(visible(page), visible(gfm("| h |\n| --- |\n" + line + "\n", strike=False)), line)

    def test_mail_in_word_keeps_link(self):
        # 감싸면 GitHub 이 맨 메일 주소에 거는 링크가 코드 표기 안에서 사라지므로 @ 가 든 물결표 낱말이 있으면 백슬래시로 막는다.
        # 칸에서는 \| 를 | 로 바꾼 글로 보므로 \| 옆의 낱말도 그렇다.
        for line, expected in (("- 연락 x@y.z~1 와 a~b", "- 연락 x@y.z\\~1 와 a\\~b"),
                               ("| a~b\\| x@y.z~1 |", "| a\\~b\\| x@y.z\\~1 |"),
                               ("| ~\\|b@c.da~b |", "| \\~\\|b@c.da\\~b |")):
            self.check(line, expected)
            if CMARK:
                head = "| h |\n| --- |\n" if line.startswith("|") else ""
                page, orig = gfm(head + expected + "\n"), gfm(head + line + "\n", strike=False)
                self.assertNotIn("<del>", page, line)
                self.assertIn('href="mailto:', page, line)
                self.assertEqual((visible(page), links(page)), (visible(orig), links(orig)), line)

    def test_cut_address_with_at_sign(self):
        # 끊은 주소에 @ 가 있으면 GitHub 은 그 앞뒤를 맨 메일 주소로 읽어 원래 주소와 다른 메일 링크를 건다(받아들인 비용,
        # EXT_LINK 설명). 취소선은 없고 보이는 글자는 같다.
        line = "x http://user@host.com/~p z"
        self.check(line, "x http:\\//user@host.com/\\~p z")
        if CMARK:
            page, orig = gfm(vr.no_strike(line) + "\n"), gfm(line + "\n", strike=False)
            self.assertEqual(visible(page), visible(orig))
            self.assertEqual((links(page), links(orig)), (['<a href="mailto:user@host.com">'], ['<a href="http://user@host.com/~p">']))

    def test_word_with_backslash_is_not_wrapped(self):
        # 감싸면 백슬래시가 코드 표기 안에서 글자로 보인다. 칸에서는 GitHub 처럼 \| 를 | 로 바꾼 글로 보므로 \| 앞 낱말에는
        # 백슬래시가 없어 감싸고, \| 는 코드 표기 밖에 그대로 남아 칸이 갈라지지 않는다.
        line = "| x | a~b\\|c | y |"
        self.check(line, "| x | `a~b`\\|c | y |")
        self.assertEqual(len(vr.TABLE_PIPE.split(vr.no_strike(line))), len(vr.TABLE_PIPE.split(line)))
        self.check("a~b\\(x) 와 c~d", "a\\~b\\(x) 와 c\\~d")

    def test_backticks_in_html_and_autolinks_are_text(self):
        self.assertEqual(vr.no_strike("<a title='`'>`b~c` d~e"), "<a title='`'>`b~c` `d~e`")
        self.assertEqual(vr.no_strike("<http://h/`>`b~c` d~e"), "<http://h/`>`b~c` `d~e`")
        self.assertEqual(vr.no_strike("x <i title=\"a~b\"> c~d"), "x <i title=\"a~b\"> `c~d`")

    def test_unclosed_comment_hides_later_cdata(self):
        # 닫히지 않은 <!-- 뒤의 <![CDATA[ 는 HTML 이 아니라서 그 안의 물결표와 백틱이 글자다.
        self.assertEqual(vr.no_strike("x <!--a~b\\`<\\~p`` e`f ``<![CDATA[~`]]>1<.`c~d`"),
                         "x <!--a\\~b\\`<\\~p`` e`f ``<![CDATA[\\~`]]>1<.`c\\~d`")
        # < 에 붙은 낱말을 감싸면 <!-- 가 깨져 뒤의 읽힘이 바뀌므로 백슬래시를 쓴다.
        self.assertEqual(vr.no_strike("<!--a~b <![CDATA[c~d]]>"), "<!--a\\~b <![CDATA[c\\~d]]>")
        self.assertEqual(vr.no_strike("<?a~b"), "<?a\\~b")

    def test_github_backtick_memory(self):
        # GitHub 은 이 줄의 `c~d` 를 코드 표기로 보지 않는다(inline_pieces).
        self.assertEqual(vr.no_strike("x `` e`f ``` z~w` `c~d` y~z"), "x `` e`f ``` z~w` `c\\~d` y\\~z")

    def test_addresses_are_cut(self):
        # 맨 글 주소는 GitHub 이 날 글 그대로 링크로 만들므로 : 과 // 사이, www 와 . 사이를 백슬래시로 끊는다.
        self.check("see http://x/a~b and (www.y.z/c~d)", "see `http://x/a~b` and (`www.y.z/c~d`)")
        self.check("http://x/(a~b) c", "http:\\//x/(`a~b`) c")
        self.check("www.x.y a~b", "www\\.x.y `a~b`")
        # 엉킨 글의 물결표 낱말 안 주소도 끊는다. 끊지 않으면 주소가 뒤의 백틱까지 먹어 코드 표기가 풀린다.
        self.check("\\` http://h/a~b`c d~e f~g `", "\\` http:\\//h/a\\~b`c d~e f~g `")
        if CMARK:
            self.assertNotIn("<del>", gfm(vr.no_strike("\\` http://h/a~b`c d~e f~g `") + "\n"))

    def test_markdown_link_escapes_every_tilde(self):
        # 링크 주소 안의 백틱은 글자라서 덩어리 나눔을 믿지 않고 코드 표기 안까지 백슬래시를 둔다.
        self.assertEqual(vr.no_strike("[a](b`c) d~e `f~g`"), "[a](b`c) d\\~e `f\\~g`")
        # 참조 링크의 이름도 날 글로 읽힌다(정의가 인용이나 번호 목록 안에 있어도 쓰인다).
        self.assertEqual(vr.no_strike("x [y][a`b] c~d~e `"), "x [y][a`b] c\\~d\\~e `")

    def test_markup_in_word_uses_backslash(self):
        # 강조 표시와 HTML 개체가 든 낱말을 코드 표기로 감싸면 그 글자가 그대로 보인다.
        self.check("- 결과 *88~92점* 확인", "- 결과 *88\\~92점* 확인")
        self.check("| 요소 _1~2_ |", "| 요소 _1\\~2_ |")
        self.check("- a~b&amp;c 와 c~d", "- a\\~b&amp;c 와 c\\~d")

    def test_cmark_boundary_readings(self):
        # cmark-gfm 이 덩어리로 보는지 아닌지가 갈리는 경계. 출력은 이 맥의 cmark-gfm 으로 그려 취소선이 없음을 확인한 것이다.
        cases = [("x <![cdata[`]]> a~b c~d `y`", "x <![cdata[`]]> `a~b` `c~d` `y`"),
                 ("x <!doctype `> a~b c~d `y`", "x <!doctype `> a~b c~d `y`"),
                 ("x <!DOCTYPE`> a~b c~d `y`", "x <!DOCTYPE`> a~b c~d `y`"),
                 ("x <!---> a~b c~d -->", "x <!---> `a~b` `c~d` -->"),
                 ("x <!--> a~b c~d -->", "x <!--> `a~b` `c~d` -->"),
                 ("x <a b=c`d> a~b c~d `y`", "x <a b=c`d> a~b c~d `y`"),
                 ("x <a:`> a~b c~d `y`", "x <a:`> a~b c~d `y`"),
                 ("x <" + "a" * 33 + ":`> a~b c~d `y`", "x <" + "a" * 33 + ":`> a~b c~d `y`"),
                 ("x <" + "a" * 32 + ":`> a~b c~d `y`", "x <" + "a" * 32 + ":`> `a~b` `c~d` `y`"),
                 ("x " + "`" * 81 + " a~b c~d " + "`" * 81, "x " + "`" * 81 + " a\\~b c\\~d " + "`" * 81),
                 ("x " + "`" * 80 + " a~b c~d " + "`" * 80, "x " + "`" * 80 + " a~b c~d " + "`" * 80),
                 ("a~b http://h/` c~d e~f `", "`a~b` http:\\//h/` c~d e~f `")]
        for line, expected in cases:
            out = vr.no_strike(line)
            self.assertEqual(out, expected)
            if CMARK:
                self.assertNotIn("<del>", gfm(out + "\n"), line)

    def test_long_word_is_quick(self):
        line = "x" * 50000 + " a~b"
        start = time.monotonic()
        out = vr.no_strike(line)
        self.assertLess(time.monotonic() - start, 2)
        self.assertTrue(out.endswith(" `a~b`"))

    def test_many_backticks_and_brackets_are_quick(self):
        lines = ["`` " + "`x` " * 20000 + "a~b", " ".join("`" * n for n in range(1, 120)) * 20 + " a~b",
                 "<!--" + "-" * 50000 + " a~b", ("<a b='" + "x" * 100) * 500 + " a~b", "x~" + "<" * 50000,
                 "x~" + "<![CDATA[a" * 5000, "x~" + "<?a" * 15000, "x~" + "<!A b" * 10000, "x~" + "<!--a" * 10000]
        for line in lines:
            start = time.monotonic()
            vr.no_strike(line)
            self.assertLess(time.monotonic() - start, 2)


class InlinePiecesTest(unittest.TestCase):
    def test_html_and_autolinks_are_pieces(self):
        self.assertEqual(vr.inline_pieces("a <i title='`'>`b` c"), ["a ", "<i title='`'>", "", "`b`", " c"])
        self.assertEqual(vr.inline_pieces("<x@y.z>`a` <http://h/`>"), ["", "<x@y.z>", "", "`a`", " ", "<http://h/`>", ""])

    def test_nul_in_autolink(self):
        # GitHub 은 NUL 을 U+FFFD 로 바꾼 뒤 읽어서 NUL 이 든 주소 자동 링크도 자동 링크다.
        line = "<http://a" + chr(0) + "~b> c"
        self.assertEqual(vr.inline_pieces(line), ["", line[:-2], " c"])

    def test_escaped_backtick_opens_nothing(self):
        self.assertEqual(vr.inline_pieces("\\`a~b` c"), ["\\`a~b` c"])

    def test_unclosed_comment_stops_later_declarations(self):
        # GitHub 은 닫히지 않은 <!-- 뒤에서 <![CDATA[ 와 <!X 를 HTML 로 보지 않는다. 처리 명령과 태그는 본다.
        self.assertEqual(vr.inline_pieces("<!--a <![CDATA[b]]> <?c?>"), ["<!--a <![CDATA[b]]> ", "<?c?>", ""])
        self.assertEqual(vr.inline_pieces("<!--a--->b-->"), ["", "<!--a--->b-->", ""])
        self.assertEqual(vr.inline_pieces("<?a <??> b"), ["<?a <??> b"])

    def test_github_backtick_memory(self):
        # 앞의 `` 가 끝까지 찾은 뒤 `f ``` z~w` 를 찾으며 길이 1 의 자리를 당겨 놓아 `c~d` 의 닫는 백틱을 못 찾는다.
        self.assertEqual(vr.inline_pieces("x `` e`f ``` z~w` `c~d` y"), ["x `` e", "`f ``` z~w`", " `c~d` y"])


class NoStrikeLinesTest(unittest.TestCase):
    def check(self, lines, expected):
        out = vr.no_strike_lines(lines)
        self.assertEqual(out, expected)
        if CMARK:
            self.assertNotIn("<del>", gfm("\n".join(out) + "\n"))

    def test_pipe_only_line_ends_table(self):
        # GitHub 은 칸이 없는 | 한 글자 줄에서 표를 끝내고 뒤의 | 줄들을 문단으로 읽는다.
        self.check(["", "| a |", "| --- |", "|", "| `a | `p~q~r` |", ""],
                   ["", "| a |", "| --- |", "|", "| `a | `p\\~q\\~r` |", ""])

    def test_table_cells_counts_like_github(self):
        # 마지막 | 뒤의 빈칸, 탭, \v, \f 는 칸이 아니고, U+00A0 과 U+3000 은 글자라서 칸이다(이 맥의 cmark-gfm 과 같다).
        for line, cells in (("|", 0), ("| \t", 0), ("|" + chr(11) + chr(12), 0), ("||", 1), ("| |", 1), ("| a |", 1),
                            ("| a | b", 2), ("| a \\| b |", 1), ("| a \\\\| b |", 1), ("| a |" + chr(0xA0), 2),
                            ("| a |" + chr(0x3000), 2)):
            self.assertEqual(vr.table_cells(line), cells, repr(line))

    def test_table_ends_at_github_size_limits(self):
        # GitHub 은 칸이 65535개 이상인 줄에서, 또는 머리 줄보다 칸이 적은 줄에 채운 빈 칸이 0x80000 개를 넘은 뒤의 줄에서 표를
        # 끝내고 그 줄부터 문단으로 읽는다(머리 줄이 65535칸이면 표가 아니다). 그런 줄을 칸마다 막으면 앞 칸의 백틱이 감싼
        # 백틱과 짝을 이뤄 취소선이 되므로 all_escaped 로 막는다. 한도 바로 안쪽의 줄은 칸마다 막는다. 4097칸 머리 줄 뒤의 한 칸
        # 줄은 4096칸씩 채워 128줄째에 꼭 0x80000 이 되고, 머리 줄보다 칸이 많은 줄은 채운 수를 줄이지 않는다.
        last = "| `p | b~c d~e |"
        wide = ["", "|" + " a |" * 4097, "|" + " --- |" * 4097]
        for lines, inside in ((["", "| a | b |", "| --- | --- |", "|" + " x |" * 65534], True),
                              (["", "| a | b |", "| --- | --- |", "|" + " x |" * 65535], False),
                              (["", "|" + " a |" * 65534, "|" + " --- |" * 65534], True),
                              (["", "|" + " a |" * 65535, "|" + " --- |" * 65535], False),
                              (wide + ["| x |"] * 128, True), (wide + ["| x |"] * 129, False),
                              (wide + ["| x |"] * 128 + ["|" + " x |" * 4096], False),
                              (wide + ["|" + " x |" * 8194] + ["| x |"] * 129, False),
                              # 머리 줄보다 칸이 많은 줄은 채운 수를 늘리지도 않고, 채운 수는 표마다 새로 센다.
                              (wide + ["|" + " x |" * 8194] + ["| x |"] * 128, True),
                              (wide + ["| x |"] * 128 + ["", "x", "", "| a | b |", "| --- | --- |", "| y |"], True)):
            out = vr.no_strike_lines(lines + [last, ""])
            self.assertEqual(out[-2], "| `p | `b~c` `d~e` |" if inside else "| `p | b\\~c d\\~e |", (len(lines), inside))
            if CMARK:
                self.assertNotIn("<del>", gfm("\n".join(out) + "\n"), (len(lines), inside))
        # 한도에 걸린 줄 자체도 표 밖이라 all_escaped 로 막는다(채운 칸이 꼭 0x80001 이 된 뒤의 줄은 위에서 본다).
        row = "| `p | b~c d~e |" + " x |" * 65533
        out = vr.no_strike_lines(["", "| a | b |", "| --- | --- |", row, ""])
        self.assertEqual(out[3], vr.all_escaped(row))
        if CMARK:
            self.assertNotIn("<del>", gfm("\n".join(out) + "\n"))

    def test_header_needs_closing_pipe(self):
        # 머리 줄이 막히지 않은 | 로 끝나지 않으면 GitHub 이 세는 칸 수가 하나 늘어 나눔 줄과 맞지 않을 수 있다.
        for head in ("| a | b", "| a | b \\|"):
            self.check(["", head, "| --- |", "| `a | `p~q~r` |", ""], ["", head, "| --- |", "| `a | `p\\~q\\~r` |", ""])

    def test_definition_in_quote(self):
        self.check(["> [a`b]: u", "", "x [y][a`b] c~d~e `"], ["> [a`b]: u", "", "x [y][a`b] c\\~d\\~e `"])

    def test_definition_anywhere_escapes_whole_document(self):
        # 링크 정의는 인용, 번호 목록, 겹친 목록, 들여 쓴 줄 안에도, 이름이 두 줄에 걸쳐서도 온다. 줄마다 다른 길로 막으면 정의와
        # 참조의 이름이 달라져 링크가 사라지거나, 정의의 주소와 제목이 코드 표기로 감싸진다. 정의가 될 수 있는 줄이 있으면 모든
        # 줄을 all_escaped 로 막아 링크, 주소, 제목, 보이는 글자가 원래와 같다. 이름 안의 \] 는 이름을 닫지 않는다.
        for lines in (["> [a~b]: http://x.y/", "", "see [a~b] `"], ["> [a]: http://x.y/a~b", "", "see [a]"],
                      ['> [a]: http://x.y/ "t~x"', "", "see [a]"], ["1. [a~b]: http://x.y/", "", "see [a~b] `"],
                      ["- - [k]: /p/a~b", "", "see [k]"], ["- a", "", "    [k]: /p/a~b", "", "see [k]"],
                      ["[a", "b~c]: http://x", "", "see [a b~c]"], ["> [`a~b`]: http://x", "", "see [a~b]"],
                      ["> [a~b]: http://x.y/", "", "| h |", "| --- |", "| [a~b] `x |"], ["> [a\\]b~c]: /u", "", "see [a\\]b~c] `"],
                      # 줄 머리의 여러 꼴(빈칸 없는 >, 탭, 두 자리 번호, 1)), 이름 끝의 백슬래시 둘, 덩어리 첫 줄이 아닌 정의.
                      [">[a~b]: http://x", "", "see [a~b] `"], [">\t[a~b]: http://x", "", "see [a~b] `"],
                      ["-\t[a~b]: http://x", "", "see [a~b] `"], ["- a", "", "\t[k]: /p/a~b", "", "see [k]"],
                      ["10. [a~b]: http://x", "", "see [a~b] `"], ["1) [a~b]: http://x", "", "see [a~b] `"],
                      ["> [a\\\\]: http://x/a~b", "", "see [a\\\\]"], ["# a", "# b", "# c]", "[a~b]: http://x", "", "see [a~b] `"],
                      ["- x", "- [a~b]: http://x", "", "see [a~b] `"], ["[x", "", "[a~b]: http://x", "", "see [a~b] `"],
                      ["# t", "[a~b]: http://x", "", "see [a~b] `"]):
            self.check(lines, [vr.all_escaped(line) for line in lines])
            if CMARK:
                page, orig = gfm("\n".join(vr.no_strike_lines(lines)) + "\n"), gfm("\n".join(lines) + "\n", strike=False)
                self.assertEqual((visible(page), links(page)), (visible(orig), links(orig)), lines)
        # 할 일 목록 상자 뒤의 정의는 GitHub 이 상자를 블록을 읽을 때 떼면 정의다. 어느 쪽으로 읽어도 원래와 같아야 한다.
        for lines in (["- [ ] [a~b]: /u", "", "see [a~b] `"], ["- [x] [a]: /u~v", "", "see [a]"], ['* [X] [a]: /u "t~x"', "", "see [a]"],
                      ["1. [ ] [k]: /p/a~b", "", "see [k]"], ["- [ ]\t[a]: /u~v", "", "see [a]"], ["* [x]\t[a~b]: /u", "", "see [a~b] `"]):
            self.check(lines, [vr.all_escaped(line) for line in lines])
            for task in (False, True) if CMARK else ():
                page = gfm("\n".join(vr.no_strike_lines(lines)) + "\n", tasklist=task)
                orig = gfm("\n".join(lines) + "\n", strike=False, tasklist=task)
                self.assertEqual((visible(page), links(page)), (visible(orig), links(orig)), (lines, task))
        # 각주 이름은 백슬래시를 글자로 본다. 정의를 놓쳐 낱말을 감싸면 숨은 각주 정의 글이 보이게 된다.
        lines = ["- [^\\]:/a~b z"]
        self.check(lines, [vr.all_escaped(line) for line in lines])
        if CMARK:
            page = gfm("\n".join(vr.no_strike_lines(lines)) + "\n", footnotes=True)
            orig = gfm("\n".join(lines) + "\n", strike=False, footnotes=True)
            self.assertEqual((visible(page), links(page)), (visible(orig), links(orig)))
        # 글 가운데나 코드 표기와 주석 안의 ]:, 이름을 닫는 첫 ] 뒤에 : 가 오지 않는 줄(빈칸 없이 이름이 붙은 할 일 상자 포함),
        # 빈 줄 너머의 ]:, 표 줄은 정의가 아니므로 줄마다 막는다.
        for lines, expected in ((["x `a]: b~c` d~e"], ["x `a]: b~c` `d~e`"]), (["x `[a]: b~c` d~e"], ["x `[a]: b~c` `d~e`"]),
                                (["[a] b]: c~d"], ["[a] b]: `c~d`"]), (["- [x][a]: b", "", "c `d~e` f~g"], ["- [x][a]: b", "", "c `d~e` `f~g`"]),
                                (["[a", "", "b]: c~d"], ["[a", "", "b]: `c~d`"]),
                                (["x <!-- a]: --> b~c d~e"], ["x <!-- a]: --> `b~c` `d~e`"]),
                                (["", "| h |", "| --- |", "| a]: b~c |"], ["", "| h |", "| --- |", "| a]: `b~c` |"])):
            self.check(lines, expected)

    def test_many_definition_starts_are_quick(self):
        for lines in (["[a"] * 50000 + ["b~c"], ["> [" + "\\" * 3000 + "]"] * 2000 + ["b~c"], ["[" + "a" * 5000] * 2000):
            start = time.monotonic()
            vr.no_strike_lines(lines)
            self.assertLess(time.monotonic() - start, 2)

    def test_all_escaped_keeps_autolinks(self):
        # 자동 링크 안의 물결표는 취소선이 되지 않는다. 백슬래시를 넣으면 메일 자동 링크가 깨지고 주소에 백슬래시가 보인다.
        self.assertEqual(vr.all_escaped("- 연락 <a~b@c.d> 와 1~2"), "- 연락 <a~b@c.d> 와 1\\~2")
        self.assertEqual(vr.all_escaped("<http://h/a~b> c~d"), "<http://h/a~b> c\\~d")
        self.assertEqual(vr.all_escaped("\\<http://h/a~b>"), "\\<http:\\//h/a\\~b>")
        self.check(["- 연락 <a~b@c.d>", "다음 줄 1~2", "<http://h/a~b> c~d"],
                   ["- 연락 <a~b@c.d>", "다음 줄 1\\~2", "<http://h/a~b> c\\~d"])
        # 닫는 글자가 꼴 밖에만 있으면 꼴은 그대로 둔다(all_escaped 로 가는 표 줄에는 늘 | 가 있다).
        self.assertEqual(vr.all_escaped("x](y <http://h/a~b> c~d"), "x](y <http://h/a~b> c\\~d")
        lines = ["> | h | h |", "> | --- | --- |", "> | <a~b@c.d> | 1~2 |"]
        self.check(lines, ["> | h | h |", "> | --- | --- |", "> | <a~b@c.d> | 1\\~2 |"])
        if CMARK:
            self.assertIn('href="mailto:a~b@c.d"', gfm("\n".join(vr.no_strike_lines(lines)) + "\n"))
        # 닫는 글자가 아닌 문장 부호와 숫자가 든 꼴, 백슬래시 두 개 뒤(막히지 않은 <)의 꼴, 여러 문장 부호가 든 메일 꼴도
        # 그대로 둔다. 닫는 글자 모음을 넓히거나 백슬래시 수를 잘못 세면 링크가 깨지고 주소에 백슬래시가 보인다.
        for line, expected in (("x](y <http://h/a~b_c-d+e?g=0123456789&h=2#i(j{k}$l!m%n^o*p\\q=r[s> c~d",
                                "x](y <http://h/a~b_c-d+e?g=0123456789&h=2#i(j{k}$l!m%n^o*p\\q=r[s> c\\~d"),
                               ("x](y \\\\<http://h/a~b> c~d", "x](y \\\\<http://h/a~b> c\\~d")):
            self.assertEqual(vr.all_escaped(line), expected)
            if CMARK:
                self.assertEqual(links(gfm(expected + "\n")), links(gfm(line + "\n", strike=False)), line)
        lines = ["- 연락 <a.b-c_d+e~f@g-h.i>", "다음 줄 1~2"]
        self.check(lines, ["- 연락 <a.b-c_d+e~f@g-h.i>", "다음 줄 1\\~2"])
        if CMARK:
            self.assertIn('href="mailto:a.b-c_d+e~f@g-h.i"', gfm("\n".join(vr.no_strike_lines(lines)) + "\n"))

    def test_autolink_shape_with_closer_is_escaped(self):
        # 앞에서 열린 코드 표기(백틱), 링크 주소())와 제목(따옴표 뒤 )), 링크 이름(]), 표 칸(|)이 자동 링크 꼴 안에서 닫히면
        # GitHub 은 그 꼴을 자동 링크로 읽지 않고 닫힌 자리 뒤의 물결표를 맨 글로 본다. | 는 꼴을 두 칸으로 갈라 앞의 물결표도
        # 맨 글이 된다(http 주소에서는 GFM 확장 자동 링크가 감싸서 드러나지 않는다). 닫는 글자는 물결표 앞, 사이, 뒤에 둔다.
        self.check(["x][y `<http://h/`a~b~c>"], ["x][y `<http:\\//h/`a\\~b\\~c>"])
        self.check(["x][y `<q`a~b~c@d.e>"], ["x][y `<q`a\\~b\\~c@d.e>"])
        self.check(["[a](x<http://h/)a~b~c>"], ["[a](x<http:\\//h/)a\\~b\\~c>"])
        self.check(['x [a](u "t<http://h/")a~b~c>'], ['x [a](u "t<http:\\//h/")a\\~b\\~c>'])
        self.check(["x [a](u 't<http://h/')a~b~c>"], ["x [a](u 't<http:\\//h/')a\\~b\\~c>"])
        self.check(["> [<http://h/]: u", "", "x [y][<http://h/]a~b~c>"], ["> [<http://h/]: u", "", "x [y][<http:\\//h/]a\\~b\\~c>"])
        self.check(["- a `b", "c <http://h/`d~e~f>"], ["- a `b", "c <http:\\//h/`d\\~e\\~f>"])
        self.check(["", "| a | b |", "| --- | --- |", "| 1 | x](y `<http://h/`a~b~c> |", ""],
                   ["", "| a | b |", "| --- | --- |", "| 1 | x](y `<http:\\//h/`a\\~b\\~c> |", ""])
        self.check(["[a](x<http://h/a~b)c~d~e>"], ["[a](x<http:\\//h/a\\~b)c\\~d\\~e>"])
        self.check(["x][y `<http://h/a~b`c~d~e>"], ["x][y `<http:\\//h/a\\~b`c\\~d\\~e>"])
        for row in ("> | <x-y:a~b~c|d> |", "> | <a~b~c|d@e.f> |"):
            lines = ["> | h | h |", "> | --- | --- |", row]
            self.check(lines, [vr.all_escaped(line) for line in lines])
            self.assertNotIn("~", vr.all_escaped(row).replace("\\~", ""))
        # 줄 단위로 all_escaped 를 거치는 GitHub 표 줄. 뒤 줄에 이어진 표 줄과 링크 정의 줄(has_definition)이 있는 문서의 표는
        # table_lines 가 골라도 그 까닭으로, 제목 바로 뒤와 인용 안의 표는 table_lines 가 고르지 않아서 그 길로 간다.
        row = "| <http://h/a|b~c~d> |"
        self.assertEqual(vr.all_escaped(row), "| <http:\\//h/a|b\\~c\\~d> |")
        table = ["| h | h |", "| --- | --- |", row]
        for lines in ([""] + table + ["x"], ["- [k]: u", ""] + table, ["## t"] + table, ["> " + line for line in table]):
            self.check(lines, [vr.all_escaped(line) for line in lines])

    def test_table_cells_and_single_lines(self):
        self.assertEqual(vr.no_strike_lines(["## a~b", "c~d", "- e~f", "", "| h |", "| --- |", "| a~b |", ""]),
                         ["## `a~b`", "`c~d`", "- `e~f`", "", "| h |", "| --- |", "| `a~b` |", ""])

    def test_continued_line_escapes_every_tilde(self):
        # 자료의 줄바꿈으로 목록 항목이 다음 줄로 이어지면 코드 표기가 두 줄에 걸칠 수 있다.
        self.assertEqual(vr.no_strike_lines(["- a `b", "c~d` e~f"]), ["- a `b", "c\\~d` e\\~f"])
        # 둘째 줄만 보면 d~e x~y 가 코드 표기 밖이 아니라 안처럼 보이는 꼴.
        self.check(["- a `b", "c` d~e x~y `f`"], ["- a `b", "c` d\\~e x\\~y `f`"])

    def test_heading_and_list_boundaries(self):
        # 빈칸 없는 #, 일곱 개의 #, 빈칸 없는 - 는 제목이나 목록 항목이 아니라서 앞 줄에 이어진다.
        for first, second in (("#a `b", "c` d~e x~y `f`"), ("####### a `b", "c` d~e x~y `f`"), ("a `b", "-c` d~e x~y `f`")):
            self.check([first, second], [first, vr.all_escaped(second)])

    def test_table_needs_delimiter_and_matching_columns(self):
        head = "| x` | b~c | d~e |"
        for delim in (None, "| --- | --- |", "| --- | --- | --- | z", "| | | |"):
            lines = ["", head] + ([delim] if delim else []) + ["| y | z | w |"]
            self.check(lines, ["", "| x` | b\\~c | d\\~e |"] + lines[2:])

    def test_table_rows_are_split_into_cells(self):
        self.check(["", "| a | b | c |", "| --- | --- | --- |", "| x` | b~c d~e | y` |"],
                   ["", "| a | b | c |", "| --- | --- | --- |", "| x` | `b~c` `d~e` | y` |"])
        # 나눔 줄이 없어 표가 아닌 문단이라 백틱이 칸을 넘어 짝을 이룬다. 앞에 빈칸이 있어 표 밖 | 줄이 아닌 문단 줄로 막는다.
        self.check(["x", "", " | a` | b~c d~e | f` |"], ["x", "", " | a` | b~c d~e | f` |"])

    def test_every_risky_start(self):
        # HTML 덩어리를 여는 줄은 RISKY_LINE 이, 끝의 정의 줄 넷은 has_definition 이 잡아 문서 전체를 all_escaped 로 막는다.
        for start, end in (("<?x", "?>"), ("<script>", "</script>"), ("<!X y", ">"), ("<![CDATA[", "]]>"), ("  <?x", "?>"),
                           ("<SCRIPT>", "</SCRIPT>"), ("<!-- x", "-->"), ("<pre", "</pre>"), ("<style>", "</style>"),
                           ("<textarea>", "</textarea>"), ("<pre class=a>", "</pre>"), ("<script\ttype=x>", "</script>"),
                           ("- [k]: u", "x"), ("* [k]: u", "x"), ("+ [k]: u", "x"), ("[k]: u", "x")):
            lines = [start, "", "| h | h | h |", "| --- | --- | --- |", "| " + end + " | a | b |", "| x` | b~c d~e | y` |"]
            self.check(lines, [vr.all_escaped(line) for line in lines])

    def test_pipe_line_outside_table(self):
        # 나눔 줄이 없으면 표가 아니라 문단이라서 칸으로 나눠 볼 수 없다.
        self.assertEqual(vr.no_strike_lines(["| `a | b~c` d~e |"]), ["| `a | b\\~c` d\\~e |"])

    def test_risky_line_escapes_whole_document(self):
        # 줄 맨 앞의 <!-- 는 빈 줄을 넘어 --> 까지 HTML 로 읽혀 뒤의 표가 표가 아니게 될 수 있다.
        self.assertEqual(vr.no_strike_lines(["- a~b", "", "<!-- x", "", "| h |", "| --- |", "| c~d |"]),
                         ["- a\\~b", "", "<!-- x", "", "| h |", "| --- |", "| c\\~d |"])
        # 링크 정의가 될 수 있는 줄(has_definition)도 문서 전체를 그렇게 막는다.
        self.assertEqual(vr.no_strike_lines(["- [알림]: 1~2", "- a~b"]), ["- [알림]: 1\\~2", "- a\\~b"])


class RenderTest(unittest.TestCase):
    """가짜 verify 폴더(메타 정보와 숫자 기록 몇 줄)로 render 전체를 돌린다. 자료에서 온 물결표가 결과 문서에서 모두 막히는지,
    막기가 판정과 종료 코드를 바꾸지 않는지 본다."""

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        os.makedirs(os.path.join(self.dir, "runs", "main"))
        meta = {"macos": "26.1~26.2", "manifestInfo": "0.3.6 a~b c~d", "startedAt": "11:11", "finishedAt": "13:26",
                "simulators": "SA검증-17~18, SA검증-16~18", "releaseMissing": "주소~키 둘 다"}
        # 500자에서 자른 숫자 기록이 백슬래시 하나로 끝나게 한다(JSON 의 \\ 가운데에서 잘림).
        self.prefix = json.dumps({"a": "1~2 그리고 3~4", "kind": "note", "long": ""}, ensure_ascii=False, sort_keys=True)[:-2]
        self.fill = "x" * (499 - len(self.prefix))
        rows = [{"kind": "webfix", "case": "w~1", "device": "iPhone 17", "os": "26.1", "note": "88~92점 `a`"},
                {"kind": "held", "os": "26.1", "target": "표시~칸", "slug": "marks", "gapMin": 279, "gapMax": 308},
                {"kind": "rhythm", "case": "lock", "gaps": [0.381, 0.384], "madeClicks": []},
                {"kind": "note", "a": "1~2 그리고 3~4", "long": self.fill + "\\"}]
        with open(os.path.join(self.dir, "meta.json"), "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        with open(os.path.join(self.dir, "runs", "main", "metrics.jsonl"), "w", encoding="utf-8") as f:
            f.writelines(json.dumps(r, ensure_ascii=False) + "\n" for r in rows)

    def render(self):
        doc = os.path.join(self.dir, "doc.md")
        printed = io.StringIO()
        with contextlib.redirect_stdout(printed), self.assertRaises(SystemExit) as end:
            vr.cmd_render(self.dir, doc)
        with open(doc, encoding="utf-8") as f:
            return f.read(), printed.getvalue(), end.exception.code

    def test_tildes_from_data_are_blocked(self):
        text, _, _ = self.render()
        for line in text.split("\n"):
            for part in parts(line):
                self.assertEqual(open_tildes(part), 0, line)
        if CMARK:
            self.assertNotIn("<del>", gfm(text))
        self.assertIn("- 맥: macOS `26.1~26.2`,", text)
        self.assertIn("- 실행 시각: 11:11부터 13:26까지.", text)
        self.assertIn('- `w~1`(iPhone 17, iOS 26.1): ``{"note": "88~92점 `a`"}``', text)
        self.assertIn("| 26.1 | `표시~칸` | ", text)
        self.assertIn(" | 279부터 308까지 | ", text)
        numbers = text.split("## 숫자 기록\n\n")[1].split("\n\n")[0].split("\n")
        self.assertEqual(len(numbers), 4)
        self.assertTrue(all(line.startswith("- `") for line in numbers), numbers)
        self.assertEqual(numbers[3], "- `" + self.prefix + self.fill + "\\`")

    def test_date_differs_note_only_when_present(self):
        # LookTests 가 날짜만 다른 요소를 화소에서 뺐을 때만 15번에 적는다. 없으면 문구가 없다.
        os.makedirs(os.path.join(self.dir, "look"))
        screens = [{"screen": f"s{i}", "fullDiffPixels": 0, "dateDiffers": []} for i in range(9)]
        with open(os.path.join(self.dir, "look", "compare.json"), "w", encoding="utf-8") as f:
            json.dump({"screens": screens, "problems": []}, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertNotIn("날짜나 시각만 달라", text)
        screens[7]["dateDiffers"] = ["기록 열기, (날짜), 78점", "기록 지우기, (날짜), 78점"]
        with open(os.path.join(self.dir, "look", "compare.json"), "w", encoding="utf-8") as f:
            json.dump({"screens": screens, "problems": []}, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertIn("이름이 날짜나 시각만 달라 화소를 빼고 견준 요소 2개(s7: 기록 열기, (날짜), 78점; s7: 기록 지우기, (날짜), 78점).", text)

    def test_timing_runs_count_with_their_device(self):
        # 동시 실행에서 따로 돈 박자와 빠른 누름 묶음(main-timing, ios18-timing)도 같은 기기의 판정에 들어가고, 표에 따로 적힌다.
        def ui(name, suite, device):
            summary = {"ok": True, "device": device, "tests": [{"suite": suite, "name": "testA", "result": "Passed", "duration": 1.0}]}
            with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
                json.dump(summary, f, ensure_ascii=False)
        ui("ui-main.json", "CaptureTests", "iphone17")
        text, _, _ = self.render()
        self.assertIn("| 3 | 화면 흐름(예시 시험 A, iPhone 17) | 실패 |", text)
        ui("ui-main-timing.json", "FlowTests", "iphone17")
        ui("ui-ios18-timing.json", "FastTapTests", "ios18")
        meta_path = os.path.join(self.dir, "meta.json")
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
        meta["ios18Runtime"] = "18.4"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertIn("| 3 | 화면 흐름(예시 시험 A, iPhone 17) | 통과 |", text)
        self.assertIn("| 화면(박자, 혼자) | FlowTests.testA | iphone17 | Passed | 1.0 |", text)
        self.assertIn("| 화면 | CaptureTests.testA | iphone17 | Passed | 1.0 |", text)
        self.assertIn("| 화면(iOS 18, 박자, 혼자) | FastTapTests.testA | ios18 | Passed | 1.0 |", text)
        self.assertIn("빠른 누름 1개 중 통과 1", text)
        # 따로 돈 묶음의 실패는 같은 기기의 판정을 실패로 만든다.
        summary = {"ok": True, "device": "iphone17", "tests": [{"suite": "FlowTests", "name": "testA", "result": "Failed", "duration": 1.0}]}
        with open(os.path.join(self.dir, "ui-main-timing.json"), "w", encoding="utf-8") as f:
            json.dump(summary, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertIn("| 3 | 화면 흐름(예시 시험 A, iPhone 17) | 실패 |", text)

    def test_fill_path_must_be_seen(self):
        # 간격 검사에서 click 이 늘 다 와 웹이 한 번도 채우지 않았으면 16번에 적고 통과로 보지 않는다.
        path = os.path.join(self.dir, "runs", "main", "metrics.jsonl")
        with open(path, encoding="utf-8") as f:
            base = f.read()

        def write(rows):
            with open(path, "w", encoding="utf-8") as f:
                f.write(base + "".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows))

        row = {"kind": "fasttap", "case": "c", "device": "iphone17", "os": "26.4.1", "missingClicks": 0, "filledDelta": 0}
        write([row])
        text, _, _ = self.render()
        self.assertIn("채우기 길을 지난 간격 검사가 없음(모든 click 이 옴).", text)
        write([row, dict(row, device="ios18", os="18.4", missingClicks=1, filledDelta=1)])
        text, _, _ = self.render()
        self.assertIn("채우기 길을 지난 기기: ios18 iOS 18.4.", text)

    def test_animations_off_is_marked(self):
        # 애니메이션을 끄고 잰 흐름 초와 저장까지 초에는 표시를 붙인다(앞선 실행과 바로 견주지 않게).
        path = os.path.join(self.dir, "runs", "main", "metrics.jsonl")
        with open(path, "a", encoding="utf-8") as f:
            f.write(json.dumps({"kind": "flow", "device": "iphone17", "seconds": 61.2, "haptics": 49, "steps": 3, "animationsOff": True}) + "\n")
            f.write(json.dumps({"kind": "restart", "case": "resume12", "secondsUntilSaved": 0.31}) + "\n")
        text, _, _ = self.render()
        self.assertIn("흐름 61초(애니메이션 끔), 햅틱", text)
        self.assertIn("보이기까지 0.31초 |", text)

    def test_second_server_failure_is_written(self):
        meta_path = os.path.join(self.dir, "meta.json")
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
        meta["examServerSecond"] = "켜짐(127.0.0.1)"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertNotIn("둘째 갈래(SE, iPad, iOS 18)의 시험 서버", text)
        meta["examServerSecond"] = "켜지 못함"
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertIn("- 둘째 갈래(SE, iPad, iOS 18)의 시험 서버: 켜지 못함.", text)

    def test_verify_mode_line(self):
        # 돌리는 방식이 적혀 있을 때만 머리에 쓰고, 동시일 때만 겹침 안내를 붙인다.
        text, _, _ = self.render()
        self.assertNotIn("화면 테스트 돌리는 방식", text)
        meta_path = os.path.join(self.dir, "meta.json")
        for mode, note in (("차례(시뮬레이터 하나씩)", False), ("동시(갈래 둘)", True)):
            with open(meta_path, encoding="utf-8") as f:
                meta = json.load(f)
            meta["verifyMode"] = mode
            with open(meta_path, "w", encoding="utf-8") as f:
                json.dump(meta, f, ensure_ascii=False)
            text, _, _ = self.render()
            self.assertIn(f"- 화면 테스트 돌리는 방식: {mode}.", text)
            self.assertEqual("22번 누름 측정은 다른 실행과 겹치지 않아요." in text, note)
            self.assertEqual("박자, 빠른 누름, 글자 크기, 다리 테스트와" in text, note)

    def test_rerun_lanes_are_written(self):
        # 다시 돌리기(lanes.json)가 없으면 절이 없고, 있으면 갈래마다 결과를 낸 실행이 적힌다.
        text, _, _ = self.render()
        self.assertNotIn("다시 돌린 갈래", text)
        lanes = {"previous": "run-a", "previousStartedAt": "어제", "commit": "ab12cd300000", "this": "run-b",
                 "lanes": [{"lane": "main", "state": "가져옴", "from": "run-0", "startedAt": "그제"},
                           {"lane": "se", "state": "다시 돌림", "previous": "종료 코드 65"}]}
        with open(os.path.join(self.dir, "lanes.json"), "w", encoding="utf-8") as f:
            json.dump(lanes, f, ensure_ascii=False)
        text, _, _ = self.render()
        self.assertIn("앞선 실행(run-a)에서 통과한 갈래를 가져오고 실패한 갈래만 다시 돌려 합친 결과예요", text)
        self.assertIn("- 다시 돌린 갈래: se(이번 실행 run-b, 시작 11:11).", text)
        self.assertIn("| main | 가져옴 | run-0 | 그제 | 통과 |", text)
        self.assertIn("| se | 다시 돌림 | run-b | 11:11 | 종료 코드 65 |", text)

    def test_look_debug_replaces_main_look(self):
        # Release 모양만 다시 돌린 실행에서는 바로 앞에서 다시 찍은 Debug 모양(look-debug)으로 15번을 판정한다.
        def ui(name, result):
            summary = {"ok": True, "device": "iphone17", "tests": [{"suite": "LookTests", "name": "testTapThroughScreens", "result": result, "duration": 1.0}]}
            with open(os.path.join(self.dir, name), "w", encoding="utf-8") as f:
                json.dump(summary, f, ensure_ascii=False)
        os.makedirs(os.path.join(self.dir, "look"))
        with open(os.path.join(self.dir, "look", "compare.json"), "w", encoding="utf-8") as f:
            json.dump({"screens": [{"screen": f"s{i}"} for i in range(9)], "problems": []}, f, ensure_ascii=False)
        ui("ui-main.json", "Failed")
        ui("ui-release-look.json", "Passed")
        text, _, _ = self.render()
        self.assertIn("| 15 | 추가: Release 와 Debug 의 화면 모양(3-3) | 실패 |", text)
        ui("ui-look-debug.json", "Passed")
        text, _, _ = self.render()
        self.assertIn("| 15 | 추가: Release 와 Debug 의 화면 모양(3-3) | 통과 |", text)
        self.assertIn("| 화면(Debug 모양, 다시 찍음) | LookTests.testTapThroughScreens | iphone17 | Passed | 1.0 |", text)

    def test_first034_skip_is_written_and_not_passed(self):
        # 스스로 건너뛴 first034 는 22번에 건너뜀과 기준 커밋으로 적히고 결과는 "통과(첫 누름 재측정 건너뜀)", 손으로 건너뛰면 확인하지 못함.
        meta_path = os.path.join(self.dir, "meta.json")
        with open(meta_path, encoding="utf-8") as f:
            meta = json.load(f)
        for name in ("held18", "held26"):
            meta[name + "Exit"] = "0"
        meta.update({"first034Mode": "skip", "first034Reason": "기준 커밋 096d9c8 이후 관련 파일이 바뀌지 않음", "first034Base": "096d9c8"})
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False)
        status, detail = vr.held_result(self.dir, [], meta, {}, {})
        self.assertIn("첫 누름 재측정(first034) 건너뜀: 기준 커밋 096d9c8 이후 관련 파일이 바뀌지 않음(기준 커밋 096d9c8)", detail)
        self.assertNotIn("first034-16-18/", detail)
        self.assertNotEqual(status, "통과")
        meta["first034Base"] = ""
        status, detail = vr.held_result(self.dir, [], meta, {}, {})
        self.assertEqual(status, "확인하지 못함")
        self.assertIn("first034 손으로 건너뜀", detail)
        text, _, _ = self.render()
        self.assertIn("첫 누름 재측정(first034) 건너뜀", text)

    def test_line_breaks_in_data_are_guarded(self):
        # json.dumps(ensure_ascii=False) 는 U+2028 을 그대로 두고 render 는 splitlines 로 줄을 나눈다. 막기는 나눈 줄을 봐야 한다.
        with open(os.path.join(self.dir, "runs", "main", "metrics.jsonl"), "a", encoding="utf-8") as f:
            f.write(json.dumps({"kind": "note", "text": "x~y z~w" + chr(0x2028) + "- p~q r~s"}, ensure_ascii=False) + "\n")
        text, _, _ = self.render()
        self.assertIn("\n- p", text)
        for line in text.split("\n"):
            for part in parts(line):
                self.assertEqual(open_tildes(part), 0, line)
        if CMARK:
            self.assertNotIn("<del>", gfm(text))

    def test_failed_guard_keeps_old_doc(self):
        # 막기에서 예외가 나면 문서를 비우지 않는다(막은 글을 다 만든 뒤에 파일을 연다).
        doc = os.path.join(self.dir, "doc.md")
        with open(doc, "w", encoding="utf-8") as f:
            f.write("옛 문서\n")

        def broken(lines):
            raise RuntimeError("막기 실패")
        guard = vr.no_strike_lines
        vr.no_strike_lines = broken
        try:
            with contextlib.redirect_stdout(io.StringIO()), self.assertRaises(RuntimeError):
                vr.cmd_render(self.dir, doc)
        finally:
            vr.no_strike_lines = guard
        with open(doc, encoding="utf-8") as f:
            self.assertEqual(f.read(), "옛 문서\n")

    def test_guard_changes_no_verdict(self):
        text, printed, code = self.render()
        guard = vr.no_strike_lines
        vr.no_strike_lines = lambda lines: lines
        try:
            raw, raw_printed, raw_code = self.render()
        finally:
            vr.no_strike_lines = guard
        self.assertEqual((printed, code), (raw_printed, raw_code))
        self.assertTrue(any(open_tildes(part) for line in raw.split("\n") for part in parts(line)))
        self.assertNotEqual(text, raw)


def load_cmark():
    """이 맥의 cmark-gfm(0.29.0.gfm.13)을 읽는다. 없거나 판이 다르면 None."""
    try:
        lib = ctypes.CDLL("/usr/lib/libcmark-gfm.dylib")
        lib.cmark_version_string.restype = ctypes.c_char_p
        if lib.cmark_version_string() != b"0.29.0.gfm.13":
            return None
    except (OSError, AttributeError):
        return None
    lib.cmark_find_syntax_extension.restype = ctypes.c_void_p
    lib.cmark_find_syntax_extension.argtypes = [ctypes.c_char_p]
    lib.cmark_parser_new.restype = ctypes.c_void_p
    lib.cmark_parser_new.argtypes = [ctypes.c_int]
    lib.cmark_parser_attach_syntax_extension.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
    lib.cmark_parser_feed.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_size_t]
    lib.cmark_parser_finish.restype = ctypes.c_void_p
    lib.cmark_parser_finish.argtypes = [ctypes.c_void_p]
    lib.cmark_parser_get_syntax_extensions.restype = ctypes.c_void_p
    lib.cmark_parser_get_syntax_extensions.argtypes = [ctypes.c_void_p]
    lib.cmark_render_html.restype = ctypes.c_void_p
    lib.cmark_render_html.argtypes = [ctypes.c_void_p, ctypes.c_int, ctypes.c_void_p]
    lib.cmark_node_free.argtypes = [ctypes.c_void_p]
    lib.cmark_parser_free.argtypes = [ctypes.c_void_p]
    lib.cmark_gfm_core_extensions_ensure_registered()
    return lib


CMARK = load_cmark()
LIBC = ctypes.CDLL(None)
LIBC.free.argtypes = [ctypes.c_void_p]


def gfm(md, strike=True, tasklist=False, footnotes=False):
    """md 를 GitHub 처럼(표, 자동 링크, 태그 거르기, strike 면 취소선까지) HTML 로 그린다. GitHub 이 저장소 문서에서 할 일 목록을
    블록을 읽을 때 처리하는지는 확인하지 못해서, tasklist 면 그렇게 처리하는 확장도 붙인다. footnotes 면 각주를 켠다."""
    options = (1 << 13) if footnotes else 0
    parser = CMARK.cmark_parser_new(options)
    for name in (b"table", b"autolink", b"tagfilter") + ((b"strikethrough",) if strike else ()) + ((b"tasklist",) if tasklist else ()):
        CMARK.cmark_parser_attach_syntax_extension(parser, CMARK.cmark_find_syntax_extension(name))
    data = md.encode("utf-8")
    CMARK.cmark_parser_feed(parser, data, len(data))
    doc = CMARK.cmark_parser_finish(parser)
    out = CMARK.cmark_render_html(doc, options, CMARK.cmark_parser_get_syntax_extensions(parser))
    page = ctypes.string_at(out).decode("utf-8")
    LIBC.free(out)
    CMARK.cmark_node_free(doc)
    CMARK.cmark_parser_free(parser)
    return page


def visible(page):
    """그린 HTML 에서 보이는 글자. 표 칸 끝에는 | 를 둔다."""
    return html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"</t[dh]>", " | ", page))).strip()


def links(page):
    """그린 HTML 의 링크 여는 태그(주소와 제목)를 차례로."""
    return re.findall(r"<a [^>]*>", page)


@unittest.skipUnless(CMARK, "이 맥에 cmark-gfm 0.29.0.gfm.13 이 없다")
class GfmTest(unittest.TestCase):
    """GitHub 과 같게 그리는 cmark-gfm 으로, 정해진 씨앗으로 지어낸 줄과 문서를 막은 뒤 그려 본다. 취소선(<del>)이 없어야 하고,
    줄 하나는 주소(:// 나 www.)와 링크(]( 나 ][)가 없으면 보이는 글자, 표 칸, 링크(자동 링크와 맨 메일 주소)가 물결표를 글자로
    본 원래 줄과 같아야 한다."""
    TOKENS = ["a", "b", "1", "x", " ", " ", "~", "~", "~", "`", "`", "\\", "|", "<", ">", "'", '"', "(", ")", ":", "/", "@",
              ".", "-", "=", "?", ";", "h", "t", "p", "s", "<span>", "</span>", "<a title='`'>", "<i title=\"a~b\">",
              "<http://h/`>", "<http://a~b/>", "<x@y.z>", "<!--", "-->", "<!-- c~d -->", "<?x~y?>", "<!DOCTYPE z>",
              "<![CDATA[~`]]>", "\\`", "\\|", "\\~", "``", "~~", "a~b", "88~92", "`c~d`", "`` e`f ``",
              "*", "_", "&amp;", "[", "]", "!", "*1~2*", "_a~b_", "a~b&amp;c", "<a~b@c.d>",
              "<![cdata[", "<!doctype z>", "<!DOCTYPE`>", "<!--->", "<a b=c`d>", "<a:b>", "a" * 33 + ":", "`" * 80, "`" * 81,
              "http://h/`", "<http://h/", "<q`", "](", "][", "<a\\|`b@c.d>", "\\|`", "x@y.z", "a~b\\|"]
    HEAD = "| " + " | ".join(f"h{i}" for i in range(8)) + " |\n|" + " --- |" * 8 + "\n"

    def body(self, rng, low, high):
        return "".join(rng.choice(self.TOKENS) for _ in range(rng.randint(low, high)))

    def test_lines(self):
        rng = random.Random(1)
        for n in range(3000):
            if n % 2:
                cells = [self.body(rng, 1, 14)] + [self.body(rng, 0, 6) for _ in range(rng.randint(0, 3))]
                line, head = "| " + " | ".join(cells) + " |", self.HEAD
            else:
                line, head = "x " + self.body(rng, 1, 14), ""
            page = gfm(head + vr.no_strike(line) + "\n")
            self.assertNotIn("<del>", page, line)
            # 맨 글 주소와 링크([글](주소), [글][이름])가 든 줄은 알려진 비용(주소 끊기, all_escaped)이 있어 보이는 글자와 링크를
            # 견주지 않는다.
            if not re.search(r"(?i)://|www\.|\]\(|\]\[", line):
                orig = gfm(head + line + "\n", strike=False)
                self.assertEqual((visible(page), links(page)), (visible(orig), links(orig)), line)

    def test_documents(self):
        rng = random.Random(2)
        for _ in range(500):
            lines = []
            for _ in range(rng.randint(2, 5)):
                kind, width = rng.randrange(10), rng.randint(1, 3)
                if kind == 0:
                    lines.append("- " + self.body(rng, 1, 10))
                elif kind == 1:
                    lines.append(self.body(rng, 1, 10).lstrip("-#| >") or "x")
                elif kind == 2:
                    lines.append("## " + self.body(rng, 1, 8))
                elif kind == 3:
                    row = "| " + " | ".join(self.body(rng, 0, 5) for _ in range(width)) + " |"
                    head = rng.choice([row, row, row[:-2], row[:-2] + " \\|"])
                    delim = "|" + " --- |" * rng.choice([width, width, width + 1, max(1, width - 1)])
                    lines += rng.choice([[""], [""], []]) + [head, delim, row] + rng.choice([[], ["|"], ["| "]]) + [row, ""]
                elif kind == 4:
                    lines.append("| " + self.body(rng, 0, 8) + " |")
                elif kind == 5:
                    label = rng.choice(["a`b", "x", "c~d", "e`f`g"])
                    lines += [rng.choice(["> ", "1. ", "- - ", ""]) + "[" + label + "]: u", "",
                              "x [y][" + label + "] " + self.body(rng, 1, 8)]
                elif kind == 6:
                    lines.append(rng.choice(["> ", "1. ", "  - ", "#a ", "####### a ", "-c", "a "]) + self.body(rng, 1, 8))
                elif kind == 7:
                    start, end = rng.choice([("<?x", "?>"), ("<script>", "</script>"), ("<!X y", ">"), ("<![CDATA[", "]]>"), ("<!-- x", "-->"),
                                             ("<style>", "</style>"), ("<textarea>", "</textarea>"), ("<pre class=a>", "</pre>")])
                    lines += [start, "", "| h | h |", "| --- | --- |", "| " + end + " | " + self.body(rng, 0, 5) + " |",
                              "| " + self.body(rng, 1, 6) + " | " + self.body(rng, 1, 6) + " |"]
                elif kind == 8:
                    # 앞에서 연 코드 표기, 링크 주소와 제목, 참조 이름이나 표 칸이 자동 링크 꼴 안의 닫는 글자(물결표 앞, 사이, 뒤)에서
                    # 닫힐 수 있는 꼴. 여는 것과 닫는 글자는 따로 고르므로 짝이 맞지 않으면 아무것도 닫지 않는다. x][y ` 와 x](y ` 는
                    # 백틱으로 코드 표기를 열고 그 줄을 all_escaped 로 보낸다. ] 는 같은 이름의 정의가 있어야 참조 이름을 닫으므로
                    # 정의 줄과 참조를 함께 두고, 정의의 이름에 물결표가 들지 않게 ] 를 물결표 앞에 둔다.
                    closer = rng.choice(["`", ")", "]", "|", '")', "')"])
                    if closer == "]":
                        label = rng.choice(["<http://h/", "<x-y:"])
                        lines += [rng.choice(["", "> "]) + "[" + label + "]: u", ""]
                        line = "x [y][" + label + "]a~bc~d" + rng.choice([">", "@d.e>"]) + self.body(rng, 0, 4)
                    else:
                        parts = ["a~b", closer, "c~d"]
                        rng.shuffle(parts)
                        shape = rng.choice(["<http://h/", "<x-y:", "<q"]) + "".join(parts) + rng.choice([">", "@d.e>"])
                        line = rng.choice(["x `", "[a](x", '[a](u "t', "x][y `", "x](y `", "x "]) + shape + self.body(rng, 0, 4)
                    lines += rng.choice([[line], ["- a `b", line], ["", "| h | h |", "| --- | --- |", "| " + line + " |", "x"],
                                         ["> | h | h |", "> | --- | --- |", "> | " + line + " |"],
                                         ["## t", "| h | h |", "| --- | --- |", "| " + line + " |"]])
                else:
                    lines.append("")
            self.assertNotIn("<del>", gfm("\n".join(vr.no_strike_lines(lines)) + "\n"), lines)


class SpanTest(unittest.TestCase):
    def test_span(self):
        self.assertEqual(vr.span(279, 308), "279부터 308까지")
        self.assertEqual(vr.span("0.39", "0.40", "초"), "0.39초부터 0.40초까지")
        self.assertEqual(vr.span("0.38", "0.38", "초"), "0.38초")
        self.assertNotIn("~", vr.span(1, 2))

    def test_rhythm_numbers_use_span(self):
        rows = [{"kind": "rhythm", "case": "lock", "gaps": [0.381, 0.384], "madeClicks": []},
                {"kind": "rhythm", "case": "last-item", "gaps": [0.37, 0.4], "madeClicks": []}]
        text = vr.rhythm_numbers(rows)
        self.assertIn("9번 고친 뒤 이어 누름: 실제 간격 0.38초, 채운 누름 0개", text)
        self.assertIn("마지막 문항 뒤 이어 누름: 실제 간격 0.37초부터 0.40초까지, 채운 누름 0개", text)
        self.assertNotIn("~", text)


if __name__ == "__main__":
    unittest.main()
