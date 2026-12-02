import type { IntakeCandidate, IntakeCommand, IntakePayload, IntakeSnapshot, IntakeValue } from "../../../../lib/plan-builder/intake-types";
import { intakeCommandSchema } from "../../../../lib/plan-builder/intake-command";
import { COACH_FIELD_LABELS } from "../../../../lib/plan-builder/coach-presentation";
import { applyIntakeAnswer, finishIntakeMutation, intakeBusinessFingerprint, intakeFieldRevision, intakeSnapshot } from "../../../../lib/plan-builder/intake-core";
import type { ServerPlan } from "../../../../lib/plan-builder/plan-server-store";
import { acceptsFreeChoice, FREE_CHOICE_MAX_CHARS, amountCheckPrompt, type IntakeQuestion } from "../../../../lib/plan-builder/intake-questions";
import { SECTOR_PROFILES, type ProposalSector } from "../../../../lib/plan-builder/proposal-blueprint";
import { coachAmount } from "../../../../lib/plan-builder/coach-feasibility";
import { formatWon, splitAssembledAnswer, STEP_SEPARATOR, LIST_SEPARATOR, assembleAnswer, CHIP_LIMITS, CHIP_GROUPS, amountRanges, periodMonths, scaledAmountRanges, wonAnswer, wonLabel, type AmountRange } from "../../../../lib/plan-builder/intake-options";
import { descriptionSector } from "../../../../lib/plan-builder/intake-sector";
import { applyIntakeResources } from "../../../../lib/plan-builder/intake-resource-update";
import { RESOURCE_ANSWER_IDS, RESOURCE_KEYS, resourceLimitsSchema, resourceQuoteSchema, type ResourceKey, type ResourceContext, type ResourceQuote } from "../../../../lib/plan-builder/intake-candidate-resources";
import { parseResourceLimit } from "../../../../lib/plan-builder/intake-candidate-fit";
import { parseWonAmount, stripAnswerPeriod } from "../../../../lib/plan-builder/answer-number";
import { z } from "zod";
import { ideaInputFingerprint } from "../../../../lib/plan-builder/intake-ideas";
export { descriptionSector } from "../../../../lib/plan-builder/intake-sector";

export type ComposerMode = "answer" | "memo" | "help" | "ideas";
const resourceContextDraftSchema = z.object({ variant: z.string().max(160), region: z.string().max(100), scale: z.string().max(160) }).strict();
const resourceEditorSchema = z.object({
  limits: resourceLimitsSchema.optional(), context: resourceContextDraftSchema.optional(),
  quote: resourceQuoteSchema.extend({ raw: z.string().max(120), reference: z.string().max(1000), includedItems: z.string().max(1000), context: resourceContextDraftSchema, confirmed: z.boolean(), expiresAt: z.string().max(40) }).optional(),
}).strict();
/** `hint` is display-only: the previous stored answer when it could not be seeded into a control (never sent). */
export type AnswerDraft = { text: string; selected: string[]; custom: boolean; unknown?: boolean; ksic?: string; /** 고른 세부 업종 이름(화초 및 식물 소매업) — 입력칸에 큰 분류 대신 보인다 */ ksicName?: string; label?: string; hint?: string; dismissedMention?: string };
export type PendingRequest = { command: IntakeCommand; answer?: AnswerDraft; text?: string; intro?: string | null; conflict?: boolean; composer?: { text: string; mode: ComposerMode; questionId?: string } };
export type IntakeDraft = {
  version: 1;
  ownerScope: string | null;
  mode: ComposerMode;
  editingId: string | null;
  answers: Record<string, AnswerDraft>;
  memo: string;
  help: string;
  introMessage: string | null;
  pending: PendingRequest | null;
  refinementSeen?: string[];
  refiningId?: string | null;
  resourceEditor?: { limits?: Partial<Record<ResourceKey, string | null>>; context?: ResourceContext; quote?: Omit<ResourceQuote, "confirmed"> & { confirmed: boolean } };
};

export const emptyAnswer = (): AnswerDraft => ({ text: "", selected: [], custom: false });
export const emptyDraft = (): IntakeDraft => ({ version: 1, ownerScope: null, mode: "answer", editingId: null, answers: {}, memo: "", help: "", introMessage: null, pending: null });
export const draftKey = (planId?: string | null, ownerScope?: string | null) => `business-intake:v2:${encodeURIComponent(ownerScope || "unverified")}:${planId || "new"}`;

function entryIntent(text: string): "exploring" | "operating" | "startup" | "confirm" {
  const value = text.normalize("NFKC").trim();
  // Negated operation describes what is not happening, not a confirmed startup stage.
  if (/운영\s*(?:하고\s*있지(?:는|도)?\s*않|중이지(?:는|도)?\s*않|하고\s*있는\s*(?:건|것)(?:은|이)?\s*아니|하지\s*않)/.test(value)) return "confirm";
  if (/(?:아이디어|아이템).{0,20}없는\s*(?:건|것)(?:은|이)?\s*아니/.test(value)) return "confirm";
  const exploration = /(?:아이디어|아이템).{0,30}(?:없|못\s*정|찾|추천|모르)|(?:무슨|어떤)\s*(?:사업|창업|일|아이템).{0,15}(?:추천|좋을|할지|해야)/.test(value)
    || /(?:뭘|뭐를|뭐|무엇을|무얼)\s*(?:해야\s*할지|할지|하면\s*좋을지|할까|해야\s*하나)/.test(value)
    || /하고\s*싶은\s*(?:사업|일|것|게)(?:이|은|을)?\s*(?:없|모르|못\s*정|아직)/.test(value);
  // Negation belongs to the operation clause, not to an unrelated budget or future plan.
  const clauses = value.split(/[.!?。！？\n]|그리고|하지만|(?<=인데|이며|이고|지만|는데)/);
  // "3년째 필라테스 스튜디오를 하고 있어요"처럼 '운영'이라는 말 없이 기간과 현재 진행으로 운영을 말하는 경우.
  // 준비·계획·예정을 말하는 절("3년째 창업 준비하고 있어요")은 운영으로 보지 않는다.
  const tenure = /(?:\d+|한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|몇)\s*(?:년|개월|달)\s*(?:째|차|동안|간|넘게|정도)|(?:작년|올해|지난해|재작년|\d{4}\s*년)\s*(?:부터|초부터|에\s*(?:오픈|개업|시작))|(?:오픈|개업|창업|시작)한\s*지/;
  const ongoing = /하고\s*있|해\s*왔|해\s*오고|하는\s*중|운영|장사|영업|오픈했|개업했|됐어요|되었어요/;
  const planning = /준비|계획|예정|하려고|할\s*거|하고\s*싶|알아보|고민|배우|공부|직장|회사|근무|재직|다니/;
  const operating = clauses.some(clause => {
    if (/운영\s*(?:중(?:인\s*(?:건|것))?(?:이|은)?\s*(?:아니|않)|하고\s*있지\s*않|하고\s*있는\s*(?:건|것)(?:은|이)?\s*아니|하지\s*않)/.test(clause)) return false;
    if (/운영\s*(?:중|하고\s*있)/.test(clause) || /(?:장사|영업)\s*(?:중|하고\s*있)/.test(clause)) return true;
    return tenure.test(clause) && ongoing.test(clause) && !planning.test(clause);
  });
  const unclearSubject = /(?:친구|지인|남편|아내|부모|아버지|어머니|동생|형|누나|언니|그분|그 사람)(?:이|가|는|은)?.{0,25}운영/.test(value);
  const separateBusiness = /(?:별도|다른|새로운|신규).{0,15}사업.{0,20}(?:준비|계획|시작|창업)/.test(value);
  if (/(?:예전에|과거에|그만둔|접었|폐업)/.test(value) || unclearSubject || (operating && (exploration || separateBusiness))) return "confirm";
  if (operating) return "operating";
  return exploration ? "exploring" : "startup";
}

export function typedEntryCommand(text: string): Pick<IntakeCommand, "action" | "mode" | "questionId" | "value" | "message"> {
  const value = text.trim();
  const compact = value.replace(/[\s.!?。！？]/g, "");
  if (["아이디어가없어요", "아이디어없어요", "아이디어를찾고있어요", "아직아이디어가없어요"].includes(compact)) return { action: "start", mode: "exploring" };
  if (["사업을운영중이에요", "사업운영중", "운영중이에요", "운영중입니다"].includes(compact)) return { action: "start", mode: "operating" };
  if (["생각한사업이있어요", "아이디어가있어요"].includes(compact)) return { action: "start", mode: "startup" };
  const intent = entryIntent(value);
  if (intent === "exploring") return { action: "start", mode: "exploring", message: value };
  return { action: "start", mode: intent === "operating" ? "operating" : "startup", questionId: "business", value };
}

export function entryMessage(draft: Pick<IntakeDraft, "memo" | "introMessage">) {
  // 폭 없는 공백(U+200B~U+200D, U+FEFF)만 있으면 빈 입력이다
  const visible = (text: string) => text.replace(/[\u200B-\u200D\uFEFF]/g, "").trim();
  const previous = visible(draft.introMessage ?? ""), current = visible(draft.memo);
  return previous && current && previous !== current ? `${previous}\n${current}` : current || previous;
}

const questionIntent = /어떻게|왜\s|무엇(?:부터|을|이)|뭐부터|(?:할|일|될|괜찮을|좋을|맞을)까요|(?:좋|맞|괜찮|가능)[은을]?가요|(?:알려|추천해|비교해|설명해)\s*(?:줘|주세요)|고민(?:이에요|입니다)|조언/;
const acknowledgement = /^(?:안녕(?:하세요)?|반갑습니다|네|넵|예|좋아요|감사합니다|고마워요|알겠습니다|ok)[.!?~\s]*$/i;
const compoundFields = /(?:예산|가격|고객|매출|비용|상품|서비스|시간)\s*[:：]/g;
/** 인사·맞장구뿐인 말('안녕?'·'네')인지 — 사업 이야기가 없으니 AI 참고 의견을 부르지 않고, 화면이 먼저 인사로 받아 사업 이야기를 꺼내게 한다 */
export const isGreetingOnly = (text: string) => acknowledgement.test(text.trim());
export const isConsultationText = (text: string) => questionIntent.test(text) || /[?？]/.test(text);
export function needsEntryConfirmation(text: string) {
  const intent = entryIntent(text);
  if (intent === "confirm") return true;
  if (intent === "exploring") return false;
  return acknowledgement.test(text.trim()) || questionIntent.test(text) || /[?？]/.test(text)
    || (text.match(compoundFields)?.length ?? 0) > 1 || /(?:예전에|과거에|그만둔|접었|폐업)/.test(text);
}

