package com.oneulstart.app.push

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

/**
 * 파이어베이스 푸시를 받는 곳 — 서버는 알림 모양 없이 데이터 칸만 보낸다(명세 04 1-1).
 * 꾸러미에서 google.* · gcm.* · from · message_type · collapse_key 를 빼고 나머지 글자 칸만 쓴다.
 *   type=task_progress → 진행 알림 / 그 밖 → 메시지 알림. 계정 꼬리표가 다르면 OneulNotices 가 버린다.
 */
class OneulMessagingService : FirebaseMessagingService() {
    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        val data = remoteMessage.data.filterKeys { key ->
            !key.startsWith("google.") && !key.startsWith("gcm.") && key != "from" && key != "message_type" && key != "collapse_key"
        }
        if (data["type"] == "task_progress") OneulNotices.showProgress(applicationContext, data)
        else OneulNotices.showMessage(applicationContext, data)
    }

    /** 토큰이 바뀌면 다음에 앱을 열 때 웹이 다시 등록한다(등록 값이 달라져서) */
    override fun onNewToken(token: String) {
        OneulPushPlugin.tokenChanged(token)
    }
}
