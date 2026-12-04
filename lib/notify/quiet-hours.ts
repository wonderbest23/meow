/*
 * 밤 금지 시간(한국 시간 21시 ~ 8시) — 단계 안내 문자(journey-alerts.ts)와 작업 알림(notify-work/rules.ts)이 같은 규칙을 쓴다.
 * 이 파일은 아무것도 가져오지 않는다 — 화면 파일이 불러도 서버 전용 파일에 닿지 않게(시험: scripts/client-server-only.test.ts).
 */
export const JOURNEY_SEND_HOUR_KST = 8, JOURNEY_STOP_HOUR_KST = 21;
const kstHour = (now: number) => new Date(now + 9 * 60 * 60_000).getUTCHours();
/** 울려도 되는 시간인가(8시 ~ 21시 전) */
export const inJourneySendWindow = (now: number) => { const hour = kstHour(now); return hour >= JOURNEY_SEND_HOUR_KST && hour < JOURNEY_STOP_HOUR_KST; };
