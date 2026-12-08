import UIKit
import UIKit.UIGestureRecognizerSubclass
import WebKit
import Capacitor

/// 기기 안 브라우저 — 서버 브라우저를 막는 사이트를 손님 휴대폰 안(이 앱 안 브라우저 화면)에서 연다. 엔진 · 두뇌 · 안전 검사는 서버에 있고,
/// 이 부품은 웹(lib/agent/device/bridge.ts)이 넘겨준 걸음(goto · read · click · type …)을 실행해 답할 뿐이다(약속: lib/agent/device/protocol.ts).
///
/// 지키는 것
/// - 그 사이트 화면에서 돌리는 코드는 앱에 든 page-agent.js 하나다(lib/agent/device/page-agent.ts 를 그대로 쓴 것). 웹은 걸음 이름과 인자만 보낸다 — 코드를 보낼 수 없다.
///   화면 스크립트는 사이트의 스크립트와 떨어진 세계(content world)에서 돈다.
/// - 손님이 에이전트 차례에 화면을 만지면 곧바로 멈추고 "touched" 를 알린다. 그 뒤 화면을 바꾸는 걸음은 "paused" 로 거절한다(손님 차례가 끝나 turn agent 가 올 때까지).
/// - 비밀번호 · 인증번호 · 카드 · 주민번호 칸에는 넣지 않는다(화면 스크립트가 거절 · 서버 안전 검사가 먼저 막는다). 그 칸의 값은 읽지 않는다.
/// - 숨기지 않는다: 브라우저 이름 · 지문을 바꾸지 않고, 쿠키 · 저장소를 읽지 않고, 사람 흉내를 내지 않고, 보안문자를 풀지 않는다. 손님 휴대폰의 평범한 웹 화면 그대로.
/// - 열 수 있는 주소는 https(개발 빌드만 이 컴퓨터의 http://localhost). 사이트가 http 주소로 보내면 같은 주소의 https 로 연다(브라우저의 'HTTPS 우선'과 같다 · 상한까지).
/// - 앱이 다시 켜져 페이지를 잃었으면, 다시 붙을 때 서버가 알려 준 마지막 주소(open 의 url)를 연다. 페이지가 있으면 그대로 둔다. 사이트의 알림창은 손님에게 보이고 손님 차례로 넘긴다.
/// - 다른 앱으로 튀지 않는다(규칙 시험 scripts/device-no-app-jump.test.ts — 모든 사이트에 같은 규칙, 사이트별 예외 없음):
///   웹 주소(https)는 늘 이 화면 안에서 연다 — 유니버설 링크로 그 회사 앱을 깨우지 않는다(stayInWeb).
///   앱 주소(앱 스킴 · 전화 · 간편인증 앱)는 손님 차례이고 손님이 방금 누른 것일 때만 연다(customerChose) — 사이트가 페이지를 열자마자 스스로 앱을 부르면 열지 않고 웹 화면에 남는다.
/// - 로그인 상태는 이 휴대폰에만 남는다(오늘창업 서버로 보내지 않는다).
@objc(DeviceBrowserPlugin)
public class DeviceBrowserPlugin: CAPPlugin, CAPBridgedPlugin, WKNavigationDelegate, WKUIDelegate {
    public let identifier = "DeviceBrowserPlugin"
    public let jsName = "DeviceBrowser"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "open", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "navigate", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "run", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "turn", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pause", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "shot", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "show", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "hide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "close", returnType: CAPPluginReturnPromise)
    ]

    /// 화면 스크립트가 하는 걸음 · 그 가운데 화면을 바꾸는 걸음(protocol.ts 의 DEVICE_MUTATING 과 같다)
    static let pageOps: Set<String> = ["where", "read", "click", "type", "key", "scroll", "select"]
    static let mutating: Set<String> = ["goto", "click", "type", "key", "scroll", "select"]
    /// 손님 차례에만 받는 걸음 — 대화 안 로그인 카드가 직접 부른다(lib/agent/device/card-login.ts). 작업 서버는 보낼 수 없다(protocol.ts DEVICE_OPS 에 없다 — 웹 다리가 거른다)
    static let humanOps: Set<String> = ["card_login"]
    static let maxShot = 1_500_000
    /// http → https 로 바꿔 연 횟수의 상한(한 페이지가 다 뜰 때까지) — 사이트가 https 를 다시 http 로 보내는 되돌이를 끊는다
    static let maxUpgrades = 5
    /// 손님이 누른 뒤 이만큼 안에 사이트가 부른 앱 주소는 '손님이 고른 것'(누름 → 사이트 스크립트 → 앱 주소). 그 밖은 사이트가 스스로 부른 것
    static let touchWindow: TimeInterval = 1.0
    /// 웹 주소를 이 화면 안에서 열되 유니버설 링크로 다른 앱을 깨우지 않는 허락(WebKit 의 '앱 링크 시도 없이 허락' 값 = allow + 2). 값이 없는 WebKit 이면 그냥 허락
    static let stayInWeb: WKNavigationActionPolicy = WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow

    /// 다른 앱을 열어도 되나 — 손님 차례이고(에이전트 차례가 아니거나 손님이 멈춤) 손님이 방금 누른 결과일 때만
    static func customerChose(agentTurn: Bool, paused: Bool, linkTapped: Bool, lastTouch: Date?, now: Date) -> Bool {
        let customerTurn = !agentTurn || paused
        guard let lastTouch else { return customerTurn && linkTapped }
        let since = now.timeIntervalSince(lastTouch)
        return customerTurn && (linkTapped || (since >= 0 && since <= touchWindow))
    }

    /// 맨 뒤가 지금 보이는 화면 — 사이트가 새 창(본인인증 창 등)을 열면 그 위에 쌓인다
    private var webs: [WKWebView] = []
    private var current: WKWebView? { webs.last }
    private var agentTurn = true
    private var paused = false
    private var visible = false
    private var upgrades = 0
    /// 손님 손가락이 마지막으로 화면에 닿은 때(다른 앱 열기 판단에만 쓴다)
    private var lastTouch: Date?
    /// 웹 화면이 정한 자리(CSS px, 오늘창업 화면 기준)
    private var wanted: CGRect?

    /// 앱에 든 화면 스크립트 — (function (op, args) { … })
    private lazy var pageAgent: String? = {
        guard let url = Bundle.module.url(forResource: "page-agent", withExtension: "js"),
              let text = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        return text.trimmingCharacters(in: .whitespacesAndNewlines)
    }()

    // MARK: 규칙

    /// 이 부품을 부를 수 있는 화면 — 오늘창업 사이트뿐(개발 빌드만 이 컴퓨터)
    private func trustedCaller() -> Bool {
        guard let url = bridge?.webView?.url, let host = url.host?.lowercased() else { return false }
        #if DEBUG
        if url.scheme == "http", host == "localhost" || host == "127.0.0.1" { return true }
        #endif
        return url.scheme == "https" && (host == "oneulstart.com" || host == "www.oneulstart.com")
    }

    /// 맨 위 화면으로 열 수 있는 주소 — https(주소 속 아이디 · 비밀번호 없이) · about:blank. 개발 빌드만 http://localhost
    static func openable(_ url: URL) -> Bool {
        if url.absoluteString == "about:blank" { return true }
        guard let scheme = url.scheme?.lowercased() else { return false }
        if url.user != nil || url.password != nil { return false }
        if scheme == "https" { return true }
        #if DEBUG
        if scheme == "http", let host = url.host?.lowercased(), host == "localhost" || host == "127.0.0.1" { return true }
        #endif
        return false
    }

    /// 손님이 에이전트 차례에 화면을 만졌다(또는 [멈추기] · 사이트 알림창) — 곧바로 멈추고 알린다. 한 차례에 한 번
    private func humanTakes() {
        guard agentTurn, !paused else { return }
        paused = true
        notifyListeners("touched", data: [:])
    }

    private func onMain(_ work: @escaping () -> Void) { DispatchQueue.main.async(execute: work) }

    /// 사이트가 보낸 http 주소(이 컴퓨터 밖) — 같은 주소의 https. 아니면 nil(http 그대로는 열지 않는다)
    static func upgraded(_ url: URL) -> URL? {
        guard url.scheme?.lowercased() == "http", url.user == nil, url.password == nil,
              var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
        parts.scheme = "https"
        if parts.port == 80 { parts.port = nil }
        guard let secure = parts.url, openable(secure) else { return nil }
        return secure
    }

    // MARK: 화면

    private func container() -> UIView? { bridge?.viewController?.view }

    /// 웹 화면이 정한 자리를 이 화면의 자리로 — 오늘창업 화면(웹뷰)의 안쪽 여백(안전 영역)만큼 옮긴다
    private func frameNow() -> CGRect {
        guard let host = container() else { return .zero }
        guard let rect = wanted, let base = bridge?.webView else { return host.bounds }
        let inset = base.scrollView.adjustedContentInset
        return base.convert(CGRect(x: rect.minX + inset.left, y: rect.minY + inset.top, width: rect.width, height: rect.height), to: host)
    }

    private func layoutWebs() {
        let frame = frameNow()
        for web in webs {
            web.frame = frame
            web.isHidden = !visible
        }
        if !visible { current?.endEditing(true) }
    }

    private func makeWeb(_ configuration: WKWebViewConfiguration? = nil) -> WKWebView? {
        guard let host = container() else { return nil }
        let config: WKWebViewConfiguration
        if let configuration {
            config = configuration
        } else {
            config = WKWebViewConfiguration()
            // 로그인 상태는 이 휴대폰에 남는다(앱을 닫았다 열어도) — 서버로 보내지 않는다
            config.websiteDataStore = .default()
            config.allowsInlineMediaPlayback = true
        }
        let web = WKWebView(frame: frameNow(), configuration: config)
        web.navigationDelegate = self
        web.uiDelegate = self
        web.allowsBackForwardNavigationGestures = true
        web.isHidden = !visible
        let watch = TouchWatch()
        watch.onTouch = { [weak self] in self?.lastTouch = Date(); self?.humanTakes() }
        web.addGestureRecognizer(watch)
        host.addSubview(web)
        webs.append(web)
        return web
    }

    /// 걸음 뒤 화면이 자리 잡을 때까지 — 잠깐 기다린 뒤, 불러오는 중이면 끝날 때까지(상한까지)
    private func settle(_ web: WKWebView, first: Double, limit: Double, done: @escaping () -> Void) {
        let started = Date()
        func check() {
            if !web.isLoading || Date().timeIntervalSince(started) > limit { done(); return }
            DispatchQueue.main.asyncAfter(deadline: .now() + 0.15, execute: check)
        }
        DispatchQueue.main.asyncAfter(deadline: .now() + first, execute: check)
    }

    // MARK: 웹이 부르는 것

    /// 기기 안 브라우저를 만든다(보이지 않게) — 화면 크기(CSS px)를 돌려준다.
    /// url: 다시 붙은 기기에 서버가 알려 준 마지막 주소 — 페이지가 없어 새로 만들 때만 연다(앱이 다시 켜져 화면을 잃었을 때). 있으면 그대로
    @objc func open(_ call: CAPPluginCall) {
        onMain {
            guard self.trustedCaller() else { call.reject("not_allowed"); return }
            let fresh = self.webs.isEmpty
            guard let web = self.webs.first ?? self.makeWeb() else { call.reject("no_view"); return }
            if fresh, let raw = call.getString("url"), let url = URL(string: raw), let target = Self.openable(url) ? url : Self.upgraded(url) {
                web.load(URLRequest(url: target))
            } else if web.url == nil { web.load(URLRequest(url: URL(string: "about:blank")!)) }
            call.resolve(["width": Int(web.bounds.width), "height": Int(web.bounds.height)])
        }
    }

    @objc func navigate(_ call: CAPPluginCall) {
        let raw = call.getString("url") ?? ""
        onMain {
            guard self.trustedCaller(), let web = self.current else { call.reject("closed"); return }
            if self.paused || !self.agentTurn { call.resolve(["paused": true]); return }
            guard let url = URL(string: raw), let target = Self.openable(url) ? url : Self.upgraded(url) else { call.resolve(["ok": false, "why": "blocked"]); return }
            self.upgrades = 0
            web.load(URLRequest(url: target))
            self.settle(web, first: 0.3, limit: 30) { call.resolve(["ok": true]) }
        }
    }

    /// 화면 스크립트의 걸음 하나 — 답은 화면 스크립트가 만든 JSON 글 그대로
    @objc func run(_ call: CAPPluginCall) {
        let op = call.getString("op") ?? ""
        let args = (call.options["args"] as? [String: Any]) ?? [:]
        onMain {
            let human = Self.humanOps.contains(op)
            guard Self.pageOps.contains(op) || human else { call.resolve(["result": "{\"ok\":false,\"why\":\"op\"}"]); return }
            guard self.trustedCaller(), let web = self.current, let agent = self.pageAgent else { call.reject("closed"); return }
            // 카드 로그인은 손님 차례(turn human)에만 — 에이전트 차례에는 하지 않는다(값은 이 화면 안에서만 쓰고 답에 싣지 않는다)
            if human && self.agentTurn { call.resolve(["result": "{\"ok\":false,\"why\":\"turn\"}"]); return }
            let changes = Self.mutating.contains(op) || human
            if Self.mutating.contains(op) && (self.paused || !self.agentTurn) { call.resolve(["paused": true]); return }
            web.callAsyncJavaScript("return \(agent)(op, args);", arguments: ["op": op, "args": args], in: nil, in: .defaultClient) { result in
                var text = "{\"ok\":false,\"why\":\"error\"}"
                if case .success(let value) = result, let answer = value as? String { text = answer }
                if changes { self.settle(web, first: 0.35, limit: 15) { call.resolve(["result": text]) } } else { call.resolve(["result": text]) }
            }
        }
    }

    /// 지금 누구 차례인가 — agent 가 오면 멈춤을 푼다
    @objc func turn(_ call: CAPPluginCall) {
        let who = call.getString("who")
        onMain {
            guard self.trustedCaller() else { call.reject("not_allowed"); return }
            self.agentTurn = who == "agent"
            if self.agentTurn { self.paused = false }
            call.resolve()
        }
    }

    /// [멈추기] — 손님이 만진 것과 같다
    @objc func pause(_ call: CAPPluginCall) {
        onMain { self.humanTakes(); call.resolve() }
    }

    /// 두뇌가 볼 화면 그림(JPEG, 화면 너비 CSS px · 1배) — 저장하지 않는다.
    /// 2026-12-07 운영: AI 차례에는 기기 화면 카드가 닫혀 이 웹뷰가 숨어 있다(isHidden). takeSnapshot 은 화면에 그려지는 층을 찍어서, 숨은 웹뷰는 매번 같은 한 색 그림이 됐다.
    /// 그래서 숨어 있으면 찍는 동안만 오늘창업 화면 맨 아래(손님 눈에는 오늘창업 화면에 가려 보이지 않는다)에 드러내고, 찍은 뒤 쌓인 차례 · 숨김을 되돌린다.
    /// 크기가 0 이면(자리를 받기 전) 화면 전체 크기로 놓고 찍는다. 그림은 1배로 다시 그려 너비 = 화면 너비(CSS px) — 웹 다리(bridge.ts)가 줄이지 않아도 된다.
    /// 2026-12-07 시뮬레이터 확인(iPhone 17 · iOS 27.2): 숨은 채 찍은 그림이 페이지 그대로(402 · 카드 자리면 300 너비) · 찍는 동안 화면 녹화에 드러남 없음 · 뒤에 다시 보이면 맨 위.
    /// 사이트 화면 그림이라 오늘창업 화면만 부를 수 있다(trustedCaller).
    @objc func shot(_ call: CAPPluginCall) {
        onMain {
            guard self.trustedCaller() else { call.reject("not_allowed"); return }
            guard let web = self.current, let host = self.container() else { call.resolve(["jpeg": ""]); return }
            if web.bounds.width <= 0 || web.bounds.height <= 0 { web.frame = host.bounds }
            guard web.bounds.width > 0, web.bounds.height > 0, web.window != nil else { call.resolve(["jpeg": ""]); return }
            let wasHidden = web.isHidden
            if wasHidden {
                host.insertSubview(web, at: 0)
                web.isHidden = false
            }
            let config = WKSnapshotConfiguration()
            config.afterScreenUpdates = true
            config.snapshotWidth = NSNumber(value: Double(min(web.bounds.width, 480)))
            web.takeSnapshot(with: config) { image, _ in
                if wasHidden {
                    // 쌓인 차례(맨 뒤가 지금 화면)와 숨김(손님이 그 사이 화면을 열었으면 보이게)을 되돌린다
                    for each in self.webs { host.bringSubviewToFront(each) }
                    self.layoutWebs()
                }
                guard let image else { call.resolve(["jpeg": ""]); return }
                let format = UIGraphicsImageRendererFormat()
                format.scale = 1
                format.opaque = true
                let size = CGSize(width: max(1, image.size.width.rounded()), height: max(1, image.size.height.rounded()))
                let flat = UIGraphicsImageRenderer(size: size, format: format).image { _ in image.draw(in: CGRect(origin: .zero, size: size)) }
                let data = flat.jpegData(compressionQuality: 0.6)?.base64EncodedString() ?? ""
                call.resolve(["jpeg": data.count <= Self.maxShot ? data : ""])
            }
        }
    }

    /// 보이기 — 웹 화면이 비워 둔 자리(CSS px)에 놓는다. 열기 전에 불러도 자리를 기억한다
    @objc func show(_ call: CAPPluginCall) {
        let rect = CGRect(x: call.getDouble("x") ?? 0, y: call.getDouble("y") ?? 0, width: max(call.getDouble("width") ?? 0, 0), height: max(call.getDouble("height") ?? 0, 0))
        onMain {
            guard self.trustedCaller() else { call.reject("not_allowed"); return }
            self.wanted = rect
            self.visible = true
            self.layoutWebs()
            call.resolve()
        }
    }

    @objc func hide(_ call: CAPPluginCall) {
        onMain { self.visible = false; self.layoutWebs(); call.resolve() }
    }

    /// 닫기 — 화면을 모두 치운다(로그인 상태는 휴대폰에 남는다)
    @objc func close(_ call: CAPPluginCall) {
        onMain {
            for web in self.webs { web.stopLoading(); web.removeFromSuperview() }
            self.webs = []
            self.agentTurn = true
            self.paused = false
            self.visible = false
            call.resolve()
        }
    }

    // MARK: 사이트가 하는 것

    public func webView(_ webView: WKWebView, decidePolicyFor action: WKNavigationAction, decisionHandler: @escaping (WKNavigationActionPolicy) -> Void) {
        guard let url = action.request.url else { decisionHandler(.cancel); return }
        let scheme = url.scheme?.lowercased() ?? ""
        if ["http", "https", "about", "blob", "data"].contains(scheme) {
            // 맨 위 화면의 주소만 규칙을 본다(사이트 안 작은 창은 사이트가 정한다)
            // 열 때는 늘 stayInWeb — 이 화면 안에서 열고 그 회사 앱(유니버설 링크)으로 넘기지 않는다
            let main = action.targetFrame?.isMainFrame ?? true
            if !main || Self.openable(url) { decisionHandler(Self.stayInWeb); return }
            decisionHandler(.cancel)
            // http 로 보냈다 — 같은 주소의 https 로(상한까지). 아니면 열지 않는다
            if let secure = Self.upgraded(url), upgrades < Self.maxUpgrades { upgrades += 1; webView.load(URLRequest(url: secure)) }
            return
        }
        // 다른 앱(전화 · 간편인증 앱 · 앱 스토어) — 손님 차례에 손님이 방금 누른 것만 연다. 사이트가 스스로 부른 앱 주소는 열지 않고 웹 화면에 남는다
        decisionHandler(.cancel)
        if Self.customerChose(agentTurn: agentTurn, paused: paused, linkTapped: action.navigationType == .linkActivated, lastTouch: lastTouch, now: Date()) {
            UIApplication.shared.open(url)
        }
    }

    /// 새 창(본인인증 창 등) — 지금 화면 위에 쌓는다. 사이트가 닫으면(window.close) 치운다
    public func webView(_ webView: WKWebView, createWebViewWith configuration: WKWebViewConfiguration, for action: WKNavigationAction, windowFeatures: WKWindowFeatures) -> WKWebView? {
        guard webs.count < 4, let url = action.request.url, Self.openable(url) || url.absoluteString.isEmpty else { return nil }
        return makeWeb(configuration)
    }

    public func webViewDidClose(_ webView: WKWebView) {
        guard webs.count > 1, let index = webs.firstIndex(of: webView), index > 0 else { return }
        webView.removeFromSuperview()
        webs.remove(at: index)
    }

    public func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) { upgrades = 0 }

    public func webViewWebContentProcessDidTerminate(_ webView: WKWebView) { webView.reload() }

    /// 사이트의 알림창 — 손님에게 보이고 손님 차례로(에이전트는 알림창을 누르지 않는다)
    private func ask(_ message: String, cancel: Bool, field: Bool = false, value: String? = nil, done: @escaping (Bool, String?) -> Void) {
        humanTakes()
        guard let host = bridge?.viewController else { done(false, nil); return }
        let alert = UIAlertController(title: nil, message: message, preferredStyle: .alert)
        if field { alert.addTextField { $0.text = value } }
        if cancel { alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in done(false, nil) }) }
        alert.addAction(UIAlertAction(title: "확인", style: .default) { _ in done(true, alert.textFields?.first?.text) })
        (host.presentedViewController ?? host).present(alert, animated: true)
    }

    public func webView(_ webView: WKWebView, runJavaScriptAlertPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping () -> Void) {
        ask(message, cancel: false) { _, _ in completionHandler() }
    }

    public func webView(_ webView: WKWebView, runJavaScriptConfirmPanelWithMessage message: String, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (Bool) -> Void) {
        ask(message, cancel: true) { ok, _ in completionHandler(ok) }
    }

    public func webView(_ webView: WKWebView, runJavaScriptTextInputPanelWithPrompt prompt: String, defaultText: String?, initiatedByFrame frame: WKFrameInfo, completionHandler: @escaping (String?) -> Void) {
        ask(prompt, cancel: true, field: true, value: defaultText) { ok, text in completionHandler(ok ? text : nil) }
    }
}

/// 손님의 손가락이 화면에 닿았는가 — 사이트의 동작은 그대로 두고(누름을 빼앗지 않는다) 알리기만 한다
final class TouchWatch: UIGestureRecognizer, UIGestureRecognizerDelegate {
    var onTouch: (() -> Void)?

    init() {
        super.init(target: nil, action: nil)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) {
        onTouch?()
        state = .failed
    }

    func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
