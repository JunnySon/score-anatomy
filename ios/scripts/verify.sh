#!/bin/bash
# 모고칸(저장소 score-anatomy) iOS 앱 껍데기의 자동 검증(작업 지시서 2의 6장, 작업 지시서 3-2, 작업 지시서 4의 2부). 빌드, 단위 테스트, 화면 테스트, 정적 검사, 캡처를 모두 돌리고
# docs/ios_검증결과.md 를 쓴다. 저장소 어디에서 불러도 된다: ios/scripts/verify.sh
#
# 이 맥에 남기는 것: 빌드 산출물과 테스트 결과는 ios/build 에만 둔다(-derivedDataPath ios/build).
# 결과(로그, 테스트 결과 묶음)는 실행마다 새로 만드는 ios/build/verify/run-날짜-시각.임의 에 두고, 앞선 실행의 것은 지우지 않는다.
# SA_KEEP_DOC_CAPTURES=1 이면 문서 캡처(docs/screens-ios)를 바꾸지 않는다(없거나 1 이 아니면 이번 캡처로 바꾼다).
# 검증에 쓸 시뮬레이터는 이름이 "SA검증-" 으로 시작하게 새로 만들고, 끝나면(중간에 멈춰도) 지운다.
# 원래 있던 시뮬레이터와 시스템 설정은 건드리지 않는다. 언어와 지역은 실행 인자로 준다(화면 테스트 쪽).
# 시험 자료 받기 테스트에 쓰는 시험 서버(ios/scripts/exam_server.py)는 127.0.0.1 에서만 열고 끝나면(중간에 멈춰도) 끈다.
set -u -o pipefail

IOS_DIR="$(cd "$(dirname "$0")/.." && pwd)"
REPO="$(cd "$IOS_DIR/.." && pwd)"
BUILD="$IOS_DIR/build"
OUT="$BUILD/verify"
PROJECT="$IOS_DIR/ScoreAnatomy.xcodeproj"
SCHEME="ScoreAnatomy"
PREFIX="SA검증"
REPORT=(python3 "$IOS_DIR/scripts/verify_report.py")
# 저장소가 데스크톱 폴더(개인정보 보호로 접근이 관리되는 곳)에 있으면 XCTest 가 실패 위치를 기호화하려고 빌드 중간 파일을 열다
# 멈춘다(open 에서 막힘). 테스트 빌드에만 디버그 맵을 넣지 않는 링커 설정(-S)을 더한다. 실패한 줄은 소스의 파일과 줄 번호로
# 따로 기록되므로 잃는 것이 없다(docs/ios_결정기록.md).
TEST_LDFLAGS='OTHER_LDFLAGS=$(inherited) -Wl,-S'
TEST_TIME=(-test-timeouts-enabled YES -default-test-execution-time-allowance 600 -maximum-test-execution-time-allowance 900)
CREATED_LIST=""
SERVER_PIDS=""
LANE_PIDS=""
CREATE_PIDS=""
TESTDATA_COPY=""
# SA_VERIFY_PARALLEL=0 이면 화면 테스트 묶음을 예전처럼 시뮬레이터 하나씩 차례로 돌린다. 그 밖(기본)에는 박자에 민감하지 않은
# 묶음을 두 갈래로 동시에 돌리고, 박자와 빠른 누름 테스트, 누름 측정(22번), Release 화면 테스트는 그 뒤 혼자 돈다(docs/ios_결정기록.md 11장).
PARALLEL=1
[ "${SA_VERIFY_PARALLEL:-1}" = 0 ] && PARALLEL=0
# SA_VERIFY_RERUN=<앞선 결과 폴더> 이면 그 실행에서 통과한 갈래(빌드, 단위, 화면 테스트 묶음마다)의 결과를 가져오고 실패한 갈래만
# 다시 돌려 합친 결과로 문서를 쓴다. 같은 커밋, 커밋하지 않은 바뀜 없음, 같은 Xcode 와 런타임, 제스처 중단 없음일 때만 한다
# (ios/scripts/verify_rerun.py 가 보고 아니면 거절한다). 문서의 "다시 돌린 갈래" 절에 갈래마다 어느 실행의 결과인지 적는다.
RERUN_FROM="${SA_VERIFY_RERUN:-}"
REUSED=""
# SA_VERIFY_QUICK=1 이면 전체 verify 앞에 10분에서 20분쯤의 빠른 확인만 한다: Debug 테스트 빌드, 단위 테스트(iPhone 17),
# 박자를 재지 않는 화면 테스트(iPhone 17 과 SE 의 흐름, 시작 화면, 캡처, 작은 화면, 키보드, 웹 고침 화면)와 origin/main 부터 바뀐
# 화면 테스트 묶음. 결과는 결과 폴더의 quick.md 에만 쓰고 docs 는 건드리지 않는다. 병합 조건(전체 verify 통과)을 채우지 않는다.
QUICK=0
[ "${SA_VERIFY_QUICK:-0}" = 1 ] && QUICK=1

# 갈래를 이번에 돌려야 하는지(다시 돌리기에서 앞선 실행의 결과를 가져온 갈래면 아니다).
want() { case " $REUSED " in *" $1 "*) return 1 ;; esac; return 0; }

log() { printf '[verify %s] %s\n' "$(date +%H:%M:%S)" "$*"; }

KILLED_PIDS=""
kill_tree() {
  # 프로세스와 그 아래 프로세스 모두에 TERM. 위부터 멈춰서 갈래가 다음 xcodebuild 를 새로 켜지 못하게 한다.
  # bash 3.2 라서 프로세스 묶음 대신 pgrep -P 로 따라간다. 멈추기 전과 뒤에 아래 목록을 받아, 그 사이에 새로 켠 것도 잡는다.
  # 멈춘 프로세스는 KILLED_PIDS 에 모아 cleanup 이 끝나기를 기다린다.
  local child children
  children=$(pgrep -P "$1" 2>/dev/null)
  kill -TERM "$1" >/dev/null 2>&1 || true
  KILLED_PIDS="$KILLED_PIDS $1"
  children="$children $(pgrep -P "$1" 2>/dev/null)"
  for child in $(printf '%s\n' $children | sort -u); do kill_tree "$child"; done
}

cleanup() {
  # 동시에 돌던 갈래가 남아 있으면 먼저 멈추고 끝나기를 기다린다(시뮬레이터와 시험 서버를 그 밑에서 치우지 않게).
  local pid
  for pid in $LANE_PIDS; do
    if kill -0 "$pid" >/dev/null 2>&1; then
      kill_tree "$pid"
      log "동시 실행 갈래를 멈췄다: $pid"
    fi
  done
  for pid in $LANE_PIDS; do wait "$pid" 2>/dev/null || true; done
  # 갈래 아래의 xcodebuild 는 이 셸의 자식이 아니라 wait 로 기다릴 수 없다. 60초까지 끝나기를 보고, 남으면 KILL 한다.
  local alive
  for _ in $(seq 1 120); do
    alive=""
    for pid in $KILLED_PIDS; do kill -0 "$pid" >/dev/null 2>&1 && alive="$alive $pid"; done
    [ -n "$alive" ] || break
    sleep 0.5
  done
  for pid in $alive; do kill -KILL "$pid" >/dev/null 2>&1 || true; done
  # 동시에 만들던 시뮬레이터는 멈추지 않고 끝나기를 기다린다(만들기 중간에 멈추면 목록에 없는 기기가 남을 수 있다).
  # 끝나야 UDID 가 아래 목록에 들어가 지워진다.
  for pid in $CREATE_PIDS; do wait "$pid" 2>/dev/null || true; done
  # 이번 실행이 create에서 받은 UDID만 정리한다.
  if [ -n "$CREATED_LIST" ] && [ -f "$CREATED_LIST" ]; then
    while IFS= read -r udid; do
      xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
      if xcrun simctl delete "$udid" >/dev/null 2>&1; then
        log "이번 실행의 시뮬레이터를 지웠다: $udid"
      else
        log "이번 실행의 시뮬레이터를 지우지 못했다: $udid"
      fi
    done < "$CREATED_LIST"
  fi
  for pid in $SERVER_PIDS; do
    kill "$pid" >/dev/null 2>&1 || true
    wait "$pid" 2>/dev/null || true
    log "시험 서버를 껐다"
  done
  [ -n "$TESTDATA_COPY" ] && rm -rf "$TESTDATA_COPY"
}
# 앱 버전(project.yml)과 웹 묶음 버전(manifest.json)이 같은지 먼저 본다. 다르면 아무것도 돌리지 않고 멈춘다
# (시뮬레이터를 지우는 정리 trap 을 걸기 전이라 다른 검증의 시뮬레이터도, 지난 결과 폴더도 건드리지 않는다).
# 맞추는 법: ios/scripts/sync_version.py
if ! python3 "$IOS_DIR/scripts/sync_version.py" --check; then
  log "앱 버전이 웹 묶음 버전과 달라서 검증을 시작하지 않고 멈춘다. ios/scripts/sync_version.py 로 맞춘 뒤 다시 돌려 주세요."
  exit 2
