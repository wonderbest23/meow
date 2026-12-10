import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import { runOwnSignature } from "../sign-link/tool";
import type { TalkToolContext } from "../talk/tools";
import { DOCUMENT_ASK_KINDS, DOCUMENT_ASK_TABLE, documentKind, isDocumentAskText, signatureAsk, type DocumentAskKind } from "./document-asks";
import { blankFields as tableBlankFields, givenFields, kindSigner, needsLine } from "./document-fields";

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
type SignNeeds = { name: string; blanks: string; blanksAny: string; off: string; told: string[]; promise: string; condition: string; cardAsk: string; doc: string };
export const SIGN_NEEDS = (raw as unknown as { signNeeds: SignNeeds }).signNeeds;
const PROMISE = new RegExp(SIGN_NEEDS.promise), CONDITION = new RegExp(SIGN_NEEDS.condition), CARD_ASK = new RegExp(SIGN_NEEDS.cardAsk);
/** 서명 흐름의 손님 말을 몇 개까지 거슬러 보나 — 묻고 · 답하고 · 빈 칸을 채우는 세 차례 */
const FLOW_SAID = 4;

/** 이번 차례가 서명 흐름인가 — 최근 손님 말의 문서 종류(없으면 null) */
export function signFlowKind(said: readonly string[]): DocumentAskKind | null {
  for (const line of [...said].slice(-FLOW_SAID).reverse()) { const kind = signatureAsk(String(line ?? "")); if (kind) return kind; }
  return null;
}
/**
 * 서명을 막는 빈 칸 이름 — 문서 종류의 칸 표(data/talk/document-asks.json kinds[].fields)에서 서명에 꼭 필요한(required) 칸이 '확인 필요'로 남은 것만.
 * 묻는 목록(asks)에 없는 칸(연락처 · 생년월일 …)은 막지 않는다(2026-12-10 점검 15차 23 — lib/integrations/document-fields.ts). 종류를 안 주면 표의 모든 종류로 본다
 */
export function blankFields(spec: DocSpec | null | undefined, kind?: DocumentAskKind | null): string[] {
  return [...new Set((kind ? [kind] : DOCUMENT_ASK_KINDS).flatMap((item) => tableBlankFields(spec, item)))];
}
const squash = (text: string) => text.replace(/\s+/g, "");
/** 서명할 사람 이름(칸 표에 서명할 사람 칸이 없는 종류만 — 있으면 lib/integrations/document-fields.ts kindSigner) — 만든 문서 제목의 한글 낱말(2~4자) 가운데 손님이 이 대화에서 말했고 문서 종류 이름이 아닌 것이 하나뿐일 때, 아니면 '이름은 ○○' 꼴의 손님 말 */
export function signerName(title: string, said: readonly string[], kind: DocumentAskKind): string {
  const lines = said.map((line) => String(line ?? ""));
  const spoken = (word: string) => lines.some((line) => squash(line).includes(word));
  const words = [...new Set((title.match(/[가-힣]{2,4}/g) ?? []).filter((word) => !kind.names.some((name) => squash(name).includes(word) || word.includes(squash(name))) && spoken(word)))];
  if (words.length === 1) return words[0]!;
  for (const line of [...lines].reverse()) { const found = line.match(/이름은\s*([가-힣]{2,4}?)(?=이고|이에요|예요|입니다|이며|씨|님|[,.\s]|$)/)?.[1]; if (found) return found; }
  return "";
}
/*
 * 이번 말이 준 계약 조건(표 data/talk/document-asks.json terms) — 서명할 문서는 이 조건을 담아야 한다. 2026-12-10 점검 14차 23: 이름 · 시급 · 요일 · 시작일을 받은 차례에
 *   예전(다른 대화)에 만든 빈 계약서에 서명 카드를 냈다(손님은 무엇에 서명받는지 볼 수 없었고, 그 문서에는 새 조건이 없었다).
 *   조건으로 보는 때: 이번 말이 서명 부탁이거나 · 바로 앞 AI 차례가 코드가 쓴 묻는 글(고정 목록 · signNeeds 한 문장)이거나 · 숫자 조건이 minNumbers 개 이상('기한은 3일로'는 조건이 아니다)
 */
