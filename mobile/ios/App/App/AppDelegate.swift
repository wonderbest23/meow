import UIKit
import Capacitor
import WebKit
import UserNotifications
#if canImport(ActivityKit)
import ActivityKit
#endif

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {

    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        // 받은 알림 다루기(다른 계정 것 · 앱이 앞에 있을 때는 띄우지 않음, 누르면 우리 사이트 주소만) — OneulPushPlugin.swift
        UNUserNotificationCenter.current().delegate = OneulPushCenter.shared
        // 홈 화면 위젯이 읽는 스냅숏(대화 상대 이름 · 얼굴)
        OneulPushPlugin.writeWidgetSnapshot()
        #if DEBUG
        // 시뮬레이터 캡처용(개발 빌드만): 실행 인자 -OneulDemoActivity 면 예시 진행 표시 하나를 띄운다
        if #available(iOS 16.1, *), ProcessInfo.processInfo.arguments.contains("-OneulDemoActivity") {
            let state = WorkActivityAttributes.ContentState(headline: "계속해도 되는지 확인해 주세요", detail: "예시 가게몰 · 주문서", tone: "attention", badge: "2/4", glyph: "approval", siteHost: "예시 가게몰", progress: 0.5, marks: [0.25, 0.5, 0.75], complete: false, stamp: 1, account: "")
            DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
                do { _ = try Activity.request(attributes: WorkActivityAttributes(displayId: "work:demo"), contentState: state, pushType: nil); NSLog("OneulDemo activity started") }
                catch { NSLog("OneulDemo activity failed: \(error)") }
            }
        }
        #endif
        return true
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .oneulPushToken, object: deviceToken.map { String(format: "%02x", $0) }.joined())
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .oneulPushToken, object: nil)
    }

    func applicationWillResignActive(_ application: UIApplication) {
        // Sent when the application is about to move from active to inactive state. This can occur for certain types of temporary interruptions (such as an incoming phone call or SMS message) or when the user quits the application and it begins the transition to the background state.
        // Use this method to pause ongoing tasks, disable timers, and invalidate graphics rendering callbacks. Games should use this method to pause the game.
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
        // Use this method to release shared resources, save user data, invalidate timers, and store enough application state information to restore your application to its current state in case it is terminated later.
        // If your application supports background execution, this method is called instead of applicationWillTerminate: when the user quits.
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
        // Called as part of the transition from the background to the active state; here you can undo many of the changes made on entering the background.
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
        // Restart any tasks that were paused (or not yet started) while the application was inactive. If the application was previously in the background, optionally refresh the user interface.
    }

    func applicationWillTerminate(_ application: UIApplication) {
        // Called when the application is about to terminate. Save data if appropriate. See also applicationDidEnterBackground:.
    }

    func application(_ application: UIApplication,
                     configurationForConnecting connectingSceneSession: UISceneSession,
                     options: UIScene.ConnectionOptions) -> UISceneConfiguration {
        let config = UISceneConfiguration(name: "Default Configuration",
                                          sessionRole: connectingSceneSession.role)
        config.delegateClass = SceneDelegate.self
        return config
    }
}

/// 앱 화면 — 아이폰 상태바·홈 막대 자리(안전 영역)를 페이지 바탕색으로 칠한다.
/// Capacitor 는 이 자리를 한 가지 색(설정의 backgroundColor)으로 고정해서, 흰 화면 위아래에 검은 띠가 생겼다.
/// WebKit 이 계산하는 페이지 바탕색(underPageBackgroundColor)을 지켜보다가 바뀔 때마다 안전 영역에 옮겨 칠한다
/// (검은 첫 화면은 검게, 흰 화면은 희게).
///
/// 첫 화면을 불러오는 동안에는 웹 첫 로딩(components/first-loading.tsx)과 같은 우주 바탕(LaunchSpace)이 아주 천천히 다가오고,
/// 가운데 로고(64pt) 둘레를 둥근 게이지가 돌고, 바깥 궤도의 점이 천천히 거꾸로 돌며, 가운데서 별이 다가온다
/// (2026-12-08 사장님 '우주 속으로 게이지가 돌아가는 느낌으로 · 너무 오래된 앱 같아' — 예전: 아래쪽 가는 진행 줄).
/// 시작 화면(LaunchScreen.storyboard)과 같은 그림 · 같은 자리 · 같은 크기라 끊김 없이 이어지고, 페이지가 뜨면 서서히 사라진다.
/// 값은 lib/look/ours.json 의 firstLoading 과 같다(시험 first-loading).
class MainViewController: CAPBridgeViewController {
    private var pageColorObservation: NSKeyValueObservation?
    private var loadingObservation: NSKeyValueObservation?
    private var loadingCover: UIView?
    private var loadingStartedAt = Date()
    /// 지금 페이지 바탕에 맞는 상태바 글자색 — 로고 덮개가 걷히면 이 색으로 돌아간다
    private var pageStatusBarStyle: UIStatusBarStyle = .darkContent

