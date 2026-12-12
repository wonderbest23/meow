import { CONTACT_NEEDS, contactRow, isContactMethodId, type ContactMethod, type ContactMethodId } from "./contact";
import type { TalkCallCard, TalkCard, TalkContactCard, TalkMessage } from "./protocol";

/*
 * 연락 방법 카드(kind "contact")의 저장 · 고름 · 기록 한 곳 — 공유 파일(storage.ts · Talk.tsx · TalkCards.tsx)에는 이 함수를 부르는 한 줄씩만.
 *   저장   cleanContactCard — 방법은 표에 있고 그 방법의 값 꼴(lib/talk/contact.ts CONTACT_NEEDS)에 맞는 것만(유선 번호의 문자 · 꼴이 틀린 주소는 버린다)
 *   고름   patchContactCard — AI 대신 걸기(통화표가 있는 카드의 전화)를 고르면 그 자리가 예전 전화 카드(kind call — 승인 카드 [취소] [걸기])가 된다.
 *          다른 방법은 확인 단계(picked) · [다른 방법]은 picked 를 지운다 · 앱을 열면 opened 에 더한다
 *   기록   contactHistory — AI 에게 다시 보내는 지난 대화 한 줄(상대 · 일 · 방법 이름 · 손님이 한 것). 번호 · 계정 · 주소는 싣지 않는다
 */
const str = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const TICKET = /^[A-Za-z0-9_-]{10,4000}\.[A-Za-z0-9_-]{20,200}$/;
export const CONTACT_LIMITS = { message: 600, questions: 5, question: 80 } as const;

/** 카드에 남길 방법 — 표에 있고 · 값 꼴이 맞고(꼴이 바꾼 값과 같고) · 방법마다 하나 */
export function cleanContactMethods(raw: unknown): ContactMethod[] {
  const seen = new Set<string>();
  return (Array.isArray(raw) ? raw : []).flatMap((item): ContactMethod[] => {
    const one = (item ?? {}) as { id?: unknown; value?: unknown };
    if (!isContactMethodId(one.id) || seen.has(one.id) || !str(one.value, 120)) return [];
    const row = contactRow(one.id)!;
    if (CONTACT_NEEDS[row.needs]?.(one.value) !== one.value) return [];
    seen.add(one.id);
    return [{ id: one.id, value: one.value }];
  });
}

export function cleanContactCard(card: Record<string, unknown>): TalkContactCard | null {
  if (!str(card.id, 120) || !card.id || !str(card.title, 80) || !card.title || !str(card.line, 300) || !str(card.counterpart, 40) || !card.counterpart || !str(card.message, CONTACT_LIMITS.message)) return null;
  const questions = (Array.isArray(card.questions) ? card.questions : []).filter((item): item is string => str(item, CONTACT_LIMITS.question) && item.trim().length > 0).slice(0, CONTACT_LIMITS.questions);
  const methods = cleanContactMethods(card.methods);
  if (!questions.length || !methods.length) return null;
  const call = (card.call ?? null) as { number?: unknown; disclosure?: unknown; ticket?: unknown } | null;
  const callOk = Boolean(call && methods.some((method) => method.id === "call") && str(call.number, 30) && /^[\d\s()+.-]{3,30}$/.test(call.number) && str(call.disclosure, 300) && call.disclosure && str(call.ticket, 4300) && TICKET.test(call.ticket));
  const ids = new Set(methods.map((method) => method.id));
  const opened = (Array.isArray(card.opened) ? card.opened : []).filter((id, index, list): id is ContactMethodId => isContactMethodId(id) && ids.has(id) && list.indexOf(id) === index);
  return {
    kind: "contact", id: card.id, title: card.title, line: card.line, counterpart: card.counterpart, questions, message: card.message, methods,
    ...(callOk ? { call: { number: call!.number as string, disclosure: call!.disclosure as string, ticket: call!.ticket as string } } : {}),
    ...(isContactMethodId(card.picked) && ids.has(card.picked) ? { picked: card.picked } : {}),
    ...(opened.length ? { opened } : {}),
  };
}

/** AI 대신 걸기를 골랐을 때 그 자리에 놓는 예전 전화 카드(lib/phone/tool.ts 가 내는 카드와 같은 모양) — 통화표가 없으면 null */
export function contactCallCard(card: TalkContactCard): TalkCallCard | null {
  if (!card.call) return null;
  return { kind: "call", id: card.id, title: card.title, line: `${card.counterpart}에 전화해서 물어볼게요.`, counterpart: card.counterpart, number: card.call.number, questions: card.questions, disclosure: card.call.disclosure, ticket: card.call.ticket };
}

export type ContactPatch = { picked?: ContactMethodId | null; opened?: ContactMethodId };
/** 고름 · 되돌림 · 연 방법을 카드에 적는다(그 카드 하나만) */
export function patchContactCard(messages: readonly TalkMessage[], cardId: string, patch: ContactPatch): TalkMessage[] {
  const change = (card: TalkContactCard): TalkCard => {
    if (patch.picked === "call" && card.call) return contactCallCard(card)!;
    const next: TalkContactCard = { ...card };
    if (patch.picked === null) delete next.picked;
    else if (patch.picked && card.methods.some((method) => method.id === patch.picked)) next.picked = patch.picked;
    if (patch.opened && card.methods.some((method) => method.id === patch.opened) && !card.opened?.includes(patch.opened)) next.opened = [...(card.opened ?? []), patch.opened];
    return next;
  };
  return messages.map((message) => (message.cards?.some((card) => card.id === cardId && card.kind === "contact")
    ? { ...message, cards: message.cards.map((card) => (card.id === cardId && card.kind === "contact" ? change(card) : card)) }
    : message));
}

/** AI 에게 다시 보낼 지난 대화 한 줄 — 상대 · 일 · 방법 이름 · 손님이 한 것(값은 싣지 않는다) */
export function contactHistory(card: TalkContactCard): string {
  const label = (id: ContactMethodId) => contactRow(id)?.label ?? id;
  const opened = card.opened?.length ? card.opened : null;
  const state = opened ? `손님이 ${opened.map(label).join(" · ")} 앱을 열었음(보냈는지는 모름)` : card.picked ? `손님이 ${label(card.picked)}을 고름` : "손님이 고르기 전";
  return `(연락 카드: ${card.counterpart} — ${card.title} · 방법 ${card.methods.map((method) => label(method.id)).join(" · ")} · ${state})`;
}
