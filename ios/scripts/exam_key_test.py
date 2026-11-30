#!/usr/bin/env python3
"""exam_key.py 의 배포용 앱 검사(scan)와 selftest 의 판정 규칙 단위 테스트. Xcode 없이 돈다.

verify.sh 19번이 빌드 단계와 같은 Xcode 의 python3 로 부른다. 혼자 돌릴 때: xcrun python3 -B ios/scripts/exam_key_test.py
임시 폴더에 가짜 앱을 만들어 scan_app 과 scan 명령을 부른다. 빌드 스크립트 샌드박스가 막는 폴더와 파일은 권한을 뺀 것(chmod 000)으로
흉내 낸다. 판정이 폴더를 읽을 수 있는지에 기대지 않는지(저장소 자리와 상관없이 같은 판정인지)는 같은 앱을 막기 전과 뒤에 훑어 견준다.
"""
import os
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import unittest

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import exam_key  # noqa: E402

TEST_KEY = exam_key.TEST_ONLY_PUBLIC_KEYS["f7e7dc5cfc6ce2a0"].encode("ascii")
# root 로 돌면 권한을 빼도 읽혀서 막힌 폴더를 흉내 낼 수 없다.
CAN_LOCK = os.geteuid() != 0
NOT_LISTED_FILE = f"{exam_key.INPUTS}에 없는 파일이라 검사하지 못했어요. 목록에 더해 주세요."
NOT_LISTED_FOLDER = f"{exam_key.INPUTS}에 없는 폴더라 안을 검사하지 못했어요. 안의 파일을 목록에 하나씩 더해 주세요."
TEST_BUILD_FOLDER = ("이 앱에서는 시험용 빌드(build-for-testing)에만 생기는 폴더라 배포용 빌드에는 없어야 해요"
                     "(시험용 빌드면 SA_KEY_SCAN_TEST_BUILD=YES 로 빌드해요. 배포용 빌드면 앞 시험용 빌드가 남긴 것이니"
                     " clean 한 뒤 다시 빌드해요).")
TEST_BUILD_ENTRY = "시험용 빌드(build-for-testing)에만 생기는 것이라 배포용 빌드에는 없어야 해요"
LINK = "링크라서 따라가 검사하지 않았어요(앱 안에는 링크가 없어야 해요)."


class FakeApp:
    """임시 폴더 안의 가짜 ScoreAnatomy.app 과 그 검사 목록(빌드 단계의 입력)."""

    def __init__(self, root):
        self.app = os.path.join(root, "Release-iphonesimulator", "ScoreAnatomy.app")
        os.makedirs(self.app)
        self.declared = set()
        self.locked = []
        for rel in ("ScoreAnatomy", "Info.plist", "PkgInfo", "app-release/index.html", "exam-public-key.txt"):
            self.add(rel, b"ok\n", declare=True)

    def path(self, rel):
        return os.path.join(self.app, rel)

    def add(self, rel, data=b"x\n", declare=False):
        path = self.path(rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(data)
        if declare:
            self.declared.add(exam_key.same_path(path))

    def folder_inputs(self):
        # project.yml 처럼 시험용 빌드에서만 입력으로 더하는 두 폴더.
        return {exam_key.same_path(self.path(name)) for name in ("Frameworks", "PlugIns")}

    def lock(self, rel):
        os.chmod(self.path(rel), 0)
        self.locked.append(self.path(rel))

    def unlock(self):
        while self.locked:
            os.chmod(self.locked.pop(), 0o700)

    def scan(self, test_build=False, folder_inputs=None):
        """folder_inputs 를 주지 않으면 project.yml 처럼 시험용 빌드에서만 두 폴더를 입력으로 더한다."""
        if folder_inputs is None:
            folder_inputs = test_build
        declared = self.declared | (self.folder_inputs() if folder_inputs else set())
        return exam_key.scan_app(self.app, declared, test_build, exam_key.patterns())

    def add_test_build_files(self):
        # 단위 테스트 꾸러미에는 테스트 키가 들어 있을 수 있다. 시험용 빌드에서는 안을 읽지 않으니 걸리지 않아야 한다.
        for rel in ("Frameworks/XCTest.framework/XCTest", "Frameworks/XCTest.framework/Info.plist",
                    "Frameworks/libXCTestBundleInject.dylib", "PlugIns/ScoreAnatomyTests.xctest/ScoreAnatomyTests"):
            self.add(rel, TEST_KEY)


class TempTestCase(unittest.TestCase):
    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="sa-exam-key-test.")
        self.fake = FakeApp(self.root)

    def tearDown(self):
        self.fake.unlock()
        shutil.rmtree(self.root)


