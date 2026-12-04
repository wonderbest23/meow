package com.oneulstart.app.push

/**
 * 받은 푸시의 종류 고르기 — 순수 함수(시험: PushKindsTest). 서버 꾸러미: lib/push/payload.ts
 * 구현(앱 코드: 참고 앱 n10.java 의 고르는 순서 — task_progress · secure · trigger=read · 그 밖은 메시지 알림)
 *   PROGRESS  진행 알림
 *   READ      다른 기기에서 읽음 → 그 대화(thread_id)의 알림을 지운다(화면 알림 없음)
 *   SECURE    금고 사건 — 제목이 없으면 조용히(웹 화면에 금고 다시 읽기만), 있으면 알림도
 *   MESSAGE   메시지 · 사람 · 운영자 공지 · 광고(광고는 수신거부 단추를 단다)
 */
object PushKinds {
    enum class Kind { PROGRESS, READ, SECURE, MESSAGE }
    private val THREAD = Regex("^[A-Za-z0-9:_-]{1,90}$")

    fun kind(data: Map<String, String>): Kind = when {
        data["type"] == "task_progress" -> Kind.PROGRESS
        !data["secure"].isNullOrEmpty() -> Kind.SECURE
        data["trigger"] == "read" || data["type"] == "read" -> Kind.READ
        else -> Kind.MESSAGE
    }

    /** 지울 대화 이름 — 모양이 틀리면 null(아무것도 지우지 않음) */
    fun readThread(data: Map<String, String>): String? = data["thread_id"]?.takeIf { THREAD.matches(it) }

    /** 광고 알림이면 수신거부 단추가 여는 우리 사이트 길(그 밖은 null) */
    fun adOptOut(data: Map<String, String>): String? =
        if (data["category"] == "ad_notice") OneulLinks.target(data["opt_out"]) ?: "${OneulLinks.SITE}/plan/my/alerts#promo" else null

    /** 금고 사건 중 화면 알림을 띄우는 것 — 제목이 실려 온 것(새 기기 연결 요청)만 */
    fun secureShows(data: Map<String, String>): Boolean = !data["title"].isNullOrBlank()

    const val AD_OPT_OUT_LABEL = "광고성 정보 수신거부"
}
