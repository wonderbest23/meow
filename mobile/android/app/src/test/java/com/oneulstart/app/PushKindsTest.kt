package com.oneulstart.app

import com.oneulstart.app.push.PushKinds
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class PushKindsTest {
    @Test fun picksKindInReferenceOrder() {
        assertEquals(PushKinds.Kind.PROGRESS, PushKinds.kind(mapOf("type" to "task_progress", "secure" to "new_key")))
        assertEquals(PushKinds.Kind.SECURE, PushKinds.kind(mapOf("type" to "secure", "secure" to "access_off")))
        assertEquals(PushKinds.Kind.READ, PushKinds.kind(mapOf("type" to "read", "trigger" to "read", "thread_id" to "work:r1")))
        assertEquals(PushKinds.Kind.MESSAGE, PushKinds.kind(mapOf("type" to "people", "trigger" to "request_accepted")))
        assertEquals(PushKinds.Kind.MESSAGE, PushKinds.kind(mapOf("type" to "anything_new")))
    }

    @Test fun readThreadMustBeSafe() {
        assertEquals("work:r1", PushKinds.readThread(mapOf("thread_id" to "work:r1")))
        assertNull(PushKinds.readThread(mapOf("thread_id" to "../x")))
        assertNull(PushKinds.readThread(emptyMap()))
    }

    @Test fun adGetsOptOutOnlyOnOurSite() {
        assertNull(PushKinds.adOptOut(mapOf("type" to "operator_notice")))
        assertTrue(PushKinds.adOptOut(mapOf("category" to "ad_notice", "opt_out" to "https://evil.example/x"))!!.contains("/plan/my/alerts"))
    }

    @Test fun quietSecureEventsHaveNoTitle() {
        assertFalse(PushKinds.secureShows(mapOf("secure" to "access_off")))
        assertTrue(PushKinds.secureShows(mapOf("secure" to "transfer_request", "title" to "새 기기 연결 요청")))
    }
}
