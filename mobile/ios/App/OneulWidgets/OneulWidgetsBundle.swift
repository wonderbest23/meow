import WidgetKit
import SwiftUI

/// 위젯 묶음 — 홈 화면 위젯(대화 열기) + 잠금 화면 진행 표시
@main
struct OneulWidgetsBundle: WidgetBundle {
    var body: some Widget {
        HomeWidget()
        WorkActivityWidget()
    }
}
