/*
 * 바깥 연동 카드(kind "outbound")의 모양 · 저장 · 기록 한 곳 — 공유 파일(protocol · storage · TalkCards · Talk)에는 이 함수를 부르는 한 줄씩만.
 *   text   문자 · 알림톡 승인 카드: 보내는 번호(주소 줄 자리) · 받는 사람 · 글 전문 · 종류 · 어림 요금 · [취소] [보내기]
 *   sign   서명 요청 승인 카드: 문서 이름 · 서명할 사람 · 받을 곳 · 기한 · [취소] [서명 요청 보내기]
 *   need   연결이 없을 때 — 연결 화면을 여는 카드 한 장(설정 여는 카드와 같은 틀)
 *   sign + via "link"  자체 서명 링크(lib/sign-link) — [서명 링크 만들기] 뒤 [링크 복사] · [공유] · [요청 취소]. 링크(토큰)는 카드에도 저장하지 않는다(이 기기 · 서버 대화 기록 · AI 어디에도) —
 *          만든 그 화면에서만 보이고, 다시 열면 [새 링크 받기](옛 링크는 끊김). 카드에는 보낸 뒤 표(live — 요청 번호만) · 열람 · 상태 · 서명본 모음함 항목만
 *   저장   chosen(답) · live(서명 요청을 보낸 뒤 표) · result(결과 한 줄) · ended(서명 끝 · 거절)를 카드에 적어 둔다 — 새로 열어도 단추가 다시 살아나지 않는다
 *   기록   AI 에게 다시 보내는 지난 대화(outboundHistory)에는 번호 · 글 · 서명자 연락처를 싣지 않는다(종류 · 상태만)
 */
export type OutboundRow = { name: string; value: string };
export type TalkOutboundCard = {
  kind: "outbound"; id: string; mode: "text" | "sign" | "need"; title: string; line: string; emoji: string; site: string;
  rows: OutboundRow[]; verb: string; question: string;
  /** 서버가 서명한 보내기 표(승인 전) */ ticket?: string;
  /** need — 연결 화면 주소(우리 주소만) */ href?: string;
  chosen?: "approve" | "decline";
  /** sign — 보낸 뒤 표(상태를 다시 읽는다) */ live?: string;
  result?: string;
  ended?: boolean;
  /** sign — 자체 서명 링크 갈래 */ via?: "link";
  /** via link — 받은 분이 열었다 · 끝난 상태 · 서명본 모음함 항목 */ opened?: boolean;
  state?: "waiting" | "signed" | "declined" | "canceled";
  signedArtifactId?: string;
};
export type OutboundPatch = Partial<Pick<TalkOutboundCard, "chosen" | "live" | "result" | "ended" | "opened" | "state" | "signedArtifactId">>;
export const OUTBOUND_LIMITS = { rows: 6, name: 20, value: 2100, title: 80, line: 300 } as const;
export const INTEGRATIONS_HREF = "/plan/my/apps";
const TICKET = /^[A-Za-z0-9_-]{10,6000}\.[A-Za-z0-9_-]{20,200}$/;
const str = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const HREF = /^\/plan\/my\/apps(\?integration=[a-z]{2,20})?$/;
const LINK_STATES = ["waiting", "signed", "declined", "canceled"] as const;

export function cleanOutboundCard(card: Record<string, unknown>): TalkOutboundCard | null {
  if (card.kind !== "outbound" || !str(card.id, 120) || !card.id || (card.mode !== "text" && card.mode !== "sign" && card.mode !== "need")) return null;
  if (!str(card.title, OUTBOUND_LIMITS.title) || !str(card.line, OUTBOUND_LIMITS.line) || !str(card.emoji, 8) || !str(card.site, 120) || !str(card.verb, 20) || !str(card.question, 120)) return null;
  const rows = (Array.isArray(card.rows) ? card.rows : []).flatMap((item): OutboundRow[] => {
    const row = (item ?? {}) as Record<string, unknown>;
    return str(row.name, OUTBOUND_LIMITS.name) && row.name && str(row.value, OUTBOUND_LIMITS.value) && row.value ? [{ name: row.name, value: row.value }] : [];
  }).slice(0, OUTBOUND_LIMITS.rows);
  const ticket = str(card.ticket, 6300) && TICKET.test(card.ticket) ? card.ticket : undefined;
  const live = str(card.live, 6300) && TICKET.test(card.live) ? card.live : undefined;
  const href = str(card.href, 60) && HREF.test(card.href) ? card.href : undefined;
  if (card.mode === "need" ? !href : !ticket) return null;
  return {
    kind: "outbound", id: card.id, mode: card.mode, title: card.title, line: card.line, emoji: card.emoji, site: card.site, rows, verb: card.verb, question: card.question,
    ...(ticket ? { ticket } : {}), ...(href ? { href } : {}),
    ...(card.chosen === "approve" || card.chosen === "decline" ? { chosen: card.chosen } : {}),
    ...(live ? { live } : {}), ...(str(card.result, 200) && card.result ? { result: card.result } : {}), ...(card.ended === true ? { ended: true } : {}),
    ...(card.mode === "sign" && card.via === "link" ? {
      via: "link" as const,
      ...(card.opened === true ? { opened: true } : {}),
      ...((LINK_STATES as readonly unknown[]).includes(card.state) ? { state: card.state as (typeof LINK_STATES)[number] } : {}),
      ...(str(card.signedArtifactId, 80) && /^[A-Za-z0-9_-]{6,80}$/.test(card.signedArtifactId) ? { signedArtifactId: card.signedArtifactId } : {}),
    } : {}),
  };
}

/** AI 에게 다시 보낼 한 줄 — 종류 · 상태만(번호 · 글 · 연락처 · 표 없음) */
export function outboundHistory(card: TalkOutboundCard): string {
  if (card.mode === "need") return `(연결 안내 카드: ${card.title})`;
  const what = card.mode === "sign" ? (card.via === "link" ? "서명 링크 카드" : "서명 요청 카드") : "문자 카드";
  const state = card.chosen === "decline" ? "손님이 취소" : card.chosen === "approve" ? (card.result ? card.result.replace(/\d{6,}/g, "") : "보내는 중") : "손님 답 기다림";
  return `(${what}: ${card.title} · ${state})`;
}

export function patchOutboundCard<T extends { cards?: ReadonlyArray<{ id: string; kind: string }> }>(messages: readonly T[], cardId: string, patch: OutboundPatch): T[] {
  return messages.map((message) => (message.cards?.some((card) => card.id === cardId && card.kind === "outbound")
    ? { ...message, cards: message.cards.map((card) => (card.id === cardId && card.kind === "outbound" ? { ...card, ...patch } : card)) }
    : message));
}
