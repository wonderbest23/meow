package com.oneulstart.app.push

import java.net.URI

/**
 * 알림 · 위젯이 여는 곳과 웹 호출을 믿을 수 있는지 — 아이폰 OneulLinks(OneulPushPlugin.swift)와 같은 규칙.
 * 근거: 참고 앱은 자기 앱 주소만 연다(명세 04 1-5). 우리는 우리 사이트 주소와 oneulstart://chat · oneulstart://call(위젯 [통화]) 만.
 * java.net.URI 만 써서 JVM 단위 시험(OneulLinksTest)에서 그대로 돈다.
 */
object OneulLinks {
    const val SITE = "https://oneulstart.com"
    const val CHAT = "oneulstart://chat"
    const val CALL = "oneulstart://call"

    /** 열어도 되는 주소면 웹 화면이 열 https 주소, 아니면 null */
    fun target(raw: String?): String? {
        if (raw.isNullOrBlank()) return null
        val uri = try { URI(raw) } catch (_: Exception) { return null }
        if (uri.scheme == "oneulstart") return when (uri.host) { "chat" -> "$SITE/plan/talk"; "call" -> "$SITE/plan/talk/voice"; else -> null }
        if (uri.scheme != "https" || uri.host?.lowercase() != "oneulstart.com" || uri.rawUserInfo != null || uri.port != -1) return null
        return uri.toString()
    }

    /** 앱 부품을 부른 웹 화면이 우리 사이트인지(개발 빌드만 localhost 허용) */
    fun isTrustedCaller(url: String?, debug: Boolean = false): Boolean {
        if (url.isNullOrBlank()) return false
        val uri = try { URI(url) } catch (_: Exception) { return false }
        val host = uri.host?.lowercase() ?: return false
        if (debug && host == "localhost") return true
        return uri.scheme == "https" && (host == "oneulstart.com" || host == "www.oneulstart.com")
    }
}