class ScanAppTests(TempTestCase):
    def test_clean_app_passes(self):
        for test_build in (False, True):
            scanned, skipped, test_skipped, problems = self.fake.scan(test_build)
            self.assertEqual(problems, [])
            self.assertEqual((scanned, skipped, test_skipped), (5, 0, 0))

    def test_test_key_in_declared_file_fails(self):
        self.fake.add("app-release/index.html", b"<!-- " + TEST_KEY + b" -->\n")
        self.assertIn("app-release/index.html: 테스트 전용 공개 키(지문 f7e7dc5cfc6ce2a0), base64 가 들어 있어요.",
                      self.fake.scan()[3])

    def test_undeclared_file_fails(self):
        self.fake.add("selftest-extra.txt")
        self.assertEqual(self.fake.scan()[3], [f"selftest-extra.txt: {NOT_LISTED_FILE}"])

    def test_undeclared_folder_fails_whether_or_not_it_can_be_opened(self):
        # 2026-11-30 에 찾은 빈틈: 적지 않은 폴더를 샌드박스가 막으면 그 안의 파일은 검사도 보고도 되지 않았다.
        self.fake.add("app-release/extra/key.txt", TEST_KEY)
        readable = self.fake.scan()
        self.assertEqual(readable[3], [f"app-release/extra/: {NOT_LISTED_FOLDER}"])
        if CAN_LOCK:
            self.fake.lock("app-release/extra")
            self.assertEqual(self.fake.scan(), readable)

    def test_empty_undeclared_folder_fails(self):
        os.makedirs(self.fake.path("extra"))
        self.assertEqual(self.fake.scan()[3], [f"extra/: {NOT_LISTED_FOLDER}"])

    @unittest.skipUnless(CAN_LOCK, "root 로 돌면 권한을 빼도 읽힌다")
    def test_declared_folder_that_cannot_be_opened_fails(self):
        self.fake.lock("app-release")
        scanned, _, _, problems = self.fake.scan()
        self.assertEqual(len(problems), 1, problems)
        self.assertTrue(problems[0].startswith("app-release/: 폴더를 열지 못해 안을 검사하지 못했어요("), problems)
        self.assertEqual(scanned, 4)

    @unittest.skipUnless(CAN_LOCK, "root 로 돌면 권한을 빼도 읽힌다")
    def test_declared_file_that_cannot_be_read_fails(self):
        self.fake.lock("Info.plist")
        problems = self.fake.scan()[3]
        self.assertEqual(len(problems), 1, problems)
        self.assertTrue(problems[0].startswith("Info.plist: 파일을 읽지 못해 검사하지 못했어요("), problems)

    def test_test_build_files_pass_only_in_a_test_build(self):
        self.fake.add_test_build_files()
        scanned, _, test_skipped, problems = self.fake.scan(test_build=True)
        self.assertEqual(problems, [])
        self.assertEqual((scanned, test_skipped), (5, 3))
        # 배포용 빌드(알림 없음)에서는 두 폴더가 입력이 아니라 열지 않고 실패로 적는다.
        self.assertEqual(self.fake.scan(test_build=False)[3], [f"Frameworks/: {TEST_BUILD_FOLDER}", f"PlugIns/: {TEST_BUILD_FOLDER}"])

    def test_named_entries_fail_when_the_folders_are_inputs_without_the_flag(self):
        # 두 폴더를 늘 입력으로 적도록 project.yml 이 바뀌어도 배포용 빌드는 실패해야 한다.
        self.fake.add_test_build_files()
        problems = self.fake.scan(test_build=False, folder_inputs=True)[3]
        self.assertEqual([p.split(": ")[0] for p in problems],
                         ["Frameworks/XCTest.framework", "Frameworks/libXCTestBundleInject.dylib", "PlugIns/ScoreAnatomyTests.xctest"])
        for p in problems:
            self.assertIn(TEST_BUILD_ENTRY, p)

    def test_test_build_files_are_not_opened(self):
        self.fake.add_test_build_files()
        before = [self.fake.scan(True), self.fake.scan(False), self.fake.scan(False, folder_inputs=True)]
        if CAN_LOCK:
            self.fake.lock("Frameworks/XCTest.framework")
            self.fake.lock("PlugIns/ScoreAnatomyTests.xctest")
            self.assertEqual([self.fake.scan(True), self.fake.scan(False), self.fake.scan(False, folder_inputs=True)], before)

    def test_unnamed_entry_next_to_xctest_fails_in_a_test_build(self):
        self.fake.add_test_build_files()
        self.fake.add("Frameworks/Other.framework/Other")
        self.fake.add("PlugIns/Other.txt")
        self.assertEqual(self.fake.scan(test_build=True)[3], [
            f"Frameworks/Other.framework/: {NOT_LISTED_FOLDER}",
            f"PlugIns/Other.txt: {NOT_LISTED_FILE}",
        ])

    def test_test_build_folders_must_be_inputs(self):
        # 시험용 빌드라도 두 폴더가 입력이 아니면 샌드박스가 목록을 막으니, 열지 않고 실패로 둔다(저장소 자리와 상관없이).
        self.fake.add_test_build_files()
        self.assertEqual(self.fake.scan(test_build=True, folder_inputs=False)[3],
                         [f"Frameworks/: {NOT_LISTED_FOLDER}", f"PlugIns/: {NOT_LISTED_FOLDER}"])

    def test_signature_is_skipped_even_when_it_cannot_be_opened(self):
        self.fake.add("_CodeSignature/CodeResources")
        self.fake.add("embedded.mobileprovision")
        if CAN_LOCK:
            self.fake.lock("_CodeSignature")
        scanned, skipped, _, problems = self.fake.scan()
        self.assertEqual(problems, [])
        self.assertEqual((scanned, skipped), (5, 2))

    def test_links_fail_without_being_followed(self):
        # 링크는 입력으로 적었어도 따라가지 않는다. 가리키는 곳을 샌드박스가 막는지에 따라 판정이 갈리지 않게.
        outside = os.path.join(self.root, "outside")
        os.makedirs(outside)
        with open(os.path.join(outside, "key.txt"), "wb") as f:
            f.write(TEST_KEY)
        os.symlink(outside, self.fake.path("app-release/folder-link"))
        os.symlink(os.path.join(outside, "key.txt"), self.fake.path("app-release/file-link"))
        self.fake.declared.add(exam_key.same_path(self.fake.path("app-release/file-link")))
        expected = [f"app-release/file-link: {LINK}", f"app-release/folder-link: {LINK}"]
        readable = self.fake.scan()
        self.assertEqual(readable[3], expected)
        if CAN_LOCK:
            os.chmod(os.path.join(outside, "key.txt"), 0)
            self.fake.locked.append(os.path.join(outside, "key.txt"))
            self.assertEqual(self.fake.scan(), readable)

    def test_names_compare_after_nfc(self):
        # 이 저장소는 한글 이름 폴더 아래에 있고, 디스크의 이름(여기서는 NFD)과 Xcode 가 넘기는 입력(NFC)의 모양이 다를 수 있다.
        nfd = unicodedata.normalize("NFD", "고딩")
        self.assertNotEqual(nfd, "고딩")
        fake = FakeApp(os.path.join(self.root, nfd))
        declared = {unicodedata.normalize("NFC", p) for p in fake.declared}
        self.assertTrue(all(nfd not in p for p in declared))
        scanned, _, _, problems = exam_key.scan_app(fake.app, declared, False, exam_key.patterns())
        self.assertEqual(problems, [])
        self.assertEqual(scanned, 5)


