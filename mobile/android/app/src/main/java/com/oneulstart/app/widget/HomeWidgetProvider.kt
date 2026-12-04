package com.oneulstart.app.widget

import android.app.PendingIntent
import android.appwidget.AppWidgetManager
import android.appwidget.AppWidgetProvider
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.graphics.Color
import android.net.Uri
import android.widget.RemoteViews
import com.oneulstart.app.MainActivity
import com.oneulstart.app.R
import com.oneulstart.app.push.OneulLinks
import org.json.JSONObject
import java.io.File

/**
 * 홈 화면 위젯(명세 04 6장) — 2×2 와 2×1(좁으면 축소판). 보여 주는 것은 대화 상대(이름 + 얼굴 또는 몸 색 동그라미)와 [대화] 하나.
 * 위젯 아무 곳이나 누르면 대화. 작업 진행 · 할 일 수 · 예약은 보여 주지 않는다(참고 앱도 보여 주지 않음).
 * 참고 앱의 [통화] 단추는 우리에게 통화 기능이 없어 두지 않는다.
 * 갱신: 앱이 써 둔 home-screen-widget/snapshot.json(앱 폴더)만 읽는다 — 네트워크로 따로 갱신하지 않는다. 아이폰 HomeWidget.swift 와 같은 파일 모양.
 */
open class HomeWidgetProvider : AppWidgetProvider() {
    open val layout: Int = R.layout.widget_home_2x2

    override fun onUpdate(context: Context, manager: AppWidgetManager, ids: IntArray) {
        for (id in ids) manager.updateAppWidget(id, views(context, layout))
    }

    companion object {
        data class Snapshot(val name: String, val bodyKind: String, val bodyHex: String, val portraitFile: String?)

        fun read(context: Context): Snapshot {
            val fallback = Snapshot("오늘창업", "portrait", "#FFFFFF", null)
            val file = File(context.filesDir, "home-screen-widget/snapshot.json")
            return try {
                val json = JSONObject(file.readText())
                Snapshot(json.optString("name", fallback.name).ifBlank { fallback.name }, json.optString("bodyKind", "portrait"), json.optString("bodyHex", "#FFFFFF"), json.optString("portraitFile").ifBlank { null })
            } catch (_: Exception) { fallback }
        }

        /** 앱이 위젯 스냅숏을 쓴다(이름 · 얼굴) — 쓰고 나면 위젯을 다시 그린다 */
        fun writeSnapshot(context: Context, name: String = "오늘창업") {
            val folder = File(context.filesDir, "home-screen-widget").apply { mkdirs() }
            File(folder, "snapshot.json").writeText(JSONObject().put("name", name).put("bodyKind", "portrait").put("bodyHex", "#FFFFFF").toString())
            refresh(context)
        }

        fun refresh(context: Context) {
            val manager = AppWidgetManager.getInstance(context)
            for ((cls, layout) in listOf(HomeWidgetProvider::class.java to R.layout.widget_home_2x2, HomeWidget2x1Provider::class.java to R.layout.widget_home_2x1)) {
                for (id in manager.getAppWidgetIds(ComponentName(context, cls))) manager.updateAppWidget(id, views(context, layout))
            }
        }

        fun views(context: Context, layout: Int): RemoteViews {
            val snapshot = read(context)
            val chat = PendingIntent.getActivity(context, 7001,
                Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse(OneulLinks.CHAT)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            val call = PendingIntent.getActivity(context, 7002,
                Intent(context, MainActivity::class.java).setAction(Intent.ACTION_VIEW).setData(Uri.parse(OneulLinks.CALL)).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
            return RemoteViews(context.packageName, layout).apply {
                setTextViewText(R.id.widget_name, snapshot.name)
                if (snapshot.bodyKind == "portrait") setImageViewResource(R.id.widget_face, R.drawable.widget_logo)
                else setInt(R.id.widget_face, "setColorFilter", try { Color.parseColor(snapshot.bodyHex) } catch (_: Exception) { Color.WHITE })
                setOnClickPendingIntent(R.id.widget_root, chat)
                setOnClickPendingIntent(R.id.widget_chat, chat)
                setOnClickPendingIntent(R.id.widget_call, call)
            }
        }
    }
}

/** 2×1 — 좁은 칸용 축소판(같은 내용, 가로 배치) */
class HomeWidget2x1Provider : HomeWidgetProvider() {
    override val layout: Int = R.layout.widget_home_2x1
}
