import raw from "../../data/talk/business-switch.json";
import { otherBusiness, sameBusiness } from "./business-line";
import { maskPii } from "./pii";

/*
 * 사업 바꾸기 한 번 묻기 — 표 data/talk/business-switch.json(까닭 · 사례는 표의 about). AI 가 읽고 판단, 코드가 따지고 실행한다.
 *   relationOf · choiceOf  AI 가 save_facts 에 넘긴 판단 값(enum)만 받는다 — 표에 없는 값은 없는 것으로 본다
 *   sameAsSaved    세부 업종 사전의 거부권 — 새 사업 문장이 저장된 사업(이름 · 첫 사업 문장)과 같은 사업이면 AI 가 other 라 해도 묻지 않는다
 *   switchNeeded   판단 값이 없을 때만 쓰는 예전 판단 — 둘 다 업종 종류가 있고 겹치지 않을 때만 true
 *   switchAsk      물음 한 문장 + 보기 둘(새 사업으로 · ○○ 이어 가기) — 있는 보기 칩(choices 사건)으로 낸다(lib/talk/tools.ts businessSwitchStep)
 *   pendingSwitch  바로 앞 AI 차례가 그 물음이면 새 사업 문장 · 저장된 사업 이름 · 잇달아 물은 수
 *   businessSince  지금 사업이 이 대화의 물음으로 시작된 자리 — 계획서 권유 · 거절은 그 뒤부터 센다(lib/talk/plan-optional.ts)
 *   switchAnswer   이번 말이 보기 글과 정확히 같으면(띄어쓰기 · 문장부호만 뺌) 고른 쪽 — 글로 한 다른 답은 AI 가 switch_choice 로 넘긴다
 *   takeSwitch     고른 쪽 실행 — 버튼 길(settleSwitch)과 AI 길(save_facts switch_choice)이 같은 함수로 새 사업을 만든다
 *   businessSaid   지역 · 동네를 앞 말에서 가져올 때 볼 말 — 지금 사업 종류를 말한 줄보다 앞서 다른 사업을 말한 줄이 있으면 그 뒤부터만
 * 규칙 시험: scripts/rule-business-switch.test.ts · 실제 AI 판단 시험: scripts/business-switch-real/
 */
const TABLE = raw as { question: string; questionHead: string; questionNamed: string; newOption: string; oldOption: string; nameMax: number; maxAsks: number; pendingHead: string; pendingNote: string };
type Saved = { title: string; about?: string };
type Turn = { role: string; text: string };

/** 판단 값 — AI 가 넘긴 값이 표의 낱말일 때만(아니면 null · 없는 것으로 본다) */
export type BusinessRelation = "same" | "other" | "unsure";
export type SwitchChoice = "new" | "old" | "unsure";
const word = <T extends string>(value: unknown, allowed: readonly T[]): T | null => (typeof value === "string" && (allowed as readonly string[]).includes(value.trim()) ? (value.trim() as T) : null);
export const relationOf = (value: unknown) => word<BusinessRelation>(value, ["same", "other", "unsure"]);
export const choiceOf = (value: unknown) => word<SwitchChoice>(value, ["new", "old", "unsure"]);
/** 물음을 잇달아 띄울 수 있는 수 — 넘으면 더 묻지 않고 원래 사업 */
export const SWITCH_MAX_ASKS = TABLE.maxAsks;

