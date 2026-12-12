import { STATUS_WORDS } from "../agent/status-words";
import { planLandingReadiness } from "../landing/from-plan";
import { loadBusiness, type TalkBusiness } from "./business";
import { TALK_RULES } from "./prompt";
import type { TalkHistoryTurn } from "./protocol";
import { talkResume, type TalkResume } from "./resume";
import { businessSwitchStep, NO_BUSINESS, resultCard, type TalkTool } from "./tools";
import { withBusinessOpening } from "./biz-opening";
import { CARD_LEAD } from "./card-text";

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
 * 규칙 시험: scripts/talk-plan-optional.test.ts · scripts/talk-general-assistant.test.ts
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
export function planOfferState(history: readonly TalkHistoryTurn[], message: string): PlanOffer {
  let offered = false, declined = false, afterOffer = false;
  for (const turn of history) {
    if (turn.role === "assistant") { afterOffer = OFFER_SHOWN.test(turn.text); offered ||= afterOffer; continue; }
    if (refuses(turn.text, afterOffer)) declined = true;
    else if (wants(turn.text) || (afterOffer && YES_WORD.test(turn.text))) declined = false;
    afterOffer = false;
  }
  const said = message.trim(), needs = PLAN_NEED.test(said);
  if (refuses(said, afterOffer)) return { offered, declined: true, asked: false, needs };
  const asked = wants(said) || (afterOffer && YES_WORD.test(said));
  return { offered, declined, asked, ...(!asked && afterOffer && ABOUT_OFFER.test(said) ? { replying: true } : {}), needs };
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
      // 이번 말이 저장된 사업과 다른 사업이면 계획서 카드 대신 한 번 묻는다 — 기본 도구와 같은 한 문(lib/talk/tools.ts businessSwitchStep · 2026-12-13)
      const step = await businessSwitchStep(context, input, { legacy: true });
      if (step?.kind === "ask" || step?.kind === "refuse") return step.result;
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      if (!now) return noBusiness;
      if (now.business.hasPlan) { context.emit({ type: "card", card: resultCard("plan", now.business.planId, "", callId) }); return { shown: "existing plan card", started: false }; }
      // 코드 문 — 손님이 원하지 않았으면 첫 문장 차례 · 권한 뒤 · 거절 뒤에는 내지 않는다(지침과 상관없이)
      if (!offer.asked && !offer.replying) {
        if (!offer.hadBusiness && !offer.needs) return { shown: 0, refused: "first description", note: "Not shown: the founder only described the business. The plan is an option they can ask for later - do not mention it now. Keep talking and offer the work you can do with your tools." };
        if (offer.declined) return { shown: 0, refused: "declined", note: "Not shown: the founder said they do not want the plan. Do not bring it up again unless they ask; help with what they asked and carry on." };
        if (offer.offered) return { shown: 0, refused: "already offered", note: "Not shown: the plan was already offered in this conversation. Do not offer it again unless the founder asks; carry on with the conversation." };
      }
      if (!now.business.ready) return { error: "the business is not described enough yet - ask what business it is first" };
      context.turn?.say.push(CARD_LEAD.planOffer);
      context.emit({ type: "card", card: { kind: "confirm-plan", id: callId, planId: now.business.planId, title: "사업계획서", line: "지금까지 이야기한 내용으로 만들어요.", revision: now.business.revision, optional: true } });
      return { shown: "option card", started: false, note: "This is an option, not a step. Writing and payment start only if the founder presses the card's button. If they do not need it they just keep talking - carry on with them either way." };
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
