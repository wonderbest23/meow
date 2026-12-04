package com.oneulstart.app.push

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.net.Uri
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import androidx.core.app.Person
import androidx.core.content.ContextCompat
import com.oneulstart.app.MainActivity
import com.oneulstart.app.R
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.atomic.AtomicInteger

/**
 * 안드로이드 화면 알림 — 서버(lib/push/payload.ts androidAlertMessage · androidProgressMessage)가 보낸 데이터 칸으로 앱이 직접 만든다.
 * 근거: 명세 04 1장 · 2장(참고 앱 안드로이드 코드 사실). 아이폰은 같은 내용을 애플 알림 · 잠금 화면 진행 표시로 보여 준다.
 *   채널  messages(메시지 · 중요도 높음 · 기본 소리 · 배지) / task_progress(작업 진행 · 중요도 높음 · 소리 · 진동 · 배지 없음)
 *         통화 · 집중 채널은 우리에게 그 기능이 없어 만들지 않는다.
 *   메시지  대화형 알림(MessagingStyle, 최근 25줄) · 분류 msg · 누르면 사라짐 · 매번 새 번호(쌓임) · 묶음마다 요약 하나(최근 5줄 · 자식만 소리)
 *           앱이 앞에 있으면 띄우지 않는다. 계정 꼬리표가 다르면 띄우지 않는다. 승인 · 거절 단추 없음 — 누르면 그 작업의 대화
 *   진행    태그 = display_id · 번호 4003 고정(같은 일은 같은 자리) · 계속 떠 있음 · 안드로이드 16 승격 진행 알림 · 8시간 자동 시간 초과
 *           막대(0~1000) · 단계 점 · 색(attention 파랑 #4797EF + [확인하기] / failure 주황 #FF6822) · 큰 그림(승인 · 입력)
 *           손님이 밀어서 지우면 그 일은 다시 띄우지 않는다. 지운 목록 · 번호 기록은 48시간 뒤 버린다.
 */
object OneulNotices {
    const val CHANNEL_MESSAGES = "messages"
    const val CHANNEL_PROGRESS = "task_progress"
    const val PROGRESS_ID = 4003
    const val SUMMARY_TAG = "oneulstart.group_summary"
    private const val PROGRESS_TIMEOUT_MS = 8L * 3600_000L
    private const val MEMORY_KEEP_MS = 48L * 3600_000L
    private const val PREFS = "oneul.push"
    private const val ATTENTION = 0xFF4797EF.toInt()
    private const val FAILURE = 0xFFFF6822.toInt()
    private val nextId = AtomicInteger((System.currentTimeMillis() % 100_000).toInt() + 10_000)

    /** 앱이 화면 앞에 있는지 — MainActivity 가 onResume / onPause 에서 고친다 */
    @Volatile var foreground = false

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
    fun account(context: Context): String? = prefs(context).getString("account", null)
    fun setAccount(context: Context, account: String?) {
        prefs(context).edit().apply { if (account != null && Regex("^[0-9a-f]{24}$").matches(account)) putString("account", account) else remove("account") }.apply()
    }

