import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()
        // 앱 잠금이 켜져 있으면 처음 열 때부터 가린다(OneulDevicePlugin.swift)
        OneulAppLock.shared.lock(window)

        // 위젯 · 진행 표시를 눌러 앱이 처음 열렸을 때(oneulstart://chat)
        if let url = connectionOptions.urlContexts.first?.url, let target = OneulLinks.target(url.absoluteString) { OneulLinks.pending = target }
        // 메일 · 문자의 oneulstart.com/plan/talk 링크(유니버설 링크)로 앱이 처음 열렸을 때
        if let url = connectionOptions.userActivities.first(where: { $0.activityType == NSUserActivityTypeBrowsingWeb })?.webpageURL, let target = OneulLinks.target(url.absoluteString) { OneulLinks.pending = target }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        // 위젯 · 진행 표시의 oneulstart://chat → 대화 화면, oneulstart://call → 음성 대화
        if let url = URLContexts.first?.url, url.scheme == "oneulstart", let target = OneulLinks.target(url.absoluteString) { OneulLinks.open(target); return }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func sceneDidBecomeActive(_ scene: UIScene) {
        OneulAppLock.shared.unlockIfNeeded()
        // 다른 앱에서 공유 받아 둔 것이 있으면 대화 화면으로(공유 확장 OneulShare → OneulShareIn.swift)
        OneulShareIn.arrivedIfPending()
    }

    func sceneDidEnterBackground(_ scene: UIScene) {
        OneulAppLock.shared.lock(window)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        // 유니버설 링크(applinks:oneulstart.com) — 우리 사이트 주소만 대화 화면에서 연다
        if userActivity.activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity.webpageURL, let target = OneulLinks.target(url.absoluteString) { OneulLinks.open(target); return }
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