export function entrySubmission(text: string) {
  return needsEntryConfirmation(text)
    ? { kind: "confirm" as const, text }
    : { kind: "send" as const, command: typedEntryCommand(text) };
}

export function confirmedEntryCommand(mode: "exploring" | "startup" | "operating", text: string): Pick<IntakeCommand, "action" | "mode" | "message" | "noteIntent"> {
  return { action: "start", mode, ...(text ? { message: text, noteIntent: isConsultationText(text) ? "question" as const : "memo" as const } : {}) };
}

/** 글 속에서 읽은 숫자 답 하나 — '이 내용은 어떻게 남길까요' 확인에 '3,500원으로 답하기'로 붙는다 */
export type SuggestedNumber = { value: string; label: string };
export type ComposerRoute =
  | { kind: "answer"; questionId: string; value: IntakeValue; unknown?: boolean; /** 문장 속 보기 낱말로 고른 답 — 적은 말도 함께 보내 대화에 손님 말 그대로 남긴다 */ said?: boolean }
  | { kind: "note"; intent: "memo" | "question" }
  | { kind: "clarify"; canAnswer: boolean; suggested?: SuggestedNumber }
  | { kind: "invalid"; hint: string };

/**
 * 숫자 질문에 글과 함께 적은 숫자('재료비랑 용기 합쳐서 3500원 정도요')를 읽는다 — 서로 다른 값이 하나뿐일 때만.
 * 예전엔 글이 섞이면 'AI에게 질문 · 메모로 남기기'만 떠서 답할 길이 없었다(여정 점검 2026-10-23).
 * 원은 공용 규칙(parseWonAmount)으로 읽고, 단위 없는 작은 수('2개', '1인분'의 2·1)는 금액으로 보지 않는다.
 */
export function numberInSentence(question: Pick<IntakeQuestion, "kind" | "unit">, text: string): SuggestedNumber | undefined {
  if (question.kind !== "number" || !question.unit) return undefined;
  const found = new Set<number>();
  if (question.unit === "원") {
    for (const match of text.matchAll(/(?:\d[\d,.]*\s*(?:억|천만|백만|만|천|백)?\s*)+원?/g)) {
      const token = match[0].trim().replace(/[.,]$/, "");
      const amount = parseWonAmount(token);
      if (amount === undefined || !/[억만천백원]/.test(token) && amount < 100) continue;
      found.add(amount);
    }
    const [amount] = [...found];
    return found.size === 1 ? { value: wonAnswer(amount), label: formatWon(amount) } : undefined;
  }
  for (const match of text.matchAll(new RegExp(`(\\d[\\d,]*(?:\\.\\d+)?)\\s*${escapeRegExp(question.unit)}`, "g"))) {
    const number = Number(match[1].replace(/,/g, ""));
    if (Number.isFinite(number) && number >= 0) found.add(number);
  }
  const [number] = [...found];
  return found.size === 1 ? { value: `${number}${question.unit}`, label: `${number.toLocaleString("ko-KR")}${question.unit}` } : undefined;
}

/** '3,500원으로' · '5개로' — 받침이 없거나 ㄹ 받침이면 '로' */
export function withRo(word: string): string {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  if (code < 0 || code > 11171) return `${word}(으)로`;
  const final = code % 28;
  return `${word}${final === 0 || final === 8 ? "로" : "으로"}`;
}

/**
 * 건당 비용(변동비) 범위 칩을 판매 가격에 맞춘다 — 9,500원 메뉴에 '300,000원 이상' 같은 칩이 나왔다(여정 점검 2026-10-23).
 * 하한이 판매 가격 이상인 범위만 뺀다(0원·'○원 미만'은 남는다). 가격을 모르면 그대로.
 */
export function unitCostRanges(ranges: AmountRange[], snapshot: Pick<IntakeSnapshot, "intake">): AmountRange[] {
  const answer = snapshot.intake.answers.price;
  const price = answer?.status === "answered" ? coachAmount(answerText(answer.value).replace(/\s*\((?:예상|실제 기록)\)$/, "")) : undefined;
  if (!price || price <= 0) return ranges;
  const kept = ranges.filter(range => (range.min ?? 0) < price);
  return kept.length >= 2 ? kept : ranges;
}

/**
 * 숫자 질문에 숫자처럼 적었지만 읽을 수 없으면('20~30만원', '-5000') 예시와 함께 다시 적어 달라고 한다.
 * 예전엔 서버가 '단위에 맞는 0 이상의 숫자…'로 막거나 '어떻게 남길까요'만 떠서 무엇이 틀렸는지 몰랐다. 글이 섞이면 기존 흐름(메모·질문)으로 둔다.
 */
export function numberInputHint(question: Pick<IntakeQuestion, "kind" | "unit" | "period">, text: string): string {
  if (question.kind !== "number") return "";
  const value = stripAnswerPeriod(text.trim(), question.period);
  if (!/\d/.test(value) || !/^[\d\s,.~～〜–+\-−억만천백십원%시간분개명건회일좌석룸]+$/.test(value)) return "";
  const example = question.unit === "원" ? "25000, 2만5천원" : `20${question.unit ?? ""}`;
  const number = numericAnswer(question, value);
  /*
   * 답 고치기 칸에 남은 금액 뒤에 이어 적으면('6500000' + '5000만원') 읽을 수는 있어도 말이 안 되는 큰 수가 된다 — 서버 한도(100조)를 넘으면
   * 무엇이 틀렸는지 알려 준다. 예전엔 '어떻게 남길까요?'만 떠서 이유를 몰랐다(2026-11-16 점검).
   */
  if (number !== undefined) return question.unit === "원" && number > 1e14 ? `금액이 너무 커요. 앞에 있던 숫자를 지우고 고칠 금액 하나만 적어 주세요 (예: ${example})` : "";
  if (/^[-−]/.test(value.trim())) return `0 이상의 숫자만 적어 주세요 (예: ${example})`;
  if (/[~～〜–]/.test(value)) return `범위 대신 숫자 하나만 적어 주세요 (예: ${example})`;
  // '650만원5000만원'처럼 금액 두 개가 붙었다
  if (question.unit === "원" && (/원\s*\d/.test(value) || (value.match(/만/g)?.length ?? 0) > 1 || (value.match(/억/g)?.length ?? 0) > 1)) return `금액이 두 번 이어 적혔어요. 하나만 남겨 주세요 (예: ${example})`;
  return `숫자만 적어 주세요 (예: ${example})`;
}

/**
 * 일반 모드에서 숫자를 묻는 질문에 숫자가 아닌 말을 적었을 때 — 적은 말은 메모로 남기고 같은 질문을 이어 가는데,
 * 아무 말 없이 같은 질문만 다시 나와 고장 난 것처럼 보였다(2026-11-16 점검). 왜 다시 묻는지 입력창 위 한 줄로 알린다. 숫자 질문이 아니면 "".
 */
export function easyNumberRetryHint(question: Pick<IntakeQuestion, "id" | "kind" | "unit"> | null | undefined): string {
  if (!question || question.kind !== "number" && question.id !== "budget" && question.id !== "hoursPerWeek") return "";
  const won = question.unit === "원" || question.id === "budget";
  return `적어 주신 말은 메모로 남겼어요. 이 질문은 ${won ? "금액으" : "숫자"}로 답해 주세요 (예: ${won ? "25000, 2만5천원" : `20${question.unit ?? ""}`}). 모르면 '잘 모르겠어요'를 눌러요.`;
}

/** '잘 몰라요', '글쎄요'처럼 모른다는 말 — '잘 모르겠어요'와 같이 미정으로 남긴다. */
const unknownReply = /^(?:아직\s*|잘\s*|정말\s*|솔직히\s*)*(?:미정|모름|몰라|몰라요|모르겠어요|모르겠습니다|모르겠네요|글쎄|글쎄요|정하지\s*못했어요|안\s*정했어요)[.!~\s…]*$/;
/**
 * 일반 모드에서 '모르겠어요'로 읽는 말 — "몰라 알아서 해줘" · "아직 생각 안 해봤어" · "글쎄 상관없어"처럼 모른다 · 맡긴다는 말만 있을 때.
 * 다른 내용이 함께 있으면('잘 모르겠는데 대충 직장인') 아니다: 그 말을 빼고 남는 글자가 거의 없을 때만 맞다.
 */
const LOOSE_UNKNOWN = /(?:잘|아직|정말|솔직히|그냥|음+|글쎄요?|몰라요?|모르겠[가-힣]*|모름|미정|알아서\s*(?:해|정해|채워)\s*[가-힣]*|생각\s*안\s*해\s*[가-힣]*|안\s*정했[가-힣]*|못\s*정했[가-힣]*|상관\s*없[가-힣]*|아무거나|대충|네가|니가)/g;
export function looseUnknownReply(text: string): boolean {
  const value = text.trim();
  if (!value || value.length > 30 || /\d/.test(value)) return false;
  if (!/(몰라|모르겠|모름|미정|알아서|생각\s*안\s*해|안\s*정했|못\s*정했|상관\s*없|아무거나|글쎄)/.test(value)) return false;
  return value.replace(LOOSE_UNKNOWN, "").replace(/[\s.,!~…ㅠㅜㅋㅎ]/g, "").length <= 1;
}
/**
 * 뜻 없는 짧은 말('음', 'ㅇㅇ', 'ㅋㅋ', 'ㅎ')은 답으로 저장하지 않고 '어떻게 남길까요'로 묻는다 — 예전엔 그대로 답이 되어 다음 질문으로 넘어갔다.
 * 두 글자 답이라도 '카페'·'학생'처럼 낱말이거나 '30'처럼 숫자면 답이다.
 */
