import UIKit
import AVFoundation
import LocalAuthentication
import Capacitor

/*
 * 기기 부품(앱 새 버전 2단계) — 앱 잠금 · 마이크 권한. 웹 쪽: lib/native-device.ts. 규칙 시험: scripts/app-device.test.ts
 *
 * 앱 잠금(명세 10 의 12-3 실측):
 *   앱 자체 비밀번호는 없다. 기기 잠금(Face ID · 암호)을 빌려 쓴다(.deviceOwnerAuthentication).
 *   기기에 화면 잠금이 없으면 켜지지 않는다 → 웹이 아래 검정 토스트 한 줄을 보인다(reason "no_device_lock").
 *   '앱을 열 때 확인' — 처음 열 때와 뒤에 있다가 다시 앞으로 올 때. 잠긴 동안은 잠긴 앱 화면(구현(앱 코드): 23 문서 C-1 — 바탕 surfaceScreen ·
 *   자물쇠 방패 44 · 제목 17 semibold · 캡슐 [잠금 해제] 높이 44 · 좌우 32 · 16 semibold · 세로 간격 24 · 인증 창 제목 '본인 확인')으로 가린다.
 *   잠긴 앱 화면 자체는 실측이 없다(참고 앱에서 못 봄) — 새 모양을 만들지 않고 이미 있는 시작 화면을 쓴다.
 * 마이크(명세 10 의 12-6 실측): 누르면 앱 설명 없이 곧바로 시스템 권한 창. 거절하면 아무 안내 없음.
 *   다시 물을 수 없는 상태(아이폰은 한 번 거절한 뒤)에서 누르면 앱 안내 창 — 제목 · 설명 + [취소] [설정 열기].
 */
final class OneulAppLock: NSObject {
    static let shared = OneulAppLock()
    static let key = "oneul.appLock"

    private var cover: UIView?
    private var needsAuth = false
    private var authenticating = false

    var enabled: Bool {
        get { UserDefaults.standard.bool(forKey: Self.key) }
        set { UserDefaults.standard.set(newValue, forKey: Self.key) }
    }

