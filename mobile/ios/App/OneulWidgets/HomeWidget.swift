import WidgetKit
import SwiftUI

/// 홈 화면 위젯(명세 04 6장) — 보여 주는 것은 대화 상대(이름 + 얼굴)와 [대화] 하나. 위젯 아무 곳이나 누르면 대화.
/// 작업 진행 · 할 일 수 · 예약은 보여 주지 않는다(참고 앱도 보여 주지 않음). 진행은 잠금 화면 진행 표시(WorkActivityWidget)가 맡는다.
/// 갱신: 앱이 써 둔 home-screen-widget/snapshot.json(앱 묶음 공유 폴더)만 읽는다. 네트워크로 따로 갱신하지 않는다.
/// 참고 앱의 [통화] 단추는 우리에게 통화 기능이 없어 두지 않는다. 2×1 크기는 아이폰에 같은 크기가 없어 2×2(작은 위젯)만.
struct WidgetSnapshot: Codable {
    var name: String
    var bodyKind: String
    var bodyHex: String
    var portraitFile: String?

    static let appGroup = "group.com.oneulstart.app"
    static let fallback = WidgetSnapshot(name: "오늘창업", bodyKind: "portrait", bodyHex: "#FFFFFF", portraitFile: nil)

    static func read() -> WidgetSnapshot {
        guard let folder = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup),
              let data = try? Data(contentsOf: folder.appendingPathComponent("home-screen-widget/snapshot.json")),
              let snapshot = try? JSONDecoder().decode(WidgetSnapshot.self, from: data) else { return fallback }
        return snapshot
    }
}

struct HomeEntry: TimelineEntry {
    let date: Date
    let snapshot: WidgetSnapshot
}

struct HomeProvider: TimelineProvider {
    func placeholder(in context: Context) -> HomeEntry { HomeEntry(date: Date(), snapshot: .fallback) }
    func getSnapshot(in context: Context, completion: @escaping (HomeEntry) -> Void) { completion(HomeEntry(date: Date(), snapshot: .read())) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<HomeEntry>) -> Void) {
        // 앱이 스냅숏을 고치면 WidgetCenter 로 다시 읽힌다 — 주기 갱신은 하지 않는다
        completion(Timeline(entries: [HomeEntry(date: Date(), snapshot: .read())], policy: .never))
    }
}

struct HomeWidgetView: View {
    let entry: HomeEntry
    var body: some View {
        VStack(spacing: 8) {
            ZStack {
                Circle().fill(Color.white).overlay(Circle().stroke(Color(white: 0.9), lineWidth: 1))
                Image("WidgetLogo").resizable().scaledToFit().padding(10)
            }
            .frame(width: 54, height: 54)
            Text(entry.snapshot.name).font(.system(size: 15, weight: .bold)).foregroundColor(.black).lineLimit(1)
            Text("대화")
                .font(.system(size: 14, weight: .semibold))
                .foregroundColor(.white)
                .padding(.horizontal, 18).padding(.vertical, 7)
                .background(Capsule().fill(Color.black))
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .widgetURL(OneulAppLink.chat)
        .modifier(WidgetBackground())
    }
}

struct WidgetBackground: ViewModifier {
    func body(content: Content) -> some View {
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(Color.white, for: .widget)
        } else {
            content.background(Color.white)
        }
    }
}

struct HomeWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "OneulHomeWidget", provider: HomeProvider()) { entry in
            HomeWidgetView(entry: entry)
        }
        .configurationDisplayName("오늘창업")
        .description("눌러서 바로 대화를 열어요.")
        .supportedFamilies([.systemSmall])
    }
}
