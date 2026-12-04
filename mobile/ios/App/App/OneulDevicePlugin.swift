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
 *   '앱을 열 때 확인' — 처음 열 때와 뒤에 있다가 다시 앞으로 올 때. 잠긴 동안은 우리 시작 화면(LaunchScreen)으로 가린다.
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
        let view = UIStoryboard(name: "LaunchScreen", bundle: nil).instantiateInitialViewController()?.view ?? UIView()
        view.backgroundColor = view.backgroundColor ?? .black
        view.frame = window.bounds
        view.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        view.isUserInteractionEnabled = true
        view.accessibilityLabel = "앱 잠금 — 눌러서 풀기"
        view.addGestureRecognizer(UITapGestureRecognizer(target: self, action: #selector(retry)))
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
        LAContext().evaluatePolicy(.deviceOwnerAuthentication, localizedReason: "앱 잠금을 풀어요") { ok, _ in
            DispatchQueue.main.async {
                self.authenticating = false
                if ok { self.remove() }
            }
        }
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
    ]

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
