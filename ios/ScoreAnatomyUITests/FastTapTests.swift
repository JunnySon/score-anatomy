import XCTest

/// 결정기록 7.6(작업 지시서 3-2의 3-4): 웹에서 고친 빠진 누름 채우기를 아이폰 웹뷰에서 확인한다.
///
/// - 아주 빠른 두 번 누름은 XCUITest 의 doubleTap 이다(손을 떼고 0ms 만에 다시 누른다. 누름 시작 사이 66ms 안팎).
/// - 간격을 둔 두 번 누름은 TouchSynth 로 누름을 따로 보낸다. 이 Xcode 에서는 누름 시작 사이를 0.28초쯤보다 짧게 만들 수
///   없어서(TouchSynth 의 설명), 0.1초와 0.2초는 만들지 못하고 실제로 낸 간격을 웹이 받은 이벤트로 재서 적는다.
/// - 경우마다 웹이 받은 이벤트 열(-SAEventLog)을 판정보다 먼저 metrics.jsonl 에 kind "fasttap" 으로 남긴다(실패해도 남게,
///   verify.sh 가 문서에 옮긴다).
/// - 기대 결과는 웹 e2e(e2e/fill.spec.ts)의 "진짜 click 이 다 온 경우"의 끝 상태와 같다.
@MainActor
final class FastTapTests: XCTestCase {
    override nonisolated func setUp() {
        super.setUp()
        continueAfterFailure = false
    }

    /// 기록을 넣고 화면을 연 뒤, 그때까지의 이벤트 기록을 비운다.
    private func start(_ name: String, answers: [Int: Int], marks: [Int: String] = [:], gradedAt: String? = nil, path: String, route: String) -> AppHandle {
        let handle = AppHandle(name: name)
        handle.seedSession(answers: answers, marks: marks, gradedAt: gradedAt)
        handle.launch(extra: ["-SAEventLog"])
        handle.open(path, route: route)
        _ = handle.takeEvents()
        return handle
    }

    private func record(_ name: String, _ events: TapEvents, result: String, extra: [String: Any] = [:]) {
        var row: [String: Any] = ["kind": "fasttap", "case": name, "device": TestEnv.deviceTag, "os": UIDevice.current.systemVersion, "result": result]
        row.merge(events.summary) { a, _ in a }
        row.merge(extra) { _, b in b }
        recordMetric(row)
    }

    private func answers(_ upTo: Int) -> [Int: Int] { ExampleA.answers.filter { $0.key <= upTo } }

    private func sortedAnswers(_ handle: AppHandle) -> String {
        handle.answerMap().sorted { $0.key < $1.key }.map { "\($0.key):\($0.value)" }.joined(separator: " ")
    }

    /// 기록 파일이 조건을 만족할 때까지 기다린 결과(판정은 부르는 쪽이 한다).
    private func stored(_ handle: AppHandle, _ condition: @escaping () -> Bool) -> Bool {
        handle.waitForStore { _ in condition() }
    }

    // MARK: 1. 아주 빠른 두 번 누름(doubleTap)

    func testDoubleTapMarkCellBecomesGuess() throws {
        let handle = start("fast-marks", answers: ExampleA.answers, path: "/marks", route: "/marks")
        let cell = handle.markCell(3)
        XCTAssertTrue(cell.waitForExistence(timeout: 5))
        XCTAssertTrue(cell.label.hasSuffix("표시 없음"), cell.label)
        cell.doubleTap()
        let became = handle.waitLabel(cell, contains: "찍음")
        Thread.sleep(forTimeInterval: 0.8)
        let events = handle.takeEvents()
        let saved = stored(handle) { handle.storedMarks() == ["3": "guess"] }
        record("표시 칸(5지선다)", events, result: cell.label)
        XCTAssertTrue(became, "아주 빠르게 두 번 누르면 찍음이 된다: \(cell.label), \(events.sequence)")
        XCTAssertEqual(handle.markedCells(), ["3": "guess"], "3번만 찍음")
        XCTAssertEqual(handle.noticeCount(), 0, "버린 누름 알림이 없다")
        XCTAssertTrue(saved, "기록에도 3번 찍음 하나만: \(handle.storedMarks())")
    }

    func testDoubleTapAnswerKeyFillsTwoItemsInSameGroup() throws {
        let handle = start("fast-key-group", answers: [:], path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(1).waitForExistence(timeout: 5), "1번부터")
        handle.key("3").doubleTap()
        let moved = handle.nowNumber(3).waitForExistence(timeout: 3)
        Thread.sleep(forTimeInterval: 0.8)
        let events = handle.takeEvents()
        let saved = stored(handle) { handle.answerMap() == [1: 3, 2: 3] }
        record("답 키(같은 묶음의 이어진 빈 두 문항)", events, result: "지금 칸 3번 \(moved), 답 \(sortedAnswers(handle))")
        XCTAssertTrue(moved, "지금 칸이 3번: \(events.sequence)")
        XCTAssertTrue(saved, "1번과 2번에 3: \(sortedAnswers(handle))")
        XCTAssertEqual(handle.noticeCount(), 0)
    }

    func testDoubleTapAnswerKeyCrossesToNextGroup() throws {
        let handle = start("fast-key-next", answers: answers(4), path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(5).waitForExistence(timeout: 5), "5번부터(5번은 첫 묶음의 끝)")
        handle.key("2").doubleTap()
        let moved = handle.nowNumber(7).waitForExistence(timeout: 3)
        Thread.sleep(forTimeInterval: 0.8)
        let events = handle.takeEvents()
        let saved = stored(handle) { let a = handle.answerMap(); return a[5] == 2 && a[6] == 2 && a.count == 6 }
        record("답 키(다음 문항이 다음 묶음)", events, result: "지금 칸 7번 \(moved), 5번 \(handle.answerMap()[5] ?? -1), 6번 \(handle.answerMap()[6] ?? -1)")
        XCTAssertTrue(moved, "지금 칸이 7번: \(events.sequence)")
        XCTAssertTrue(saved, "5번과 6번에 2: \(sortedAnswers(handle))")
    }

    func testDoubleTapAnswerKeyOnLastItemGoesToReviewWithoutPressing() throws {
        var seed = ExampleA.answers
        seed[21] = nil
        let handle = start("fast-key-last", answers: seed, path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(21).waitForExistence(timeout: 5), "남은 빈칸은 21번 하나")
        handle.key("4").doubleTap()
        Thread.sleep(forTimeInterval: 0.9)
        let events = handle.takeEvents()
        let notices = handle.noticeCount()
        let saved = stored(handle) { handle.answerMap()[21] == 4 }
        record("답 키(마지막 문항)", events, result: "화면 \(handle.route() ?? "?"), 열린 시트 \(handle.modalCount()), 21번 \(handle.answerMap()[21] ?? -1), 알림 \(notices)")
        XCTAssertEqual(handle.route(), "/review", "입력 확인으로 넘어가 머문다(넘어간 화면의 버튼이 눌리지 않았다): \(events.sequence)")
        XCTAssertEqual(handle.modalCount(), 0, "입력 확인의 칸이 눌려 시트가 열리지 않았다")
        XCTAssertTrue(saved, "21번에 4")
        // 진짜 click 둘이 다 온 경우처럼 둘째 click 은 바뀐 화면에서 보호가 버리고 알림을 하나 띄운다(웹 결정기록 7.1).
        XCTAssertEqual(notices, 1, "버린 누름 알림이 하나")
    }

