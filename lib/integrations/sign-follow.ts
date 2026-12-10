import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import { runOwnSignature } from "../sign-link/tool";
import type { TalkToolContext } from "../talk/tools";
import { documentKind, signatureAsk, type DocumentAskKind } from "./document-asks";

/*
 * 서명 흐름에서 문서를 만든 직후 — 같은 차례에 서명 카드를 내거나, 아직 무엇이 필요한지 한 문장(표 data/talk/document-asks.json signNeeds).
 * 2026-12-10 손님 대화 점검 13차 23: 이름 · 시급 · 시간 · 시작일을 받은 차례에 계약서는 만들었는데(make_document 는 만들면 차례를 닫는다 — ends) AI 가 "이어서 서명 링크 카드를 띄울게요."라고만 하고
 *   서명 카드는 끝내 나오지 않았다(request_signature 를 부를 걸음이 없었다). 계약서 사용자 칸(상호 · 대표자 성명 · 사업장 주소)은 '확인 필요'였다.
 *   서명 흐름 = 최근 손님 말에 표의 문서 종류 + 서명 말(signatureAsk)이 있고 만든 문서가 그 종류일 때. 그때:
 *     서명을 받을 수 없음(context.integrations 없음)     → off 한 문장(내려받아 직접)
 *     문서에 '확인 필요' 칸이 남음                         → 그 칸 이름을 말하는 blanks 한 문장(빈 칸이 있는 계약서에 서명을 받지 않는다)
 *     자체 서명 링크 + 서명할 사람 이름을 앎(손님이 말한 이름) → 서명 링크 카드(request_signature 의 자체 서명 갈래 그대로 — lib/sign-link/tool.ts)
 *     이름을 모름                                         → name 한 문장
 *     업체 서명(받을 곳이 더 필요)                          → AI 가 같은 차례에 request_signature 를 부른다(차례를 닫지 않는다)
 * 약속 문장('이어서 서명 링크 카드를 띄울게요')이 카드 없이 남으면 차례 끝에 지운다(signPromiseKept — lib/talk/engine.ts). 규칙 시험: scripts/rule-sign-promise-kept.test.ts
 */
type SignNeeds = { name: string; blanks: string; off: string; told: string[]; promise: string; condition: string };
export const SIGN_NEEDS = (raw as unknown as { signNeeds: SignNeeds }).signNeeds;
const PROMISE = new RegExp(SIGN_NEEDS.promise), CONDITION = new RegExp(SIGN_NEEDS.condition);
/** 서명 흐름의 손님 말을 몇 개까지 거슬러 보나 — 묻고 · 답하고 · 빈 칸을 채우는 세 차례 */
const FLOW_SAID = 4;

/** 이번 차례가 서명 흐름인가 — 최근 손님 말의 문서 종류(없으면 null) */
export function signFlowKind(said: readonly string[]): DocumentAskKind | null {
  for (const line of [...said].slice(-FLOW_SAID).reverse()) { const kind = signatureAsk(String(line ?? "")); if (kind) return kind; }
  return null;
}
/** 문서의 '확인 필요' 칸 이름 — 표 줄에서 그 칸 바로 앞 칸(같은 이름은 한 번, 넷까지) */
export function blankFields(spec: DocSpec | null | undefined): string[] {
  const out: string[] = [];
  for (const section of spec?.sections ?? []) for (const block of section.blocks) {
    if (block.type !== "table") continue;
    for (const row of block.rows) row.forEach((cell, index) => { const label = String(row[index - 1] ?? "").trim(); if (String(cell).trim() === "확인 필요" && label && label !== "확인 필요" && !out.includes(label)) out.push(label); });
  }
  return out.slice(0, 4);
}
const squash = (text: string) => text.replace(/\s+/g, "");
/** 서명할 사람 이름 — 만든 문서 제목의 한글 낱말(2~4자) 가운데 손님이 이 대화에서 말했고 문서 종류 이름이 아닌 것이 하나뿐일 때, 아니면 '이름은 ○○' 꼴의 손님 말 */
export function signerName(title: string, said: readonly string[], kind: DocumentAskKind): string {
  const lines = said.map((line) => String(line ?? ""));
  const spoken = (word: string) => lines.some((line) => squash(line).includes(word));
  const words = [...new Set((title.match(/[가-힣]{2,4}/g) ?? []).filter((word) => !kind.names.some((name) => squash(name).includes(word) || word.includes(squash(name))) && spoken(word)))];
  if (words.length === 1) return words[0]!;
  for (const line of [...lines].reverse()) { const found = line.match(/이름은\s*([가-힣]{2,4}?)(?=이고|이에요|예요|입니다|이며|씨|님|[,.\s]|$)/)?.[1]; if (found) return found; }
  return "";
}
const fill = (template: string, values: Record<string, string>) => template.replace(/\{(\w+)\}/g, (_, key: string) => values[key] ?? "");

