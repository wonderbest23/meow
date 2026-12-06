import type { TalkCallLine, TalkMessage } from "./protocol";

/*
 * 통화 방 — ☰ 서랍의 '통화' 묶음 · 그 줄이 여는 통화 한 통의 화면(참고 앱 실측 2026-12-06, 저장소 밖 측정 폴더 act2/20-outside · screens 135~137).
 *   참고 앱   전화 일은 기본 대화 밖에 따로 한 칸(서랍 아래 묶음 — 📞 + 제목 / 회색 한 줄). 누르면 그 통화의 방: 머리줄(☰ · 제목 두 줄) → 시각 →
 *             받아쓰기 말풍선(상대 왼쪽 · 우리 AI 오른쪽) → 맨 아래 '통화 끝 · 시각'. 입력줄 · 아래 탭 없음. 새 대화 단추는 없다
 *   우리      전화는 대화 안 승인 카드로 시작한다(lib/phone/tool.ts — 그대로). 손님이 [걸기]를 누른 카드(chosen approve)마다 서랍에 한 줄 ·
 *             끝나면 카드에 남긴 받아쓰기(lib/talk/call-card.ts ended.lines)로 방을 그린다. 자료는 이 기기의 대화 기록뿐 — 서버 · AI 를 부르지 않는다
 *   꺼짐      전화 기능이 꺼진 계정(GET /api/talk/calls phone false · 운영은 업체가 없어 언제나 꺼짐)은 서랍도 화면도 그대로 —
 *             걸린 카드가 이 기기에 없으면 묻지도 않는다(app/plan/talk/DrawerCalls.tsx), 방 주소는 없는 화면(404 — app/plan/talk/call/page.tsx)
 * 규칙 시험: scripts/talk-call-rooms.test.ts · 화면 규칙 scripts/ui-rules.d/call-rooms.mjs
 */
export type CallRoom = {
  id: string; planId: string | null; title: string; counterpart: string; number: string;
  /** 건 때(카드가 든 말의 때) · 받은 때 · 끝난 때 */ at: number; from?: number; endedAt?: number;
  outcome?: string; lines: TalkCallLine[];
};
export type CallThread = { planId: string | null; messages: readonly TalkMessage[] };

/** 서랍에 두는 통화 줄 상한 — 오래된 것은 서랍에서만 빠진다(기록은 대화에 그대로) */
export const CALL_ROOM_LIMIT = 20;
const ID = /^[A-Za-z0-9_-]{1,120}$/;
const PLAN = /^[A-Za-z0-9_-]{1,80}$/;

/** 우리 말 — 참고 앱 원문을 쓰지 않는다 */
export const CALL_ROOM_TEXT = {
  label: "통화",
  sub: (partner: string) => `${partner}이 건 전화`,
  head: (partner: string, room: Pick<CallRoom, "counterpart">) => `${partner}이 ${room.counterpart}에 건 전화`,
  end: (when: string) => `통화 끝 · ${when}`,
  live: "통화 중이에요. 끝나면 받아 쓴 말이 여기에 남아요.",
  none: "받아 쓴 말이 남아 있지 않아요.",
} as const;

/** 대화 기록들에서 통화 방 목록 — 손님이 [걸기]를 누른 카드만 · 최근 것 먼저 · 같은 카드는 한 번 */
export function callRooms(threads: readonly CallThread[]): CallRoom[] {
  const seen = new Set<string>(), out: CallRoom[] = [];
  for (const thread of threads) for (const message of thread.messages) for (const card of message.cards ?? []) {
    if (card.kind !== "call" || card.chosen !== "approve" || !ID.test(card.id) || seen.has(card.id)) continue;
    seen.add(card.id);
    out.push({
      id: card.id, planId: thread.planId, title: card.title, counterpart: card.counterpart, number: card.number, at: message.at,
      ...(card.ended?.from ? { from: card.ended.from } : {}), ...(card.ended ? { endedAt: card.ended.at, outcome: card.ended.outcome } : {}),
      lines: card.ended?.lines ?? [],
    });
  }
  return out.sort((a, b) => (b.endedAt ?? b.at) - (a.endedAt ?? a.at)).slice(0, CALL_ROOM_LIMIT);
}

/** 통화 방 주소 — 카드 번호와 그 대화의 사업 번호만(번호 · 받아쓰기는 주소에 싣지 않는다) */
export function callRoomHref(room: Pick<CallRoom, "id" | "planId">): string {
  const query = new URLSearchParams({ id: room.id });
  if (room.planId) query.set("planId", room.planId);
  return `/plan/talk/call?${query.toString()}`;
}

/** 주소에서 방 열쇠 — 모양이 아니면 null */
export function readCallRoomQuery(search: string): { id: string; planId: string | null } | null {
  const params = new URLSearchParams(search), id = params.get("id") ?? "", plan = params.get("planId");
  if (!ID.test(id) || (plan !== null && !PLAN.test(plan))) return null;
  return { id, planId: plan };
}

/** 이 기기에 적힌 대화들(사업 전 · 사업마다) — 대화 저장 열쇠(lib/talk/storage.ts talkKey)를 훑는다 */
const THREAD_KEY = /^oneulstart\.talk\.([A-Za-z0-9_-]{1,80})$/;
const NOT_THREAD = new Set(["last", "connectDraft"]);
export function deviceThreadIds(keys: readonly string[]): Array<string | null> {
  const out: Array<string | null> = [];
  for (const key of keys) { const id = key.match(THREAD_KEY)?.[1]; if (id && !NOT_THREAD.has(id)) out.push(id === "new" ? null : id); }
  return out;
}
