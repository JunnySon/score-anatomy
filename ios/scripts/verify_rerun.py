#!/usr/bin/env python3
"""verify.sh 의 도우미. 앞선 실행의 결과 폴더에서 통과한 갈래를 가져오고, 실패한 갈래만 다시 돌리게 한다(SA_VERIFY_RERUN).

명령:
  plan <앞선 결과 폴더> <이번 결과 폴더> <주 런타임 버전> <iOS 18 런타임 버전>
      앞선 실행을 이어 써도 되는지 보고(안 되면 까닭을 적고 종료 코드 2), 통과한 갈래의 결과를 이번 결과 폴더로 복사하고,
      이번 결과 폴더에 lanes.json(갈래마다 어느 실행의 결과인지)과 rerun-reused.txt(가져온 갈래 이름, 한 줄에 하나)를 쓴다.
      앞선 실행에서 실패한 first034 갈래가 있으면 rerun-first034-force.txt(그 갈래 이름)도 쓴다(verify.sh 가 건너뛰기 판단 없이 돌린다).

이어 쓰는 조건(하나라도 어기면 거절):
  - 앞선 실행이 끝까지 돌았다(finishedAt 이 있다). 빠른 확인(SA_VERIFY_QUICK)의 결과 폴더가 아니다.
  - 앞선 실행의 커밋이 지금 HEAD 와 같다(commitFull 이 있으면 전체 SHA, 없으면 짧은 SHA 가 지금 HEAD 의 앞부분).
  - 앞선 실행의 시작과 끝, 이번 실행의 시작 모두 verify 가 읽는 곳에 커밋하지 않은 바뀜이 없다(meta 의 dirty, dirtyAtEnd 가 no).
  - 맥, Xcode, SDK, 주 런타임, iOS 18 런타임이 같다. 화면 테스트 돌리는 방식(동시 또는 차례, SA_VERIFY_PARALLEL)이 같다.
  - 앞선 실행에서 제스처 중단(gestureStop)이 없었다. 원본에서 초과 입력을 본 실행은 다시 돌려 덮지 않는다.
  - 다시 돌릴 갈래가 하나 이상 있다.
"""
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_report as vr  # noqa: E402

# 갈래 이름은 verify.sh 의 실행 이름(run_ui 의 첫 인자)과 같다. build 는 처음부터 하는 빌드 셋과 19번의 검사 빌드, release 는 Release 화면 테스트 둘이다.
LANES = ("build", "unit", "unit18", "main", "main-dark", "live", "se", "se-dark", "ipad", "ios18", "main-timing", "ios18-timing",
         "held18", "held26", "first034-16-18", "first034-16-26", "first034-17-26", "release")
BUILD_KEYS = ("debugBuild", "releaseBuild", "debugWarnings", "releaseWarnings", "toolNotes", "releaseKeyScan", "deviceBuild",
              "deviceKeyScan", "keyScanUnit", "keytestEmbedded", "keytestUnknownFile", "keytestSecond", "keytestInstall",
              "keytestUnlistedFolder", "keytestTestBuildFlag")
BUILD_FILES = ("app-release.json", "build-debug.log", "build-release.log", "build-device.log", "warnings.txt", "exam-key-test.log",
               "keytest-Embedded.log", "keytest-UnknownFile.log", "keytest-Second.log", "keytest-Install.log",
               "keytest-UnlistedFolder.log", "keytest-TestBuildFlag.log")
SAME_ENV = (("macos", "macOS"), ("xcodeVersion", "Xcode"), ("xcodeBuild", "Xcode 빌드"), ("sdk", "SDK"))
# 화면 테스트 돌리는 방식(verify.sh 의 SA_VERIFY_PARALLEL). 방식마다 main, ios18 갈래에 든 묶음이 달라서(차례 방식은 박자 테스트까지
# main 에 넣고 main-timing 은 없다) 섞으면 같은 테스트가 두 번 세어진다. 앞선 실행은 meta 의 verifyMode 첫 글자로, 이번 실행은 verifyParallel 로 본다.
MODES = {"동시": "1", "차례": "0"}


class Refuse(Exception):
    pass


def tests_text(summary):
    return vr.fmt_tests(vr.tests_of(summary))


def ui_failure(prev, env, label, need_exit=True):
    """갈래 하나의 화면(또는 단위) 테스트가 통과했으면 None, 아니면 까닭."""
    name = f"{label}.json" if label in ("unit", "unit18") else f"ui-{label}.json"
    summary = vr.load(prev / name, {})
    tests = vr.tests_of(summary)
    code = env.get(label + "Exit")
    if not summary:
        return "결과 없음"
    if need_exit and str(code) != "0":
        return f"종료 코드 {code}, {tests_text(summary)}"
    if not tests or vr.count(tests, "Passed") != len(tests):
        return tests_text(summary)
    return None