export function fillerReply(text: string): boolean {
  const value = text.normalize("NFC").trim();
  if (!value) return false;
  if (/^[\u3131-\u318E\s.,!?~…^;:ㅡ\-]+$/.test(value)) return true;
  if (/^(?:음+|흠+|으+음*|어+|아+|에+|엥|헐|흐음|그냥|ok|오케이)[.!?~\s…]*$/i.test(value)) return true;
  return [...value.replace(/\s+/g, "")].length === 1 && !/\d/.test(value);
}

/** Explicit question context or exact options become answers. Ambiguous prose never silently triggers AI. */
export function routeComposerInput(snapshot: IntakeSnapshot, question: IntakeQuestion | null, text: string): ComposerRoute {
  const value = text.trim();
  if (question && unknownReply.test(value)) return { kind: "answer", questionId: question.id, value: null, unknown: true };
  if (questionIntent.test(value)) return { kind: "note", intent: "question" };
  const canAnswer = !!question && ["text", "number"].includes(question.kind);
  // 숫자 질문이면 글 속 숫자 하나를 '○원으로 답하기'로 함께 내민다
  const clarify = (answerable: boolean): ComposerRoute => {
    const suggested = question ? numberInSentence(question, value) : undefined;
    return suggested ? { kind: "clarify", canAnswer: answerable, suggested } : { kind: "clarify", canAnswer: answerable };
  };
  if (fillerReply(value)) return { kind: "clarify", canAnswer: false };
  // 물음표로 끝나면 질문이다 — '어떻게 남길까요'를 거치지 않고 AI에게 바로 묻는다(여정 점검 2026-10-23)
  if (/[?？]\s*$/.test(value)) return { kind: "note", intent: "question" };
  if (/[?？]/.test(value) || acknowledgement.test(value) || (value.match(compoundFields)?.length ?? 0) > 1) return clarify(canAnswer);
  if (!question) return { kind: "note", intent: "memo" };
  if (["single", "multi"].includes(question.kind)) {
    const choice = question.kind === "multi" && hasExclusiveOptions(question) ? undefined : typedChoiceAnswer(snapshot, question, value);
    if (choice !== undefined) return { kind: "answer", questionId: question.id, value: choice };
    const loose = question.kind === "multi" && hasExclusiveOptions(question) ? undefined : saidChoiceAnswer(snapshot, question, value);
    if (loose !== undefined) return { kind: "answer", questionId: question.id, value: loose, said: true };
    // 보기 이름이 값인 질문은 적은 글을 그대로 답으로(서버도 같은 규칙으로 받는다)
    if (acceptsFreeChoice(question) && value.length <= FREE_CHOICE_MAX_CHARS) return { kind: "answer", questionId: question.id, value: question.kind === "multi" ? value.split(/[,\n]/).map(part => part.trim()).filter(Boolean) : value };
    return { kind: "clarify", canAnswer: false };
  }
  if (question.id === "budget" || question.id === "hoursPerWeek") {
    const parsed = parseResourceLimit(value, question.id === "budget" ? "initialCost" : "weeklyOperatingHours");
    const hint = parsed.status === "known" ? "" : numberInputHint({ kind: "number", unit: question.id === "budget" ? "원" : "시간" }, value.replace(/[~～〜–]/g, ""));
    return parsed.status === "known" ? { kind: "answer", questionId: question.id, value } : hint ? { kind: "invalid", hint } : clarify(false);
  }
  const typed = typedAmountAnswer(snapshot, question, value);
  if (typed !== undefined) return { kind: "answer", questionId: question.id, value: typed };
  const numberHint = numberInputHint(question, value);
  if (numberHint) return { kind: "invalid", hint: numberHint };
  // '월 30만'·'30만원/월'처럼 질문 기간을 붙여 써도 숫자 답으로 받는다
  if (question.kind === "number" && !/^[\d\s,.억만천백십원%시간분개명건회좌석룸]+$/.test(stripAnswerPeriod(value, question.period))) return clarify(false);
  if (/\n.+|그리고|그런데|하지만/.test(value) || /\d\s*만원.*\d\s*시간/.test(value)) return clarify(canAnswer);
  return { kind: "answer", questionId: question.id, value };
}

/** 대략을 뜻하는 말 — 떼고 숫자만 읽는다('50만원 정도', '약 30만원', '20만원 이하') */
const APPROX_WORDS = /^(?:약|대략|대충|한)\s*|\s*(?:정도|쯤|내외|안팎|가량|이하|이내|미만|이상|초과|넘게|안쪽|선)$/g;
/**
 * 원 단위 숫자 질문에 범위 칩 이름('50만원 미만')이나 '50만원 정도'처럼 적어 보낸 답을 숫자 답으로 바꾼다.
 * 예전엔 글자('미만'·'정도')가 섞였다며 '이 내용은 어떻게 남길까요?'로 빠져, 답이 저장되지 않은 것처럼 보였다(소유자 제보 2026-10-22).
 * 칩 이름과 같으면 칩을 누른 것과 같은 값(범위 가운데)을, 아니면 적은 숫자를 쓴다. 읽지 못하면 undefined(기존 흐름).
 */
export function typedAmountAnswer(snapshot: IntakeSnapshot, question: IntakeQuestion, text: string): string | undefined {
  if (question.kind !== "number" || question.unit !== "원") return undefined;
  const normalize = (value: string) => value.replace(/\s+/g, "").replace(/\(예상\)$/, "");
  const value = normalize(stripAnswerPeriod(text.trim(), question.period));
  if (!/\d/.test(value)) return undefined;
  const months = question.id === "sales" ? periodMonths(answerText(snapshot.intake.answers.period?.value ?? null)) : null;
  // 가격 기준(시간당 · 1박 · 월 멤버십)이 있는 질문은 기준마다 범위 표가 다르다 — 서버(intake-core amountRangeAnswer)처럼 모든 기준의 표에서 찾는다.
  // 예전엔 기준이 있는 질문을 통째로 건너뛰어, 숙박 · 공간 가격의 범위 칩을 누르면 '범위 대신 숫자 하나만'으로 막혔다(규칙 시험 2026-12-02)
  const bases = [undefined, ...(question.options ?? []).map(option => option.label)];
  const range = bases.map(basis => { const ladder = amountRanges(intakeChipSector(snapshot), question.id, snapshot.intake.mode, basis); return months && months > 1 ? scaledAmountRanges(ladder, months) : ladder; })
    .flat().find(item => normalize(item.label) === value);
  // 범위 이름 그대로 보낸다 — 서버가 범위 가운데 값으로 계산하고 대화에는 고른 범위가 보인다(intake-core amountRangeAnswer)
  if (range) return range.max === 0 ? "0원" : range.label;
  const stripped = value.replace(APPROX_WORDS, "");
  if (stripped === value || !/^[\d,.억만천백십원]+$/.test(stripped)) return undefined;
  const amount = numericAnswer(question, stripped);
  return amount === undefined || amount < 0 ? undefined : wonAnswer(amount);
}

/**
 * 문장 속에 보기 이름의 낱말이 들어 있으면 그 보기로 읽는다 — '플랫폼창업' → '소프트웨어 · 플랫폼', '카페 하고 싶어요' → '카페 · 음식점'.
 * 예전엔 보기 이름과 똑같이 적어야만 읽어, 메모로만 남고 같은 질문을 다시 물었다(2026-11-30 사장님: 자율 채팅이 안 된다).
 * 보기 이름을 '·' '/'로 나눈 두 글자 이상 조각이 띄어쓰기를 뺀 글 안에 있는지 본다. 하나만 맞으면 그 보기, 여러 개면 여러 고르기 질문일 때만 모두.
 * '말고 · 빼고 · 아니 · 싫'처럼 고르지 않는다는 말이 있으면 읽지 않는다(적은 말은 다시 묻는 흐름으로).
 */
const NOT_CHOSEN = /말고|빼고|아니|싫|없(?:어|고|는)|별로/;
export function saidChoiceAnswer(snapshot: IntakeSnapshot, question: IntakeQuestion, text: string): IntakeValue | undefined {
  if (!["single", "multi"].includes(question.kind) || question.id === "candidate") return undefined;
  const normalize = (value: string) => value.replace(/\s+/g, "").toLocaleLowerCase();
  const said = normalize(text);
  if (!said || said.length > 60 || NOT_CHOSEN.test(said)) return undefined;
  const hits = (question.options ?? []).filter(option => option.label.split(/[·/]/).map(normalize).some(piece => piece.length >= 2 && said.includes(piece)));
  if (!hits.length) return undefined;
  if (question.kind === "single") return hits.length === 1 ? hits[0].value : undefined;
  return hits.map(option => option.value);
}

export function typedChoiceAnswer(snapshot: IntakeSnapshot, question: IntakeQuestion, text: string): IntakeValue | undefined {
  if (!["single", "multi"].includes(question.kind) || !text.trim()) return undefined;
  const normalize = (value: string) => value.replace(/\s+/g, "").toLocaleLowerCase();
  const options = question.id === "candidate" ? snapshot.candidateIdeas.map(idea => ({ value: idea.id, label: idea.title })) : question.options ?? [];
  const resolve = (part: string) => {
    const matches = options.filter(option => [option.value, option.label, ...option.label.split(/[·/]/)].some(label => normalize(label) === normalize(part)));
    return matches.length === 1 ? matches[0].value : undefined;
  };
  if (question.kind === "single") return resolve(text);
  const selected = text.split(/[,\n]/).map(resolve);
  return selected.every((value): value is string => !!value) ? [...new Set(selected)] : undefined;
}

