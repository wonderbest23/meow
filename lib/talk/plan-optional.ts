import planCardRaw from "../../data/talk/plan-card.json";
import { STATUS_WORDS } from "../agent/status-words";
import { planLandingReadiness } from "../landing/from-plan";
import { loadBusiness, type TalkBusiness } from "./business";
import { businessSince, pendingSwitch } from "./business-switch";
import { TALK_RULES } from "./prompt";
import type { TalkCard, TalkHistoryTurn } from "./protocol";
import { talkResume, type TalkResume } from "./resume";
import { businessSwitchStep, NO_BUSINESS, resultCard, type TalkTool, type TalkToolContext } from "./tools";
import { withBusinessOpening } from "./biz-opening";
import { CARD_LEAD } from "./card-text";
import { CARD_EARLIER, CARD_SHOWN, cardLead } from "./card-said-where";

/*
 * 계획서는 고르는 옵션 — 2026-12-05 사장님: "지금 자율채팅이고 사업기획서 제작은 그냥 별도옵션으로 결제하고 홈페이지개설이나 그런거나, 디자인, 그런것도 참고 앱처럼 하면될것같애 … 지금은 무조건 결제를 유도하는 형태니까".
 * 같은 날 결정: 이 앱은 범용 AI 에이전트 앱 — 계획서는 평소 잠들어 있고, 사업 · 창업 · 대출 · 투자 · 지원사업 이야기가 나오면 AI 가 한 번 권하고, 손님이 단추나 말로 원하면 기존 계획서 기능이 그대로 켜진다.
 * 그래서 옵션 모드가 기본이다(모든 손님). 옛 '계획서 먼저'(사업 전용 대화)는 되돌리는 스위치 TALK_PLAN_FORCED=1 하나로만 남긴다.
 *   지침   범용 비서 규칙 표(lib/talk/prompt.ts TALK_RULES — business · plan 두 줄만 사업 이야기). 안전 문장은 글자 그대로
 *   make_plan  고르는 옵션 카드(기존 확인 카드 + optional 표시 — 값을 먼저 보인다). 코드 문: ① 첫 사업 문장 차례(그 말이 대출 · 투자 · 지원사업 이야기면 예외) ② 이미 권한 뒤 ③ 손님이 거절한 뒤에는
 *              손님이 원할 때만 낸다 — AI 가 불러도 결제 카드가 강제로 뜨지 않는다. 결제 화면은 손님이 그 카드에서 고를 때만(app/plan/talk/TalkCards.tsx ConfirmPlanCard)
 *   make_homepage  홈페이지(있는 것 또는 지금까지 아는 것으로 만든 초안)를 여는 카드 — 기존 홈페이지 화면(/plan/homepage, 보관함과 같은 주소). 미리보기는 무료, 고치기 · 공개는 그 화면의 결제 규칙 그대로.
 *                  '디자인'(가게 모양 · 색 · 첫 화면)도 이 길이다 — 구현(다른 길): 따로 된 디자인 기능이 없어 홈페이지 디자인 초안 + 그 화면의 AI 고치기로 같은 결과를 낸다
 *   show_card  + files(보관함 — 만든 계획서 · 홈페이지가 모인 탭)
 *   이어 하기  다시 들어왔을 때 다음 일을 계획서가 아니라 대신 해 드리는 일로
 * 손님이 거절했는지 · 이미 권했는지는 화면이 보낸 지난 대화(카드 한 줄 '(화면에 보여 준 카드: 사업계획서 만들기 확인)')에서 읽는다 — 서버는 상태를 두지 않는다.
 *   지금 사업의 이야기만 센다 — 이 대화의 사업 바꾸기 물음으로 시작된 사업이면 그 물음 뒤부터(lib/talk/business-switch.ts businessSince). 앞 사업 때 띄운 카드는 새 사업의 '이미 권함'이 아니다.
 * 차례 끝 보장(settle — 2026-12-13 운영: [새 사업으로] 뒤 "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 이어서 만들어요." · 카드 없음):
 *   손님이 계획서를 만들어 달라는 차례(직접 말함 · 권유 뒤 '응' · 사업 바꾸기 물음이 멈춘 그 부탁을 [새 사업으로]로 이은 차례)에는 AI 가 make_plan 을 부르지 않아도 코드가 같은 길로 카드를 낸다.
 *   답이 계획서 카드를 가리키는데 이 차례에 카드가 없으면 — 낼 수 있으면 내고, 낼 수 없으면 그 문장을 뺀다(표 data/talk/plan-card.json). 사업 바꾸기 물음을 기다리는 동안이면 다시 묻는다.
 *   카드 자리 낱말(앞에서 · 위에 · 이미 / 띄 · 보여 드)은 모든 카드의 카드 자리 규칙과 같은 표(data/talk/card-said-where.json — lib/talk/card-said-where.ts).
 * 규칙 시험: scripts/talk-plan-optional.test.ts · scripts/talk-general-assistant.test.ts · scripts/rule-plan-card-this-turn.test.ts
 */
