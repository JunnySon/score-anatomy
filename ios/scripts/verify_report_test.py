#!/usr/bin/env python3
"""verify_report.py 가 결과 문서에 취소선이 될 맨 물결표를 남기지 않는지 보는 단위 테스트. Xcode 없이 돈다.

GitHub 은 한 문단이나 표 칸에 코드 표기 밖 물결표가 둘 있으면 그 사이를 취소선으로 보여 준다.
기대 출력은 이 맥의 cmark-gfm 0.29.0.gfm.13 으로 그려 취소선이 없음을 확인한 것이다. 이 라이브러리가 GitHub 과 같게 그린다는
것은 2026-12-05 에 GitHub 의 /markdown 과 함께 300줄을 그려 견줘 확인했다. 그 라이브러리를 읽을 수 있으면 GfmTest 가 직접
그려 보고, 없으면 GfmTest 만 건너뛴다. RenderTest 는 가짜 verify 폴더로 render 전체를 돌린다.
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

    def test_word_with_backslash_is_not_wrapped(self):
        # 감싸면 백슬래시가 코드 표기 안에서 글자로 보이고, 표에서는 \| 가 갈라져 칸이 하나 늘어난다.
        line = "| x | a~b\\|c | y |"
        self.check(line, "| x | a\\~b\\|c | y |")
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

    def test_markdown_link_escapes_every_tilde(self):
        # 링크 주소 안의 백틱은 글자라서 덩어리 나눔을 믿지 않고 코드 표기 안까지 백슬래시를 둔다.
        self.assertEqual(vr.no_strike("[a](b`c) d~e `f~g`"), "[a](b`c) d\\~e `f\\~g`")

    def test_long_word_is_quick(self):
        line = "x" * 50000 + " a~b"
        start = time.monotonic()
        out = vr.no_strike(line)
        self.assertLess(time.monotonic() - start, 2)
        self.assertTrue(out.endswith(" `a~b`"))

    def test_many_backticks_and_brackets_are_quick(self):
        lines = ["`` " + "`x` " * 20000 + "a~b", " ".join("`" * n for n in range(1, 120)) * 20 + " a~b",
                 "<!--" + "-" * 50000 + " a~b", ("<a b='" + "x" * 100) * 500 + " a~b", "x~" + "<" * 50000]
        for line in lines:
            start = time.monotonic()
            vr.no_strike(line)
            self.assertLess(time.monotonic() - start, 2)


class InlinePiecesTest(unittest.TestCase):
    def test_html_and_autolinks_are_pieces(self):
        self.assertEqual(vr.inline_pieces("a <i title='`'>`b` c"), ["a ", "<i title='`'>", "", "`b`", " c"])
        self.assertEqual(vr.inline_pieces("<x@y.z>`a` <http://h/`>"), ["", "<x@y.z>", "", "`a`", " ", "<http://h/`>", ""])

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
    def test_table_cells_and_single_lines(self):
        self.assertEqual(vr.no_strike_lines(["## a~b", "c~d", "- e~f", "", "| h |", "| --- |", "| a~b |", ""]),
                         ["## `a~b`", "`c~d`", "- `e~f`", "", "| h |", "| --- |", "| `a~b` |", ""])

    def test_continued_line_escapes_every_tilde(self):
        # 자료의 줄바꿈으로 목록 항목이 다음 줄로 이어지면 코드 표기가 두 줄에 걸칠 수 있다.
        self.assertEqual(vr.no_strike_lines(["- a `b", "c~d` e~f"]), ["- a `b", "c\\~d` e\\~f"])

    def test_pipe_line_outside_table(self):
        # 나눔 줄이 없으면 표가 아니라 문단이라서 칸으로 나눠 볼 수 없다.
        self.assertEqual(vr.no_strike_lines(["| `a | b~c` d~e |"]), ["| `a | b\\~c` d\\~e |"])

    def test_risky_line_escapes_whole_document(self):
        # 줄 맨 앞의 <!-- 는 빈 줄을 넘어 --> 까지 HTML 로 읽혀 뒤의 표가 표가 아니게 될 수 있다.
        self.assertEqual(vr.no_strike_lines(["- a~b", "", "<!-- x", "", "| h |", "| --- |", "| c~d |"]),
                         ["- a\\~b", "", "<!-- x", "", "| h |", "| --- |", "| c\\~d |"])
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
        self.assertIn("- 맥: macOS `26.1~26.2`,", text)
        self.assertIn("- 실행 시각: 11:11부터 13:26까지.", text)
        self.assertIn('- `w~1`(iPhone 17, iOS 26.1): ``{"note": "88~92점 `a`"}``', text)
        self.assertIn("| 26.1 | `표시~칸` | ", text)
        self.assertIn(" | 279부터 308까지 | ", text)
        numbers = text.split("## 숫자 기록\n\n")[1].split("\n\n")[0].split("\n")
        self.assertEqual(len(numbers), 4)
        self.assertTrue(all(line.startswith("- `") for line in numbers), numbers)
        self.assertEqual(numbers[3], "- `" + self.prefix + self.fill + "\\`")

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


def gfm(md, strike=True):
    """md 를 GitHub 처럼(표, 자동 링크, 태그 거르기, strike 면 취소선까지) HTML 로 그린다."""
    parser = CMARK.cmark_parser_new(0)
    for name in (b"table", b"autolink", b"tagfilter") + ((b"strikethrough",) if strike else ()):
        CMARK.cmark_parser_attach_syntax_extension(parser, CMARK.cmark_find_syntax_extension(name))
    data = md.encode("utf-8")
    CMARK.cmark_parser_feed(parser, data, len(data))
    doc = CMARK.cmark_parser_finish(parser)
    out = CMARK.cmark_render_html(doc, 0, CMARK.cmark_parser_get_syntax_extensions(parser))
    page = ctypes.string_at(out).decode("utf-8")
    LIBC.free(out)
    CMARK.cmark_node_free(doc)
    CMARK.cmark_parser_free(parser)
    return page


def visible(page):
    """그린 HTML 에서 보이는 글자. 표 칸 끝에는 | 를 둔다."""
    return html.unescape(re.sub(r"<[^>]+>", "", re.sub(r"</t[dh]>", " | ", page))).strip()


@unittest.skipUnless(CMARK, "이 맥에 cmark-gfm 0.29.0.gfm.13 이 없다")
class GfmTest(unittest.TestCase):
    """GitHub 과 같게 그리는 cmark-gfm 으로, 정해진 씨앗으로 지어낸 줄과 문서를 막은 뒤 그려 본다. 취소선(<del>)이 없어야 하고,
    줄 하나는 맨 글 주소(GFM 확장 자동 링크)가 없으면 보이는 글자와 표 칸이 물결표를 글자로 본 원래 줄과 같아야 한다."""
    TOKENS = ["a", "b", "1", "x", " ", " ", "~", "~", "~", "`", "`", "\\", "|", "<", ">", "'", '"', "(", ")", ":", "/", "@",
              ".", "-", "=", "?", ";", "h", "t", "p", "s", "<span>", "</span>", "<a title='`'>", "<i title=\"a~b\">",
              "<http://h/`>", "<http://a~b/>", "<x@y.z>", "<!--", "-->", "<!-- c~d -->", "<?x~y?>", "<!DOCTYPE z>",
              "<![CDATA[~`]]>", "\\`", "\\|", "\\~", "``", "~~", "a~b", "88~92", "`c~d`", "`` e`f ``"]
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
            if not re.search(r"(?i)://|www\.", line):
                self.assertEqual(visible(page), visible(gfm(head + line + "\n", strike=False)), line)

    def test_documents(self):
        rng = random.Random(2)
        for _ in range(500):
            lines = []
            for _ in range(rng.randint(2, 5)):
                kind, width = rng.randrange(6), rng.randint(1, 3)
                if kind == 0:
                    lines.append("- " + self.body(rng, 1, 10))
                elif kind == 1:
                    lines.append(self.body(rng, 1, 10).lstrip("-#| >") or "x")
                elif kind == 2:
                    lines.append("## " + self.body(rng, 1, 8))
                elif kind == 3:
                    row = "| " + " | ".join(self.body(rng, 0, 5) for _ in range(width)) + " |"
                    lines += ["", row, "|" + " --- |" * width, row, ""]
                elif kind == 4:
                    lines.append("| " + self.body(rng, 0, 8) + " |")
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
