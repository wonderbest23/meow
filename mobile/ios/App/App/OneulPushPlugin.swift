import UIKit
import Capacitor
import UserNotifications
import WidgetKit
#if canImport(ActivityKit)
import ActivityKit
#endif

/*
 * 앱 알림(푸시) · 진행 표시 — 웹 화면(oneulstart.com)이 부르는 네이티브 부품. 규칙은 서버 lib/push(시험 scripts/app-push.test.ts).
 * 근거: 명세 04 1장(알림) · 2장(진행 표시) · 06 6장.
 *   registration     기기 번호(처음 실행 때 만든 무작위) · 푸시 토큰 · 진행 표시 가능 · 시작 토큰(17.2+) — 웹이 POST /api/push/devices 로 보낸다
 *   requestPermission 운영체제 알림 권한 묻기(웹이 '처음 일을 맡긴 직후' 한 번 부른다 — 06 6-1)
 *   setAccount       계정 꼬리표 — 받은 알림의 account 가 다르면 띄우지 않는다(04 1-1). 비우면 로그아웃
 *   activityTokens   진행 표시마다 생긴 갱신 토큰(웹이 POST /api/push/displays 로 보낸다)
 *   reconcile        앱을 열 때 서버 목록과 맞추기 — 목록에 없는 진행 표시는 지우고, 더 새 번호만 다시 그린다(04 2-6)
 *   clear            로그아웃 — 진행 표시 · 받은 알림을 지우고 꼬리표를 비운다
 * 우리 사이트(https://oneulstart.com)에서 온 호출만 받는다.
 */
enum OneulLinks {
    static let site = "https://oneulstart.com"
    static var pending: URL?

    /// 알림 · 위젯이 여는 곳 — 우리 사이트 주소 또는 oneulstart://chat 만(04 1-5: 자기 주소만). 그 밖은 버린다
    static func target(_ raw: String?) -> URL? {
        guard let raw, let url = URL(string: raw) else { return nil }
        if url.scheme == "oneulstart" { return url.host == "chat" ? URL(string: site + "/plan/talk") : nil }
        guard url.scheme == "https", url.host?.lowercased() == "oneulstart.com", url.user == nil, url.password == nil, url.port == nil else { return nil }
        return url
    }

    static func open(_ url: URL) {
        pending = url
        NotificationCenter.default.post(name: .oneulOpenLink, object: url)
    }

    static func isTrustedCaller(_ url: URL?) -> Bool {
        guard let url, let host = url.host?.lowercased() else { return false }
        #if DEBUG
        if host == "localhost" { return true }
        #endif
        return url.scheme == "https" && (host == "oneulstart.com" || host == "www.oneulstart.com")
    }
}

extension Notification.Name {
    static let oneulOpenLink = Notification.Name("oneulOpenLink")
    static let oneulPushToken = Notification.Name("oneulPushToken")
    static let oneulVaultChanged = Notification.Name("oneulVaultChanged")
}

/// 받은 알림 다루기 — 다른 계정 것은 띄우지 않고, 앱이 앞에 떠 있으면 띄우지 않는다(04 1-1 · 1-6). 누르면 그 주소(우리 사이트만)
final class OneulPushCenter: NSObject, UNUserNotificationCenterDelegate {
    static let shared = OneulPushCenter()
    static let accountKey = "oneul.push.account"

    static func accountMatches(_ info: [AnyHashable: Any]) -> Bool {
        guard let mine = UserDefaults.standard.string(forKey: accountKey), !mine.isEmpty else { return false }
        return (info["account"] as? String) == mine
    }

    // 앱이 앞에 있을 때만 불린다 — 화면 안 카드로 충분하므로 띄우지 않는다
    func userNotificationCenter(_ center: UNUserNotificationCenter, willPresent notification: UNNotification, withCompletionHandler completionHandler: @escaping (UNNotificationPresentationOptions) -> Void) {
        completionHandler([])
    }

    static let adCategory = "AD_NOTICE"
    static let adOptOutAction = "AD_OPT_OUT"
    private static let threadPattern = try! NSRegularExpression(pattern: "^[A-Za-z0-9:_-]{1,90}$")