export function choiceDraftSubmission(question: IntakeQuestion | null, draft: AnswerDraft): { value: IntakeValue; unknown?: boolean; ksic?: string } | null {
  if (!question) return null;
  if (draft.unknown) return { value: null, unknown: true };
  if (draft.custom || !["single", "multi"].includes(question.kind)) return null;
  if (!draft.selected.length) return null;
  return { value: question.kind === "multi" ? draft.selected : draft.selected[0], ...(question.id === "industry" && draft.ksic ? { ksic: draft.ksic } : {}) };
}

export function shouldShowIdeaExploration(snapshot: IntakeSnapshot | null, question: IntakeQuestion | null | undefined): boolean {
  return snapshot?.intake.mode === "exploring" && question?.id === "candidate";
}

export function suggestedIntakeIndustry(snapshot: IntakeSnapshot): { value: ProposalSector; label: string } | null {
  const texts = ["business", "offer"].flatMap(key => {
    const field = snapshot.coach.fields.find(field => field.key === key);
    if (field) return field.basis === "user" && field.value.trim() ? [field.value.trim()] : [];
    const answer = snapshot.intake.answers[key];
    return answer?.status === "answered" && typeof answer.value === "string" && answer.value.trim() ? [answer.value.trim()] : [];
  });
  if (!texts.length) return null;
  const sectors = new Set<ProposalSector>();
  for (const text of texts) {
    // Negation and independent business lines need an explicit choice, not a guess.
    if (/아니|아닌|않|말고|제외/.test(text)) return null;
    const parts = text.split(/그리고|겸|동시에|(?:와|과)\s+|[+&/\n]/).filter(part => part.trim());
    const separate = new Set(parts.map(descriptionSector).filter(sector => sector !== "general"));
    if (separate.size > 1) return null;
    const sector = descriptionSector(text);
    if (sector !== "general") sectors.add(sector);
  }
  if (sectors.size !== 1) return null;
  const value = [...sectors][0];
  return { value, label: SECTOR_PROFILES[value].label };
}

export function persistDraft(key: string, draft: IntakeDraft, memory: Map<string, IntakeDraft>, storage: () => Pick<Storage, "setItem">): boolean {
  memory.set(key, draft);
  try { storage().setItem(key, JSON.stringify(draft)); return true; }
  catch { return false; }
}

function isAnswer(value: unknown): value is AnswerDraft {
  if (!value || typeof value !== "object") return false;
  const answer = value as AnswerDraft;
  return typeof answer.text === "string" && typeof answer.custom === "boolean" && (answer.unknown === undefined || typeof answer.unknown === "boolean") && (answer.ksic === undefined || typeof answer.ksic === "string") && (answer.dismissedMention === undefined || typeof answer.dismissedMention === "string" && answer.dismissedMention.length <= 5000) && Array.isArray(answer.selected) && answer.selected.every(item => typeof item === "string");
}

export function parseDraft(raw: string | null, planId?: string | null, ownerScope?: string | null): IntakeDraft {
  if (!raw) return emptyDraft();
  try {
    const value = JSON.parse(raw) as IntakeDraft;
    if (!ownerScope || value.ownerScope !== ownerScope) return emptyDraft();
    if (value.version !== 1 || !["answer", "memo", "help", "ideas"].includes(value.mode) || typeof value.memo !== "string" || typeof value.help !== "string" || !value.answers || typeof value.answers !== "object") return emptyDraft();
    const answers = Object.fromEntries(Object.entries(value.answers).filter(([, answer]) => isAnswer(answer)));
    const pending = value.pending;
    const validPending = pending && Number.isInteger(pending.command?.revision)
      && intakeCommandSchema.safeParse(pending.command).success
      && (pending.command.planId ?? null) === (planId ?? null);
    const resourceEditor = resourceEditorSchema.safeParse(value.resourceEditor);
    return { ...emptyDraft(), ...value, answers, refinementSeen: Array.isArray(value.refinementSeen) ? value.refinementSeen.filter(id => typeof id === "string").slice(0, 100) : [], refiningId: typeof value.refiningId === "string" ? value.refiningId : null, resourceEditor: resourceEditor.success ? resourceEditor.data : undefined, introMessage: typeof value.introMessage === "string" ? value.introMessage : null, editingId: typeof value.editingId === "string" ? value.editingId : null, pending: validPending ? pending : null };
  } catch { return emptyDraft(); }
}

export function sameAnswer(a: AnswerDraft | undefined, b: AnswerDraft | undefined) {
  return !!a && !!b && a.text === b.text && a.custom === b.custom && !!a.unknown === !!b.unknown && a.ksic === b.ksic && a.selected.length === b.selected.length && a.selected.every((item, index) => item === b.selected[index]);
}

/** 예산·시간 칸의 저장된 값 — 답이 없으면 빈 칸(미정으로 채우지 않는다) */
export function savedResourceLimits(snapshot: IntakeSnapshot): Record<ResourceKey, string> {
  return Object.fromEntries(RESOURCE_KEYS.map(key => {
    const answer = snapshot.intake.answers[RESOURCE_ANSWER_IDS[key]];
    return [key, answer ? answer.status === "unknown" ? answer.quote ?? "" : answer.quote || String(answer.value ?? "") : snapshot.coach.fields.find(field => field.key === RESOURCE_ANSWER_IDS[key])?.value ?? ""];
  })) as Record<ResourceKey, string>;
}

/**
 * '예산·시간 고치기'에서 실제로 바뀐 칸만 고른다. 빈 칸은 보내지 않는다 — 예전엔 아무것도 안 고치고 '저장하기'만 눌러도
 * 비어 있던 칸이 '아직 미정'으로 저장되고, 누를 때마다 대화 끝에 질문·답이 다시 붙었다(여정 점검 2026-10-22).
 */
export function changedResourceLimits(saved: Partial<Record<ResourceKey, string>>, edited: Partial<Record<ResourceKey, string | null>> | undefined): Partial<Record<ResourceKey, string>> {
  const changed: Partial<Record<ResourceKey, string>> = {};
  for (const key of RESOURCE_KEYS) {
    const next = (edited?.[key] ?? "").trim();
    if (next && next !== (saved[key] ?? "").trim()) changed[key] = next;
  }
  return changed;
}

export function settleDraft(draft: IntakeDraft, pending: PendingRequest): IntakeDraft {
  const next = { ...draft, answers: { ...draft.answers }, pending: null };
  const command = pending.command;
  if (command.action === "resources" && next.resourceEditor) {
    next.resourceEditor = { ...next.resourceEditor };
    // 바뀐 칸만 보낸다(changedResourceLimits) — 보낸 칸이 지금 입력과 모두 같으면 입력을 비워 저장된 값을 보인다
    const sentLimits = command.resourceLimits;
    if (sentLimits && JSON.stringify(next.resourceEditor.limits) === JSON.stringify(sentLimits)) delete next.resourceEditor.limits;
    else if (sentLimits && Object.keys(sentLimits).length > 0 && Object.entries(sentLimits).every(([key, value]) => (next.resourceEditor?.limits?.[key as ResourceKey] ?? "").trim() === (value ?? "").trim())) delete next.resourceEditor.limits;
    if (command.resourceContext && JSON.stringify(next.resourceEditor.context) === JSON.stringify(command.resourceContext)) delete next.resourceEditor.context;
    const quote = next.resourceEditor.quote;
    if (command.resourceQuote && quote && Object.entries(command.resourceQuote).every(([key, value]) => {
      if (key === "expiresAt") return quote.expiresAt.slice(0, 10) === String(value).slice(0, 10);
      if (key === "context") return JSON.stringify(next.resourceEditor?.context ?? quote.context) === JSON.stringify(value);
      return quote[key as keyof typeof quote] === value;
    })) {
      delete next.resourceEditor.quote;
      if (JSON.stringify(next.resourceEditor.context) === JSON.stringify(command.resourceQuote.context)) delete next.resourceEditor.context;
    }
  }
  if (command.action === "start" && pending.text !== undefined) {
    if (next.memo === pending.text) next.memo = "";
    if (next.introMessage === pending.intro) next.introMessage = null;
  }
  if (command.action === "answer" && command.questionId) {
    if (next.refiningId === command.questionId) {
      next.refinementSeen = [...new Set([...(next.refinementSeen ?? []), command.questionId])];
      next.refiningId = null;
    }
    // Only the candidate question's "직접 생각한 사업" toggle stores its draft under another key (candidate -> business).
    const key = customCandidateDraftKey(command.questionId, pending.answer?.custom);
    if (sameAnswer(next.answers[key], pending.answer)) {
      delete next.answers[key];
      if (next.editingId === key) next.editingId = null;
    } else if (next.answers[key]) next.editingId = key;
    if (pending.text !== undefined && next.memo === pending.text) next.memo = "";
  }
  if (command.action === "message" && next.memo === pending.text) next.memo = "";
  if (command.action === "message" && next.introMessage === pending.text) next.introMessage = null;
  if (command.action === "help" && next.help === pending.text) next.help = "";
  if (command.action === "note" && next.memo === pending.text) next.memo = "";
  if (command.action === "note" && next.introMessage === pending.text) next.introMessage = null;
  if (pending.composer) {
    const { text, mode, questionId } = pending.composer;
    if (questionId && next.answers[questionId]?.text === text) delete next.answers[questionId];
    else if (!questionId && mode === "help" && next.help === text) next.help = "";
    else if (!questionId && mode !== "help" && next.memo === text) next.memo = "";
  }
  return next;
}

export function shouldAcceptSnapshot(current: IntakeSnapshot | null, incoming: IntakeSnapshot) {
  if (!current) return true;
  if (current.planId !== incoming.planId) return false;
  if (incoming.coach.revision !== current.coach.revision) return incoming.coach.revision > current.coach.revision;
  return incoming.updatedAt >= current.updatedAt;
}