    /// 기기에 화면 잠금(암호)이 있는지 — 없으면 앱 잠금을 켜지 않는다
    static var deviceSecure: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: nil) }

    /// 처음 열 때 · 뒤로 갈 때 — 켜져 있으면 가린다(앱 전환 화면에도 내용이 보이지 않는다)
    func lock(_ window: UIWindow?) {
        guard enabled, !authenticating, let window else { return }
        needsAuth = true
        guard cover == nil else { return }
        let view = Self.lockedView(target: self, action: #selector(retry))
        view.frame = window.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        window.addSubview(view)
        cover = view
    }

    /// 앞으로 왔을 때 — 가려져 있으면 한 번 묻는다. 취소하면 가린 채로 두고, 가린 화면을 누르면 다시 묻는다(되풀이해 묻지 않는다)
    func unlockIfNeeded() {
        guard cover != nil, needsAuth, !authenticating else { return }
        needsAuth = false
        guard Self.deviceSecure else {
            // 켠 뒤 기기 잠금을 지웠다 — 확인할 수단이 없어 갇히지 않게 풀고 끈다
            enabled = false
            remove()
            return
        }
        authenticating = true
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "본인 확인") { ok, _ in
            DispatchQueue.main.async {
                self.authenticating = false
                if ok { self.remove() }
            }
        }
    }

    /// 잠긴 앱 화면 — 값은 23 문서 C-1(코드 그대로). 색은 밝음/어두움 토큰 surfaceScreen #FFFFFF/#101114 · textPrimary #000000/#F4F5F7 · actionPrimary 같음 · textInverse #FFFFFF/#101114
    static func lockedView(target: Any, action: Selector) -> UIView {
        let dyn = { (light: UInt32, dark: UInt32) in UIColor { $0.userInterfaceStyle == .dark ? UIColor(hex: dark) : UIColor(hex: light) } }
        let screen = dyn(0xFFFFFF, 0x101114), ink = dyn(0x000000, 0xF4F5F7), inverse = dyn(0xFFFFFF, 0x101114)
        let view = UIView()
        view.backgroundColor = screen
        view.isUserInteractionEnabled = true
        let icon = UIImageView(image: UIImage(systemName: "lock.shield.fill"))
        icon.tintColor = ink
        icon.contentMode = .scaleAspectFit
        icon.widthAnchor.constraint(equalToConstant: 44).isActive = true
        icon.heightAnchor.constraint(equalToConstant: 44).isActive = true
        let title = UILabel()
        title.text = "오늘창업이 잠겨 있어요"
        title.font = .systemFont(ofSize: 17, weight: .semibold)
        title.textColor = ink
        title.textAlignment = .center
        title.numberOfLines = 0
        let button = UIButton(type: .system)
        button.setTitle("잠금 해제", for: .normal)
        button.titleLabel?.font = .systemFont(ofSize: 16, weight: .semibold)
        button.setTitleColor(inverse, for: .normal)
        button.backgroundColor = ink
        button.layer.cornerRadius = 22
        button.contentEdgeInsets = UIEdgeInsets(top: 0, left: 32, bottom: 0, right: 32)
        button.heightAnchor.constraint(equalToConstant: 44).isActive = true
        button.addTarget(target, action: action, for: .touchUpInside)
        let stack = UIStackView(arrangedSubviews: [icon, title, button])
        stack.axis = .vertical
        stack.alignment = .center
        stack.spacing = 24
        stack.translatesAutoresizingMaskIntoConstraints = false
        view.addSubview(stack)
        NSLayoutConstraint.activate([
            stack.centerXAnchor.constraint(equalTo: view.centerXAnchor),
            stack.centerYAnchor.constraint(equalTo: view.centerYAnchor),
            stack.leadingAnchor.constraint(greaterThanOrEqualTo: view.leadingAnchor, constant: 32),
        ])
        return view
    }

    @objc private func retry() {
        needsAuth = true
        unlockIfNeeded()
    }

    private func remove() {
        cover?.removeFromSuperview()
        cover = nil
    }
}

