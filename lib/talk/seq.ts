import type { TalkHistoryRow } from "./history";
import type { TalkEvent } from "./protocol";

/*
 * 같은 요청 두 번 막기 · 번호(seq) · 이어 받기 · 되감기 — 참고 앱 앱 코드 사실(명세 02 §2-2 `J/j32.java:266-471` · §3-2 `B/z22.java` · `B/eq2.java:926`).
 *   보내기   같은 clientMsgId 를 다시 보내면 AI 를 부르지 않는다(02 ②-1 · 14 02-L276):
 *            끝난 답 → 기록에서 그대로(replay) · 만드는 중 → 409 TALK_IN_PROGRESS · 끊긴 답 · 3분 넘게 멈춘 답 · 처음 보는 번호 → 보통 차례(again)
 *            흐름 첫 줄 accepted{clientMsgId, seq, prevSeq} — 보내기 응답의 seq(`J/j32.java:337-471`) · prevSeq 는 구멍 찾기용(`J/e12.java:361-364`)
 *   기록     GET /api/talk/history?afterSeq=&limit= (delta) · ?beforeSeq=&limit= (page) → hasMore · nextAfter · headSeq · logEpoch · rewindFloorSeq
 *   되감기   만드는 중이면 503 rewind_in_progress, 대상이 없거나 다른 대화면 409(`J/j32.java:266-316`). 되감으면 logEpoch +1 · rewindFloorSeq = 대상 번호
 * 번호는 서버 표 전체 한 줄 번호(늘어나기만 · 대화 안 차례)다 — 대화별 1부터 빈틈 없는 번호 대신 prevSeq 로 같은 구멍 찾기를 한다(구현 방식).
 * 스위치 TALK_SEQ_ENABLED=1(기본 꺼짐) — 켜기 전에 마이그레이션 20261207171000_talk_seq.sql 적용. 규칙 시험: scripts/talk-seq.test.ts
 */
export const TALK_SEQ_ENV = "TALK_SEQ_ENABLED";
export const talkSeqEnabled = (env: Record<string, string | undefined> = process.env) => env[TALK_SEQ_ENV]?.trim() === "1";
export const TALK_IN_PROGRESS = { status: 409, code: "TALK_IN_PROGRESS", message: "앞서 보낸 말에 아직 답하는 중이에요." } as const;
export const TALK_REWIND_ERRORS = {
  rewind_in_progress: { status: 503, message: "답하는 중이라 지금은 되돌릴 수 없어요." },
  conflict: { status: 409, message: "되돌릴 말을 찾지 못했어요." },
} as const;
/** 한 번에 받는 말 수 상한 */
export const TALK_SEQ_LIMIT = 100;
/** 오래 '보내는 중'인 답은 서버가 중간에 멈춘 것(lib/talk/history.ts staleSendingMs 와 같은 3분) */
const STALE_MS = 3 * 60_000;

export type TalkAcceptedEvent = { type: "accepted"; clientMsgId: string; seq: number; prevSeq: number };
export type TalkAccepted = Omit<TalkAcceptedEvent, "type">;
export type TalkPrior = { said: TalkHistoryRow | null; answer: TalkHistoryRow | null; prevSeq: number } | null;
export type TalkResend =
  | { kind: "again" }
  | { kind: "in_progress" }
  | { kind: "replay"; accepted: TalkAccepted; answer: TalkHistoryRow };

/** 같은 말 번호를 다시 받았을 때 — 기록에 있는 앞 차례로 정한다 */
export function talkResend(prior: TalkPrior, now: number): TalkResend {
  if (!prior?.said || !prior.answer) return { kind: "again" };
  const { said, answer } = prior;
  if (answer.status === "done") return { kind: "replay", accepted: { clientMsgId: said.clientMsgId, seq: said.seq, prevSeq: prior.prevSeq }, answer };
  if (answer.status === "sending" && now - (Date.parse(answer.at) || now) <= STALE_MS) return { kind: "in_progress" };
  return { kind: "again" };
}

/** 끝난 답을 기록에서 그대로 흘려보낸다 — accepted · 글 · 카드 · 보기 칩 · done(AI 를 부르지 않는다) */
export function talkReplayEvents(replay: Extract<TalkResend, { kind: "replay" }>): Array<TalkEvent | TalkAcceptedEvent> {
  const { answer } = replay;
  return [
    { type: "accepted", ...replay.accepted },
    ...(answer.text ? [{ type: "text" as const, text: answer.text }] : []),
    ...(answer.cards ?? []).map((card) => ({ type: "card" as const, card })),
    ...(answer.choices?.length ? [{ type: "choices" as const, options: answer.choices }] : []),
    ...(answer.role === "assistant" && answer.meta?.next?.length ? [{ type: "next" as const, says: answer.meta.next }] : []),
    { type: "done", reason: answer.choices?.length ? "asked" : "end", steps: 0 },
  ];
}

export type TalkPageQuery = { afterSeq?: number; beforeSeq?: number; limit?: number };
const positive = (raw: string | null) => (raw !== null && /^\d{1,15}$/.test(raw) ? Number(raw) : undefined);
/** ?afterSeq · ?beforeSeq · ?limit — 틀린 값은 버리고, 둘 다 오면 null(400) */
export function talkPageQuery(params: URLSearchParams): TalkPageQuery | null {
  const afterSeq = positive(params.get("afterSeq")), beforeSeq = positive(params.get("beforeSeq")), limit = positive(params.get("limit"));
  if (afterSeq !== undefined && beforeSeq !== undefined) return null;
  return {
    ...(afterSeq !== undefined ? { afterSeq } : {}),
    ...(beforeSeq !== undefined && beforeSeq > 0 ? { beforeSeq } : {}),
    ...(limit !== undefined && (afterSeq !== undefined || beforeSeq !== undefined) ? { limit: Math.max(1, Math.min(TALK_SEQ_LIMIT, limit)) } : {}),
  };
}
