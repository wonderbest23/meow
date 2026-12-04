import UIKit
import Capacitor

class SceneDelegate: UIResponder, UIWindowSceneDelegate {
    var window: UIWindow?

    func scene(_ scene: UIScene, willConnectTo session: UISceneSession, options connectionOptions: UIScene.ConnectionOptions) {
        guard let windowScene = scene as? UIWindowScene else { return }

        window = UIWindow(windowScene: windowScene)
        window?.rootViewController = MainViewController()
        window?.makeKeyAndVisible()

        // 위젯 · 진행 표시를 눌러 앱이 처음 열렸을 때(oneulstart://chat)
        if let url = connectionOptions.urlContexts.first?.url, let target = OneulLinks.target(url.absoluteString) { OneulLinks.pending = target }
        SceneDelegateProxy.shared.scene(scene, willConnectTo: session, options: connectionOptions)
    }

    func scene(_ scene: UIScene, openURLContexts URLContexts: Set<UIOpenURLContext>) {
        // 위젯 · 진행 표시의 oneulstart://chat → 대화 화면
        if let url = URLContexts.first?.url, url.scheme == "oneulstart", let target = OneulLinks.target(url.absoluteString) { OneulLinks.open(target); return }
        SceneDelegateProxy.shared.scene(scene, openURLContexts: URLContexts)
    }

    func scene(_ scene: UIScene, continue userActivity: NSUserActivity) {
        SceneDelegateProxy.shared.scene(scene, continue: userActivity)
    }
}
