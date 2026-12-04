import XCTest

/*
 * 앱 자동 시험의 공용 도구 — 단계 기록 · 캡처 · 기다리기 · 찾기.
 * 결과는 E2E_OUT 폴더(scripts/app-e2e/run.sh 가 정한다)에 남긴다:
 *   steps.jsonl   한 줄에 단계 하나 {"id","title","ok","ms","shot","detail"} — 처음에 계획한 단계 목록({"planned":true})도 같이 적는다
 *   <번호>-<이름>.png   단계가 끝난 화면 · 실패한 단계는 <번호>-실패.png
 * run.sh 가 이 파일들로 결과 표(report.md)를 만든다.
 */
struct E2EFail: Error, CustomStringConvertible { let description: String }

struct E2EStep {
    let id: String
    let title: String
    let body: () throws -> Void
}

class E2ECase: XCTestCase {
    let env = ProcessInfo.processInfo.environment
    var app: XCUIApplication!
    var outDir: URL!
    private var current: E2EStep?
    private var currentStarted = Date()
    private var currentRecorded = false

    var web: XCUIElement { app.webViews.firstMatch }

    override func setUpWithError() throws {
        continueAfterFailure = false
        outDir = URL(fileURLWithPath: env["E2E_OUT"] ?? (NSTemporaryDirectory() + "oneul-e2e"))
        try FileManager.default.createDirectory(at: outDir, withIntermediateDirectories: true)
        app = XCUIApplication(bundleIdentifier: env["E2E_BUNDLE_ID"] ?? "com.oneulstart.app.e2e")
    }

    // MARK: 단계

    func run(_ steps: [E2EStep]) {
        for step in steps { write(["id": step.id, "title": step.title, "planned": true]) }
        var sized = false
        for step in steps {
            current = step; currentStarted = Date(); currentRecorded = false
            do {
                try step.body()
                dismissKeyboardTip()
                settle(0.8)
                if !sized, app.state == .runningForeground {
                    let size = app.windows.firstMatch.frame.size
                    write(["meta": true, "width": Int(size.width), "height": Int(size.height), "device": UIDevice.current.name, "os": UIDevice.current.systemVersion])
                    sized = true
                }
                let file = shot("\(step.id)-\(slug(step.title))")
                write(["id": step.id, "title": step.title, "ok": true, "ms": ms(), "shot": file])
                currentRecorded = true
            } catch {
                failCurrent("\(error)")
                XCTFail("\(step.id) \(step.title): \(error)")
                return
            }
        }
        current = nil
    }

    /// XCUITest 자체가 실패를 낼 때(누를 수 없는 요소 등)도 그 단계 이름 · 화면으로 기록한다
    override func record(_ issue: XCTIssue) {
        if current != nil && !currentRecorded { failCurrent(issue.compactDescription) }
        super.record(issue)
    }

    private func failCurrent(_ detail: String) {
        guard let step = current, !currentRecorded else { return }
        currentRecorded = true
        let file = shot("\(step.id)-실패")
        write(["id": step.id, "title": step.title, "ok": false, "ms": ms(), "shot": file, "detail": detail])
    }

    private func ms() -> Int { Int(Date().timeIntervalSince(currentStarted) * 1000) }

    private func slug(_ title: String) -> String {
        title.replacingOccurrences(of: "/", with: "-").replacingOccurrences(of: " ", with: "-").replacingOccurrences(of: "'", with: "").replacingOccurrences(of: "→", with: "-")
    }

    @discardableResult
    func shot(_ name: String) -> String {
        let screenshot = XCUIScreen.main.screenshot()
        let file = outDir.appendingPathComponent("\(name).png")
        try? screenshot.pngRepresentation.write(to: file)
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        return file.lastPathComponent
    }

    func write(_ row: [String: Any]) {
        let file = outDir.appendingPathComponent("steps.jsonl")
        guard var data = try? JSONSerialization.data(withJSONObject: row, options: [.sortedKeys]) else { return }
        data.append(0x0A)
        if let handle = try? FileHandle(forWritingTo: file) {
            handle.seekToEndOfFile(); handle.write(data); try? handle.close()
        } else {
            try? data.write(to: file)
        }
    }

