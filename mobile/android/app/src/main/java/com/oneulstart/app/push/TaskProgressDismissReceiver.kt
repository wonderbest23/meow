package com.oneulstart.app.push

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

/** 손님이 진행 알림을 밀어서 지우면 그 일은 다시 띄우지 않는다(명세 04 2-4) — 48시간 기억 */
class TaskProgressDismissReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val displayId = intent.getStringExtra("display_id")?.takeIf { it.startsWith("work:") } ?: return
        OneulNotices.markSwiped(context, displayId)
    }
}
