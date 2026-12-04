package com.oneulstart.app

import com.oneulstart.app.push.ProgressRules
import com.oneulstart.app.push.ProgressRules.Action
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** 진행 알림 규칙(명세 04 2-4) */
class ProgressRulesTest {
    @Test fun olderOrSameStampIsIgnored() {
        assertEquals(Action.IGNORE, ProgressRules.decide("update", 5, 5, false, true, 0))
        assertEquals(Action.IGNORE, ProgressRules.decide("update", 4, 5, false, true, 0))
        assertEquals(Action.SHOW_ONGOING, ProgressRules.decide("update", 6, 5, false, true, 0))
        assertEquals(Action.IGNORE, ProgressRules.decide("start", 6, null, false, false, 0))
    }

    @Test fun swipedStaysGone() {
        assertEquals(Action.IGNORE, ProgressRules.decide("update", 9, 5, true, false, 0))
        assertEquals(Action.CANCEL, ProgressRules.decide("end", 9, 5, true, false, 300))
    }

    @Test fun endOnlyReplacesAnExistingNotice() {
        assertEquals(Action.SHOW_END, ProgressRules.decide("end", 9, 5, false, true, 300))
        assertEquals(Action.CANCEL, ProgressRules.decide("end", 9, null, false, false, 300))
        assertEquals(Action.CANCEL, ProgressRules.decide("end", 9, 5, false, true, 0))
    }

    @Test fun barAndPoints() {
        assertEquals(1000, ProgressRules.bar(0.4, true))
        assertEquals(250, ProgressRules.bar(0.25, false))
        assertEquals(0, ProgressRules.bar(-1.0, false))
        assertEquals(listOf(250, 500), ProgressRules.points(listOf(0.0, 0.25, 0.5, 1.0)))
    }

    @Test fun loudOnlyInBackground() {
        assertTrue(ProgressRules.loud(alert = true, foreground = false))
        assertFalse(ProgressRules.loud(alert = true, foreground = true))
        assertFalse(ProgressRules.loud(alert = false, foreground = false))
    }
}