fi

if [ "$QUICK" = 1 ] && [ -n "$RERUN_FROM" ]; then
  log "SA_VERIFY_QUICK 와 SA_VERIFY_RERUN 은 함께 쓰지 않는다. 하나만 주고 다시 돌려 주세요."
  exit 2
fi

trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

meta() {
  # meta.json 에 키와 값 하나를 더한다. 동시에 도는 갈래끼리 읽고 쓰기가 섞이지 않게 잠금 파일을 잡고 한다.
  python3 - "$OUT/meta.json" "$1" "$2" <<'PY'
import fcntl, json, os, sys
path, key, value = sys.argv[1], sys.argv[2], sys.argv[3]
with open(path + ".lock", "w") as lock:
    fcntl.flock(lock, fcntl.LOCK_EX)
    try:
        data = json.load(open(path, encoding="utf-8"))
    except Exception:
        data = {}
    data[key] = value
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
    os.replace(path + ".tmp", path)
PY
}

runtime_for() {
  # 이 맥에 있는 iOS 런타임 가운데 주어진 주 버전(예: 17)의 식별자. 없으면 빈 글자. 주 버전이 latest 면 가장 새 것.
  xcrun simctl list runtimes -j | python3 -c '
import json, sys
want = sys.argv[1]
rs = [r for r in json.load(sys.stdin)["runtimes"] if r.get("isAvailable") and r.get("platform", "iOS") == "iOS" and "iOS" in r.get("name", "")]
if want != "latest":
    rs = [r for r in rs if r["version"] == want or r["version"].startswith(want + ".")]
rs.sort(key=lambda r: [int(x) for x in r["version"].split(".")])
print((rs[-1]["identifier"] + " " + rs[-1]["version"]) if rs else "")
' "$1"
}

create_sim() {
  # 이름, 기기 종류, 런타임 → UDID(실패하면 빈 글자)
  local udid
  udid=$(xcrun simctl create "$1" "$2" "$3" 2>/dev/null) || udid=""
  if [ -n "$udid" ]; then
    printf '%s\n' "$udid" >> "$CREATED_LIST"
    xcrun simctl boot "$udid" >/dev/null 2>&1 || true
    xcrun simctl bootstatus "$udid" -b >/dev/null 2>&1 || true
    # 캡처의 상태 표시줄을 고정한다(새로 만든 시뮬레이터에만).
    xcrun simctl status_bar "$udid" override --time "9:41" --dataNetwork wifi --wifiMode active --wifiBars 3 --cellularMode active --cellularBars 4 --batteryState charged --batteryLevel 100 >/dev/null 2>&1 || true
    xcrun simctl ui "$udid" appearance light >/dev/null 2>&1 || true
    xcrun simctl ui "$udid" content_size large >/dev/null 2>&1 || true
  fi
  echo "$udid"
}

run_ui() {
  # 이름, UDID, 기기 표시, 그다음은 -only-testing 대상들
  local label=$1 udid=$2 device=$3
  shift 3
  want "$label" || { log "화면 테스트 $label 은 앞선 실행의 결과를 가져왔다"; return 0; }
  local dir="$OUT/runs/$label"
  mkdir -p "$dir"
  local args=()
  for t in "$@"; do args+=("-only-testing:$t"); done
  log "화면 테스트 $label ($device): $*"
  env "${EXAM_ENV[@]}" TEST_RUNNER_SA_OUT="$dir" TEST_RUNNER_SA_DEVICE="$device" TEST_RUNNER_SA_THEME="${UI_THEME:-light}" TEST_RUNNER_SA_LOOK="$OUT/look" xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug \
    -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO -derivedDataPath "$BUILD" -resultBundlePath "$OUT/$label.xcresult" \
    "${args[@]}" "${TEST_TIME[@]}" test-without-building > "$OUT/$label.log" 2>&1
  local code=$?
  meta "${label}Exit" "$code"
  "${REPORT[@]}" xcresult "$OUT/$label.xcresult" "$OUT/ui-$label.json" "$device"
  log "화면 테스트 $label 끝(종료 코드 $code)"
}

run_unit() {
  local label=$1 udid=$2 device=$3
  want "$label" || { log "$label 은 앞선 실행의 결과를 가져왔다"; return 0; }
  mkdir -p "$OUT/runs/$label"
  env "${EXAM_ENV[@]}" TEST_RUNNER_SA_OUT="$OUT/runs/$label" xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug \
    -destination "platform=iOS Simulator,id=$udid" -parallel-testing-enabled NO -derivedDataPath "$BUILD" -resultBundlePath "$OUT/$label.xcresult" \
    -only-testing:ScoreAnatomyTests "${TEST_TIME[@]}" test-without-building > "$OUT/$label.log" 2>&1
  meta "${label}Exit" "$?"
  "${REPORT[@]}" xcresult "$OUT/$label.xcresult" "$OUT/$label.json" "$device"
}

CAPTURE_REL="docs/screens-ios"
HELD_REL="docs/ios_누름기록/verify"
# 이번 실행의 결과는 늘 새로 만드는 결과 폴더(ios/build/verify/run-날짜-시각.임의)에 쓰고, 누름 원본은 docs/ios_누름기록/verify
# 아래의 같은 이름 폴더에 쓴다. 앞선 실행의 결과 폴더와 누름 원본 폴더는 지우지 않는다(인계 기록이 원본으로 가리키는 것이 있다.
# 지울지는 사람이 정한다. docs/ios_결정기록.md 10장).
mkdir -p "$OUT" || exit 2
OUT=$(mktemp -d "$OUT/run-$(date +%Y%m%d-%H%M%S).XXXXXX") || exit 2
HELD_REL="$HELD_REL/${OUT##*/}"
if [ "${SA_KEEP_DOC_CAPTURES:-0}" = 1 ]; then
  # 문서 캡처(docs/screens-ios)는 그대로 두고 이번 캡처는 결과 폴더의 screens-ios 에 모은다.
  CAPTURE_REL="${OUT#"$REPO"/}/screens-ios"
fi
CREATED_LIST="$OUT/created-sims.txt"
: > "$CREATED_LIST" || exit 2
meta capturesPath "$CAPTURE_REL"
meta heldPath "$HELD_REL"
log "결과 폴더: $OUT"

# ---------------------------------------------------------------- 0. 환경
meta date "$(date '+%Y-%m-%d %H:%M')"
meta startedAt "$(date '+%Y-%m-%d %H:%M:%S')"
power_state() {
  # 출력을 모두 받아 둔 뒤 고른다(grep -q 나 head 가 파이프를 일찍 닫으면 pipefail 때문에 값이 틀어진다).
  local batt lid
  batt=$(pmset -g batt 2>/dev/null || true)
  lid=$(ioreg -r -k AppleClamshellState 2>/dev/null || true)
  local source level
  source=$(printf '%s\n' "$batt" | sed -n 1p | sed "s/Now drawing from //; s/'//g")
  level=$(printf '%s\n' "$batt" | sed -n 2p | sed 's/^ *-InternalBattery-0 ([^)]*)[[:space:]]*//')
  case "$lid" in
    *'"AppleClamshellState" = No'*) lid=열림 ;;
    *'"AppleClamshellState" = Yes'*) lid=닫힘 ;;
    *) lid="알 수 없음" ;;
  esac
  echo "$source, $level, 덮개 $lid"
}
meta power "$(power_state)"
meta macos "$(sw_vers -productVersion) ($(sw_vers -buildVersion))"
XCODE_VERSION=$(xcodebuild -version | head -1 | sed 's/Xcode //')
XCODE_BUILD=$(xcodebuild -version | tail -1 | sed 's/Build version //')
meta xcodeVersion "$XCODE_VERSION"
meta xcodeBuild "$XCODE_BUILD"
meta sdk "iphonesimulator $(xcodebuild -version -sdk iphonesimulator SDKVersion 2>/dev/null) ($(xcodebuild -version -sdk iphonesimulator ProductBuildVersion 2>/dev/null))"
meta xcodegen "$(xcodegen --version 2>/dev/null | sed 's/Version: //' || echo 없음)"
meta branch "$(git -C "$REPO" rev-parse --abbrev-ref HEAD)"
meta commit "$(git -C "$REPO" rev-parse --short HEAD)"
meta commitFull "$(git -C "$REPO" rev-parse HEAD)"
# 화면 테스트 돌리는 방식(1 동시, 0 차례). 다시 돌리기는 앞선 실행과 이것이 같을 때만 한다(verify_rerun.py).
meta verifyParallel "$PARALLEL"
dirty_state() {
  # 이 검증이 읽는 곳(ios, docs/ios_*.md, 다리 규격)에 커밋하지 않은 바뀜이나 추적하지 않는 파일이 있는지. 만들어지는 결과물은 뺀다.
  local changed
  # 한글 파일 이름을 \352 같은 이스케이프 없이 받아야 아래에서 이름으로 뺄 수 있다(core.quotePath=false).
  changed=$(git -C "$REPO" -c core.quotePath=false status --porcelain --untracked-files=all -- ios 'docs/ios_*.md' docs/앱_다리_규격.md 2>/dev/null \
    | grep -v -e 'docs/ios_검증결과.md' -e 'docs/screens-ios/' || true)
  if [ -n "$changed" ]; then echo yes; else echo no; fi
}
meta dirty "$(dirty_state)"

