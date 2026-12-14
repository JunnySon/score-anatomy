#!/usr/bin/env python3
"""verify.sh 의 도우미. 22번의 첫 누름 재측정(first034 셋, 약 28분)을 이번 실행에서 돌릴지 정한다.

명령:
  decide <저장소> <Xcode 버전> <Xcode 빌드> <주 런타임 버전> <iOS 18 런타임 버전>
      세 줄을 낸다: 첫 줄 run 또는 skip, 둘째 줄 까닭, 셋째 줄 기준 커밋(없으면 빈 줄).

SA_FIRST034=1 이면 늘 돌리고, 0 이면 늘 건너뛴다(손으로 건너뛰면 22번은 통과가 되지 못한다). 그 밖에는 스스로 정한다.
스스로 건너뛰는 것은 다음이 모두 맞을 때뿐이고, 하나라도 모르거나 어긋나면 돌린다.
  - HEAD 에 커밋된 docs/ios_검증결과.md 가 전체 통과(결론 줄에 실패와 확인하지 못함 0, 추가 확인도 모두 통과나 기록)이고,
    그 실행에서 first034 셋을 실제로 돌렸다(22번 줄에 셋의 원본 기록이 있고 건너뛴 기록이 없다).
  - 그 문서의 커밋(기준 커밋)을 저장소에서 찾을 수 있고 HEAD 의 조상이며, 그 실행에 커밋하지 않은 바뀜이 없었다.
  - 그 실행과 Xcode 버전, 빌드, 주 런타임, iOS 18 런타임이 같다.
  - 기준 커밋부터 HEAD 까지, 그리고 지금 작업 트리에서 아래 PATHS 가 바뀌지 않았다.
"""
import os
import re
import subprocess
import sys

# 첫 누름 재측정(ZoomDiagnosticsTests/testWeb034FirstGestures)이 지나는 곳.
# 앱 껍데기 전체(Swift, 웹 묶음 app-test, Info.plist, 자원), 그 테스트와 Support(AppHandle, Driving, Seeding, TapTimeline, TouchSynth),
# 프로젝트와 빌드 설정, 그 갈래를 돌리고 판정하는 스크립트, 그리고 웹 묶음을 만드는 웹 소스 가운데 누름과 확대에 닿는 곳
# (viewport 를 정하는 index.html, 누름 막기 tapGuard 와 tapNotice, 키패드와 표시 칸과 점수 해부 화면, 다리, 스타일의 touch-action).
# 웹 소스는 묶음(ios/ScoreAnatomy/Web)이 바뀌어야 앱에 들어오지만 모를 때는 돌리는 쪽으로 넣었다.
PATHS = (
    "ios/ScoreAnatomy/", "ios/ScoreAnatomyUITests/HeldDoubleTapTests.swift", "ios/ScoreAnatomyUITests/Support/",
    "ios/project.yml", "ios/ScoreAnatomy.xcodeproj/", "ios/Config/",
    "ios/scripts/verify.sh", "ios/scripts/verify_report.py", "ios/scripts/verify_first034.py",
    "index.html", "src/main.tsx", "src/App.tsx", "src/tapGuard.ts", "src/tapNotice.ts", "src/platform/", "src/styles/",
    "src/components/pads.tsx", "src/screens/Marks.tsx", "src/screens/Input.tsx", "src/screens/InputRows.tsx",
    "src/screens/InputTop.tsx", "src/screens/Anatomy.tsx",
)
DOC = "docs/ios_검증결과.md"
LABELS = ("first034-16-18", "first034-16-26", "first034-17-26")
# render 가 건너뛴 first034 를 22번 줄에 적는 글. 이 글이 있는 문서는 기준이 되지 못한다(건너뜀이 이어지지 않게).
SKIP_MARK = "첫 누름 재측정(first034) 건너뜀"


def git(repo, *args):
    done = subprocess.run(["git", "-C", repo, "-c", "core.quotePath=false", *args], capture_output=True, text=True)
    return done.returncode, done.stdout


