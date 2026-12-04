import { displayValue, keyFields, prepareFields, VAULT_LABEL } from "../agent/fill";
import { IDENTITY_METHODS } from "../agent/identity";
import { agentBoardHref, agentTaskHref } from "../agent/links";
import { AGENT_RECIPES } from "../agent/recipes";
import { remoteRecipe } from "../agent/remote/service";
import type { AgentRecipe } from "../agent/types";
import { autoVault, koreaToday } from "../agent/vault";
import { readCoach } from "../plan-builder/coach";
import type { ServerPlan } from "../plan-builder/plan-server-store";
import type { ToolDefinition } from "../llm/tool-turn";
import { loadBusiness, saveFacts, startBusiness, type BusinessStore, type TalkBusiness } from "./business";
import { detectPii, PII_LABEL } from "./pii";
import type { TalkCard, TalkEvent, TalkResultKind } from "./protocol";

/*
 * 자율 채팅의 도구 표 — Claude 가 부를 수 있는 일을 한 줄에 하나씩. 전부 이미 있는 기능을 감싼다(새 업무 로직 없음).
 * 지침의 '도구' 부분은 이 표에서 조립한다(lib/talk/prompt.ts) — 도구를 더하거나 열면(status ready) 지침이 따라 바뀐다.
 *   ready  Claude 에게 도구로 준다
 *   soon   자리만 있다 — Claude 에게 주지 않고, 지침에 '준비 중'으로만 적는다. main 에 그 기능이 들어오면 run 을 달고 status 를 ready 로 바꾼다
 * 규칙(scripts/talk-engine.test.ts):
 *   save_facts    손님이 실제로 한 말(근거 구절이 손님 말 안에 있음)만 저장 · 개인 식별 정보는 거절 · 기존 저장 함수로만
 *   prepare_task  아무것도 시작하지 않는다 — 값 요약 카드만. 준비 중인 일에는 카드가 없다
 *   make_plan     확인 카드만 — 손님이 [만들기]를 눌러야 기존 작성 흐름이 시작된다
 *   카드 · 보기는 여기서만 만든다(AI 가 말로 지어내지 않는다). 카드마다 단추 하나
 *   본인확인 정보(이름 · 생년월일 · 휴대폰)  도구의 입력 · 결과 어디에도 값이 없다 — AI 가 아는 것은 '받았다 / 아직'뿐(context.identitySaved). 받는 것은 작업 카드의 전용 입력 카드
 */
export type TalkToolContext = {
  ownerHash: string;
  /** 지금 사업 — save_facts 가 사업을 만들면 바뀐다 */
  planId: string | null;
  /** 손님이 이 대화에서 한 말(이번 말 포함) — 근거 구절을 견주는 데만 쓴다 */
  said: string[];
  store: BusinessStore;
  /** 이 계정이 서버에서 대신 진행할 수 있는가(작업 서버 켜짐 + 운영자) */
  remoteAvailable: boolean;
  now: () => Date;
  emit(event: TalkEvent): void;
  /** 본인확인 정보를 받았는가 — 값은 오지 않는다(금고에 줄이 있는지만). 없으면 '모름' */
  identitySaved?: () => Promise<boolean>;
  /** 손님이 맡긴 본인확인 정보를 지운다 — 지웠으면 true */
  forgetIdentity?: () => Promise<boolean>;
  /** 바로 앞 AI 차례에 화면에 보인 보기 칩 — 같은 보기를 잇달아 두 번 내지 않는다 */
  lastChoices?: string[];
  /**
   * 이번 차례의 기록(엔진이 만든다) — AI 가 말 없이 도구만 불렀을 때 화면에 보일 한 줄을 도구 결과에서 조립한다.
   * say: 도구가 한 일의 한 줄(저장했어요 · 카드의 한 줄 …) · question: 보기 칩에 딸린 질문 문장 · cards: 이번 차례에 낸 카드 수
   */
  turn?: { say: string[]; question: string; cards: number };
};
export type TalkTool = {
  name: string;
  status: "ready" | "soon";
  /** 지침에 들어가는 한 줄(언제 부르는지) */
  when: string;
  description: string;
  input_schema: Record<string, unknown>;
  /** 부르면 AI 차례가 끝난다(보기 칩) — 결과를 다시 주려고 AI 를 한 번 더 부르지 않는다 */
  ends?: boolean;
  run?(context: TalkToolContext, input: Record<string, unknown>, callId: string): Promise<unknown>;
};