def build_failure(prev, env):
    bad = []
    for key, want in (("debugBuild", "ok"), ("releaseBuild", "ok"), ("deviceBuild", "성공"), ("debugWarnings", "0"), ("releaseWarnings", "0")):
        if str(env.get(key)) != want:
            bad.append(f"{key} {env.get(key)}")
    for key in BUILD_KEYS:
        if key.startswith("keytest") and env.get(key) != "빌드 실패(기대대로)":
            bad.append(f"{key} {env.get(key)}")
    if not str(env.get("keyScanUnit", "")).startswith("통과("):
        bad.append(f"keyScanUnit {env.get('keyScanUnit')}")
    if not str(env.get("releaseKeyScan", "")).startswith("테스트 키 검사: 배포용 앱의 파일"):
        bad.append("releaseKeyScan 기록 없음")
    if not (prev / "app-release.json").is_file():
        bad.append("app-release.json 없음")
    return ", ".join(bad) or None


def held_failure(prev, env, label):
    failure = ui_failure(prev, env, label)
    if failure:
        return failure
    confirmed, unreadable = vr.held_stop(prev / "runs" / label)
    if confirmed or unreadable:
        return "누름 원본: " + ", ".join(confirmed + unreadable)
    return None


def first034_failure(prev, env, label, device, runtime_key):
    failure = ui_failure(prev, env, label)
    if failure:
        return failure
    _, failures, gaps, stop = vr.first034_results(prev, label, device, env.get(runtime_key))
    if failures or gaps or stop:
        return "원본: " + ", ".join(failures + gaps)[:300]
    return None


def release_failure(prev, env):
    bad = []
    for label in ("release-look", "release"):
        failure = ui_failure(prev, env, label, need_exit=False)
        if failure:
            bad.append(f"{label} {failure}")
    # 앞선 실행이 main 을 가져오고 Release 모양만 다시 찍었다면, 15번의 Debug 모양은 그 실행의 look-debug 가 찍었다. 그것도 통과해야 한다.
    if (prev / "ui-look-debug.json").exists():
        failure = ui_failure(prev, env, "look-debug")
        if failure:
            bad.append(f"look-debug {failure}")
    compare = vr.load(prev / "look" / "compare.json", {})
    if len(compare.get("screens", [])) != 9 or compare.get("problems"):
        bad.append("모양 비교 " + ("; ".join(compare.get("problems", [])) or f"화면 {len(compare.get('screens', []))}개")[:300])
    scan = str(env.get("releaseTestKeyScan", ""))
    skipped = re.search(r"시험용 빌드에만 생기는 것 (\d+)개", scan)
    if not scan.startswith("테스트 키 검사: 배포용 앱의 파일") or not skipped or int(skipped.group(1)) == 0:
        bad.append("Release 시험용 빌드 검사 기록 없음")
    return ", ".join(bad) or None


def lane_failure(prev, env, lane):
    if lane == "build":
        return build_failure(prev, env)
    if lane == "live":
        return ui_failure(prev, env, lane, need_exit=False)
    if lane in ("held18", "held26"):
        return held_failure(prev, env, lane)
    if lane == "release":
        return release_failure(prev, env)
    for label, device, runtime_key in vr.FIRST034:
        if lane == label:
            return first034_failure(prev, env, label, device, runtime_key)
    return ui_failure(prev, env, lane)


def lane_files(lane):
    """갈래의 결과 파일(결과 폴더 안의 상대 경로)과 meta 키."""
    if lane == "build":
        return list(BUILD_FILES), list(BUILD_KEYS)
    if lane in ("unit", "unit18"):
        return [f"{lane}.json", f"{lane}.log", f"{lane}.xcresult", f"runs/{lane}"], [lane + "Exit"]
    if lane == "release":
        # look 폴더에는 Debug 모양(main 이 찍음)과 Release 모양, 둘을 견준 compare.json 이 함께 있다. release 를 가져올 때는 main 도 가져온다.
        # 앞선 실행이 Debug 모양을 look-debug 로 다시 찍었으면 look 폴더의 Debug 모양은 그것이므로 look-debug 결과도 함께 가져온다
        # (없으면 render 가 15번의 Debug 판정을 main 의 LookTests 로 해서, compare.json 이 견준 Debug 모양과 다른 실행을 적는다).
        return (["ui-release-look.json", "ui-release.json", "release-look.log", "release.log", "build-release-tests.log",
                 "release-look.xcresult", "release.xcresult", "runs/release", "runs/release-look", "look",
                 "ui-look-debug.json", "look-debug.log", "look-debug.xcresult", "runs/look-debug"], ["releaseTestKeyScan", "look-debugExit"])
    return [f"ui-{lane}.json", f"{lane}.log", f"{lane}.xcresult", f"runs/{lane}"], [lane + "Exit"]