    static func registerCategories() {
        let optOut = UNNotificationAction(identifier: adOptOutAction, title: "광고성 정보 수신거부", options: [.foreground])
        UNUserNotificationCenter.current().setNotificationCategories([UNNotificationCategory(identifier: adCategory, actions: [optOut], intentIdentifiers: [], options: [])])
    }

    static func validThread(_ value: String?) -> String? {
        guard let value, threadPattern.firstMatch(in: value, range: NSRange(value.startIndex..., in: value)) != nil else { return nil }
        return value
    }

    /// 그 대화 묶음(thread-id)의 받은 알림을 지운다 — 구현(앱 코드: trigger=read 를 받은 기기는 그 방 알림을 지운다, rx7.java)
    static func clearThread(_ thread: String, done: (() -> Void)? = nil) {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { shown in
            let ids = shown.filter { $0.request.content.threadIdentifier == thread }.map { $0.request.identifier }
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers: ids) }
            done?()
        }
    }

    /// 조용한 푸시 — kind=read 면 그 대화 알림 지우기, kind=secure 면 웹 화면에 금고 다시 읽기. 다른 계정 것은 버린다
    static func handleSilent(_ info: [AnyHashable: Any], done: @escaping (Bool) -> Void) {
        guard accountMatches(info) else { done(false); return }
        switch info["kind"] as? String {
        case "read":
            guard let thread = validThread(info["thread_id"] as? String) else { done(false); return }
            clearThread(thread) { done(true) }
        case "secure":
            DispatchQueue.main.async { NotificationCenter.default.post(name: .oneulVaultChanged, object: info["secure"] as? String ?? "") }
            done(true)
        default:
            done(false)
        }
    }

    func userNotificationCenter(_ center: UNUserNotificationCenter, didReceive response: UNNotificationResponse, withCompletionHandler completionHandler: @escaping () -> Void) {
        let info = response.notification.request.content.userInfo
        if Self.accountMatches(info) {
            // 수신거부 단추는 알림 설정의 광고 받기 줄로, 그 밖은 알림의 주소로(우리 사이트만)
            let raw = response.actionIdentifier == Self.adOptOutAction ? (info["opt_out"] as? String ?? "\(OneulLinks.site)/plan/my/alerts#promo") : info["deeplink"] as? String
            if let url = OneulLinks.target(raw) { OneulLinks.open(url) }
        }
        // 알림 화면 금고 사건(새 기기 연결 요청)도 웹 화면이 금고를 다시 읽게
        if info["kind"] as? String == "secure" { NotificationCenter.default.post(name: .oneulVaultChanged, object: info["secure"] as? String ?? "") }
        completionHandler()
    }
}