public class OneulDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "OneulDevicePlugin"
    public let jsName = "OneulDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "appLock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setAppLock", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "microphone", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "callShow", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "callHide", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeShared", returnType: CAPPluginReturnPromise),
    ]
    private var shareObserver: NSObjectProtocol?

    /// 공유 받은 것을 둔 채 앱이 앞으로 왔다(OneulShareIn.arrivedIfPending) — 대화 화면이면 신호만(쓰던 글 그대로), 아니면 대화 화면을 연다
    /// (로그인 전이면 로그인 안내 → 로그인 뒤 대화 화면이 꺼낸다 — lib/talk/share-in.ts)
    override public func load() {
        shareObserver = NotificationCenter.default.addObserver(forName: .oneulShareIn, object: nil, queue: .main) { [weak self] _ in
            guard let self else { return }
            let path = self.bridge?.webView?.url?.path ?? ""
            if path == "/plan/talk" || path == "/plan/talk/" { self.notifyListeners("shareIn", data: [:]) }
            else if let talk = OneulLinks.target("oneulstart://chat") { OneulLinks.open(talk) }
        }
    }

    /// 다른 앱에서 공유 받아 둔 것 꺼내기(대화 화면) — 꺼내면 지운다. 없거나 한 시간 지났으면 빈 답
    @objc func takeShared(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        call.resolve(OneulShareIn.take() ?? [:])
    }

    /// 이 앱의 설정 화면 열기 — 알림을 거절한 뒤 '설정 열기'(23 문서 C-11 알림 묻기 전 화면 틀).
    /// target "notifications"(참고 앱 코드 os_settings: notifications · 내 설정 › 알림의 꺼짐 안내 줄) — iOS 16 부터는 이 앱의 알림 설정 화면, 그 전은 앱 설정 화면
    @objc func openSettings(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        let notifications = call.getString("target") == "notifications"
        DispatchQueue.main.async {
            var link = UIApplication.openSettingsURLString
            if notifications, #available(iOS 16.0, *) { link = UIApplication.openNotificationSettingsURLString }
            if let url = URL(string: link) { UIApplication.shared.open(url) }
            call.resolve()
        }
    }

    /// 통화 중 표시 — 구현(다른 길): 안드로이드는 계속 떠 있는 통화 알림(명세 04 5장), 아이폰은 CallKit(VoIP 푸시 · 통화 기록)을 쓰지 않고
    /// 통화 화면 안 상태 줄 + 앱을 나가면 시스템 마이크 표시(주황 점)로 대신한다. 웹 쪽은 두 플랫폼 같은 이름으로 부른다
    @objc func callShow(_ call: CAPPluginCall) { guard trusted(call) else { return }; call.resolve() }
    @objc func callHide(_ call: CAPPluginCall) { guard trusted(call) else { return }; call.resolve() }

    private func trusted(_ call: CAPPluginCall) -> Bool {
        guard OneulLinks.isTrustedCaller(bridge?.webView?.url) else { call.reject("우리 사이트에서만 쓸 수 있어요"); return false }
        return true
    }

    @objc func appLock(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        call.resolve(["enabled": OneulAppLock.shared.enabled, "available": OneulAppLock.deviceSecure])
    }

    @objc func setAppLock(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        let want = call.getBool("enabled") ?? false
        if want && !OneulAppLock.deviceSecure {
            OneulAppLock.shared.enabled = false
            call.resolve(["enabled": false, "reason": "no_device_lock"])
            return
        }
        OneulAppLock.shared.enabled = want
        call.resolve(["enabled": want])
    }

    @objc func microphone(_ call: CAPPluginCall) {
        guard trusted(call) else { return }
        switch Self.micState() {
        case .granted:
            call.resolve(["granted": true])
        case .undetermined:
            // 앱 설명 없이 곧바로 시스템 권한 창. 거절해도 아무 안내 없이 돌아간다
            Self.requestMic { ok in call.resolve(["granted": ok]) }
        case .denied:
            DispatchQueue.main.async { self.micOff(call) }
        }
    }

    private enum Mic { case granted, undetermined, denied }

    private static func micState() -> Mic {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return .granted
            case .undetermined: return .undetermined
            default: return .denied
            }
        }
        switch AVAudioSession.sharedInstance().recordPermission {
        case .granted: return .granted
        case .undetermined: return .undetermined
        default: return .denied
        }
    }

    private static func requestMic(_ done: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { ok in DispatchQueue.main.async { done(ok) } }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { ok in DispatchQueue.main.async { done(ok) } }
        }
    }

    /// 다시 물을 수 없을 때만 — 앱 안내 창(제목 · 설명 + [취소] [설정 열기])
    private func micOff(_ call: CAPPluginCall) {
        let alert = UIAlertController(title: "마이크가 꺼져 있어요", message: "설정에서 마이크 접근을 허용해 주세요.", preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "취소", style: .cancel) { _ in call.resolve(["granted": false]) })
        alert.addAction(UIAlertAction(title: "설정 열기", style: .default) { _ in
            if let url = URL(string: UIApplication.openSettingsURLString) { UIApplication.shared.open(url) }
            call.resolve(["granted": false])
        })
        guard let presenter = bridge?.viewController else { call.resolve(["granted": false]); return }
        presenter.present(alert, animated: true)
    }
}

private extension UIColor {
    convenience init(hex: UInt32) {
        self.init(red: CGFloat((hex >> 16) & 0xFF) / 255, green: CGFloat((hex >> 8) & 0xFF) / 255, blue: CGFloat(hex & 0xFF) / 255, alpha: 1)
    }
}