def copy_path(src, dst):
    if src.is_dir():
        # APFS 에서는 복제(-c)로 자리를 거의 쓰지 않는다. 안 되면 그냥 복사한다.
        if subprocess.run(["cp", "-cR", str(src), str(dst)], capture_output=True).returncode != 0:
            shutil.rmtree(dst, ignore_errors=True)
            shutil.copytree(src, dst, symlinks=True)
    else:
        shutil.copy2(src, dst)


def set_meta(out, values):
    path = out / "meta.json"
    data = vr.load(path, {})
    data.update(values)
    tmp = path.with_suffix(".json.tmp")
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(tmp, path)


def check(prev, out, env, now, main_version, ios18_version):
    if not (prev / "meta.json").is_file():
        raise Refuse(f"{prev.name} 에 meta.json 이 없어요(verify 결과 폴더가 아님)")
    if prev.resolve() == out.resolve():
        raise Refuse("이번 결과 폴더와 같은 폴더예요")
    if env.get("quick") == "1":
        raise Refuse(f"{prev.name} 은 빠른 확인(SA_VERIFY_QUICK)의 결과라 이어 쓰지 않아요")
    if not env.get("finishedAt"):
        raise Refuse(f"{prev.name} 은 끝까지 돌지 않은 실행이에요(finishedAt 없음)")
    head = now.get("commitFull", "")
    if not re.fullmatch(r"[0-9a-f]{40}", head):
        raise Refuse("지금 HEAD 의 SHA 를 읽지 못했어요")
    if env.get("commitFull"):
        same = env["commitFull"] == head
    else:
        short = str(env.get("commit", ""))
        same = len(short) >= 7 and re.fullmatch(r"[0-9a-f]+", short) is not None and head.startswith(short)
    if not same:
        raise Refuse(f"앞선 실행의 커밋 {env.get('commitFull') or env.get('commit')} 이 지금 HEAD {head[:12]} 와 달라요")
    for key, when in (("dirty", "앞선 실행의 시작"), ("dirtyAtEnd", "앞선 실행의 끝")):
        if env.get(key) != "no":
            raise Refuse(f"{when}에 커밋하지 않은 바뀜이 있었어요({key} {env.get(key)})")
    if now.get("dirty") != "no":
        raise Refuse("지금 작업 트리에 커밋하지 않은 바뀜이나 추적하지 않는 파일이 있어요(ios, docs/ios_*.md, 다리 규격)")
    for key, title in SAME_ENV:
        if env.get(key) != now.get(key):
            raise Refuse(f"{title} 이 달라요(앞선 실행 {env.get(key)}, 지금 {now.get(key)})")
    prev_mode = next((code for word, code in MODES.items() if str(env.get("verifyMode", "")).startswith(word)), None)
    if prev_mode is None or prev_mode != now.get("verifyParallel"):
        raise Refuse(f"화면 테스트 돌리는 방식이 달라요(앞선 실행 {env.get('verifyMode', '기록 없음')}, 지금 SA_VERIFY_PARALLEL={now.get('verifyParallel', '?')})")
    for key, value in (("mainRuntime", main_version), ("ios18Runtime", ios18_version)):
        if str(env.get(key, "")) != value:
            raise Refuse(f"런타임 {key} 이 달라요(앞선 실행 {env.get(key)}, 지금 {value})")
    if env.get("gestureStop"):
        raise Refuse(f"앞선 실행이 {env['gestureStop']} 뒤 제스처 중단으로 멈췄어요. 초과 입력 원본은 다시 돌려 덮지 않아요(전체 verify 로 다시 돌려 주세요)")


