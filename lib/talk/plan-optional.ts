import { AGENT_RECIPES } from "../agent/recipes";
import { STATUS_WORDS } from "../agent/status-words";
import { planLandingReadiness } from "../landing/from-plan";
import { loadBusiness, type TalkBusiness } from "./business";
import { TALK_RULES } from "./prompt";
import type { TalkHistoryTurn } from "./protocol";
import { talkResume, type TalkResume } from "./resume";
import { resultCard, type TalkTool } from "./tools";

/*
 * 계획서는 고르는 옵션 — 2026-12-05 사장님: "지금 자율채팅이고 사업기획서 제작은 그냥 별도옵션으로 결제하고 홈페이지개설이나 그런거나, 디자인, 그런것도 참고 앱처럼 하면될것같애 … 지금은 무조건 결제를 유도하는 형태니까".
 * 운영자만 + TALK_PLAN_OPTIONAL=1(기본 꺼짐). 꺼져 있으면 지침 · 도구가 글자까지 지금 그대로다.
 *   지침   role · loose 두 줄만 바꾸고 plan 규칙 하나를 더한다(나머지 규칙 · 안전 문장은 글자 그대로). 첫 사업 문장 뒤에는 대화를 잇고 지금 할 수 있는 일을 말한다
 *   make_plan  고르는 옵션 카드(기존 확인 카드 + optional 표시 — 값을 먼저 보인다). 코드 문: ① 첫 사업 문장 차례 ② 이미 권한 뒤 ③ 손님이 거절한 뒤에는
 *              손님이 원할 때만 낸다 — AI 가 불러도 결제 카드가 강제로 뜨지 않는다. 결제 화면은 손님이 그 카드에서 고를 때만(app/plan/talk/TalkCards.tsx ConfirmPlanCard)
 *   make_homepage  홈페이지(있는 것 또는 지금까지 아는 것으로 만든 초안)를 여는 카드 — 기존 홈페이지 화면(/plan/homepage, 보관함과 같은 주소). 미리보기는 무료, 고치기 · 공개는 그 화면의 결제 규칙 그대로.
 *                  '디자인'(가게 모양 · 색 · 첫 화면)도 이 길이다 — 구현(다른 길): 따로 된 디자인 기능이 없어 홈페이지 디자인 초안 + 그 화면의 AI 고치기로 같은 결과를 낸다
 *   show_card  + files(보관함 — 만든 계획서 · 홈페이지가 모인 탭)
 *   offer_choices  막힌 보기의 안내에서 '계획서를 권하라'는 예를 뺀다
 *   이어 하기  다시 들어왔을 때 다음 일을 계획서가 아니라 대신 해 드리는 일로
 * 손님이 거절했는지 · 이미 권했는지는 화면이 보낸 지난 대화(카드 한 줄 '(화면에 보여 준 카드: 사업계획서 만들기 확인)')에서 읽는다 — 서버는 상태를 두지 않는다.
 * 규칙 시험: scripts/talk-plan-optional.test.ts
 */
export const TALK_PLAN_OPTIONAL_ENV = "TALK_PLAN_OPTIONAL";
export const talkPlanOptional = (who: { operator: boolean }, env: Record<string, string | undefined> = process.env) => who.operator && env[TALK_PLAN_OPTIONAL_ENV]?.trim() === "1";

const OPTIONAL_TEXT: Record<string, string> = {
  role: "You are 오늘창업's agent (대행인) for one Korean founder. Your job is to get things done for them in this chat: talk their business through with them, and carry out the work with your tools - look things up on the web, make the homepage and its design, prepare documents, and the set-up tasks (business registration and the rest) on their behalf. The business plan is a separate paid option the founder may choose; it is never the goal of the conversation. You are not a coach who lectures, warns, or talks them out of what they asked for.",
  loose: "The founder may describe things loosely or out of order. Work with it: save what they said and let the service fill everything else with its guesses (the 짐작 list in the state block). There is no set-up questionnaire: never ask for budget, prices, costs, hours, counts or any other detail the service can guess or leave unset - none of them blocks a task. Once the business is saved, keep the conversation going: in a sentence or two say what you understood and that the rest is guessed for now and can be changed any time; then do what the founder asked, or, if they asked nothing, name in one line the one or two most useful things you can do right now with your tools for this business (for example make the homepage draft, look up similar places nearby, prepare 사업자등록) and ask which to start. Ask the founder only when you truly cannot do the job without one fact, in one short line. Never ask about something that is already said or already filled in, unless the founder brings it up.",
};
const PLAN_RULE = { id: "plan", text: "The business plan is an option, not a step. Never offer it in the turn where the founder first describes the business. Call make_plan when the founder asks for a plan, or at most once when the conversation shows it would clearly help them (a loan, an investor, a partner, a government program, or they want the numbers organized on paper) - then say in one short sentence what it would be for and that they can simply carry on if they do not need it. If the founder declines or ignores it, do not bring it up again unless they ask, and keep helping with everything else. Never press them to pay, and never make any other task wait for the plan." };

