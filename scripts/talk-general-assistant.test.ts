import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";

/*
 * 범용 비서 — 2026-12-05 사장님: 이 앱은 범용 AI 에이전트 앱(무슨 일이든 듣고, 서버 브라우저로 바깥 사이트를 대신 조작, 손님은 승인만).
 * 사업 계획서는 옵션: 평소 잠들어 있고, 사업 · 창업 · 대출 · 투자 · 지원사업 이야기가 나오면 AI 가 한 번 권하고, 손님이 단추나 말로 원하면 기존 계획서 기능이 그대로 켜진다. 실제 AI 0원(가짜 AI).
 *   a) 지침 · 도구 설명에 사업으로 끌고 가는 옛 문장이 없다 — 사업 · 계획서 이야기는 business · plan 두 줄(사업 이야기를 할 때만)에만,
 *      벗어난 대화를 한 줄로 사업에 잇는 것은 steer 줄 한 곳뿐(2026-12-07 사장님 — scripts/rule-talk-steers-to-business.test.ts)
 *   b) 안전 문장은 글자 그대로 — 바뀐 것은 role · loose(→ business · plan) · work 의 '사이트를 모르면 묻기' 한 문장뿐
 *   c) 사업 상태 덩어리는 사업이 있거나 계획서가 켜졌을 때만 — 그 밖에는 머리 한 줄
 *   d) 사업 말이 없는 대화 20개 — 가짜 AI 흐름이 save_facts · make_plan · get_business 를 부르지 않고, 사업이 생기지 않고, 답 · 상태에 사업 이야기가 없다
 *   e) 설명서 표에 없는 일도 start_work 로 시작된다 — 시작 주소 · 설명서 없이 목표만으로(표는 '잘 아는 곳 메모')
 *   f) 사업 이야기가 나오면 계획서 권유는 한 번 — 단추(옵션 카드)와 말 둘 다로 켜진다
 *   g) 계획서가 켜지면 기존 흐름 · 저장 모양 그대로 — 같은 저장 함수 · 같은 확인 카드
 *   h) 옵션 모드가 기본 — 운영자 · 스위치 조건 없음. 옛 '계획서 먼저'는 TALK_PLAN_FORCED=1 하나로만 되돌린다
 *   i) 첫 인사는 범용(창업 · 계획서 말 없음)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 사업 말이 없는 부탁 · 물음 20개 — 일상 · 찾아보기 · 번역 · 예약 · 비교 */
