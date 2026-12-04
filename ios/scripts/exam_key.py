#!/usr/bin/env python3
"""시험 자료 공개 키를 앱에 넣고, 배포용(Release) 앱에 테스트 전용 키가 없는지 검사한다(작업 지시서 4의 3-3).

Xcode 의 빌드 단계(project.yml 의 postBuildScripts)가 부른다. 빌드 스크립트 샌드박스(ENABLE_USER_SCRIPT_SANDBOXING) 때문에
읽는 파일은 모두 그 단계의 입력(inputFiles)으로 적어 둬야 한다(적지 않은 파일은 읽히지 않는다).

명령:
  install   exam-data/public-key.txt(진짜 공개 키, 표준 base64 한 줄)를 읽어 앱의 exam-public-key.txt 로 쓴다.
            파일이 없으면 빈 파일을 쓴다(그러면 앱은 시험 자료를 받지 않는다). 모양이 틀리면 빌드를 실패시킨다.
            Release 에서 테스트 전용 키면 빌드를 실패시킨다. 공개 키의 자리는 이 한 곳뿐이다(바꾸는 설정이 없다).
  scan      Release 빌드에서만: 앱(.app) 안의 파일을 모두 훑어 테스트 전용 키가 들어 있으면 빌드를 실패시킨다.
            앱 안에 입력으로 적지 않은 파일이나 폴더가 있으면(읽을 수 없어 검사하지 못하니) 그것도 실패다.
            열지 못한 폴더, 읽지 못한 파일, 링크도 실패다(조용히 넘어가지 않는다). 서명만 건너뛴다.
            시험용 빌드에만 생기는 것(TEST_BUILD_ONLY)은 빌드 설정 SA_KEY_SCAN_TEST_BUILD=YES 인 빌드
            (verify.sh 의 Release 시험용 빌드)에서만 안을 읽지 않고 건너뛰고, 다른 Release 빌드에서는 실패다.
  selftest <폴더>  scan 과 같은 찾기를 폴더 안의 모든 파일에 한다. 찾거나 읽지 못한 것(링크 포함)이 있으면 종료 코드 1
            (verify.sh 가 검사 자체를 확인할 때 쓴다).
  keys      찾는 테스트 전용 키의 지문을 적는다.

찾는 것: 테스트 전용 공개 키 두 개(exam-data/testdata/test-only-public-key.txt, 지문 f7e7dc5cfc6ce2a0. 서명이 틀린 테스트 발행물에만 쓴
다른 키, 지문 99e0a1fa9d0331bc. 둘째 키는 파일로 두지 않았고 scripts/exams/sign.ts 의 TEST_ONLY_KEY_NAMES 둘째 이름의 SHA-256 을
Ed25519 씨앗으로 만든 키다)와 그 비밀 키 씨앗 두 개를, 바이트 그대로, 표준 base64(패딩 있음, 없음), base64url, 16진수(소문자, 대문자)로.
공개 키 값은 ScoreAnatomyTests 의 단위 테스트가 CryptoKit 으로 같은 이름에서 다시 만들어 이 파일의 값, 지문과 같은지 확인한다.
"""
import base64
import hashlib
import os
import re
import sys
import unicodedata

TEST_ONLY_KEY_NAMES = ["score-anatomy/test-only-signing-key/v1", "score-anatomy/test-only-other-key/v1"]
# 테스트 전용 공개 키(표준 base64). 지문은 공개 키 32바이트의 SHA-256 앞 16자다.
TEST_ONLY_PUBLIC_KEYS = {
    "f7e7dc5cfc6ce2a0": "9B32e0bSiW0YClKPJ0E5dNWeKt1evBdQgz87l9vLgY4=",
    "99e0a1fa9d0331bc": "RbgLhwsz5myYIhqvbFTRtAAJ9ogTYK4+lQXUKccPhwg=",
}
KEY_FILE_NAME = "exam-public-key.txt"
PUBLIC_KEY_RE = re.compile(r"^[A-Za-z0-9+/]{43}=$")
# 앱 안에서 늘 건너뛰는 것(앱 폴더 안의 자리): 서명 폴더(코드 서명 단계가 앞 빌드에서 남긴 것)와 프로비저닝 프로필.
SKIP_ALWAYS = ("_CodeSignature", "embedded.mobileprovision")
# 시험용 빌드(build-for-testing)에서만 앱에 생기는 것. 이 앱이 단위 테스트(ScoreAnatomyTests)를 담는 앱이라서 Xcode 가
# 단위 테스트 꾸러미와 그 dSYM 을 PlugIns 에, XCTest 와 Swift Testing 의 프레임워크를 Frameworks 에 넣는다(Xcode 26.4 에서 본 이름).
# SA_KEY_SCAN_TEST_BUILD=YES 인 빌드에서만 안을 읽지 않고 건너뛴다. 다른 Release 빌드에 있으면 실패다(앞 시험용 빌드가 남긴 것이라도).
# 여기 없는 것이 Frameworks 나 PlugIns 에 생기면 시험용 빌드에서도 실패한다(Xcode 를 올린 뒤라면 이름을 보고 더한다).
TEST_BUILD_ONLY = (
    "Frameworks/libXCTestBundleInject.dylib",
    "Frameworks/libXCTestSwiftSupport.dylib",
    "Frameworks/Testing.framework",
    "Frameworks/XCTAutomationSupport.framework",
    "Frameworks/XCTest.framework",
    "Frameworks/XCTestCore.framework",
    "Frameworks/XCTestSupport.framework",
    "Frameworks/XCUIAutomation.framework",
    "Frameworks/XCUnit.framework",
    "PlugIns/ScoreAnatomyTests.xctest",
    "PlugIns/ScoreAnatomyTests.xctest.dSYM",
)
# 위의 것을 담는 폴더. 이 앱에서는 시험용 빌드에만 생기고, 그때만 입력으로 적힌다(project.yml 의 SA_KEY_SCAN_*_YES).
TEST_BUILD_FOLDERS = tuple(sorted({rel.split("/")[0] for rel in TEST_BUILD_ONLY}))
INPUTS = "검사 목록(project.yml 의 이 단계 inputFiles)"