    /// 처음 켠 시뮬레이터 키보드의 안내 판(밀어서 입력하기 — [Continue])이 화면을 덮으면 닫는다. run.sh 가 미리 꺼 두지만 혹시 뜨면
    func dismissKeyboardTip() {
        for label in ["Continue", "계속"] {
            let tip = app.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch
            if tip.exists && tip.isHittable && !web.buttons[label].exists { tip.tap(); settle(0.4) }
        }
    }

    // MARK: 찾기 · 기다리기

    func settle(_ seconds: TimeInterval) { RunLoop.current.run(until: Date().addingTimeInterval(seconds)) }

    /// 웹 화면 안에서 이름(접근성 label)이 정확히 같은 요소 — 단추 · 링크 · 글 · 제목 무엇이든
    func named(_ label: String) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(format: "label == %@", label)).firstMatch
    }

    /// 웹 화면 안에서 그 글이 든 글 요소
    func text(_ part: String) -> XCUIElement {
        web.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    func button(_ label: String) -> XCUIElement { web.buttons.matching(NSPredicate(format: "label == %@", label)).firstMatch }
    func link(_ label: String) -> XCUIElement { web.links.matching(NSPredicate(format: "label == %@", label)).firstMatch }

    /// 대화 입력창(textarea aria-label "메시지")
    var composer: XCUIElement {
        let byName = web.textViews.matching(NSPredicate(format: "label == %@", "메시지")).firstMatch
        return byName.exists ? byName : web.textViews.firstMatch
    }

    @discardableResult
    func wait(_ element: XCUIElement, _ what: String, _ timeout: TimeInterval = 20) throws -> XCUIElement {
        if element.waitForExistence(timeout: timeout) { return element }
        throw E2EFail(description: "'\(what)'이(가) \(Int(timeout))초 안에 보이지 않았어요")
    }

    func waitGone(_ element: XCUIElement, _ what: String, _ timeout: TimeInterval = 10) throws {
        let end = Date().addingTimeInterval(timeout)
        while element.exists { if Date() > end { throw E2EFail(description: "'\(what)'이(가) \(Int(timeout))초가 지나도 사라지지 않았어요") }; settle(0.25) }
    }

    /// 누를 수 있을 때까지(화면 밖이면 위로 밀어 올리며) 기다렸다가 누른다
    func tap(_ element: XCUIElement, _ what: String, _ timeout: TimeInterval = 20) throws {
        try wait(element, what, timeout)
        var swipes = 0
        let end = Date().addingTimeInterval(timeout)
        while !element.isHittable {
            if Date() > end { throw E2EFail(description: "'\(what)'이(가) 보이지만 누를 수 없었어요") }
            if swipes < 4 { web.swipeUp(); swipes += 1 }
            settle(0.4)
        }
        element.tap()
    }

    /// 입력창에 글을 넣는다 — 한글은 키보드 입력(typeText)으로, 안 들어가면 붙여넣기로. 넣은 값을 확인한다
    func typeInComposer(_ text: String) throws {
        let box = composer
        try tap(box, "입력창")
        settle(0.5)
        box.typeText(text)
        settle(0.4)
        let value = (box.value as? String) ?? ""
        if value.contains(String(text.prefix(6))) { return }
        // 붙여넣기 — 시험 쪽에서 클립보드를 채우고 입력창의 편집 메뉴에서 '붙여넣기'
        UIPasteboard.general.string = text
        box.press(forDuration: 1.0)
        let paste = app.menuItems.matching(NSPredicate(format: "label IN %@", ["붙여넣기", "Paste"])).firstMatch
        if paste.waitForExistence(timeout: 3) { paste.tap() }
        settle(0.5)
        let after = (box.value as? String) ?? ""
        if !after.contains(String(text.prefix(6))) { throw E2EFail(description: "입력창에 글이 들어가지 않았어요(지금 값: \(after.prefix(40)))") }
    }
}