    func testDoubleTapShortAnswerDigitEntersTwoDigits() throws {
        let handle = start("fast-short", answers: answers(21), path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(22).waitForExistence(timeout: 5), "22번(단답형)")
        handle.key("7").doubleTap()
        Thread.sleep(forTimeInterval: 0.8)
        let events = handle.takeEvents()
        // 넣는 중인 답의 숫자만(낭독용 안내 글 "넣은 답" 은 빼고) 읽는다.
        let digits = handle.domText("[data-testid=entry] .num") ?? ""
        record("단답형 숫자 키", events, result: "넣는 중인 답 \(digits)")
        XCTAssertEqual(digits, "77", "두 자리 77 이 들어간다(더 들어가지 않는다): \(events.sequence)")
    }

    func testDoubleTapGradeButtonGradesOnce() throws {
        let handle = start("fast-grade", answers: ExampleA.answers, path: "/marks", route: "/marks")
        let grade = handle.button("없어요, 채점하기")
        handle.reveal(grade)
        XCTAssertTrue(grade.waitForExistence(timeout: 5))
        Thread.sleep(forTimeInterval: 0.6)
        _ = handle.takeEvents()
        grade.doubleTap()
        handle.waitForRoute("/score")
        Thread.sleep(forTimeInterval: 0.9)
        let events = handle.takeEvents()
        let notices = handle.noticeCount()
        let graded = handle.waitForStore { (($0["sessions"] as? [[String: Any]])?.first?["gradedAt"] as? String) != nil }
        record("채점 버튼", events, result: "화면 \(handle.route() ?? "?"), 알림 \(notices)")
        XCTAssertEqual(handle.route(), "/score", "점수 화면에 머문다(넘어간 화면의 요소가 눌리지 않았다): \(events.sequence)")
        XCTAssertTrue(graded, "채점했다")
        XCTAssertEqual(handle.modalCount(), 0)
        XCTAssertEqual(notices, 1, "둘째 click 은 바뀐 화면에서 보호가 버리고 알림을 하나 띄운다")
    }

    func testDoubleTapSheetOpenAndCloseButtons() throws {
        let handle = start("fast-sheet", answers: ExampleA.answers, path: "/review", route: "/review")
        let cell = handle.reviewCell(2)
        XCTAssertTrue(cell.waitForExistence(timeout: 5), "입력 확인의 2번 칸")
        cell.doubleTap()
        Thread.sleep(forTimeInterval: 0.8)
        let openEvents = handle.takeEvents()
        let opened = handle.modalCount()
        record("바텀시트를 여는 버튼(입력 확인의 칸)", openEvents, result: "열린 시트 \(opened), 알림 \(handle.noticeCount())")
        XCTAssertEqual(opened, 1, "시트가 열려 있다(둘째 누름이 시트를 닫지 않았다): \(openEvents.sequence)")

        let close = handle.web.buttons.matching(handle.exact("닫기")).firstMatch
        XCTAssertTrue(close.waitForExistence(timeout: 5), "시트의 닫기 버튼")
        Thread.sleep(forTimeInterval: 0.6)
        close.doubleTap()
        Thread.sleep(forTimeInterval: 0.8)
        let closeEvents = handle.takeEvents()
        let left = handle.modalCount()
        record("바텀시트를 닫는 버튼", closeEvents, result: "열린 시트 \(left), 화면 \(handle.route() ?? "?")")
        XCTAssertEqual(left, 0, "시트가 닫히고 다시 열리지 않았다: \(closeEvents.sequence)")
        XCTAssertEqual(handle.route(), "/review")
    }

    func testTripleTapMarkCellReturnsToNone() throws {
        let handle = start("fast-triple", answers: ExampleA.answers, path: "/marks", route: "/marks")
        let cell = handle.markCell(3)
        XCTAssertTrue(cell.waitForExistence(timeout: 5))
        TapTimeline.clearLogs(handle)
        cell.tap(withNumberOfTaps: 3, numberOfTouches: 1)
        Thread.sleep(forTimeInterval: 0.9)
        let (raw, trace) = TapTimeline.takeLogs(handle)
        let events = TapEvents(raw)
        // 판정보다 먼저 시각과 웹 판단이 든 기록을 남긴다(결정기록 7.8 의 세 번 누름 건, iOS 18.4 에서 끝 상태가 갈린 적이 있다).
        let end = "3번 칸 data-mark \(handle.markOf(3) ?? "?"), 버린 누름 알림 \(handle.noticeCount())"
        TapTimeline.write(TapTimeline.classify(index: 1, events: raw, trace: trace, endState: end),
                          title: "빠른 누름 테스트의 표시 칸 세 번 빠르게(앱을 켜고 표시 화면을 연 뒤 첫 누름)", name: "fasttap-triple")
        record("세 번 빠르게 누름(표시 칸)", events, result: cell.label)
        // 끝 상태(표시 없음)는 누르기 전과 같아서, 누름 셋이 실제로 처리됐는지(손가락 click 과 채운 click 이 모두 셋)도 본다.
        XCTAssertEqual(events.count("touchend"), 3, "손뗌 셋이 웹에 왔다: \(events.sequence)")
        XCTAssertEqual(events.realClicks.count + events.madeClicks.count, 3, "click 셋이 처리됐다(손가락 click 과 채운 click): \(events.sequence)")
        XCTAssertEqual(handle.markOf(3), "none", "세 번 누르면 표시 없음으로 돌아온다: \(cell.label)")
        XCTAssertEqual(handle.markedCells(), [:])
    }

    func testTapThenFastDoubleTapWithinASecondFillsThreeItems() throws {
        let handle = start("fast-one-then-two", answers: [:], path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(1).waitForExistence(timeout: 5))
        let key = handle.key("3")
        try TouchSynth.tap(at: center(key))
        Thread.sleep(forTimeInterval: 0.3)
        key.doubleTap()
        let moved = handle.nowNumber(4).waitForExistence(timeout: 3)
        Thread.sleep(forTimeInterval: 0.8)
        let events = handle.takeEvents()
        let saved = stored(handle) { handle.answerMap() == [1: 3, 2: 3, 3: 3] }
        record("한 번 누른 뒤 1초 안에 아주 빠르게 두 번(같은 답 키)", events, result: "답 \(sortedAnswers(handle))")
        XCTAssertTrue(moved, "지금 칸이 4번: \(events.sequence)")
        XCTAssertTrue(saved, "세 문항에 3: \(sortedAnswers(handle))")
    }

    func testNeighborKeysInQuickSuccessionEnterOnceEach() throws {
        let handle = start("fast-neighbors", answers: [:], path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(1).waitForExistence(timeout: 5))
        // 키마다 기록을 따로 보낸다(누름 시작 사이 0.28~0.30초). 한 기록에 넣으면 누름 사이 틈이 0ms 라 WebKit 이 첫 click 하나만 만들었다.
        let p3 = center(handle.key("3")), p4 = center(handle.key("4")), p5 = center(handle.key("5"))
        try TouchSynth.tap(at: p3)
        try TouchSynth.tap(at: p4)
        try TouchSynth.tap(at: p5)
        Thread.sleep(forTimeInterval: 1.0)
        let events = handle.takeEvents()
        let saved = stored(handle) { handle.answerMap() == [1: 3, 2: 4, 3: 5] }
        record("옆 키를 빠르게 이어 누름(3, 4, 5)", events, result: "답 \(sortedAnswers(handle))")
        XCTAssertTrue(handle.nowNumber(4).waitForExistence(timeout: 3), "지금 칸이 4번: \(events.sequence)")
        XCTAssertTrue(saved, "3, 4, 5 가 한 번씩: \(sortedAnswers(handle))")
        XCTAssertEqual(events.madeClicks, [], "채우지 않는다")
    }

