import { reusedNote } from "./reply-style";
import type { ToolDefinition, ToolTurnResult, TurnBlock, TurnMessage } from "../llm/tool-turn";
import { maskPii } from "./pii";
import { TALK_MESSAGES, type TalkEndReason, type TalkEvent, type TalkHistoryTurn } from "./protocol";
import { talkFailLine } from "./fail-table";
import { readyTools, TALK_THINKING, type TalkTool, type TalkToolContext } from "./tools";
import { TALK_LIMITS } from "./config";
import { clipHistoryText } from "./history-text";
import { bubbleParts, talkStreamText, TALK_RETRYABLE, TALK_RETRYING, TALK_TYPING } from "./stream-events";
import { WEB_SEARCH_ACTIVITY } from "./builtin/web-search";
import { isNoReply } from "./no-reply";
import { hasNotice, toolAnswered } from "./notice-line";
import { breakTagsToLines, customerText, dropSavedBusinessTie, dropUnaskedSelfConduct } from "./customer-words";
import { businessLineIn, businessLineTail, otherBusiness, savedAsideIn } from "./business-line";
import { preOpeningIn, preOpeningTail } from "../facts/policy-funds";
import { signPromise, signPromiseKept } from "../integrations/sign-follow";
import { openingAbout, openingText } from "./biz-opening";
import { hasLightQuestions } from "./light-questions";
import { NEXT_SAY_TOOL, NEXT_SAY_TOOL_NAME, NO_ANSWER_NOTE, nextSayFor } from "./next-say";
import { fillNextSay, needsFill, type NextSayFill } from "./next-say-fill";
import type { TalkCard } from "./protocol";
import { draftTurn } from "./common-base";
import { dropRepeatedSentences } from "./repeat-blocks";
import { cardSaidWhere } from "./card-said-where";
import { listTitleSeparator, numberedItemsOnOwnLines } from "./list-items";

/** 도구 앞 말과 뒤 말 사이 — 걸음이 바뀌어도(우리 도구) 같은 걸음 안 서버 도구(웹 검색)여도 같은 빈 줄 하나. 규칙 시험: scripts/rule-tool-text-gap.test.ts */
export const TOOL_TEXT_GAP = "\n\n";
/** 서버 도구가 도는 동안의 상태 한 줄 — 내장 웹 검색과 같은 실측 이름 */
const SERVER_TOOL_ACTIVITY: Record<string, string> = { web_search: WEB_SEARCH_ACTIVITY };

/*
 * 자율 채팅의 엔진 — 손님 말 하나에 대해 "Claude 에게 (지침 · 도구 · 대화)를 주고 → 도구를 부르면 실행해 결과를 다시 주고 → 말로 끝날 때까지"를 돈다.
 * AI 호출(model)과 도구가 닿는 저장소(context)를 넘겨받으므로 시험은 가짜 AI 대본으로 전부 돈다(실제 AI 0원).
 * 안전장치(scripts/talk-engine.test.ts):
 *   걸음 상한   한 번의 손님 말에 model 을 maxSteps 번까지만 부른다. 닿으면 정직하게 멈춘다고 말하고 끝낸다
 *   도구        표에 없는 도구 · 자리만 있는 도구 · 읽지 못한 입력은 실행하지 않고 오류 결과로 답한다. 거절 · 잘림으로 끝난 걸음의 도구도 실행하지 않는다
 *   차례 끝     보기 칩(ends)을 부르면 결과를 다시 주려고 AI 를 한 번 더 부르지 않는다. 일 시작(start_work)은 시작됐을 때 차례가 끝난다 — 뒤에 덧말 · 설정 질문 걸음이 없다(scripts/talk-flow.test.ts)
 *   활동 한 줄   AI 를 부르기 전에 activity(thinking), 도구를 실행하기 직전에 activity(tool, 그 도구 표 줄의 쉬운 한국어)가 먼저 나간다. done 뒤에는 나가지 않는다
 *   말 먼저     차례가 끝났는데 보인 말이 없으면 도구가 한 일에서 한 줄을 조립해 보인다(여기서는 AI 를 더 부르지 않는다 — 그 줄이 저장 알림 줄뿐이면 닫기 전에 정해진 횟수만 더 불러 답을 받는다 · lib/talk/notice-line.ts). 보기 칩은 카드와 겹치지 않고, 같은 보기를 잇달아 내지 않는다
 *   차례 끝 보장 손님이 원한 차례에 그 카드가 없으면 도구의 settle 이 코드로 낸다 · 답이 화면에 없는 카드를 가리키면 그 문장을 뺀다(계획서 카드 — scripts/rule-plan-card-this-turn.test.ts)
 *   카드 자리   이 차례에 낸 카드가 글 아래인데 '위에 · 이미 띄운 카드' · 낸 카드가 없는데 '새로 띄웠어요'면 확정 답에서 고친다(모든 카드 — lib/talk/card-said-where.ts · scripts/rule-card-said-where.test.ts)
 *   흐름 사건   AI 글 첫 조각 앞 typing · 도구를 쓴 뒤 toolUsed · 글 조각 seg(걸음 번호) · 끝에 확정 답(assistant + parts) · 글이 나오다 끊기면 system 끊김.
 *               retry 를 켜면 다시 해 볼 만한 실패만 걸음마다 한 번 다시 부르고, 그 걸음에 나간 글은 먼저 거둔다(lib/talk/stream-events.ts · scripts/talk-stream.test.ts)
 *   글 쓰는 도구 도구 결과가 narrated 면 그 차례의 글은 도구(코드)가 모두 쓴 것 — AI 가 앞서 쓴 글은 거둔다(retract · 가격 찾기 lib/providers/tools.ts)
 *   다음 말     AI 는 답 글과 같은 응답에서 suggest_next 로 다음 말 2~3개를 낸다 — 그 도구만 부른 걸음은 결과를 다시 주지 않고 닫는다(AI 추가 호출 없음).
 *               붙일지는 차례 끝에 코드가 판정해 next 사건으로 낸다(손님 대화 차례 · 첫마디 · 결과 차례 · 예약 실행 — 사장님 2026-12-12 결정 · deps.nextSay · lib/talk/next-say.ts nextSayFor · scripts/rule-next-say.test.ts)
 *               붙여야 하는데 값이 없거나 모자라면 확정 답을 낸 뒤 채우기 호출 한 번(deps.fill — 가장 싼 모델 · 도구 강제 · 짧은 시간 제한). 그때 next 는 assistant 와 done 사이에 나간다
 *   대화 기록   손님 기기에서 온 글만 쓴다(도구 부름 · 생각 블록은 걸음 사이에만 그대로 돌려주고 손님 말을 넘어 남기지 않는다). 개인 식별 정보 모양은 가려 보낸다
 */