export const TALK_PLAN_FORCED_ENV = "TALK_PLAN_FORCED";
/** 계획서 옵션(범용 비서) 모드인가 — 기본 켜짐. TALK_PLAN_FORCED=1 이면 옛 '계획서 먼저' 대화로 되돌린다(운영자 · 손님 구분 없음) */
export const talkPlanOptional = (_who: { operator: boolean }, env: Record<string, string | undefined> = process.env) => env[TALK_PLAN_FORCED_ENV]?.trim() !== "1";

/** 옵션 모드의 지침 규칙 — 범용 비서 규칙 표 그대로(lib/talk/prompt.ts) */
export function planOptionalRules(): Array<{ id: string; text: string }> {
  return [...TALK_RULES];
}

/*
 * 손님 말 읽기 — 계획서를 원하는가 · 거절했는가 · 이미 권했는가. 낱말 표만 쓴다(사업마다 다른 규칙 없음).
 *   원함   '계획서'를 말하고 거절 낱말이 없다 · 권한 바로 뒤의 '응 · 네 · 만들어 줘'
 *   거절   '계획서' + 거절 낱말 · 권한 바로 뒤의 거절 낱말('괜찮아요' · '아니 홈페이지부터'). 그 뒤 손님이 다시 원하면 풀린다
 */
const OFFER_CARD = /\(화면에 보여 준 카드: [^)\n]*만들기 확인\)/;
/** 말로 한 권유(사업화 · 아이디어 답 끝의 "…계획서로 만들어 드릴까요?") — 카드와 똑같이 '권했다'로 센다(대화당 한 번 · 바로 뒤 '응'은 원함) */
export const OFFER_SAID = /계획서[^\n.?!]{0,20}(?:만들어|써)\s*(?:드릴까요|드려요|드릴게요)/;
const OFFER_SHOWN = { test: (text: string) => OFFER_CARD.test(text) || OFFER_SAID.test(text) };
const PLAN_WORD = /계획서|사업\s*계획/;
const NO_WORD = /괜찮|됐어|됐습|필요\s*없|안\s*(?:만들|써|할|해)|말고|싫|나중에\s*(?:할|볼|만들)|아니|패스|생략|빼\s*(?:줘|고|주)/;
const YES_WORD = /^\s*(?:응|어\b|네|넵|예|좋아|좋아요|그래|오케이|ok|만들어|해\s*줘|부탁)/i;
/** 계획서가 쓸모 있는 이야기 — 첫 사업 문장 차례라도 이 말이면 한 번 권할 수 있다 */
export const PLAN_NEED = /대출|투자|지원\s*사업|지원금|정책\s*자금|정부\s*지원|동업/;
/** 권유 바로 뒤, 그 권유를 두고 되묻는 말(응 · 네는 아니지만 다른 이야기도 아니다) — "만들 수 있어?" · "얼마야?" · "그게 뭔데?" */
const ABOUT_OFFER = /만들|할\s*수|가능|되나|될까|얼마|가격|비용|무료|공짜|뭔데|뭐야|뭐예요|어떻게|그걸|그거|이걸|이거/;
const wants = (text: string) => PLAN_WORD.test(text) && !NO_WORD.test(text);
const refuses = (text: string, afterOffer: boolean) => NO_WORD.test(text) && (PLAN_WORD.test(text) || afterOffer);