/**
 * 답 저장이 '다른 화면에서 수정됐어요'(409 revision_conflict)로 막혔을 때, 같은 답을 한 번 자동으로 다시 보낼 판(revision). 보내지 않으면 null.
 * 서버의 최신 상태에서도 그 질문이 아직 '지금 질문'이면 판을 올린 것은 사용자가 아니라 배경 작업이다
 * (적은 글 읽기 understand · 업종 기준값 채우기 · AI 작업 완료) — 그때만 최신 판으로 다시 보낸다(사용자에게 오류를 보이지 않는다).
 * 질문이 바뀌었으면(다른 화면에서 답했거나, 읽은 값이 그 칸을 채웠거나) 덮어쓰지 않고 지금처럼 사용자에게 맡긴다.
 * 2026-11-17 운영: 첫 메시지 뒤 서버가 판을 1→2로 올렸는데 화면은 1로 답을 보내 손님이 두 번째 질문에서 막혔다.
 */
/**
 * 새 대화의 첫 전송에서 손님 신원이 화면이 기억한 것과 달라졌을 때, 멈추지 않고 지금 신원으로 이어 가도 되는지(2026-11-19 운영).
 * 쿠키가 없는 새 손님이 대화 화면을 바로 열면 '대화 불러오기'와 '방문 기록' 두 요청이 같은 때 서로 다른 손님 쿠키를 받아 온다.
 * 화면은 먼저 온 쪽의 신원을 기억하고 브라우저에는 나중에 온 쿠키가 남아, 첫 문장을 보내자마자 '계정이 바뀌어 저장을 멈췄어요'로 막혔다.
 * 아직 저장한 사업이 없는 새 대화의 첫 전송이고 앞뒤 모두 로그인하지 않은 손님이면 잃을 것이 없다 — 지금 신원으로 그대로 보낸다.
 * 로그인해 쓰던 계정이 바뀌었거나(다시 로그인 안내가 필요하다) 이미 저장한 사업이 있으면 예전처럼 멈춘다.
 */
export function guestOwnerAdoptable(command: Pick<IntakeCommand, "action" | "planId">, hasPlan: boolean, wasSignedIn: boolean, identity: { authenticated?: boolean; loginRequired?: boolean; ownerScope?: string | null }): boolean {
  return command.action === "start" && !command.planId && !hasPlan && !wasSignedIn && !identity.authenticated && !identity.loginRequired && !!identity.ownerScope;
}

export function answerConflictRetry(command: IntakeCommand, latest: IntakeSnapshot | null | undefined): number | null {
  if (command.action !== "answer" || !command.questionId || !latest || latest.planId !== command.planId) return null;
  if (latest.coach.revision <= command.revision) return null;
  return latest.nextQuestion?.id === command.questionId ? latest.coach.revision : null;
}

/**
 * '최신 내용 불러오기'로 충돌을 정리한 입력 — 보관한 요청(pending)과 답변 수정 모드(editingId · refiningId)를 지워 서버의 지금 질문을 보이게 한다.
 * 질문마다 적어 둔 글(answers) · 메모 · 질문 글은 그대로 둔다(입력칸에 남긴 글은 지우지 않는다).
 * 예전엔 충돌 때 켠 답변 수정 모드가 남아, 다시 보내 저장된 뒤에도 '답변 수정 · 현재 질문으로'로 지난 질문을 계속 보였다.
 */
export function clearConflictDraft(draft: IntakeDraft): IntakeDraft {
  return { ...draft, pending: null, editingId: null, refiningId: null };
}

export function isIntakePayload(value: unknown): value is IntakePayload {
  if (!value || typeof value !== "object") return false;
  const data = value as IntakePayload;
  if (data.flowVersion !== 2 || typeof data.enabled !== "boolean") return false;
  if (data.plan === null) return true;
  const plan = data.plan;
  return !!plan && typeof plan.planId === "string" && Number.isInteger(plan.coach?.revision)
    && Array.isArray(plan.questions) && Array.isArray(plan.summary) && Array.isArray(plan.coach.fields)
    && !!plan.intake?.answers && Array.isArray(plan.intake.notes) && Array.isArray(plan.intake.candidates);
}

export function readIntakePayload(value: unknown): IntakePayload | null {
  if (!value || typeof value !== "object") return null;
  const normalized = { ...value, plan: (value as Partial<IntakePayload>).plan ?? null };
  return isIntakePayload(normalized) ? normalized : null;
}

export function previewIntakeAnswer(snapshot: IntakeSnapshot, command: IntakeCommand): IntakeSnapshot | null {
  if (!["answer", "resources"].includes(command.action) || command.revision !== snapshot.coach.revision) return null;
  const coach = structuredClone(snapshot.coach);
  const intake = { ...structuredClone(snapshot.intake), receipts: [] };
  const plan: ServerPlan = { id: snapshot.planId, title: snapshot.title, planType: snapshot.planType, createdAt: snapshot.updatedAt, updatedAt: snapshot.updatedAt, sections: {}, answers: {} };
  const before = intakeBusinessFingerprint(coach, plan.answers, intake);
  const beforeIdeas = ideaInputFingerprint(coach, intake);
  const at = snapshot.resourceAssessment?.asOf ?? snapshot.updatedAt;
  if (command.action === "resources") applyIntakeResources(plan, coach, intake, command, at);
  else applyIntakeAnswer(plan, coach, intake, command, at);
  finishIntakeMutation(coach, before, plan.answers, intake);
  if (beforeIdeas !== ideaInputFingerprint(coach, intake)) intake.ideaInputRevision = (intake.ideaInputRevision ?? 0) + 1;
  plan.title = coach.business.name;
  const changed = snapshot.hasDocuments && (coach.documentRevision ?? coach.revision) !== (snapshot.coach.documentRevision ?? snapshot.coach.revision);
  /* 화면에서 먼저 그리는 상태에는 계획서 본문이 없다 — 다시 쓸 항목 수는 서버 응답이 올 때까지 모른다 */
  return { ...intakeSnapshot(plan, coach, intake, at), hasDocuments: snapshot.hasDocuments, missingSections: snapshot.missingSections, documentStatus: changed ? "stale" : snapshot.documentStatus, rewriteCount: changed ? undefined : snapshot.rewriteCount };
}

export type IntakeNextStep = "design" | "prepare" | "open" | null;
/**
 * 계획서가 있는 사업에서 대화 칸 '계획서에 반영하기'의 모양(대표 결정 r42).
 * PC 작업실에서 오른쪽에 계획서 칸이 보이면 그 칸 위 파란 단추 하나만 — 대화 칸 링크는 숨긴다(none).
 * 계획서 칸이 안 보이면(PC 다른 탭 · 계획서 칸이 잠김) 대화 칸 옅은 링크(link), 휴대폰·태블릿·예전 화면은 큰 단추(button).
 * 반영 실패 안내 · [다시 시도]는 이 단추와 따로 대화 칸 알림에 있어 어느 모양이든 보인다.
 */
export function chatReflectStyle(pro: boolean, studioSide: string | null | undefined): "button" | "link" | "none" {
  return !pro ? "button" : studioSide === "plan" ? "none" : "link";
}

/**
 * 지금 해야 할 다음 단계 하나. 기본 질문 완료 → 사업안 만들기(방향 요약, 30~40초) → 사업안이 현재 입력 기준이면 계획서 만들기(전체 문서, 몇 분) → 계획서 열기.
 * 두 제작 버튼을 동시에 보여 주지 않는다. 답변을 고쳐 사업안이 옛 기준이 되면 다시 사업안 만들기로 돌아온다.
 */
export function intakeNextStep(snapshot: IntakeSnapshot, prepared = false): IntakeNextStep {
  if (!snapshot.coreComplete || !snapshot.coach.ready) return null;
  const design = snapshot.coach.design;
  const current = !!design && design.sourceRevision === (snapshot.coach.documentRevision ?? snapshot.coach.revision);
  if (!current) return "design";
  // 쓰지 않은 항목이 남아 있으면(예전 무료 체험으로 앞 2개만 있음, 작성 중 실패로 건너뜀) 이어서 작성하기로 돌아온다
  return prepared || snapshot.hasDocuments && snapshot.documentStatus !== "stale" && !snapshot.missingSections ? "open" : "prepare";
}

/** Offer one existing question without turning optional unknowns into required answers. */
export function nextRefinementQuestion(snapshot: IntakeSnapshot, reviewed: readonly string[] = []): IntakeQuestion | null {
  if (!snapshot.coreComplete) return null;
  if (!snapshot.coach.ready) return snapshot.questions.find(question => question.id === (snapshot.intake.mode === "exploring" ? "candidate" : "business")) ?? null;
  return snapshot.questions.find(question => {
    if (reviewed.includes(question.id)) return false;
    if (!question.fieldKey || question.id === "business") return false;
    const answer = snapshot.intake.answers[question.id];
    if (answer) return answer.status === "unknown";
    const field = snapshot.coach.fields.find(field => field.key === question.fieldKey);
    return !field || field.basis !== "user";
  }) ?? null;
}

/** A verbatim preview only; the full response remains available, without another AI call. */
export function chatTextPreview(text: string, limit = 220): string | null {
  if (text.length <= limit) return null;
  const paragraph = text.indexOf("\n");
  const sentences = [...text.slice(0, limit).matchAll(/[.!?。！？](?:\s|$)/g)];
  const sentenceEnd = sentences.at(-1);
  const end = paragraph > 0 && paragraph <= limit ? paragraph : sentenceEnd ? sentenceEnd.index! + 1 : limit;
  return `${text.slice(0, end).trimEnd()}…`;
}

export type JobProgressView = { percent: number; elapsedSeconds: number; expectedSeconds: number; limitSeconds: number; slow: boolean };
/**
 * AI 작업의 예상 진행률. 실제 신호는 접수·실행·완료뿐이므로 그 사이는 보통 걸리는 시간으로 추정한다.
 * 보통 시간에 80%쯤, 그 뒤로는 천천히 95%까지만 오르고 완료 응답이 와야 100%가 된다.
 */
