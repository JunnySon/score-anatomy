#!/usr/bin/env python3
"""verify_rerun.py 의 단위 테스트. 가짜 결과 폴더로 거절 조건과 갈래 고르기를 본다. Xcode 없이 돈다.
verify.sh 는 이 테스트를 부르지 않는다. 혼자 돌릴 때: python3 -B ios/scripts/verify_rerun_test.py
"""
import contextlib
import io
import json
import os
import sys
import tempfile
import unittest

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import verify_rerun as rr  # noqa: E402

HEAD = "ab12cd3" + "0" * 33


def write(path, data):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)


def passed(label, device="iphone17"):
    return {"ok": True, "path": f"/x/{label}.xcresult", "device": device,
            "tests": [{"suite": "S", "name": "t", "result": "Passed", "duration": 1.0}]}


class PlanTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.prev = os.path.join(tmp.name, "run-a")
        self.out = os.path.join(tmp.name, "run-b")
        os.makedirs(self.out)
        env = {"macos": "26", "xcodeVersion": "26.4.1", "xcodeBuild": "17E202", "sdk": "s", "mainRuntime": "26.4.1",
               "ios18Runtime": "18.4", "commit": HEAD[:7], "dirty": "no", "dirtyAtEnd": "no", "startedAt": "2026-12-08 18:48:24",
               "finishedAt": "2026-12-08 20:39:56", "verifyMode": "동시(갈래 둘)", "debugBuild": "ok", "releaseBuild": "ok", "deviceBuild": "성공",
               "debugWarnings": "0", "releaseWarnings": "0", "keyScanUnit": "통과(24개, 건너뜀 0개, Python 3.9.6)",
               "releaseKeyScan": "테스트 키 검사: 배포용 앱의 파일 10개", "releaseTestKeyScan": "테스트 키 검사: 배포용 앱의 파일 10개(시험용 빌드에만 생기는 것 10개는 건너뜀)"}
        for key in rr.BUILD_KEYS:
            if key.startswith("keytest"):
                env[key] = "빌드 실패(기대대로)"
        write(os.path.join(self.prev, "app-release.json"), {"exists": True})
        for label in ("unit", "unit18"):
            write(os.path.join(self.prev, f"{label}.json"), passed(label))
            env[label + "Exit"] = "0"
        for label in ("main", "main-dark", "live", "se", "se-dark", "ipad", "ios18", "main-timing", "ios18-timing", "held18", "held26",
                      "release-look", "release"):
            write(os.path.join(self.prev, f"ui-{label}.json"), passed(label))
            env[label + "Exit"] = "0"
        write(os.path.join(self.prev, "look", "compare.json"), {"screens": [{}] * 9, "problems": []})
        self.env = env
        self.save_env()
        self.now = {k: env[k] for k in ("macos", "xcodeVersion", "xcodeBuild", "sdk")}
        self.now.update({"dirty": "no", "commitFull": HEAD, "verifyParallel": "1"})
        write(os.path.join(self.out, "meta.json"), self.now)

    def save_env(self):
        write(os.path.join(self.prev, "meta.json"), self.env)

    def plan(self):
        with contextlib.redirect_stdout(io.StringIO()):
            rr.plan(self.prev, self.out, "26.4.1", "18.4")
        with open(os.path.join(self.out, "lanes.json"), encoding="utf-8") as f:
            return {v["lane"]: v for v in json.load(f)["lanes"]}

    def refused(self, text):
        with self.assertRaises(rr.Refuse) as caught, contextlib.redirect_stdout(io.StringIO()):
            rr.plan(self.prev, self.out, "26.4.1", "18.4")
        self.assertIn(text, str(caught.exception))

    def test_failed_lanes_are_rerun_and_passed_are_copied(self):
        # first034 결과가 없는 가짜 폴더라 그 셋도 다시 돈다.
        self.env["seExit"] = "65"
        self.save_env()
        lanes = self.plan()
        self.assertEqual(lanes["se"]["state"], "다시 돌림")
        self.assertIn("종료 코드 65", lanes["se"]["previous"])
        self.assertEqual(lanes["main"]["state"], "가져옴")
        self.assertEqual(lanes["main"]["from"], "run-a")
        self.assertEqual(lanes["first034-16-18"]["state"], "다시 돌림")
        with open(os.path.join(self.out, "rerun-reused.txt"), encoding="utf-8") as f:
            reused = f.read().split()
        self.assertIn("main", reused)
        self.assertNotIn("se", reused)
        with open(os.path.join(self.out, "ui-main.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["path"], os.path.join(self.out, "main.xcresult"))
        with open(os.path.join(self.out, "meta.json"), encoding="utf-8") as f:
            meta = json.load(f)
        self.assertEqual(meta["mainExit"], "0")
        self.assertNotIn("seExit", meta)

    def test_main_rerun_forces_release(self):
        self.env["mainExit"] = "65"
        self.save_env()
        lanes = self.plan()
        self.assertEqual(lanes["release"]["state"], "다시 돌림")
        self.assertFalse(os.path.exists(os.path.join(self.out, "look")))

    def test_origin_is_kept_through_a_chain(self):
        write(os.path.join(self.prev, "lanes.json"), {"lanes": [{"lane": "main", "state": "가져옴", "from": "run-0", "startedAt": "어제"}]})
        lanes = self.plan()
        self.assertEqual((lanes["main"]["from"], lanes["main"]["startedAt"]), ("run-0", "어제"))
        self.assertEqual(lanes["se"]["from"], "run-a")

    def test_refusals(self):
        for key, value, text in (("commit", "ffffff0", "커밋"), ("dirtyAtEnd", "yes", "앞선 실행의 끝"), ("gestureStop", "held18", "제스처 중단"),
                                 ("xcodeBuild", "17E999", "Xcode 빌드"), ("mainRuntime", "26.5", "mainRuntime"), ("quick", "1", "빠른 확인")):
            with self.subTest(key=key):
                old = self.env.get(key)
                self.env[key] = value
                self.save_env()
                self.refused(text)
                if old is None:
                    del self.env[key]
                else:
                    self.env[key] = old
                self.save_env()
        del self.env["finishedAt"]
        self.save_env()
        self.refused("끝까지 돌지 않은")

    def test_skipped_first034_is_decided_again(self):
        # 앞선 실행이 first034 를 건너뛰었으면 가져오지도 다시 돌릴 갈래로 세지도 않는다(이번 실행이 다시 정한다).
        self.env["first034Mode"] = "skip"
        self.env["seExit"] = "65"
        self.save_env()
        lanes = self.plan()
        self.assertEqual(lanes["first034-16-26"]["state"], "다시 판단")
        self.assertEqual(lanes["se"]["state"], "다시 돌림")
        self.env["seExit"] = "0"
        self.save_env()
        # first034 말고 모두 통과했으면 다시 돌릴 갈래가 없다.
        held = os.path.join(self.prev, "runs")
        self.assertFalse(os.path.exists(held))
        self.refused("다시 돌릴 갈래가 없어요")

    def test_failed_first034_forces_run(self):
        # 가짜 폴더에는 first034 결과가 없어 셋 다 실패로 보고 다시 돈다. 이번 실행이 건너뛰지 않게 표시 파일을 남긴다.
        self.plan()
        with open(os.path.join(self.out, "rerun-first034-force.txt"), encoding="utf-8") as f:
            self.assertEqual(f.read().split(), ["first034-16-18", "first034-16-26", "first034-17-26"])

    def test_skipped_first034_leaves_no_force_file(self):
        self.env["first034Mode"] = "skip"
        self.env["seExit"] = "65"
        self.save_env()
        self.plan()
        self.assertFalse(os.path.exists(os.path.join(self.out, "rerun-first034-force.txt")))

    def test_different_verify_mode_is_refused(self):
        self.now["verifyParallel"] = "0"
        write(os.path.join(self.out, "meta.json"), self.now)
        self.refused("돌리는 방식")
        self.now["verifyParallel"] = "1"
        write(os.path.join(self.out, "meta.json"), self.now)
        del self.env["verifyMode"]
        self.save_env()
        self.refused("돌리는 방식")

    def test_release_reuse_carries_look_debug(self):
        # 앞선 실행이 Release 모양 앞에서 Debug 모양을 다시 찍었으면(look-debug) release 를 가져올 때 그 결과도 함께 가져온다.
        write(os.path.join(self.prev, "ui-look-debug.json"), passed("look-debug"))
        self.env["look-debugExit"] = "0"
        self.env["seExit"] = "65"
        self.save_env()
        lanes = self.plan()
        self.assertEqual(lanes["release"]["state"], "가져옴")
        with open(os.path.join(self.out, "ui-look-debug.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["path"], os.path.join(self.out, "look-debug.xcresult"))
        with open(os.path.join(self.out, "meta.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f)["look-debugExit"], "0")

    def test_failed_look_debug_reruns_release(self):
        write(os.path.join(self.prev, "ui-look-debug.json"), passed("look-debug"))
        self.env["look-debugExit"] = "65"
        self.save_env()
        lanes = self.plan()
        self.assertEqual(lanes["release"]["state"], "다시 돌림")
        self.assertIn("look-debug", lanes["release"]["previous"])

    def test_dirty_now_is_refused(self):
        self.now["dirty"] = "yes"
        write(os.path.join(self.out, "meta.json"), self.now)
        self.refused("지금 작업 트리")

    def test_nothing_to_rerun_is_refused(self):
        def fake(prev, env, lane):
            return None
        original = rr.lane_failure
        rr.lane_failure = fake
        try:
            self.refused("다시 돌릴 갈래가 없어요")
        finally:
            rr.lane_failure = original


if __name__ == "__main__":
    unittest.main()
