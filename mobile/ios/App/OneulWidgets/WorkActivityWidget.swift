import ActivityKit
import WidgetKit
import SwiftUI

/// 잠금 화면 · 다이내믹 아일랜드 진행 표시(명세 04 2장 — 참고 앱의 '진행 중 알림'을 아이폰에서 하는 길).
/// 제목(headline) · 한 줄(detail, 비면 생략) · 진행 막대(progress, 끝이면 가득) · 막대 위 단계 점(marks) · 짧은 글(badge, 진행 중만).
/// 색: 사람이 필요(attention) · 실패(failure) · 그 밖. 그림: 승인(approval) · 입력(input).
/// 단추는 사람이 필요할 때 [확인하기] 하나 — 누르면 대화(승인 · 거절은 앱 안에서만, 명세 04 2-5). 표시 아무 곳이나 눌러도 대화.
@available(iOSApplicationExtension 16.1, *)
struct WorkActivityWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: WorkActivityAttributes.self) { context in
            WorkLockView(state: context.state)
                .padding(16)
                .activityBackgroundTint(Color.white)
                .widgetURL(OneulAppLink.chat)
        } dynamicIsland: { context in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) { WorkGlyph(state: context.state).padding(.leading, 4) }
                DynamicIslandExpandedRegion(.trailing) { Text(context.state.badge).font(.caption).foregroundColor(.secondary) }
                DynamicIslandExpandedRegion(.bottom) {
                    VStack(alignment: .leading, spacing: 6) {
                        Text(context.state.headline).font(.subheadline.weight(.semibold)).lineLimit(1)
                        WorkBar(state: context.state)
                    }
                }
            } compactLeading: {
                WorkGlyph(state: context.state)
            } compactTrailing: {
                Text(context.state.complete ? "끝" : context.state.badge).font(.caption2)
            } minimal: {
                WorkGlyph(state: context.state)
            }
            .widgetURL(OneulAppLink.chat)
        }
    }
}

@available(iOSApplicationExtension 16.1, *)
func toneColor(_ state: WorkActivityAttributes.ContentState) -> Color {
    // 참고 앱 진행 알림 색 그대로(명세 04 2-2): attention #4797EF · failure #FF6822 · 그 밖 기본색
    switch state.tone {
    case "attention": return Color(red: 0x47 / 255, green: 0x97 / 255, blue: 0xEF / 255)
    case "failure": return Color(red: 0xFF / 255, green: 0x68 / 255, blue: 0x22 / 255)
    default: return Color.black
    }
}

@available(iOSApplicationExtension 16.1, *)
struct WorkGlyph: View {
    let state: WorkActivityAttributes.ContentState
    var body: some View {
        switch state.glyph {
        case "approval": Image(systemName: "checkmark.shield").foregroundColor(toneColor(state))
        case "input": Image(systemName: "keyboard").foregroundColor(toneColor(state))
        default: Image(systemName: state.complete ? "checkmark.circle" : "circle.dotted").foregroundColor(toneColor(state))
        }
    }
}

@available(iOSApplicationExtension 16.1, *)
struct WorkBar: View {
    let state: WorkActivityAttributes.ContentState
    var body: some View {
        GeometryReader { geo in
            ZStack(alignment: .leading) {
                Capsule().fill(Color(white: 0.9))
                Capsule().fill(toneColor(state)).frame(width: geo.size.width * CGFloat(state.complete ? 1 : min(max(state.progress, 0), 1)))
                ForEach(state.marks.filter { $0 > 0 && $0 < 1 }, id: \.self) { mark in
                    Circle().fill(toneColor(state)).frame(width: 6, height: 6).offset(x: geo.size.width * CGFloat(mark) - 3)
                }
            }
        }
        .frame(height: 6)
    }
}

@available(iOSApplicationExtension 16.1, *)
struct WorkLockView: View {
    let state: WorkActivityAttributes.ContentState
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 8) {
                WorkGlyph(state: state)
                Text(state.headline).font(.headline).foregroundColor(.black).lineLimit(1)
                Spacer(minLength: 4)
                if !state.badge.isEmpty && !state.complete { Text(state.badge).font(.caption).foregroundColor(.secondary) }
            }
            if !state.detail.isEmpty { Text(state.detail).font(.subheadline).foregroundColor(Color(white: 0.3)).lineLimit(1) }
            WorkBar(state: state)
            if state.tone == "attention" {
                Link(destination: OneulAppLink.chat) {
                    Text("확인하기").font(.subheadline.weight(.semibold)).foregroundColor(.white)
                        .padding(.horizontal, 14).padding(.vertical, 6)
                        .background(Capsule().fill(toneColor(state)))
                }
            }
        }
    }
}
