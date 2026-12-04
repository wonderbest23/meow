import WidgetKit
import SwiftUI

/// 홈 화면 위젯(명세 04 6장 · 값은 23 문서 C-2) — 대화 상대(이름 + 얼굴)와 [대화] · [통화]. 위젯 아무 곳이나 누르면 대화.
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

/// 위젯 색(23 문서 C-2 코드 그대로): 글 #000000/#F4F5F7 · 원 단추 #000@0.05/#FFF@0.08 · 바탕(WidgetBackground) #FFFFFF/#1B1D22
private func widgetText(_ scheme: ColorScheme) -> Color { scheme == .dark ? Color(red: 0xF4/255, green: 0xF5/255, blue: 0xF7/255) : .black }
private func widgetButton(_ scheme: ColorScheme) -> Color { scheme == .dark ? Color.white.opacity(0.08) : Color.black.opacity(0.05) }

private struct WidgetFace: View {
    let size: CGFloat
    var body: some View {
        ZStack {
            Circle().fill(Color.white).overlay(Circle().stroke(Color(white: 0.9), lineWidth: 1))
            Image("WidgetLogo").resizable().scaledToFit().padding(size * 0.18)
        }
        .frame(width: size, height: size)
    }
}

/// 원 단추 40 — [대화] 아이콘 24 · [통화] 아이콘 22(23 문서 C-2)
private struct WidgetRoundButton: View {
    @Environment(\.colorScheme) var scheme
    let symbol: String
    let iconSize: CGFloat
    let label: String
    var body: some View {
        Image(systemName: symbol).font(.system(size: iconSize * 0.8, weight: .semibold)).foregroundColor(widgetText(scheme))
            .frame(width: 40, height: 40).background(Circle().fill(widgetButton(scheme)))
            .accessibilityLabel(label)
    }
}

/// 작은 위젯(2×2) — 구현(앱 코드): 원 67(위 26) · 이름 12 medium(위 103 · 좌우 10). 아이폰 작은 위젯은 누르는 곳이 하나라 단추 없이 전체 → 대화
struct HomeWidgetView: View {
    @Environment(\.colorScheme) var scheme
    let entry: HomeEntry
    var body: some View {
        VStack(spacing: 0) {
            WidgetFace(size: 67).padding(.top, 26)
            Text(entry.snapshot.name).font(.system(size: 12, weight: .medium)).foregroundColor(widgetText(scheme)).lineLimit(1)
                .padding(.horizontal, 10).padding(.top, 10)
            Spacer(minLength: 0)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .widgetURL(OneulAppLink.chat)
        .modifier(WidgetBackground())
    }
}

/// 중간 위젯 — 구현(앱 코드): 2×1 가로판 값(원 44 · 간격 10 · [이름 / 단추 줄(아래 4)] · 단추 40 사이 6). [대화] · [통화] 둘을 누를 수 있다
struct HomeWideView: View {
    @Environment(\.colorScheme) var scheme
    let entry: HomeEntry
    var body: some View {
        HStack(spacing: 10) {
            WidgetFace(size: 44)
            VStack(alignment: .leading, spacing: 4) {
                Text(entry.snapshot.name).font(.system(size: 12, weight: .medium)).foregroundColor(widgetText(scheme)).lineLimit(1)
                HStack(spacing: 6) {
                    Link(destination: OneulAppLink.chat) { WidgetRoundButton(symbol: "bubble.left.fill", iconSize: 24, label: "대화") }
                    Link(destination: OneulAppLink.call) { WidgetRoundButton(symbol: "phone.fill", iconSize: 22, label: "통화") }
                }
            }
        }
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
    @Environment(\.colorScheme) var scheme
    func body(content: Content) -> some View {
        let surface = scheme == .dark ? Color(red: 0x1B/255, green: 0x1D/255, blue: 0x22/255) : Color.white
        if #available(iOSApplicationExtension 17.0, *) {
            content.containerBackground(surface, for: .widget)
        } else {
            content.background(surface)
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
