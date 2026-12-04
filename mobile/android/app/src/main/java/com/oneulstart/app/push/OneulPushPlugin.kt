package com.oneulstart.app.push

import android.Manifest
import android.appwidget.AppWidgetManager
import android.content.ComponentName
import android.content.Context
import android.os.Build
import androidx.core.app.NotificationManagerCompat
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.google.firebase.messaging.FirebaseMessaging
import com.oneulstart.app.BuildConfig
import com.oneulstart.app.widget.HomeWidgetProvider
import org.json.JSONArray
import java.util.UUID

/**
 * 앱 알림 · 진행 알림 — 웹 화면(oneulstart.com)이 부르는 네이티브 부품. 아이폰 OneulPushPlugin.swift 와 같은 이름 · 같은 칸.
 * 웹 다리: lib/native-push.ts / 서버 규칙: lib/push(시험 scripts/app-push.test.ts).
 *   registration      기기 번호 · FCM 토큰 · platform:"android" · 앱 빌드 · 진행 알림 가능 · 내용 숨김 — 웹이 POST /api/push/devices
 *   requestPermission 안드로이드 13 이상 알림 권한(POST_NOTIFICATIONS) — 웹이 '처음 일을 맡긴 직후' 한 번(명세 06 6-1)
 *   setAccount        계정 꼬리표(받은 알림의 account 가 다르면 띄우지 않음)
 *   activityTokens    아이폰 전용(진행 표시 갱신 토큰) — 안드로이드는 같은 FCM 토큰으로 진행 알림을 받으므로 늘 빈 목록
 *   reconcile         앱을 열 때 서버 목록과 진행 알림 맞추기
 *   clear             로그아웃 — 알림 · 꼬리표 지우기
 *   homeWidget / addHomeWidget  홈 화면 위젯을 붙일 수 있나 · 붙이기 요청(명세 04 6장 home_widget_add — 앱 안 단추 화면은 실측 대기)
 * 우리 사이트에서 온 호출만 받는다.
 */
@CapacitorPlugin(name = "OneulPush", permissions = [Permission(alias = "notifications", strings = [Manifest.permission.POST_NOTIFICATIONS])])
class OneulPushPlugin : Plugin() {
    companion object {
        private const val PREFS = "oneul.push.device"
        @Volatile private var instance: OneulPushPlugin? = null
        fun tokenChanged(token: String) { instance?.notifyListeners("token", JSObject().put("changed", true)) }
        /** 금고 사건 푸시 — 웹 화면이 금고 상태를 다시 읽는다(앱 코드: secure 칸을 금고로 넘김) */
        fun vaultChanged(event: String) { instance?.notifyListeners("vault", JSObject().put("event", event)) }

        fun deviceId(context: Context): String {
            val prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            prefs.getString("deviceId", null)?.let { return it }
            val made = UUID.randomUUID().toString().lowercase()
            prefs.edit().putString("deviceId", made).apply()
            return made
        }
    }

    override fun load() {
        instance = this
        OneulNotices.ensureChannels(context)
    }

    /** 웹 화면 주소는 화면 줄에서만 읽힌다 — 우리 사이트일 때만 body 를 돈다 */
    private fun trusted(call: PluginCall, body: () -> Unit) {
        activity.runOnUiThread {
            if (OneulLinks.isTrustedCaller(bridge.webView?.url, BuildConfig.DEBUG)) body() else call.reject("not_allowed")
        }
    }

    private fun permissionName(): String = when {
        NotificationManagerCompat.from(context).areNotificationsEnabled() -> "granted"
        Build.VERSION.SDK_INT >= 33 && getPermissionState("notifications") == PermissionState.DENIED -> "denied"
        else -> "prompt"
    }

    @PluginMethod
    fun registration(call: PluginCall) = trusted(call) {
        val messaging = try { FirebaseMessaging.getInstance() } catch (_: IllegalStateException) { null }
        // 파이어베이스 설정 파일(google-services.json)이 없는 빌드면 토큰이 없다 — 웹은 조용히 멈춘다
        if (messaging == null) { call.reject("no_token"); return@trusted }
        messaging.token.addOnCompleteListener { task ->
            val token = if (task.isSuccessful) task.result else null
            if (token.isNullOrBlank()) { call.reject("no_token"); return@addOnCompleteListener }
            call.resolve(JSObject()
                .put("deviceId", deviceId(context)).put("token", token).put("platform", "android")
                .put("appBuild", BuildConfig.VERSION_CODE.toString())
                .put("taskProgress", OneulNotices.progressAllowed(context)).put("contentHidden", false)
                .put("permission", permissionName()))
        }
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) = trusted(call) {
        if (Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED) {
            call.resolve(JSObject().put("granted", NotificationManagerCompat.from(context).areNotificationsEnabled()))
        } else requestPermissionForAlias("notifications", call, "permissionAnswered")
    }

    @PermissionCallback
    private fun permissionAnswered(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("notifications") == PermissionState.GRANTED))
    }

    @PluginMethod
    fun setAccount(call: PluginCall) = trusted(call) {
        OneulNotices.setAccount(context, call.getString("account"))
        call.resolve()
    }

    @PluginMethod
    fun activityTokens(call: PluginCall) = trusted(call) {
        call.resolve(JSObject().put("deviceId", deviceId(context)).put("tokens", JSArray()))
    }

    @PluginMethod
    fun reconcile(call: PluginCall) = trusted(call) {
        val displays = call.getArray("displays") ?: JSArray()
        OneulNotices.reconcile(context, JSONArray(displays.toString()))
        call.resolve()
    }

    /** 이 기기에서 작업 대화를 열었다 — 그 대화의 알림을 지운다 */
    @PluginMethod
    fun clearThread(call: PluginCall) = trusted(call) {
        val thread = call.getString("threadId")
        if (thread != null && PushKinds.readThread(mapOf("thread_id" to thread)) != null) OneulNotices.clearThread(context, thread)
        call.resolve()
    }

    @PluginMethod
    fun clear(call: PluginCall) = trusted(call) {
        OneulNotices.clear(context)
        call.resolve()
    }

    @PluginMethod
    fun homeWidget(call: PluginCall) = trusted(call) {
        val addable = Build.VERSION.SDK_INT >= 26 && AppWidgetManager.getInstance(context).isRequestPinAppWidgetSupported
        call.resolve(JSObject().put("addable", addable))
    }

    @PluginMethod
    fun addHomeWidget(call: PluginCall) = trusted(call) {
        val manager = AppWidgetManager.getInstance(context)
        val asked = Build.VERSION.SDK_INT >= 26 && manager.isRequestPinAppWidgetSupported && manager.requestPinAppWidget(ComponentName(context, HomeWidgetProvider::class.java), null, null)
        call.resolve(JSObject().put("asked", asked))
    }
}
