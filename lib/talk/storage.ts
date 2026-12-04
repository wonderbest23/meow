import type { TalkCard, TalkHistoryTurn, TalkMessage, TalkRow, TalkTaskOutcome } from "./protocol";

/*
 * 자율 채팅의 대화 기록 — 이번 조각에서는 이 기기(localStorage)에 사업별로 둔다. 서버는 대화를 저장하지 않는다(DB · 저장 모양을 바꾸지 않았다).
 *   oneulstart.talk.new          아직 사업이 없는 대화(첫 말을 보내 사업이 생기면 그 사업 자리로 옮긴다)
 *   oneulstart.talk.<사업번호>    그 사업의 대화
 * 그래서 다른 기기 · 브라우저에서는 지난 대화가 보이지 않는다(사업 정보는 서버에 있어 그대로다). DB 저장은 다음 조각(마이그레이션 필요, docs/자율-채팅-2026-12-04.md).
 * 저장소에서 읽은 것은 믿지 않는다 — 모양이 틀린 말 · 카드는 버리고, 카드의 주소는 이 사이트의 /plan 아래만 받는다.
 * 규칙 시험: scripts/talk-screen.test.ts
 */
export const TALK_KEEP = 200;
export const talkKey = (planId: string | null) => `oneulstart.talk.${planId ?? "new"}`;

const str = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const href = (value: unknown): value is string => str(value, 400) && /^\/plan\/[A-Za-z0-9/_\-?=&%.[\]]*$/.test(value);

function cleanRows(raw: unknown): TalkRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => { const row = (item ?? {}) as Record<string, unknown>; return str(row.label, 60) && str(row.value, 300) ? [{ label: row.label, value: row.value, ...(row.guess === true ? { guess: true } : {}) }] : []; }).slice(0, 6);
}

function cleanOutcome(raw: unknown): TalkTaskOutcome | null {
  const outcome = (raw ?? {}) as Record<string, unknown>;
  if ((outcome.status !== "done" && outcome.status !== "failed" && outcome.status !== "stopped") || !str(outcome.line, 300)) return null;
  return { status: outcome.status, line: outcome.line, ...(str(outcome.label, 40) && outcome.label ? { label: outcome.label } : {}), ...(str(outcome.value, 120) && outcome.value ? { value: outcome.value } : {}) };
}

export function cleanTalkCard(raw: unknown): TalkCard | null {
  const card = (raw ?? {}) as Record<string, unknown>;
  if (!str(card.id, 120) || !str(card.title, 80) || !str(card.line, 300)) return null;
  if (card.kind === "work") {
    // 일 카드 — 시작 주소는 https 만, 작업 번호 · 설명서 이름은 글자 모양만 받는다(저장소의 값으로 다른 곳에 붙지 않게)
    if (!str(card.goal, 300) || !card.goal) return null;
    const outcome = cleanOutcome(card.outcome), app = (card.identity as { app?: unknown } | undefined)?.app;
    return { kind: "work", id: card.id, title: card.title, line: card.line, goal: card.goal,
      ...(str(card.planId, 120) && card.planId ? { planId: card.planId } : {}), ...(str(card.startUrl, 500) && /^https:\/\//.test(card.startUrl) ? { startUrl: card.startUrl } : {}),
      ...(str(card.recipeId, 60) && /^[a-z0-9-]+$/.test(card.recipeId) ? { recipeId: card.recipeId } : {}), ...(str(card.runId, 80) && /^[A-Za-z0-9_-]+$/.test(card.runId) ? { runId: card.runId } : {}),
      ...(typeof app === "string" ? { identity: { app: app.slice(0, 20) } } : {}), ...(typeof card.at === "number" && Number.isFinite(card.at) ? { at: card.at } : {}), ...(outcome ? { outcome } : {}) };
  }
  if (!str(card.planId, 120)) return null;
  if (card.kind === "task") return str(card.recipeId, 60) && href(card.href) ? { kind: "task", id: card.id, planId: card.planId, recipeId: card.recipeId, title: card.title, line: card.line, rows: cleanRows(card.rows), startable: card.startable === true, href: card.href, ...(typeof (card.identity as { app?: unknown } | undefined)?.app === "string" ? { identity: { app: ((card.identity as { app: string }).app).slice(0, 20) } } : {}), ...(cleanOutcome(card.outcome) ? { outcome: cleanOutcome(card.outcome)! } : {}) } : null;
  if (card.kind === "confirm-plan") return { kind: "confirm-plan", id: card.id, planId: card.planId, title: card.title, line: card.line, revision: typeof card.revision === "number" ? card.revision : 0 };
  if (card.kind === "result") return (card.what === "plan" || card.what === "direction" || card.what === "tasks") && href(card.href) ? { kind: "result", id: card.id, planId: card.planId, what: card.what, title: card.title, line: card.line, href: card.href } : null;
  return null;
}

export function cleanTalkMessages(raw: unknown): TalkMessage[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): TalkMessage[] => {
    const message = (item ?? {}) as Record<string, unknown>;
    if (!str(message.id, 80) || (message.role !== "user" && message.role !== "assistant") || !str(message.text, 12_000) || typeof message.at !== "number") return [];
    const cards = (Array.isArray(message.cards) ? message.cards : []).map(cleanTalkCard).filter((card): card is TalkCard => Boolean(card)).slice(0, 4);
    const choices = (Array.isArray(message.choices) ? message.choices : []).filter((choice): choice is string => str(choice, 60) && choice.length > 0).slice(0, 5);
    if (!message.text.trim() && !cards.length) return [];
    const reported = (message.report ?? {}) as Record<string, unknown>;
    const report = message.role === "user" && str(reported.runId, 80) && /^[A-Za-z0-9_-]+$/.test(reported.runId) ? { runId: reported.runId } : null;
    return [{ id: message.id, role: message.role, text: message.text, at: message.at, ...(cards.length ? { cards } : {}), ...(choices.length ? { choices } : {}), ...(message.failed === true ? { failed: true } : {}), ...(report ? { report } : {}) }];
  }).slice(-TALK_KEEP);
}