export type PlanOffer = { offered: boolean; declined: boolean; asked: boolean; /** 바로 앞 AI 말이 권유였고 이번 말이 그 권유를 두고 되묻는 말이다 — AI 가 make_plan 을 부르면 카드를 낸다("만들 수 있어?"처럼 응 · 네가 아닌 되물음도, 2026-12-06 운영: 권해 놓고 "이미 보여 드린 카드"라며 안 뜸) */ replying?: boolean; /** 이번 말이 대출 · 투자 · 지원사업 이야기인가 */ needs?: boolean };
/** 지금 사업(사업 문장 about) — 권유 · 거절을 그 사업의 이야기에서만 센다 */
type CurrentBusiness = Pick<TalkBusiness, "about"> | null | undefined;
/** 화면이 보낸 지난 대화(도구 맥락의 history 와 같은 모양) */
type History = ReadonlyArray<Pick<TalkHistoryTurn, "text"> & { role: string }>;
/**
 * 사업 바꾸기 물음이 멈춘 손님 말 — 바로 앞 AI 차례가 그 물음이고, 지금 사업이 그 말로 만든 새 사업이면(물음에 [새 사업으로]로 답했다) 그 말, 아니면 빈 글.
 * 물음은 손님 부탁("카페 창업 사업계획서 만들어 줘")을 가로막고 묻는다 — 새 사업으로 답한 차례가 그 부탁을 잇는다(2026-12-13 운영)
 */
function heldAsk(history: History, business: CurrentBusiness): string {
  if (!business?.about) return "";
  const pending = pendingSwitch(history);
  return pending && businessSince(history, business.about) === history.length ? pending.sentence : "";
}
export function planOfferState(history: History, message: string, business?: CurrentBusiness): PlanOffer {
  // 지금 사업의 이야기만 — 이 대화의 사업 바꾸기 물음으로 시작된 사업이면 그 물음 뒤부터(앞 사업 때 띄운 카드 · 거절은 그 사업의 것). 사업을 모르면 대화 전체(예전 그대로)
  const since = business ? businessSince(history, business.about) : 0;
  let offered = false, declined = false, afterOffer = false;
  for (const turn of history.slice(since)) {
    if (turn.role === "assistant") { afterOffer = OFFER_SHOWN.test(turn.text); offered ||= afterOffer; continue; }
    if (refuses(turn.text, afterOffer)) declined = true;
    else if (wants(turn.text) || (afterOffer && YES_WORD.test(turn.text))) declined = false;
    afterOffer = false;
  }
  const said = message.trim(), held = heldAsk(history, business), needs = PLAN_NEED.test(said) || PLAN_NEED.test(held);
  if (refuses(said, afterOffer)) return { offered, declined: true, asked: false, needs };
  const asked = wants(said) || (afterOffer && YES_WORD.test(said)) || wants(held);
  return { offered, declined, asked, ...(!asked && afterOffer && ABOUT_OFFER.test(said) ? { replying: true } : {}), needs };
}

/*
 * 계획서 카드 표(data/talk/plan-card.json) — 만들어 달라는 말 · 카드를 가리키는 문장. 사업마다 다른 규칙 없음
 */
