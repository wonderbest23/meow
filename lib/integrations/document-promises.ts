import raw from "../../data/talk/document-asks.json";
import { saidByFounder, squashSaid } from "../talk/said";
import type { DocumentAskKind } from "./document-asks";
import { BLANK, cleanValue, kindFields, type DocField } from "./document-fields";

/*
 * 계약서의 약속 칸(표의 ask_ai — 4대 보험 · 그 밖의 약속) — 뜻은 AI 가 읽고, 코드는 그 근거가 손님 말에 있는지만 본다.
 * 2026-12-27: 코드가 손님 말을 낱말로 읽었더니 독립 대조 네 번이 모두 뜻이 뒤집힌 값을 찾았다('안 넣으면 안 돼요' → 가입하지 않음 · '생각해보니 가입 안 할래요' 뒤에도 가입 · '주말만요'가 사라진 식대 지급).
 *   낱말을 더하면 다음 손님 말에서 또 뒤집힌다. 그래서 이 칸은 코드가 손님 말에서 값을 읽지 않는다.
 *   ① AI 가 값(value)과 근거가 된 손님 문장(said)을 함께 넘긴다  ② 코드는 그 문장이 손님 글에 그대로 있는지, 값의 숫자가 손님 글에 있는지만 본다 — 아니면 비운다(앞 판의 값도 남기지 않는다)
 *   ③ 적은 것 · 뺀 것 · 적지 못한 것을 코드가 답 끝에 그대로 보여 준다 — 잘못 읽었으면 손님이 서명 전에 바로잡는다(promiseLine)
 *   ④ 서명 카드 앞의 문(lib/sign-link/tool.ts holdPromises) — 이번 말이 약속을 말했는데 AI 가 그 뜻을 읽어 그 문서와 맞추지 않았으면 카드를 잡고 적힌 약속을 보여 준다
 * 규칙 시험: scripts/rule-doc-edit-changes.test.ts ⑤⑦⑧⑨ · scripts/rule-sign-doc-terms.test.ts 6)
 */
type Say = { lead: string; stands: string; keep: string; row: string; wrong: string; removed: string; left: string };
const SAY = (raw as unknown as { promiseSay: Say }).promiseSay;
export const promiseFields = (kind: DocumentAskKind | null | undefined): DocField[] => kindFields(kind).filter((field) => field.ask_ai);

/** AI 가 읽어 넘긴 약속 칸 — read: 근거가 있는 값(빈 글은 빼 달라는 말) · unsure: 근거를 찾지 못한 값(적지 않는다) */
export type PromiseRead = { read: Record<string, string>; unsure: Record<string, string> };

/** 손님이 쓴 문장들(문장부호 · 줄에서 자른다) */
const sentences = (text: string) => text.split(/[.!?\n]+/).map(squashSaid).filter(Boolean);
/** 이보다 짧은 근거('네')는 어느 글에나 들어 있다 — 손님이 쓴 문장 하나와 똑같을 때만 */
const SHORT = 4;
function grounded(quotes: readonly string[], said: readonly string[]): boolean {
  const parts = [...new Set(quotes.flatMap((quote) => quote.split(/[.!?\n]+/)).map(squashSaid).filter(Boolean))], whole = new Set(said.flatMap(sentences));
  return parts.length > 0 && parts.every((needle) => (needle.length < SHORT ? whole.has(needle) : saidByFounder(needle, said)));
}
const DIGIT = "영일이삼사오육칠팔구", UNIT: Record<string, number> = { 십: 10, 백: 100, 천: 1000, 만: 10_000, 억: 100_000_000 };
/** '9천' · '1만5천' · '오십만' → 수. 만 · 억은 앞에 쌓인 수에 곱한다 */
function valueOf(text: string): number {
  let total = 0, block = 0, now: number | null = null;
  for (const [part] of text.replace(/[,\s]/g, "").matchAll(/\d+(?:\.\d+)?|[가-힣]/g)) {
    const unit = UNIT[part];
    if (!unit) { now = DIGIT.includes(part) ? DIGIT.indexOf(part) : Number(part); continue; }
    if (unit < 10_000) block += (now ?? 1) * unit; else { total += ((block + (now ?? 0)) || 1) * unit; block = 0; }
    now = null;
  }
  return total + block + (now ?? 0);
}
/** 글에 적힌 수 — '9천원' · '9,000원' · '구천 원'은 같은 수다(한글로 쓴 수는 '원'이 붙은 금액만) */
const numbersIn = (text: string) => [...text.matchAll(/(?:\d[\d,]*(?:\.\d+)?\s*[십백천만억]*\s*)*\d[\d,]*(?:\.\d+)?\s*[십백천만억]*|[영일이삼사오육칠팔구십백천만억]+(?=\s*원)/g)].flatMap(([run]) => (/[십백천만억]/.test(run) ? [valueOf(run)] : run.trim().split(/\s+/).map(valueOf)));
/** 값의 수가 모두 근거로 댄 그 문장에 있나 — 대화 전체를 보면 '매달 10일'의 10 이 '교통비 월 10만원'의 근거가 된다 */
const numbersSaid = (value: string, quotes: readonly string[]) => { const all = new Set(quotes.flatMap(numbersIn)); return numbersIn(value).every((number) => all.has(number)); };