# 시험 자료 받기의 시험 서버(작업 지시서 4의 3-3). 테스트 전용 발행물(exam-data/testdata, 읽기만 함)을 127.0.0.1 에서 내준다.
# 단위 테스트를 돌리는 앱은 데스크톱 폴더를 읽지 못해서, 테스트 전용 발행물과 배포용 앱 검사 스크립트를 데스크톱 밖 임시 폴더에 복사해 넘긴다.
TESTDATA_COPY=$(mktemp -d "${TMPDIR:-/tmp}/sa-verify-testdata.XXXXXX")
cp -R "$REPO/exam-data/testdata" "$TESTDATA_COPY/testdata" && cp "$IOS_DIR/scripts/exam_key.py" "$TESTDATA_COPY/exam_key.py"
start_exam_server() {
  # 시험 서버를 하나 켜고 STARTED_URL 에 주소를 둔다(켜지 못하면 빈 글자). 이름이 있으면 파일 이름에 붙인다.
  # 서버는 요청 기록 하나를 모두가 함께 쓰고, 받기 화면 테스트가 그 기록 전체를 본다. 그래서 동시에 도는 갈래마다 따로 켠다.
  local tag=${1:+-$1}
  python3 "$IOS_DIR/scripts/exam_server.py" --testdata "$REPO/exam-data/testdata" --port-file "$OUT/exam-server$tag-port" --log "$OUT/exam-server$tag.log" > "$OUT/exam-server$tag.out" 2>&1 &
  SERVER_PIDS="$SERVER_PIDS $!"
  for _ in $(seq 1 50); do [ -s "$OUT/exam-server$tag-port" ] && break; sleep 0.2; done
  STARTED_URL=""
  [ -s "$OUT/exam-server$tag-port" ] && STARTED_URL="http://127.0.0.1:$(cat "$OUT/exam-server$tag-port")"
  if [ -n "$STARTED_URL" ] && ! curl -s --max-time 3 "$STARTED_URL/control/ping" | grep -q ok; then STARTED_URL=""; fi
}
use_exam_server() {
  # 화면 테스트와 단위 테스트에 넘길 시험 서버 주소와 복사한 발행물.
  EXAM_ENV=(TEST_RUNNER_SA_EXAM_SERVER="$1" TEST_RUNNER_SA_TESTDATA="$TESTDATA_COPY/testdata" TEST_RUNNER_SA_EXAM_KEY_SCRIPT="$TESTDATA_COPY/exam_key.py")
}
start_exam_server ""
SERVER_URL=$STARTED_URL
if [ -n "$SERVER_URL" ]; then
  meta examServer "켜짐(127.0.0.1)"
  log "시험 서버: $SERVER_URL"
else
  meta examServer "켜지 못함"
  log "시험 서버를 켜지 못했다(받기 테스트가 건너뛰어 실패로 남는다)"
fi
use_exam_server "$SERVER_URL"

# 프로젝트 파일이 project.yml 과 같은지(XcodeGen 이 있을 때만). 지금 프로젝트 파일을 먼저 떠 두고, 다시 만든 것과 견준 뒤
# 다르면 떠 둔 것으로 되돌린다. 검증은 늘 원래 프로젝트 파일로 한다.
if [ "$(xcodegen --version 2>/dev/null)" = "Version: 2.47.0" ]; then
  rm -rf "$OUT/project-before" && mkdir -p "$OUT/project-before"
  cp -R "$PROJECT" "$OUT/project-before/" && cp "$IOS_DIR/ScoreAnatomy/Info.plist" "$OUT/project-before/"
  (cd "$IOS_DIR" && xcodegen generate --quiet >/dev/null 2>&1)
  if diff -rq "$PROJECT" "$OUT/project-before/ScoreAnatomy.xcodeproj" >/dev/null 2>&1 && cmp -s "$IOS_DIR/ScoreAnatomy/Info.plist" "$OUT/project-before/Info.plist"; then
    meta projectInSync yes
  else
    meta projectInSync "다름(project.yml 로 다시 만들면 바뀜, 원래 파일로 되돌림)"
    diff -r "$PROJECT" "$OUT/project-before/ScoreAnatomy.xcodeproj" > "$OUT/project-diff.txt" 2>&1 || true
    rm -rf "$PROJECT" && cp -R "$OUT/project-before/ScoreAnatomy.xcodeproj" "$PROJECT"
    cp "$OUT/project-before/Info.plist" "$IOS_DIR/ScoreAnatomy/Info.plist"
  fi
else
  meta projectInSync "확인하지 못함(XcodeGen 2.47.0 필요)"
fi

# 묶음과 manifest 의 SHA-256
manifest_ok=yes
for f in app-test app-release; do
  want=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["files"][sys.argv[2] + "/index.html"]["sha256"])' "$IOS_DIR/ScoreAnatomy/Web/manifest.json" "$f")
  got=$(shasum -a 256 "$IOS_DIR/ScoreAnatomy/Web/$f/index.html" | cut -d' ' -f1)
  [ "$want" = "$got" ] || manifest_ok=no
done
meta manifestSha "$manifest_ok"
# 버전은 같은 채로 내용이 바뀔 수 있어서(0.3.1 은 웹 PR 두 개에서 내용이 달랐다) 묶음은 manifest 의 커밋과 SHA-256 으로 가려낸다.
meta manifestInfo "$(python3 -c '
import json, sys
m = json.load(open(sys.argv[1], encoding="utf-8"))
f = m.get("files", {})
print("version {}, 커밋 {}, dirty {}, bridge {}, bridgeMax {}, app-test {}, app-release {}".format(
    m.get("version"), str(m.get("commit", ""))[:7], m.get("dirty"), m.get("bridge"), m.get("bridgeMax", "없음"),
    f.get("app-test/index.html", {}).get("sha256", "?")[:12], f.get("app-release/index.html", {}).get("sha256", "?")[:12]))
' "$IOS_DIR/ScoreAnatomy/Web/manifest.json")"

# ---------------------------------------------------------------- 3~7, 12, 13: iPhone 17
MAIN_ALL=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/RestartTests ScoreAnatomyUITests/RhythmTests
  ScoreAnatomyUITests/NetworkProbeTests ScoreAnatomyUITests/FontScaleUITests/testDefaultSize
  ScoreAnatomyUITests/FontScaleUITests/testLargestStandardSize ScoreAnatomyUITests/FontScaleUITests/testAccessibilitySize
  ScoreAnatomyUITests/FontScaleUITests/testLargestAccessibilitySizeIsCappedAtTwo ScoreAnatomyUITests/BridgeIntegrationTests
  ScoreAnatomyUITests/StartScreenTests ScoreAnatomyUITests/AccessibilityAuditTests ScoreAnatomyUITests/CaptureTests
  ScoreAnatomyUITests/KeyboardInputTests ScoreAnatomyUITests/FastTapTests ScoreAnatomyUITests/WebFixScreenTests
  ScoreAnatomyUITests/LookTests ScoreAnatomyUITests/RemoteFetchTests)
# 동시 실행에서는 박자에 민감한 테스트(MAIN_TIMING, IOS18_TIMING)를 빼고 돌린 뒤, 동시 실행이 끝나면 같은 기기에서 혼자 돌린다.
# 2026-12-07 에 넷으로 동시에 돌렸을 때 빠른 누름(iOS 18)과 글자 크기, 다리 테스트가 기계가 바빠 실패했다(결정기록 11장).
# 셋 모두 혼자 도는 쪽에 둔다(글자 크기는 켜자마자 한 번 읽고, 다리는 첫 저장을 5초만 기다린다).
# MAIN_REST 와 MAIN_TIMING 을 합치면 MAIN_ALL, IOS18_REST 와 IOS18_TIMING 을 합치면 IOS18_ALL 이다.
MAIN_TIMING=(ScoreAnatomyUITests/RhythmTests ScoreAnatomyUITests/FastTapTests ScoreAnatomyUITests/FontScaleUITests/testDefaultSize
  ScoreAnatomyUITests/FontScaleUITests/testLargestStandardSize ScoreAnatomyUITests/FontScaleUITests/testAccessibilitySize
  ScoreAnatomyUITests/FontScaleUITests/testLargestAccessibilitySizeIsCappedAtTwo ScoreAnatomyUITests/BridgeIntegrationTests)