export type SignFollow = "card" | "needs" | "model" | null;
/** 문서를 만든 직후(make_document) — 서명 흐름이 아니면 null. needs 면 한 문장을 코드가 써야 할 답(turn.owed)으로 */
export async function signAfterDocument(context: TalkToolContext, made: { artifactId: string; title: string; spec?: DocSpec | null }, callId: string): Promise<SignFollow> {
  const kind = signFlowKind(context.said);
  if (!kind || documentKind(made.title)?.id !== kind.id) return null;
  // 코드가 써야 할 답(turn.owed) — 차례 끝에 이 차례 AI 글('이어서 서명 링크 카드를 띄울게요')을 거두고 만든 문서 한 줄 + 이 한 문장(lib/talk/engine.ts speakIfSilent)
  const need = (line: string): SignFollow => { if (context.turn) context.turn.owed = () => line; return "needs"; };
  const integrations = context.integrations;
  if (!integrations) return need(SIGN_NEEDS.off);
  const blanks = blankFields(made.spec);
  if (blanks.length) return need(fill(SIGN_NEEDS.blanks, { title: kind.title, fields: blanks.join(", ") }));
  if (!integrations.ownSign) return "model";
  const name = signerName(made.title, context.said, kind);
  if (!name) return need(SIGN_NEEDS.name);
  const out = await runOwnSignature(context, { document: made.artifactId, signer_name: name }, `${callId}-sign`.slice(-120)).catch(() => null) as { status?: unknown } | null;
  return out?.status === "waiting_for_approval" ? "card" : need(SIGN_NEEDS.name);
}

/** 약속 문장 — '이어서 서명 링크 카드를 띄울게요' 꼴(조건 '알려 주시면 …'이 붙은 다음 차례 약속은 아니다) */
export const signPromise = (sentence: string) => PROMISE.test(sentence) && !CONDITION.test(sentence);
/**
 * 차례 끝 — 이 차례에 서명 카드가 없는데 약속 문장이 있으면 그 문장을 지우고, 무엇이 필요한지 한 문장이 글에 없으면 덧붙인다(서명을 받을 수 있으면 name, 없으면 off).
 * signCard: 이 차례에 서명 카드(outbound · sign)를 냈나
 */
export function signPromiseKept(text: string, signCard: boolean, canSign: boolean): string {
  if (signCard || !text) return text;
  let removed = false;
  const kept = text.split(/(\n[ \t]*\n)/).map((block) => block.split("\n").map((line) => {
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const sentences = line.trim().split(/(?<=[.!?。])\s+/);
    const left = sentences.filter((sentence) => { const drop = signPromise(sentence); removed ||= drop; return !drop; });
    return left.length === sentences.length ? line : left.length ? `${lead}${left.join(" ")}` : null;
  }).filter((line): line is string => line !== null).join("\n")).join("").replace(/\n{3,}/g, "\n\n").trim();
  if (!removed) return text;
  if (SIGN_NEEDS.told.some((mark) => kept.includes(mark))) return kept;
  const line = canSign ? SIGN_NEEDS.name : SIGN_NEEDS.off;
  return kept ? `${kept}\n\n${line}` : line;
}