const squash = (text: string) => text.replace(/[\s.,!?~·"'“”‘’()]/g, "");
const shorten = (text: string) => {
  const name = text.replace(/\s+/g, " ").trim();
  return name.length > TABLE.nameMax ? `${name.slice(0, TABLE.nameMax).trim()}…` : name;
};
const shortName = (saved: Saved) => shorten(saved.title || saved.about || "");
const savedNames = (saved: Saved) => [saved.title, saved.about ?? ""].filter((name) => name.trim());

/** 저장된 사업과 이번 사업 문장이 다른 사업인가 — 둘 다 업종 종류가 있고 겹치지 않을 때만(판단 값이 없을 때의 예전 판단) */
export function switchNeeded(saved: Saved | null, sentence: string): boolean {
  if (!saved || !sentence.trim()) return false;
  const names = savedNames(saved).join("\n");
  return Boolean(names) && otherBusiness(sentence, names);
}

/** 거부권 — 새 사업 문장이 저장된 사업과 같은 사업인가(이름 · 첫 사업 문장을 그대로 품거나 세부 업종 종류가 겹친다). 잘못 묻기가 더 나쁘다 */
export function sameAsSaved(saved: Saved, sentence: string): boolean {
  return savedNames(saved).some((name) => sameBusiness(sentence, name));
}

/** 물음 한 문장과 보기 둘 — 새 사업 이름(newName)을 주면 물음에 넣는다(물음 바로 앞 손님 말이 새 사업 문장이 아닐 때) */
export function switchAsk(saved: Saved, newName?: string): { question: string; options: string[] } {
  const name = shortName(saved);
  const fresh = newName ? shorten(newName) : "";
  const question = fresh ? TABLE.questionNamed.replace("{new}", fresh).replace("{name}", name) : TABLE.question.replace("{name}", name);
  return { question, options: [TABLE.newOption, TABLE.oldOption.replace("{name}", name)] };
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const askPattern = (template: string) => new RegExp(template.split(/(\{new\}|\{name\})/).map((part) => (part === "{new}" ? "(?<fresh>.+?)" : part === "{name}" ? "(?<name>.+)" : escape(part))).join(""));
const ASK_PLAIN = askPattern(TABLE.question), ASK_NAMED = askPattern(TABLE.questionNamed);
/** 물음 글을 읽는다 — 저장된 사업 이름과(이름을 넣은 물음이면) 새 사업 이름 */
function readAsk(text: string): { name: string; fresh?: string } | null {
  const named = ASK_NAMED.exec(text);
  if (named?.groups) return { name: named.groups.name!, fresh: named.groups.fresh! };
  const plain = ASK_PLAIN.exec(text);
  return plain?.groups ? { name: plain.groups.name! } : null;
}

/** 그 글이 사업 바꾸기 물음인가(지난 차례가 코드가 쓴 물음인지 — 엔진의 '배경' 표시 · 답 읽기) */
export const switchAsked = (text: string): boolean => text.includes(TABLE.questionHead) || ASK_NAMED.test(text);

const talkTurns = (history: ReadonlyArray<Turn>) => history.filter((item) => (item.role === "user" || item.role === "assistant") && typeof item.text === "string" && item.text.trim());

/**
 * 바로 앞 AI 차례가 사업 바꾸기 물음인가 — 그렇다면 새 사업 문장(sentence) · 저장된 사업 이름(savedName) · 물음에 넣은 새 사업 이름(newName) · 잇달아 물은 수(asks).
 * 새 사업 문장: 이름을 넣은 물음이면 그 이름이 든 가장 최근 손님 말, 아니면 물음 바로 앞 손님 말(그 말을 듣고 물었다). 찾지 못하면 null
 */
export function pendingSwitch(history: ReadonlyArray<Turn>): { sentence: string; savedName: string; newName?: string; asks: number } | null {
  const turns = talkTurns(history);
  const last = turns.at(-1);
  if (!last || last.role !== "assistant") return null;
  const ask = readAsk(last.text);
  if (!ask) return null;
  const users = turns.slice(0, -1).filter((item) => item.role === "user");
  let sentence = "";
  if (ask.fresh) {
    const needle = squash(ask.fresh.replace(/…$/, ""));
    sentence = needle ? [...users].reverse().find((item) => squash(item.text).includes(needle))?.text.trim() ?? "" : "";
  } else sentence = users.at(-1)?.text.trim() ?? "";
  if (!sentence) return null;
  let asks = 0;
  for (let index = turns.length - 1; index >= 0; index--) {
    const item = turns[index]!;
    if (item.role !== "assistant") continue;
    if (!switchAsked(item.text)) break;
    asks++;
  }
  return { sentence, savedName: ask.name, ...(ask.fresh ? { newName: ask.fresh } : {}), asks };
}

/**
 * 지금 사업이 이 대화의 사업 바꾸기 물음([새 사업으로])으로 시작됐다면 그 물음 바로 뒤 자리(지난 대화의 번호), 아니면 0(대화 전체가 지금 사업의 이야기).
 * 물음마다 그 물음이 가리킨 새 사업 문장(pendingSwitch 와 같은 방법)을 찾아, 지금 사업의 첫 사업 문장(about — 새 사업은 그 문장으로 만든다 · takeSwitch)과 같은 가장 마지막 물음.
 * 원래 사업을 골랐으면 그 물음의 새 사업 문장이 지금 사업이 아니므로 자리가 바뀌지 않는다. 계획서를 권했는지 · 거절했는지는 이 자리부터 센다(lib/talk/plan-optional.ts planOfferState)
 */
export function businessSince(history: ReadonlyArray<Turn>, about: string | undefined): number {
  const needle = squash(about ?? "");
  if (!needle) return 0;
  let since = 0;
  history.forEach((item, index) => {
    if (item.role !== "assistant" || typeof item.text !== "string" || !switchAsked(item.text)) return;
    const sentence = pendingSwitch(history.slice(0, index + 1))?.sentence ?? "";
    if (sentence && squash(sentence) === needle) since = index + 1;
  });
  return since;
}

/** 이 사업 문장(손님이 앞서 한 말)을 듣고 이미 물었는가 — 그 말 뒤에 물음이 있었다(손님이 답했다) */
export function askedAfter(history: ReadonlyArray<Turn>, sentence: string): boolean {
  const turns = talkTurns(history), needle = squash(sentence);
  if (!needle) return false;
  let at = -1;
  turns.forEach((item, index) => { if (item.role === "user" && squash(item.text).includes(needle)) at = index; });
  return at >= 0 && turns.slice(at + 1).some((item) => item.role === "assistant" && switchAsked(item.text));
}

/** 보기 글을 그대로 보냈는가(보기 칩을 누름) — 고른 쪽과 새 사업 문장. 글로 한 다른 답은 null(AI 가 switch_choice 로 넘긴다) */
export function switchAnswer(history: ReadonlyArray<Turn>, message: string): { choice: "new" | "old"; sentence: string } | null {
  const pending = pendingSwitch(history);
  if (!pending) return null;
  const said = squash(message);
  const choice = said === squash(TABLE.newOption) ? "new" : said === squash(TABLE.oldOption.replace("{name}", pending.savedName)) ? "old" : null;
  return choice ? { choice, sentence: pending.sentence } : null;
}

type Start = (sentence: string) => Promise<{ ok: true; business: { planId: string; title: string } } | { ok: false }>;
/** 고른 쪽 실행 — 새 사업이면 그 문장으로 사업을 만들고 그 번호, 원래 사업이면 저장된 번호 그대로. 만들지 못하면 null. 버튼 길 · AI 길이 이 함수 하나를 쓴다 */
export async function takeSwitch(choice: "new" | "old", sentence: string, planId: string, start: Start): Promise<{ choice: "new" | "old"; planId: string; title?: string } | null> {
  if (choice === "old") return { choice: "old", planId };
  if (!sentence.trim()) return null;
  const started = await start(sentence);
  return started.ok ? { choice: "new", planId: started.business.planId, title: started.business.title } : null;
}

/**
 * 보기 칩을 누른 답을 코드가 받는다(AI 없이) — 새 사업이면 그 문장으로 사업을 만들고 그 사업 번호를, 원래 사업이면 저장된 번호 그대로.
 * 보기 글이 아니거나 저장된 사업이 없으면 null(아무것도 바꾸지 않는다 — 글 답은 AI 가 읽는다). 부르는 곳: app/api/talk/route.ts(차례 시작 · context 를 만들기 전)
 */
export async function settleSwitch(input: { history: ReadonlyArray<Turn>; message: string; planId: string | null }, start: Start): Promise<{ choice: "new" | "old"; planId: string; title?: string } | null> {
  if (!input.planId) return null;
  const answer = switchAnswer(input.history, input.message);
  return answer ? takeSwitch(answer.choice, answer.sentence, input.planId, start) : null;
}

/** 상태 덩어리에 싣는 줄 — 바로 앞 AI 차례가 물음이고 손님이 보기를 누르지 않았을 때(AI 가 글 답을 읽어 switch_choice 로 넘기게). 아니면 빈 글 */
export function switchPendingState(history: ReadonlyArray<Turn>): string {
  const pending = pendingSwitch(history);
  if (!pending) return "";
  return `${TABLE.pendingHead} 새 사업: "${maskPii(pending.sentence).replace(/\s+/g, " ").slice(0, 200)}" / 원래 사업: "${pending.savedName}"\n${TABLE.pendingNote}`;
}

/** 지역 · 동네를 앞 말에서 가져올 때 볼 손님 말 — 가장 최근에 사업 종류가 바뀐 곳 뒤부터(한 사업의 지역을 다른 사업에 쓰지 않는다) */
export function businessSaid(said: readonly string[]): string[] {
  for (let anchor = said.length - 1; anchor > 0; anchor--) {
    const line = said[anchor] ?? "";
    if (!line.trim()) continue;
    for (let earlier = anchor - 1; earlier >= 0; earlier--) {
      if (!otherBusiness(said[earlier] ?? "", line)) continue;
      // 다른 사업 줄 뒤 · 지금 사업을 처음 말한 줄부터(그 사이 종류 없는 줄은 앞 사업의 이야기)
      let start = earlier + 1;
      while (start < anchor && !sameBusiness(said[start] ?? "", line)) start++;
      return said.slice(start);
    }
  }
  return [...said];
}