MAIN_REST=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/RestartTests
  ScoreAnatomyUITests/NetworkProbeTests ScoreAnatomyUITests/StartScreenTests ScoreAnatomyUITests/AccessibilityAuditTests ScoreAnatomyUITests/CaptureTests
  ScoreAnatomyUITests/KeyboardInputTests ScoreAnatomyUITests/WebFixScreenTests
  ScoreAnatomyUITests/LookTests ScoreAnatomyUITests/RemoteFetchTests)
IOS18_ALL=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/RestartTests ScoreAnatomyUITests/FastTapTests ScoreAnatomyUITests/RemoteFetchTests)
IOS18_TIMING=(ScoreAnatomyUITests/FastTapTests)
IOS18_REST=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/RestartTests ScoreAnatomyUITests/RemoteFetchTests)

# ---------------------------------------------------------------- 시뮬레이터
LATEST=$(runtime_for 26.4)
LATEST_ID=${LATEST%% *}
log "주 런타임: $LATEST"
# 최소 버전(작업 지시서 4의 3-1): iOS 18.0. 이 맥에 있는 iOS 18 런타임(18.4)으로 돌려 판정에 넣는다(18.0~18.3 은 런타임이 없다).
IOS18=$(runtime_for 18.4)
if [ -n "$RERUN_FROM" ]; then
  # 시뮬레이터를 만들기 전에 본다. 거절하면 아무것도 돌리지 않고 멈춘다.
  log "다시 돌리기: 앞선 결과 폴더 ${RERUN_FROM%/}"
  meta rerunOf "$(basename "${RERUN_FROM%/}")"
  if ! python3 -B "$IOS_DIR/scripts/verify_rerun.py" plan "${RERUN_FROM%/}" "$OUT" "${LATEST#* }" "${IOS18#* }" 2>&1 | tee "$OUT/rerun-plan.txt"; then
    log "다시 돌리기를 하지 않고 멈춘다(까닭은 위 줄, $OUT/rerun-plan.txt)"
    exit 2
  fi
  REUSED=$(tr '\n' ' ' < "$OUT/rerun-reused.txt")
fi
if [ "$PARALLEL" = 1 ]; then
  # 만들고 켜기를 기기마다 따로 돌리고(하나에 1분 넘게 걸린다) 모두 끝나기를 기다린다. UDID 는 결과 폴더의 sim-이름 파일로 받는다.
  for spec in "MAIN:iPhone17:iPhone-17:$LATEST_ID" "SE:iPhoneSE3:iPhone-SE-3rd-generation:$LATEST_ID" \
              "IPAD:iPad:iPad-A16:$LATEST_ID" "I18:iOS18:iPhone-16:${IOS18%% *}"; do
    var=${spec%%:*}; rest=${spec#*:}; name=${rest%%:*}; rest=${rest#*:}; model=${rest%%:*}; runtime=${rest#*:}
    # 빠른 확인은 iPhone 17 과 SE 만 쓴다.
    if [ "$QUICK" = 1 ]; then case "$var" in IPAD|I18) continue ;; esac; fi
    [ -n "$runtime" ] || continue
    (create_sim "$PREFIX-$name" "com.apple.CoreSimulator.SimDeviceType.$model" "$runtime" > "$OUT/sim-$var") &
    CREATE_PIDS="$CREATE_PIDS $!"
  done
  for pid in $CREATE_PIDS; do wait "$pid"; done
  CREATE_PIDS=""
  MAIN=$(cat "$OUT/sim-MAIN" 2>/dev/null); SE=$(cat "$OUT/sim-SE" 2>/dev/null)
  IPAD=$(cat "$OUT/sim-IPAD" 2>/dev/null); I18=$(cat "$OUT/sim-I18" 2>/dev/null)
else
  MAIN=$(create_sim "$PREFIX-iPhone17" com.apple.CoreSimulator.SimDeviceType.iPhone-17 "$LATEST_ID")
  SE=$(create_sim "$PREFIX-iPhoneSE3" com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation "$LATEST_ID")
  IPAD=""
  [ "$QUICK" = 1 ] || IPAD=$(create_sim "$PREFIX-iPad" com.apple.CoreSimulator.SimDeviceType.iPad-A16 "$LATEST_ID")
  I18=""
  if [ -n "$IOS18" ] && [ "$QUICK" != 1 ]; then I18=$(create_sim "$PREFIX-iOS18" com.apple.CoreSimulator.SimDeviceType.iPhone-16 "${IOS18%% *}"); fi