export function readTalk(planId: string | null): TalkMessage[] {
  if (typeof window === "undefined") return [];
  try { return cleanTalkMessages(JSON.parse(window.localStorage.getItem(talkKey(planId)) ?? "[]")); } catch { return []; }
}
export function writeTalk(planId: string | null, messages: TalkMessage[]) {
  if (typeof window === "undefined") return;
  try { window.localStorage.setItem(talkKey(planId), JSON.stringify(cleanTalkMessages(messages))); } catch { /* 저장소가 막혀 있으면 이번 화면에서만 이어진다 */ }
}
/** 이 계정의 사업이 아니거나 지워진 사업의 대화 — 이 기기에서 지운다 */
export function forgetTalk(planId: string) {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(talkKey(planId)); } catch { /* 없음 */ }
}
/** 사업이 생겼다 — '새 대화' 자리를 비운다(대화는 그 사업 자리에 적는다) */
export function clearNewTalk() {
  if (typeof window === "undefined") return;
  try { window.localStorage.removeItem(talkKey(null)); } catch { /* 없음 */ }
}

/** AI 에게 다시 보낼 지난 대화 — 글만. 카드는 '무엇을 보여 줬는지' 한 줄로 적는다(AI 가 같은 카드를 또 내지 않게) */
export function talkHistory(messages: readonly TalkMessage[]): TalkHistoryTurn[] {
  return messages.flatMap((message): TalkHistoryTurn[] => {
    if (message.failed) return [];
    const shown = (message.cards ?? []).map((card) => card.kind === "work"
      ? (card.outcome ? `(맡은 일의 결과: ${card.title} — ${card.outcome.line}${card.outcome.value ? ` · ${card.outcome.label ?? "결과"} ${card.outcome.value}` : ""})` : `(서버에서 하고 있는 일: ${card.title} — ${card.line})`)
      : card.kind === "task" && card.outcome
      ? `(작업 결과: ${card.title} — ${card.outcome.line}${card.outcome.value ? ` · ${card.outcome.label ?? "결과"} ${card.outcome.value}` : ""})`
      : `(화면에 보여 준 카드: ${card.title}${card.kind === "task" ? " 값 요약" : card.kind === "confirm-plan" ? " 만들기 확인" : " 열기"})`);
    const text = [message.text.trim(), ...shown].filter(Boolean).join("\n");
    return text ? [{ role: message.role, text }] : [];
  });
}