/** make_document fields 의 약속 칸을 읽는다. said: 이 대화에서 손님이 쓴 말 전부 */
export function readPromises(kind: DocumentAskKind | null | undefined, fromAi: unknown, said: readonly string[]): PromiseRead {
  const out: PromiseRead = { read: {}, unsure: {} }, lines = said.map((line) => String(line ?? ""));
  const ai = fromAi && typeof fromAi === "object" ? fromAi as Record<string, unknown> : {};
  for (const field of promiseFields(kind)) {
    const given = ai[field.id];
    if (given === undefined || given === null) continue;
    const { value, said: from } = typeof given === "object" ? given as { value?: unknown; said?: unknown } : { value: given, said: undefined };
    const text = typeof value === "string" || typeof value === "number" ? String(value).trim() : "", quotes = (Array.isArray(from) ? from : [from]).filter((item): item is string => typeof item === "string").slice(0, 12);
    // 글이 아닌 값 · '확인 필요'는 약속이 아니다 — 적지 않고 다시 묻는다
    const odd = value !== undefined && value !== null && (typeof value === "object" || typeof value === "boolean" || text.includes(BLANK)), clean = text && !odd ? cleanValue(field, text) : "";
    if (!text && !odd && !quotes.length) continue;
    if (!odd && grounded(quotes, lines) && (!text || (clean && numbersSaid(clean, quotes)))) out.read[field.id] = clean;
    else out.unsure[field.id] = clean;
  }
  return out;
}
/** 앞 판의 값 위에 이번에 읽은 약속 — 근거를 찾지 못한 값은 앞 판과 같을 때만 그대로 두고, 다르면 비운다(바뀐 약속 자리에 옛 약속이 남지 않게) */
export function withPromises(kind: DocumentAskKind | null | undefined, before: Record<string, string>, promises: PromiseRead): Record<string, string> {
  const out = { ...before, ...promises.read };
  for (const [id, value] of Object.entries(promises.unsure)) if (!value || value !== before[id]) out[id] = "";
  return out;
}
const mentions = new Map<string, RegExp>();
/** 손님 말이 이 칸 이야기를 꺼냈나 — 값을 읽지 않는다. 적은 것을 보여 줄지, AI 에게 다시 읽게 할지만 정한다 */
export function mentioned(field: DocField, lines: readonly string[]): boolean {
  if (!field.mention) return false;
  let found = mentions.get(field.id);
  if (!found) mentions.set(field.id, (found = new RegExp(field.mention)));
  return lines.some((line) => found.test(line));
}
/**
 * 계약서의 약속을 손님에게 그대로 보여 주는 글 — 보일 것이 없으면 빈 글.
 * 적은 것: 처음 만들었거나 · 바뀌었거나 · 이번 말이 그 이야기이거나 · 요즘 그 이야기가 있었는데 AI 가 이번에 넘기지 않았을 때(앞 판의 약속이 말없이 남지 않게). 뺀 것: 앞 판에 있던 것이 없어졌을 때. 적지 못한 것: AI 가 근거 없이 넘겼거나, 손님이 꺼낸 이야기를 AI 가 넘기지 않았을 때. lines: 새 계약서면 이 대화의 손님 말 전부, 고친 것이면 요즘 말
 */
export function promiseLine(kind: DocumentAskKind | null | undefined, now: Record<string, string>, before: Record<string, string> | null, promises: PromiseRead, lines: readonly string[]): string {
  const rows: string[] = [], removed: string[] = [], left: string[] = [];
  for (const field of promiseFields(kind)) {
    const value = now[field.id] ?? "", old = before?.[field.id] ?? "";
    if (value) { if (value !== old || mentioned(field, promises.read[field.id] === undefined ? lines : lines.slice(-1))) rows.push(SAY.row.replace("{label}", field.label).replace("{value}", value)); }
    else if (promises.read[field.id] === "") { if (old) removed.push(field.label); }
    else if (field.id in promises.unsure || mentioned(field, lines)) left.push(SAY.left.replace("{label}", field.label).replace("{example}", field.example ?? ""));
  }
  return [...(rows.length ? [now === before ? SAY.stands : SAY.lead, ...rows, SAY.wrong] : []), ...(removed.length ? [SAY.removed.replace("{labels}", removed.join(" · "))] : []), ...left].join("\n");
}
/** 이미 만든 계약서에 적힌 약속 — 대화에서 꺼낸 칸만(고치지 않고 서명할 때). 보일 것이 없으면 빈 글 */
export const promisesOn = (kind: DocumentAskKind | null | undefined, now: Record<string, string>, said: readonly string[]): string => promiseLine(kind, now, now, { read: {}, unsure: {} }, said);
/** 카드를 잡았을 때의 글 — 적힌 약속 + 그대로 서명받는 길 */
export const promisesHeld = (line: string): string => `${line}\n${SAY.keep}`;
/** 손님이 그 약속을 마지막으로 말한 뒤에 적힌 약속을 이미 보았나 — 그러면 AI 에게 다시 읽게 하지 않는다 */
export function promisesSeen(line: string, fields: readonly DocField[], history: ReadonlyArray<{ role: string; text: string }>): boolean {
  const rows = line.split("\n").filter((row) => row && row !== SAY.stands && row !== SAY.wrong);
  for (const turn of [...history].reverse()) {
    if (turn.role === "assistant" && rows.length > 0 && rows.every((row) => turn.text.includes(row))) return true;
    if (turn.role === "user" && fields.some((field) => mentioned(field, [turn.text]))) return false;
  }
  return false;
}
