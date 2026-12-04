package com.oneulstart.app.device

/**
 * 앱 잠금 · 마이크 판단만(안드로이드 부품 없이) — JVM 단위 시험(AppLockRulesTest)에서 그대로 돈다. 아이폰 OneulDevicePlugin.swift 와 같은 규칙.
 * 근거: 명세 10 의 12-3(앱 잠금 = 기기 잠금을 빌려 씀, 기기 잠금이 없으면 켜지지 않고 토스트) · 12-6(마이크 권한 흐름).
 */
object AppLockRules {
    const val NO_DEVICE_LOCK = "no_device_lock"

    /** 켜기 · 끄기 요청 → (저장할 값, 웹에 알릴 까닭). 기기에 화면 잠금이 없으면 켜지지 않는다 */
    fun change(requested: Boolean, deviceSecure: Boolean): Pair<Boolean, String?> =
        if (requested && !deviceSecure) false to NO_DEVICE_LOCK else requested to null

    /** 뒤로 갈 때 잠글지 — 확인 창(기기 암호 화면)이 앞을 가려 뒤로 간 것은 빼야 되풀이되지 않는다 */
    fun lockOnBackground(enabled: Boolean, authenticating: Boolean): Boolean = enabled && !authenticating

    enum class Foreground { NONE, ASK, RELEASE }

    /** 앞으로 왔을 때 — 가려져 있고 물을 차례면 묻는다. 켠 뒤 기기 잠금을 지웠으면 갇히지 않게 풀고 끈다 */
    fun onForeground(locked: Boolean, needsAuth: Boolean, authenticating: Boolean, deviceSecure: Boolean): Foreground = when {
        !locked || !needsAuth || authenticating -> Foreground.NONE
        !deviceSecure -> Foreground.RELEASE
        else -> Foreground.ASK
    }

    enum class Mic { GO, ASK, SETTINGS }

    /** 마이크 — 허용이면 바로, 물을 수 있으면 곧바로 시스템 창(앱 설명 없음), 다시 물을 수 없으면 앱 안내 창 */
    fun mic(state: String): Mic = when (state) {
        "granted" -> Mic.GO
        "denied" -> Mic.SETTINGS
        else -> Mic.ASK
    }
}