fi
[ -n "$MAIN" ] || { log "주 시뮬레이터를 만들지 못해 멈춘다"; exit 2; }
if [ -n "$SE" ]; then meta seSimulator ok; else meta seSimulator "만들지 못함"; fi
if [ -n "$IPAD" ]; then meta ipadSimulator ok; meta ipadName "iPad (A16), ${LATEST#* }"; else meta ipadSimulator "만들지 못함"; fi
meta ios18Runtime "${IOS18#* }"
meta mainRuntime "${LATEST#* }"
meta simulators "iPhone 17, iPhone SE 3세대, iPad (A16) (iOS ${LATEST#* })$( [ -n "$I18" ] && echo ", iPhone 16 (iOS ${IOS18#* }, 최소 버전)")"

# ---------------------------------------------------------------- 빠른 확인(SA_VERIFY_QUICK=1)
quick_run() {
  meta quick 1
  meta simulators "iPhone 17, iPhone SE 3세대 (iOS ${LATEST#* })"
  local quick_main=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/StartScreenTests ScoreAnatomyUITests/CaptureTests
    ScoreAnatomyUITests/KeyboardInputTests ScoreAnatomyUITests/WebFixScreenTests)
  local quick_se=(ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/SmallScreenTests ScoreAnatomyUITests/CaptureTests
    ScoreAnatomyUITests/WebFixScreenTests/testKeypadPanelReachesScreenBottom)
  local quick_timing=()
  local changed="" excluded="" name entry t added
  # origin/main 부터 바뀐 화면 테스트 묶음을 더한다. 전체 verify 가 돌리는 묶음만 넣고, 박자에 민감한 것(MAIN_TIMING)은 뒤에서 혼자 돌린다.
  # 22번 누름 측정(HeldDoubleTapTests, ZoomDiagnosticsTests)은 15분 넘게 걸려서, Release 실행(ReleaseSmokeTests)은 Release 빌드가 필요해서,
  # verify 가 돌리지 않는 비교 전용 묶음은 빼고 quick.md 에 적는다.
  while IFS= read -r name; do
    [ -n "$name" ] || continue
    changed="$changed $name"
    case "$name" in
      기준없음) excluded="$excluded origin/main 을 찾지 못해 바뀐 묶음을 더하지 못함"; continue ;;
      Support) excluded="$excluded Support 가 바뀜(모든 화면 테스트에 닿음, 전체 verify 로 확인할 것)"; continue ;;
    esac
    added=0
    for entry in "${MAIN_TIMING[@]}"; do
      case "$entry" in "ScoreAnatomyUITests/$name"|"ScoreAnatomyUITests/$name/"*) quick_timing+=("$entry"); added=1 ;; esac
    done
    if [ "$added" = 0 ]; then
      for entry in "${MAIN_REST[@]}"; do
        if [ "$entry" = "ScoreAnatomyUITests/$name" ]; then
          for t in "${quick_main[@]}"; do [ "$t" = "$entry" ] && added=1; done
          [ "$added" = 1 ] || quick_main+=("$entry")
          added=1
        fi
      done
    fi
    case "$name" in SmallScreenTests) added=1 ;; esac
    [ "$added" = 1 ] || excluded="$excluded $name"
  done < <(python3 -B "$IOS_DIR/scripts/verify_quick.py" classes "$REPO" origin/main)
  meta quickChanged "$(echo $changed)"
  meta quickExcluded "$(echo $excluded)"
  meta quickPlan "iPhone 17: ${quick_main[*]#ScoreAnatomyUITests/}. iPhone SE: ${quick_se[*]#ScoreAnatomyUITests/}.$( [ ${#quick_timing[@]} -gt 0 ] && echo " 혼자(iPhone 17): ${quick_timing[*]#ScoreAnatomyUITests/}.")"
  log "빠른 확인: Debug 테스트 빌드"
  if xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug -destination "platform=iOS Simulator,id=$MAIN" -derivedDataPath "$BUILD" "$TEST_LDFLAGS" clean build-for-testing > "$OUT/build-tests.log" 2>&1; then
    meta quickBuild ok
  else
    meta quickBuild "실패(로그 build-tests.log)"
    log "테스트 빌드 실패(로그: $OUT/build-tests.log)"
  fi
  local runs="unit main"
  [ -n "$SE" ] && runs="$runs se"
  [ ${#quick_timing[@]} -gt 0 ] && runs="$runs main-timing"
  meta quickRuns "$runs"
  run_unit unit "$MAIN" iphone17
  if [ "$PARALLEL" = 1 ] && [ -n "$SE" ]; then
    start_exam_server second
    local url_second=$STARTED_URL
    (run_ui main "$MAIN" iphone17 "${quick_main[@]}") &
    LANE_PIDS="$LANE_PIDS $!"
    (use_exam_server "$url_second"; run_ui se "$SE" iphonese "${quick_se[@]}") &
    LANE_PIDS="$LANE_PIDS $!"
    for pid in $LANE_PIDS; do wait "$pid"; done
    LANE_PIDS=""
  else
    run_ui main "$MAIN" iphone17 "${quick_main[@]}"
    [ -z "$SE" ] || run_ui se "$SE" iphonese "${quick_se[@]}"
  fi
  [ ${#quick_timing[@]} -eq 0 ] || run_ui main-timing "$MAIN" iphone17 "${quick_timing[@]}"
  meta finishedAt "$(date '+%Y-%m-%d %H:%M:%S')"
  local status=0
  python3 -B "$IOS_DIR/scripts/verify_quick.py" report "$OUT" || status=$?
  log "빠른 확인 끝(종료 코드 $status). 결과: $OUT/quick.md"
  log "빠른 확인은 병합 조건(전체 verify 통과)을 채우지 않는다. 병합 전에는 SA_VERIFY_QUICK 없이 전체 verify 를 돌려 주세요."
  return $status
}
if [ "$QUICK" = 1 ]; then
  quick_run
  exit $?
fi

# ---------------------------------------------------------------- 1. 빌드
# 다시 돌리기에서 앞선 실행의 빌드 갈래(1번 빌드 셋과 19번 검사 빌드)를 가져왔으면 이 절을 건너뛴다. 화면 테스트에 쓸 테스트 빌드는 아래에서 늘 새로 한다.
if want build; then
log "1. Debug 빌드(처음부터)"
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath "$BUILD" clean build > "$OUT/build-debug.log" 2>&1 && meta debugBuild ok || meta debugBuild failed
log "1. Release 빌드(처음부터)"
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -destination 'generic/platform=iOS Simulator' -derivedDataPath "$BUILD" clean build > "$OUT/build-release.log" 2>&1 && meta releaseBuild ok || meta releaseBuild failed
count_warnings() { grep -E ': warning: ' "$1" | grep -v 'appintentsmetadataprocessor' | sort -u | wc -l | tr -d ' '; }
meta debugWarnings "$(count_warnings "$OUT/build-debug.log")"
meta releaseWarnings "$(count_warnings "$OUT/build-release.log")"
meta toolNotes "$(grep -c 'appintentsmetadataprocessor.*warning' "$OUT/build-release.log" | tr -d ' ')"
grep -E ': warning: ' "$OUT/build-debug.log" "$OUT/build-release.log" | grep -v appintentsmetadataprocessor | sort -u > "$OUT/warnings.txt" || true
"${REPORT[@]}" app "$BUILD/Build/Products/Release-iphonesimulator/ScoreAnatomy.app" "$IOS_DIR/ScoreAnatomy/Web/manifest.json" release "$OUT/app-release.json"
# 19. Release 빌드 단계의 테스트 키 검사가 실제로 돌았는지(빌드 기록의 한 줄).
meta releaseKeyScan "$(grep -h '테스트 키 검사: 배포용 앱의 파일' "$OUT/build-release.log" | tail -1 | sed 's/^ *//')"
log "1. 기기용 컴파일(서명 없음, 기기에 올리지 않음)"
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -destination 'generic/platform=iOS' -derivedDataPath "$BUILD" CODE_SIGNING_ALLOWED=NO build > "$OUT/build-device.log" 2>&1 && meta deviceBuild "성공" || meta deviceBuild "실패"
meta deviceKeyScan "$(grep -h '테스트 키 검사: 배포용 앱의 파일' "$OUT/build-device.log" | tail -1 | sed 's/^ *//')"

# 19. 테스트 전용 키가 든 Release 빌드는 실패해야 한다(작업 지시서 4의 3-3, docs/시험_배포_규격.md 3-1 의 3번).
# 저장소 밖(ios/build 아래)에 프로젝트를 복사해 일부러 넣고 Release 로 빌드한다. 저장소의 파일은 고치지 않는다.
# 검사 목록 밖의 폴더가 든 빌드와, 시험용 빌드라는 알림(SA_KEY_SCAN_TEST_BUILD) 없이 한 시험용 빌드도 실패해야 한다(docs/ios_결정기록.md 5장).
keytest() {
  # 이름, 기대하는 오류 글자, 준비 함수, 그다음은 이 빌드에만 더할 설정과 빌드 동작(없으면 build)
  local name=$1 expect=$2 prepare=$3 dir="$OUT/keytest-$1"
  shift 3
  [ $# -gt 0 ] || set -- build
  rm -rf "$dir" && mkdir -p "$dir/exam-data"
  rsync -a --exclude build --exclude .tools "$IOS_DIR/" "$dir/ios/"
  "$prepare" "$dir"
  if ! (cd "$dir/ios" && xcodegen generate --quiet >/dev/null 2>&1); then meta "keytest$name" "확인하지 못함(XcodeGen)"; return; fi
  if xcodebuild -project "$dir/ios/ScoreAnatomy.xcodeproj" -scheme "$SCHEME" -configuration Release -destination 'generic/platform=iOS Simulator' \
      -derivedDataPath "$dir/dd" "$@" > "$OUT/keytest-$name.log" 2>&1; then
    meta "keytest$name" "빌드 성공(실패해야 함)"
  elif grep -Fq "$expect" "$OUT/keytest-$name.log"; then
    meta "keytest$name" "빌드 실패(기대대로)"
  else
    meta "keytest$name" "빌드 실패(다른 까닭, 로그 keytest-$name.log)"
  fi
  rm -rf "$dir"
}
TEST_KEY=$(cat "$REPO/exam-data/testdata/test-only-public-key.txt" | tr -d '\r\n')
# 배포용 묶음(폴더째 그대로 복사되는 파일)의 끝에 테스트 공개 키를 주석으로 붙인다.
prepare_embedded() { printf '<!-- %s -->\n' "$TEST_KEY" >> "$1/ios/ScoreAnatomy/Web/app-release/index.html"; }
prepare_unknown() { printf 'x\n' > "$1/ios/ScoreAnatomy/Resources/selftest-extra.txt"; }
# 배포용 묶음 안에 검사 목록에 없는 폴더를 만든다(묶음은 폴더째 복사되어 앱의 app-release/selftest-folder 가 된다).
# 2026-11-30 까지는 샌드박스가 이 폴더를 막는 자리(데스크톱)에서 안의 파일을 보지 못하고 빌드가 성공했다.
prepare_folder() { mkdir -p "$1/ios/ScoreAnatomy/Web/app-release/selftest-folder" && printf 'x\n' > "$1/ios/ScoreAnatomy/Web/app-release/selftest-folder/selftest-extra.txt"; }
# 아무것도 바꾸지 않는다(SA_KEY_SCAN_TEST_BUILD 없이 시험용 빌드만 한다. 앱에 XCTest 프레임워크와 단위 테스트 꾸러미가 들어간다).
prepare_nothing() { :; }
prepare_install() { printf '%s\n' "$TEST_KEY" > "$1/exam-data/public-key.txt"; }
prepare_second() {
  # 두 번째 테스트 공개 키의 바이트와 테스트 비밀 키 씨앗의 16진수를 별도 복사본에만 넣는다.
  python3 - "$IOS_DIR/scripts" "$1/ios/ScoreAnatomy/Web/app-release/index.html" <<'PYKEY'
import pathlib, sys
sys.dont_write_bytecode = True
sys.path.insert(0, sys.argv[1])
from exam_key import test_keys
keys = dict(test_keys())
with pathlib.Path(sys.argv[2]).open("ab") as f:
    f.write(keys["테스트 전용 공개 키(지문 99e0a1fa9d0331bc)"])
    f.write(keys["테스트 전용 비밀 키 씨앗(score-anatomy/test-only-other-key/v1)"].hex().encode("ascii"))
PYKEY
}
# 19. 배포용 앱 검사의 판정 규칙 단위 테스트(빌드 없이): 열지 못한 폴더와 파일, 목록 밖 폴더, 링크, 시험용 빌드에만 생기는 것.
# 빌드 단계와 같은 python3(Xcode 의 것, 빌드 단계의 PATH 에서 먼저 잡힌다)로 돌린다.
log "19. 배포용 앱 검사의 단위 테스트"
unit_py=$(xcrun python3 -c 'import platform; print(platform.python_version())' 2>/dev/null || echo "?")
if xcrun python3 -B "$IOS_DIR/scripts/exam_key_test.py" > "$OUT/exam-key-test.log" 2>&1; then
  unit_ran=$(sed -n 's/^Ran \([0-9]*\) tests* in .*/\1/p' "$OUT/exam-key-test.log" | head -1)
  unit_skip=$(sed -n 's/^OK (skipped=\([0-9]*\)).*/\1/p' "$OUT/exam-key-test.log" | head -1)
  meta keyScanUnit "통과(${unit_ran:-?}개, 건너뜀 ${unit_skip:-0}개, Python $unit_py)"
else
  meta keyScanUnit "실패(로그 exam-key-test.log, Python $unit_py)"
fi
if [ "$(xcodegen --version 2>/dev/null)" = "Version: 2.47.0" ]; then
  log "19. 테스트 키나 검사 목록 밖의 것을 넣은 Release 빌드 여섯 가지(실패해야 함)"
  keytest Embedded "배포용 앱 검사: app-release/index.html: 테스트 전용 공개 키(지문 f7e7dc5cfc6ce2a0), base64" prepare_embedded
  keytest UnknownFile "배포용 앱 검사: selftest-extra.txt: 검사 목록" prepare_unknown
  keytest Second "배포용 앱 검사: app-release/index.html: 테스트 전용 공개 키(지문 99e0a1fa9d0331bc), 바이트 그대로" prepare_second
  if ! grep -Fq "배포용 앱 검사: app-release/index.html: 테스트 전용 비밀 키 씨앗(score-anatomy/test-only-other-key/v1), 16진수" "$OUT/keytest-Second.log"; then
    meta keytestSecond "둘째 테스트 키의 씨앗을 검출한 기록 없음"
  fi
  keytest Install "exam-data/public-key.txt 가 테스트 전용 공개 키(지문 f7e7dc5cfc6ce2a0)예요" prepare_install
  keytest UnlistedFolder "배포용 앱 검사: app-release/selftest-folder/: 검사 목록" prepare_folder
  keytest TestBuildFlag "배포용 앱 검사: Frameworks/: 이 앱에서는 시험용 빌드(build-for-testing)에만 생기는 폴더" prepare_nothing \
    ENABLE_TESTABILITY=YES build-for-testing
else
  for n in Embedded Second UnknownFile Install UnlistedFolder TestBuildFlag; do meta "keytest$n" "확인하지 못함(XcodeGen 2.47.0 필요)"; done
fi
else
  log "1, 19. 빌드 갈래는 앞선 실행의 결과를 가져왔다"
fi

# 21. 출시 준비(기록용): 아직 없는 것.
missing=()
grep -Eq '^SA_EXAM_BASE_URL *= *$' "$IOS_DIR/Config/Shared.xcconfig" && missing+=("받는 주소(Config/Shared.xcconfig 의 SA_EXAM_BASE_URL 이 빈 값)")
[ -f "$REPO/exam-data/public-key.txt" ] || missing+=("진짜 공개 키(exam-data/public-key.txt 없음)")
if grep -Eq '^DEVELOPMENT_TEAM *= *$' "$IOS_DIR/Config/Shared.xcconfig" && ! grep -Eqs '^DEVELOPMENT_TEAM *= *[A-Z0-9]' "$IOS_DIR/Config/Signing.local.xcconfig"; then missing+=("서명 팀(DEVELOPMENT_TEAM 이 빈 값)"); fi
grep -q '번들 ID 는 임시 값이다' "$IOS_DIR/Config/Shared.xcconfig" && missing+=("확정한 번들 ID(지금 $(sed -n 's/^SA_BUNDLE_ID *= *//p' "$IOS_DIR/Config/Shared.xcconfig") 는 임시 값)")
meta releaseMissing "$( [ ${#missing[@]} -gt 0 ] && printf '%s, ' "${missing[@]}" | sed 's/, $//' || echo 없음)"

# ---------------------------------------------------------------- 정적 검사(6, 11)
log "6, 11. 소스 검사"
"${REPORT[@]}" scan "$IOS_DIR" "$REPO" "$OUT/scan.json"

# ---------------------------------------------------------------- 2. 단위 테스트와 화면 테스트 빌드
log "테스트 빌드(Debug)"
# 링커 설정이 모든 테스트 바이너리에 확실히 들어가게 처음부터 다시 만든다.
xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug -destination "platform=iOS Simulator,id=$MAIN" -derivedDataPath "$BUILD" "$TEST_LDFLAGS" clean build-for-testing > "$OUT/build-tests.log" 2>&1 || log "테스트 빌드 실패(로그: $OUT/build-tests.log)"
debug_map_entries=0
for bin in "$BUILD/Build/Products/Debug-iphonesimulator/ScoreAnatomy.app/ScoreAnatomy.debug.dylib" \
           "$BUILD/Build/Products/Debug-iphonesimulator/ScoreAnatomy.app/PlugIns/ScoreAnatomyTests.xctest/ScoreAnatomyTests" \
           "$BUILD/Build/Products/Debug-iphonesimulator/ScoreAnatomyUITests-Runner.app/PlugIns/ScoreAnatomyUITests.xctest/ScoreAnatomyUITests"; do
  [ -f "$bin" ] && debug_map_entries=$((debug_map_entries + $(dsymutil -s "$bin" 2>/dev/null | grep -c N_OSO)))
done
meta testDebugMapEntries "$debug_map_entries"
[ "$debug_map_entries" = 0 ] || log "경고: 테스트 바이너리에 디버그 맵 항목이 $debug_map_entries 개 남아 있다(실패하면 멈출 수 있다)"
"${REPORT[@]}" app "$BUILD/Build/Products/Debug-iphonesimulator/ScoreAnatomy.app" "$IOS_DIR/ScoreAnatomy/Web/manifest.json" debug "$OUT/app-debug.json"
log "2. 단위 테스트"
run_unit unit "$MAIN" iphone17
if [ -n "$I18" ]; then run_unit unit18 "$I18" iphone16; fi


# 13. 어두운 화면 캡처: 이 맥의 시뮬레이터에서는 시스템 밝기 바꾸기(simctl ui appearance)가 앱에 닿지 않아서,
# 캡처 테스트가 DEBUG 실행 인자(-SAAppearance dark)로 앱의 밝기를 정한다.
dark_capture() {
  local label=$1 udid=$2 device=$3
  UI_THEME=dark run_ui "$label" "$udid" "$device" ScoreAnatomyUITests/CaptureTests
}

# 7. 켜 둔 채 글자 크기를 바꾸면 fontScale 로 알리는지(시뮬레이터의 글자 크기를 이 스크립트가 바꾼다).
live_font() {
  want live || { log "7. 켜 둔 채 글자 크기 바꾸기(live)는 앞선 실행의 결과를 가져왔다"; return 0; }
  log "7. 켜 둔 채 글자 크기 바꾸기"
  local LIVE="$OUT/runs/live" LIVE_PID
  mkdir -p "$LIVE"
  TEST_RUNNER_SA_OUT="$LIVE" TEST_RUNNER_SA_DEVICE=iphone17 TEST_RUNNER_SA_LIVE_FONT=1 xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Debug \
    -destination "platform=iOS Simulator,id=$MAIN" -parallel-testing-enabled NO -derivedDataPath "$BUILD" -resultBundlePath "$OUT/live.xcresult" \
    -only-testing:ScoreAnatomyUITests/FontScaleUITests/testLiveChangeIsSentToWeb "${TEST_TIME[@]}" test-without-building > "$OUT/live.log" 2>&1 &
  LIVE_PID=$!
  for _ in $(seq 1 360); do [ -f "$LIVE/live-font-ready" ] && break; sleep 0.5; done
  if [ -f "$LIVE/live-font-ready" ]; then
    xcrun simctl ui "$MAIN" content_size accessibility-medium
    sleep 0.5
    touch "$LIVE/live-font-changed"
  fi
  wait $LIVE_PID
  xcrun simctl ui "$MAIN" content_size large >/dev/null 2>&1 || true
  "${REPORT[@]}" xcresult "$OUT/live.xcresult" "$OUT/ui-live.json" iphone17
}

# 주 기기(iPhone 17): 주 묶음(받은 목록), 어두운 화면 캡처, 켜 둔 채 글자 크기 바꾸기.
lane_main() {
  run_ui main "$MAIN" iphone17 "$@"
  dark_capture main-dark "$MAIN" iphone17
  live_font
}
# 8. iPhone SE 3세대, 9. iPad
lane_small() {
  if [ -n "$SE" ]; then
    run_ui se "$SE" iphonese ScoreAnatomyUITests/FlowTests ScoreAnatomyUITests/SmallScreenTests ScoreAnatomyUITests/CaptureTests \
      ScoreAnatomyUITests/WebFixScreenTests/testKeypadPanelReachesScreenBottom
    dark_capture se-dark "$SE" iphonese
    # 동시 실행에서는 다 쓴 기기를 바로 끈다(다른 갈래의 짐을 덜려고). 차례 실행은 예전처럼 끝까지 켜 둔다.
    [ "$PARALLEL" = 1 ] && { xcrun simctl shutdown "$SE" >/dev/null 2>&1 || true; }
  fi
  if [ -n "$IPAD" ]; then
    run_ui ipad "$IPAD" ipad ScoreAnatomyUITests/StartScreenTests
    [ "$PARALLEL" = 1 ] && { xcrun simctl shutdown "$IPAD" >/dev/null 2>&1 || true; }
  fi
}
# 10. 최소 버전(iOS 18): 받은 목록
lane_ios18() {
  if [ -n "$I18" ]; then
    run_ui ios18 "$I18" ios18 "$@"
  fi
}

if [ "$PARALLEL" = 1 ]; then
  # 갈래 둘을 동시에 돌린다. 주 갈래는 처음 켠 시험 서버를, 둘째 갈래는 따로 켠 서버를 쓴다(받기 테스트가 서버 전체 요청 기록을 본다).
  # 갈래마다 TEST_RUNNER_SA_OUT 과 결과 묶음 이름이 달라서 결과 파일이 겹치지 않는다.
  start_exam_server second
  URL_second=$STARTED_URL
  if [ -n "$URL_second" ]; then
    meta examServerSecond "켜짐(127.0.0.1)"
  else
    meta examServerSecond "켜지 못함"
    log "시험 서버(second)를 켜지 못했다(그 갈래의 받기 테스트가 실패로 남는다)"
  fi
  meta verifyMode "동시(갈래 둘: iPhone 17 의 main, main-dark, live / iPhone SE 3세대 se, se-dark, iPad ipad, iOS 18 ios18 차례로. 그 뒤 박자, 빠른 누름, 글자 크기, 다리의 main-timing 과 빠른 누름의 ios18-timing, 누름 측정, Release 를 하나씩)"
  log "동시 실행 시작(둘째 갈래 시험 서버: ${URL_second:-없음})"
  (lane_main "${MAIN_REST[@]}") &
  LANE_PIDS="$LANE_PIDS $!"
  (use_exam_server "$URL_second"; lane_small; lane_ios18 "${IOS18_REST[@]}") &
  LANE_PIDS="$LANE_PIDS $!"
  for pid in $LANE_PIDS; do wait "$pid"; done
  LANE_PIDS=""
  log "동시 실행 끝. 박자, 빠른 누름, 글자 크기, 다리 테스트를 하나씩 돌린다"
  run_ui main-timing "$MAIN" iphone17 "${MAIN_TIMING[@]}"
  if [ -n "$I18" ]; then run_ui ios18-timing "$I18" ios18 "${IOS18_TIMING[@]}"; fi
else
  meta verifyMode "차례(시뮬레이터 하나씩)"
  lane_main "${MAIN_ALL[@]}"
  lane_small
  lane_ios18 "${IOS18_ALL[@]}"
fi

# ---------------------------------------------------------------- 22. 3-2 되풀이 재기(누름 측정은 동시 실행이 끝난 뒤 혼자 돈다)
gesture_stop=0
run_held() {
  local label=$1
  TEST_RUNNER_SA_STOP_ON_OVER=1 run_ui "$@" ScoreAnatomyUITests/HeldDoubleTapTests
  if ! "${REPORT[@]}" held-stop "$OUT/runs/$label"; then
    gesture_stop=1
    meta gestureStop "$label"
    log "$label 이후 제스처 중단. 현재까지의 자료로 문서를 쓴다"
  fi
}
if [ -n "$I18" ]; then
  # 22. 누르는 동안 온 dblclick과 최고 배율을 iOS 18.4에서 되풀이해 잰다.
  run_held held18 "$I18" iphone16
fi
# 22. 같은 되풀이를 iOS 26.4 에서도 잰다(나빠진 것이 없는지).
if [ "$gesture_stop" = 0 ]; then run_held held26 "$MAIN" iphone17; fi

# 22. 지시서 5의 3-1만 실행한다. 초과 파일은 XCTest가 원자적으로 남기고 다음 회차 전에 중단한다.
# 이어서 원본을 재검산한 뒤 다음 기기로 넘어간다. 확대는 나머지 회차와 기기에서도 계속 잰다.
run_first034() {
  local label=$1 device=$2 model=$3 runtime=$4 reuse_id=$5 udid=$5
  local version=${runtime#* }
  if ! want "$label"; then
    log "$label 은 앞선 실행의 결과를 가져왔다"
    "${REPORT[@]}" first034 "$OUT" "$label" "$device" "$version"
    return
  fi
  local -a TEST_TIME=(-test-timeouts-enabled YES -default-test-execution-time-allowance 3600 -maximum-test-execution-time-allowance 3600)
  if [ -z "$udid" ] && [ -n "$runtime" ]; then
    udid=$(create_sim "$PREFIX-$label" "com.apple.CoreSimulator.SimDeviceType.$model" "${runtime%% *}")
  fi
  if [ -n "$udid" ]; then
    TEST_RUNNER_SA_ZOOM_034=1 run_ui "$label" "$udid" "$device" ScoreAnatomyUITests/ZoomDiagnosticsTests/testWeb034FirstGestures
    if [ "$udid" != "$reuse_id" ]; then xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true; fi
  else
    log "$label 측정에 필요한 $model iOS $version 시뮬레이터 없음"
  fi
  "${REPORT[@]}" first034 "$OUT" "$label" "$device" "$version"
}
# 첫 누름 재측정(first034 셋, 약 28분)은 필요할 때만 돈다(ios/scripts/verify_first034.py). SA_FIRST034=1 이면 늘, 0 이면 늘 건너뛴다.
# 그 밖에는 HEAD 에 커밋된 결과 문서의 커밋(전체 통과, first034 를 실제로 돌림)부터 관련 파일이 하나도 바뀌지 않았을 때만 건너뛴다.
# 모르면 돈다. 건너뛰면 22번에 건너뜀과 까닭, 기준 커밋을 적는다(손으로 건너뛰면 22번은 확인하지 못함).
FIRST034_RUN=1
if ! want first034-16-18 || ! want first034-16-26 || ! want first034-17-26; then
  # 다시 돌리기에서 앞선 실행의 first034 결과를 하나라도 가져왔으면 나머지도 돌린다(건너뛴 것과 섞지 않는다).
  meta first034Mode run
  meta first034Reason "다시 돌리기에서 앞선 실행의 first034 결과를 이어 씀"
elif [ -n "$RERUN_FROM" ] && [ -s "$OUT/rerun-first034-force.txt" ]; then
  # 다시 돌리기에서 앞선 실행(같은 커밋)이 first034 를 돌려 실패했으면 건너뛰기 판단 없이 늘 돌린다(본 실패를 건너뜀으로 덮지 않는다).
  meta first034Mode run
  meta first034Reason "다시 돌리기에서 앞선 실행의 first034 실패($(tr '\n' ' ' < "$OUT/rerun-first034-force.txt" | sed 's/ *$//'))를 다시 돌림"
  log "22. 첫 누름 재측정(first034)을 돌린다: 앞선 실행에서 실패한 갈래가 있어 건너뛰지 않는다"
else
  decision=$(python3 -B "$IOS_DIR/scripts/verify_first034.py" decide "$REPO" "$XCODE_VERSION" "$XCODE_BUILD" "${LATEST#* }" "${IOS18#* }" 2>"$OUT/first034-decide.err") || decision=""
  first034_mode=$(printf '%s\n' "$decision" | sed -n 1p)
  meta first034Mode "${first034_mode:-run}"
  meta first034Reason "$(printf '%s\n' "$decision" | sed -n 2p)"
  meta first034Base "$(printf '%s\n' "$decision" | sed -n 3p)"
  if [ "$first034_mode" = skip ]; then
    FIRST034_RUN=0
    log "22. 첫 누름 재측정(first034)을 건너뛴다: $(printf '%s\n' "$decision" | sed -n 2p)"
  else
    log "22. 첫 누름 재측정(first034)을 돌린다: $(printf '%s\n' "$decision" | sed -n 2p)"
  fi
fi
for label in first034-16-18 first034-16-26 first034-17-26; do
  [ "$gesture_stop" = 0 ] || break
  [ "$FIRST034_RUN" = 1 ] || break
  case "$label" in
    first034-16-18) run_first034 "$label" iphone16 iPhone-16 "$IOS18" "$I18" ;;
    first034-16-26) run_first034 "$label" iphone16 iPhone-16 "$LATEST" "" ;;
    first034-17-26) run_first034 "$label" iphone17 iPhone-17 "$LATEST" "$MAIN" ;;
  esac
  case $? in
    0) ;;
    *) gesture_stop=1; meta gestureStop "$label"; log "$label 이후 제스처 중단. 원본 중단 판정을 문서에 남긴다"; break ;;
  esac
done

# ---------------------------------------------------------------- 추가: Release 구성으로 켜기
# 1번의 Release 앱 검사를 마친 뒤에 한다. 화면 테스트를 붙이려고 이 빌드에만 ENABLE_TESTABILITY 를 켠다(코드는 같다).
# 시험용 빌드라서 Xcode 가 앱에 XCTest 프레임워크와 단위 테스트 꾸러미를 넣는다. 배포용 앱 검사에 그것을 SA_KEY_SCAN_TEST_BUILD=YES 로
# 알린다(그 이름들만 안을 읽지 않고 건너뛴다. docs/ios_결정기록.md 5장). 알리지 않으면 검사가 이 빌드를 실패시킨다(19번 TestBuildFlag).
if [ "$gesture_stop" = 0 ] && want release; then
  # 다시 돌리기에서 main(Debug 모양을 찍는 갈래)을 가져왔으면, Release 모양과 견줄 Debug 모양을 바로 앞에서 새로 찍는다
  # (두 모양을 다른 날 찍으면 기록 화면의 날짜가 달라진다. 15번은 look-debug 의 LookTests 로 판정한다).
  if ! want main; then
    rm -rf "$OUT/look"
    run_ui look-debug "$MAIN" iphone17 ScoreAnatomyUITests/LookTests
  fi
  log "Release 구성으로 켜기"
  xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -destination "platform=iOS Simulator,id=$MAIN" -derivedDataPath "$BUILD" \
    "$TEST_LDFLAGS" ENABLE_TESTABILITY=YES SA_KEY_SCAN_TEST_BUILD=YES build-for-testing > "$OUT/build-release-tests.log" 2>&1 || log "Release 테스트 빌드 실패(로그: $OUT/build-release-tests.log)"
  meta releaseTestKeyScan "$(grep -h '테스트 키 검사: 배포용 앱의 파일' "$OUT/build-release-tests.log" | tail -1 | sed 's/^ *//')"
  mkdir -p "$OUT/runs/release" "$OUT/runs/release-look"
  # 15. 배포용 묶음의 모양(작업 지시서 3-2의 3-3): Release 앱은 기록 위치를 바꾸는 장치가 없어 앱 저장 공간을 쓴다. 앞 실행의
  # 기록이 남지 않게 앱을 지운 뒤(xcodebuild 가 다시 깐다) Debug 와 같은 새 상태에서 시작한다. Debug 쪽은 위의 주 기기 실행이 찍었다.
  APP_ID=$(/usr/libexec/PlistBuddy -c 'Print CFBundleIdentifier' "$BUILD/Build/Products/Release-iphonesimulator/ScoreAnatomy.app/Info.plist" 2>/dev/null || echo "")
  [ -n "$APP_ID" ] && xcrun simctl uninstall "$MAIN" "$APP_ID" >/dev/null 2>&1
  log "15. Release 모양 비교(LookTests)"
  env "${EXAM_ENV[@]}" TEST_RUNNER_SA_OUT="$OUT/runs/release-look" TEST_RUNNER_SA_DEVICE=iphone17 TEST_RUNNER_SA_CONFIG=Release TEST_RUNNER_SA_LOOK="$OUT/look" xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release \
    -destination "platform=iOS Simulator,id=$MAIN" -parallel-testing-enabled NO -derivedDataPath "$BUILD" -resultBundlePath "$OUT/release-look.xcresult" \
    -only-testing:ScoreAnatomyUITests/LookTests "${TEST_TIME[@]}" test-without-building > "$OUT/release-look.log" 2>&1
  "${REPORT[@]}" xcresult "$OUT/release-look.xcresult" "$OUT/ui-release-look.json" iphone17
  env "${EXAM_ENV[@]}" TEST_RUNNER_SA_OUT="$OUT/runs/release" TEST_RUNNER_SA_DEVICE=iphone17 TEST_RUNNER_SA_CONFIG=Release xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release \
    -destination "platform=iOS Simulator,id=$MAIN" -parallel-testing-enabled NO -derivedDataPath "$BUILD" -resultBundlePath "$OUT/release.xcresult" \
    -only-testing:ScoreAnatomyUITests/ReleaseSmokeTests "${TEST_TIME[@]}" test-without-building > "$OUT/release.log" 2>&1
  "${REPORT[@]}" xcresult "$OUT/release.xcresult" "$OUT/ui-release.json" iphone17
elif ! want release; then
  log "Release 화면 테스트(release)는 앞선 실행의 결과를 가져왔다"
fi

# ---------------------------------------------------------------- 13. 캡처 모으기
rm -rf "$OUT/screens"
mkdir -p "$OUT/screens"
for pair in "main:iphone17:light" "main-dark:iphone17:dark" "se:iphonese:light" "se-dark:iphonese:dark"; do
  run=${pair%%:*}; rest=${pair#*:}; device=${rest%%:*}; theme=${rest#*:}
  if [ -d "$OUT/runs/$run/screens/$device/$theme" ]; then
    mkdir -p "$OUT/screens/$device/$theme"
    cp "$OUT/runs/$run/screens/$device/$theme"/*.png "$OUT/screens/$device/$theme/" 2>/dev/null || true
  fi
done
rm -rf "$REPO/$CAPTURE_REL"
"${REPORT[@]}" captures "$OUT/screens" "$REPO/$CAPTURE_REL" "$OUT/captures.json"
# 목록(9화면 x 2테마 x 2기기) 밖의 캡처는 참고용으로 extra 에 기기와 테마를 붙여 모은다.
"${REPORT[@]}" extras "$OUT/runs" "$REPO/$CAPTURE_REL/extra" > "$OUT/extras.json"
# 15. Release 와 Debug 의 같은 화면(iPhone 17, 밝은 화면).
for config in Debug Release; do
  lower=$(echo "$config" | tr 'A-Z' 'a-z')
  mkdir -p "$REPO/$CAPTURE_REL/release/$lower"
  cp "$OUT/look/$config"/*.png "$REPO/$CAPTURE_REL/release/$lower/" 2>/dev/null || true
done

# 22. 3-2 되풀이 재기의 이벤트 기록(사라진 경우, 채운 경우, 세 번 누름)을 docs 아래 글자 파일로.
# 이번 실행의 폴더(결과 폴더와 같은 이름)에만 쓴다. 앞선 실행의 폴더와 개발 중에 남긴 기록(docs/ios_누름기록/개발용-*)은 그대로 둔다.
mkdir -p "$REPO/$HELD_REL"
for run in held18 held26 main main-timing ios18 ios18-timing; do
  cp "$OUT/runs/$run/held"/*.txt "$REPO/$HELD_REL/" 2>/dev/null || true
  if [ -f "$OUT/runs/$run/input-over.json" ]; then
    cp "$OUT/runs/$run/input-over.json" "$REPO/$HELD_REL/$run-input-over.json" || exit 2
  fi
done

for label in first034-16-18 first034-16-26 first034-17-26; do
  if [ -d "$OUT/runs/$label/zoom034" ]; then
    cp -R "$OUT/runs/$label/zoom034" "$REPO/$HELD_REL/$label" || exit 2
  fi
done

# ---------------------------------------------------------------- 문서
meta finishedAt "$(date '+%Y-%m-%d %H:%M:%S')"
meta dirtyAtEnd "$(dirty_state)"
log "docs/ios_검증결과.md 쓰기"
"${REPORT[@]}" render "$OUT" "$REPO/docs/ios_검증결과.md"
status=$?
log "끝(실패 항목이 있으면 종료 코드 1): $status"
exit $status