    /// 채우지 않아야 하는 누름: 앞 누름 뒤에 곧 짧게 누른다. 앞 누름이 빠진 누름으로 세어지면 click 하나가 더 들어간다.
    /// 뒤 누름은 기록을 따로 보내서 손뗌에서 0.2초 남짓 뒤에 온다(한 기록에 넣으면 틈이 0ms 라 WebKit 이 click 을 만들지 않았다).
    /// 웹의 거름 규칙(길게 누름, 끌기)까지 가려면 앞 누름의 click 이 빠지고 뒤 누름의 click 이 detail 2 이상이어야 한다. 이
    /// 시뮬레이터에서 그런 일이 생겼는지(fillPathExercised)를 함께 남긴다. 생기지 않으면 끝 상태(채운 누름 없음, 들어간 답이
    /// 손가락 click 수와 같음)만 확인한 것이다.
    private func assertNoFillAfter(_ name: String, first: TouchSynth.Stroke, file: StaticString = #filePath, line: UInt = #line) throws {
        let handle = start("nofill-\(name)", answers: [:], path: "/input?input=keypad", route: "/input")
        XCTAssertTrue(handle.nowNumber(1).waitForExistence(timeout: 5), file: file, line: line)
        let key = center(handle.key("1"))
        var stroke = first
        stroke.point = key
        stroke.moves = first.moves.map { (CGPoint(x: key.x + $0.0.x, y: key.y + $0.0.y), $0.1) }
        try TouchSynth.burst([stroke])
        try TouchSynth.tap(at: key)
        Thread.sleep(forTimeInterval: 0.9)
        let events = handle.takeEvents()
        let entered = handle.answerMap().count
        // 앞 누름이 click 을 내지 않았고 뒤 누름의 click 이 detail 2 이상이면 채우기 판단(거름)까지 간 것이다.
        let clicksAfterFirst = events.raw.split { ($0["type"] as? String) == "touchend" }
        let firstHadClick = clicksAfterFirst.count > 1 && clicksAfterFirst[1].contains { ($0["type"] as? String) == "click" && ($0["trusted"] as? Bool) == true }
        let exercised = !firstHadClick && events.realClicks.contains { $0 >= 2 }
        record(name, events, result: "답 \(sortedAnswers(handle))", extra: ["fillPathExercised": exercised])
        XCTAssertEqual(events.madeClicks, [], "\(name): 채우지 않는다(\(events.sequence))", file: file, line: line)
        XCTAssertEqual(entered, events.realClicks.filter { $0 > 0 }.count, "\(name): 들어간 답의 수가 손가락에서 온 click 의 수와 같다", file: file, line: line)
    }

    func testLongPressThenTapIsNotFilled() throws {
        try assertNoFillAfter("길게 누른 뒤 곧 다시 누름", first: .init(.zero, hold: 0.7))
    }

    func testDragReleasedInPlaceThenTapIsNotFilled() throws {
        // 누른 채 위로 40pt 밀었다가 제자리로 돌아와 뗀다(16px 넘게 움직인 누름은 세지 않는다).
        try assertNoFillAfter("끌다가 제자리에서 뗀 뒤 다시 누름", first: .init(.zero, hold: 0.3, moves: [(CGPoint(x: 0, y: -40), 0.1), (CGPoint(x: 0, y: 0), 0.2)]))
    }

    // MARK: 6. 채점한 기록의 표시 화면에서 처음 바꾸는 표시(결정기록 7.7)

    /// 표시 없이 채점한 뒤 "입력 고치기"로 돌아와 표시 화면을 다시 연다(웹 e2e/rhythm.spec.ts 와 같은 길).
    private func openGradedMarks(_ name: String) -> AppHandle {
        let handle = start(name, answers: ExampleA.answers, path: "/marks", route: "/marks")
        let grade = handle.button("없어요, 채점하기")
        handle.reveal(grade)
        grade.tap()
        handle.waitForRoute("/score")
        let fix = handle.button("입력 고치기")
        handle.reveal(fix, label: "입력 고치기")
        XCTAssertTrue(fix.waitForExistence(timeout: 5), "점수 화면의 입력 고치기")
        fix.tap()
        handle.waitForRoute("/review")
        let next = handle.button("맞아요, 다음으로")
        handle.reveal(next)
        next.tap()
        handle.waitForRoute("/marks")
        Thread.sleep(forTimeInterval: 0.7)
        return handle
    }

    private func cellFrames(_ handle: AppHandle) -> [String] {
        (1...21).map { no in
            let f = handle.markCell(no).frame
            return "\(no) \(Int(f.minX)) \(Int(f.minY)) \(Int(f.width)) \(Int(f.height))"
        }
    }

    private func gradedFirstMark(_ name: String, cell no: Int, tapTwice: (CGPoint) throws -> Void) throws {
        let handle = openGradedMarks(name)
        XCTAssertFalse(handle.any("채점한 뒤에 표시한 기록이에요").exists, "아직 표시를 바꾸지 않아서 안내 줄은 보이지 않는다")
        let before = cellFrames(handle)
        let frame = handle.markCell(no).frame
        let at = CGPoint(x: frame.midX, y: frame.minY + 10)
        handle.capture("\(name)-전", theme: "light")
        _ = handle.takeEvents()
        try tapTwice(at)
        Thread.sleep(forTimeInterval: 0.9)
        let events = handle.takeEvents()
        let marked = handle.markedCells()
        let notices = handle.noticeCount()
        let after = cellFrames(handle)
        // 이 테스트가 보려는 상황인지: 격자가 안내 줄(위 여백 포함)만큼 내려갔다면 둘째 누름은 윗줄 칸에 닿았을 자리다.
        let check = handle.evaluate("""
        const n = document.querySelector('[data-testid="after-grading-note"]');
        const space = n ? n.getBoundingClientRect().height + parseFloat(getComputedStyle(n).marginTop) : 0;
        const up = document.querySelector('[data-mark-cell="\(no - 5)"]').getBoundingClientRect();
        return { space, upTop: up.top, upBottom: up.bottom };
        """) as? [String: Any] ?? [:]
        let space = check["space"] as? Double ?? 0
        let shifted = Double(at.y) - space
        record("채점한 기록에서 처음 바꾸는 표시 칸의 위쪽(\(name))", events, result: "표시 \(marked), 1번 칸 \(before[0]) -> \(after[0]), 안내 줄 높이 \(space), 알림 \(notices)")
        XCTAssertEqual(marked, ["\(no)": "guess"], "\(no)번만 찍음: \(events.sequence)")
        XCTAssertTrue(handle.any("채점한 뒤에 표시한 기록이에요").waitForExistence(timeout: 3), "안내 줄이 보인다")
        XCTAssertEqual(notices, 0, "버린 누름 알림이 없다")
        XCTAssertEqual(after, before, "칸 격자의 자리가 누르기 전과 같다")
        XCTAssertGreaterThan(space, 0)
        XCTAssertTrue(shifted > (check["upTop"] as? Double ?? 0) && shifted < (check["upBottom"] as? Double ?? 0), "누른 자리를 안내 줄 높이만큼 올리면 \(no - 5)번 칸 안이다: \(check), y \(at.y)")
        handle.capture("\(name)-후", theme: "light")
    }