    fun ensureChannels(context: Context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = context.getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel(CHANNEL_MESSAGES, "메시지", NotificationManager.IMPORTANCE_HIGH).apply { setShowBadge(true) })
        manager.createNotificationChannel(NotificationChannel(CHANNEL_PROGRESS, "작업 진행", NotificationManager.IMPORTANCE_HIGH).apply {
            setSound(null, null); enableVibration(false); setShowBadge(false)
        })
    }

    /** 진행 알림을 보여 줄 수 있나 = 앱 알림 허용 && 작업 진행 채널이 꺼지지 않음(명세 04 1-8) — 서버 등록의 task_progress */
    fun progressAllowed(context: Context): Boolean {
        val manager = NotificationManagerCompat.from(context)
        if (!manager.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return true
        ensureChannels(context)
        val channel = context.getSystemService(NotificationManager::class.java).getNotificationChannel(CHANNEL_PROGRESS)
        return channel != null && channel.importance != NotificationManager.IMPORTANCE_NONE
    }

    private fun openIntent(context: Context, link: String, request: Int): PendingIntent {
        val intent = Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse(link)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
        return PendingIntent.getActivity(context, request, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun canPost(context: Context): Boolean = NotificationManagerCompat.from(context).areNotificationsEnabled()

    // ── 메시지 알림 ──
    fun showMessage(context: Context, data: Map<String, String>) {
        if (data["account"].isNullOrEmpty() || data["account"] != account(context)) return
        if (foreground || !canPost(context)) return
        ensureChannels(context)
        val title = data["title"].orEmpty()
        val body = data["body"].orEmpty()
        val thread = data["thread_id"]?.takeIf { it.isNotBlank() } ?: "social"
        val link = OneulLinks.target(data["deeplink"]) ?: "${OneulLinks.SITE}/plan/talk"
        val lines = remember(context, thread, title, body)
        val me = Person.Builder().setName("나").build()
        val style = NotificationCompat.MessagingStyle(me)
        for (line in lines.takeLast(25)) style.addMessage(line.optString("b"), line.optLong("t"), Person.Builder().setName(line.optString("n")).build())
        val id = nextId.incrementAndGet()
        val notice = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
            .setSmallIcon(R.drawable.ic_stat_oneul)
            .setContentTitle(title).setContentText(body)
            .setStyle(style)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setDefaults(NotificationCompat.DEFAULT_SOUND)
            .setAutoCancel(true)
            .setGroup(thread)
            .setContentIntent(openIntent(context, link, id))
            .also { builder ->
                // 광고 — 소리 없이, [광고성 정보 수신거부] 단추(누르면 알림 설정의 광고 받기 줄) — 구현(앱 코드: n10.java:478–480)
                if (data["sound"] == "0") builder.setSilent(true)
                PushKinds.adOptOut(data)?.let { builder.addAction(0, PushKinds.AD_OPT_OUT_LABEL, openIntent(context, it, id + 1_000_000)) }
            }
            .build()
        val manager = NotificationManagerCompat.from(context)
        try {
            manager.notify(id, notice)
            val summary = NotificationCompat.Builder(context, CHANNEL_MESSAGES)
                .setSmallIcon(R.drawable.ic_stat_oneul)
                .setContentTitle(title)
                .setStyle(NotificationCompat.InboxStyle().also { inbox -> lines.takeLast(5).forEach { inbox.addLine(it.optString("b")) } })
                .setNumber(lines.size)
                .setGroup(thread).setGroupSummary(true)
                .setGroupAlertBehavior(NotificationCompat.GROUP_ALERT_CHILDREN)
                .setAutoCancel(true)
                .setContentIntent(openIntent(context, link, thread.hashCode()))
                .build()
            manager.notify(SUMMARY_TAG, thread.hashCode(), summary)
        } catch (_: SecurityException) { /* 알림 권한 없음 */ }
    }

    /** 묶음마다 최근 줄(25줄까지) — 대화형 알림이 쌓여 보이게 */
    private fun remember(context: Context, thread: String, name: String, body: String): List<JSONObject> {
        val key = "lines:$thread"
        val saved = try { JSONArray(prefs(context).getString(key, "[]")) } catch (_: Exception) { JSONArray() }
        val list = (0 until saved.length()).mapNotNull { saved.optJSONObject(it) }.toMutableList()
        list.add(JSONObject().put("n", name).put("b", body).put("t", System.currentTimeMillis()))
        val kept = list.takeLast(25)
        prefs(context).edit().putString(key, JSONArray(kept).toString()).apply()
        return kept
    }

    // ── 진행 알림 ──
    private fun memory(context: Context, name: String): JSONObject {
        val now = System.currentTimeMillis()
        val raw = try { JSONObject(prefs(context).getString(name, "{}") ?: "{}") } catch (_: Exception) { JSONObject() }
        val kept = JSONObject()
        for (key in raw.keys()) { val item = raw.optJSONObject(key) ?: continue; if (now - item.optLong("at") < MEMORY_KEEP_MS) kept.put(key, item) }
        return kept
    }
    private fun saveMemory(context: Context, name: String, value: JSONObject) { prefs(context).edit().putString(name, value.toString()).apply() }

    /** 손님이 밀어서 지운 진행 알림 — TaskProgressDismissReceiver 가 부른다 */
    fun markSwiped(context: Context, displayId: String) {
        val swiped = memory(context, "swiped")
        swiped.put(displayId, JSONObject().put("at", System.currentTimeMillis()))
        saveMemory(context, "swiped", swiped)
    }

    private fun existing(context: Context, displayId: String): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return false
        return context.getSystemService(NotificationManager::class.java).activeNotifications.any { it.id == PROGRESS_ID && it.tag == displayId }
    }

    fun showProgress(context: Context, data: Map<String, String>) {
        if (data["account"].isNullOrEmpty() || data["account"] != account(context)) return
        val displayId = data["display_id"]?.takeIf { it.startsWith("work:") } ?: return
        val content = try { JSONObject(data["content"] ?: return) } catch (_: Exception) { return }
        draw(context, displayId, data["event"].orEmpty(), data["stamp"]?.toLongOrNull() ?: return, content, data["alert"] == "1", data["dismiss_after_s"]?.toLongOrNull() ?: 0L)
    }

    private fun draw(context: Context, displayId: String, event: String, stamp: Long, content: JSONObject, alert: Boolean, dismissAfterS: Long) {
        if (!progressAllowed(context)) return
        val stamps = memory(context, "stamps")
        val last = stamps.optJSONObject(displayId)?.optLong("stamp")
        val swiped = memory(context, "swiped").has(displayId)
        val manager = NotificationManagerCompat.from(context)
        val action = ProgressRules.decide(event, stamp, last, swiped, existing(context, displayId), dismissAfterS)
        if (action == ProgressRules.Action.IGNORE) return
        stamps.put(displayId, JSONObject().put("stamp", stamp).put("at", System.currentTimeMillis()))
        saveMemory(context, "stamps", stamps)
        if (action == ProgressRules.Action.CANCEL) { manager.cancel(displayId, PROGRESS_ID); return }
        val ongoing = action == ProgressRules.Action.SHOW_ONGOING
        val tone = content.optString("tone")
        val glyph = content.optString("glyph")
        val badge = content.optString("badge")
        val complete = content.optBoolean("complete")
        val marks = content.optJSONArray("marks")?.let { array -> (0 until array.length()).map { array.optDouble(it) } } ?: emptyList()
        val color = when (tone) { "attention" -> ATTENTION; "failure" -> FAILURE; else -> null }
        val bar = ProgressRules.bar(content.optDouble("progress", 0.0), complete)
        val style = NotificationCompat.ProgressStyle().setProgress(bar).setStyledByProgress(true)
        ProgressRules.points(marks).forEach { style.addProgressPoint(NotificationCompat.ProgressStyle.Point(it).apply { if (color != null) setColor(color) }) }
        val chat = openIntent(context, OneulLinks.CHAT, displayId.hashCode())
        val builder = NotificationCompat.Builder(context, CHANNEL_PROGRESS)
            .setSmallIcon(R.drawable.ic_stat_oneul)
            .setContentTitle(content.optString("headline"))
            .setStyle(style)
            .setProgress(1000, bar, false)
            .setContentIntent(chat)
            .setDeleteIntent(PendingIntent.getBroadcast(context, displayId.hashCode(), Intent(context, TaskProgressDismissReceiver::class.java).putExtra("display_id", displayId), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE))
            .setOnlyAlertOnce(!ProgressRules.loud(alert, foreground))
            .setSilent(!ProgressRules.loud(alert, foreground))
        content.optString("detail").takeIf { it.isNotBlank() }?.let { builder.setContentText(it) }
        if (color != null) builder.setColor(color)
        when (glyph) { "approval" -> R.drawable.ic_glyph_approval; "input" -> R.drawable.ic_glyph_input; else -> null }?.let { builder.setLargeIcon(bitmap(context, it)) }
        // [확인하기] 하나 — tone=attention 일 때만, 누르면 대화(승인 · 거절은 앱 안 카드에서만)
        if (tone == "attention") builder.addAction(0, "확인하기", chat)
        if (ongoing) {
            builder.setOngoing(true).setRequestPromotedOngoing(true).setTimeoutAfter(PROGRESS_TIMEOUT_MS)
            if (badge.isNotBlank() && !complete) builder.setSubText(badge).setShortCriticalText(badge)
        } else {
            builder.setOngoing(false).setAutoCancel(true).setTimeoutAfter(dismissAfterS * 1000L)
        }
        if (ProgressRules.loud(alert, foreground)) builder.setPriority(NotificationCompat.PRIORITY_HIGH)
        try { manager.notify(displayId, PROGRESS_ID, builder.build()) } catch (_: SecurityException) { /* 알림 권한 없음 */ }
    }

    private fun bitmap(context: Context, res: Int): Bitmap? {
        val drawable = ContextCompat.getDrawable(context, res) ?: return null
        val size = (64 * context.resources.displayMetrics.density).toInt()
        return Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888).also { drawable.setBounds(0, 0, size, size); drawable.draw(Canvas(it)) }
    }

    /** 앱을 열 때 서버 목록과 맞추기(명세 04 2-6) — 목록에 없는 진행 알림은 지우고, 더 새 번호만 다시 그린다(지운 것은 빼고) */
    fun reconcile(context: Context, displays: JSONArray) {
        val wanted = HashMap<String, Pair<Long, JSONObject>>()
        for (i in 0 until displays.length()) {
            val item = displays.optJSONObject(i) ?: continue
            val id = item.optString("displayId").takeIf { it.startsWith("work:") } ?: continue
            wanted[id] = item.optLong("stamp") to (item.optJSONObject("content") ?: continue)
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            for (shown in context.getSystemService(NotificationManager::class.java).activeNotifications) {
                if (shown.id == PROGRESS_ID && shown.tag != null && !wanted.containsKey(shown.tag) && shown.notification.flags and android.app.Notification.FLAG_ONGOING_EVENT != 0) {
                    NotificationManagerCompat.from(context).cancel(shown.tag, PROGRESS_ID)
                }
            }
        }
        for ((id, value) in wanted) draw(context, id, "update", value.first, value.second, false, 0L)
    }

    /** 다른 기기에서 그 대화를 읽었다(또는 이 기기에서 열었다) — 그 묶음의 알림 · 요약 · 쌓인 줄을 지운다(앱 코드: rx7.java · rw0.java) */
    fun readElsewhere(context: Context, data: Map<String, String>) {
        if (data["account"].isNullOrEmpty() || data["account"] != account(context)) return
        PushKinds.readThread(data)?.let { clearThread(context, it) }
    }

    fun clearThread(context: Context, thread: String) {
        val system = context.getSystemService(Context.NOTIFICATION_SERVICE) as android.app.NotificationManager
        val manager = NotificationManagerCompat.from(context)
        for (shown in system.activeNotifications) {
            if (shown.notification.group == thread) manager.cancel(shown.tag, shown.id)
        }
        prefs(context).edit().remove("lines:$thread").apply()
    }

    /** 로그아웃 — 받은 알림 · 진행 알림을 모두 지우고 꼬리표를 비운다 */
    fun clear(context: Context) {
        NotificationManagerCompat.from(context).cancelAll()
        prefs(context).edit().clear().apply()
    }
}