def fail(message):
    # Xcode 는 "error:" 로 시작하는 줄을 빌드 오류로 보여 준다.
    print(f"error: {message}")
    sys.exit(1)


def fingerprint(key):
    return hashlib.sha256(key).hexdigest()[:16]


def test_keys():
    """(이름, 바이트) 목록: 공개 키 둘과 비밀 키 씨앗 둘."""
    out = []
    for fp, text in TEST_ONLY_PUBLIC_KEYS.items():
        key = base64.b64decode(text, validate=True)
        if len(key) != 32 or fingerprint(key) != fp:
            fail(f"exam_key.py 의 테스트 전용 공개 키 값이 지문({fp})과 맞지 않아요.")
        out.append((f"테스트 전용 공개 키(지문 {fp})", key))
    for name in TEST_ONLY_KEY_NAMES:
        out.append((f"테스트 전용 비밀 키 씨앗({name})", hashlib.sha256(name.encode("utf-8")).digest()))
    return out


def patterns():
    """찾을 바이트 모양 목록: (설명, 바이트)."""
    found = []
    for label, raw in test_keys():
        b64 = base64.b64encode(raw)
        forms = {
            "바이트 그대로": raw,
            "base64": b64,
            "base64(패딩 없음)": b64.rstrip(b"="),
            "base64url": base64.urlsafe_b64encode(raw).rstrip(b"="),
            "16진수": raw.hex().encode("ascii"),
            "16진수(대문자)": raw.hex().upper().encode("ascii"),
        }
        for form, data in forms.items():
            found.append((f"{label}, {form}", data))
    found.append(("PEM 비밀 키 머리", b"BEGIN PRIVATE KEY"))
    return found


def parse_key_file(data):
    """공개 키 파일 바이트를 32바이트로. 모양이 틀리면 None(scripts/exams/sign.ts 의 parsePublicKeyText 와 같은 기준)."""
    try:
        text = data.decode("utf-8", errors="strict")
    except UnicodeDecodeError:
        return None
    if text.endswith("\r\n"):
        text = text[:-2]
    elif text.endswith("\n"):
        text = text[:-1]
    if not PUBLIC_KEY_RE.match(text):
        return None
    raw = base64.b64decode(text, validate=True)
    if len(raw) != 32 or base64.b64encode(raw).decode("ascii") != text:
        return None
    return raw