    func testGradedRecordFirstMarkFastDoubleTapOnTopEdge() throws {
        try gradedFirstMark("채점한기록-아주빠르게", cell: 9) { at in
            XCUIApplication().coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: at.x, dy: at.y)).doubleTap()
        }
    }

    func testGradedRecordFirstMarkSpacedDoubleTapOnTopEdge() throws {
        // 0.2초는 만들 수 없어서(TouchSynth) 따로 보낸 누름의 가장 짧은 간격(0.28~0.30초)으로 누른다. 진짜 click 이 다 오는 경우다.
        try gradedFirstMark("채점한기록-따로누름", cell: 8) { at in
            try TouchSynth.spacedTaps(at: at, interval: 0)
        }
    }

    // MARK: 측정(진행자용 화면)

    /// 진행자용 화면에서 참가자 P01 로 측정을 켜고, 예시 시험 A 의 답 입력 화면(1번)까지 간다. 측정은 이 기록에 묶인다.
    private func startMeasurement(_ handle: AppHandle) {
        handle.open("/test", route: "/test")
        let field = handle.web.textFields.matching(NSPredicate(format: "label BEGINSWITH %@", "참가자 코드")).firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 8), "참가자 코드 칸")
        field.tap()
        field.typeText("P01")
        _ = handle.evaluate("document.activeElement && document.activeElement.blur(); return true;")
        Thread.sleep(forTimeInterval: 0.8)
        let startRun = handle.button("테스트 시작하기")
        XCTAssertTrue(startRun.waitForExistence(timeout: 5))
        startRun.tap()
        handle.waitForRoute("/")
        handle.startExampleA()
        XCTAssertEqual(handle.runCounts()?.filled, 0, "측정을 시작했다(채운 누름 0)")
    }

    // MARK: 7. 간격을 바꿔 가며 두 번 누름(측정 중)

    /// 판단 기록(TapTimeline)이 이벤트 열에 더한 줄. 문서의 이벤트 열에는 웹이 받은 이벤트만 적는다.
    private static let timelineRows: Set<String> = ["observed-down", "accepted-click", "observed-mousedown", "viewport-resize"]

    /// 간격 검사의 한 경우(작업 지시서 7에 더한 기준, docs/ios_결정기록.md 8장). 경우마다 아래 셋을 본다.
    /// 1. 끝 상태가 맞고, 들어간 입력 수(웹의 보호를 지나 들어간 click)가 누른 수와 같다.
    /// 2. 웹이 채운 수(기록 파일의 채운 누름이 늘어난 수)는 손가락 click 이 오지 않은 누름 수와 같다. click 이 다 왔으면 0이다.
    ///    손가락 click 이 오지 않은 누름 수는 누른 수에서, 웹이 처음 click 을 만들어 보내기 전에 온 손가락 click 수를 뺀 것이다.
    ///    채운 뒤에 온 손가락 click 은 채운 누름의 click 이 늦게 온 것이라 웹이 버린다(웹 0.3.5 의 채운 곳의 장부). 따로 센다.
    /// 3. 누른 수보다 많이 들어간 요소가 없다.
    /// 웹 0.3.5 는 앞 click 뒤 0.4초 안에 시작한 누름의 click 이 오지 않으면 채운다. 0.4초 간격은 채울 수 있고, 0.5초 간격은 첫 누름을
    /// 0.1초쯤 넘게 누르고 있었을 때만 채운다. 그래서 두 간격의 "채움 0" 기대를 이 셋으로 바꿨다. 웹이 채우지 않는 범위에서 click 이
    /// 빠지면 입력이 실제로 빠진 것이라 기준 1에서 실패한다.
    /// 판정 전에 이벤트 열과 센 값을 metrics.jsonl 에 남긴다. 돌려주는 값은 채운 수와, 웹이 받은 이벤트로 센 손가락 click 이 오지 않은 누름 수다.
    private func intervalCase(_ handle: AppHandle, name: String, target: String, result: () -> String, ended: () -> Bool,
                              send: () throws -> Void) throws -> (filled: Int, missing: Int) {
        let before = handle.runCounts() ?? (-1, -1)
        TapTimeline.beginHeld(handle)
        try send()
        Thread.sleep(forTimeInterval: 1.0)
        let trial = TapTimeline.collectHeld(handle, index: 0, endState: "")
        let clicks = trial.events.filter { $0["type"] as? String == "click" }
        let firstMade = clicks.firstIndex { $0["trusted"] as? Bool == false } ?? clicks.endIndex
        let realBeforeFill = clicks[..<firstMade].filter { $0["trusted"] as? Bool == true }.count
        let realAfterFill = clicks[firstMade...].filter { $0["trusted"] as? Bool == true }.count
        let missing = max(0, trial.presses - realBeforeFill)
        let over = trial.entered > trial.presses || trial.elementOver || !trial.overAt.isEmpty
        let after = handle.waitRunCounts(timeout: 2) { $0.filled - before.filled == missing } ?? (-1, -1)
        let filled = after.filled - before.filled
        let endOK = ended()
        let events = TapEvents(trial.events.filter { !Self.timelineRows.contains($0["type"] as? String ?? "") })
        record(name, events, result: result(),
               extra: ["measure": true, "target": target, "filledDelta": filled, "discardedDelta": after.discarded - before.discarded,
                       "endOK": endOK, "presses": trial.presses, "entered": trial.entered, "realClicksBeforeFill": realBeforeFill,
                       "realClicksAfterFill": realAfterFill, "missingClicks": missing, "over": over, "lateDrop": trial.lateDrop,
                       "heldFill": trial.heldFill, "liftFill": trial.liftFill])
        XCTAssertTrue(endOK, "\(name): 끝 상태가 맞다: \(result()), \(events.sequence)")
        XCTAssertEqual(trial.presses, 2, "\(name): 두 번 눌렀다: \(events.sequence)")
        XCTAssertEqual(trial.entered, trial.presses, "\(name): 들어간 입력 수가 누른 수와 같다: \(events.sequence)")
        XCTAssertEqual(filled, missing, "\(name): 웹이 채운 수가 손가락 click 이 오지 않은 누름 수와 같다(다 왔으면 0): \(events.sequence)")
        XCTAssertFalse(over, "\(name): 누른 수보다 많이 들어간 요소가 없다: \(events.sequence)")
        return (filled, missing)
    }

    func testIntervalsWhileMeasuring() throws {
        let handle = AppHandle(name: "fast-measure")
        handle.launch(extra: ["-SAEventLog"])
        startMeasurement(handle)

        // 측정 중 답 키를 아주 빠르게 두 번: 1번과 2번에 3이 들어가 지금 칸이 3번이 된다.
        // 손가락 click 이 하나만 오면(지금까지 대부분) 웹이 하나를 채워 채운 누름이 1 늘고, 둘 다 오면 채우지 않는다.
        // 어느 쪽인지는 WebKit 이 아주 빠른 두 번 누름을 어떻게 넘기느냐에 달려 있어 고정된 1을 기대하지 않는다
        // (2026-12-08 실행의 iPhone 17, iOS 26.4 표시 칸에서 click 이 둘 다 와 채운 누름 0, 같은 실행의 iOS 18.4 는 1).
        Thread.sleep(forTimeInterval: 0.6)
        let keyCase = try intervalCase(handle, name: "측정 중 답 키 아주 빠르게(doubleTap)", target: "아주 빠르게",
                                         result: { "채운 누름 \(handle.runCounts()?.filled ?? -1), 버린 누름 \(handle.runCounts()?.discarded ?? -1), 답 \(self.sortedAnswers(handle))" },
                                         ended: { handle.nowNumber(3).waitForExistence(timeout: 3) && self.stored(handle) { handle.answerMap() == [1: 3, 2: 3] } }) {
            handle.key("3").doubleTap()
        }
        XCTAssertEqual(keyCase.filled, keyCase.missing,
                       "답 키의 아주 빠른 두 번 누름에서 채운 누름은 손가락 click 이 오지 않은 누름 수(\(keyCase.missing))")

        // 나머지 답을 넣고 표시 화면으로 간다.
        handle.enterAnswers(from: 3, to: 30)
        XCTAssertTrue(handle.any("넣은 답을 확인해 주세요").waitForExistence(timeout: 8))
        let next = handle.button("맞아요, 다음으로")
        handle.reveal(next)
        next.tap()
        XCTAssertTrue(handle.markCell(1).waitForExistence(timeout: 8), "표시 화면")
        Thread.sleep(forTimeInterval: 0.7)

        // 간격별: 아주 빠르게(doubleTap), 따로 보낸 누름의 가장 짧은 간격(0.3초 쪽), 0.4초, 0.5초. 0.1초와 0.2초는 만들 수 없음.
        let cases: [(name: String, target: String, cell: Int)] = [
            ("아주 빠르게(doubleTap)", "아주 빠르게", 1),
            ("따로 보낸 누름, 가장 짧게", "0.3초", 2),
            ("따로 보낸 누름, 0.4초", "0.4초", 3),
            ("따로 보낸 누름, 0.5초", "0.5초", 4),
        ]
        for c in cases {
            let cell = handle.markCell(c.cell)
            handle.reveal(cell)
            XCTAssertTrue(cell.label.hasSuffix("표시 없음"), cell.label)
            let outcome = try intervalCase(handle, name: "측정 중 표시 칸 \(c.name)", target: c.target, result: { cell.label },
                                          ended: { cell.label.hasSuffix("찍음") && self.stored(handle) { handle.storedMarks()[String(c.cell)] == "guess" } }) {
                switch c.target {
                case "아주 빠르게": cell.doubleTap()
                case "0.3초": try TouchSynth.spacedTaps(at: center(cell), interval: 0)
                case "0.4초": try TouchSynth.spacedTaps(at: center(cell), interval: 0.4)
                default: try TouchSynth.spacedTaps(at: center(cell), interval: 0.5)
                }
            }
            // 위 답 키와 같다: 채운 누름은 웹이 받은 이벤트로 센 손가락 click 이 오지 않은 누름 수다(0 또는 1, 고정된 1이 아니다).
            if c.target == "아주 빠르게" {
                XCTAssertEqual(outcome.filled, outcome.missing,
                               "아주 빠른 두 번 누름에서 채운 누름은 손가락 click 이 오지 않은 누름 수(\(outcome.missing))")
            }
        }
        let total = handle.runCounts()?.filled ?? -1
        for target in ["0.1초", "0.2초"] {
            recordMetric(["kind": "fasttap", "case": "측정 중 표시 칸 \(target)", "device": TestEnv.deviceTag, "os": UIDevice.current.systemVersion, "measure": true, "target": target,
                          "result": "만들 수 없음", "reason": "이 Xcode 의 누름 만들기 장치로는 누름 시작 사이를 0.07초 남짓과 0.28초 사이로 만들 수 없음"])
        }

        // 진행자용 화면의 측정 카드에서 "채운 누름"을 읽는다.
        handle.open("/test", route: "/test")
        let shown = handle.domText("[data-testid=\"run-card\"][data-participant=\"P01\"] [data-testid=\"m-filled\"]")
        recordMetric(["kind": "fasttap-card", "device": TestEnv.deviceTag, "os": UIDevice.current.systemVersion, "filledShown": shown ?? "", "filledStored": total])
        handle.capture("측정카드", theme: "light")
        XCTAssertEqual(shown, "\(total)번", "측정 카드의 채운 누름")
        XCTAssertTrue(handle.element(labelContains: "채운 누름").exists, "측정 카드에 '채운 누름'이 보인다")
    }

    // MARK: 4. 점수 해부: 고른 자리를 곧 다시 누른 것(측정 중)

    /// 결정기록 7.4, 7.6: 목표 등급을 고르면 첫 줄이 보이게 스크롤되고 고른 자리를 0.5초 막는다. 고른 자리를 곧 다시 누른 것은
    /// 옮겨 온 요소에 들어가지 않아야 한다. 측정 중이면 보호가 버린 누름이 누른 곳이 글자여도 "받지 않은 누름"으로 세어져서,
    /// 둘째 누름이 막혔는지를 그 자리에 무엇이 왔는지와 상관없이 볼 수 있다.
    func testAnatomyRepeatTapAfterScrollIsDiscarded() throws {
        let handle = AppHandle(name: "anatomy-guard")
        handle.launch(extra: ["-SAEventLog"])
        startMeasurement(handle)
        handle.enterAnswers(from: 1, to: 30)
        XCTAssertTrue(handle.any("넣은 답을 확인해 주세요").waitForExistence(timeout: 8))
        let next = handle.button("맞아요, 다음으로")
        handle.reveal(next)
        next.tap()
        XCTAssertTrue(handle.markCell(1).waitForExistence(timeout: 8), "표시 화면")
        let grade = handle.button("없어요, 채점하기")
        handle.reveal(grade)
        grade.tap()
        let direct = handle.button("점수 해부 바로 보기")
        XCTAssertTrue(direct.waitForExistence(timeout: 8), "점수 화면")
        direct.tap()
        handle.waitForRoute("/anatomy")
        Thread.sleep(forTimeInterval: 0.8)

        let geometry = """
        const body = document.querySelector('main.body') || document.querySelector('.body');
        const line = document.querySelector('[data-testid="cut-actual"]');
        const dock = document.querySelector('.dock');
        const b = body.getBoundingClientRect();
        const l = line ? line.getBoundingClientRect() : { top: -1, bottom: -1 };
        const limit = Math.min(b.bottom, dock ? dock.getBoundingClientRect().top : b.bottom);
        return { scrollTop: body.scrollTop, lineTop: l.top, lineBottom: l.bottom, limit, bodyTop: b.top,
                 checked: Array.from(document.querySelectorAll('[role="radio"][aria-checked="true"]')).map((e) => e.getAttribute('data-testid')),
                 modal: document.querySelectorAll('[aria-modal="true"]').length, open: document.querySelectorAll('details[open]').length };
        """
        // 2등급을 골라 등급컷 상자를 만든 뒤 맨 위로 되돌린다(첫 줄이 다 보이지 않는 자리).
        let chip2 = handle.any("2등급")
        XCTAssertTrue(chip2.waitForExistence(timeout: 5))
        chip2.tap()
        handle.waitForText("3~7점 남았어요")
        Thread.sleep(forTimeInterval: 1.2)
        _ = handle.evaluate("const b = document.querySelector('main.body') || document.querySelector('.body'); b.scrollTop = 0; return true;")
        Thread.sleep(forTimeInterval: 0.8)
        let g0 = handle.evaluate(geometry) as? [String: Any] ?? [:]
        let lineBottom0 = (g0["lineBottom"] as? NSNumber)?.doubleValue ?? -1
        let limit0 = (g0["limit"] as? NSNumber)?.doubleValue ?? 0
        XCTAssertGreaterThan(lineBottom0, limit0 + 0.5, "첫 줄이 다 보이지 않는 자리에서 시작한다(이 확인이 보려는 상황): \(g0)")

        // 1등급의 첫 줄("실제 78점 기준" + "10~14점 남았어요")도 2등급처럼 두 줄이라 고르면 스크롤된다.
        // 3등급의 첫 줄("컷 범위보다 위예요.")은 한 줄이라 맨 위에서도 다 보여 스크롤되지 않았다(개발용 실행).
        let chip1 = handle.any("1등급")
        XCTAssertTrue(chip1.waitForExistence(timeout: 5) && chip1.isHittable, "1등급 칩을 누를 수 있다")
        let point = center(chip1)
        let before = handle.runCounts() ?? (-1, -1)
        _ = handle.takeEvents()
        try TouchSynth.spacedTaps(at: point, interval: 0)
        Thread.sleep(forTimeInterval: 1.2)
        let events = handle.takeEvents()
        let after = handle.waitRunCounts(timeout: 2) { $0.discarded > before.discarded } ?? (-1, -1)
        let g1 = handle.evaluate(geometry) as? [String: Any] ?? [:]
        let under = handle.evaluate("const e = document.elementFromPoint(\(point.x), \(point.y)); const t = e && (e.closest('button, a, [role], summary') || e); return t ? (t.getAttribute('aria-label') || t.textContent.trim()).slice(0, 40) : '';") as? String ?? ""
        let discarded = after.discarded - before.discarded
        record("점수 해부: 고른 자리를 곧 다시 누름", events, result: "고른 칩 \(g1["checked"] ?? ""), 버린 누름 +\(discarded), 스크롤 \(g0["scrollTop"] ?? "") -> \(g1["scrollTop"] ?? ""), 손가락 자리의 요소 '\(under)'",
               extra: ["measure": true, "discardedDelta": discarded, "filledDelta": after.filled - before.filled])
        // iOS 18.4 의 WebKit 은 가끔 둘째 누름의 click 을 보내지 않고 누르는 동안 dblclick 만 보낸다(docs/ios_결정기록.md 3장, 22번 기록).
        // 그때 웹은 손가락 아래 요소가 앞 click 과 달라 채우지 않는다(결정기록 7.8). 둘째 누름이 옮겨 온 자리에 들어가지 않았다는 끝은 같고,
        // 보호가 버릴 click 이 오지 않았으니 버린 누름은 늘지 않는다. 그 경우인지는 웹이 받은 이벤트 차례로 가린다.
        let lostByWebKit = events.realClicks.count == 1 && events.heldDoubleClickOnSecondPress
        if lostByWebKit {
            XCTAssertEqual(discarded, 0, "WebKit 이 둘째 click 을 보내지 않은 경우: 버릴 click 이 없다: \(events.sequence)")
            XCTAssertEqual(events.madeClicks, [], "WebKit 이 둘째 click 을 보내지 않은 경우: 다른 요소라 채우지 않는다: \(events.sequence)")
        } else {
            XCTAssertEqual(events.realClicks.count, 2, "두 누름 모두 click 으로 왔다: \(events.sequence)")
            XCTAssertEqual(discarded, 1, "둘째 누름은 보호가 버렸다(옮겨 온 자리에 들어가지 않음)")
        }
        XCTAssertNotEqual((g1["scrollTop"] as? NSNumber)?.doubleValue ?? -1, (g0["scrollTop"] as? NSNumber)?.doubleValue ?? -1, "첫 누름으로 첫 줄이 보이게 스크롤됐다")
        XCTAssertEqual(g1["checked"] as? [String], ["grade-1"], "1등급만 골라져 있다")
        XCTAssertEqual(g1["modal"] as? Int, 0, "시트가 열리지 않았다")
        XCTAssertEqual(g1["open"] as? Int, g0["open"] as? Int, "펼친 것이 바뀌지 않았다")
        XCTAssertEqual(handle.route(), "/anatomy")
    }
}

