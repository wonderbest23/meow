/*
 * 대화 화면 타이머 — 값은 실측 표(lib/measured/registry.json) 그대로. 화면 코드는 표 파일을 읽을 수 없어(fs) 숫자로 두고,
 * scripts/talk-flow-timing.test.ts 가 표 값과 같은지 · 가짜 시계에서 그때 지워지는지 본다.
 *   activityIdleMs      상태 한 줄은 마지막 소식 뒤 15초가 지나면 지운다(소식마다 다시 셈) — 02 규칙 7
 *   disconnectQuietMs   흐름이 끊긴 뒤 11초에 상태 줄 · 타자 중만 걷는다(띠는 남는다) — 10 §12-5 실측
 * [다 했어요] 다시 보내기 5초는 lib/agent/remote/handover.ts 의 HANDOVER_TIMING.answerRetryMs(같은 표 줄을 읽는다)
 */
export const TALK_TIMING = {
  /** 표 doc02/4/statusLine.clearAfterIdle */
  activityIdleMs: 15_000,
  /** 표 doc10/12-5/statusLine.quietAfterDisconnect */
  disconnectQuietMs: 11_000,
} as const;

export type TalkTimers = { setTimeout(fn: () => void, ms: number): number | ReturnType<typeof setTimeout>; clearTimeout(id: never): void };
type Cancel = () => void;
const later = (timers: TalkTimers, ms: number, fn: () => void): Cancel => { const id = timers.setTimeout(fn, ms); return () => timers.clearTimeout(id as never); };

/** 상태 한 줄 지우기 예약 — 소식이 올 때마다 앞 예약을 취소하고 다시 부른다(useEffect 정리 함수로 돌려준다) */
export const clearActivityLater = (timers: TalkTimers, clear: () => void): Cancel => later(timers, TALK_TIMING.activityIdleMs, clear);
/** 끊긴 뒤 상태 줄 · 타자 중 걷기 예약 — 답을 받아 채우면 취소 */
export const quietAfterDisconnect = (timers: TalkTimers, quiet: () => void): Cancel => later(timers, TALK_TIMING.disconnectQuietMs, quiet);