export function jobProgress(status: "queued" | "running" | "complete" | "failed", elapsedMs: number, expectedMs: number, limitMs: number): JobProgressView {
  const elapsed = Math.max(0, elapsedMs), expected = Math.max(1000, expectedMs);
  const estimated = Math.round(100 * (1 - Math.exp(-1.6 * elapsed / expected)));
  const percent = status === "complete" ? 100 : status === "failed" ? 0 : Math.max(3, Math.min(95, estimated));
  return { percent, elapsedSeconds: Math.floor(elapsed / 1000), expectedSeconds: Math.round(expected / 1000), limitSeconds: Math.round(limitMs / 1000), slow: status !== "complete" && elapsed > expected * 1.6 };
}

export function needsPolling(snapshot: IntakeSnapshot | null) {
  if (!snapshot) return false;
  return ["queued", "running"].includes(snapshot.intake.job?.status ?? "");
}

export function candidateConflict(snapshot: IntakeSnapshot, candidate: IntakeCandidate) {
  const current = snapshot.coach.fields.find(field => field.key === candidate.fieldKey)?.value ?? null;
  const changed = current !== candidate.baseValue || candidate.baseFieldRevision !== undefined && intakeFieldRevision(snapshot.coach, snapshot.intake, candidate.fieldKey) !== candidate.baseFieldRevision;
  return { current, changed, requiresOverwrite: current !== candidate.value && (changed || current !== null) };
}

/** 첨부한 문서는 대화에 '[첨부 자료: 이름]' 머리표 + 본문으로 저장된다 — 서버가 받는 길이(8,000자)까지만 */
export const attachmentMessage = (name: string, text: string) => `[첨부 자료: ${name.replace(/[\]\n]/g, " ").trim().slice(0, 80) || "문서"}]\n${text.trim()}`.slice(0, 8000);
export const attachmentName = (text: string) => /^\[첨부 자료: ([^\]\n]{1,80})\]\n/.exec(text)?.[1] ?? null;

/** '모두 반영'으로 한 번에 넣는 후보 — 항목마다 첫 후보만, 이미 저장한 답을 바꿔야 하는 것은 하나씩 확인하게 남긴다 */
export function bulkCandidateIds(snapshot: IntakeSnapshot): string[] {
  const seen = new Set<string>();
  return snapshot.intake.candidates.filter(candidate => {
    if (candidate.status !== "pending" || seen.has(candidate.fieldKey) || candidateConflict(snapshot, candidate).requiresOverwrite) return false;
    seen.add(candidate.fieldKey); return true;
  }).map(candidate => candidate.id).slice(0, 24);
}

