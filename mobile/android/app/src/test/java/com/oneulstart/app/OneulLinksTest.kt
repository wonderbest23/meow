package com.oneulstart.app

import com.oneulstart.app.push.OneulLinks
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** 알림 · 위젯이 여는 곳은 우리 사이트와 oneulstart://chat 뿐(명세 04 1-5) · 우리 사이트에서 온 호출만 받는다 */
class OneulLinksTest {
    @Test fun opensOnlyOurSite() {
        assertEquals("https://oneulstart.com/plan/talk", OneulLinks.target("oneulstart://chat"))
        assertEquals("https://oneulstart.com/plan/talk/voice", OneulLinks.target("oneulstart://call"))
        assertEquals("https://oneulstart.com/plan/talk?run=abc", OneulLinks.target("https://oneulstart.com/plan/talk?run=abc"))
        assertNull(OneulLinks.target("https://evil.example/plan"))
        assertNull(OneulLinks.target("https://oneulstart.com.evil.example/"))
        assertNull(OneulLinks.target("https://user@oneulstart.com/"))
        assertNull(OneulLinks.target("https://oneulstart.com:8443/"))
        assertNull(OneulLinks.target("http://oneulstart.com/"))
        assertNull(OneulLinks.target("oneulstart://pay"))
        assertNull(OneulLinks.target("javascript:alert(1)"))
        assertNull(OneulLinks.target(null))
    }

    @Test fun trustsOnlyOurPages() {
        assertTrue(OneulLinks.isTrustedCaller("https://oneulstart.com/plan"))
        assertTrue(OneulLinks.isTrustedCaller("https://www.oneulstart.com/plan"))
        assertFalse(OneulLinks.isTrustedCaller("https://accounts.kakao.com/login"))
        assertFalse(OneulLinks.isTrustedCaller("http://oneulstart.com/"))
        assertFalse(OneulLinks.isTrustedCaller("http://localhost:3000/"))
        assertTrue(OneulLinks.isTrustedCaller("http://localhost:3000/", debug = true))
    }
}