type PlanCardTable = { planCard: string; card: string; cardAct: string; otherCard: string; make: string; how: string; instead: string; describe: string };
const CARD_TABLE = planCardRaw as unknown as PlanCardTable;
const PLAN_CARD = new RegExp(CARD_TABLE.planCard), ANY_CARD = new RegExp(CARD_TABLE.card), CARD_ACT = new RegExp(CARD_TABLE.cardAct), OTHER_CARD = new RegExp(CARD_TABLE.otherCard);
// 카드 자리 낱말(앞에서 · 위에 · 이미) · 보였다는 낱말(띄 · 보여 드) — 모든 카드의 '카드 자리' 규칙과 같은 표(data/talk/card-said-where.json)
const EARLIER = CARD_EARLIER, SHOWN = CARD_SHOWN, MAKE = new RegExp(CARD_TABLE.make), HOW = new RegExp(CARD_TABLE.how);
/** 계획서 카드를 낸 차례의 글이 비었을 때 한 줄 — 카드 자리 표의 계획서 카드 줄 */
const PLAN_LEAD = cardLead("confirm-plan");
/** 계획서를 만들어 달라는 말 — 계획서 낱말 + 만들기 낱말, 거절 · 방법 · 양식을 묻는 말은 아니다 */
const asksPlan = (text: string) => wants(text) && MAKE.test(text) && !HOW.test(text);

/**
 * 이번 차례가 계획서를 만들어 달라는 차례인가 — 그 차례에는 카드가 꼭 나온다(AI 가 make_plan 을 부르지 않아도 차례 끝에 코드가).
 * 직접 말함('사업계획서 만들어 줘') · 권유 바로 뒤 '응' · 사업 바꾸기 물음이 멈춘 그 부탁을 [새 사업으로]로 이은 차례. 계획서를 묻기만 하는 말('계획서 어떻게 써?')은 아니다
 */
export function planRequested(history: History, message: string, business?: CurrentBusiness): boolean {
  const said = message.trim(), last = history.at(-1);
  const afterOffer = last?.role === "assistant" && OFFER_SHOWN.test(last.text);
  if (refuses(said, afterOffer)) return false;
  return asksPlan(said) || (afterOffer && YES_WORD.test(said)) || asksPlan(heldAsk(history, business));
}

/** 글에서 고른 문장을 지운다(줄 · 문단 모양은 그대로). drop 은 문장마다, 앞에서 지운 문장이 있었나를 함께 받는다 */
function dropSentences(text: string, drop: (sentence: string, dropped: boolean) => boolean): string {
  let dropped = false;
  return text.split(/(\n[ \t]*\n)/).map((block) => block.split("\n").map((line) => {
    const lead = line.match(/^\s*/)?.[0] ?? "";
    const sentences = line.trim().split(/(?<=[.!?。])\s+/);
    const left = sentences.filter((sentence) => { const out = drop(sentence, dropped); dropped ||= out; return !out; });
    return left.length === sentences.length ? line : left.length ? `${lead}${left.join(" ")}` : null;
  }).filter((line): line is string => line !== null).join("\n")).join("").replace(/\n{3,}/g, "\n\n").trim();
}
/** 카드를 누르라 · 띄웠다는 '카드' 문장(다른 카드 이름 없이) — '카드 매출' 같은 말은 아니다 */
const cardTalk = (sentence: string) => ANY_CARD.test(sentence) && !OTHER_CARD.test(sentence) && (CARD_ACT.test(sentence) || (EARLIER.test(sentence) && SHOWN.test(sentence)));
/** 계획서 카드를 가리키는 문장인가 — '계획서 카드' · 계획서 + 카드 누르기 · '계획서는 앞에서 이미 띄웠어요' · 그런 문장 뒤(또는 계획서 이야기 차례)의 카드 문장 */
const pointsAtPlan = (sentence: string, after: boolean) => PLAN_CARD.test(sentence) || (PLAN_WORD.test(sentence) && cardTalk(sentence)) || (PLAN_WORD.test(sentence) && EARLIER.test(sentence) && SHOWN.test(sentence)) || (after && cardTalk(sentence));
const isPlanCard = (card: TalkCard) => card.kind === "confirm-plan" || (card.kind === "result" && card.what === "plan");