def plan(prev, out, main_version, ios18_version):
    # 결과 요약에 적는 경로는 verify.sh 가 넘긴 그대로 쓴다(render 가 같은 글자로 견준다).
    prev, out = Path(prev).resolve(), Path(out)
    env = vr.load(prev / "meta.json", {})
    now = vr.load(out / "meta.json", {})
    check(prev, out, env, now, main_version, ios18_version)
    prev_lanes = {v.get("lane"): v for v in vr.load(prev / "lanes.json", {}).get("lanes", [])}
    lanes = {}
    for lane in LANES:
        if lane.startswith("first034-") and env.get("first034Mode") == "skip":
            # 앞선 실행이 첫 누름 재측정을 건너뛰었으면 가져올 것도, 실패한 것도 없다. 이번 실행이 다시 정한다(verify_first034.py).
            lanes[lane] = {"state": "다시 판단", "previous": "건너뜀: " + str(env.get("first034Reason", "?"))}
            continue
        failure = lane_failure(prev, env, lane)
        if failure is None:
            origin = prev_lanes.get(lane, {})
            if origin.get("state") != "가져옴":
                origin = {"from": prev.name, "startedAt": env.get("startedAt", "?")}
            lanes[lane] = {"state": "가져옴", "from": origin.get("from"), "startedAt": origin.get("startedAt")}
        else:
            lanes[lane] = {"state": "다시 돌림", "previous": failure}
    # main 을 다시 돌리면 Debug 모양(look/Debug)이 새로 찍히므로 그것과 견주는 Release 모양도 다시 돈다.
    if lanes["main"]["state"] != "가져옴" and lanes["release"]["state"] == "가져옴":
        lanes["release"] = {"state": "다시 돌림", "previous": "통과했지만 main 을 다시 돌려 Debug 모양과 다시 견줌"}
    rerun = [lane for lane, info in lanes.items() if info["state"] == "다시 돌림"]
    if not rerun:
        raise Refuse(f"{prev.name} 의 갈래가 모두 통과했어요. 다시 돌릴 갈래가 없어요")
    meta = {}
    for lane, info in lanes.items():
        if info["state"] != "가져옴":
            continue
        files, keys = lane_files(lane)
        for rel in files:
            src, dst = prev / rel, out / rel
            if src.exists():
                dst.parent.mkdir(parents=True, exist_ok=True)
                copy_path(src, dst)
        for key in keys:
            if key in env:
                meta[key] = env[key]
        # 결과 요약의 xcresult 경로를 복사한 곳으로 고친다(render 의 22번이 결과 폴더 안의 묶음인지 본다). 원래 경로는 copiedFrom 에 남긴다.
        for rel in files:
            if rel.endswith(".json") and (rel.startswith("ui-") or rel in ("unit.json", "unit18.json")):
                summary = vr.load(out / rel)
                bundle = out / ((rel[3:-5] if rel.startswith("ui-") else rel[:-5]) + ".xcresult")
                if isinstance(summary, dict) and summary.get("path"):
                    summary["copiedFrom"] = summary["path"]
                    summary["path"] = str(bundle)
                    vr.save(out / rel, summary)
    set_meta(out, meta)
    record = {"previous": prev.name, "previousStartedAt": env.get("startedAt"), "commit": now.get("commitFull", "")[:12],
              "this": out.name, "lanes": [{"lane": lane, **lanes[lane]} for lane in LANES]}
    vr.save(out / "lanes.json", record)
    reused = [lane for lane in LANES if lanes[lane]["state"] == "가져옴"]
    (out / "rerun-reused.txt").write_text("".join(lane + "\n" for lane in reused), encoding="utf-8")
    # 앞선 실행이 first034 를 돌려 실패한 갈래가 있으면 이번에는 건너뛰기 판단(verify_first034.py decide) 없이 늘 돌린다.
    # 같은 커밋에서 본 실패를 건너뜀(통과)으로 덮지 않기 위해서다. verify.sh 는 이 파일이 있으면 first034Mode 를 run 으로 둔다.
    force = [lane for lane in LANES if lane.startswith("first034-") and lanes[lane]["state"] == "다시 돌림"]
    if force:
        (out / "rerun-first034-force.txt").write_text("".join(lane + "\n" for lane in force), encoding="utf-8")
    for lane in LANES:
        info = lanes[lane]
        if info["state"] == "가져옴":
            print(f"가져옴: {lane} ({info['from']}, 시작 {info['startedAt']})")
        else:
            print(f"{info['state']}: {lane} (앞선 실행에서 {info['previous']})")


def main():
    if len(sys.argv) != 6 or sys.argv[1] != "plan":
        raise SystemExit(__doc__)
    try:
        plan(*sys.argv[2:6])
    except Refuse as reason:
        print("다시 돌리기를 거절해요: " + str(reason), file=sys.stderr)
        raise SystemExit(2)


if __name__ == "__main__":
    main()