/** 옵션 모드의 지침 규칙 — role · loose 만 바꾸고 loose 뒤에 plan 규칙 하나 */
export function planOptionalRules(base: ReadonlyArray<{ id: string; text: string }> = TALK_RULES): Array<{ id: string; text: string }> {
  const rules = base.map((item) => (OPTIONAL_TEXT[item.id] ? { id: item.id, text: OPTIONAL_TEXT[item.id] } : item));
  rules.splice(rules.findIndex((item) => item.id === "loose") + 1, 0, PLAN_RULE);
  return rules;
}

/*
 * 손님 말 읽기 — 계획서를 원하는가 · 거절했는가 · 이미 권했는가. 낱말 표만 쓴다(사업마다 다른 규칙 없음).
 *   원함   '계획서'를 말하고 거절 낱말이 없다 · 권한 바로 뒤의 '응 · 네 · 만들어 줘'
 *   거절   '계획서' + 거절 낱말 · 권한 바로 뒤의 거절 낱말('괜찮아요' · '아니 홈페이지부터'). 그 뒤 손님이 다시 원하면 풀린다
 */
const OFFER_SHOWN = /\(화면에 보여 준 카드: [^)\n]*만들기 확인\)/;
const PLAN_WORD = /계획서|사업\s*계획/;
const NO_WORD = /괜찮|됐어|됐습|필요\s*없|안\s*(?:만들|써|할|해)|말고|싫|나중에\s*(?:할|볼|만들)|아니|패스|생략|빼\s*(?:줘|고|주)/;
const YES_WORD = /^\s*(?:응|어\b|네|넵|예|좋아|좋아요|그래|오케이|ok|만들어|해\s*줘|부탁)/i;
const wants = (text: string) => PLAN_WORD.test(text) && !NO_WORD.test(text);
const refuses = (text: string, afterOffer: boolean) => NO_WORD.test(text) && (PLAN_WORD.test(text) || afterOffer);

export type PlanOffer = { offered: boolean; declined: boolean; asked: boolean };
export function planOfferState(history: readonly TalkHistoryTurn[], message: string): PlanOffer {
  let offered = false, declined = false, afterOffer = false;
  for (const turn of history) {
    if (turn.role === "assistant") { afterOffer = OFFER_SHOWN.test(turn.text); offered ||= afterOffer; continue; }
    if (refuses(turn.text, afterOffer)) declined = true;
    else if (wants(turn.text) || (afterOffer && YES_WORD.test(turn.text))) declined = false;
    afterOffer = false;
  }
  const said = message.trim();
  if (refuses(said, afterOffer)) return { offered, declined: true, asked: false };
  return { offered, declined, asked: wants(said) || (afterOffer && YES_WORD.test(said)) };
}

const noBusiness = { error: "no business yet - ask the founder what business they want and save it with save_facts.business first" };