class ScanCommandTests(TempTestCase):
    def run_scan(self, **extra):
        """Xcode 처럼 환경 변수를 주고 scan 명령을 돌린다. 두 폴더 줄은 시험용 빌드가 아니면 빈 값이다(project.yml)."""
        env = {k: v for k, v in os.environ.items() if not k.startswith(("SCRIPT_INPUT_FILE", "SA_KEY_SCAN"))}
        env.update(CONFIGURATION="Release", TARGET_BUILD_DIR=os.path.dirname(self.fake.app), WRAPPER_NAME="ScoreAnatomy.app")
        env.update(extra)
        inputs = sorted(self.fake.declared)
        if env.get("SA_KEY_SCAN_TEST_BUILD") == "YES":
            inputs += sorted(self.fake.folder_inputs())
        else:
            inputs += ["", ""]
        env["SCRIPT_INPUT_FILE_COUNT"] = str(len(inputs))
        for i, path in enumerate(inputs):
            env[f"SCRIPT_INPUT_FILE_{i}"] = path
        return subprocess.run([sys.executable, "-B", os.path.join(HERE, "exam_key.py"), "scan"],
                              env=env, capture_output=True, text=True)

    def test_pass_line_that_verify_reads(self):
        result = self.run_scan()
        self.assertEqual(result.returncode, 0, result.stdout)
        # verify.sh 가 이 줄의 앞부분을 찾아 19번에 적는다.
        self.assertTrue(result.stdout.startswith("테스트 키 검사: 배포용 앱의 파일 5개를 검사했고 테스트 전용 키는 없어요"), result.stdout)

    def test_test_build_needs_exactly_yes(self):
        self.fake.add_test_build_files()
        for value in ("", "NO", "yes", "1"):
            result = self.run_scan(SA_KEY_SCAN_TEST_BUILD=value)
            self.assertEqual(result.returncode, 1, value)
            self.assertIn(f"error: 배포용 앱 검사: Frameworks/: {TEST_BUILD_FOLDER}", result.stdout)
        result = self.run_scan(SA_KEY_SCAN_TEST_BUILD="YES")
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("시험용 빌드에만 생기는 것 3개", result.stdout)

    def test_error_lines_for_xcode(self):
        self.fake.add("app-release/extra/x.txt")
        result = self.run_scan()
        self.assertEqual(result.returncode, 1)
        self.assertEqual(result.stdout.splitlines(), [
            f"error: 배포용 앱 검사: app-release/extra/: {NOT_LISTED_FOLDER}",
            "error: 배포용 앱(.app)에 테스트 전용 키가 있거나 검사하지 못한 파일이 있어요. 문제 1개.",
        ])

    def test_missing_app_fails(self):
        shutil.rmtree(self.fake.app)
        result = self.run_scan()
        self.assertEqual(result.returncode, 1)
        self.assertIn("error: 배포용 앱 검사: 앱 폴더: 폴더를 열지 못해 안을 검사하지 못했어요(", result.stdout)
        self.assertIn("error: 배포용 앱 검사: 검사한 파일이 없어요(앱을 찾지 못했어요).", result.stdout)

    def test_debug_is_skipped(self):
        self.fake.add("selftest-extra.txt")
        result = self.run_scan(CONFIGURATION="Debug")
        self.assertEqual(result.returncode, 0)
        self.assertIn("Release 빌드에서만 해요", result.stdout)