    private var linkObserver: NSObjectProtocol?

    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        // 앱 알림 · 진행 표시(OneulPushPlugin.swift) · 휴대폰 금고 열쇠(OneulVaultPlugin.swift)
        bridge?.registerPluginInstance(OneulPushPlugin())
        bridge?.registerPluginInstance(OneulVaultPlugin())
        bridge?.registerPluginInstance(OneulDevicePlugin())
        // 알림 · 위젯을 누르면 그 주소(우리 사이트만)를 연다 — 앱이 꺼져 있다가 열렸으면 처음 화면 대신
        linkObserver = NotificationCenter.default.addObserver(forName: .oneulOpenLink, object: nil, queue: .main) { [weak self] note in
            guard let url = note.object as? URL else { return }
            OneulLinks.pending = nil
            self?.webView?.load(URLRequest(url: url))
        }
        if let pending = OneulLinks.pending { OneulLinks.pending = nil; webView?.load(URLRequest(url: pending)) }
        guard let webView = webView else { return }
        webView.underPageBackgroundColor = nil
        pageColorObservation = webView.observe(\.underPageBackgroundColor, options: [.initial, .new]) { [weak self] webView, _ in
            guard let color = webView.underPageBackgroundColor else { return }
            webView.backgroundColor = color
            webView.scrollView.backgroundColor = color
            self?.view.backgroundColor = color
            // 키보드가 뜨면 화면(웹뷰)이 키보드 위까지 줄어든다(Keyboard 플러그인 resize: native).
            // 그 뒤로 드러나는 창 바탕이 검은색이라 키보드 둥근 모서리에 검은 틈이 보였다 — 창도 같은 색으로
            webView.superview?.backgroundColor = color
            webView.window?.backgroundColor = color
            // 상태바(시계·배터리) 글자색을 바탕 밝기에 맞춘다 — 기본값은 폰의 라이트/다크 설정을 따라서,
            // 라이트 모드의 검은 홈 화면이나 다크 모드의 밝은 화면에서 글자가 바탕과 같은 색이 되어 보이지 않았다(점검 2026-10-22)
            guard let self else { return }
            self.pageStatusBarStyle = Self.isDark(color) ? .lightContent : .darkContent
            if self.loadingCover == nil { self.setStatusBarStyle(self.pageStatusBarStyle) }
        }
        showLoadingCover(over: webView)
        loadingObservation = webView.observe(\.isLoading, options: [.new]) { [weak self] webView, _ in
            if !webView.isLoading { self?.hideLoadingCover() }
        }
        // 연결이 끊겨 끝나지 않아도 로고가 화면을 영영 덮지 않게
        DispatchQueue.main.asyncAfter(deadline: .now() + 12) { [weak self] in self?.hideLoadingCover() }
        applyTextZoom()
        NotificationCenter.default.addObserver(self, selector: #selector(contentSizeChanged), name: UIContentSizeCategory.didChangeNotification, object: nil)
    }

    /// 아이폰 설정의 '더 큰 텍스트'를 따른다 — 웹뷰는 이 설정을 스스로 따르지 않는다(WebKit 버그 187013).
    /// 기본 크기(본문 17pt)일 때 100%, 키우면 그 비율만큼 글자만 키운다(85~160% — 더 크면 화면이 무너진다).
    /// 페이지 CSS 의 text-size-adjust: 100% 보다 html 에 직접 넣은 값이 앞선다.
    private var appliedTextZoom = 100

    private static func textZoomPercent() -> Int {
        let ratio = UIFont.preferredFont(forTextStyle: .body).pointSize / 17
        return Int((min(max(ratio, 0.85), 1.6) * 100).rounded())
    }

    private func applyTextZoom() {
        guard let webView = webView else { return }
        let percent = Self.textZoomPercent()
        // 기본 크기이고 바꾼 적도 없으면 아무것도 넣지 않는다 — 대부분의 사람에게는 지금과 똑같다
        if percent == 100 && appliedTextZoom == 100 { return }
        appliedTextZoom = percent
        let js = "document.documentElement && document.documentElement.style.setProperty('-webkit-text-size-adjust', '\(percent)%');"
        // 새로 여는 페이지마다(사용자 스크립트는 하나씩 지울 수 없어 뒤에 덧붙인다 — 나중 것이 이긴다)
        let controller = webView.configuration.userContentController
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        controller.addUserScript(WKUserScript(source: js, injectionTime: .atDocumentEnd, forMainFrameOnly: true))
        // 지금 열린 페이지에도 바로
        webView.evaluateJavaScript(js, completionHandler: nil)
    }