/**
 * 계획서 카드를 내는 한 길 — make_plan 과 차례 끝 보장(settle)이 같이 쓴다.
 * 사업 바꾸기 물음이 먼저(같은 한 문 — 물으면 asked) · 계획서가 있으면 그 결과 카드 · 없으면 고르는 옵션 카드. gate 가 막으면(손님이 원하지 않은 차례) 그 결과
 */
type PlanCardOut = { result: unknown; shown: boolean; asked?: boolean };
async function showPlanCard(context: TalkToolContext, input: Record<string, unknown>, callId: string, gate: (business: TalkBusiness) => Record<string, unknown> | null): Promise<PlanCardOut> {
  // 이번 말이 저장된 사업과 다른 사업이면 계획서 카드 대신 한 번 묻는다 — 기본 도구와 같은 한 문(lib/talk/tools.ts businessSwitchStep · 2026-12-13)
  const step = await businessSwitchStep(context, input, { legacy: true });
  if (step?.kind === "ask" || step?.kind === "refuse") return { result: step.result, shown: false, asked: step.kind === "ask" };
  const now = await loadBusiness(context.store, context.ownerHash, context.planId);
  if (!now) return { result: noBusiness, shown: false };
  if (now.business.hasPlan) { context.emit({ type: "card", card: resultCard("plan", now.business.planId, "", callId) }); return { result: { shown: "existing plan card", started: false }, shown: true }; }
  const refused = gate(now.business);
  if (refused) return { result: refused, shown: false };
  if (!now.business.ready) return { result: { error: "the business is not described enough yet - ask what business it is first" }, shown: false };
  context.turn?.say.push(CARD_LEAD.planOffer);
  context.emit({ type: "card", card: { kind: "confirm-plan", id: callId, planId: now.business.planId, title: "사업계획서", line: "지금까지 이야기한 내용으로 만들어요.", revision: now.business.revision, optional: true } });
  return { result: { shown: "option card", started: false, note: "This is an option, not a step. Writing and payment start only if the founder presses the card's button. If they do not need it they just keep talking - carry on with them either way." }, shown: true };
}

/*
 * 손님이 받아들인 AI 의 정의 — 사업화 · 아이디어 답(계획서 권유가 든 글) 바로 뒤에 손님이 계획서를 원하면("그걸로 계획서 만들어 줘" · 권한 뒤 "응"),
 * 그 AI 글을 손님이 고른 말로 본다. save_facts 의 근거 대조에만 쓴다(context.adopted — 전화 · 서류 · 기억의 대조는 그대로 손님 말만).
 * 계획서를 원하지 않았거나 바로 앞 AI 글에 권유가 없으면 빈 목록. 규칙 시험: scripts/talk-business-special.test.ts
 */
export function adoptedWords(history: readonly TalkHistoryTurn[], message: string): string[] {
  const last = history.at(-1);
  if (!last || last.role !== "assistant" || !OFFER_SHOWN.test(last.text)) return [];
  return planOfferState(history, message).asked ? [last.text] : [];
}

const noBusiness = NO_BUSINESS;