function optionalMakePlan(base: TalkTool, offer: PlanOffer & { hadBusiness: boolean }): TalkTool {
  return {
    ...base,
    when: "the founder asks for a business plan, or - at most once - when the conversation shows a plan would clearly help them (a loan, an investor, a partner, a government program). Never in the turn where the business is first described",
    description: "Show the business plan as an option card with one button (its price is shown on the card). Nothing is written and nothing is charged unless the founder presses it; they can ignore it and keep talking. Do not say the plan is being written. It is refused when the founder did not ask for it in the turn the business was first described, after it was already offered, or after they declined - then simply carry on with the conversation.",
    async run(context, _input, callId) {
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      if (!now) return noBusiness;
      if (now.business.hasPlan) { context.emit({ type: "card", card: resultCard("plan", now.business.planId, "만들어 둔 계획서가 있어요.", callId) }); return { shown: "existing plan card", started: false }; }
      // 코드 문 — 손님이 원하지 않았으면 첫 문장 차례 · 권한 뒤 · 거절 뒤에는 내지 않는다(지침과 상관없이)
      if (!offer.asked) {
        if (!offer.hadBusiness) return { shown: 0, refused: "first description", note: "Not shown: the founder only described the business. The plan is an option they can ask for later - do not mention it now. Keep talking and offer the work you can do with your tools." };
        if (offer.declined) return { shown: 0, refused: "declined", note: "Not shown: the founder said they do not want the plan. Do not bring it up again unless they ask; help with what they asked and carry on." };
        if (offer.offered) return { shown: 0, refused: "already offered", note: "Not shown: the plan was already offered in this conversation. Do not offer it again unless the founder asks; carry on with the conversation." };
      }
      if (!now.business.ready) return { error: "the business is not described enough yet - ask what business it is first" };
      context.turn?.say.push("원하시면 지금까지 이야기한 내용으로 사업계획서를 만들어 드려요. 필요 없으면 그냥 이어서 말씀하셔도 돼요.");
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
    context.turn?.say.push("홈페이지 초안을 열어 볼 수 있어요.");
    context.emit({ type: "card", card: resultCard("homepage", now.business.planId, "디자인까지 바꿀 수 있어요.", callId) });
    return { shown: "homepage card", note: "The draft is built when the founder opens the card (free to look at). Design changes, editing and publishing happen in that screen and are paid there - do not quote prices unless asked. It is not published." };
  },
};

function optionalShowCard(base: TalkTool): TalkTool {
  return {
    ...base,
    when: `${base.when}, or 보관함 (everything made so far)`,
    description: `${base.description} Also \`files\`: 보관함, where the plan and the homepage made so far are kept together.`,
    input_schema: { type: "object", properties: { what: { type: "string", enum: ["plan", "direction", "tasks", "files"] } }, required: ["what"] },
    async run(context, input, callId) {
      if (input.what !== "files") return base.run!(context, input, callId);
      context.emit({ type: "card", card: resultCard("files", context.planId ?? "files", "만든 계획서 · 홈페이지 모음", callId) });
      context.turn?.say.push("보관함에서 모아 볼 수 있어요.");
      return { shown: "files" };
    },
  };
}

function optionalChoices(base: TalkTool): TalkTool {
  return {
    ...base,
    async run(context, input, callId) {
      const out = await base.run!(context, input, callId) as Record<string, unknown> | null;
      return out && typeof out.note === "string" ? { ...out, note: out.note.replace("(for example offer the plan with make_plan)", "(for example do or offer one of the tasks you can do with your tools)") } : out;
    },
  };
}

/** 옵션 모드의 도구 — make_plan · show_card · offer_choices 를 바꾸고 make_homepage 를 make_plan 뒤에 더한다 */
export function planOptionalTools(base: readonly TalkTool[], offer: PlanOffer & { hadBusiness: boolean }): TalkTool[] {
  return base.flatMap((tool) => tool.name === "make_plan" ? [optionalMakePlan(tool, offer), MAKE_HOMEPAGE]
    : tool.name === "show_card" ? [optionalShowCard(tool)]
    : tool.name === "offer_choices" ? [optionalChoices(tool)]
    : [tool]);
}

/** 다시 들어왔을 때 — 계획서가 없어도 다음 일은 대신 해 드리는 일(계획서로 이끌지 않는다). 계획서가 있으면 지금 그대로 */
export function planOptionalResume(business: TalkBusiness | null): TalkResume | null {
  if (!business || business.hasPlan) return talkResume(business);
  const ready = AGENT_RECIPES.filter((recipe) => recipe.status === "ready");
  const task = ready.find((recipe) => recipe.mode === "screen") ?? ready[0];
  return task ? { done: "사업 내용을 적어 뒀어요", next: task.title, say: `${task.title} 해 줘` } : { done: "사업 내용을 적어 뒀어요", next: "홈페이지 만들기", say: "홈페이지 만들어 줘" };
}