    @objc private func contentSizeChanged() {
        applyTextZoom()
    }

    /// 밝기(상대 휘도)가 절반보다 어두우면 어두운 바탕
    private static func isDark(_ color: UIColor) -> Bool {
        var red: CGFloat = 1, green: CGFloat = 1, blue: CGFloat = 1, alpha: CGFloat = 1
        guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha) else { return false }
        return 0.2126 * red + 0.7152 * green + 0.0722 * blue < 0.5
    }

    /// 웹 첫 로딩과 같은 값(lib/look/ours.json firstLoading) — 바탕 #030308 · 로고 64 · 게이지 지름 108 두께 2.5 머리 6, 1.4초에 한 바퀴 · 바깥 궤도 164 점 4, 6초 · 별 3.6초 · 그림 14초에 14%
    private static let spaceColor = UIColor(red: 3 / 255, green: 3 / 255, blue: 8 / 255, alpha: 1)
    private static let markSize: CGFloat = 64
    private static let ringSize: CGFloat = 108
    private static let ringWidth: CGFloat = 2.5
    private static let ringHead: CGFloat = 6
    private static let orbitSize: CGFloat = 164
    private static let orbitDot: CGFloat = 4
    private static let glowColor = UIColor(red: 150 / 255, green: 190 / 255, blue: 1, alpha: 0.95)

    /// 빛 번짐이 있는 작은 점(게이지 머리 · 궤도의 점) — 지름 size, 원 위쪽 가운데(원 지름 circle)에 놓는다
    private static func glowDot(size: CGFloat, circle: CGFloat, inset: CGFloat) -> CALayer {
        let dot = CALayer()
        dot.frame = CGRect(x: (circle - size) / 2, y: inset - size / 2, width: size, height: size)
        dot.cornerRadius = size / 2
        dot.backgroundColor = UIColor(white: 1, alpha: 0.92).cgColor
        dot.shadowColor = glowColor.cgColor
        dot.shadowOpacity = 1
        dot.shadowRadius = 7
        dot.shadowOffset = .zero
        return dot
    }

    private func showLoadingCover(over host: UIView) {
        setStatusBarStyle(.lightContent) // 덮개는 어두운 우주 바탕
        let cover = UIView(frame: host.bounds)
        cover.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.backgroundColor = Self.spaceColor
        cover.clipsToBounds = true
        let space = UIImageView(image: UIImage(named: "LaunchSpace"))
        space.contentMode = .scaleAspectFill
        space.frame = cover.bounds
        space.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        cover.addSubview(space)

        // 다가오는 별 — 가운데 둘레에서 태어나 바깥으로 커지며 지나간다.
        // 이때 화면 크기가 아직 0일 수 있어(덮개는 뒤에 늘어난다) 자리를 화면 좌표로 잡지 않고, 늘 한가운데 놓이는 게이지 층 안에 둔다
        let stars = CAEmitterLayer()
        stars.emitterPosition = CGPoint(x: Self.ringSize / 2, y: Self.ringSize / 2)
        stars.emitterShape = .circle
        stars.emitterSize = CGSize(width: Self.orbitSize, height: Self.orbitSize)
        let warp = CAEmitterCell()
        warp.contents = UIGraphicsImageRenderer(size: CGSize(width: 6, height: 6)).image { context in
            UIColor.white.setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 0, y: 0, width: 6, height: 6))
        }.cgImage
        warp.birthRate = 9
        warp.lifetime = 3.6
        warp.velocity = 70
        warp.velocityRange = 40
        warp.emissionRange = .pi * 2
        warp.scale = 0.12
        warp.scaleRange = 0.06
        warp.scaleSpeed = 0.07
        warp.color = UIColor(white: 1, alpha: 0.85).cgColor
        warp.alphaSpeed = -0.2
        stars.emitterCells = [warp]

        // 바깥 궤도 — 옅은 원 + 점 하나
        let orbitView = UIView()
        orbitView.translatesAutoresizingMaskIntoConstraints = false
        orbitView.isUserInteractionEnabled = false
        orbitView.layer.cornerRadius = Self.orbitSize / 2
        orbitView.layer.borderWidth = 1
        orbitView.layer.borderColor = UIColor(white: 1, alpha: 0.07).cgColor
        orbitView.layer.addSublayer(Self.glowDot(size: Self.orbitDot, circle: Self.orbitSize, inset: 0))
        cover.addSubview(orbitView)

        // 둥근 게이지 — 옅은 바탕 원 위를, 머리가 밝고 꼬리가 옅어지는 호가 돈다
        let ringView = UIView()
        ringView.translatesAutoresizingMaskIntoConstraints = false
        ringView.isUserInteractionEnabled = false
        let ringBounds = CGRect(x: 0, y: 0, width: Self.ringSize, height: Self.ringSize)
        let circle = UIBezierPath(ovalIn: ringBounds.insetBy(dx: Self.ringWidth / 2, dy: Self.ringWidth / 2)).cgPath
        let track = CAShapeLayer()
        track.frame = ringBounds
        track.path = circle
        track.fillColor = UIColor.clear.cgColor
        track.strokeColor = UIColor(white: 1, alpha: 0.12).cgColor
        track.lineWidth = Self.ringWidth
        ringView.layer.addSublayer(track)
        let spinner = CALayer()
        spinner.frame = ringBounds
        let arc = CAGradientLayer()
        arc.type = .conic
        arc.frame = ringBounds
        arc.startPoint = CGPoint(x: 0.5, y: 0.5)
        arc.endPoint = CGPoint(x: 0.5, y: 0)
        arc.colors = [UIColor.clear.cgColor, UIColor.clear.cgColor, UIColor(white: 1, alpha: 0.92).cgColor]
        arc.locations = [0, 0.28, 1]
        let arcMask = CAShapeLayer()
        arcMask.frame = ringBounds
        arcMask.path = circle
        arcMask.fillColor = UIColor.clear.cgColor
        arcMask.strokeColor = UIColor.black.cgColor
        arcMask.lineWidth = Self.ringWidth
        arc.mask = arcMask
        spinner.addSublayer(arc)
        spinner.addSublayer(Self.glowDot(size: Self.ringHead, circle: Self.ringSize, inset: Self.ringWidth / 2))
        ringView.layer.addSublayer(spinner)
        cover.addSubview(ringView)

        let logo = UIImageView(image: UIImage(named: "LaunchLogo"))
        logo.contentMode = .scaleAspectFit
        logo.translatesAutoresizingMaskIntoConstraints = false
        cover.addSubview(logo)
        NSLayoutConstraint.activate([
            logo.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            logo.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
            logo.widthAnchor.constraint(equalToConstant: Self.markSize),
            logo.heightAnchor.constraint(equalToConstant: Self.markSize),
            ringView.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            ringView.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
            ringView.widthAnchor.constraint(equalToConstant: Self.ringSize),
            ringView.heightAnchor.constraint(equalToConstant: Self.ringSize),
            orbitView.centerXAnchor.constraint(equalTo: cover.centerXAnchor),
            orbitView.centerYAnchor.constraint(equalTo: cover.centerYAnchor),
            orbitView.widthAnchor.constraint(equalToConstant: Self.orbitSize),
            orbitView.heightAnchor.constraint(equalToConstant: Self.orbitSize),
        ])
        host.addSubview(cover)
        loadingCover = cover
        loadingStartedAt = Date()
        // '동작 줄이기'를 켠 사람에게는 움직이지 않는다 — 게이지와 궤도는 그 자리에 멈춰 있고, 다가오는 별은 없다
        if UIAccessibility.isReduceMotionEnabled {
            return
        }
        ringView.layer.insertSublayer(stars, at: 0)
        let drift = CABasicAnimation(keyPath: "transform.scale")
        drift.fromValue = 1.0
        drift.toValue = 1.14
        drift.duration = 14
        drift.autoreverses = true
        drift.repeatCount = .infinity
        drift.timingFunction = CAMediaTimingFunction(name: .easeInEaseOut)
        space.layer.add(drift, forKey: "drift")
        let spin = CABasicAnimation(keyPath: "transform.rotation.z")
        spin.fromValue = 0
        spin.toValue = CGFloat.pi * 2
        spin.duration = 1.4
        spin.repeatCount = .infinity
        spinner.add(spin, forKey: "spin")
        let orbit = CABasicAnimation(keyPath: "transform.rotation.z")
        orbit.fromValue = 0
        orbit.toValue = -CGFloat.pi * 2
        orbit.duration = 6
        orbit.repeatCount = .infinity
        orbitView.layer.add(orbit, forKey: "orbit")
    }

    private func hideLoadingCover() {
        guard let cover = loadingCover else { return }
        loadingCover = nil
        loadingObservation = nil
        setStatusBarStyle(pageStatusBarStyle)
        // 너무 빨리 뜨면 깜빡이기만 하니 게이지가 반 바퀴는 돌고 사라지게 — 웹 첫 로딩과 같은 .42초에 서서히
        let wait = max(0, 0.8 - Date().timeIntervalSince(loadingStartedAt))
        UIView.animate(withDuration: 0.42, delay: wait, options: [.curveEaseOut], animations: {
            cover.alpha = 0
        }, completion: { _ in cover.removeFromSuperview() })
    }
}
