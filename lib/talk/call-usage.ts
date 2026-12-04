/*
 * 통화 분 — 음성 대화 · 전화 대행이 쓴 시간을 사용량으로 남긴다. 표를 새로 만들지 않고 하루 공유 카운터(rate_limits · lib/rate-limit.ts)에 분만큼 한 칸씩 올린다.
 *   전화   상대가 받은 때부터 끝난 때까지, 분 단위 올림(받지 않은 전화는 0분). 끝났다는 기록은 통화 하나에 한 번(lib/phone/service.ts)
 *   음성   서버가 낸 시작 표의 시각부터 끝낸 때까지(lib/talk/calls-server.ts) — 화면이 보낸 시간을 믿지 않는다
 * 내 설정의 오늘 사용량이 같은 이름(CALL_MINUTE_BUCKETS)을 읽을 수 있다. 규칙 시험: scripts/talk-voice-phone.test.ts P10
 */
export type CallKind = "voice" | "phone";
export const CALL_MINUTE_BUCKETS: Record<CallKind, string> = { voice: "talk-voice-minutes", phone: "talk-phone-minutes" };
/** 한 통화에서 적는 분의 상한(잘못된 시각이 하루 사용량을 부풀리지 않게) */
export const CALL_MINUTES_CAP = 60;

export function callMinutes(input: { answeredAt?: number; endedAt?: number }): number {
  if (!input.answeredAt || !input.endedAt || input.endedAt <= input.answeredAt) return 0;
  return Math.min(CALL_MINUTES_CAP, Math.ceil((input.endedAt - input.answeredAt) / 60_000));
}

/** 분만큼 카운터를 올린다 — bump 는 공유 카운터 한 칸(checkRateLimit 을 감싼 것) */
export async function recordCallMinutes(userId: string, kind: CallKind, minutes: number, bump: (bucket: string, key: string) => Promise<void>): Promise<void> {
  const count = Math.min(CALL_MINUTES_CAP, Math.max(0, Math.floor(minutes)));
  for (let i = 0; i < count; i++) await bump(CALL_MINUTE_BUCKETS[kind], userId);
}
