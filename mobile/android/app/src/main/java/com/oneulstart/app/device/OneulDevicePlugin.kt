package com.oneulstart.app.device

import android.Manifest
import android.content.Intent
import android.net.Uri
import android.provider.Settings
import androidx.appcompat.app.AlertDialog
import com.getcapacitor.JSObject
import com.getcapacitor.PermissionState
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import com.getcapacitor.annotation.Permission
import com.getcapacitor.annotation.PermissionCallback
import com.oneulstart.app.BuildConfig
import com.oneulstart.app.push.OneulLinks

/**
 * 기기 부품(앱 새 버전 2단계) — 앱 잠금 · 마이크 권한. 아이폰 OneulDevicePlugin.swift 와 같은 이름 · 같은 답. 웹 쪽: lib/native-device.ts
 * 마이크(명세 10 의 12-6 실측): 누르면 앱 설명 없이 곧바로 시스템 권한 창. 거절하면 아무 안내 없음.
 *   다시 묻지 않음 상태(두 번 거절)에서 누르면 앱 안내 창 — 제목 · 설명 + [취소] [설정 열기].
 */
@CapacitorPlugin(name = "OneulDevice", permissions = [Permission(alias = "microphone", strings = [Manifest.permission.RECORD_AUDIO])])
class OneulDevicePlugin : Plugin() {
    private fun trusted(call: PluginCall): Boolean {
        if (OneulLinks.isTrustedCaller(bridge?.webView?.url, BuildConfig.DEBUG)) return true
        call.reject("우리 사이트에서만 쓸 수 있어요")
        return false
    }

    @PluginMethod
    fun appLock(call: PluginCall) {
        if (!trusted(call)) return
        call.resolve(JSObject().put("enabled", OneulAppLock.enabled(context)).put("available", OneulAppLock.deviceSecure(context)))
    }

    @PluginMethod
    fun setAppLock(call: PluginCall) {
        if (!trusted(call)) return
        val (on, reason) = AppLockRules.change(call.getBoolean("enabled", false) == true, OneulAppLock.deviceSecure(context))
        OneulAppLock.save(context, on)
        val out = JSObject().put("enabled", on)
        if (reason != null) out.put("reason", reason)
        call.resolve(out)
    }

    override fun load() {
        OneulCallNotice.onHangUp = { notifyListeners("callHangUp", JSObject()) }
        OneulShareIn.onArrived = { notifyListeners("shareIn", JSObject()) }
    }

    /** 다른 앱에서 공유 받아 둔 것 꺼내기(대화 화면 — lib/talk/share-in.ts) — 꺼내면 지운다. 없거나 한 시간 지났으면 빈 답 */
    @PluginMethod
    fun takeShared(call: PluginCall) {
        if (!trusted(call)) return
        call.resolve(OneulShareIn.take(context) ?: JSObject())
    }

    /** 통화 중 알림 보이기 · 고치기(이름 · 연결된 시각 · 음소거) — 통화 화면(app/plan/talk/voice)이 부른다 */
    @PluginMethod
    fun callShow(call: PluginCall) {
        if (!trusted(call)) return
        val at = call.getLong("connectedAt")
        OneulCallNotice.show(context, call.getString("name") ?: "오늘창업", at?.takeIf { it > 0 }, call.getBoolean("muted", false) == true)
        call.resolve()
    }

    @PluginMethod
    fun callHide(call: PluginCall) {
        if (!trusted(call)) return
        OneulCallNotice.hide(context)
        call.resolve()
    }

    @PluginMethod
    fun microphone(call: PluginCall) {
        if (!trusted(call)) return
        when (AppLockRules.mic(getPermissionState("microphone").toString())) {
            AppLockRules.Mic.GO -> call.resolve(JSObject().put("granted", true))
            AppLockRules.Mic.ASK -> requestPermissionForAlias("microphone", call, "micResult")
            AppLockRules.Mic.SETTINGS -> micOff(call)
        }
    }

    /** 시스템 창의 답 — 거절해도 안내 없이 돌아간다(실측: 1번째 거절) */
    @PermissionCallback
    /** 이 앱의 설정 화면 열기 — 알림을 거절한 뒤 '설정 열기'(23 문서 C-11 알림 묻기 전 화면 틀) */
    @PluginMethod
    fun openSettings(call: PluginCall) {
        if (!trusted(call)) return
        // target "notifications"(참고 앱 코드 os_settings: notifications · 내 설정 › 알림의 꺼짐 안내 줄) — 이 앱의 알림 설정 화면(안드로이드 8 이상 = 최소 버전 26)
        if (call.getString("target") == "notifications") {
            activity.startActivity(Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, context.packageName))
            call.resolve()
            return
        }
        activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
        call.resolve()
    }

    private fun micResult(call: PluginCall) {
        call.resolve(JSObject().put("granted", getPermissionState("microphone") == PermissionState.GRANTED))
    }

    private fun micOff(call: PluginCall) {
        activity.runOnUiThread {
            AlertDialog.Builder(activity)
                .setTitle("마이크가 꺼져 있어요")
                .setMessage("설정에서 마이크 접근을 허용해 주세요.")
                .setNegativeButton("취소") { _, _ -> call.resolve(JSObject().put("granted", false)) }
                .setPositiveButton("설정 열기") { _, _ ->
                    activity.startActivity(Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", context.packageName, null)))
                    call.resolve(JSObject().put("granted", false))
                }
                .setOnCancelListener { call.resolve(JSObject().put("granted", false)) }
                .show()
        }
    }
}
