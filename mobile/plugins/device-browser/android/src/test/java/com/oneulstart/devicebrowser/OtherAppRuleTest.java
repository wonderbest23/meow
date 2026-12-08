package com.oneulstart.devicebrowser;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

/** 다른 앱 열기 판단 — 손님 차례 × 손님이 고름의 모든 칸(scripts/device-no-app-jump.test.ts 와 같은 표) */
public class OtherAppRuleTest {
    private static final long NOW = 1_000_000L;

    @Test
    public void agentTurnNeverOpensApps() {
        assertFalse(OtherAppRule.customerChose(true, false, true, NOW, NOW));
        assertFalse(OtherAppRule.customerChose(true, false, false, NOW - 10, NOW));
    }

    @Test
    public void siteCalledAppByItselfStaysOnWeb() {
        // 손님 차례라도 누름 없이 사이트가 스스로 부른 앱 주소(페이지 열자마자 앱 열기)는 열지 않는다
        assertFalse(OtherAppRule.customerChose(false, false, false, 0, NOW));
        assertFalse(OtherAppRule.customerChose(false, true, false, NOW - OtherAppRule.TOUCH_WINDOW_MS - 1, NOW));
        assertFalse(OtherAppRule.customerChose(false, false, false, NOW + 5, NOW));
    }

    @Test
    public void customerTapOpensApp() {
        assertTrue(OtherAppRule.customerChose(false, false, true, 0, NOW));
        assertTrue(OtherAppRule.customerChose(false, false, false, NOW - 200, NOW));
        assertTrue(OtherAppRule.customerChose(true, true, false, NOW - OtherAppRule.TOUCH_WINDOW_MS, NOW));
    }
}
