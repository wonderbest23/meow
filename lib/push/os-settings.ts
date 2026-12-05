/*
 * 알림이 꺼져 있을 때 안내 줄 + 운영체제 설정 바로가기(작업표 04-L145).
 * 근거: 참고 앱 코드 사실 — 운영체제 설정 바로가기 동작 `os_settings: notifications`, 권한 요청 `permission: notifications`(명세 04 145줄 · VOC.enums).
 * 모양: 구현(대입) — 23 문서 C-11 '알림 묻기 전 화면'의 거절 뒤 글 '설정 › …'(13 medium #6B6B6B) · 단추 글 '설정 열기'를 그대로 쓰고,
 *   자리는 내 설정 › 알림 화면의 알약 줄(실측 2-7-3: 68 · r34 · 아래 가운데 설명 13)에 한 줄로 얹는다. 새 그림 · 새 틀 없음.
 * 보이는 때: 앱 안(OneulPush 부품) + 운영체제 권한이 거절(denied)이거나, 이미 한 번 물었는데도 아직 켜지지 않음(안드로이드 12 이하는 'prompt' 로 남는다).
 * 스위치: 앱 알림 PUSH_ENABLED + 운영자 계정일 때만(기본 꺼짐). 규칙 시험: scripts/alerts-off-notice.test.ts
 */
export const OS_SETTINGS_TARGET = "notifications" as const;
export const ALERTS_OFF_TEXT = {
  title: "알림이 꺼져 있어요",
  action: "설정 열기",
  line: "설정 › 오늘창업 › 알림에서 켤 수 있어요",
} as const;

/** 운영체제 권한 이름(앱 부품이 주는 값: granted · denied · prompt)과 '이미 물었음'으로 안내 줄을 보일지 */
export function alertsOffDue(permission: string | null | undefined, asked: boolean): boolean {
  if (permission === "denied") return true;
  return permission === "prompt" && asked;
}
