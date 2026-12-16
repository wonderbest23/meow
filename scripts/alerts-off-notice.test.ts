import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ALERTS_OFF_TEXT, alertsOffDue, OS_SETTINGS_TARGET } from "../lib/push/os-settings";

/*
 * 알림이 꺼져 있을 때 안내 줄 + 운영체제 설정 바로가기(작업표 04-L145, 참고 앱 코드 `os_settings: notifications`) — 규칙:
 *   (a) 보일 때: 거절(denied) · 이미 물었는데 아직 'prompt'. 켜짐(granted) · 아직 안 물음 · 앱 밖(null)은 안 보인다
 *   (b) 글은 알림 묻기 전 화면(23 문서 C-11)의 거절 뒤 글 · 단추 글과 한 벌(화면마다 다른 말 없음)
 *   (c) 단추는 운영체제 '알림' 설정으로 — 웹 다리 → 두 플랫폼 앱 부품이 target=notifications 를 알림 설정 화면으로 연다(옛 앱은 앱 설정 화면)
 *   (d) 자리: 내 설정 › 알림 맨 위 안내 줄 하나(2차 시안 2026-12-16) · 운영자 + 앱 알림 스위치(PUSH_ENABLED)일 때만 · 설정에서 돌아오면 다시 본다
 *   (e) 운영체제 권한 창은 여전히 enableAppPush 한 곳에서만(안내 줄은 권한을 묻지 않는다)
 */
const read = (path: string) => readFileSync(path, "utf8");

// (a)
assert.equal(alertsOffDue("denied", false), true, "거절 → 안내");
assert.equal(alertsOffDue("denied", true), true);
assert.equal(alertsOffDue("prompt", true), true, "물었는데 아직 안 켜짐(안드로이드 12 이하) → 안내");
assert.equal(alertsOffDue("prompt", false), false, "아직 안 물음 → 안내 없음(묻기 전 화면 차례)");
assert.equal(alertsOffDue("granted", true), false, "켜짐 → 안내 없음");
assert.equal(alertsOffDue(null, true), false, "앱 밖 → 안내 없음");

// (b)
const ask = read("app/plan/talk/PushAskScreen.tsx");
assert.ok(ask.includes(ALERTS_OFF_TEXT.line), "거절 뒤 글이 알림 묻기 전 화면과 같다");
assert.ok(ask.includes(`"${ALERTS_OFF_TEXT.action}"`), "단추 글이 알림 묻기 전 화면과 같다");
assert.equal(OS_SETTINGS_TARGET, "notifications");

// (c)
const device = read("lib/native-device.ts");
assert.match(device, /openSettings\(input\?: \{ target\?: "notifications" \}\)/, "웹 다리: target 을 넘긴다");
assert.match(device, /export async function openAppSettings\(target\?: "notifications"\)/);
const swift = read("mobile/ios/App/App/OneulDevicePlugin.swift");
assert.match(swift, /call\.getString\("target"\) == "notifications"[\s\S]*openNotificationSettingsURLString/, "아이폰: 알림 설정 화면(iOS 16+)");
assert.match(swift, /openSettingsURLString/, "아이폰: 옛 운영체제는 앱 설정");
const kt = read("mobile/android/app/src/main/java/com/oneulstart/app/device/OneulDevicePlugin.kt");
assert.match(kt, /call\.getString\("target"\) == "notifications"[\s\S]*ACTION_APP_NOTIFICATION_SETTINGS[\s\S]*EXTRA_APP_PACKAGE/, "안드로이드: 앱 알림 설정 화면");

// (d)
const notice = read("app/plan/my/AlertsOffNotice.tsx");
assert.match(notice, /appPushPermission\(\)/, "앱 부품의 권한 값을 읽는다");
assert.match(notice, /openAppSettings\(OS_SETTINGS_TARGET\)/, "단추 = 운영체제 알림 설정");
assert.match(notice, /visibilitychange/, "설정에서 돌아오면 다시 본다(켜고 오면 줄이 사라짐)");
assert.match(notice, /styles\.v2Notice\b/, "알림 화면 2차 시안(사장님 2026-12-16 · lib/look/sub-v2-my.json)의 파란 기운 안내 줄 — 예전에는 실측 알약 줄(2-7-3)");
assert.ok(!/requestPermission/.test(notice), "(e) 안내 줄은 권한을 묻지 않는다");
const page = read("app/plan/my/alerts/page.tsx");
assert.match(page, /gate\.sees && pushEnabled\(\) \? <AlertsOffNotice \/> : null/, "운영자(또는 모두에게 열기) + 앱 알림 스위치일 때만");
assert.ok(page.indexOf("<AlertsOffNotice") < page.indexOf("<WorkAlerts"), "알림 화면 맨 위");
const push = read("lib/native-push.ts");
assert.match(push, /export async function appPushPermission\(\)/);
assert.equal((push.match(/\.requestPermission\(/g) ?? []).length, 1, "(e) 운영체제 권한 창은 enableAppPush 한 곳");

console.log("alerts-off-notice: 꺼짐 안내 · 알림 설정 바로가기(두 플랫폼) · 운영자 + 스위치 — 통과");
