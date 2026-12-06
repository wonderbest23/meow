/*
 * 탭 화면 새로 받기 판단 — 아래 탭 줄은 화면 전체를 미리 받아(app/plan/talk/TalkNav.tsx) 누르면 바로 보인다. 미리 받은 화면은 최대 5분 묵을 수 있어서,
 * 서버가 읽은 값(사용량 · 연결 목록 등)을 그리는 탭 화면은 보인 뒤 이 판단이 참이면 지금 화면을 둔 채 조용히 새로 받는다(components/fresh-after-show.tsx).
 * 순수 함수 — 서버가 그린 때(servedAt, 서버 시계)와 지금(기기 시계)만 본다. 규칙 시험: scripts/tab-switch-skeleton.test.ts
 */
/** 이보다 오래된 화면은 새로 받는다 */
export const TAB_FRESH_MS = 10_000;
/** 서버 시계가 기기보다 이만큼까지 빠른 것은 그냥 둔다(그 밖은 나이를 모르니 새로 받는다) */
const CLOCK_SLACK_MS = 2_000;

export function tabNeedsFresh(servedAt: number, now: number): boolean {
  if (!Number.isFinite(servedAt) || !Number.isFinite(now)) return true;
  const age = now - servedAt;
  return age > TAB_FRESH_MS || age < -CLOCK_SLACK_MS;
}