function optionalMakePlan(base: TalkTool, offer: PlanOffer & { hadBusiness: boolean }): TalkTool {
  return {
    ...base,
    when: "they ask for a business plan (in words or by saying yes to your offer), or - at most once - when they talk about their own business, starting one, a loan, investors or a government support program. Not in the turn where a business is first described, unless that message is about a loan, investors or a support program",
    description: "Show the business plan as an option card with one button (its price is shown on the card). Nothing is written and nothing is charged unless the founder presses it; they can ignore it and keep talking. Do not say the plan is being written. It is refused when they did not ask for it in the turn a business was first described (unless that message is about a loan, investors or a support program), after it was already offered, or after they declined - then simply carry on with the conversation.",
    async run(context, input, callId) {
      const out = await showPlanCard(context, input, callId, (business) => {
        // 이 차례에 [새 사업으로]를 골랐으면(글 답 — 도구 안에서 바뀜) 새 사업의 이야기로 다시 센다. 버튼 답은 대화 API 가 이미 새 사업으로 셌다
        const gate = context.businessSwitch === "new" ? { ...planOfferState(context.history ?? [], context.turn?.message ?? "", business), hadBusiness: offer.hadBusiness } : offer;
        // 코드 문 — 손님이 원하지 않았으면 첫 문장 차례 · 권한 뒤 · 거절 뒤에는 내지 않는다(지침과 상관없이)
        if (gate.asked || gate.replying) return null;
        if (!gate.hadBusiness && !gate.needs) return { shown: 0, refused: "first description", note: "Not shown: the founder only described the business. The plan is an option they can ask for later - do not mention it now. Keep talking and offer the work you can do with your tools." };
        if (gate.declined) return { shown: 0, refused: "declined", note: "Not shown: the founder said they do not want the plan. Do not bring it up again unless they ask; help with what they asked and carry on." };
        // 화면에 없는 카드를 가리키지 않게 — 이 차례에는 카드가 없다고 밝힌다(2026-12-13 운영: 이 메모 뒤 "계획서 카드는 앞에서 이미 띄웠어요. 그 카드를 눌러 주시면 …")
        if (gate.offered) return { shown: 0, refused: "already offered", note: "Not shown: the plan was already offered earlier for this business and the founder did not ask for it now. No plan card is on screen this turn - do not point to a card or say one was shown. Carry on with the conversation; if they want the plan they can simply ask for it." };
        return null;
      });
      return out.result;
    },
    /*
     * 차례 끝 보장 — 계획서를 만들어 달라는 차례인데 이 차례에 계획서 카드가 없으면 같은 길(showPlanCard)로 낸다. 답이 계획서 카드를 가리키는데 카드가 없으면 —
     * 계획서 이야기 차례(원함 · 권유를 두고 되물음)면 내고, 아니면 그 문장을 뺀다. 사업 바꾸기 물음을 기다리는 동안이면 다시 묻는다(카드보다 사업이 먼저).
     * 코드가 카드를 낸 뒤의 '앞에서 · 위에 띄웠다' 문장은 모든 카드의 한 곳(엔진 확정 답 lib/talk/card-said-where.ts)이 고친다 — 여기서는 글이 비지 않게만.
     * 규칙 시험: scripts/rule-plan-card-this-turn.test.ts · scripts/rule-card-said-where.test.ts
     */
    async settle(context, turn) {
      if (turn.cards.some(isPlanCard)) return null;
      const history = context.history ?? [], message = context.turn?.message ?? "";
      const now = context.planId ? await loadBusiness(context.store, context.ownerHash, context.planId) : null;
      const state = planOfferState(history, message, now?.business ?? null);
      const requested = planRequested(history, message, now?.business ?? null);
      const waiting = Boolean(pendingSwitch(history)) && !context.businessSwitch;
      // 계획서 이야기 차례 — 다른 카드를 함께 낸 차례는 '카드' 한 낱말 문장을 그 카드의 것으로 둔다
      const about = (requested || state.asked || Boolean(state.replying) || waiting) && !turn.cards.length;
      let pointed = false;
      dropSentences(turn.reply, (sentence, after) => { const hit = pointsAtPlan(sentence, after || about); pointed ||= hit; return hit; });
      // 카드를 낼 수 없는 차례 — 가리키는 문장을 빼고, 글이 비면 표의 한 줄(사업을 아직 모르면 무엇이 필요한지)
      const drop = (empty: string) => ({ fix: (text: string) => dropSentences(text, (sentence, after) => pointsAtPlan(sentence, after || about)) || empty });
      if (turn.choices) return pointed ? drop(CARD_TABLE.instead) : null;
      if (!requested && !(pointed && (state.asked || state.replying || waiting))) return pointed ? drop(CARD_TABLE.instead) : null;
      const out = await showPlanCard(context, {}, `plan-settle-${turn.called.length}-${Date.now().toString(36)}`, () => null);
      if (out.asked) return { asked: true };
      // 코드가 카드를 냈다 — 그 뒤의 '앞에서 · 위에 띄웠다'는 모든 카드의 한 곳(엔진 lib/talk/card-said-where.ts)이 고친다. 여기서는 글이 비지 않게만(말 없이 끝난 차례의 예전 계획서 카드)
      if (out.shown) return { fix: (text) => text.trim() ? text : PLAN_LEAD };
      return pointed ? drop(requested ? CARD_TABLE.describe : CARD_TABLE.instead) : null;
    },
  };
}