const GENERAL = [
  "내일 부산 날씨 어때?",
  "이 문장 영어로 번역해 줘: 오늘 회의는 3시에 시작합니다",
  "저녁 메뉴 추천해 줘",
  "엄마 생신 선물 고르는 것 좀 도와줘",
  "다음 주 제주도 항공권 가격 찾아 줘",
  "근처 치과 토요일 진료하는 곳 알아봐 줘",
  "넷플릭스 해지하는 방법 알려 줘",
  "주말에 아이랑 갈 만한 전시 찾아 줘",
  "택배 조회 좀 해 줘",
  "운동화 두 개 가격 비교해 줘",
  "고마워",
  "오늘 몇 시에 해가 져?",
  "이메일 답장 초안 써 줘. 회의 시간을 목요일로 바꾸자는 내용",
  "KTX 서울에서 대전 가는 표 예약해 줘",
  "자동차 보험 갱신 날짜 확인해 줘",
  "감기 기운 있을 때 먹으면 좋은 음식이 뭐야?",
  "아이 학교 방과후 신청해 줘",
  "전기요금 고지서 어디서 보는지 알려 줘",
  "주민센터 운영 시간 확인해 줘",
  "토요일 저녁 7시에 4명 식당 예약 문의해 줘",
];
const BUSINESS_PUSH = [/turn what they say into a workable business/i, /write the business plan, and carry out/i, /offer the business plan with make_plan in that same turn/i, /only source for this topic/i, /Never invent a task that is not in these lists/i, /ask the founder what business/i, /offer the plan with make_plan/i, /what business they want/i];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  delete process.env.TALK_PLAN_FORCED;
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { businessState, loadBusiness, startBusiness, talkStateHead, TALK_STATE_HEAD } = await import("../lib/talk/business");
  const { TALK_TOOLS, readyTools } = await import("../lib/talk/tools");
  const { TALK_RULES, TALK_PLAN_FIRST_RULES, GENERAL_HANDLING, GENERAL_BUSINESS_SPECIAL, talkSystemPrompt } = await import("../lib/talk/prompt");
  /** 사업 특화 세 줄(2026-12-06) — 사업 이야기일 때만 켜지는 줄. 글은 scripts/talk-business-special.test.ts 가 본다 */
  const special = GENERAL_BUSINESS_SPECIAL.map((item) => item.id);
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { talkHistory } = await import("../lib/talk/storage");
  const { INTRO_TEXTS } = await import("../lib/talk/intro");
  const { pressPromiseKo, pressPromiseRule } = await import("../lib/agent/press-promise");
  const { agentServiceBrief } = await import("../lib/agent/service-brief");
  const optional = await import("../lib/talk/plan-optional");
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };

  /** /api/talk 과 같은 연결(옵션 모드 기본 · 상태 머리 · 지침) — 서버 브라우저는 가짜(시작한 목표만 적는다) */
  function conversation() {
    const ownerHash = `talk-gen-${randomUUID()}`;
    const shown: Array<{ role: "user" | "assistant"; text: string; at: number; id: string; cards?: TalkCard[] }> = [];
    const started: Array<{ goal: string; startUrl?: string; recipeId?: string; planId?: string }> = [];
    let planId: string | null = null;
    return {
      ownerHash, started, get planId() { return planId; },
      async say(message: string) {
        const events: TalkEvent[] = [], sent: string[] = [];
        const current = await loadBusiness(store, ownerHash, planId);
        const history = talkHistory(shown);
        const work = { start: async (spec: { goal: string; startUrl?: string; recipeId?: string; planId?: string }) => { started.push(spec); return { ok: true as const, runId: `run-${started.length}` }; }, pending: async () => null, answer: async () => false };
        const context = { ownerHash, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store, remoteAvailable: true, work, now: () => new Date("2026-12-05T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
        const planOptional = optional.talkPlanOptional({ operator: false }, {});
        const offer = optional.planOfferState(history, message);
        const tools = planOptional ? optional.planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) }) : TALK_TOOLS;
        const system = talkSystemPrompt({ tools, ...(planOptional ? { rules: optional.planOptionalRules() } : { mode: "plan-first" as const }) });
        const state = talkStateHead(current?.business ?? null, { planOn: !planOptional || offer.asked });
        const model = async (request: Parameters<typeof streamToolTurn>[1]) => { sent.push(JSON.stringify(request.messages.at(-1))); return streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND }); };
        const result = await runTalkTurn({ message, history, state }, { model: (request) => model(request as never), system, tools, context, maxSteps: 6 });
        planId = context.planId;
        const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
        const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
        shown.push({ id: randomUUID(), role: "user", text: message, at: Date.now() }, { id: randomUUID(), role: "assistant", text, at: Date.now(), ...(cards.length ? { cards } : {}) });
        return { text, cards, result, state, sent };
      },
    };
  }

  await rule("a) 지침 · 도구 설명에 사업으로 끌고 가는 옛 문장이 없다 — 사업 · 계획서 이야기는 business · plan 줄, 돌리는 한 줄은 steer 줄에만", () => {
    const system = talkSystemPrompt();
    for (const push of BUSINESS_PUSH) assert.ok(!push.test(system), `지침에 ${push}`);
    // 계획서 · 사업 저장 도구 이름은 business · plan 줄(언제 쓰는지)과 cards 줄(카드가 나오는 도구 목록) · save 줄(사업 사실을 말했을 때)에만
    for (const item of TALK_RULES) {
      if (!["business", "plan", ...special, "steer", "free", "save", "cards"].includes(item.id)) assert.ok(!/make_plan|save_facts|business plan|사업계획서/.test(item.text), `규칙 ${item.id} 에 계획서 · 사업 저장 이야기`);
    }
    assert.match(TALK_RULES.find((item) => item.id === "role")!.text, /any kind of task, not only business/);
    assert.match(TALK_RULES.find((item) => item.id === "business")!.text, /only when they talk about their own business/);
    assert.match(TALK_RULES.find((item) => item.id === "business")!.text, /never ask what business they run/);
    // 할 수 있는 일 표는 '잘 아는 곳 메모' — 유일한 출처가 아니다
    assert.ok(system.includes(agentServiceBrief(undefined, { notes: true })) && /not a limit/.test(system));
    // 도구 설명 — 옵션 모드 도구 표 전부(사업이 없을 때 · 있을 때)
    for (const hadBusiness of [false, true]) {
      const tools = optional.planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness });
      for (const tool of readyTools(tools)) for (const push of BUSINESS_PUSH) assert.ok(!push.test(`${tool.when} ${tool.description}`), `${tool.name} 설명에 ${push}`);
      for (const name of ["save_facts", "get_business"]) assert.match(tools.find((tool) => tool.name === name)!.when, /their own business/, `${name} 은 사업 이야기일 때만`);
      assert.ok(!tools.some((tool) => /\btasks\b/.test(JSON.stringify(tool.input_schema))), "show_card 에 task 목록 카드가 없다");
    }
    const source = read("lib/talk/tools.ts") + read("lib/talk/plan-optional.ts");
    assert.ok(!/ask the founder what business/.test(source), "사업이 없을 때 '무슨 사업이냐' 묻게 하는 결과 글이 없다");
  });

  await rule("b) 안전 문장은 글자 그대로 — role · loose · work 의 한 문장만 바뀌고, work 뒤에 대처 규칙 일곱 줄(GENERAL_HANDLING)이 더해진다", () => {
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    const handling = GENERAL_HANDLING.map((item) => item.id);
    for (const item of TALK_RULES) {
      if (["role", "base", "business", "plan", ...special, "work", ...handling, "latest", "steer", "recommend", "free"].includes(item.id)) continue;
      assert.equal(item.text, before.get(item.id), `규칙 ${item.id} 글자 그대로`);
    }
    assert.deepEqual(TALK_RULES.map((item) => item.id), TALK_PLAN_FIRST_RULES.flatMap((item) => item.id === "role" ? ["role", "base"] : item.id === "loose" ? ["business", "plan", ...special] : item.id === "work" ? ["work", ...handling] : item.id === "reply" ? ["reply", "latest", "steer", "recommend", "free"] : [item.id]), "규칙 순서 그대로(공통 기준은 role 바로 뒤 — scripts/rule-common-base.test.ts · 대처 규칙은 work 바로 뒤 · 사업 특화 셋은 plan 바로 뒤 · 이번 말 먼저는 reply 바로 뒤 — scripts/talk-latest-first.test.ts · 사업으로 돌리기 · 대화 무료는 그 뒤 — scripts/rule-talk-steers-to-business.test.ts)");
    const work = TALK_RULES.find((item) => item.id === "work")!.text, old = before.get("work")!;
    assert.equal(work, old.replace("If you do not know which site to open, ask that one thing.", "If you do not know which site to open, start from the goal alone - the server browser can search for it."));
    // 누가 누르나 약속은 되돌리기 어려운 상태 변경 표에서 만든 문장 하나(lib/agent/press-promise.ts · scripts/press-promise.test.ts — 2026-12-06 운영: '승인 뒤 제출' 약속이 실제 동작과 달랐다)
    assert.ok(work.includes(pressPromiseRule()), "일 맡기기 줄에 표에서 만든 약속");
    for (const id of ["pasted", "identity", "private", "requests", "honest", "legal"]) assert.ok(TALK_RULES.some((item) => item.id === id && item.text === before.get(id)), `${id} 그대로`);
    assert.match(TALK_RULES.find((item) => item.id === "role")!.text, /Never press a button that is hard to undo on your own: who presses each one is fixed by 오늘창업/);
    assert.match(TALK_RULES.find((item) => item.id === "role")!.text, /When a way is blocked, take another way and tell them in one short line/);
  });

  await rule("c) 사업 상태 덩어리는 사업이 있거나 계획서가 켜졌을 때만", async () => {
    assert.equal(talkStateHead(null, { planOn: false }), TALK_STATE_HEAD);
    assert.ok(!/사업/.test(TALK_STATE_HEAD), "머리 한 줄에 사업 말이 없다");
    assert.equal(talkStateHead(null, { planOn: true }), businessState(null), "계획서가 켜지면 사업 상태");
    const owner = `talk-gen-${randomUUID()}`, made = await startBusiness(store, owner, "동네 빵집을 하고 싶어요");
    assert.ok(made.ok);
    if (made.ok) assert.equal(talkStateHead(made.business, { planOn: false }), businessState(made.business), "사업이 있으면 사업 상태");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /talkStateHead\(current\?\.business \?\? null, \{ planOn: !planOptional \|\| offer\.asked \}\)/, "/api/talk 이 같은 머리 함수를 쓴다");
    assert.ok(!/\$\{businessState\(/.test(route), "사업 상태를 무조건 붙이지 않는다");
  });

  await rule("d) 사업 말이 없는 대화 20개 — save_facts · make_plan · get_business 없음, 사업이 생기지 않음, 답 · 상태에 사업 이야기 없음", async () => {
    assert.equal(GENERAL.length, 20);
    const talk = conversation();
    for (const message of GENERAL) {
      const turn = await talk.say(message);
      for (const name of ["save_facts", "make_plan", "get_business", "make_homepage"]) assert.ok(!turn.result.toolCalls.includes(name), `${name} 를 불렀다 — ${message}: ${turn.result.toolCalls.join(",")}`);
      assert.ok(!turn.cards.some((card) => card.kind === "confirm-plan" || card.kind === "result"), `계획서 · 결과 카드 — ${message}`);
      assert.ok(!/사업|창업|계획서/.test(turn.text), `답에 사업 이야기 — ${message}: ${turn.text}`);
      assert.equal(turn.state, TALK_STATE_HEAD, "상태 머리에 사업 덩어리가 없다");
      assert.ok(!turn.sent.some((line) => /save_facts|ask the founder what business|아직 만든 사업/.test(line)), `AI 에게 간 글에 사업을 미는 말 — ${message}`);
    }
    assert.equal(talk.planId, null, "사업이 생기지 않는다");
  });

  await rule("e) 설명서 표에 없는 일도 start_work 로 시작된다 — 시작 주소 · 설명서 없이 목표만으로", async () => {
    const tool = TALK_TOOLS.find((item) => item.name === "start_work")!;
    assert.deepEqual((tool.input_schema as { required: string[] }).required, ["goal", "plan", "title"], "시작 주소 · 설명서는 필수가 아니다");
    const specs: Array<Record<string, unknown>> = [], events: TalkEvent[] = [];
    const out = await tool.run!({ ownerHash: "o", planId: null, said: ["다음 주 제주도 항공권 가격 찾아 줘"], store, remoteAvailable: true, now: () => new Date(), emit: (event) => events.push(event), turn: { say: [], question: "", cards: 0 },
      work: { start: async (spec) => { specs.push(spec); return { ok: true, runId: "r1" }; }, pending: async () => null, answer: async () => false } }, { goal: "다음 주 제주도 항공권 가격 찾아 줘", plan: "찾아보기만 할게요.", title: "항공권 가격 확인" }, "c1") as { status: string };
    assert.equal(out.status, "started", JSON.stringify(out));
    assert.deepEqual(specs, [{ goal: "다음 주 제주도 항공권 가격 찾아 줘" }], "목표만 보낸다(주소 · 설명서 · 사업 없음)");
    assert.ok(events.some((event) => event.type === "card" && event.card.kind === "work"), "작업 카드");
    // 대화로도 — 표에 없는 찾아보기 · 예약 일
    const talk = conversation();
    for (const message of ["다음 주 제주도 항공권 가격 찾아 줘", "주민센터 운영 시간 확인해 줘"]) {
      const turn = await talk.say(message);
      assert.ok(turn.result.toolCalls.includes("start_work"), `${message}: ${turn.result.toolCalls.join(",")}`);
    }
    assert.ok(talk.started.length === 2 && talk.started.every((spec) => !spec.startUrl && !spec.recipeId && !spec.planId), JSON.stringify(talk.started));
  });

  await rule("f) 사업 이야기가 나오면 계획서 권유는 한 번 — 단추(옵션 카드)와 말 둘 다로 켜진다", async () => {
    const talk = conversation();
    const first = await talk.say("동네에서 카페 창업하려는데 정책자금 대출도 알아보고 있어요");
    assert.ok(talk.planId, "사업 이야기면 사업을 적는다");
    assert.deepEqual(first.cards.map((card) => card.kind), ["confirm-plan"], `대출 이야기에 한 번 권한다 — ${first.text}`);
    assert.equal((first.cards[0] as Extract<TalkCard, { kind: "confirm-plan" }>).optional, true, "옵션 카드(단추를 눌러야 시작)");
    assert.match(first.text, /필요 없으면|이어서/, "무시해도 된다고 말한다");
    const again = await talk.say("창업 지원사업도 같이 알아보고 싶어요");
    assert.equal(again.cards.length, 0, `두 번은 권하지 않는다 — ${again.cards.map((card) => card.kind).join(",")} ${again.result.toolCalls.join(",")} ${again.text}`);
    const said = await talk.say("사업계획서 만들어 줘");
    assert.deepEqual(said.cards.map((card) => card.kind), ["confirm-plan"], "말로 원하면 켜진다");
    assert.match(said.state, /사업 이름:/, "계획서를 원한 차례에는 사업 상태가 붙는다");
    // 단추 — 옵션 카드의 단추가 기존 계획서 길(ConfirmPlanCard → 결제 · 작성)로 간다
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /function ConfirmPlanCard\(/); assert.match(cards, /card\.optional/);
    // 권한 바로 뒤 '응'도 말로 켜기
    const yes = optional.planOfferState([{ role: "assistant", text: "원하시면 만들어 드려요\n(화면에 보여 준 카드: 사업계획서 만들기 확인)" }], "응 해 줘");
    assert.equal(yes.asked, true, "권한 바로 뒤 응");
    // 사업 이야기가 없으면 잠들어 있다
    const quiet = conversation();
    for (const message of GENERAL.slice(0, 5)) { const turn = await quiet.say(message); assert.equal(turn.cards.filter((card) => card.kind === "confirm-plan").length, 0, `잠든 계획서 — ${message}: ${turn.cards.map((card) => card.kind).join(",")}`); }
  });

  await rule("g) 계획서가 켜지면 기존 흐름 · 저장 모양 그대로 — 같은 저장 함수 · 같은 확인 카드", async () => {
    const sentence = "대학가 앞에 작은 카페를 열려고요";
    const talk = conversation();
    const turn = await talk.say(`${sentence}. 사업계획서도 만들어 줘`);
    assert.ok(talk.planId);
    const legacyOwner = `talk-gen-${randomUUID()}`, legacy = await startBusiness(store, legacyOwner, sentence);
    assert.ok(legacy.ok);
    const ours = (await loadBusiness(store, talk.ownerHash, talk.planId))!, theirs = (await loadBusiness(store, legacyOwner, legacy.ok ? legacy.business.planId : null))!;
    assert.deepEqual(Object.keys(ours.plan.answers).sort(), Object.keys(theirs.plan.answers).sort(), "저장 칸이 같다(기존 화면에서 그대로 열린다)");
    assert.deepEqual(ours.business.keys, theirs.business.keys, "칸 이름표가 같다");
    const card = turn.cards.find((item) => item.kind === "confirm-plan") as Extract<TalkCard, { kind: "confirm-plan" }>;
    assert.ok(card, "확인 카드");
    assert.deepEqual(Object.keys(card).sort(), ["id", "kind", "line", "optional", "planId", "revision", "title"], "기존 확인 카드 모양 + 옵션 표시");
    assert.equal(card.planId, talk.planId); assert.equal(card.revision, ours.business.revision); assert.equal(card.title, "사업계획서");
    // 기존 계획서 기능 자체는 손대지 않았다 — 저장은 기존 saveIntakeCommand 하나
    assert.match(read("lib/talk/business.ts"), /store\.save\(ownerHash, \{ action: "start"/);
  });

  await rule("h) 옵션 모드가 기본 — 운영자 · 스위치 조건 없음, TALK_PLAN_FORCED=1 하나로만 옛 대화", () => {
    assert.equal(optional.TALK_PLAN_FORCED_ENV, "TALK_PLAN_FORCED");
    assert.equal(optional.talkPlanOptional({ operator: false }, {}), true, "손님도 기본");
    assert.equal(optional.talkPlanOptional({ operator: true }, {}), true);
    assert.equal(optional.talkPlanOptional({ operator: true }, { TALK_PLAN_FORCED: "1" }), false, "되돌리는 스위치");
    assert.equal(optional.talkPlanOptional({ operator: false }, { TALK_PLAN_FORCED: "yes" }), true, "1 만");
    assert.equal(talkSystemPrompt(), talkSystemPrompt({ mode: "general" }), "지침 기본 = 범용");
    assert.ok(talkSystemPrompt({ mode: "plan-first" }).includes(TALK_PLAN_FIRST_RULES[0].text), "옛 지침은 plan-first 로 그대로");
    assert.match(read("app/api/talk/route.ts"), /planOptional \? \{ rules: planOptionalRules\(\) \} : \{ mode: "plan-first" as const \}/);
  });

  await rule("i) 첫 인사는 범용 — 창업 · 계획서 말 없음, 짧게", () => {
    for (const text of INTRO_TEXTS) assert.ok(!/창업에|사업|계획서/.test(text.replace("오늘창업", "")), text);
    assert.ok(INTRO_TEXTS[1].includes(`• ${pressPromiseKo()}`), "누가 누르나 — 표에서 만든 한 줄(직접 누르는 것 · 여쭤본 뒤 누르는 것)");
  });

  if (failures.length) { console.error(`talk-general-assistant: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-general-assistant: 범용 비서 · 계획서는 사업 이야기에서 한 번 권하는 옵션 · 목표만으로 일 시작 · 안전 문장 그대로 통과");
}
main();
