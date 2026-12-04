package com.oneulstart.app

import com.oneulstart.app.device.AppLockRules
import com.oneulstart.app.device.AppLockRules.Foreground
import com.oneulstart.app.device.AppLockRules.Mic
import org.junit.Assert.assertEquals
import org.junit.Test

class AppLockRulesTest {
    @Test fun noDeviceLockMeansNoAppLock() {
        assertEquals(false to AppLockRules.NO_DEVICE_LOCK, AppLockRules.change(requested = true, deviceSecure = false))
        assertEquals(true to null, AppLockRules.change(requested = true, deviceSecure = true))
        assertEquals(false to null, AppLockRules.change(requested = false, deviceSecure = false))
    }

    @Test fun promptCoveringTheAppDoesNotRelock() {
        assertEquals(true, AppLockRules.lockOnBackground(enabled = true, authenticating = false))
        assertEquals(false, AppLockRules.lockOnBackground(enabled = true, authenticating = true))
        assertEquals(false, AppLockRules.lockOnBackground(enabled = false, authenticating = false))
    }

    @Test fun asksOnceThenWaitsForTap() {
        assertEquals(Foreground.ASK, AppLockRules.onForeground(locked = true, needsAuth = true, authenticating = false, deviceSecure = true))
        assertEquals(Foreground.NONE, AppLockRules.onForeground(locked = true, needsAuth = false, authenticating = false, deviceSecure = true))
        assertEquals(Foreground.NONE, AppLockRules.onForeground(locked = true, needsAuth = true, authenticating = true, deviceSecure = true))
        assertEquals(Foreground.NONE, AppLockRules.onForeground(locked = false, needsAuth = true, authenticating = false, deviceSecure = true))
        assertEquals(Foreground.RELEASE, AppLockRules.onForeground(locked = true, needsAuth = true, authenticating = false, deviceSecure = false))
    }

    @Test fun micAsksDirectlyAndSendsToSettingsOnlyWhenBlocked() {
        assertEquals(Mic.GO, AppLockRules.mic("granted"))
        assertEquals(Mic.ASK, AppLockRules.mic("prompt"))
        assertEquals(Mic.ASK, AppLockRules.mic("prompt-with-rationale"))
        assertEquals(Mic.SETTINGS, AppLockRules.mic("denied"))
    }
}