const NUMBER_TERM = new RegExp(DOCUMENT_ASK_TABLE.terms.number, "g"), NAME_TERM = new RegExp(DOCUMENT_ASK_TABLE.terms.name);
/** 견줄 때의 글 — 빈칸 · 쉼표 · 가운뎃점을 뺀다('11,000원' = '11000원' · '12월 15일' = '12월15일') */
const flat = (text: string) => text.replace(/[\s,·]/g, "");
/** 이번 말을 계약 조건으로 보나 — 서명 흐름이고, 이번 말이 서명 부탁이거나 · 바로 앞 AI 차례가 코드가 쓴 묻는 글이거나 · 숫자 조건이 minNumbers 개 이상 */
export function signTermsGate(context: Pick<TalkToolContext, "said" | "history">): boolean {
  if (!signFlowKind(context.said)) return false;
  const now = String(context.said.at(-1) ?? "");
  const lastAi = [...(context.history ?? [])].reverse().find((item) => item.role === "assistant")?.text ?? "";
  const asked = isDocumentAskText(lastAi) || SIGN_NEEDS.told.some((mark) => lastAi.includes(mark));
  return Boolean(signatureAsk(now)) || asked || [...now.matchAll(NUMBER_TERM)].length >= DOCUMENT_ASK_TABLE.terms.minNumbers;
}
export function signTerms(context: Pick<TalkToolContext, "said" | "history">): string[] {
  if (!signTermsGate(context)) return [];
  const now = String(context.said.at(-1) ?? "");
  const numbers = [...now.matchAll(NUMBER_TERM)].map((match) => flat(match[0]));
  const name = now.match(NAME_TERM)?.[1];
  return [...new Set([...(name ? [name] : []), ...numbers])];
}
/**
 * 서명할 문서가 담아야 할 조건 전부 — 이번 말의 숫자 · 이름(signTerms)에 더해 서명 흐름의 손님 말(서명 부탁부터)에 든 칸 표의 값(가게 이름 · 대표자 · 주소 …, givenFields).
 * 2026-12-10 점검 15차 23: 숫자 · 이름만 보아서, 같은 이름 · 시급 · 시간으로 예전에 만든 계약서(사업장 칸이 빈)를 '이번 문서'로 다시 썼다
 */
export function signAllTerms(context: Pick<TalkToolContext, "said" | "history">): string[] {
  const kind = signFlowKind(context.said);
  if (!kind || !signTermsGate(context)) return [];
  const fields = Object.values(givenFields(kind, signFlowLines(context.said)));
  return [...new Set([...signTerms(context), ...fields])];
}
/** 문서 글 전체(제목 · 칸 · 표 · 글) */
export function documentText(spec: DocSpec | null | undefined): string {
  if (!spec) return "";
  const parts: string[] = [spec.title ?? ""];
  const walk = (value: unknown) => { if (typeof value === "string") parts.push(value); else if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === "object") Object.values(value).forEach(walk); };
  walk(spec.sections);
  return parts.join(" ");
}
/** 문서가 이번 조건을 모두 담았나(조건이 없으면 참) */
export function carriesTerms(spec: DocSpec | null | undefined, terms: readonly string[]): boolean {
  if (!terms.length) return true;
  const text = flat(documentText(spec));
  return terms.every((term) => text.includes(flat(term)));
}
/** 서명 흐름의 손님 말(서명 부탁 말부터 이번 말까지) — 이번 대화의 조건으로 문서를 새로 만들 때 그 부탁 글 */
export function signFlowLines(said: readonly string[]): string[] {
  const lines = [...said].slice(-FLOW_SAID).map((line) => String(line ?? ""));
  const at = lines.map((line) => Boolean(signatureAsk(line))).lastIndexOf(true);
  return at >= 0 ? lines.slice(at) : lines.slice(-1);
}