const text = (value: unknown, max = 1200) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");
const squash = (value: string) => value.replace(/[\s.,!?~·"'“”‘’()]/g, "");
/** 근거 구절이 손님 말 안에 있는가 — 띄어쓰기 · 문장부호는 뜻을 바꾸지 않는다 */
export function saidByFounder(quote: string, said: readonly string[]): boolean {
  const needle = squash(quote);
  return needle.length >= 1 && said.some((line) => squash(line).includes(needle));
}
export const sameChoices = (a: readonly string[], b: readonly string[] | undefined) => Boolean(b?.length) && a.length === b!.length && a.every((option) => b!.some((other) => squash(other) === squash(option)));
const compact = (business: TalkBusiness) => ({
  planId: business.planId, name: business.title,
  said: business.known.map((row) => `${row.label}: ${row.value}`),
  guessed_by_service: business.guessed.map((row) => `${row.label}: ${row.value}`),
  still_open: business.open.slice(0, 3).map((ask) => ({ key: ask.key, question: ask.question, choices: ask.choices })),
  direction_ready: business.hasDirection, plan_exists: business.hasPlan,
});
const resultHref: Record<TalkResultKind, (planId: string) => string> = {
  plan: (planId) => `/plan/document?planId=${encodeURIComponent(planId)}`,
  direction: (planId) => `/plan/studio?planId=${encodeURIComponent(planId)}`,
  tasks: (planId) => agentBoardHref(planId),
};
const RESULT_TITLE: Record<TalkResultKind, string> = { plan: "사업계획서", direction: "사업 방향", tasks: "대신 해 드리는 일" };
const noBusiness = { error: "no business yet - ask the founder what business they want and save it with save_facts.business first" };

export function resultCard(what: TalkResultKind, planId: string, line: string, id: string): TalkCard {
  return { kind: "result", id, planId, what, title: RESULT_TITLE[what], line, href: resultHref[what](planId) };
}

/** 일 하나의 값 요약 카드 — 준비 화면 · 작업 서버로 가는 값과 같은 함수(autoVault + prepareFields)에서 나온다 */
/** 손님이 직접 하는 것 — 본인확인을 서버가 대신 하는 일이면 '로그인'이 '앱에서 승인'으로 바뀐다 */
const founderActions = (recipe: AgentRecipe, app: string | null | undefined) => (app ? recipe.customerActions.map((action) => (/로그인|인증/.test(action) ? `${app} 승인` : action)) : recipe.customerActions);
export function taskCard(recipe: AgentRecipe, plan: Pick<ServerPlan, "id" | "title" | "answers">, today: string, remoteAvailable: boolean, id: string): Extract<TalkCard, { kind: "task" }> {
  const auto = autoVault(plan, today);
  const fields = prepareFields(recipe, auto.vault, { basis: auto.basis, notApplicable: auto.notApplicable });
  // 손님이 정하지 않은 이름(첫 말에서 서비스가 지은 이름)은 상호 줄에 '짐작' 표시 — 손님이 이름을 말하거나 고치면(nameConfirmed) 사라진다
  const nameGuessed = readCoach(plan.answers)?.business.nameConfirmed !== true;
  const rows = keyFields(fields).map((field) => ({ label: field.vaultKey ? VAULT_LABEL[field.vaultKey] : field.label, value: displayValue(field), ...(field.basis === "guess" || (nameGuessed && field.basis !== "typed" && (field.vaultKey === "bizName" || field.vaultKey === "brandName")) ? { guess: true } : {}) }));
  const startable = remoteAvailable && Boolean(remoteRecipe(recipe.id));
  // 본인확인을 서버가 대신 하는 일 — 손님 몫의 '로그인'은 '앱에서 승인'으로 바뀐다
  const app = startable && recipe.identity ? IDENTITY_METHODS[recipe.identity.method].app : null;
  const actions = founderActions(recipe, app);
  return { kind: "task", id, planId: plan.id, recipeId: recipe.id, title: recipe.title, line: actions.length ? `${actions.join(" · ")}만 직접 하시면 돼요.` : recipe.summary, rows, startable, href: agentTaskHref(recipe.id, plan.id), ...(app ? { identity: { app } } : {}) };
}

export const TALK_TOOLS: TalkTool[] = [
  {
    name: "save_facts", status: "ready",
    when: "the founder states a fact about their business (what it is, name, what they sell, to whom, price, where, budget, time, costs, goal)",
    description: "Save business facts the founder actually said. The first time, pass `business`: the founder's own description of the business, copied from their message. After that pass `facts`: one item per fact with the field `key` (from the state block), the `value`, and `quote` - the exact words of the founder that state it. If the founder says they do not know or tells you to decide, pass that field's key in `unknown` instead. Only what the founder said: never pass a guess, a default or your own suggestion. Fields the founder did not mention are filled by the service with sensible defaults (shown as guessed). Never pass 주민등록번호, card numbers or passwords - they are rejected and not stored.",
    input_schema: { type: "object", properties: {
      business: { type: "string", description: "First description of the business in the founder's own words (only when no business exists yet)." },
      name: { type: "string", description: "Business name, only if the founder said one." },
      facts: { type: "array", items: { type: "object", properties: { key: { type: "string" }, value: { type: "string" }, quote: { type: "string", description: "The founder's exact words." } }, required: ["key", "value", "quote"] } },
      unknown: { type: "array", items: { type: "string" }, description: "Field keys the founder said they do not know or asked you to decide. The service keeps its default (or leaves it undecided) and the question is not asked again." },
    } },
    async run(context, input) {
      const rejected: Array<{ what: string; why: string }> = [];
      const pii = (value: string, what: string) => { const kind = detectPii(value); if (kind) rejected.push({ what, why: `${PII_LABEL[kind]} is never stored - tell the founder once that 오늘창업 does not take it` }); return Boolean(kind); };
      const business = text(input.business), nameRaw = text(input.name, 40);
      let facts = (Array.isArray(input.facts) ? input.facts : []).flatMap((item) => { const row = (item ?? {}) as Record<string, unknown>; const key = text(row.key, 100), value = text(row.value), quote = text(row.quote); return key && value ? [{ key, value, quote }] : []; }).slice(0, 12);
      facts = facts.filter((fact) => {
        if (pii(`${fact.value} ${fact.quote}`, fact.key)) return false;
        if (!saidByFounder(fact.quote, context.said)) { rejected.push({ what: fact.key, why: "quote is not in the founder's messages - only save what the founder said" }); return false; }
        return true;
      });
      let name = nameRaw && !pii(nameRaw, "name") ? nameRaw : "";
      if (name && !saidByFounder(name, context.said)) { rejected.push({ what: "name", why: "the founder did not say this name" }); name = ""; }
      if (!context.planId) {
        if (!business) return { ...noBusiness, rejected };
        if (pii(business, "business")) return { error: "not saved", rejected };
        if (!saidByFounder(business, context.said)) return { error: "business must be copied from the founder's own message", rejected };
        const started = await startBusiness(context.store, context.ownerHash, business);
        if (!started.ok) return { error: started.message, rejected };
        context.planId = started.business.planId;
        context.emit({ type: "plan", planId: started.business.planId, title: started.business.title });
        context.turn?.say.push("말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요.");
      }
      const unknown = (Array.isArray(input.unknown) ? input.unknown : []).map((key) => text(key, 100)).filter(Boolean).slice(0, 12);
      if (!facts.length && !name && !unknown.length) {
        const now = await loadBusiness(context.store, context.ownerHash, context.planId);
        return now ? { saved: business ? now.business.known.map((row) => `${row.label}: ${row.value}`) : [], rejected, business: compact(now.business) } : { error: "business not found", rejected };
      }
      const outcome = await saveFacts(context.store, context.ownerHash, context.planId, facts, name || undefined, unknown);
      if (!outcome.ok) return { error: outcome.message, rejected };
      if (name) context.emit({ type: "plan", planId: outcome.business.planId, title: outcome.business.title });
      context.turn?.say.push(outcome.saved.length ? "적어 뒀어요." : unknown.length ? "그 부분은 제가 정해 둘게요." : "");
      return { saved: outcome.saved.map((row) => `${row.label}: ${row.value}`), ...(unknown.length ? { left_to_service: unknown } : {}), rejected: [...rejected, ...outcome.skipped.map((item) => ({ what: item.key, why: item.why }))], business: compact(outcome.business) };
    },
  },
  {
    name: "get_business", status: "ready",
    when: "you need the full current picture of the business (the state block at the top of the founder's message is usually enough)",
    description: "Read what is known about the business now: what the founder said, what the service filled in as a guess, what is still open, and how far the plan has come.",
    input_schema: { type: "object", properties: {} },
    async run(context) {
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      return now ? compact(now.business) : noBusiness;
    },
  },
  {
    name: "offer_choices", status: "ready", ends: true,
    when: "you end your turn with a question that has a few likely answers",
    description: "Show 2-4 short tappable reply options under a question. First write your reply to the founder as text in this same response (what you understood or did, then the question); then call this with the same `question` sentence and the options. Tapping one sends it as the founder's reply; they can ignore them and type anything. Calling this ends your turn. Options are answers in the founder's voice (for example \"100만~300만원\"), never actions or buttons. Not shown when a card was shown in this turn, or when the same options were shown in your previous turn.",
    input_schema: { type: "object", properties: { question: { type: "string", description: "The one question these options answer, as a short Korean sentence." }, options: { type: "array", items: { type: "string" } }, unsure: { type: "boolean", description: "Add a '잘 모르겠어요' option." } }, required: ["question", "options"] },
    async run(context, input) {
      const options = [...new Set((Array.isArray(input.options) ? input.options : []).map((option) => text(option, 40)).filter(Boolean))].slice(0, 4);
      if (input.unsure === true && options.length) options.push("잘 모르겠어요");
      if (!options.length) return { shown: 0 };
      // 한 상태에 한 가지만 묻는다 — 이번 차례에 카드를 냈으면(단추가 이미 있다) 보기를 겹쳐 내지 않고, 바로 앞 차례와 같은 보기를 또 내지 않는다
      if (context.turn?.cards) return { shown: 0, note: "not shown: a card was shown in this turn - ask again next turn" };
      if (sameChoices(options, context.lastChoices)) return { shown: 0, note: "not shown: the same options were shown in the previous turn" };
      if (context.turn) context.turn.question = text(input.question, 200);
      context.emit({ type: "choices", options });
      return { shown: options.length };
    },
  },
  {
    name: "make_plan", status: "ready",
    when: "the founder wants the business plan written, or agrees when you offer it",
    description: "Offer to write the business plan. This only shows a confirmation card with one button; nothing is written and nothing is charged until the founder presses it. Do not say the plan is being written.",
    input_schema: { type: "object", properties: {} },
    async run(context, _input, callId) {
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      if (!now) return noBusiness;
      if (now.business.hasPlan) { context.emit({ type: "card", card: resultCard("plan", now.business.planId, "만들어 둔 계획서가 있어요.", callId) }); return { shown: "existing plan card", started: false }; }
      if (!now.business.ready) return { error: "the business is not described enough yet - ask what business it is first" };
      context.turn?.say.push("지금까지 정한 내용으로 사업계획서를 만들 수 있어요.");
      context.emit({ type: "card", card: { kind: "confirm-plan", id: callId, planId: now.business.planId, title: "사업계획서", line: "지금까지 정한 내용으로 만들어요.", revision: now.business.revision } });
      return { shown: "confirmation card", started: false, note: "Writing starts only when the founder presses the button on the card." };
    },
  },
  {
    name: "list_tasks", status: "ready",
    when: "the founder asks what 오늘창업 can do for them",
    description: "List the tasks 오늘창업 carries out for the founder: which are open now and which are still being prepared.",
    input_schema: { type: "object", properties: {} },
    async run(context) {
      context.turn?.say.push(`지금 대신 해 드리는 일: ${AGENT_RECIPES.filter((recipe) => recipe.status === "ready").map((recipe) => recipe.title).join(", ")}.`);
      return {
        open_now: AGENT_RECIPES.filter((recipe) => recipe.status === "ready").map((recipe) => ({ id: recipe.id, name: recipe.title, what: recipe.summary, founder_does: recipe.customerActions })),
        being_prepared: AGENT_RECIPES.filter((recipe) => recipe.status !== "ready").map((recipe) => ({ id: recipe.id, name: recipe.title })),
      };
    },
  },
  {
    name: "prepare_task", status: "ready",
    when: "the founder asks you to do, help with or take over one of the tasks (for example 사업자등록)",
    description: "Prepare one task for the founder: fills the values from the business and shows a task card with one button. It does not start anything - the founder starts it by pressing the button on the card, and does login and submission themselves. For a task that is still being prepared no card is shown.",
    input_schema: { type: "object", properties: { task: { type: "string", description: "Task id from list_tasks / the task list in the instructions (for example biz-registration)." } }, required: ["task"] },
    async run(context, input, callId) {
      const wanted = text(input.task, 80);
      const recipe = AGENT_RECIPES.find((item) => item.id === wanted) ?? AGENT_RECIPES.find((item) => squash(item.title) === squash(wanted));
      if (!recipe) return { error: "unknown task", tasks: AGENT_RECIPES.map((item) => item.id) };
      if (recipe.status !== "ready") { context.turn?.say.push(`${recipe.title}: 아직 준비하고 있어요.`); return { status: "being_prepared", name: recipe.title, card: "none", say: `${recipe.title}: 아직 준비하고 있어요.` }; }
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      if (!now) return noBusiness;
      const card = taskCard(recipe, now.plan, koreaToday(context.now()), context.remoteAvailable, callId);
      context.emit({ type: "card", card });
      context.turn?.say.push(`${recipe.title}, 지금 내용으로 준비했어요. ${card.line}`);
      // 본인확인 정보 — AI 에게는 받았는지만 알려 준다(값은 이 서버에도 없다)
      const identity = card.identity ? { identity_details: (await context.identitySaved?.().catch(() => false)) ? "received" : "not_received", identity_note: `The card's own form collects name, birth date and mobile number once when the founder presses start (skipped if already received). Never ask for them in chat. The founder only approves in ${card.identity.app}.` } : {};
      return { status: "card_shown", started: false, name: recipe.title, values: card.rows.map((row) => `${row.label}: ${row.value}${row.guess ? " (guess)" : ""}`), founder_does: founderActions(recipe, card.identity?.app), ...identity, note: "Nothing has started. The founder presses the button on the card to start." };
    },
  },
  {
    name: "show_card", status: "ready",
    when: "the founder wants to see something that already exists (the plan, the business direction, the task list)",
    description: "Show a card that opens an existing result: `plan` (the written business plan), `direction` (the business direction), `tasks` (the list of tasks 오늘창업 does for them).",
    input_schema: { type: "object", properties: { what: { type: "string", enum: ["plan", "direction", "tasks"] } }, required: ["what"] },
    async run(context, input, callId) {
      const what = (["plan", "direction", "tasks"] as const).find((kind) => kind === input.what);
      if (!what) return { error: "what must be plan, direction or tasks" };
      const now = await loadBusiness(context.store, context.ownerHash, context.planId);
      if (!now) return noBusiness;
      if (what === "plan" && !now.business.hasPlan) return { error: "there is no plan yet - offer make_plan instead" };
      if (what === "direction" && !now.business.hasDirection) return { error: "the business direction has not been worked out yet" };
      context.emit({ type: "card", card: resultCard(what, now.business.planId, what === "tasks" ? "지금 해 드리는 일과 준비 중인 일이에요." : `${now.business.title}`, callId) });
      context.turn?.say.push("여기에서 열어 볼 수 있어요.");
      return { shown: what };
    },
  },
  {
    name: "forget_identity", status: "ready",
    when: "the founder asks to delete the identity details (name, birth date, mobile number) they handed over for 간편인증",
    description: "Delete the founder's stored identity details (the sealed name, birth date and mobile number used for 간편인증). You never see the values. After this the task card asks for them again next time.",
    input_schema: { type: "object", properties: {} },
    async run(context) {
      if (!context.forgetIdentity) return { error: "not available right now" };
      const removed = await context.forgetIdentity();
      context.turn?.say.push(removed ? "맡겨 두신 본인 정보를 지웠어요." : "맡겨 두신 본인 정보가 없어요.");
      return { removed };
    },
  },
  // 아래 둘은 다른 작업자가 만들고 있다(아직 main 에 없다) — 자리만 둔다. 들어오면 run 을 달고 status 를 ready 로 바꾸면 지침 · 도구 목록이 따라 바뀐다
  { name: "connect_app", status: "soon", when: "the founder wants to connect an app or service (스마트스토어, 인스타그램 …)", description: "Connect one of the founder's apps or services so 오늘창업 can work with it.", input_schema: { type: "object", properties: { app: { type: "string" } }, required: ["app"] } },
  { name: "find_offices", status: "soon", when: "the founder wants a 소호오피스 / shared office found and compared", description: "Find and compare 소호오피스 options for the founder's area and budget.", input_schema: { type: "object", properties: { area: { type: "string" } }, required: ["area"] } },
];

export const readyTools = (tools: readonly TalkTool[] = TALK_TOOLS) => tools.filter((tool) => tool.status === "ready" && tool.run);
export const toolDefinitions = (tools: readonly TalkTool[] = TALK_TOOLS): ToolDefinition[] => readyTools(tools).map(({ name, description, input_schema }) => ({ name, description, input_schema }));
