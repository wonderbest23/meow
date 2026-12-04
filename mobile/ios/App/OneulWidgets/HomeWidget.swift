import WidgetKit
import SwiftUI

/// 홈 화면 위젯(명세 04 6장) — 보여 주는 것은 대화 상대(이름 + 얼굴)와 [대화] 하나. 위젯 아무 곳이나 누르면 대화.
/// 작업 진행 · 할 일 수 · 예약은 보여 주지 않는다(참고 앱도 보여 주지 않음). 진행은 잠금 화면 진행 표시(WorkActivityWidget)가 맡는다.
/// 갱신: 앱이 써 둔 home-screen-widget/snapshot.json(앱 묶음 공유 폴더)만 읽는다. 네트워크로 따로 갱신하지 않는다.
/// [통화](oneulstart://call → 음성 대화 화면): 작은 위젯은 아이폰 규칙상 누르는 곳이 하나라 중간 크기(가로)에 [대화] · [통화] 둘을 둔다.
/// 구현(다른 길): 안드로이드 2×1 가로판 자리를 아이폰 중간 위젯(systemMedium)이 맡는다.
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

/// 중간 위젯 — 얼굴 + 이름 왼쪽, [대화] · [통화] 오른쪽(대입: 안드로이드 2×1 가로판 배치)
struct HomeWideView: View {
    let entry: HomeEntry
    var body: some View {
        HStack(spacing: 14) {
            ZStack {
                Circle().fill(Color.white).overlay(Circle().stroke(Color(white: 0.9), lineWidth: 1))
                Image("WidgetLogo").resizable().scaledToFit().padding(10)
            }
            .frame(width: 54, height: 54)
            Text(entry.snapshot.name).font(.system(size: 15, weight: .bold)).foregroundColor(.black).lineLimit(1)
            Spacer(minLength: 4)
            Link(destination: OneulAppLink.chat) {
                Text("대화").font(.system(size: 14, weight: .semibold)).foregroundColor(.white)
                    .padding(.horizontal, 18).padding(.vertical, 7).background(Capsule().fill(Color.black))
            }
            Link(destination: OneulAppLink.call) {
                Text("통화").font(.system(size: 14, weight: .semibold)).foregroundColor(.black)
                    .padding(.horizontal, 18).padding(.vertical, 7).background(Capsule().fill(Color(white: 0.95)))
            }
        }
        .padding(.horizontal, 6)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .widgetURL(OneulAppLink.chat)
        .modifier(WidgetBackground())
    }
}

struct HomeFamilyView: View {
    @Environment(\.widgetFamily) var family
    let entry: HomeEntry
    var body: some View {
        if family == .systemMedium { HomeWideView(entry: entry) } else { HomeWidgetView(entry: entry) }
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
            HomeFamilyView(entry: entry)
        }
        .configurationDisplayName("오늘창업")
        .description("눌러서 바로 대화하거나 통화해요.")
        .supportedFamilies([.systemSmall, .systemMedium])
    }
}
