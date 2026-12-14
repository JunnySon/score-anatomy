#!/usr/bin/env python3
"""verify.sh 의 빠른 확인(SA_VERIFY_QUICK=1) 도우미.

명령:
  classes <저장소> <기준>     기준(보통 origin/main)부터 HEAD 와 작업 트리에서 바뀐 화면 테스트 파일의 테스트 묶음 이름을 한 줄에 하나씩.
                             Support 가 바뀌었으면 "Support" 한 줄을 더한다. 기준을 찾지 못하면 "기준없음" 한 줄.
  report <결과 폴더>          결과 폴더에 quick.md 를 쓰고, 돌린 것이 모두 통과면 종료 코드 0, 아니면 1.

빠른 확인은 전체 verify 의 일부만 돌린다. 병합 조건(전체 verify 통과)을 채우지 않고 docs/ios_검증결과.md 를 쓰지 않는다.
"""
import os
import re
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_report as vr  # noqa: E402

UI_DIR = "ios/ScoreAnatomyUITests/"
CLASS = re.compile(r"^(?:final )?class (\w+): XCTestCase", re.MULTILINE)


def git(repo, *args):
    done = subprocess.run(["git", "-C", repo, "-c", "core.quotePath=false", *args], capture_output=True, text=True)
    return done.returncode, done.stdout


def classes(repo, base):
    if git(repo, "rev-parse", "--verify", "--quiet", base + "^{commit}")[0] != 0:
        return ["기준없음"]
    files = set(git(repo, "diff", "--name-only", f"{base}...HEAD", "--", UI_DIR)[1].splitlines())
    for line in git(repo, "status", "--porcelain", "--untracked-files=all", "--", UI_DIR)[1].splitlines():
        files.add(line[3:].split(" -> ")[-1].strip('"'))
    names, support = [], False
    for rel in sorted(f for f in files if f):
        if rel.startswith(UI_DIR + "Support/"):
            support = True
            continue
        path = os.path.join(repo, rel)
        if not rel.endswith(".swift") or not os.path.isfile(path):
            continue
        with open(path, encoding="utf-8") as f:
            names.extend(n for n in CLASS.findall(f.read()) if n not in names)
    return names + (["Support"] if support else [])


def report(out_dir):
    env = vr.load(os.path.join(out_dir, "meta.json"), {})
    rows, ok = [], env.get("quickBuild") == "ok"
    for label in env.get("quickRuns", "").split():
        name = "unit.json" if label == "unit" else f"ui-{label}.json"
        summary = vr.load(os.path.join(out_dir, name), {})
        tests = vr.tests_of(summary)
        code = str(env.get(label + "Exit"))
        passed = code == "0" and bool(tests) and vr.count(tests, "Passed") == len(tests)
        ok = ok and passed
        rows.append((label, summary.get("device", ""), "통과" if passed else "실패", vr.fmt_tests(tests), code,
                     [f"{t['suite']}.{t['name']}: {(t.get('messages') or [''])[0][:200]}" for t in tests if t["result"] != "Passed"]))
    if not rows:
        ok = False
    lines = ["# iOS 빠른 확인(SA_VERIFY_QUICK=1)", "",
             f"빠른 확인 결과: {'통과' if ok else '실패'}. 전체 verify 가 아니라서 병합 조건(전체 verify 통과)을 채우지 않아요. "
             "docs/ios_검증결과.md 는 쓰지 않았고 이 문서는 결과 폴더에만 있어요.", "",
             f"- 저장소: 브랜치 {env.get('branch', '?')}, 커밋 {env.get('commit', '?')}"
             + (" (커밋하지 않은 바뀜이나 추적하지 않는 파일 있음)" if env.get("dirty") == "yes" else ""),
             f"- 맥: macOS {env.get('macos', '?')}, Xcode {env.get('xcodeVersion', '?')}(빌드 {env.get('xcodeBuild', '?')})",
             f"- 실행 시각: {env.get('startedAt', '?')}부터 {env.get('finishedAt', '?')}까지",
             f"- 돌린 것: {env.get('quickPlan', '?')}",
             f"- Debug 테스트 빌드: {env.get('quickBuild', '?')}",
             f"- 바뀐 화면 테스트 묶음(origin/main 부터): {env.get('quickChanged') or '없음'}",
             f"- 빠른 확인에서 뺀 것: {env.get('quickExcluded') or '없음'}",
             "- 돌리지 않은 것: Release 와 기기용 빌드, 19번 검사 빌드, 소스 검사, iOS 18 과 iPad, 어두운 화면 캡처, 켜 둔 채 글자 크기, "
             "22번 누름 측정과 첫 누름 재측정, Release 화면 테스트, 문서 캡처 바꾸기",
             "", "| 실행 | 기기 | 결과 | 테스트 | 종료 코드 |", "| --- | --- | --- | --- | --- |"]
    for label, device, status, tests, code, _ in rows:
        lines.append(f"| {label} | {device} | {status} | {tests} | {code} |")
    failed = [m for row in rows for m in row[5]]
    if failed:
        lines += ["", "## 통과하지 못한 테스트", ""] + [f"- {vr.esc(m)}" for m in failed]
    text = "\n".join(lines) + "\n"
    for ch in vr.FORBIDDEN:
        text = text.replace(ch, " ")
    guarded = vr.no_strike_lines([line.rstrip() for line in text.splitlines()])
    with open(os.path.join(out_dir, "quick.md"), "w", encoding="utf-8") as f:
        f.writelines(line + "\n" for line in guarded)
    return ok


def main():
    if len(sys.argv) == 4 and sys.argv[1] == "classes":
        print("\n".join(classes(sys.argv[2], sys.argv[3])))
    elif len(sys.argv) == 3 and sys.argv[1] == "report":
        raise SystemExit(0 if report(sys.argv[2]) else 1)
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main()