def cmd_install():
    srcroot = os.environ["SRCROOT"]
    source = os.path.normpath(os.path.join(srcroot, "..", "exam-data", "public-key.txt"))
    out_dir = os.path.join(os.environ["TARGET_BUILD_DIR"], os.environ["UNLOCALIZED_RESOURCES_FOLDER_PATH"])
    target = os.path.join(out_dir, KEY_FILE_NAME)
    release = os.environ.get("CONFIGURATION") == "Release"
    os.makedirs(out_dir, exist_ok=True)
    if not os.path.isfile(source):
        with open(target, "wb"):
            pass
        print("시험 자료 공개 키: exam-data/public-key.txt 가 없어 빈 파일을 넣었어요(이 앱은 시험 자료를 받지 않아요).")
        return 0
    with open(source, "rb") as f:
        raw = parse_key_file(f.read(16 * 1024))
    if raw is None:
        fail("exam-data/public-key.txt 는 Ed25519 공개 키 32바이트를 표준 base64(패딩 포함)로 적은 한 줄이어야 해요(docs/시험_배포_규격.md 2-4).")
    test_fps = set(TEST_ONLY_PUBLIC_KEYS)
    if fingerprint(raw) in test_fps:
        if release:
            fail(f"exam-data/public-key.txt 가 테스트 전용 공개 키(지문 {fingerprint(raw)})예요. 배포용 빌드에는 넣지 않아요.")
        print(f"알림: exam-data/public-key.txt 가 테스트 전용 공개 키(지문 {fingerprint(raw)})예요. Debug 빌드라 넣었어요.")
    with open(target, "w", encoding="ascii", newline="\n") as f:
        f.write(base64.b64encode(raw).decode("ascii") + "\n")
    print(f"시험 자료 공개 키: 지문 {fingerprint(raw)} 를 넣었어요.")
    return 0


def same_path(path):
    # 한글 폴더 이름이 NFC 와 NFD 두 모양으로 올 수 있어서 NFC 로 맞춰 견준다.
    return unicodedata.normalize("NFC", os.path.normpath(path))


def search(path, pats):
    with open(path, "rb") as f:
        data = f.read()
    return [label for label, needle in pats if needle in data]


def open_folders(declared):
    """들어가 볼 폴더: 입력으로 적은 것과 그 위 폴더들. 빌드 스크립트 샌드박스가 목록을 읽게 해 주는 폴더가 바로 이것들이다
    (Xcode 가 만드는 샌드박스 규칙의 "입력과 출력의 위 폴더"와 "입력"). 나머지 폴더는 저장소 자리에 따라 읽히기도 하고 막히기도 한다."""
    folders = set()
    for path in declared:
        folders.add(path)
        parent = os.path.dirname(path)
        while parent != os.path.dirname(parent):
            folders.add(parent)
            parent = os.path.dirname(parent)
    return folders


def scan_app(app, declared, test_build, pats):
    """앱 폴더 안을 훑어 (검사한 파일 수, 건너뛴 서명 수, 건너뛴 시험용 빌드 전용 수, 문제 목록)을 돌려준다.

    declared 는 same_path 로 맞춘 입력 경로들이다. 판정은 이름으로만 정한다: 폴더는 open_folders 에 있을 때만 열고,
    그 밖의 폴더는 열지 않고 문제로 적는다. 그래서 샌드박스가 무엇을 막는지(저장소가 /tmp 처럼 링크를 거친 자리에 있으면
    샌드박스 규칙이 맞지 않아 다 읽힌다)와 상관없이 같은 판정이 나온다. 연 폴더를 열지 못하거나 적은 파일을 읽지 못하면 그것도 문제다.
    """
    app = os.path.normpath(app)
    folders = open_folders(declared)
    scanned = skipped = test_skipped = 0
    problems = []
    pending = [app]
    while pending:
        folder = pending.pop()
        try:
            with os.scandir(folder) as it:
                entries = sorted(it, key=lambda e: e.name)
        except OSError as e:
            where = f"{os.path.relpath(folder, app)}/" if folder != app else "앱 폴더"
            problems.append(f"{where}: 폴더를 열지 못해 안을 검사하지 못했어요({e.strerror}).")
            continue
        inner = []
        for entry in entries:
            path = os.path.normpath(entry.path)
            rel = os.path.relpath(path, app)
            name = unicodedata.normalize("NFC", rel)
            if name in SKIP_ALWAYS:
                skipped += 1
                continue
            if name in TEST_BUILD_ONLY:
                if test_build:
                    test_skipped += 1
                else:
                    problems.append(f"{rel}: 시험용 빌드(build-for-testing)에만 생기는 것이라 배포용 빌드에는 없어야 해요"
                                    "(시험용 빌드면 SA_KEY_SCAN_TEST_BUILD=YES 로 빌드해요).")
                continue
            try:
                is_link = entry.is_symlink()
                is_folder = entry.is_dir(follow_symlinks=False)
            except OSError as e:
                problems.append(f"{rel}: 파일인지 폴더인지 알 수 없어 검사하지 못했어요({e.strerror}).")
                continue
            if is_link:
                # 링크는 따라가지 않는다. 따라가면 링크가 가리키는 곳을 샌드박스가 막는지(저장소 자리에 따라 다르다)에 따라 판정이 갈린다.
                problems.append(f"{rel}: 링크라서 따라가 검사하지 않았어요(앱 안에는 링크가 없어야 해요).")
                continue
            if is_folder:
                if same_path(path) in folders:
                    inner.append(path)
                elif not test_build and name in TEST_BUILD_FOLDERS:
                    problems.append(f"{rel}/: 이 앱에서는 시험용 빌드(build-for-testing)에만 생기는 폴더라 배포용 빌드에는 없어야 해요"
                                    "(시험용 빌드면 SA_KEY_SCAN_TEST_BUILD=YES 로 빌드해요. 배포용 빌드면 앞 시험용 빌드가 남긴 것이니"
                                    " clean 한 뒤 다시 빌드해요).")
                else:
                    problems.append(f"{rel}/: {INPUTS}에 없는 폴더라 안을 검사하지 못했어요. 안의 파일을 목록에 하나씩 더해 주세요.")
                continue
            if same_path(path) not in declared:
                problems.append(f"{rel}: {INPUTS}에 없는 파일이라 검사하지 못했어요. 목록에 더해 주세요.")
                continue
            try:
                hits = search(path, pats)
            except OSError as e:
                problems.append(f"{rel}: 파일을 읽지 못해 검사하지 못했어요({e.strerror}).")
                continue
            scanned += 1
            for hit in hits:
                problems.append(f"{rel}: {hit} 가 들어 있어요.")
        pending.extend(reversed(inner))
    return scanned, skipped, test_skipped, problems


