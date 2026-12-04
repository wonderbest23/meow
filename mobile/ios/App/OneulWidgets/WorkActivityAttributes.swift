import Foundation
#if canImport(ActivityKit)
import ActivityKit

/// 진행 표시(잠금 화면 · 다이내믹 아일랜드) 한 칸의 모양 — 앱과 위젯 묶음이 같이 쓴다.
/// 상태 칸은 서버 lib/push/progress.ts 의 TaskProgressContent 9칸(명세 04 2-2) + 번호(stamp, 옛 소식 버리기) + 계정 꼬리표(account).
/// 상태 판정은 서버가 한다 — 여기서는 칸을 보고 색 · 그림만 고른다.
@available(iOS 16.1, *)
public struct WorkActivityAttributes: ActivityAttributes {
    public struct ContentState: Codable, Hashable {
        public var headline: String
        public var detail: String
        /// attention(사람이 필요) · failure(실패) · normal
        public var tone: String
        /// 진행 중일 때만 짧은 글(몇 번째 걸음)
        public var badge: String
        /// approval · input · none
        public var glyph: String
        public var siteHost: String
        /// 0 ~ 1
        public var progress: Double
        public var marks: [Double]
        public var complete: Bool
        public var stamp: Int
        public var account: String
    }
    /// 일 하나의 자리(work:<작업 번호>) — 같은 일은 같은 자리를 고친다
    public var displayId: String
}
#endif

/// 알림 · 위젯 · 진행 표시가 여는 곳 — 대화 화면 하나(명세 04 1-5: 진행 알림은 언제나 대화)
public enum OneulAppLink {
    public static let chat = URL(string: "oneulstart://chat")!
    /// 위젯 [통화] — 음성 대화 화면(명세 04 6장: 위젯 단추 두 개)
    public static let call = URL(string: "oneulstart://call")!
}