export type TalkModel = (request: { system: string; tools: ToolDefinition[]; messages: TurnMessage[]; onText(chunk: string): void; /** Anthropic 서버 도구(웹 검색 — lib/talk/web-search-server.ts) */ serverTools?: Array<Record<string, unknown>>; onServerTool?(name: string): void; /** 도구를 못 부르게 하고 글만 쓰게 부른다(답 없는 차례의 마지막 다시 부르기 — 운영은 tool_choice none) */ textOnly?: boolean }) => Promise<ToolTurnResult>;
/** fallback: AI 가 아무 말도 하지 않고 끝났을 때 대화에 나갈 한 줄(결과 차례 — lib/talk/report.ts). 말했으면 붙이지 않는다 */
/** AI 먼저 말 앞에 두는 손님 자리 — 앱 화면에서 대화를 연 것(손님이 한 말이 아니다) */
export const TALK_OPENED_BY_APP = "(앱 화면에서 대화를 열었어요)";
export type TalkTurnInput = { message: string; history: TalkHistoryTurn[]; state: string; fallback?: string; /** 차례 끝에 한 번 — 나간 글 · 낸 카드 수를 보고 덧붙일 줄을 돌려준다(없으면 빈 글) */ ensure?: (said: string, cards: number) => string; /** 이번 말에 붙인 사진 · 파일 블록(lib/talk/attach.ts attachmentBlocks) — 손님 말 앞에 놓인다 */ attachments?: TurnBlock[]; /** AI 글을 흘려보내지 않고 걸음마다 모았다가 이것을 거친 글만 한 번에 낸다(결과 차례의 숫자 대조 — lib/talk/result-cards.ts groundedSaid). 거른 글이 비면 아무것도 내지 않는다 */ guard?: (text: string) => string };
export type TalkTurnDeps = { /** 다음 말 제안(suggest_next)을 AI 에게 주고 차례 끝에 판정한다 — 대화 API(손님 차례 · 결과 차례)와 예약 실행이 켠다(사장님 2026-12-12 결정 — 첫마디 · 결과 차례에도 다음 말 칩) */ nextSay?: boolean; /** 다음 말 채우기 — nextSay 가 켜진 차례에서 값이 없거나 모자라면(missing · bad) 확정 답 뒤 가장 싼 모델로 한 번(data/talk/next-say.json fill · lib/talk/next-say-fill.ts). 없으면 채우지 않는다 */ fill?: NextSayFill; model: TalkModel; system: string; tools: readonly TalkTool[]; context: TalkToolContext; maxSteps: number; /** AI 호출 다시 시도(TALK_MODEL_RETRY — 기본 꺼짐) */ retry?: boolean; /** Anthropic 서버 도구(TALK_WEB_SEARCH_ENABLED — 기본 꺼짐) */ serverTools?: Array<Record<string, unknown>> };
export type TalkTurnResult = { reason: TalkEndReason; steps: number; toolCalls: string[] };

/** 지난 대화를 AI 에게 줄 모양으로 — 글만, 길이 제한, 손님 말로 시작, 개인 식별 정보 모양은 가린다 */
/*
 * 바로 앞 AI 차례가 코드가 쓴 고정 질문일 때 손님 말 블록에 붙는 한 줄 — 지난 차례는 지우지 않고(손님 답이면 그대로 이어 가야 한다) '할 일 아님'만 밝힌다.
 * 2026-12-10 점검 7차 1: 서명 고정 질문(도구의 before — lib/integrations/document-asks.ts) 뒤 새 주제 "동네에 작은 꽃집을 열고 싶어요"에
 *   AI 가 "방금 근로계약서 얘기를 하던 중이라 … 알바생 서명 건도 이어서 진행할까요, 아니면 꽃집 준비가 먼저인가요?" — 기록에는 AI 가 한 말처럼 남아 풀어야 할 열린 일로 읽혔다.
 * 어느 도구가 쓴 글인지는 그 도구의 wrote 가 가린다. 규칙 시험: scripts/rule-topic-switch-clean.test.ts
 */
export const CODE_ASK_NOTE = "[지난 차례] Your last message above was written by the service, not by you: fixed questions it asks before it can do that job. It is background only, not an open task. If the founder's latest message answers those questions, carry on with that job. Otherwise answer the latest message on its own: do not mention those questions, that job or its topic, and never ask which to do first.";

/*
 * 바로 앞 AI 답이 다른 사업에 대한 가벼운 질문(첫마디 답 — 되짚기 + 번호 질문)이고 이번 손님 말이 그와 다른 사업을 말할 때 손님 말 블록에 붙는 배경 한 줄.
 * 2026-12-11 손님 대화 점검 31차: 꽃집 첫마디(질문 둘) 다음 '중고 명품 가방을 온라인으로 팔아보려고요'의 답이 가방은 한 번도 말하지 않고
 *   "꽃집을 열고 싶다는 말씀을 새 사업으로 이해했어요. … 지금은 비워 둘게요." — 답하지 않은 앞 질문 · 앞 사업에 매여 이번 말을 그 질문의 답처럼 다뤘다.
 * 다른 사업인지는 코드가 둘 다 종류를 알고 겹치지 않을 때만(lib/talk/business-line.ts otherBusiness) — 앞 질문에 답한 말('주로 온라인으로 팔고 싶어요')에는 붙지 않는다.
 * 메모 뒤에 앞 사업 되짚기 · 이번 말을 그대로 싣는다(어느 사업 이야기인지 이름으로). 규칙 시험: scripts/rule-reply-answers-latest.test.ts
 */
export const OTHER_BUSINESS_ASK_NOTE = "[지난 차례] Your last message above asked light questions about a different business than the one in the founder's latest message. They did not answer them: they named another business, so those questions are dropped. Do not mention those questions or that earlier business, do not ask which to do first, and do not treat the latest message as an answer to them. Answer the latest message on its own, for the business it names - if it only states the wish to start that business, it is their first line about it.";
/** 그 메모 한 블록(붙지 않으면 빈 글) — 앞 답(last) · 이번 손님 말(said) */
function otherBusinessAsk(last: string, said: string): string {
  const about = openingAbout(last);
  if (!about || !said.trim() || !otherBusiness(said, about)) return "";
  return `${OTHER_BUSINESS_ASK_NOTE}\nEarlier business you asked about: "${maskPii(about)}"\nTheir latest message: "${said}"`;
}

export function talkMessages(input: TalkTurnInput, tools: readonly Pick<TalkTool, "wrote">[] = []): TurnMessage[] {
  const turns = input.history.filter((turn) => (turn.role === "user" || turn.role === "assistant") && typeof turn.text === "string" && turn.text.trim()).slice(-TALK_LIMITS.historyTurns);
  // AI 가 먼저 한 말로 시작하면(예: 프로필 ⋮ → 고치기의 먼저 말 — 지금 예약 설정) 버리지 않고 앞에 손님 자리 한 줄을 둔다(모델은 손님 말로 시작해야 한다)
  if (turns.length && turns[0].role !== "user") turns.unshift({ role: "user", text: TALK_OPENED_BY_APP });
  const past: TurnMessage[] = turns.map((turn) => ({ role: turn.role, content: maskPii(clipHistoryText(turn.text.trim())) }));
  // 바로 앞 AI 차례가 코드가 쓴 고정 질문이면 '배경, 할 일 아님' 한 줄(사업 상태 블록 앞)
  const last = turns.at(-1);
  const codeAsk = last?.role === "assistant" && tools.some((tool) => tool.wrote?.(last.text) === true);
  // 사업 상태(서버가 만든 자료)는 손님 말 앞 블록에 — 지침(캐시)에는 넣지 않는다
  // 첨부(그림 · 문서)는 맨 앞, 사업 상태 · 손님 말은 그 뒤 글 블록 — 캐시 꼬리는 글 블록에 걸린다. 첨부만 보낸 말이면 손님 말 블록이 없다
  const said = maskPii(input.message);
  // 바로 앞 답이 다른 사업의 가벼운 질문이고 이번 말이 다른 사업이면 '앞 질문은 버림' 한 줄(사업 상태 블록 앞 · 손님 말은 늘 마지막 글)
  const otherAsk = !codeAsk && last?.role === "assistant" ? otherBusinessAsk(last.text, said) : "";
  return [...past, { role: "user", content: [...(input.attachments ?? []), ...(codeAsk ? [{ type: "text" as const, text: CODE_ASK_NOTE }] : []), ...(otherAsk ? [{ type: "text" as const, text: otherAsk }] : []), { type: "text", text: input.state }, ...(said.trim() ? [{ type: "text", text: said }] : [])] }];
}

