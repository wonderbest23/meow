package com.oneulstart.devicebrowser;

/**
 * 기기 안 브라우저가 다른 앱(앱 스킴 · intent · 전화)을 열어도 되나 — 한 곳의 판단(iOS 는 DeviceBrowserPlugin.swift 의 customerChose, 같은 규칙).
 * 손님 차례(에이전트 차례가 아니거나 손님이 멈춤)이고, 손님이 방금 누른 결과(누름 표시가 있거나 TOUCH_WINDOW_MS 안에 손가락이 닿음)일 때만.
 * 사이트가 페이지를 열자마자 스스로 부른 앱 주소는 열지 않는다 — 모든 사이트에 같은 규칙(규칙 시험 scripts/device-no-app-jump.test.ts · OtherAppRuleTest).
 */
final class OtherAppRule {
    /** 손님이 누른 뒤 이만큼 안에 사이트가 부른 앱 주소는 손님이 고른 것(누름 → 사이트 스크립트 → 앱 주소) */
    static final long TOUCH_WINDOW_MS = 1000;

    private OtherAppRule() {}

    static boolean customerChose(boolean agentTurn, boolean paused, boolean gesture, long lastTouchMs, long nowMs) {
        boolean customerTurn = !agentTurn || paused;
        long since = nowMs - lastTouchMs;
        boolean justTouched = lastTouchMs > 0 && since >= 0 && since <= TOUCH_WINDOW_MS;
        return customerTurn && (gesture || justTouched);
    }
}