def base_from_doc(text, xcode, xcode_build, main_rt, ios18_rt):
    """문서가 기준이 되면 (커밋, None), 아니면 (None, 까닭)."""
    lines = text.splitlines()
    head = next((l for l in lines if l.startswith("결론: ")), "")
    if not head:
        return None, "결과 문서에 결론 줄이 없음"
    core = re.search(r"통과 (\d+), 실패 (\d+), 확인하지 못함 (\d+)", head)
    if not core or core.group(2) != "0" or core.group(3) != "0":
        return None, "결과 문서가 전체 통과가 아님"
    extras = re.findall(r"(\d+)번 (\S+?)[,.]", head.split("추가 확인은", 1)[-1])
    if not extras or any(status not in ("통과", "기록") for _, status in extras):
        return None, "결과 문서의 추가 확인이 모두 통과가 아님"
    if not any(no == "22" and status == "통과" for no, status in extras):
        return None, "결과 문서의 22번이 통과가 아님"
    repo_line = next((l for l in lines if l.startswith("- 저장소: ")), "")
    commit = re.search(r"커밋 ([0-9a-f]{7,40})\b", repo_line)
    if not commit:
        return None, "결과 문서에 커밋이 없음"
    if "커밋하지 않은" in repo_line:
        return None, "그 실행에 커밋하지 않은 바뀜이 있었음"
    row = next((l for l in lines if l.startswith("| 22 |")), "")
    if SKIP_MARK in row or not all(label + "/" in row for label in LABELS):
        return None, "그 실행이 first034 를 실제로 돌리지 않음"
    mac = next((l for l in lines if l.startswith("- 맥: ")), "")
    if f"Xcode {xcode}(빌드 {xcode_build})" not in mac:
        return None, "그 실행과 Xcode 가 다름"
    sims = next((l for l in lines if l.startswith("- 시뮬레이터")), "")
    # 버전을 뽑아 정확히 견준다(부분 문자열로 보면 18.4 가 18.4.1 에 들어 있어 같은 런타임으로 잘못 본다).
    versions = re.findall(r"iOS (\d+(?:\.\d+)*)", sims)
    if not main_rt or not ios18_rt or main_rt not in versions or ios18_rt not in versions:
        return None, "그 실행과 런타임이 다름"
    return commit.group(1), None


def decide(repo, xcode, xcode_build, main_rt, ios18_rt, force=None):
    """(run 또는 skip, 까닭, 기준 커밋)."""
    if force == "1":
        return "run", "SA_FIRST034=1 로 늘 돌림", ""
    if force == "0":
        return "skip", "SA_FIRST034=0 으로 손으로 건너뜀", ""
    code, text = git(repo, "show", f"HEAD:{DOC}")
    if code != 0:
        return "run", "HEAD 에 결과 문서가 없음", ""
    short, why = base_from_doc(text, xcode, xcode_build, main_rt, ios18_rt)
    if why:
        return "run", why, short or ""
    code, out = git(repo, "rev-parse", "--verify", "--quiet", short + "^{commit}")
    if code != 0:
        return "run", f"기준 커밋 {short} 을 저장소에서 찾지 못함", short
    base = out.strip()
    if git(repo, "merge-base", "--is-ancestor", base, "HEAD")[0] != 0:
        return "run", f"기준 커밋 {short} 이 HEAD 의 조상이 아님", short
    code, changed = git(repo, "diff", "--name-only", base, "HEAD", "--", *PATHS)
    if code != 0:
        return "run", "바뀐 파일을 읽지 못함", short
    changed = [l for l in changed.splitlines() if l]
    if changed:
        more = f" 외 {len(changed) - 3}개" if len(changed) > 3 else ""
        return "run", f"기준 커밋 {short} 이후 바뀐 관련 파일 {len(changed)}개({', '.join(changed[:3])}{more})", short
    code, dirty = git(repo, "status", "--porcelain", "--untracked-files=all", "--", *PATHS)
    if code != 0 or dirty.strip():
        return "run", "관련 파일에 커밋하지 않은 바뀜이 있음", short
    return "skip", f"기준 커밋 {short}(전체 verify 통과, first034 실제로 돌림) 이후 관련 파일이 바뀌지 않음", short


def main():
    if len(sys.argv) != 7 or sys.argv[1] != "decide":
        raise SystemExit(__doc__)
    mode, reason, base = decide(*sys.argv[2:7], force=os.environ.get("SA_FIRST034"))
    print(mode)
    print(reason)
    print(base)


if __name__ == "__main__":
    main()