/** 상태 덩어리에 돌고 있는 일 · 기다리는 승인 요청이 있는가(lib/talk/stop.ts runningWorkState · lib/talk/tools.ts 승인 요청 줄 — 없으면 '[대기 중인 승인 요청] 없어요') */
const workOnScreen = (state: string): boolean => state.includes("[돌고 있는 일]") || (state.includes("[대기 중인 승인 요청]") && !state.includes("[대기 중인 승인 요청] 없어요"));

export async function runTalkTurn(input: TalkTurnInput, deps: TalkTurnDeps): Promise<TalkTurnResult> {
  const { context } = deps, turn = (context.turn = { say: input.fallback ? [input.fallback] : [], question: "", cards: 0, tail: [] as string[], reused: [] as string[], message: input.message, owed: undefined as (() => string) | undefined, opening: false as boolean | undefined });
  // 카드를 냈는지 센다(보기 칩이 카드와 겹치지 않게) — 도구는 context.emit 으로 낸다
  const send = context.emit, said = talkStreamText();
  let final = "", toolUsed = false, signCard = false;
  // 다음 말 판정 재료 — 이 차례에 나온 카드 · 보기 칩, AI 가 준 제안 값(그 값을 준 걸음)과 AI 글이 마지막으로 나간 걸음, 코드가 쓴 고정 질문으로 닫았는가
  const shownCards: TalkCard[] = [];
  let choiceShown = false, nextRaw: unknown = undefined, nextStep = 0, textStep = 0, fixedAsk = false;
  // 지금 화면에 흘러나가 있는 글 덩어리(seg) — 보인 것이 없는 차례를 닫을 때 한 번에 거둔다(talkStreamText 와 같은 셈: retract 는 그 덩어리부터 뒤를 모두 거둔다)
  const liveSegs = new Set<number>();
  /** 마지막으로 AI 글이 나간 걸음의 글(서버 도구가 돌면 그 뒤의 글) — 손님이 복사해 보내는 글이면 그 안의 되풀이는 그대로 둔다 */
  let lastSaid = "";
  /** 일부러 조용히 닫는 차례 — 그 걸음의 도구가 모두 silent 를 돌려주고 차례를 끝냈다(같은 일이 돌고 있음 · 말없이 줄만 세움 — lib/talk/no-reply.ts) */
  let quietClose = false;
  const emit = (context.emit = (event) => { if (event.type === "card") shownCards.push(event.card); if (event.type === "choices") choiceShown = true; if (event.type === "card") { turn.cards += 1; const card = event.card as { kind?: unknown; mode?: unknown }; if (card.kind === "outbound" && card.mode === "sign") signCard = true; } if (event.type === "text" && typeof event.seg === "number") liveSegs.add(event.seg); if (event.type === "retract") for (const seg of [...liveSegs]) if (seg >= event.seg) liveSegs.delete(seg); final = said.apply(final, event); send(event.type === "activity" && toolUsed ? { ...event, toolUsed: true } : event); });
  /** 흘러나간 글을 모두 거둔다 — 손님에게 보일 것이 없는 글(자리표시 · 거를 글 · 빈칸)만 나간 차례 */
  const retractAll = () => { if (liveSegs.size) emit({ type: "retract", seg: Math.min(...liveSegs) }); };
  // 끝 — 다 말했으면 확정 답(글 + 말풍선 자르는 위치), 글이 나오다 끊겼으면 끊김 사건. 그 뒤 done
  const close = async (reason: TalkEndReason, steps: number): Promise<TalkTurnResult> => {
    // 할 말 없는 차례 — '(답장 없음)' 같은 자리표시 글 · 공백뿐이면 확정 답을 빈 글로(화면 · 기록이 같은 함수로 모은다 — lib/talk/no-reply.ts)
    if (reason !== "failed" && final && !turn.cards && isNoReply(final)) final = "";
    // 손님 글이 되는 한 곳 — 도구 이름 같은 내부 이름이 든 문장은 싣지 않는다(화면 · 서버 기록이 이 확정 답을 쓴다 · lib/talk/customer-words.ts · scripts/rule-no-tool-names.test.ts)
    // 오늘을 넣어 — 찾아본 기사의 어긋난 날수 문장을 뺀다(⑧ · 2026-12-10 점검 7차 22). 손님 말을 넣어 — 첫마디 차례에만 가벼운 질문 답의 고정 말(10차 5 · lib/talk/light-questions.ts)
    // 이 사업의 첫마디 차례(save_facts 가 정한다 — lib/talk/biz-opening.ts) — 저장 · 짐작을 알리는 문장은 어디에 있든 뺀다(2026-12-11 점검 19차 2)
    // 한 줄에 붙은 번호 항목은 맨 먼저 제 줄로 — 문장 거름들이 항목을 한 덩어리(목록 줄)로 보게(2026-12-20 '3. 한 번에 큰 매출이 생겨요.' 조각 · lib/talk/sentences.ts · scripts/rule-numbered-items-own-line.test.ts 6)
    // 줄바꿈 태그(<br>)는 그보다도 먼저 줄바꿈으로 — 모든 문장 거름이 태그 앞뒤를 다른 줄로 본다(흐르는 동안의 말풍선 lib/talk/stream-events.ts settledBubbles 와 같은 차례)
    if (reason !== "failed") final = numberedItemsOnOwnLines(breakTagsToLines(final));
    if (reason !== "failed" && turn.opening) final = openingText(final);
    // 카드가 어디 있는지 말하는 문장 — 이 차례에 나간 모든 카드(도구 · 차례 끝 보장)와 그 자리(화면과 같은 판정)로 본다. 그 카드가 글 아래인데 '위에 · 이미 띄운 카드'면 빼거나 자리 말만 '아래'로,
    // 그 카드가 없는데 '새로 띄웠어요 · 아래 카드 · 띄울게요'면 뺀다. 다른 거르기(카드를 띄웠다는 되풀이 문장 빼기 · customerText)보다 먼저 — 비면 도구가 쓴 한 줄 · 표의 줄
    // (2026-12-13 운영 '카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요' + '카드를 새로 띄웠어요' + 글 아래 새 서류 카드 — lib/talk/card-said-where.ts · scripts/rule-card-said-where.test.ts)
    // 이 차례에 없는 카드를 '아래 카드에서 …'라고 한 문장 — 앞 대화(기기가 보낸 기록의 카드 줄)에 그 종류 카드가 있으면 자리 말만 '위'로, 없으면 뺀다(history)
    // 서명 카드 없는 차례의 서명 약속은 아래 signPromiseKept 가 빼고 필요한 한 문장을 붙인다 — 그 문장은 그 규칙에 맡긴다(owned)
    if (reason !== "failed") final = cardSaidWhere(final, { cards: shownCards, say: turn.say, history: input.history, ...(signCard ? {} : { owned: signPromise }) });
    if (reason !== "failed") final = customerText(final, { now: context.now?.(), message: input.message, listTitles: false, drafts: draftTurn(input.state) });
    // 내가 누르고 멈추는 것을 말하는 문장은 그 일을 하는 차례에만 — 카드를 냈거나 돌고 있는 일 · 기다리는 승인 요청이 있거나 이번 말이 부탁일 때(2026-12-11 점검 21차 20 · scripts/rule-self-conduct-only-when-asked.test.ts)
    if (reason !== "failed") final = dropUnaskedSelfConduct(final, { acted: turn.cards > 0 || workOnScreen(input.state), message: input.message });
    // 지금 이야기하는 사업이 아닌 저장된 사업에 잇는 문장은 뺀다 — 상태 덩어리의 표시 줄이 있을 때만(2026-12-11 점검 22차 20 · scripts/rule-saved-business-not-current.test.ts)
    // 손님이 복사해 보내는 글에서는 줄을 지우지 않는다 — 누구 가게인지 못 읽은 차례에 '(광고)퇴근길 반찬가게' 줄이 통째로 빠졌다(꺼내지 말라는 상태 덩어리의 줄은 그대로 간다)
    if (reason !== "failed" && !draftTurn(input.state)) final = dropSavedBusinessTie(final, { names: savedAsideIn(input.state), message: input.message });
    // 아직 문을 열기 전 손님의 정책자금 답 — 사업자등록 뒤에 신청한다는 문장 · 예비창업자가 물어볼 곳(상태 덩어리가 준 확인된 문장) 가운데 답에 없는 것만 첫 문단으로(2026-12-11 점검 24차 17 · scripts/rule-pre-opening-funds.test.ts)
    if (reason !== "failed") final = preOpeningTail(final, preOpeningIn(input.state));
    // 사업으로 잇는 한 줄(상태 덩어리가 준 문장)이 답에 있으면 맨 끝 문단에 그 한 문장만 — 같은 문단의 다른 권유 · 만들 것 목록은 뺀다(2026-12-10 점검 12차 22 · lib/talk/business-line.ts)
    // 이번 말이 사업 질문(세금 · 등록 · 자금 · 값 · 가게 일)이면 그 줄은 뺀다 — 사업과 상관없는 말에 답한 차례에만(2026-12-11 점검 26차 D · 판단은 lib/talk/business-line.ts businessTurn)
    if (reason !== "failed") final = businessLineTail(final, businessLineIn(input.state), input.message);
    // 같은 차례 약속('이어서 서명 링크 카드를 띄울게요')인데 서명 카드가 없으면 그 문장을 지우고 무엇이 필요한지 한 문장(2026-12-10 점검 13차 23 · lib/integrations/sign-follow.ts)
    if (reason !== "failed") final = signPromiseKept(final, signCard, Boolean(context.integrations));
    // 차례 끝 보장(도구의 settle)이 준 고치기 — 화면에 없는 계획서 카드를 가리키는 문장 빼기(lib/talk/plan-optional.ts · scripts/rule-plan-card-this-turn.test.ts). 코드가 카드를 낸 뒤의 '앞에서 띄웠다'는 위 cardSaidWhere 한 곳
    if (reason !== "failed") for (const fix of settled) final = fix(final);
    // 목록 이름 줄 나누기('2. 이름: 부제: 설명' → 이름 줄 · 설명 줄)는 모든 문장 거름 뒤 — 거름이 이름 줄과 설명 줄을 따로 보지 않게(2026-12-20 · lib/talk/list-items.ts)
    if (reason !== "failed") final = listTitleSeparator(final);
    // 한 차례에 같은 내용은 한 번 — 모든 고치기 뒤 마지막(도구 앞뒤 · 여러 걸음 · 한 말풍선 안 · 코드가 붙인 줄까지). 같은 내용은 나중 자리에 더 자세한 글로, 같은 것의 '할게요' 뒤 '했어요'면 '할게요'를 뺀다.
    // 흐르는 동안 앞 말풍선에 보였던 글도 이 확정 답이 화면 말 · 기록을 바꾼다(2026-12-13 운영 '띄울게요' → '정리했어요' · 위생교육 두 번 — lib/talk/repeat-blocks.ts · scripts/rule-one-turn-no-repeat.test.ts)
    if (reason !== "failed") final = dropRepeatedSentences(final, { ...(draftTurn(input.state) ? { keep: lastSaid } : {}), cardTitles: shownCards.flatMap((card) => { const title = (card as { title?: unknown }).title; return typeof title === "string" ? [title] : []; }) });
    // 답 없는 차례의 끝 그물 — 모든 거르기 뒤에도 손님에게 보일 것(확정 답 글 · 카드 · 보기)이 없는 손님 차례는 말없이 닫지 않는다(두 번째도 빈 답 · 도구 없이 빈 답 ·
    // 거르면 비는 글 · 자리표시만 · 걸음 상한). 흘러나간 글을 거두고 '답하지 못했어요' 실패 줄(손님이 다시 보낼 수 있게). 일부러 조용히 닫는 차례(quietClose) · 결과 차례(fallback)는 빼고
    // (2026-12-14 운영 '식품위생교육은 어디서 받아?' 빈 답 — 위 unseen · 표 data/talk/next-say.json noAnswer · scripts/rule-no-silent-answer.test.ts)
    if (reason !== "failed" && reason !== "steps" && !quietClose && input.fallback === undefined && !final.trim() && !turn.cards && !choiceShown) {
      console.log("[talk]", JSON.stringify({ event: "no_answer", step: steps, then: "failed", asked: answerAsked, ...lastShape }));
      retractAll();
      final = "";
      emit({ type: "error", code: "failed", message: talkFailLine("failed") });
      reason = "failed";
    }
    // 다음 말 — 손님이 눌러야 할 것이 없을 때만, AI 가 준 값을 거른 것만(지어내지 않는다). 값은 그 값 뒤에 AI 글이 또 나가지 않았을 때만 이 답의 것
    const nextTurn = reason !== "failed" && deps.nextSay ? { end: reason, cards: shownCards, choices: choiceShown, opening: Boolean(turn.opening), report: input.fallback !== undefined, fixed: fixedAsk, final, message: input.message, said: input.history.filter((item) => item.role === "user").map((item) => item.text).slice(-6), shown: context.lastChoices } : null;
    let next = nextTurn ? nextSayFor({ ...nextTurn, raw: nextStep && nextStep >= textStep ? nextRaw : undefined }) : null;
    // 붙여야 하는 칸인데 값이 없거나 모자라면 채우기 한 번(표 fill — lib/talk/next-say-fill.ts). 확정 답을 먼저 내고 기다린다 — 답 글은 늦어지지 않고 칩만 조금 뒤에(next 는 assistant 와 done 사이)
    const filling = Boolean(next && deps.fill && needsFill(next.why));
    if (next?.says.length && !filling) emit({ type: "next", says: next.says });
    if (reason !== "failed") emit({ type: "assistant", text: final, parts: bubbleParts(final) });
    else if (final.trim()) emit({ type: "system", event: "chat_response_interrupted" });
    let fill: { filled: true } | { fill: "failed" | "timeout" | "bad" } | null = null;
    if (filling && next && nextTurn && deps.fill) {
      const got = await fillNextSay(deps.fill, { message: input.message, reply: final });
      if (!got.ok) fill = { fill: got.why };
      else {
        const filled = nextSayFor({ ...nextTurn, raw: got.raw });
        fill = filled.says.length ? { filled: true } : { fill: "bad" };
        next = { ...filled, why: next.why, ...(filled.dropped?.length ? { dropped: filled.dropped } : {}) };
      }
      if (next.says.length) emit({ type: "next", says: next.says });
    }
    if (next && next.why !== "card" && next.why !== "choices") console.log("[talk]", JSON.stringify({ event: "next_say", why: next.why, shown: next.says.length, ...(next.dropped?.length ? { dropped: next.dropped.map((item) => item.why) } : {}), ...(fill ?? {}) }));
    emit({ type: "done", reason, steps });
    return { reason, steps, toolCalls };
  };
  /*
   * 말 먼저 — 차례가 끝났는데 손님에게 보인 말이 없으면(AI 가 도구만 불렀다) 도구가 한 일에서 한 줄을 조립해 보인다. 여기서는 AI 를 더 부르지 않는다.
   * 보기 칩을 냈으면 그 질문 문장을 덧붙인다(말 없이 칩만 나오지 않게).
   * 도구 줄이 알림 줄(저장 알림 — lib/talk/notice-line.ts)뿐인 차례는 여기 오기 전에 엔진이 AI 를 정해진 횟수만 더 불러 답을 받는다(아래 '답 없는 차례'). 그래도 글이 없을 때만 그 알림 줄이 여기서 보인다.
   */
  const speakIfSilent = () => {
    /*
     * 코드가 써야 할 답 — 가격 찾기 도구가 돌았는데 카드도 '못 찾았어요' 줄도 내지 않고 차례가 끝났다(웹 검색이 실패했거나 AI 가 보여 주기 도구를 부르지 않았다).
     * 이 차례 AI 글('검색이 지금 막혀서 …' · '앞서 안내한 대로 …')은 거두고 코드가 쓴 못 찾은 답(찾아본 곳 · 확인된 다음 길)을 낸다 — 검색이 됐든 안 됐든 같은 길(2026-12-10 점검 13차 18)
     */
    const owed = turn.owed?.() ?? "";
    turn.owed = undefined;
    if (owed) {
      if (firstSaid) { emit({ type: "retract", seg: firstSaid }); firstSaid = 0; spoke = false; }
      turn.tail.push(owed);
    }
    {
      const line = [[...new Set(turn.say.filter(Boolean))].join(" "), turn.question].filter(Boolean).join("\n\n");
      // AI 가 쓴 글이 손님에게 보일 것이 없는 글뿐이면(자리표시 · 거를 글 · 빈칸) 말하지 않은 것과 같다 — 그 글을 거두고 도구가 쓴 한 줄을 말한다(대조 2차: 자리표시에 밀려 도구 줄이 사라지고 실패 줄이 나왔다)
      if (line && spoke && !shownText()) { retractAll(); spoke = false; }
      if (!spoke && line) { spoke = true; emit({ type: "text", text: line, seg: seg || 1 }); }
    }
    // 예전 값을 다시 썼는데 AI 가 밝히지 않았으면 한 줄(lib/talk/reply-style.ts · 명세 01 ② C-13)
    const note = reusedNote(turn.reused ?? [], final);
    if (note) { emit({ type: "text", text: `${spoke ? "\n\n" : ""}${note}`, seg: seg || 1 }); spoke = true; }
    // 늘 붙는 줄 — 멈춤 답의 완료형(도구가 '멈췄다'를 돌려줄 때만 생긴다 · lib/talk/stop.ts). AI 가 말을 했어도 그 뒤 새 문단으로
    // 내려앉기 — 지금까지 나간 글 · 낸 카드 수를 보고 덧붙일 줄(결과 차례: 표가 없고 결과 값이 말에 없으면 작업 서버 결과 글 — lib/talk/result-cards.ts resultSaid)
    const more = input.ensure?.(final, turn.cards);
    if (more) turn.tail.push(more);
    // 이미 나간 글과 같은 줄은 다시 붙이지 않는다(말 없이 끝나 결과 글이 방금 나간 경우)
    // 여러 줄 글(계약서의 약속 · 물음)은 문단으로 나눈다 — 한 줄로 이으면 앞 사람 글 끝에 다음 사람 제목이 붙는다
    const tail = turn.tail.filter((line) => line && !final.includes(line)).reduce((text, line) => (text ? `${text}${/\n/.test(text + line) ? "\n\n" : " "}${line}` : line), "");
    turn.tail = [];
    if (tail) { emit({ type: "text", text: `${spoke ? "\n\n" : ""}${tail}`, seg: seg || 1 }); spoke = true; turn.tail = []; }
  };
  const tools = readyTools(deps.tools, context), definitions = [...tools.map((tool) => { const shaped = tool.shape?.(context); return { name: tool.name, description: shaped?.description ?? tool.description, input_schema: shaped?.input_schema ?? tool.input_schema }; }), ...(deps.nextSay ? [NEXT_SAY_TOOL] : [])];
  const messages = talkMessages(input, deps.tools), toolCalls: string[] = [];
  let spoke = false, seg = 0;
  /*
   * 안전망 — AI 가 도구 없이(다음 말 제안만 함께) 차례를 끝냈을 때, 이 차례에 부르지 않은 도구의 missed 가 코드가 대신 할 일을 했는지(물음 · 보기 칩).
   * 했으면 이 차례 AI 글은 거두고(turn.owed) 코드가 쓴 물음으로 닫는다. 지금은 사업 바꾸기 물음 하나(lib/talk/tools.ts save_facts missed · scripts/rule-business-switch.test.ts 31~34)
   */
  const missedTool = async (): Promise<boolean> => {
    for (const tool of tools) {
      if (!tool.missed || toolCalls.includes(tool.name)) continue;
      if (await tool.missed(context, { called: toolCalls, reply: final }).catch(() => false)) return true;
    }
    return false;
  };
  /*
   * 차례 끝 보장 — 도구의 settle 이 이 차례에 꼭 보여야 할 카드를 코드가 낸다(말하기 · 확정 답 전). 고치기는 확정 답(close)에 건다.
   * 코드가 물음을 냈으면 true(이 차례 AI 글을 거두고 물음으로 닫는다). 지금은 계획서 카드 하나 — 손님이 원한 차례에 카드가 없거나, 답이 없는 카드를 가리킬 때(lib/talk/plan-optional.ts)
   */
  const settled: Array<(text: string) => string> = [];
  const settle = async (): Promise<boolean> => {
    let asked = false;
    for (const tool of tools) {
      if (!tool.settle) continue;
      const out = await tool.settle(context, { called: toolCalls, reply: final, cards: shownCards, choices: choiceShown }).catch(() => null);
      if (out?.fix) settled.push(out.fix);
      if (out?.asked) asked = true;
    }
    return asked;
  };
  /*
   * 답 없는 차례 — 손님 말에 대한 차례인데 지금까지 손님에게 보인 것(AI 글 · 카드 · 보기 · 도구가 쓴 한 줄 · 코드가 쓴 물음)이 하나도 없다.
   * 2026-12-14 운영(iOS 앱): '식품위생교육은 어디서 받아?'에 AI 가 웹 검색 두 번 뒤 답 글 없이 suggest_next 만 불렀고, 엔진이 '제안만 부른 걸음'으로 닫아
   * 세 번 중 두 번 화면에 아무 답이 없었다(서버 기록 next_say why=silent · stop tool_use). 결과 차례(fallback)는 제 줄(ensure)이 따로 있어 보지 않는다.
   * 글은 손님에게 보일 글로 본다 — 자리표시('(답장 없음)' · '…' · 빈칸 — lib/talk/no-reply.ts)와 손님 글 거르기(customerText — 도구 이름이 든 문장 등)로 비는 글은 '글 없음'.
   * 일부러 조용히 닫는 차례(도구가 silent 를 돌려주고 차례를 끝냄)는 그 걸음에서 닫혀 이 판정에 오지 않는다. 그래도 보일 것이 없이 닫히는 차례는 close 의 끝 그물이 실패 줄로
   * (표 data/talk/next-say.json noAnswer · scripts/rule-no-silent-answer.test.ts)
   */
  const shownText = () => { const raw = final.trim(); return Boolean(raw) && !isNoReply(raw) && Boolean(customerText(raw, { now: context.now?.(), message: input.message }).trim()); };
  // 검색(서버 도구)이 돈 차례는 도구가 쓴 한 줄(저장 알림 '적어 뒀어요' 등)만으로는 답이 아니다 — 검색한 것을 말한 AI 글 · 카드 · 보기 · 코드가 쓴 물음 · 코드가 쓸 답(owed)이 있어야 '보인 것 있음'
  // (2026-12-19 운영 '이어서 해 줘' → 검색 뒤 '적어 뒀어요.'만). 끝내 글이 없으면 그 도구 줄이라도 보인다(speakIfSilent — 예전 그대로)
  // 검색이 없는 차례도 알림 줄(저장 알림 — lib/talk/notice-line.ts)만으로는 답이 아니다 — 도구가 쓴 줄 가운데 알림이 아닌 줄(카드의 한 줄 · 코드가 쓴 답 줄)이 있어야 '보인 것 있음'
  // (2026-12-22 실제 AI 확인 '모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요' → '적어 뒀어요.' + 칩만 · scripts/rule-save-notice-not-answer.test.ts). 줄의 글자는 읽지 않는다 — 알림인지는 쓴 도구가 정한다
  // 코드가 쓴 답 줄은 답이다 — 덧붙는 줄(tail: 멈춤 · 못 찾은 답)과 글을 모두 쓰는 도구(narrated — 가격 찾기)가 돈 차례의 줄은 그대로 '보인 것 있음'(다시 부르면 같은 말이 두 번 — 대조 1차)
  // 검색한 차례의 답은 검색 뒤에 쓴 글이다 — 검색 앞에 쓴 글('먼저 찾아볼게요.')만 있고 그 뒤 글이 없으면 보인 글이 있어도 답 없는 차례
  // (2026-12-19 운영 '근처 경쟁 가게의 가격을 조사해 줘' → 약속 한 줄 + 칩만 · saidAfterServer — 서버 도구가 돌면 false, 그 뒤 AI 글이 나가면 true)
  // 우리 조회 도구도 같다 — 도구 표에 조회 도구라고 달아 둔 도구(informs)가 돌면 그 결과 앞에 쓴 글('확인해 볼게요.')은 답이 아니다. 달지 않은 도구는 예전 그대로
  // (2026-12-19 밤 운영 '사업자번호 … 정상 사업자인지 확인해 줘' → 약속 한 줄 + 칩만 · lookedUp — 조회 도구가 돌면 true 이고 saidAfterServer 를 false 로)
  const unseen = () => input.fallback === undefined && !turn.cards && !choiceShown && !turn.question && !turn.owed && !turn.tail.some((line) => line?.trim())
    && (shownText() ? (serverRan || lookedUp) && !narratedRan && !saidAfterServer : (serverRan && !narratedRan) || !toolAnswered(turn));
  /** AI 를 한 번 더 불렀는가 — 차례마다 보통 걸음으로 한 번(answerAsked), 그래도 글이 없으면 글만 쓰게 한 번(textAsked) */
  let answerAsked = false, textAsked = false, textOnly = false, serverRan = false, narratedRan = false, saidAfterServer = true, lookedUp = false;
  /** 답 없는 걸음의 모양 — 블록 종류별 수 · 글 길이만(내용 없음). 서버 기록 줄 no_answer 에 싣는다 */
  let lastShape: { blocks?: Record<string, number>; text?: number } = {};
  const shapeOf = (content: TurnBlock[]) => { const blocks: Record<string, number> = {}; let text = 0; for (const block of content) { blocks[block.type] = (blocks[block.type] ?? 0) + 1; if (block.type === "text" && typeof block.text === "string") text += block.text.length; } return { blocks, text }; };
  /** 받은 응답을 돌려보내지 않고 '답을 쓰라'(표 noAnswerNote)를 싣는다 — 마지막이 손님 자리(도구 결과)면 그 끝에 글 블록 하나(같은 줄은 한 번만), AI 자리(멈췄다 이어 가던 걸음)면 새 손님 자리로 */
  const askForAnswer = () => {
    const note: TurnBlock = { type: "text", text: NO_ANSWER_NOTE };
    const last = messages.at(-1);
    if (last?.role !== "user") { messages.push({ role: "user", content: [note] }); return; }
    const blocks: TurnBlock[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
    if (blocks.some((block) => block.type === "text" && block.text === NO_ANSWER_NOTE)) return;
    messages[messages.length - 1] = { role: "user", content: [...blocks, note] };
  };
  const endTurn = async (step: number): Promise<TalkTurnResult> => {
    if (await missedTool()) { fixedAsk = true; await settle(); speakIfSilent(); return close("asked", step); }
    if (await settle()) { fixedAsk = true; speakIfSilent(); return close("asked", step); }
    speakIfSilent();
    return close("end", step);
  };
  /** 이번 차례에 AI 글이 처음 나간 걸음 — 글을 모두 쓰는 도구(narrated)가 돌면 거기서부터 거둔다 */
  let firstSaid = 0;
  // AI 를 부르기 전 — 이번 말을 코드가 맡는 도구(before)가 있으면 AI 0번으로 그 도구가 쓴 글만 내고 닫는다(서명 문서가 없을 때 묻는 것 — lib/integrations/document-asks.ts · scripts/rule-sign-doc-preroute.test.ts)
  // 앞길은 도구의 available 과 상관없이 본다 — 도구가 이 계정 · 이 서버에서 빠져도(서명 표 열쇠 없음) 그 상태에 맞는 정직한 글을 코드가 쓴다(2026-12-10 점검 7차 23 — 운영에서 request_signature 가 빠지며 앞길도 함께 빠졌다 · scripts/rule-sign-preroute-real-context.test.ts)
  for (const tool of deps.tools) {
    if (!tool.before || tool.status !== "ready") continue;
    const out = await tool.before(context).catch(() => null);
    if (!out) continue;
    seg = 1; toolUsed = true; toolCalls.push(tool.name); fixedAsk = true;
    emit({ type: "activity", state: "tool", label: tool.activity, tool: tool.name });
    speakIfSilent();
    return close("asked", 1);
  }
  for (let step = 1; step <= deps.maxSteps; step++) {
    seg = step;
    const spokeBefore: boolean = spoke;
    // 걸음이 바뀌면 문단도 바뀐다 — 도구를 부르기 전의 말과 그 뒤의 말이 한 줄로 붙지 않게, 이 걸음의 첫 글 앞에 빈 줄 하나
    let gap = spoke, typed = false, wrote = false, held = "", restart = true;
    const call = () => deps.model({ system: deps.system, tools: definitions, messages, onText: (chunk) => {
      if (!chunk) return;
      // 거르는 차례 — 한 조각도 먼저 내보내지 않는다(거르기 전 숫자가 화면에 잠깐이라도 비치지 않게)
      if (input.guard) { held += chunk; return; }
      const text = gap ? `${TOOL_TEXT_GAP}${chunk.replace(/^\s+/, "")}` : chunk;
      if (gap && !chunk.trim()) return;
      // AI 글 첫 조각 바로 앞 — 입력 중(thinking + typing), 걸음마다 한 번
      if (!typed) { typed = true; emit({ type: "activity", state: "thinking", label: TALK_TYPING, typing: true }); }
      if (textStep !== step || restart) lastSaid = "";
      lastSaid += chunk; restart = false;
      gap = false; spoke = true; wrote = true; firstSaid ||= step; textStep = step; if (chunk.trim()) saidAfterServer = true; emit({ type: "text", text, seg: step });
    }, ...(deps.serverTools?.length ? { serverTools: deps.serverTools, onServerTool: (name: string) => {
      toolUsed = true; serverRan = true; saidAfterServer = false; restart = true; toolCalls.push(name);
      // 서버 도구(웹 검색)는 같은 걸음 안에서 돈다 — 도구 앞 말("찾아볼게요.")과 뒤 말이 한 글자도 띄지 않고 붙지 않게, 걸음이 바뀔 때와 같은 문단 나눔(2026-12-09 점검: "찾아볼게요.강남역 …")
      if (input.guard) { if (held.trim()) held = `${held.replace(/\s+$/, "")}${TOOL_TEXT_GAP}`; } else if (spoke) gap = true;
      emit({ type: "activity", state: "tool", label: SERVER_TOOL_ACTIVITY[name] ?? TALK_THINKING, tool: name });
    } } : {}), ...(textOnly ? { textOnly: true } : {}) });
    emit({ type: "activity", state: "thinking", label: TALK_THINKING });
    let answer = await call();
    // 다시 시도(스위치) — 다시 해 볼 만한 실패만, 걸음마다 한 번. 그 걸음에 나간 글은 먼저 거둔다(도구는 실패한 걸음에서 실행되지 않았다)
    if (!answer.ok && deps.retry && TALK_RETRYABLE.has(answer.failure ?? "")) {
      if (wrote) emit({ type: "retract", seg: step });
      if (firstSaid === step) firstSaid = 0;
      spoke = spokeBefore; gap = spokeBefore; typed = false; wrote = false; held = ""; restart = true;
      emit({ type: "activity", state: "retrying", label: TALK_RETRYING });
      answer = await call();
    }
    // 거르는 차례 — 모은 글을 거른 뒤 한 번에(실패한 부름의 글은 버린다)
    if (input.guard) {
      const kept = answer.ok ? input.guard(held).trim() : "";
      held = "";
      if (kept) {
        emit({ type: "activity", state: "thinking", label: TALK_TYPING, typing: true });
        emit({ type: "text", text: `${gap ? "\n\n" : ""}${kept}`, seg: step });
        gap = false; spoke = true; wrote = true; firstSaid ||= step; textStep = step; saidAfterServer = true;
      }
    }
    if (!answer.ok) {
      // 거절 · 잘림 · 호출 실패 — 그 걸음의 도구는 실행하지 않는다
      emit({ type: "error", code: answer.failure ?? "failed", message: talkFailLine(answer.failure ?? "failed") });
      return close("failed", step);
    }
    // 서버 도구(웹 검색)가 서버 쪽 걸음 상한에 닿아 멈췄다 — 받은 블록을 그대로 돌려보내 이어 가게 한다(손님 말을 더하지 않는다). 한 걸음으로 센다
    if (!answer.calls.length && answer.stopReason === "pause_turn") { messages.push({ role: "assistant", content: answer.content }); continue; }
    textOnly = false;
    lastShape = shapeOf(answer.content);
    if (!answer.calls.length) {
      // 알림 줄뿐인 차례 — 도구 부름 없이 끝내려는데 손님에게 보인 것이 도구의 알림 줄(저장 알림)뿐이다. 닫지 않고 AI 를 한 번 더 부른다(아래 사다리와 같은 횟수 · 걸음 상한 안에서).
      // 결과를 실을 도구 부름이 없으니 받은 응답(빈 응답 · 자리표시 · 생각 블록뿐 — 돌려보내면 요청이 거절된다)은 돌려보내지 않고, 바로 앞 손님 자리(도구 결과) 끝에 '답을 쓰라' 한 줄을 붙인다.
      // 알림 줄도 없이 빈 답으로 끝난 차례는 예전 그대로 닫힌다(close 의 끝 그물이 실패 줄로)
      if (hasNotice(turn) && !toolAnswered(turn) && !shownText() && unseen() && (!answerAsked || !textAsked) && step < deps.maxSteps) {
        if (answerAsked) { textAsked = true; textOnly = true; } else answerAsked = true;
        console.log("[talk]", JSON.stringify({ event: "no_answer", step, then: textOnly ? "text_only" : "ask_again", ...lastShape }));
        retractAll(); spoke = false; firstSaid = 0;
        askForAnswer();
        continue;
      }
      return endTurn(step);
    }
    // 다음 말 제안 — 실행할 일이 아니라 값만 받는다(활동 줄 · 도구 기록 없음). 이 걸음의 부름이 그것뿐이면 AI 를 다시 부르지 않고 차례를 닫는다(답 없는 차례만 한 번 더 — 아래)
    const nextCalls = answer.calls.filter((call) => call.name === NEXT_SAY_TOOL_NAME);
    if (nextCalls.length) { const last = nextCalls.at(-1)!; nextRaw = last.invalid !== undefined ? null : last.input; nextStep = step; }
    if (nextCalls.length === answer.calls.length) {
      // 답 없는 차례 — 제안만 부르고 끝내려는데 손님에게 보인 것이 하나도 없다. 닫지 않고 그 도구 결과에 '답을 쓰라'를 실어 AI 를 한 번만 더 부른다(걸음 상한 안에서)
      // 한 번 더 부른 걸음도 글 없이 제안만이면(2026-12-19 운영: 검색 뒤 두 번 다 거르기 코드 + 제안만 → 실패 줄), 닫기 전에 한 번은 도구를 못 부르게 하고 글만 쓰게 부른다
      if (unseen() && (!answerAsked || !textAsked) && step < deps.maxSteps) {
        if (answerAsked) { textAsked = true; textOnly = true; } else answerAsked = true;
        console.log("[talk]", JSON.stringify({ event: "no_answer", step, then: textOnly ? "text_only" : "ask_again", ...lastShape }));
        // 흘러나간 글은 손님에게 보일 것이 없는 글이었다(자리표시 · 거를 글 · 빈칸) — 거두고 다음 걸음의 답 글이 깨끗하게 시작한다
        retractAll(); spoke = false; firstSaid = 0;
        messages.push({ role: "assistant", content: answer.content });
        messages.push({ role: "user", content: nextCalls.map((call): TurnBlock => ({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify({ noted: false, note: NO_ANSWER_NOTE }) })) });
        continue;
      }
      return endTurn(step);
    }
    messages.push({ role: "assistant", content: answer.content });
    const results: TurnBlock[] = nextCalls.map((call) => ({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify({ noted: true, note: "Shown under your final reply. If you write more text after this, call suggest_next again at the end." }) }));
    // 조용한 차례 — 이 걸음의 도구가 모두 silent(같은 말 · 말없이 줄만 세움)를 돌려줬으면 그 걸음의 AI 글을 거두고 닫는다(lib/talk/no-reply.ts)
    let ended = false, quiet = 0, loud = 0, narrated = false;
    for (const call of answer.calls) {
      if (call.name === NEXT_SAY_TOOL_NAME) continue;
      const tool = tools.find((item) => item.name === call.name);
      const reply = (content: unknown, isError = false) => results.push({ type: "tool_result", tool_use_id: call.id, content: JSON.stringify(content), ...(isError ? { is_error: true } : {}) });
      // 읽지 못한 입력 — 실행하지 않는다. unread 가 있는 도구(결과 차례의 표 카드)는 차례를 끝낸다(걸음 상한 문구 없음 — 값은 ensure 가 글로 덧붙인다)
      if (call.invalid !== undefined) { reply({ INVALID_JSON: call.invalid.slice(0, 2000) }, true); if (tool?.unread) { tool.unread(context); ended = true; } continue; }
      if (!tool?.run) { reply({ error: deps.tools.some((item) => item.name === call.name) ? "this tool is not available yet (준비 중)" : "unknown tool" }, true); continue; }
      toolCalls.push(call.name);
      // 지금 하는 일 한 줄 — 도구 표의 쉬운 한국어(AI 가 지은 말도, 도구 영문 이름도 아니다)
      toolUsed = true;
      emit({ type: "activity", state: "tool", label: tool.activity, tool: call.name });
      // 차례 끝 — 보기 칩은 늘, 일 시작은 시작했을 때만(도구가 결과를 보고 정한다). 끝난 뒤에는 덧말 걸음이 없다(같은 말 두 번 · 끼어드는 질문 없음)
      // 조회 도구인가 — 도구 표의 informs 를 단 도구만(엔진이 짐작하지 않는다: '화면에 낸 것이 없으면 조회'로 짐작했더니 적어 두는 도구 · 권유를 거절한 도구에서 이미 쓴 답을 거뒀다 — 2026-12-19 독립 대조 1 · 2차)
      try {
        const out = await tool.run(context, call.input, call.id); reply(out);
        const silent = (out as { silent?: unknown } | null)?.silent === true, told = (out as { narrated?: unknown } | null)?.narrated === true;
        if (silent) quiet += 1; else loud += 1;
        if (told) { narrated = true; narratedRan = true; }
        if (!silent && !told && (typeof tool.informs === "function" ? tool.informs(out) : tool.informs === true)) { lookedUp = true; saidAfterServer = false; }
        if (typeof tool.ends === "function" ? tool.ends(out) : tool.ends) ended = true;
      }
      catch { loud += 1; reply({ error: "the tool failed - say you could not do it right now" }, true); if (tool.informs) { lookedUp = true; saidAfterServer = false; } }
    }
    if (ended && quiet && !loud && wrote) { emit({ type: "retract", seg: step }); spoke = spokeBefore; }
    // 조용한 도구(같은 일이 돌고 있음 · 말없이 줄 세움)가 차례를 끝냈다 — 같은 걸음의 다른 도구가 아무것도 보이지 않았어도 실패 줄을 내지 않는다(일은 돌고 있거나 줄에 있다 — '다시 보내 주세요'는 틀린 말).
    // 끝 그물은 보일 것이 없을 때만 보므로, 다른 도구가 글 · 카드를 냈으면 그대로 보인다(대조 2차: start_work 같은 일 + 아무것도 저장하지 않은 save_facts)
    if (ended && quiet) quietClose = true;
    // 글을 모두 쓰는 도구(가격 찾기 — 첫 줄 · 찾은 수 · 주의 · 다음 길을 코드가 쓴다)가 돌았다 — 이 차례에 AI 가 앞서 쓴 글('…찾아볼게요.' · 도구 이름)은 거둔다.
    // 같은 뜻 두 줄(찾아볼게요 → 찾아봤어요)이 나오지 않고, 말하는 것은 코드가 쓴 줄 하나뿐(2026-12-09 점검 5차 8 · 10 · 12~16 · 18 · 19 — scripts/rule-price-one-narration.test.ts)
    if (narrated && firstSaid) { emit({ type: "retract", seg: firstSaid }); firstSaid = 0; spoke = false; }
    if (ended) { if (await settle()) fixedAsk = true; speakIfSilent(); return close("asked", step); }
    // 이 사업의 첫마디 차례인데 첫마디 답(되짚기 + 가벼운 질문)을 이미 썼다 — AI 를 다시 부르지 않고 닫는다. 도구 결과를 받은 AI 가 답을 다시 쓰거나(18차 2 — 두 번)
    // '나머지는 짐작해서 적어 두었다' + 할 일 두 가지로 바꿔 쓰지 않게(19차 2). 글을 쓰기 전에 도구를 불렀으면 결과의 한 줄(첫마디 모양으로만)을 들고 다음 걸음으로
    if (turn.opening && hasLightQuestions(final)) { const asked = await settle(); if (asked) fixedAsk = true; speakIfSilent(); return close(asked ? "asked" : "end", step); }
    messages.push({ role: "user", content: results });
  }
  // 걸음 상한 — 더 부르지 않고 정직하게 멈춘다
  await settle();
  speakIfSilent();
  emit({ type: "text", text: `${spoke ? "\n\n" : ""}${TALK_MESSAGES.steps}`, seg: deps.maxSteps + 1 });
  return close("steps", deps.maxSteps);
}