/**
 * 서명할 문서에 '확인 필요'가 하나라도 남았으면 빈 칸만 묻는 글을 코드가 써야 할 답(turn.owed)으로 — 남았으면 true.
 * 2026-12-10 점검 16차 23: 칸 표의 꼭 필요한 칸만 보아서, 표로 알아볼 수 없는 '확인 필요' 여덟 군데가 남은 계약서에 서명 카드가 나갔다(lib/integrations/document-fields.ts needsLine)
 */
export function owedBlanks(context: TalkToolContext, kind: DocumentAskKind, spec: DocSpec | null | undefined): boolean {
  const line = needsLine(kind, spec);
  if (!line) return false;
  if (context.turn) context.turn.owed = () => line;
  return true;
}
export type SignFollow = "card" | "needs" | "model" | null;
/** 문서를 만든 직후(make_document) — 서명 흐름이 아니면 null. needs 면 한 문장을 코드가 써야 할 답(turn.owed)으로 */
export async function signAfterDocument(context: TalkToolContext, made: { artifactId: string; title: string; spec?: DocSpec | null }, callId: string): Promise<SignFollow> {
  const kind = signFlowKind(context.said);
  if (!kind || documentKind(made.title)?.id !== kind.id) return null;
  // 코드가 써야 할 답(turn.owed) — 차례 끝에 이 차례 AI 글('이어서 서명 링크 카드를 띄울게요')을 거두고 만든 문서 한 줄 + 이 한 문장(lib/talk/engine.ts speakIfSilent)
  const need = (line: string): SignFollow => { if (context.turn) context.turn.owed = () => line; return "needs"; };
  const integrations = context.integrations;
  if (!integrations) return need(SIGN_NEEDS.off);
  // 문서 어디든 '확인 필요'가 남았으면 서명 카드 없이 빈 칸만 묻는다(16차 23)
  const blanks = needsLine(kind, made.spec);
  if (blanks) return need(blanks);
  if (!integrations.ownSign) return "model";
  // 서명할 사람은 문서의 칸 값(칸 표의 signer — 17차 23: 제목에서 잘린 '민지네커'), 표에 그 칸이 없는 종류만 예전 짐작
  const name = kindSigner(kind, made.spec) ?? signerName(made.title, context.said, kind);
  if (!name) return need(SIGN_NEEDS.name);
  const out = await runOwnSignature(context, { document: made.artifactId, signer_name: name }, `${callId}-sign`.slice(-120)).catch(() => null) as { status?: unknown } | null;
  return out?.status === "waiting_for_approval" ? "card" : need(SIGN_NEEDS.name);
}

/** 글에서 고른 문장을 지운다(줄 · 문단 모양은 그대로) */
function dropSentences(text: string, drop: (sentence: string) => boolean): string {
  return text.split(/(\n[ \t]*\n)/).map((block) => block.split("\n").map((line) => {
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const sentences = line.trim().split(/(?<=[.!?。])\s+/);
    const left = sentences.filter((sentence) => !drop(sentence));
    return left.length === sentences.length ? line : left.length ? `${lead}${left.join(" ")}` : null;
  }).filter((line): line is string => line !== null).join("\n")).join("").replace(/\n{3,}/g, "\n\n").trim();
}
/** 약속 문장 — '이어서 서명 링크 카드를 띄울게요' 꼴(조건 '알려 주시면 …'이 붙은 다음 차례 약속은 아니다) */
export const signPromise = (sentence: string) => PROMISE.test(sentence) && !CONDITION.test(sentence);
/**
 * 차례 끝 — 이 차례에 서명 카드가 없는데 약속 문장이 있으면 그 문장을 지우고, 무엇이 필요한지 한 문장이 글에 없으면 덧붙인다(서명을 받을 수 있으면 name, 없으면 off).
 * signCard: 이 차례에 서명 카드(outbound · sign)를 냈나
 */
export function signPromiseKept(text: string, signCard: boolean, canSign: boolean): string {
  if (!text) return text;
  // 서명 카드를 낸 차례 — 카드가 제 질문과 단추를 가지므로 글의 '카드에서 … 눌러 주세요' · '… 만들까요?' 문장은 지운다(한 차례에 묻는 것 하나 · 14차 23)
  if (signCard) return dropSentences(text, (sentence) => CARD_ASK.test(sentence));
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
