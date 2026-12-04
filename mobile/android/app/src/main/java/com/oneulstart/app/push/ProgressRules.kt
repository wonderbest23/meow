package com.oneulstart.app.push

/**
 * 진행 알림을 띄울지 · 고칠지 · 지울지 — 순수 규칙(JVM 단위 시험 ProgressRulesTest). 근거: 명세 04 2-4.
 *   더 오래되거나 같은 번호(stamp)는 무시한다.
 *   진행 중(update): 손님이 밀어서 지운 일이면 다시 띄우지 않는다. 아니면 계속 떠 있는 알림으로 띄우거나 고친다.
 *   끝(end): 이 기기에 그 일의 진행 알림이 없었거나 · 손님이 지웠거나 · dismiss_after_s ≤ 0 이면 새로 띄우지 않고 지우기만 한다.
 */
object ProgressRules {
    enum class Action { IGNORE, SHOW_ONGOING, SHOW_END, CANCEL }

    fun decide(event: String, stamp: Long, lastStamp: Long?, swiped: Boolean, existing: Boolean, dismissAfterS: Long): Action {
        if (event != "update" && event != "end") return Action.IGNORE
        if (lastStamp != null && stamp <= lastStamp) return Action.IGNORE
        if (event == "update") return if (swiped) Action.IGNORE else Action.SHOW_ONGOING
        return if (!existing || swiped || dismissAfterS <= 0) Action.CANCEL else Action.SHOW_END
    }

    /** 진행 막대 0~1000(끝이면 가득) */
    fun bar(progress: Double, complete: Boolean): Int = if (complete) 1000 else (progress.coerceIn(0.0, 1.0) * 1000).toInt()

    /** 단계 점 — 0과 1 사이 값만 */
    fun points(marks: List<Double>): List<Int> = marks.filter { it > 0.0 && it < 1.0 }.map { (it * 1000).toInt() }

    /** 소리 · 팝업은 alert=1 이고 앱이 뒤에 있을 때만(명세 04 2-4) */
    fun loud(alert: Boolean, foreground: Boolean): Boolean = alert && !foreground
}
