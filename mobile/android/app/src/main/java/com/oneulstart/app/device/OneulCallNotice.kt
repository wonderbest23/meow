package com.oneulstart.app.device

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import com.oneulstart.app.MainActivity
import com.oneulstart.app.R
import com.oneulstart.app.push.OneulNotices

/**
 * 통화 중 알림(앱 코드: 명세 04 5장) — 채널 calls · 번호 4001 · 계속 떠 있음 · 분류 call · 잠금 화면에도 보임 · 제목 = 대화 상대 이름,
 * 연결되면 통화 시간 초시계, 음소거면 음소거 문구, 단추 [끊기] 하나(눌러도 앱이 열리지 않음), 알림 본체 → 앱 열기.
 * 구현(다른 길): 참고 앱은 통화 포그라운드 서비스(FOREGROUND_SERVICE_PHONE_CALL · MANAGE_OWN_CALLS)를 쓰지만, 우리 통화는 웹 화면 안이라
 *   그 권한 없이 같은 모양의 계속 떠 있는 알림으로 보인다(폰을 조종하는 권한을 늘리지 않는다).
 */
object OneulCallNotice {
    const val ID = 4001
    const val ACTION_HANG_UP = "com.oneulstart.app.CALL_HANG_UP"
    var onHangUp: (() -> Unit)? = null

    fun show(context: Context, name: String, connectedAt: Long?, muted: Boolean) {
        OneulNotices.ensureChannels(context)
        val open = PendingIntent.getActivity(context, 4101, Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val hangUp = PendingIntent.getBroadcast(context, 4102, Intent(context, CallHangUpReceiver::class.java).setAction(ACTION_HANG_UP), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        val builder = NotificationCompat.Builder(context, OneulNotices.CHANNEL_CALLS)
            .setSmallIcon(R.drawable.ic_stat_oneul)
            .setContentTitle(name)
            .setContentText(if (muted) "음소거 중" else if (connectedAt == null) "연결하는 중…" else "통화 중")
            .setOngoing(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(open)
            .addAction(0, "끊기", hangUp)
        if (connectedAt != null) builder.setUsesChronometer(true).setWhen(connectedAt).setShowWhen(true)
        try { NotificationManagerCompat.from(context).notify(ID, builder.build()) } catch (_: SecurityException) { /* 알림 권한 없음 — 통화는 화면에서 그대로 */ }
    }

    fun hide(context: Context) = NotificationManagerCompat.from(context).cancel(ID)
}

/** [끊기] — 앱을 열지 않고 통화 화면에 끊으라고 알린다 */
class CallHangUpReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != OneulCallNotice.ACTION_HANG_UP) return
        OneulCallNotice.hide(context)
        OneulCallNotice.onHangUp?.invoke()
    }
}