public class OneulPushPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OneulPushPlugin"
    public let jsName = "OneulPush"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "registration", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAccount", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "activityTokens", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "reconcile", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clearThread", returnType: CAPPluginReturnPromise),
    ]
    private static let deviceKey = "oneul.push.deviceId"
    private static let tokensKey = "oneul.push.activityTokens"
    private static let dismissedKey = "oneul.push.dismissed"
    /// 손님이 밀어서 지운 진행 표시는 48시간 동안 다시 띄우지 않는다(04 2-4)
    private static let dismissedKeepS: TimeInterval = 48 * 3600

    private func trusted(_ call: CAPPluginCall) -> Bool {
        if OneulLinks.isTrustedCaller(bridge?.webView?.url) { return true }
        call.reject("not_allowed")
        return false
    }

    public override func load() {
        if #available(iOS 16.1, *) { watchActivities() }
        NotificationCenter.default.addObserver(forName: .oneulVaultChanged, object: nil, queue: .main) { [weak self] note in
            self?.notifyListeners("vault", data: ["event": note.object as? String ?? ""])
        }
    }

    /// 이 기기에서 작업 대화를 열었다 — 그 대화의 받은 알림을 지운다
    @objc func clearThread(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        guard let thread = OneulPushCenter.validThread(call.getString("threadId")) else { call.resolve(); return }
        OneulPushCenter.clearThread(thread) { call.resolve() }
    }

    static func deviceId() -> String {
        if let saved = UserDefaults.standard.string(forKey: deviceKey) { return saved }
        let made = UUID().uuidString.lowercased()
        UserDefaults.standard.set(made, forKey: deviceKey)
        return made
    }

    @objc func registration(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        var observer: NSObjectProtocol?
        var finished = false
        let finish: (String?) -> Void = { token in
            DispatchQueue.main.async {
                guard !finished else { return }
                finished = true
                if let observer { NotificationCenter.default.removeObserver(observer) }
                guard let token else { call.reject("no_token"); return }
                UNUserNotificationCenter.current().getNotificationSettings { settings in
                    var body: [String: Any] = [
                        "deviceId": Self.deviceId(), "token": token, "platform": "ios",
                        "appBuild": Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "",
                        "taskProgress": Self.progressAllowed(), "contentHidden": false,
                        "permission": Self.permissionName(settings.authorizationStatus),
                    ]
                    if let start = Self.startToken() { body["startToken"] = start }
                    call.resolve(body)
                }
            }
        }
        observer = NotificationCenter.default.addObserver(forName: .oneulPushToken, object: nil, queue: .main) { note in finish(note.object as? String) }
        DispatchQueue.main.async { UIApplication.shared.registerForRemoteNotifications() }
        DispatchQueue.main.asyncAfter(deadline: .now() + 15) { finish(nil) }
    }

    @objc func requestPermission(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        UNUserNotificationCenter.current().requestAuthorization(options: [.alert, .sound, .badge]) { granted, _ in
            call.resolve(["granted": granted])
        }
    }

    @objc func setAccount(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        let account = call.getString("account") ?? ""
        if account.range(of: "^[0-9a-f]{24}$", options: .regularExpression) != nil { UserDefaults.standard.set(account, forKey: OneulPushCenter.accountKey) }
        else { UserDefaults.standard.removeObject(forKey: OneulPushCenter.accountKey) }
        call.resolve()
    }

    @objc func activityTokens(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        let tokens = UserDefaults.standard.array(forKey: Self.tokensKey) as? [[String: String]] ?? []
        UserDefaults.standard.removeObject(forKey: Self.tokensKey)
        call.resolve(["deviceId": Self.deviceId(), "tokens": tokens])
    }

    @objc func reconcile(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        let displays = call.getArray("displays") as? [[String: Any]] ?? []
        if #available(iOS 16.1, *) {
            Task { await self.reconcileActivities(displays); call.resolve() }
        } else { call.resolve() }
    }

    @objc func clear(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        UserDefaults.standard.removeObject(forKey: OneulPushCenter.accountKey)
        UNUserNotificationCenter.current().removeAllDeliveredNotifications()
        if #available(iOS 16.1, *) {
            Task {
                for activity in Activity<WorkActivityAttributes>.activities { await activity.end(dismissalPolicy: .immediate) }
                call.resolve()
            }
        } else { call.resolve() }
    }

    // MARK: - 진행 표시

    static func progressAllowed() -> Bool {
        if #available(iOS 16.1, *) { return ActivityAuthorizationInfo().areActivitiesEnabled }
        return false
    }

    static func startToken() -> String? {
        if #available(iOS 17.2, *), let data = Activity<WorkActivityAttributes>.pushToStartToken { return data.map { String(format: "%02x", $0) }.joined() }
        return nil
    }

    static func permissionName(_ status: UNAuthorizationStatus) -> String {
        switch status {
        case .authorized, .provisional, .ephemeral: return "granted"
        case .denied: return "denied"
        default: return "prompt"
        }
    }

    private func rememberToken(displayId: String, token: Data) {
        let hex = token.map { String(format: "%02x", $0) }.joined()
        var tokens = UserDefaults.standard.array(forKey: Self.tokensKey) as? [[String: String]] ?? []
        tokens.removeAll { $0["displayId"] == displayId }
        tokens.append(["displayId": displayId, "token": hex])
        UserDefaults.standard.set(Array(tokens.suffix(20)), forKey: Self.tokensKey)
        notifyListeners("activityToken", data: ["deviceId": Self.deviceId(), "displayId": displayId, "token": hex])
    }

    private static func dismissed() -> [String: Double] {
        let now = Date().timeIntervalSince1970
        return (UserDefaults.standard.dictionary(forKey: dismissedKey) as? [String: Double] ?? [:]).filter { now - $0.value < dismissedKeepS }
    }

    @available(iOS 16.1, *)
    private func watch(_ activity: Activity<WorkActivityAttributes>) {
        let displayId = activity.attributes.displayId
        Task { for await token in activity.pushTokenUpdates { self.rememberToken(displayId: displayId, token: token) } }
        Task {
            for await state in activity.activityStateUpdates where state == .dismissed {
                var memory = Self.dismissed()
                memory[displayId] = Date().timeIntervalSince1970
                UserDefaults.standard.set(memory, forKey: Self.dismissedKey)
            }
        }
    }

    @available(iOS 16.1, *)
    private func watchActivities() {
        for activity in Activity<WorkActivityAttributes>.activities { watch(activity) }
        // 서버가 시작 토큰으로 띄운 진행 표시(17.2+)도 여기로 들어온다
        Task { for await activity in Activity<WorkActivityAttributes>.activityUpdates { self.watch(activity) } }
    }

    @available(iOS 16.1, *)
    static func state(from content: [String: Any], stamp: Int, account: String) -> WorkActivityAttributes.ContentState {
        WorkActivityAttributes.ContentState(
            headline: content["headline"] as? String ?? "", detail: content["detail"] as? String ?? "",
            tone: content["tone"] as? String ?? "normal", badge: content["badge"] as? String ?? "",
            glyph: content["glyph"] as? String ?? "none", siteHost: content["siteHost"] as? String ?? "",
            progress: (content["progress"] as? NSNumber)?.doubleValue ?? 0, marks: (content["marks"] as? [NSNumber])?.map { $0.doubleValue } ?? [],
            complete: content["complete"] as? Bool ?? false, stamp: stamp, account: account)
    }

    @available(iOS 16.1, *)
    private func reconcileActivities(_ displays: [[String: Any]]) async {
        let account = UserDefaults.standard.string(forKey: OneulPushCenter.accountKey) ?? ""
        var wanted: [String: (Int, [String: Any])] = [:]
        for item in displays {
            guard let id = item["displayId"] as? String, id.hasPrefix("work:"), let content = item["content"] as? [String: Any] else { continue }
            wanted[id] = ((item["stamp"] as? NSNumber)?.intValue ?? 0, content)
        }
        // 서버 목록에 없는 진행 표시는 유령 — 지운다
        for activity in Activity<WorkActivityAttributes>.activities {
            guard let (stamp, content) = wanted[activity.attributes.displayId] else { await activity.end(dismissalPolicy: .immediate); continue }
            wanted.removeValue(forKey: activity.attributes.displayId)
            if stamp > activity.contentState.stamp { await activity.update(using: Self.state(from: content, stamp: stamp, account: account)) }
        }
        // 이 기기에 없는 진행 중 표시는 새로 띄운다 — 손님이 밀어서 지운 것은 빼고
        let swiped = Self.dismissed()
        guard ActivityAuthorizationInfo().areActivitiesEnabled else { return }
        for (id, (stamp, content)) in wanted where swiped[id] == nil {
            _ = try? Activity.request(attributes: WorkActivityAttributes(displayId: id), contentState: Self.state(from: content, stamp: stamp, account: account), pushType: .token)
        }
    }

    /// 홈 화면 위젯이 읽는 스냅숏(04 6장) — 대화 상대 이름 · 얼굴. 앱 묶음 공유 폴더가 없으면(권한을 켜기 전) 위젯은 기본값을 쓴다
    static func writeWidgetSnapshot() {
        guard let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: "group.com.oneulstart.app")?.appendingPathComponent("home-screen-widget") else { return }
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let snapshot: [String: Any] = ["name": "오늘창업", "bodyKind": "portrait", "bodyHex": "#FFFFFF"]
        if let data = try? JSONSerialization.data(withJSONObject: snapshot) {
            try? data.write(to: folder.appendingPathComponent("snapshot.json"), options: .atomic)
            WidgetCenter.shared.reloadAllTimelines()
        }
    }
}
