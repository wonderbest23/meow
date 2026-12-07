import type { TalkMessage } from "./protocol";

/*
 * 실시간으로 그린 순서 = 저장된 것을 다시 읽어 그린 순서(2026-12-07 운영 iOS: 승인 카드 [취소] 뒤 AI 의 '…닫았어요'가 실시간에는 승인 카드 위에, 다시 열면 맨 아래에).
 * 다시 읽으면 서버 기록은 받은 차례(seq)대로다. 그러니 화면이 대화에 넣는 말은 ① 서버에 올리는 차례와 같은 자리에 넣고 ② 넣는 그 순간 올린다(Talk 의 approved · kept).
 *
 * keptPlace — 대화 기록에 남길 카드(답한 승인 · 선택지 · 끝난 서버 브라우저 카드)와 그 손님 말풍선을 넣을 자리.
 *   넘겨받기가 끝나는 그 순간 결과 차례(숨은 손님 말 report — lib/talk/report.ts)가 먼저 줄을 섰을 수 있고, AI 답은 그 말 바로 뒤에 붙는다.
 *   끝에 아직 서버로 떠나지 않은 결과 차례(와 그 답)만 이어져 있으면 그 앞 — 지금 올리면 서버에서도 그 차례보다 앞이다.
 *   이미 떠난 결과 차례(sent)는 서버가 먼저 받았으니 넘지 않는다(맨 끝). 손님이 직접 한 말도 넘어 올라가지 않는다.
 * ReportHold — 손님이 답하는 중인 일 카드(승인 · 선택을 눌렀고 그 카드가 아직 대화 기록에 들어가기 전)의 결과 차례는 세우지 않고 맡아 둔다.
 *   카드가 기록에 들어가면(또는 답이 실패 · 오래 걸리면) 그때 세운다 — 카드 · 손님 말풍선 → 결과 차례 → AI 답 순서가 실시간에도 서버에도 같다.
 * 규칙 시험: scripts/talk-live-order.test.ts(모든 엇갈림에서 실시간 = 다시 읽기) · scripts/talk-cards.test.ts
 */
export function keptPlace(messages: readonly TalkMessage[], sent: (message: TalkMessage) => boolean = (message) => message.seq !== undefined): number {
  let place = messages.length;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].report) { if (sent(messages[i])) break; place = i; continue; }
    if (messages[i].role === "user") break;
  }
  return place;
}

/** 답하는 중인 일 카드의 결과 차례를 맡아 둔다 — hold(카드) · stash(카드, 결과 차례) → 맡았나 · release(카드) → 맡아 둔 결과 차례 */
export function createReportHold() {
  const holding = new Set<string>(), stashed = new Map<string, TalkMessage>();
  return {
    hold(cardId: string) { holding.add(cardId); },
    holds(cardId: string) { return holding.has(cardId); },
    /** 맡는 중인 카드면 결과 차례를 맡아 두고 true — 부르는 쪽은 세우지 않는다 */
    stash(cardId: string, notice: TalkMessage): boolean { if (!holding.has(cardId)) return false; stashed.set(cardId, notice); return true; },
    release(cardId: string): TalkMessage | undefined { holding.delete(cardId); const notice = stashed.get(cardId); stashed.delete(cardId); return notice; },
  };
}
/** 맡아 둔 채 이만큼 지나면 그냥 세운다(답이 오지 않거나 카드가 사라져도 결과가 대화에서 빠지지 않게) */
export const REPORT_HOLD_MS = 20_000;