def cmd_scan():
    if os.environ.get("CONFIGURATION") != "Release":
        print("테스트 키 검사: Release 빌드에서만 해요(지금은 건너뜀).")
        return 0
    app = os.path.join(os.environ["TARGET_BUILD_DIR"], os.environ["WRAPPER_NAME"])
    declared = set()
    for i in range(int(os.environ.get("SCRIPT_INPUT_FILE_COUNT", "0"))):
        # 시험용 빌드가 아니면 Frameworks 와 PlugIns 두 줄은 빈 값으로 온다(project.yml).
        if os.environ[f"SCRIPT_INPUT_FILE_{i}"]:
            declared.add(same_path(os.environ[f"SCRIPT_INPUT_FILE_{i}"]))
    test_build = os.environ.get("SA_KEY_SCAN_TEST_BUILD") == "YES"
    scanned, skipped, test_skipped, problems = scan_app(app, declared, test_build, patterns())
    if scanned == 0:
        problems.append("검사한 파일이 없어요(앱을 찾지 못했어요).")
    if problems:
        for p in problems:
            print(f"error: 배포용 앱 검사: {p}")
        print(f"error: 배포용 앱(.app)에 테스트 전용 키가 있거나 검사하지 못한 파일이 있어요. 문제 {len(problems)}개.")
        return 1
    extra = f", 시험용 빌드에만 생기는 것 {test_skipped}개" if test_build else ""
    print(f"테스트 키 검사: 배포용 앱의 파일 {scanned}개를 검사했고 테스트 전용 키는 없어요(서명 {skipped}개{extra}는 건너뜀).")
    return 0


def cmd_selftest(folder):
    pats = patterns()
    hits = []
    unread = []
    count = 0

    def folder_error(e):
        # os.walk 는 기본값에서 열지 못한 폴더를 조용히 건너뛴다. 여기서 받아 실패로 적는다.
        unread.append(f"{os.path.relpath(e.filename or folder, folder)}/: 폴더를 열지 못했어요({e.strerror})")

    for base, dirs, files in os.walk(folder, onerror=folder_error):
        # os.walk 는 폴더 링크를 들어가지 않고 그냥 넘긴다. 링크는 파일이든 폴더든 따라가지 않고 실패로 적는다(scan 과 같다).
        for name in dirs + files:
            if os.path.islink(os.path.join(base, name)):
                unread.append(f"{os.path.relpath(os.path.join(base, name), folder)}: 링크라서 따라가지 않았어요")
        for name in files:
            path = os.path.join(base, name)
            if os.path.islink(path):
                continue
            count += 1
            try:
                found = search(path, pats)
            except OSError as e:
                unread.append(f"{os.path.relpath(path, folder)}: 파일을 읽지 못했어요({e.strerror})")
                continue
            for hit in found:
                hits.append(f"{os.path.relpath(path, folder)}: {hit}")
    for h in hits:
        print(f"찾음: {h}")
    for u in unread:
        print(f"읽지 못함: {u}")
    print(f"파일 {count}개, 찾은 것 {len(hits)}개, 읽지 못한 것 {len(unread)}개")
    return 1 if hits or unread else 0


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        return 2
    command = sys.argv[1]
    if command == "install":
        return cmd_install()
    if command == "scan":
        return cmd_scan()
    if command == "selftest" and len(sys.argv) == 3:
        return cmd_selftest(sys.argv[2])
    if command == "keys":
        for label, raw in test_keys():
            print(label, base64.b64encode(raw).decode("ascii"))
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