const MAKE_HOMEPAGE: TalkTool = {
  name: "make_homepage", status: "ready", activity: STATUS_WORDS.command,
  when: "the founder wants a homepage (홈페이지 · 웹사이트 · 가게 페이지) or its design (look, colors, first screen) for the business, wants to see theirs, or agrees when you offer one",
  description: "Open the business's homepage: the one already made, or a new draft built from what is known so far (the service fills the rest with its guesses). Its design - look, colors, photos, first screen - is made and changed in that same screen. Shows one card that opens it; looking at it is free, and editing or publishing are done (and paid) inside that screen. Nothing is published by this. Do not say it is finished or published - say it opens from the card.",
  input_schema: { type: "object", properties: {} },
  async run(context, _input, callId) {
    const now = await loadBusiness(context.store, context.ownerHash, context.planId);
    if (!now) return noBusiness;
    // 기존 홈페이지 길의 조건 그대로(app/api/plan/landing) — 대표 상품 · 고객이 짐작으로라도 있어야 초안이 선다
    const readiness = planLandingReadiness({ planTitle: now.plan.title, business: {}, answers: now.plan.answers, contactEmail: "" });
    if (!readiness.ready) return { error: "not enough for a homepage yet", missing: readiness.missing, note: "Ask the founder for the missing thing in one short line, then call this again." };
    if (CARD_LEAD.homepage) context.turn?.say.push(CARD_LEAD.homepage);
    context.emit({ type: "card", card: resultCard("homepage", now.business.planId, "", callId) });
    return { shown: "homepage card", note: "The draft is built when the founder opens the card (free to look at). Design changes, editing and publishing happen in that screen and are paid there - do not quote prices unless asked. It is not published." };
  },
};

function optionalShowCard(base: TalkTool): TalkTool {
  return {
    ...base,
    when: `${base.when}, or 모음함 (everything made so far)`,
    description: `${base.description} Also \`files\`: 모음함, where the plan and the homepage made so far are kept together.`,
    input_schema: { type: "object", properties: { what: { type: "string", enum: ["plan", "direction", "files"] } }, required: ["what"] },
    async run(context, input, callId) {
      if (input.what !== "files") return base.run!(context, input, callId);
      context.emit({ type: "card", card: resultCard("files", context.planId ?? "files", "", callId) });
      if (CARD_LEAD.files) context.turn?.say.push(CARD_LEAD.files);
      return { shown: "files" };
    },
  };
}

/** 옵션 모드의 도구 — make_plan · show_card 를 바꾸고 make_homepage 를 make_plan 뒤에 더한다 · save_facts 에 첫마디 문을 건다 */
export function planOptionalTools(base: readonly TalkTool[], offer: PlanOffer & { hadBusiness: boolean }): TalkTool[] {
  return base.flatMap((tool) => tool.name === "make_plan" ? [optionalMakePlan(tool, offer), MAKE_HOMEPAGE]
    : tool.name === "show_card" ? [optionalShowCard(tool)]
    // 이 사업의 첫마디 차례 — 저장 · 짐작을 말하지 않는다(lib/talk/biz-opening.ts · 2026-12-11 점검 19차 2)
    : tool.name === "save_facts" ? [withBusinessOpening(tool)]
    : [tool]);
}

/** 다시 들어왔을 때 — 계획서가 없어도 다음 일은 대신 해 드리는 일(계획서로 이끌지 않는다). 계획서가 있으면 지금 그대로 */
export function planOptionalResume(business: TalkBusiness | null): TalkResume | null {
  return talkResume(business);
}