export function plainText(value: unknown): string {
  if (typeof value !== "string") return "";
  const text = value.trim();
  if (/^```(?:json)?/i.test(text)) return "";
  if (/^[\[{]/.test(text)) {
    try { const parsed: unknown = JSON.parse(text); if (parsed && typeof parsed === "object") return ""; }
    catch { /* Brackets in ordinary user prose are not JSON. */ }
  }
  return text;
}

export function readableFinancialSummary(snapshot: IntakeSnapshot) {
  const summary = plainText(snapshot.financialSummary);
  if (summary) return summary;
  const keys = ["budget", "price", "unitCost", "cost", "volume", "sales"];
  const rows = snapshot.coach.fields.filter(field => keys.includes(field.key) && plainText(field.value)).map(field => `${COACH_FIELD_LABELS[field.key]}: ${displayAmount(plainText(field.value))}${field.basis === "proposal" ? " (AI 제안)" : ""}`);
  return rows.length ? `${rows.join("\n")}\n미입력 금액은 0원으로 계산하지 않습니다.` : "아직 입력한 금액이 없습니다. 모르는 금액은 미정으로 남겨 둡니다.";
}

export function answerText(value: IntakeValue) {
  return Array.isArray(value) ? value.join(", ") : value == null ? "" : String(value);
}

/** Spec §3.3: completed months only ("지난달", "최근 N개월"), plus "올해" (to today) and "작년". Dates are Asia/Seoul. */
export const PERIOD_PRESETS = [
  { id: "last", label: "지난달", months: 1 },
  { id: "3m", label: "최근 3개월", months: 3 },
  { id: "6m", label: "최근 6개월", months: 6 },
  { id: "12m", label: "최근 12개월", months: 12 },
  { id: "year", label: "올해", months: 0 },
  { id: "lastYear", label: "작년", months: 0 },
] as const;
export type PeriodPresetId = (typeof PERIOD_PRESETS)[number]["id"];

export function formatIsoDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

/** Calendar date in Asia/Seoul for an instant, as [year, monthIndex, day]. */
export function seoulDate(instant: Date): [number, number, number] {
  const text = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(instant);
  const [year, month, day] = text.split("-").map(Number);
  return [year, month - 1, day];
}

const iso = (year: number, monthIndex: number, day: number) => `${year}-${String(monthIndex + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
const lastDayOf = (year: number, monthIndex: number) => new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();

/** "YYYY-MM-DD / YYYY-MM-DD" for a preset. Month presets cover whole completed months (ending the last day of the previous month). */
export function periodPresetRange(preset: PeriodPresetId, today = new Date()): string {
  const [year, month, day] = seoulDate(today);
  if (preset === "year") return `${iso(year, 0, 1)} / ${iso(year, month, day)}`;
  if (preset === "lastYear") return `${iso(year - 1, 0, 1)} / ${iso(year - 1, 11, 31)}`;
  const months = PERIOD_PRESETS.find(item => item.id === preset)?.months ?? 1;
  const end = new Date(Date.UTC(year, month, 0)); // last day of the previous month
  const start = new Date(Date.UTC(year, month - months, 1));
  return `${iso(start.getUTCFullYear(), start.getUTCMonth(), 1)} / ${iso(end.getUTCFullYear(), end.getUTCMonth(), lastDayOf(end.getUTCFullYear(), end.getUTCMonth()))}`;
}

/** Two ISO dates found in a stored period answer, for seeding the date pickers. */
export function periodDates(text: string): [string, string] | null {
  const [start, end] = text.match(/\d{4}-\d{2}-\d{2}/g) ?? [];
  return start && end ? [start, end] : null;
}

// ---- Select-first controls (spec §2): assembly, exclusivity, seeding, display ----

/** Draft storage key: the candidate question's free-text toggle sends questionId "business" but keeps its draft under "candidate". */
export function customCandidateDraftKey(questionId: string, custom?: boolean) {
  return custom && questionId === "business" ? "candidate" : questionId;
}

export type ChipQuestion = Pick<IntakeQuestion, "id" | "kind" | "options" | "unit">;
/** A group whose name starts with "filter:" narrows later chips but is never written into the answer. */
export const FILTER_GROUP_PREFIX = "filter:";
export const isFilterGroup = (group?: string) => !!group && group.startsWith(FILTER_GROUP_PREFIX);
/** Display titles for the lib's catalogue step keys (intake-options.ts CHIP_GROUPS); merged and single-purpose steps show no title. */
export const GROUP_TITLES: Record<string, string> = { [CHIP_GROUPS.channelCommon]: "", [CHIP_GROUPS.channelSector]: "", [CHIP_GROUPS.prefill]: "", [CHIP_GROUPS.people]: "누가", [CHIP_GROUPS.period]: "기간", [CHIP_GROUPS.unit]: "단위", [CHIP_GROUPS.metric]: "목표", [CHIP_GROUPS.amount]: "금액", [CHIP_GROUPS.priceBasis]: "가격 기준",
  // 세부 질문의 단계 이름 — 질문 힌트와 같은 말을 쓴다("완료 확인 기준도 함께 고를 수 있어요" → 완료 확인 기준). 빠지면 영어 키가 보였다(전수조사 2026-11-04); scripts/business-intake-ui.test.tsx 가 잡는다
  decision: "결정자", user: "실제 사용하는 담당자", deliverable: "결과물", acceptance: "완료 확인 기준", payment: "지급 방식", extra: "추가 요청 비용", cycle: "과금 주기", free: "무료 플랜",
  menu: "대표 메뉴", order: "주문 방식", window: "반품 기한", shipping: "배송비 부담", status: "확인 상태", type: "인증 종류", area: "서비스 범위", remote: "온라인·비대면",
  included: "포함되는 것", excluded: "제외되는 것", cancel: "취소 조건", noshow: "노쇼 처리", purpose: "용도", tenure: "공간 확보 상태", permit: "인허가 상태", damage: "파손 대응", range: "구간", schedule: "정기·비정기",
  format: "형식", usage: "사용처", term: "사용 기간", rights: "권리 조건",
};
/* 제목이 없는 묶음은 빈 줄 — 영어 키를 그대로 보여 주지 않는다 */
export const groupTitle = (group?: string) => group ? (GROUP_TITLES[group] ?? (group.startsWith(FILTER_GROUP_PREFIX) ? group.replace(FILTER_GROUP_PREFIX, "").trim() : "")) : "";

/** Catalogue groups that render as one step: channel/problem "common" + "sector" form a single 8-chip grid (spec §1.3). */
export const stepKey = (group?: string) => group === CHIP_GROUPS.channelSector ? CHIP_GROUPS.channelCommon : group;

/** Step groups in first-appearance order; ungrouped options form one unnamed step; aliased groups merge. */
export function optionGroups(options: IntakeQuestion["options"] = []): Array<{ name: string | undefined; options: NonNullable<IntakeQuestion["options"]> }> {
  const groups: Array<{ name: string | undefined; options: NonNullable<IntakeQuestion["options"]> }> = [];
  for (const option of options) {
    const found = groups.find(group => stepKey(group.name) === stepKey(option.group));
    if (found) found.options.push(option); else groups.push({ name: option.group, options: [option] });
  }
  return groups;
}

/** Selected-array encoding for a typed count inside a multi-step chip question ("#20" → 20). Spec: goal/capacity steps live in AnswerDraft.selected. */
export const COUNT_PREFIX = "#";
export const selectedCount = (selected: string[]): number | undefined => {
  const item = selected.find(value => value.startsWith(COUNT_PREFIX));
  const number = item === undefined ? NaN : Number.parseFloat(item.slice(COUNT_PREFIX.length));
  return Number.isFinite(number) && number >= 0 ? number : undefined;
};
export const withCount = (selected: string[], count: number | undefined) => [...selected.filter(value => !value.startsWith(COUNT_PREFIX)), ...(count === undefined ? [] : [`${COUNT_PREFIX}${count}`])];
const pickedLabel = (options: NonNullable<IntakeQuestion["options"]>, selected: string[], group: string) => options.find(option => option.group === group && selected.includes(option.value))?.label;
/** The goal "amount" step applies only to metrics written with "N원"; "N건" metrics take a count instead. */
export const metricNeedsAmount = (label?: string) => !!label && label.includes("N원");
export const metricNeedsCount = (label?: string) => !!label && label.includes("N건");

/** Whether step `index` is shown: sequential reveal, plus goal's amount step only for "N원" metrics. */
export function stepVisible(question: Pick<IntakeQuestion, "id" | "options">, groups: ReturnType<typeof optionGroups>, index: number, selected: string[]) {
  const group = groups[index];
  if (!group) return false;
  if (question.id === "goal" && group.name === CHIP_GROUPS.amount) return metricNeedsAmount(pickedLabel(question.options ?? [], selected, CHIP_GROUPS.metric));
  if (index === 0 || group.options.some(option => selected.includes(option.value))) return true;
  return groups.slice(0, index).every(previous => previous.options.some(option => selected.includes(option.value)));
}

/** A chip whose value starts with "skip:" records a deliberate step skip ("아직 모름·해당 없음") without adding text. */
export const SKIP_VALUE_PREFIX = "skip:";
export const isSkipOption = (option: { value: string }) => option.value.startsWith(SKIP_VALUE_PREFIX);

/** Sector for client-side ladders (amount ranges): the confirmed intake sector, else the rule-based reading of the business text, else general. */
/** 사장님이 적은 사업 설명(코치 필드 → 인테이크 답 순). 없으면 "" */
export function businessDescriptionText(snapshot: Pick<IntakeSnapshot, "intake" | "coach">): string {
  const field = snapshot.coach.fields.find(item => item.key === "business" && item.basis === "user")?.value;
  const answer = snapshot.intake.answers.business;
  return (field ?? (answer?.status === "answered" && typeof answer.value === "string" ? answer.value : "")).trim();
}

export function intakeChipSector(snapshot: Pick<IntakeSnapshot, "intake" | "coach">): ProposalSector {
  if (snapshot.intake.sector !== "general") return snapshot.intake.sector;
  const text = businessDescriptionText(snapshot);
  return text ? descriptionSector(text) : "general";
}

/** kind text + catalogue options = hybrid_text_chips (spec §2); business stays a prefill-only typing exception. */
export const isHybridQuestion = (question: Pick<IntakeQuestion, "id" | "kind" | "options">) => question.kind === "text" && question.id !== "business" && question.id !== "period" && !!question.options?.length;
export const isPrefillQuestion = (question: Pick<IntakeQuestion, "id" | "kind" | "options">) => question.kind === "text" && question.id === "business" && !!question.options?.length;

/** Picks allowed per step for a hybrid question (spec CHIP_LIMITS; detail ids match on their suffix). */
export function chipLimit(questionId: string) {
  // experience is a multi-pick set in the spec (§3.1) but absent from CHIP_LIMITS; keep a client fallback until the lib lists it.
  return CHIP_LIMITS[questionId] ?? CHIP_LIMITS[questionId.split(".").pop() ?? questionId] ?? (questionId === "experience" ? 3 : 1);
}

/**
 * Coach chat sends a hybrid chip answer on its own once nothing is left to pick: every visible step has a pick,
 * multi-pick steps are full (or hold an exclusive "없음" chip), and a required count step is filled.
 */
export function hybridComplete(question: Pick<IntakeQuestion, "id" | "kind" | "options">, selected: string[]): boolean {
  const groups = optionGroups(question.options);
  const limit = chipLimit(question.id);
  let steps = 0;
  for (const [index, group] of groups.entries()) {
    if (isFilterGroup(group.name)) continue;
    if (!stepVisible(question, groups, index, selected)) continue;
    const picks = group.options.filter(option => selected.includes(option.value));
    if (!picks.length) return false;
    if (limit > 1 && picks.length < limit && !picks.some(option => isExclusiveOption(option.label))) return false;
    steps++;
  }
  if (!steps) return false;
  const picked = (group: string) => (question.options ?? []).find(option => option.group === group && selected.includes(option.value))?.label;
  const needsCount = question.id === "capacity" || question.id === "goal" && metricNeedsCount(picked(CHIP_GROUPS.metric));
  return !needsCount || selectedCount(selected) !== undefined;
}

/**
 * "None" chips ("규정 없음", "별도 피드백 없음", "숙박 아님", "아직 모름·해당 없음") clear the rest of their step and are
 * cleared by any other pick (client-only rule, spec §7). Problem statements that merely end in 없음 ("…배송이 없음",
 * "…곳이 없음"), notes in parentheses ("디지털 상품(배송 없음)") and labelled list items ("제외: 보증·AS 없음") stay
 * ordinary chips, so they can be picked together with others.
 */
export const isExclusiveOption = (label: string) => {
  if (label.startsWith(SKIP_VALUE_PREFIX) || /해당\s*없음|모름/.test(label)) return true;
  if (/^[^:]+:/.test(label)) return false;
  const core = label.replace(/\([^)]*\)/g, "").trim();
  const match = core.match(/^(.*?)\s*(?:없음|아님)$/);
  if (!match) return false;
  const words = match[1].split(/\s+/).filter(Boolean);
  // Two words at most, and no subject/object particle right before 없음 — a short "no X" answer, not a sentence.
  return words.length <= 2 && !/[이가을를은는도]$/.test(words.at(-1) ?? "");
};
export const hasExclusiveOptions = (question: Pick<IntakeQuestion, "options">) => !!question.options?.some(option => isExclusiveOption(option.label));

/** Toggle one chip inside its step, applying exclusivity and the per-step limit (limit 1 replaces). */
/** 여러 개 고르는(multi) 질문 중 개수 한도가 질문 글에 적힌 것 — '시작 조건 (최대 4개)'인데 5개까지 골라졌다(점검 2026-11-16) */
const MULTI_PICK_LIMITS: Record<string, number> = { conditions: 4 };
export function toggleChip(question: ChipQuestion, selected: string[], value: string, limit = question.kind === "multi" ? MULTI_PICK_LIMITS[question.id] ?? Number.POSITIVE_INFINITY : chipLimit(question.id)): string[] {
  const options = question.options ?? [];
  const option = options.find(item => item.value === value);
  if (!option) return selected;
  if (selected.includes(value)) return selected.filter(item => item !== value);
  const sameStep = (item: string) => { const candidate = options.find(entry => entry.value === item); return !!candidate && stepKey(candidate.group) === stepKey(option.group); };
  let next = selected.filter(item => !sameStep(item) || !isExclusiveOption(options.find(candidate => candidate.value === item)!.label) && !isExclusiveOption(option.label));
  const inStep = next.filter(sameStep);
  const stepLimit = isFilterGroup(option.group) ? 1 : limit;
  if (inStep.length >= stepLimit) next = stepLimit === 1 ? next.filter(item => !sameStep(item)) : next;
  if (next.filter(sameStep).length >= stepLimit) return next;
  return [...next, value];
}

/** Text pieces of a stored hybrid answer that are not chip labels (free supplements). */
export function unmatchedPieces(question: Pick<IntakeQuestion, "id" | "options">, text: string): string[] {
  const labels = new Set((question.options ?? []).map(option => option.label));
  return splitAssembledAnswer(text).flat().filter(piece => !labels.has(piece) && composedSelection(question, [piece]).length === 0);
}

/** Assembled answer text: step picks in catalogue order joined by " / ", picks inside a step by ", ", free supplements last. Filter steps are omitted. */
export function assembleHybridText(question: Pick<IntakeQuestion, "id" | "options">, selected: string[], extra: string[] = []): string {
  const options = question.options ?? [];
  if (question.id === "capacity") {
    // '대표자 혼자 / 하루 20건': people step, then period + count + unit as one piece (count optional).
    const people = options.filter(option => option.group === CHIP_GROUPS.people && selected.includes(option.value)).map(option => option.label);
    const period = pickedLabel(options, selected, CHIP_GROUPS.period), unit = pickedLabel(options, selected, CHIP_GROUPS.unit), count = selectedCount(selected);
    const volume = count !== undefined ? `${period ? `${period} ` : ""}${count.toLocaleString("ko-KR")}${unit ?? ""}` : period ?? "";
    return assembleAnswer([people, [volume], extra]);
  }
  if (question.id === "goal") {
    // '6개월 안에 월 매출 300만원': the metric is required; "기간 미정" saves the metric alone; N원 / N건 are filled from the amount step or the count.
    const period = pickedLabel(options, selected, CHIP_GROUPS.period), metric = pickedLabel(options, selected, CHIP_GROUPS.metric);
    if (!metric) return assembleAnswer([extra]);
    const amount = pickedLabel(options, selected, CHIP_GROUPS.amount), count = selectedCount(selected);
    const filled = metric.replace("N원", amount ?? "N원").replace("N건", count === undefined ? "N건" : `${count.toLocaleString("ko-KR")}건`);
    return assembleAnswer([[`${period && period !== "기간 미정" ? `${period} ` : ""}${filled}`], extra]);
  }
  const steps = optionGroups(options).filter(group => !isFilterGroup(group.name)).map(group => group.options.filter(option => selected.includes(option.value) && !isSkipOption(option)).map(option => option.label));
  return assembleAnswer([...steps, extra]);
}

/** Selected values that only belong to filter steps (never saved on their own). */
export function onlyFilterSelected(question: Pick<IntakeQuestion, "options">, selected: string[]) {
  const options = question.options ?? [];
  const picked = options.filter(option => selected.includes(option.value));
  return picked.length > 0 && picked.every(option => isFilterGroup(option.group));
}

export function incompleteChoiceText(question: IntakeQuestion | null, draft: AnswerDraft) {
  return !!question && question.kind === "text" && !!question.options?.length && (unfinishedAnswerText(draft.text) || onlyFilterSelected(question, draft.selected));
}

/** Text that must not be saved as an answer: a "○○" placeholder left in a sentence chip, or a dangling separator. */
export function unfinishedAnswerText(text: string) {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (/○○|〇〇|◯◯/.test(trimmed)) return true;
  if (/N원|N건/.test(trimmed)) return true; // goal metric placeholder not yet filled
  // Trailing " / ", ", ", " — " or ":" means a step or a supplement was started but not filled.
  return [STEP_SEPARATOR.trim(), LIST_SEPARATOR.trim(), "—", "–", ":"].some(separator => trimmed.endsWith(separator));
}

/*
 * 판매 가격에 0원을 적었는지 — 보내기 전에 한 번만 묻는다(실수로 0을 적어도 그대로 저장돼 계산이 모두 0이 됐다, 점검 2026-10-22).
 * 무료로 주는 상품도 있어 막지는 않는다. 서버(validatedAnswer)와 같은 규칙으로 읽는다: 질문 기간 말을 떼고 원 단위로.
 */
export function zeroPriceAnswer(question: Pick<IntakeQuestion, "fieldKey" | "unit" | "period"> | null | undefined, value: IntakeValue): boolean {
  if (!question || question.fieldKey !== "price" || question.unit !== "원" || value === null) return false;
  if (typeof value === "number") return value === 0;
  return typeof value === "string" && coachAmount(stripAnswerPeriod(value.trim(), question.period)) === 0;
}

/*
 * 보내기 전에 한 번 더 물을 금액 확인 문장 — 판매 가격 0원, 그리고 현실 범위 밖 금액(생활비 3,000원 등, amountCheckPrompt).
 * [맞아요]면 confirmed로 그대로 저장한다. 서버도 같은 규칙으로 확인 없는 답을 멈춘다(intake-core assertAmountConfirmed).
 */
export const ZERO_PRICE_PROMPT = "판매 가격이 0원이 맞나요? 무료로 주는 상품이면 그대로 둘게요.";
export function answerCheckPrompt(question: Pick<IntakeQuestion, "fieldKey" | "unit" | "period" | "kind"> | null | undefined, value: IntakeValue): string | null {
  return zeroPriceAnswer(question, value) ? ZERO_PRICE_PROMPT : amountCheckPrompt(question, value);
}

/** Number text for a stepper/keypad: JS number, "10시간", "12,000원" or "120만원" → digits; prose stays undefined. */
export function numericAnswer(question: Pick<IntakeQuestion, "unit">, value: IntakeValue): number | undefined {
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value !== "string") return undefined;
  const raw = value.replace(/\s/g, "");
  if (question.unit === "원") return coachAmount(raw);
  const match = raw.replace(/,/g, "").match(new RegExp(`^(\\d+(?:\\.\\d+)?)(?:${question.unit ?? ""})?$`));
  return match ? Number.parseFloat(match[1]) : undefined;
}

/** Draft restored for editing (spec §6 Phase 2 seed rules). */
export function seedAnswerDraft(question: IntakeQuestion, value: IntakeValue, candidateIdeas: IntakeSnapshot["candidateIdeas"] = []): AnswerDraft {
  const base: AnswerDraft = { text: "", selected: [], custom: false, label: question.label };
  if (value === null) return base;
  if (question.id === "period") return { ...base, text: answerText(value) };
  if (question.id === "candidate") {
    const id = String(value);
    return candidateIdeas.some(idea => idea.id === id) ? { ...base, selected: [id] } : { ...base, hint: id };
  }
  if (question.kind === "single" || question.kind === "multi") {
    const values = Array.isArray(value) ? value : [String(value)];
    const known = values.filter(item => question.options?.some(option => option.value === item || option.label === item)).map(item => question.options!.find(option => option.value === item || option.label === item)!.value);
    const unknown = values.filter(item => !question.options?.some(option => option.value === item || option.label === item));
    return { ...base, selected: [...new Set(known)], text: unknown.join(LIST_SEPARATOR) };
  }
  if (question.kind === "number") {
    const number = numericAnswer(question, value);
    // 금액은 '650만원'처럼 읽기 쉽게 채운다 — '6500000'으로 채우면 뒤에 이어 적어 '65000005000만원'이 되기 쉬웠다(2026-11-16 점검)
    return number === undefined ? { ...base, hint: answerText(value) } : { ...base, text: question.unit === "원" ? wonLabel(number) : String(number) };
  }
  const text = answerText(value);
  if (question.options?.length) {
    const pieces = splitAssembledAnswer(text).flat();
    const selected = pieces.flatMap(piece => { const option = question.options!.find(item => item.label === piece); return option ? [option.value] : []; });
    return { ...base, text, selected: [...new Set([...selected, ...composedSelection(question, pieces)])] };
  }
  return { ...base, text };
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** Reverse the capacity / goal compositions ("하루 20건", "6개월 안에 월 매출 300만원") back into step values and a count. */
function composedSelection(question: Pick<IntakeQuestion, "id" | "options">, pieces: string[]): string[] {
  const options = question.options ?? [];
  const inGroup = (group: string) => options.filter(option => option.group === group);
  if (question.id === "capacity") {
    for (const piece of pieces) {
      const period = inGroup(CHIP_GROUPS.period).find(option => piece.startsWith(option.label));
      const rest = period ? piece.slice(period.label.length).trim() : piece;
      const match = rest.replace(/,/g, "").match(/^(\d+)(.*)$/);
      const unit = match ? inGroup(CHIP_GROUPS.unit).find(option => option.label === match[2].trim()) : undefined;
      if (match && unit) return [...(period ? [period.value] : []), unit.value, `${COUNT_PREFIX}${match[1]}`];
    }
    return [];
  }
  if (question.id === "goal") {
    for (const piece of pieces) {
      const period = inGroup(CHIP_GROUPS.period).find(option => option.label !== "기간 미정" && piece.startsWith(option.label));
      const rest = period ? piece.slice(period.label.length).trim() : piece;
      for (const metric of inGroup(CHIP_GROUPS.metric)) {
        const pattern = new RegExp(`^${escapeRegExp(metric.label).replace("N원", "(.+?원)").replace("N건", "(\\d[\\d,]*|N)건")}$`);
        const match = rest.match(pattern);
        if (!match) continue;
        const amount = metricNeedsAmount(metric.label) ? inGroup(CHIP_GROUPS.amount).find(option => option.label === match[1]) : undefined;
        /* 수를 아직 안 고른 중간 글('월 주문·계약 N건')도 보기로 알아본다 — 예전엔 덧붙인 글로 잘못 읽어 입력창에 겹쳐 붙고 보내기가 막혔다 */
        const count = metricNeedsCount(metric.label) && match[1] && match[1] !== "N" ? [`${COUNT_PREFIX}${match[1].replace(/,/g, "")}`] : [];
        return [...(period ? [period.value] : []), metric.value, ...(amount ? [amount.value] : []), ...count];
      }
    }
  }
  return [];
}

/**
 * 실적 기간 표시 — 저장은 '2026-07-01 / 2026-09-30'이지만 화면에는 '2026년 7월~9월'처럼 보인다.
 * 달의 첫날부터 마지막 날까지면 달로, 아니면 날짜로 쓴다. 형식이 다르면 그대로 둔다.
 */
export function periodDisplay(value: string): string {
  const dates = periodDates(value);
  if (!dates) return value;
  const [[sy, sm, sd], [ey, em, ed]] = dates.map(date => date.split("-").map(Number));
  const lastDay = new Date(Date.UTC(ey, em, 0)).getUTCDate();
  if (sd === 1 && ed === lastDay) {
    if (sy === ey && sm === em) return `${sy}년 ${sm}월`;
    return sy === ey ? `${sy}년 ${sm}월~${em}월` : `${sy}년 ${sm}월~${ey}년 ${em}월`;
  }
  return sy === ey ? `${sy}년 ${sm}월 ${sd}일~${em}월 ${ed}일` : `${sy}년 ${sm}월 ${sd}일~${ey}년 ${em}월 ${ed}일`;
}

/** Display formatting for stored amounts: "3000000원" / "300만원" → "3,000,000원"; anything unparsable stays as written. */
export function displayAmount(value: string) {
  const amount = coachAmount(value);
  return amount === undefined ? value : formatWon(amount);
}

/** Summary value for a question: candidate title, amounts formatted, numbers with unit and period ("30건 / 시간"), choices as labels. */
export function summaryAnswerText(question: Pick<IntakeQuestion, "id" | "kind" | "options" | "unit" | "period">, value: IntakeValue, candidateIdeas: IntakeSnapshot["candidateIdeas"] = []): string {
  if (value === null) return "";
  if (question.id === "period" && typeof value === "string") return periodDisplay(value);
  if (question.id === "candidate") return candidateIdeas.find(idea => idea.id === value)?.title ?? String(value);
  if (question.kind === "number") {
    const number = numericAnswer(question, value);
    if (number === undefined) return answerText(value);
    const amount = question.unit === "원" ? formatWon(number) : `${number.toLocaleString("ko-KR")}${question.unit ?? ""}`;
    return question.period ? `${amount} / ${question.period}` : amount;
  }
  if (question.unit === "원" && typeof value === "string") return displayAmount(value);
  const label = (item: string) => question.options?.find(option => option.value === item)?.label ?? item;
  return Array.isArray(value) ? value.map(label).join(LIST_SEPARATOR) : label(String(value));
}

/**
 * 질문 글 끝의 '(최대 2개)'가 줄 끝에서 '(최대' / '2개)'로 갈라졌다(r37 글 점검) — 보여 줄 때만 앞 낱말과 붙는 공백(U+00A0)으로 묶는다.
 * 질문 글 자체(AI 에 넘기는 글 · 저장 글)는 바꾸지 않는다.
 */
export function questionPromptText(prompt: string): string {
  return prompt.replace(/ \((최대) (\d+개)\)/g, "\u00a0($1\u00a0$2)");
}