class SelftestTests(TempTestCase):
    def selftest(self):
        return subprocess.run([sys.executable, "-B", os.path.join(HERE, "exam_key.py"), "selftest", self.fake.app],
                              capture_output=True, text=True)

    def test_clean_folder(self):
        result = self.selftest()
        self.assertEqual(result.returncode, 0, result.stdout)
        self.assertIn("파일 5개, 찾은 것 0개, 읽지 못한 것 0개", result.stdout)

    def test_finds_key(self):
        self.fake.add("Frameworks/XCTest.framework/XCTest", TEST_KEY)
        result = self.selftest()
        self.assertEqual(result.returncode, 1)
        self.assertIn("찾음: Frameworks/XCTest.framework/XCTest: 테스트 전용 공개 키(지문 f7e7dc5cfc6ce2a0), base64", result.stdout)

    @unittest.skipUnless(CAN_LOCK, "root 로 돌면 권한을 빼도 읽힌다")
    def test_folder_that_cannot_be_opened_fails(self):
        self.fake.add("extra/key.txt", TEST_KEY)
        self.fake.lock("extra")
        result = self.selftest()
        self.assertEqual(result.returncode, 1)
        self.assertIn("읽지 못함: extra/: 폴더를 열지 못했어요(", result.stdout)
        self.assertIn("찾은 것 0개, 읽지 못한 것 1개", result.stdout)

    def test_links_fail_without_being_followed(self):
        # os.walk 는 폴더 링크를 들어가지 않고 조용히 넘긴다. 그 안의 테스트 키를 놓치지 않게 링크를 실패로 적는다.
        outside = os.path.join(self.root, "outside")
        os.makedirs(outside)
        with open(os.path.join(outside, "key.txt"), "wb") as f:
            f.write(TEST_KEY)
        os.symlink(outside, self.fake.path("folder-link"))
        os.symlink(os.path.join(outside, "key.txt"), self.fake.path("file-link"))
        result = self.selftest()
        self.assertEqual(result.returncode, 1)
        self.assertIn("읽지 못함: folder-link: 링크라서 따라가지 않았어요", result.stdout)
        self.assertIn("읽지 못함: file-link: 링크라서 따라가지 않았어요", result.stdout)
        self.assertIn("파일 5개, 찾은 것 0개, 읽지 못한 것 2개", result.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