/// 지시서 7의 비교 전용 진입점. 정규 FastTapTests의 선택 범위와 분리한다.
@MainActor
final class WebVersionComparisonTests: XCTestCase {
    private enum Scenario: String, CaseIterable {
        case mark419
        case key = "key678-67"
        case mark290
    }

    private func problem(_ reason: String) -> NSError {
        NSError(domain: "WebVersionComparison", code: 1, userInfo: [NSLocalizedDescriptionKey: reason])
    }

    private func write(_ value: [String: Any], to file: URL, once: Bool = false) throws {
        let bytes = try JSONSerialization.data(withJSONObject: value, options: [.sortedKeys])
        try bytes.write(to: file, options: once ? .withoutOverwriting : .atomic)
    }

    func testWebVersions035Comparison() throws {
        let env = ProcessInfo.processInfo.environment
        guard env["SA_COMPARE_035"] == "1" else { throw XCTSkip("지시서 7의 버전 비교에서 실행해요") }
        continueAfterFailure = false
        guard let version = env["SA_COMPARE_VERSION"], ["0.3.3", "0.3.4", "0.3.5"].contains(version),
              let first = Int(env["SA_COMPARE_FIRST"] ?? "1"), let last = Int(env["SA_COMPARE_LAST"] ?? "90"),
              first >= 1, last <= 90, first <= last, TouchSynth.isAvailable else {
            throw problem("웹 버전, 시작/끝 회차 또는 손가락 시험 장치를 확인해 주세요")
        }
        let folder = TestEnv.outDirectory.appendingPathComponent("compare035", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        for ordinal in first...last {
            let scenario = Scenario.allCases[(ordinal - 1) / 30]
            let index = (ordinal - 1) % 30 + 1
            try measure(scenario, index: index, ordinal: ordinal, version: version, folder: folder)
        }
    }

    /// 원래 참가자 화면에서 답 30개를 넣은 뒤의 데이터를 복원한다. 1번과 2번 표시 칸은 실제로 누른다.
    private func seed(_ scenario: Scenario, handle: AppHandle) throws {
        var answers = scenario == .key ? [:] : ExampleA.answers
        if scenario == .mark419 { answers[2] = 3 }
        handle.seedSession(answers: answers)
        guard scenario == .mark419 else { return }
        guard var store = handle.storeJSON(), var sessions = store["sessions"] as? [[String: Any]],
              sessions.count == 1 else { throw problem("진행자 측정용 예시 기록 생성 실패") }
        sessions[0]["seenBefore"] = NSNull()
        sessions[0]["examTitle"] = "예시 시험 A"
        sessions[0]["createdAt"] = "2026-11-28T09:56:45.342Z"
        let inputs = Dictionary(uniqueKeysWithValues: answers.keys.map { (String($0), 1) })
        // 11월 28일 공식 verify의 fast-measure-EB0F81FE/store/store.json에서 가져온 이력이다.
        // 새 회차의 실제 입력 시각은 아래 XCTest가 받은 이벤트의 timeStamp에서만 읽는다.
        let run: [String: Any] = ["id": "compare-run", "participant": "P01", "inputMode": "keypad",
            "plannedExamId": "sample-a", "sessionId": "s1", "examId": "sample-a",
            "startedAt": 1_795_859_800_626, "examSelectAt": 1_795_859_802_097, "inputStartAt": 1_795_859_805_348,
            "firstInputAt": 1_795_859_807_491, "inputDoneAt": 1_795_859_908_026, "reviewConfirmAt": 1_795_859_909_559,
            "itemInputs": inputs,
            "filledTaps": 1, "filledHeldTaps": 0, "discardedTaps": 0,
            "screens": [["screen": "start", "at": 1_795_859_800_633], ["screen": "exams", "at": 1_795_859_802_097],
                        ["screen": "input", "at": 1_795_859_805_348], ["screen": "review", "at": 1_795_859_908_033]]]
        store["sessions"] = sessions
        store["testRuns"] = [run]
        store["activeRunId"] = "compare-run"
        store["inputMode"] = "keypad"
        try write(store, to: handle.storeFile)
    }

    private func dom(_ handle: AppHandle) -> [String: Any]? {
        handle.evaluate("""
        const marks = {}, cells = {};
        for (const e of document.querySelectorAll('button[data-mark-cell]')) marks[e.dataset.markCell] = e.dataset.mark;
        for (const e of document.querySelectorAll('[data-cell]')) cells[e.dataset.cell] = e.getAttribute('aria-label');
        const no = document.querySelector('[data-testid="now-no"]')?.textContent.match(/[0-9]+/);
        return {route: document.documentElement.dataset.route, scale: window.visualViewport.scale,
          marks, cells, currentItem: no ? Number(no[0]) : null, shellVersion: window.__SA_APP__?.appVersion,
          dialogs: document.querySelectorAll('[aria-modal="true"]').length};
        """) as? [String: Any]
    }

    private func session(_ store: [String: Any]?) -> [String: Any]? {
        guard let current = store?["currentId"] as? String, let sessions = store?["sessions"] as? [[String: Any]] else { return nil }
        return sessions.first { $0["id"] as? String == current }
    }

    private func sampleRow(_ s: TapTimeline.Trial, intended: String) -> [String: Any] {
        let down = s.events.filter { $0["type"] as? String == "observed-down" && $0["trusted"] as? Bool == true }
        let click = s.events.filter { $0["type"] as? String == "accepted-click" && ($0["target"] as? String)?.isEmpty == false }
        let physical = s.events.filter { $0["type"] as? String == "pointerdown" && $0["trusted"] as? Bool == true }
        let stamps = physical.compactMap { ($0["ts"] as? NSNumber)?.doubleValue }
        let gaps = zip(stamps.dropFirst(), stamps).map { ($0 - $1) }
        let tap = TapEvents(s.events)
        return ["events": s.events, "trace": s.trace, "physicalDowns": physical.count, "observedDowns": down.count,
                "targetPresses": down.filter { $0["control"] as? String == intended }.count,
                "targetEntered": click.filter { $0["control"] as? String == intended }.count,
                "intended": intended, "pressedByElement": s.pressedByElement, "enteredByElement": s.enteredByElement,
                "overAt": s.overAt, "domElementOver": s.elementOver || !s.overAt.isEmpty,
                "rawRealClicks": tap.realClicks, "rawMadeClicks": tap.madeClicks,
                "accepted": click.count, "pressToPressMs": gaps, "holdMs": tap.holds,
                "touchStartGapsMs": tap.pressToPress, "releaseToPressMs": tap.releaseToPress,
                "scaleBefore": s.scaleBefore as Any? ?? NSNull(), "scaleAfter": s.scaleAfter as Any? ?? NSNull(),
                "peakScale": s.peakScale as Any? ?? NSNull(), "zoomed": s.zoomed]
    }

    private func prelude(_ handle: AppHandle, number: Int) throws -> [String: Any] {
        let cell = handle.markCell(number)
        guard cell.waitForExistence(timeout: 5), cell.isHittable else { throw problem("선행 표시 칸이 보이지 않아요") }
        TapTimeline.beginHeld(handle, web034Diagnostics: true)
        if number == 1 { cell.doubleTap() } else { try TouchSynth.spacedTaps(at: center(cell), interval: 0) }
        Thread.sleep(forTimeInterval: 1.0)
        let s = TapTimeline.collectHeld(handle, index: number, endState: "")
        var row = sampleRow(s, intended: "mark:\(number)")
        row["mark"] = handle.markOf(number) as Any? ?? NSNull()
        row["number"] = number
        return row
    }

    /// 입력 전에 실제 저장된 세션에서 바뀐 답과 표시를 관찰한 대상별 누름과 대조한다.
    private func excess(_ original: [String: Any], _ updated: [String: Any], events: [[String: Any]]) -> [String: Int] {
        let down = events.filter { $0["type"] as? String == "observed-down" && $0["trusted"] as? Bool == true }
        let pressed = Dictionary(grouping: down.compactMap { $0["control"] as? String }, by: { $0 }).mapValues(\.count)
        let oldAnswers = original["answers"] as? [String: Int] ?? [:]
        let answers = updated["answers"] as? [String: Int] ?? [:]
        var required: [String: Int] = [:]
        for (n, value) in answers where oldAnswers[n] != value { required["key:\(value)", default: 0] += 1 }
        let oldMarks = original["marks"] as? [String: String] ?? [:]
        let marks = updated["marks"] as? [String: String] ?? [:]
        let cycle = ["none", "doubt", "guess"]
        for key in Set(oldMarks.keys).union(marks.keys) {
            guard let a = cycle.firstIndex(of: oldMarks[key] ?? "none"),
                  let b = cycle.firstIndex(of: marks[key] ?? "none") else { continue }
            required["mark:" + key] = (b - a + 3) % 3
        }
        var extra: [String: Int] = [:]
        for (control, count) in required where count > pressed[control, default: 0] {
            extra[control] = count - pressed[control, default: 0]
        }
        return extra
    }

    /// 회차 준비 중 최초 화면을 한 번도 그리지 못한 경우만 최대 3번 시도한다.
    /// 화면 이동이나 실제 누름을 보내기 전에 이 함수를 벗어나므로, 목표 입력을 되풀이할 수 없다.
    private func launchForComparison(_ scenario: Scenario, name: String, version: String,
                                     preparing: URL, row: inout [String: Any]) throws -> AppHandle {
        var attempts: [[String: Any]] = []
        for attempt in 1...3 {
            let handle = AppHandle(name: "compare-\(version)-\(name)-prep\(attempt)")
            let appRun = handle.runDirectory.lastPathComponent
            let start = Date().timeIntervalSince1970
            row["appRun"] = appRun
            row["startupAttempt"] = attempt
            try write(row, to: preparing, once: attempt == 1)
            try seed(scenario, handle: handle)
            var keepRunning = false
            defer { if !keepRunning && handle.app.state != .notRunning { handle.terminate() } }
            handle.launch(extra: ["-SAEventLog"], waitForStart: false)
            _ = handle.waitForStats(timeout: 35) { data in
                (data["rendered"] as? Int ?? 0) > 0 || data["failure"] as? String != nil
            }
            let stats = handle.shellStats()
            let rendered = stats["rendered"] as? Int ?? 0
            let failure = stats["failure"] as? String
            let webExists = handle.web.exists
            let ready = rendered > 0 && failure == nil && (webExists || handle.web.waitForExistence(timeout: 5))
            let reason = failure ?? (ready ? "ready" : (rendered == 0 ? "startupRenderNotObserved" : "webViewMissingAfterRender"))
            let retryable = rendered == 0 && (failure == nil || ["timeout", "blankPage", "loadFailed", "webProcessCrashed"].contains(reason))
            attempts.append(["attempt": attempt, "appRun": appRun, "start": start, "end": Date().timeIntervalSince1970,
                             "rendered": rendered, "failure": failure as Any? ?? NSNull(), "outcome": reason,
                             "webViewExists": ready || webExists, "ready": ready,
                             "willRetry": !ready && retryable && attempt < 3, "physicalInputStarted": false,
                             "statsPath": "runs/\(appRun)/probe/shell-stats.json"])
            row["startupAttempts"] = attempts
            try write(row, to: preparing)
            if ready {
                keepRunning = true
                return handle
            }
            if !retryable || attempt == 3 { throw problem("입력 전 앱 준비 실패: \(name) \(attempt)번째, \(reason)") }
        }
        throw problem("입력 전 앱 준비 시도를 모두 사용했어요: " + name)
    }

    private func measure(_ scenario: Scenario, index: Int, ordinal: Int, version: String, folder: URL) throws {
        let name = String(format: "%@-%02d", scenario.rawValue, index)
        let base = folder.appendingPathComponent(name)
        let started = base.appendingPathExtension("started")
        let file = base.appendingPathExtension("json")
        let signal = base.appendingPathExtension("pending")
        let preparing = base.appendingPathExtension("preparing")
        guard [started, file, signal, preparing].allSatisfy({ !FileManager.default.fileExists(atPath: $0.path) }) else {
            throw problem("이미 준비 또는 측정한 회차예요: " + name)
        }
        var row: [String: Any] = ["case": scenario.rawValue, "trial": index, "ordinal": ordinal,
            "device": TestEnv.deviceTag, "os": TapTimeline.os, "version": version,
            "preparationStart": Date().timeIntervalSince1970, "measurementGestureStarted": false]
        let h = try launchForComparison(scenario, name: name, version: version, preparing: preparing, row: &row)
        defer { if h.app.state != .notRunning { h.terminate() } }
        let key = scenario == .key
        let route = key ? "/input" : (scenario == .mark419 ? "/review" : "/marks")
        h.open(key ? "/input?input=keypad" : route, route: route)
        guard let initial = dom(h), initial["shellVersion"] as? String == version else { throw problem("실행 버전 불일치") }
        var prep: [[String: Any]] = []
        if scenario == .mark419 {
            row["setupTimeSource"] = "11월 28일 공식 verify의 fast-measure-EB0F81FE/store/store.json에 있던 진행자 측정 이력. 이 회차의 실제 입력 간격은 events[].ts에서 계산"
            guard h.runCounts() != nil else { throw problem("진행자 측정이 활성화되지 않았어요") }
            let next = h.button("맞아요, 다음으로")
            guard next.waitForExistence(timeout: 5) else { throw problem("입력 확인 화면의 다음 버튼이 없어요") }
            h.reveal(next)
            TapTimeline.beginHeld(h, web034Diagnostics: true)
            next.tap()
            h.waitForRoute("/marks")
            Thread.sleep(forTimeInterval: 0.7)
            let navigation = TapTimeline.collectHeld(h, index: 0, endState: "/marks")
            row["reviewToMarks"] = sampleRow(navigation, intended: "맞아요, 다음으로")
            try write(row, to: preparing)
            for number in [1, 2] {
                let part = try prelude(h, number: number)
                prep.append(part)
                row["preparation"] = prep
                try write(row, to: preparing)
                if version == "0.3.5" && (part["domElementOver"] as? Bool == true || part["zoomed"] as? Bool == true) {
                    var notice = row
                    notice["stage"] = "preparation"
                    notice["preparationElementOver"] = part["domElementOver"]
                    notice["preparationZoomed"] = part["zoomed"]
                    try write(notice, to: signal)
                }
            }
        }
        let target = key ? h.key("3") : h.markCell(3)
        guard target.waitForExistence(timeout: 5), target.isHittable else { throw problem("비교 대상이 보이지 않아요") }
        guard let before = dom(h), let storeBefore = h.storeJSON(), let old = session(storeBefore),
              let oldAnswers = old["answers"] as? [String: Int] else { throw problem("누르기 전 상태를 읽을 수 없어요") }
        let beforeMarks = before["marks"] as? [String: String] ?? [:]
        guard key ? (oldAnswers.isEmpty && before["currentItem"] as? Int == 1) : beforeMarks["3"] == "none" else {
            throw problem("누르기 전 대상 상태가 예상과 달라요")
        }
        row["preparation"] = prep
        let prepOver = prep.contains { $0["domElementOver"] as? Bool == true }
        let prepZoomed = prep.contains { $0["zoomed"] as? Bool == true }
        row["preparationElementOver"] = prepOver
        row["preparationZoomed"] = prepZoomed
        row["preparationMatched"] = scenario != .mark419 || (beforeMarks["1"] == "guess" && beforeMarks["2"] == "guess"
            && prep.allSatisfy { $0["targetPresses"] as? Int == 2 && $0["targetEntered"] as? Int == 2 } && !prepOver && !prepZoomed)
        switch scenario {
        case .mark419: row["timingMethod"] = "원본 testIntervalsWhileMeasuring과 같은 spacedTaps(interval: 0.4), 과거 실측 419ms"
        case .key: row["timingMethod"] = "원본과 같은 tap, 0.3초 대기, doubleTap, 과거 실측 678ms와 67ms"
        case .mark290: row["timingMethod"] = "기존 F와 같은 spacedTaps(interval: 0), 두 기록을 따로 보내 약 290ms를 목표로 함"
        }
        row["preparationMethod"] = scenario == .mark419 ? "예시 시험 A의 답 30개와 진행자 P01 활성 측정을 복원해 입력 확인 화면을 열고, 실제 다음 버튼으로 표시 화면에 들어가 1번과 2번 칸을 두 번씩 누름" : "독립 예시 시험 A 기록으로 앱을 켜고 대상 화면을 직접 엶"
        row["before"] = before
        row["storeBefore"] = storeBefore
        let at = center(target)
        let intended = key ? "key:3" : "mark:3"
        TapTimeline.beginHeld(h, web034Diagnostics: true)
        row["gestureStart"] = Date().timeIntervalSince1970
        row["measurementGestureStarted"] = true
        try write(row, to: started, once: true)
        var gestureError: String?
        do {
            switch scenario {
            case .key:
                try TouchSynth.tap(at: at)
                Thread.sleep(forTimeInterval: 0.3)
                target.doubleTap()
            case .mark419:
                try TouchSynth.spacedTaps(at: at, interval: 0.4)
            case .mark290:
                try TouchSynth.spacedTaps(at: at, interval: 0)
            }
        } catch { gestureError = String(describing: error) }
        row["gestureEnd"] = Date().timeIntervalSince1970
        Thread.sleep(forTimeInterval: 1.4)
        row["settledAt"] = Date().timeIntervalSince1970
        let sample = TapTimeline.collectHeld(h, index: index, endState: "")
        row.merge(sampleRow(sample, intended: intended)) { _, value in value }
        var measuredBefore = before
        measuredBefore["scaleAtDOMRead"] = before["scale"]
        measuredBefore["scale"] = sample.scaleBefore as Any? ?? NSNull()
        row["before"] = measuredBefore
        var over = sample.elementOver || !sample.overAt.isEmpty
        let zoomed = sample.zoomed
        row["elementOver"] = over
        row["stage"] = "measurement"
        if version == "0.3.5" && (over || zoomed) { try write(row, to: signal) }
        let after = dom(h)
        let storeAfter = h.storeJSON()
        let updated = session(storeAfter)
        let extra = updated.map { excess(old, $0, events: sample.events) }
        over = over || extra?.isEmpty == false
        let answers = updated?["answers"] as? [String: Int]
        let marks = updated?["marks"] as? [String: String] ?? [:]
        let expected = key ? "1=3,2=3,3=3;4번" : "guess"
        let expectedAnswers = ["1": 3, "2": 3, "3": 3]
        let current = after?["currentItem"] as? Int
        let domMark = (after?["marks"] as? [String: String])?["3"]
        let actual = key ? (answers?.keys.sorted().map { "\($0)=\(answers?[$0] ?? -1)" }.joined(separator: ",") ?? "?") + ";\(current ?? -1)번" : domMark ?? "?"
        row["after"] = after as Any? ?? NSNull()
        row["storeAfter"] = storeAfter as Any? ?? NSNull()
        row["storedExcessByControl"] = extra as Any? ?? NSNull()
        row["elementOver"] = over
        row["expectedEndState"] = expected
        row["endState"] = actual
        row["wrongEnd"] = key ? (answers != expectedAnswers || current != 4) : (domMark != "guess" || marks["3"] != "guess")
        let taps = key ? 3 : 2
        row["expectedPresses"] = taps
        let complete = gestureError == nil && after != nil && answers != nil && sample.scaleBefore != nil && sample.scaleAfter != nil
            && row["physicalDowns"] as? Int == taps && row["observedDowns"] as? Int == taps
            && (key ? current != nil : domMark != nil)
        row["completeEvidence"] = complete
        if let gestureError { row["gestureError"] = gestureError }
        row["candidateSafetyFailure"] = version == "0.3.5" && (over || zoomed)
        if version == "0.3.5" && (over || zoomed || prepOver || prepZoomed) { try write(row, to: signal) }
        // 누락 또는 초과가 있어도 회차를 되풀이하지 않는다. 실행기가 30회씩 모은 뒤 원본으로 판정한다.
        try write(row, to: file, once: true)
    }
}
