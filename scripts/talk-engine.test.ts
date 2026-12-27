import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { AGENT_RECIPES } from "../lib/agent/recipes";
import { AGENT_SERVICE_MARK } from "../lib/agent/service-brief";
import type { AgentRecipe } from "../lib/agent/types";
import type { LLMConfig } from "../lib/llm/complete";
import { USAGE_KIND_LABELS } from "../lib/llm/cost";
import { streamToolTurn, toolTurnBody, type ToolTurnResult } from "../lib/llm/tool-turn";
import { setLlmUsageListener } from "../lib/llm/usage";
import { talkFailLine } from "../lib/talk/fail-table";
import { readCoach } from "../lib/plan-builder/coach";
import { REQUEST_FIRST_RULE } from "../lib/plan-builder/intake-extraction";
import type { ServerPlan } from "../lib/plan-builder/plan-server-store";
import { businessState, loadBusiness, type BusinessStore } from "../lib/talk/business";
import { TALK_DEFAULT_MODEL, TALK_USAGE_KIND, talkDailyTurnLimit, talkEnabled, talkMaxSteps, talkModel, talkModelTakesFallbacks } from "../lib/talk/config";
import { runTalkTurn, talkMessages, type TalkModel } from "../lib/talk/engine";
import { talkGate, type TalkIdentity } from "../lib/talk/gate";
import { detectPii, maskPii } from "../lib/talk/pii";
import { TALK_PLAN_FIRST_RULES, TALK_RULES, TALK_RULE_MARK, talkSystemPrompt, talkToolBrief } from "../lib/talk/prompt";
import { TALK_MESSAGES, type TalkCard, type TalkEvent, type TalkHistoryTurn } from "../lib/talk/protocol";
import { admitTalkTurn, parseTalkRequest, type TalkAdmissionDeps } from "../lib/talk/service";
import { TALK_TOOLS, readyTools, saidByFounder, toolDefinitions, type TalkTool, type TalkToolContext } from "../lib/talk/tools";
import { assertNoSecrets } from "./lib/no-secrets";

/*
 * 자율 채팅(/plan/talk · /api/talk)의 규칙 — 실제 AI 0원. AI 는 가짜 대본(scripts/synthetic-e2e/fake-anthropic.mjs 의 talkScript)이고,
 * 저장은 기존 저장 함수(saveIntakeCommand)를 메모리 DB 로 그대로 돌린다(자율 채팅이 넣은 값이 기존 저장 모양에 들어가는지 본다).
 * 1) 문 걸기: 꺼짐 404 · 로그인 안 함 401 · 운영자 아님 403 — AI 연결 · 한도 카운터를 건드리기 전에
 * 2) 비용 안전장치: 하루 말 횟수 · 사업별 비용 상한 · 걸음 상한 · 사용량 기록(llm_usage 에 kind talk)
 * 3) 지침은 표에서 조립된다: 일을 하나 더하면 · 도구를 하나 열면 따라 바뀐다. 규칙 문장에 일 이름이 없다
 * 4) 도구: save_facts 는 손님이 말한 것만(근거 구절) · 개인 식별 정보 거절 · start_work 는 서버 브라우저가 꺼진 계정에서 아무것도 시작하지 않는다(넣을 내용 카드만) · 준비 중인 일은 카드 없음 ·
 *         make_plan 은 확인 카드만(작성 시작 없음) · 자리만 있는 도구는 AI 에게 주지 않고, 불러도 실행하지 않는다
 * 5) 요청 모양: 지침 끝과 대화 끝에 캐시 표시 · 도구 입력 조각 받기 · 대화 기록은 글만(개인 식별 정보 모양은 가린다)
 */
async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  // 가짜 AI — api.anthropic.com 으로 가는 요청만 가로챈다(시험 실행기는 그 밖의 바깥 요청을 막는다)
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");

  // ── 1) 문 걸기 ──
  const OPERATOR: TalkIdentity = { userId: "user-op", email: "op@example.com", ownerHash: `talk-test-${randomUUID()}` };
  const CUSTOMER: TalkIdentity = { userId: "user-c", email: "someone@example.com", ownerHash: "talk-test-customer" };
  const isOperator = (email: string | null) => email === "op@example.com";
  const ON = { TALK_ENABLED: "1" };
  {
    assert.equal(talkEnabled({}), false, "환경값이 없으면 꺼져 있다");
    for (const value of ["0", "true", "yes", ""]) assert.equal(talkEnabled({ TALK_ENABLED: value }), false, `"1" 만 켠다(${value})`);
    const off = talkGate(OPERATOR, { env: {}, isOperator });
    assert.ok(!off.ok && off.status === 404 && off.why === "off", "꺼져 있으면 운영자에게도 404");
    const login = talkGate(null, { env: ON, isOperator });
    assert.ok(!login.ok && login.status === 401 && login.why === "login", "로그인 안 함 → 401");
    const closedToAll = talkGate(null, { env: {}, isOperator });
    assert.ok(!closedToAll.ok && closedToAll.status === 404, "꺼져 있으면 로그인 여부보다 먼저 404");
    // 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)
    const customer = talkGate(CUSTOMER, { env: { ...ON, OPEN_ALL_TO_SIGNED_IN: "0" }, isOperator });
    assert.ok(!customer.ok && customer.status === 403 && customer.why === "not_operator", "운영자 아님 → 403(닫았을 때)");
    assert.ok(talkGate(CUSTOMER, { env: ON, isOperator }).ok, "기본(모두에게 열기)에서는 운영자가 아닌 계정도 열린다");
    assert.equal(!customer.ok && customer.message, TALK_MESSAGES.closed, "운영자가 아닌 계정에는 꺼져 있을 때와 같은 말");
    assert.ok(talkGate(OPERATOR, { env: ON, isOperator }).ok, "켜져 있고 운영자 계정이면 열린다");
  }

  // ── 2) AI 를 부르기 전의 상한 ──
  function admission(overrides: Partial<TalkAdmissionDeps> & { limitLeft?: number } = {}) {
    const seen = { counted: 0, cap: 0 };
    let left = overrides.limitLeft ?? 100;
    const deps: TalkAdmissionDeps = {
      env: ON, isOperator, modelReady: () => true,
      planCapReached: async () => { seen.cap += 1; return false; },
      countDailyTurn: async () => { seen.counted += 1; return left-- > 0; },
      ...overrides,
    };
    return { deps, seen };
  }
  {
    const body = { message: "동네 반찬가게 하고 싶어요", history: [] };
    for (const [identity, env, status] of [[OPERATOR, {}, 404], [null, ON, 401], [CUSTOMER, { ...ON, OPEN_ALL_TO_SIGNED_IN: "0" }, 403]] as const) {
      const { deps, seen } = admission({ env });
      const result = await admitTalkTurn(identity, body, deps);
      assert.ok(!result.ok && result.status === status, `문 ${status}`);
      assert.deepEqual(seen, { counted: 0, cap: 0 }, `문에서 막히면 한도 카운터 · 비용 조회를 건드리지 않는다(${status})`);
    }
    const ok = admission();
    assert.ok((await admitTalkTurn(OPERATOR, body, ok.deps)).ok, "운영자 · 켜짐 → 통과");
    assert.equal(ok.seen.counted, 1, "통과한 말은 하루 횟수에 한 번 센다");
    const spent = admission({ limitLeft: 0 });
    const over = await admitTalkTurn(OPERATOR, body, spent.deps);
    assert.ok(!over.ok && over.status === 429 && over.code === "TALK_DAILY_LIMIT" && over.message === TALK_MESSAGES.dailyLimit && /다 써서 보내지 못했어요/.test(over.message), "하루 상한 → 정직하게 '다 썼어요'");
    const zero = admission({ env: { ...ON, TALK_DAILY_TURN_LIMIT: "0" } });
    const blocked = await admitTalkTurn(OPERATOR, body, zero.deps);
    assert.ok(!blocked.ok && blocked.code === "TALK_DAILY_LIMIT" && zero.seen.counted === 0, "상한 0 이면 아무도 보내지 못한다");
    const capped = admission({ planCapReached: async () => true });
    const cap = await admitTalkTurn(OPERATOR, { ...body, planId: "plan_x" }, capped.deps);
    assert.ok(!cap.ok && cap.status === 429 && cap.code === "TALK_PLAN_CAP" && capped.seen.counted === 0, "대화별 오늘 AI 비용 상한 → 멈추고, 하루 횟수도 세지 않는다");
    const noModel = admission({ modelReady: () => false });
    const down = await admitTalkTurn(OPERATOR, body, noModel.deps);
    assert.ok(!down.ok && down.status === 503 && noModel.seen.counted === 0, "AI 연결이 없으면 503");
    for (const bad of [null, {}, { message: "" }, { message: "가".repeat(2001) }, { message: "안녕", planId: "a b" }, { message: "안녕", planId: 3 }]) {
      const result = await admitTalkTurn(OPERATOR, bad, admission().deps);
      assert.ok(!result.ok && result.status === 400, `요청 모양이 틀리면 400 — ${JSON.stringify(bad)?.slice(0, 30)}`);
    }
    assert.equal(parseTalkRequest({ message: " 안녕 ", history: [{ role: "user", text: "a" }, { role: "system", text: "x" }, { role: "assistant", text: "" }, "junk"] })?.history.length, 1, "대화 기록은 손님 · AI 의 글만 받는다");
    assert.equal(parseTalkRequest({ message: "안녕", history: Array.from({ length: 80 }, () => ({ role: "user", text: "a" })) })?.history.length, 30, "지난 대화는 30개까지만");
    assert.equal(talkDailyTurnLimit({}), 200); assert.equal(talkDailyTurnLimit({ TALK_DAILY_TURN_LIMIT: "x" }), 200); assert.equal(talkDailyTurnLimit({ TALK_DAILY_TURN_LIMIT: "50" }), 50);
    assert.equal(talkMaxSteps({}), 6); assert.equal(talkMaxSteps({ TALK_MAX_STEPS: "99" }), 12); assert.equal(talkMaxSteps({ TALK_MAX_STEPS: "0" }), 1);
    assert.equal(talkModel({}), "claude-sonnet-5-5"); assert.equal(TALK_DEFAULT_MODEL, "claude-sonnet-5-5");
  }

  // ── 3) 지침은 표에서 조립된다 ──
  {
    const system = talkSystemPrompt();
    assert.ok(system.startsWith(TALK_RULE_MARK), "규칙 표가 맨 앞");
    for (const rule of TALK_RULES) assert.ok(system.includes(rule.text), `규칙 ${rule.id}`);
    // 2026-12-05 범용 비서: 기본 표는 loose 자리에 business · plan 두 줄(사업 이야기일 때만). 옛 '계획서 먼저' 표(TALK_PLAN_FIRST_RULES)는 순서 그대로 남는다
    assert.deepEqual(TALK_PLAN_FIRST_RULES.map((rule) => rule.id), ["role", "beginner", "loose", "save", "speak", "format", "style", "reply", "ask", "cards", "work", "stop", "attached", "reuse", "requests", "next", "honest", "pasted", "legal", "identity", "private"], "옛 규칙 표의 순서");
    // 2026-12-27 공통 기준(base)은 역할 바로 다음 — 아래 모든 규칙보다 먼저(scripts/rule-common-base.test.ts 3)
    assert.deepEqual(TALK_RULES.map((rule) => rule.id), ["role", "base", "beginner", "business", "plan", "biz-shape", "biz-start", "biz-ideas", "biz-improve", "biz-voice", "save", "speak", "format", "style", "reply", "latest", "steer", "recommend", "free", "ask", "cards", "work", "facts-search", "site-search", "said-not-done", "many-results", "vague-ask", "login-limit", "next-step", "stop", "attached", "reuse", "requests", "next", "honest", "pasted", "legal", "identity", "private"], "규칙 표의 순서(대처 규칙 일곱은 work 바로 뒤 — 2026-12-05 · 사업 특화 셋은 plan 바로 뒤 — 2026-12-06 · 이번 말 먼저는 reply 바로 뒤 — 2026-12-07 · 사업으로 돌리기 · 대화 무료는 그 뒤 — 2026-12-07 · 추천은 지금 되는 것 두세 개는 돌리기 바로 뒤 — 2026-12-11 28차 · 시작 말투 biz-voice 는 사업 특화 줄의 마지막 — 2026-12-22)");
    assert.ok(system.includes(AGENT_SERVICE_MARK) && system.includes(REQUEST_FIRST_RULE), "할 수 있는 일 표와 '부탁 먼저'는 기존 것을 그대로 쓴다");
    assert.ok(system.indexOf(REQUEST_FIRST_RULE) > system.indexOf(AGENT_SERVICE_MARK), "'부탁 먼저'는 표 다음");
    assert.equal(system, talkSystemPrompt(), "같은 표면 글자까지 같다(캐시가 걸린다)");
    assert.ok(!/\d{4}-\d{2}-\d{2}|\d{4}년/.test(system), "지침에 날짜를 넣지 않는다(캐시가 깨진다)");
    // 사업별 땜질 금지 — 규칙 문장에는 일 이름도, 특정 업종 말도 없다
    for (const recipe of AGENT_RECIPES) assert.ok(!TALK_RULES.some((rule) => rule.text.includes(recipe.title)), `규칙 문장에 일 이름이 없다(${recipe.title})`);
    for (const word of ["도시락", "반찬", "카페", "스마트스토어", "네일"]) assert.ok(!TALK_RULES.some((rule) => rule.text.includes(word)), `규칙 문장에 업종 말이 없다(${word})`);
    // 일을 하나 더하면 지침이 따라 바뀐다
    const added: AgentRecipe = { id: "test-task", stage: "준비", title: "시험용 새 일", summary: "시험으로 더한 일이에요.", mode: "screen", customerActions: ["로그인"], fields: [], done: "끝", status: "ready" };
    assert.ok(!system.includes("시험용 새 일") && talkSystemPrompt({ recipes: [...AGENT_RECIPES, added] }).includes("- 시험용 새 일 | 시험으로 더한 일이에요. | 손님이 직접: 로그인"), "일을 더하면 표에 한 줄이 생긴다");
    const opened = AGENT_RECIPES.map((recipe) => (recipe.id === "mail-order" ? { ...recipe, status: "ready" as const } : recipe));
    assert.notEqual(talkSystemPrompt({ recipes: opened }), system, "일을 열면(status ready) 지침이 바뀐다");
    // 도구 표 — 열린 도구는 '언제', 자리만 있는 도구는 '준비 중'. 도구를 열면 따라 바뀐다
    const brief = talkToolBrief();
    for (const tool of TALK_TOOLS) assert.ok(brief.includes(`- ${tool.name} | `), `도구 표에 ${tool.name}`);
    const [readyPart, soonPart] = brief.split("[준비 중인 도구");
    for (const tool of TALK_TOOLS) assert.ok((tool.status === "ready" ? readyPart : soonPart).includes(`- ${tool.name} | `), `${tool.name} 은 ${tool.status} 쪽에`);
    assert.deepEqual(TALK_TOOLS.filter((tool) => tool.status === "soon").map((tool) => tool.name), ["connect_app", "find_offices"], "자리만 있는 도구");
    assert.deepEqual(toolDefinitions().map((tool) => tool.name), ["save_facts", "get_business", "offer_choices", "make_plan", "list_tasks", "start_work", "answer_request", "stop_work", "change_work", "show_card", "forget_identity", "prepare_documents", "bundle_documents", "document_checklist", "check_business_number", "find_support_programs", "contact_counterpart", "send_text", "request_signature", "draft_schedule", "open_settings", "make_document", "make_image", "make_miniapp", "list_artifacts", "show_request_card", "need_connection"], "AI 에게 주는 도구는 열린 것만(stop_work · change_work 은 돌고 있는 일이 있는 차례에만 — scripts/talk-extras.test.ts · scripts/talk-mid-change.test.ts · contact_counterpart(연락 방법 — 2026-12-12)는 언제나 · draft_schedule · open_settings · 결과물 도구는 운영자 + 스위치일 때만 차례에 붙는다 — talk-voice-phone P2 · document_checklist 는 서류 연결이 있을 때만 · check_business_number 는 스위치 + 열쇠가 있을 때만 차례에 붙는다 — scripts/documents-requirements.test.ts 5 · 8 · find_support_programs 는 창업 정보 스위치 + 열쇠(또는 가짜 엔진)일 때만 차례에 붙는다 — scripts/rule-support-finder.test.ts 5 · send_text · request_signature 는 보내기 스위치 + 연결이 있을 때만 — scripts/integrations-send.test.ts · need_connection 은 대화 카드 스위치일 때만 — scripts/talk-connect-card.test.ts 8)");
    const openedTool = TALK_TOOLS.map((tool): TalkTool => (tool.name === "find_offices" ? { ...tool, status: "ready", run: async () => ({}) } : tool));
    assert.ok(toolDefinitions(openedTool).some((tool) => tool.name === "find_offices") && talkToolBrief(openedTool).split("[준비 중인 도구")[0].includes("- find_offices | "), "도구를 열면(run + ready) 한 줄로 붙는다");
    for (const tool of readyTools()) assert.ok(tool.description.length > 40 && tool.input_schema.type === "object", `${tool.name}: 설명과 입력 모양`);
  }

  // ── 개인 식별 정보 거름 ──
  {
    assert.equal(detectPii("제 주민번호는 900101-1234567 이에요"), "resident");
    assert.equal(detectPii("9001011234567"), "resident");
    assert.equal(detectPii("카드 4111 1111 1111 1111 로 결제"), "card");
    assert.equal(detectPii("비밀번호는 hunter2!! 예요"), "password");
    for (const fine of ["도시락 하나 8,000원", "예산 100만~300만원", "개업일 2026-12-03", "하루 60개 · 주 5일", "010-1234-5678", "1234567890123456은 주문 번호", "비밀번호는 알려 드리지 않을게요".replace("는 알려", " 안 알려")]) assert.equal(detectPii(fine), null, `사업 정보는 막지 않는다 — ${fine}`);
    assert.ok(!maskPii("주민번호 900101-1234567 이고 가격은 8,000원").includes("1234567") && maskPii("가격은 8,000원").includes("8,000원"), "대화 기록을 다시 보낼 때 번호 모양만 가린다");
    assert.ok(saidByFounder("100만~300만원", ["예산은 100만 ~ 300만원 정도요"]) && !saidByFounder("500만원", ["예산은 100만원"]) && !saidByFounder("", ["아무 말"]), "근거 구절은 손님 말 안에 있어야 한다(띄어쓰기는 뜻을 바꾸지 않는다)");
  }

  // ── 요청 모양(캐시 · 도구 입력 조각 · 대화 기록) ──
  {
    const body = toolTurnBody("claude-sonnet-5-5", { system: "S", tools: toolDefinitions(), messages: [{ role: "user", content: "지난 말" }, { role: "assistant", content: "지난 답" }, { role: "user", content: [{ type: "text", text: "상태" }, { type: "text", text: "이번 말" }] }], maxOutputTokens: 1500, kind: "talk", fallbacks: true });
    assert.deepEqual(body.system, [{ type: "text", text: "S", cache_control: { type: "ephemeral" } }], "지침 끝에 캐시 표시(도구 + 지침이 한 덩어리)");
    const tail = body.messages.at(-1)!.content as Array<Record<string, unknown>>;
    assert.deepEqual(tail.at(-1)!.cache_control, { type: "ephemeral" }, "대화의 마지막 블록에 캐시 표시");
    assert.equal(JSON.stringify(body).match(/cache_control/g)!.length, 2, "캐시 표시는 둘뿐(상한 4)");
    assert.ok(body.tools.every((tool) => tool.eager_input_streaming === true), "도구 입력은 조각으로 받는다");
    assert.equal(body.stream, true); assert.deepEqual(body.output_config, { effort: "low" }); assert.equal(body.fallbacks, "default");
    assert.ok(body.max_tokens > 1500 && !("thinking" in body) && !("temperature" in body) && !("tool_choice" in body), "생각 설정 · 온도 · 도구 강제를 보내지 않는다(이 모델은 거절한다)");
    assert.ok(talkModelTakesFallbacks("claude-sonnet-5-5") && !talkModelTakesFallbacks("claude-haiku-5-5") && !talkModelTakesFallbacks("claude-sonnet-5"), "거절 대체는 받는 모델에만");
    const messages = talkMessages({ message: "이번 말 900101-1234567", state: "[상태]", history: [{ role: "assistant", text: "먼저 온 AI 말" }, { role: "user", text: "손님 말" }, { role: "assistant", text: "AI 답" }] });
    assert.equal(messages[0].role, "user", "대화는 손님 말로 시작한다");
    assert.deepEqual(messages.at(-1), { role: "user", content: [{ type: "text", text: "[상태]" }, { type: "text", text: "이번 말 [가린 번호]" }] }, "사업 상태는 손님 말 앞 블록에, 번호 모양은 가려서");
    assert.equal(USAGE_KIND_LABELS[TALK_USAGE_KIND], "자율 채팅", "관리자 화면 사용량에 이름이 있다");
  }

  // ── 4) 가짜 AI 로 처음부터: 첫 말 → (질문 없이) 계획서 확인 카드 → 스스로 말한 예산 → 딴 질문 → 사업자등록 → 준비 중인 일 → 계획서 → 개인 식별 번호 ──
  const CONFIG: LLMConfig = { provider: "anthropic", apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
  const usage: Array<{ kind: string; model: string | null; ok: boolean }> = [];
  setLlmUsageListener((entry) => usage.push({ kind: entry.kind, model: entry.model, ok: entry.ok }));
  const saves: string[] = [];
  const store: BusinessStore = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { saves.push(command.action); const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const model: TalkModel = (request) => streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND });
  const history: TalkHistoryTurn[] = [];
  let planId: string | null = null;
  async function say(message: string, options: { remote?: boolean; maxSteps?: number; model?: TalkModel; tools?: readonly TalkTool[] } = {}) {
    const events: TalkEvent[] = [];
    const current = await loadBusiness(store, OPERATOR.ownerHash, planId);
    const context: TalkToolContext = { ownerHash: OPERATOR.ownerHash, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store, remoteAvailable: options.remote ?? false, now: () => new Date("2026-12-04T03:00:00Z"), emit: (event) => events.push(event) };
    const result = await runTalkTurn({ message, history: [...history], state: businessState(current?.business ?? null) }, { model: options.model ?? model, system: talkSystemPrompt(), tools: options.tools ?? TALK_TOOLS, context, maxSteps: options.maxSteps ?? 6 });
    planId = context.planId;
    const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    const choices = events.flatMap((event) => (event.type === "choices" ? [event.options] : [])).at(-1) ?? [];
    history.push({ role: "user", text: message }, { role: "assistant", text });
    return { events, text, cards, choices, result };
  }
  const stored = async (): Promise<ServerPlan> => (await store.loadPlan(OPERATOR.ownerHash, planId!))!;
  const FIRST = "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.";
  {
    // 첫 말 — 사업이 생기고(기존 저장 모양), 말한 것은 user, 말하지 않은 칸은 기존 규칙대로 짐작(proposal)
    const first = await say(FIRST);
    assert.deepEqual(first.result.toolCalls, ["save_facts", "make_plan"], "첫 말 → 저장 + 계획서 확인 카드(접수 질문 · 보기 없음 — scripts/talk-no-questionnaire.test.ts)");
    assert.equal(first.result.reason, "end");
    assert.equal(first.result.steps, 2, "첫 말에 AI 두 걸음");
    assert.ok(planId && first.events.some((event) => event.type === "plan" && event.planId === planId), "사업이 생기면 화면에 알린다");
    const plan = await stored(), coach = readCoach(plan.answers)!;
    assert.equal(coach.fields.find((field) => field.key === "business")?.value, FIRST, "손님 말 그대로 기존 자리(coach fields)에 들어간다");
    assert.equal(coach.fields.find((field) => field.key === "business")?.basis, "user");
    assert.equal(coach.fields.find((field) => field.key === "price")?.basis, "user", "말한 가격은 말한 값");
    assert.ok(coach.fields.some((field) => field.basis === "proposal"), "말하지 않은 칸은 기존 규칙대로 짐작(proposal)으로 구분된다");
    assert.deepEqual(saves, ["start"], "기존 저장 함수의 start 한 번");
    assert.ok(!/\?/.test(first.text) && first.text.split("\n").filter(Boolean).length <= 3, `말은 짧게, 질문 없이 — ${first.text}`);
    assert.equal(first.choices.length, 0, "보기 칩이 없다(금액 · 시간을 묻지 않는다)");
    assert.deepEqual(first.cards.map((card) => card.kind), ["confirm-plan"], "다음 단계 카드 하나 — 계획서 확인([만들기]를 누르기 전에는 아무것도 시작하지 않는다)");

    // 손님이 스스로 말한 예산 — 그 말만 기존 저장 함수의 read 로 넣는다
    const second = await say("준비 예산은 3천만 원 정도예요");
    assert.deepEqual(second.result.toolCalls.slice(0, 1), ["save_facts"]);
    assert.equal(readCoach((await stored()).answers)!.fields.find((field) => field.key === "budget")?.basis, "user", "말한 예산은 말한 값");
    assert.equal(saves.at(-1), "read", "말한 사실은 기존 저장 함수의 read 로");
    assert.equal(second.choices.length, 0, "다음 질문 · 보기를 붙이지 않는다");

    // 딴 질문 — 답만 한다(되돌아가 묻는 질문이 없다)
    const before = JSON.stringify((await stored()).answers);
    const aside = await say("근데 사업자등록은 언제 해요?");
    assert.ok(/문을 열기 전/.test(aside.text) && !aside.text.includes("다시 돌아와서") && aside.choices.length === 0, `물음에는 답만 — ${aside.text}`);
    assert.equal(aside.cards.length, 0, "설명을 원하는 물음에는 카드를 내지 않는다");
    assert.equal(JSON.stringify((await stored()).answers), before, "딴 질문은 사업 정보를 바꾸지 않는다");

    // 사실이 아닌 말 — 아무것도 저장하지 않고, 묻지도 않는다
    const unsure = await say("잘 모르겠어요");
    assert.deepEqual(unsure.result.toolCalls, [], "사실이 없는 말은 저장하지 않는다");
    assert.equal(unsure.choices.length, 0);
    assert.equal(JSON.stringify((await stored()).answers), before);

    // 사업자등록 해 줘 — 서버 브라우저를 쓸 수 없는 계정: 넣을 내용 카드만. 아무것도 시작하지 않는다(시작하는 길은 scripts/talk-general.test.ts)
    const savesBefore = saves.length;
    const task = await say("사업자등록 해줄수있어?");
    assert.deepEqual(task.result.toolCalls, ["start_work"]);
    assert.equal(task.cards.length, 1, "작업 카드 하나");
    const card = task.cards[0] as Extract<TalkCard, { kind: "task" }>;
    assert.equal(card.kind, "task"); assert.equal(card.recipeId, "biz-registration"); assert.equal(card.planId, planId);
    assert.deepEqual(card.rows.map((row) => row.label), ["상호", "업종", "개업일"], "값 요약 세 줄");
    assert.ok(card.rows[2].guess && card.rows[2].value === "2026년 12월 4일", `개업일은 신청하는 날(한국 시간) · 짐작 — ${card.rows[2].value}`);
    assert.equal(card.startable, false, "작업 서버가 꺼져 있으면 넣을 내용만 보인다");
    assert.ok(card.href.startsWith("/plan/agent/biz-registration?planId="));
    assert.equal(saves.length, savesBefore, "start_work 는 아무것도 저장하지 않는다");
    assert.ok(!/시작했|접수했|제출했|신청했/.test(task.text), `시작했다고 말하지 않는다 — ${task.text}`);

    // 준비 중인 일 — 실행 카드가 없다
    const soon = await say("통신판매업 신고 해 줘");
    assert.deepEqual(soon.result.toolCalls, ["start_work"]);
    assert.equal(soon.cards.length, 0, "준비 중인 일에는 카드가 없다");
    assert.ok(/준비하고 있어요/.test(soon.text), `준비 중이라고 말한다 — ${soon.text}`);

    // 계획서 — 확인 카드만. 작성은 시작되지 않는다
    const make = await say("사업계획서 만들어 줘");
    assert.deepEqual(make.result.toolCalls, ["make_plan"]);
    assert.equal(make.cards.length, 1); assert.equal(make.cards[0].kind, "confirm-plan");
    const afterMake = await stored();
    assert.ok(!Object.keys(afterMake.sections).length && !afterMake.answers.__coach_generation && !afterMake.answers.__coach_job, "make_plan 은 작성을 시작하지 않는다(확인 카드만)");
    assert.ok(!/만들고 있|쓰고 있|작성 중/.test(make.text), `만들고 있다고 말하지 않는다 — ${make.text}`);

    // 개인 식별 번호 — AI 에게 가기 전에 가려지고(AI 는 번호를 보지 못한다), 저장소에 남지 않는다. 도구 쪽 거절은 아래에서 따로 본다
    const pii = await say("제 주민번호는 900101-1234567 이에요");
    assert.deepEqual(pii.result.toolCalls, []);
    assert.ok(/받지 않아요/.test(pii.text), `받지 않는다고 말한다 — ${pii.text}`);
    assertNoSecrets(await stored(), ["1234567"], "번호가 저장소 어디에도 없다");

    // 사용량 기록 — 걸음마다 kind talk · 모델 이름과 함께 남는다
    assert.ok(usage.length >= 11 && usage.every((entry) => entry.kind === "talk" && entry.model === "claude-sonnet-5-5" && entry.ok), `걸음마다 사용량 기록(${usage.length}건)`);
  }

  // ── 도구를 직접 불러 본다: 손님이 말하지 않은 것은 저장하지 않는다 ──
  {
    const tool = (name: string) => TALK_TOOLS.find((item) => item.name === name)!;
    const events: TalkEvent[] = [];
    const context: TalkToolContext = { ownerHash: OPERATOR.ownerHash, planId, said: ["한 달에 나가는 돈은 80만원쯤이에요"], store, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event) };
    const before = JSON.stringify((await stored()).answers);
    const guess = await tool("save_facts").run!(context, { facts: [{ key: "goal", value: "1년 안에 2호점", quote: "1년 안에 2호점을 내고 싶어요" }] }, "t1") as { saved: string[]; rejected: Array<{ what: string; why: string }> };
    assert.deepEqual(guess.saved, []); assert.equal(guess.rejected[0].what, "goal");
    assert.equal(JSON.stringify((await stored()).answers), before, "손님 말에 없는 구절은 저장되지 않는다");
    const said = await tool("save_facts").run!(context, { facts: [{ key: "structure.cost", value: "80만원", quote: "나가는 돈은 80만원쯤" }, { key: "nope", value: "x", quote: "80만원" }] }, "t2") as { saved: string[]; rejected: Array<{ what: string }> };
    assert.equal(said.saved.length, 1, `말한 값은 저장된다 — ${JSON.stringify(said)}`);
    assert.deepEqual(said.rejected.map((item) => item.what), ["nope"], "없는 칸은 거절");
    assert.equal(readCoach((await stored()).answers)!.fields.find((field) => field.key === "cost")?.basis, "user");
    const card = await tool("save_facts").run!({ ...context, said: ["카드는 4111 1111 1111 1111 이에요"] }, { facts: [{ key: "customer", value: "4111 1111 1111 1111", quote: "4111 1111 1111 1111" }] }, "t3") as { saved: string[]; rejected: Array<{ why: string }> };
    assert.ok(!card.saved.length && /never stored/.test(card.rejected[0].why), "카드 번호도 거절");
    // 사업이 없을 때: 사업 문장도 손님 말이어야 한다
    const fresh: TalkToolContext = { ...context, planId: null, said: ["꽃집 하고 싶어요"] };
    const invented = await tool("save_facts").run!(fresh, { business: "프리미엄 플라워 구독 서비스" }, "t4") as { error?: string };
    assert.ok(invented.error && fresh.planId === null, "AI 가 지어낸 사업 문장으로는 사업을 만들지 않는다");
    for (const name of ["get_business", "make_plan", "show_card"]) {
      const out = await tool(name).run!({ ...fresh, emit: (event) => events.push(event) }, { task: "biz-registration", what: "plan" }, "t5") as { error?: string };
      assert.ok(out.error, `${name}: 사업이 없으면 카드 없이 먼저 사업을 묻게 한다`);
    }
    assert.ok(!events.some((event) => event.type === "card"), "사업이 없으면 카드를 내지 않는다");
    const noPlanYet = await tool("show_card").run!(context, { what: "plan" }, "t6") as { error?: string };
    assert.ok(noPlanYet.error, "없는 계획서의 카드는 내지 않는다");
    const choices: TalkEvent[] = [];
    await tool("offer_choices").run!({ ...context, emit: (event) => choices.push(event) }, { options: ["가", "가", "나", "다", "라", "마"], unsure: true }, "t7");
    assert.deepEqual(choices, [{ type: "choices", options: ["가", "나", "다", "라", "잘 모르겠어요"] }], "보기는 네 개까지 + 잘 모르겠어요");
    // 카드마다 단추 하나 — 카드 모양에 단추 자리는 하나(href 또는 시작)뿐이다
    const source = readFileSync(new URL("../lib/talk/protocol.ts", import.meta.url), "utf8");
    assert.ok(!/actions\s*:|buttons\s*:/.test(source), "카드 모양에 단추 목록이 없다(카드마다 단추 하나)");
  }

  // ── 걸음 상한 · 자리만 있는 도구 · 읽지 못한 입력 · 실패 ──
  {
    let calls = 0;
    const turn = (blocks: Array<{ name: string; input?: Record<string, unknown>; invalid?: string }>, text = ""): ToolTurnResult => ({ ok: true, text, stopReason: blocks.length ? "tool_use" : "end_turn", usage: null,
      content: [...(text ? [{ type: "text", text }] : []), ...blocks.map((block, index) => ({ type: "tool_use", id: `c${calls}-${index}`, name: block.name, input: block.input ?? {} }))],
      calls: blocks.map((block, index) => ({ id: `c${calls}-${index}`, name: block.name, input: block.input ?? {}, ...(block.invalid !== undefined ? { invalid: block.invalid } : {}) })) });
    const looping: TalkModel = async () => { calls += 1; return turn([{ name: "get_business" }]); };
    const capped = await say("계속 돌아 봐", { model: looping, maxSteps: 3 });
    assert.equal(calls, 3, "걸음 상한만큼만 AI 를 부른다");
    assert.equal(capped.result.reason, "steps"); assert.ok(capped.text.includes(TALK_MESSAGES.steps), "상한에 닿으면 정직하게 멈춘다고 말한다");
    assert.deepEqual(capped.events.at(-1), { type: "done", reason: "steps", steps: 3 });

    // 자리만 있는 도구 · 없는 도구 · 읽지 못한 입력 — 실행하지 않고 오류 결과로 답한다
    let seen: unknown[] = [];
    const sequence = [turn([{ name: "find_offices", input: { area: "마포" } }, { name: "rm_rf" }, { name: "save_facts", invalid: "{\"facts\": [" }]), turn([], "지금은 준비하고 있어요.")];
    const scripted: TalkModel = async (request) => { seen = request.messages.at(-1)!.content as unknown[]; return sequence.shift()!; };
    const savesBefore = saves.length;
    const soon = await say("소호오피스 찾아 줘", { model: async (request) => { const next = await scripted(request); return next; } });
    assert.deepEqual(soon.result.toolCalls, [], "셋 다 실행되지 않았다");
    assert.equal(saves.length, savesBefore);
    const results = seen as Array<{ type: string; is_error?: boolean; content: string; tool_use_id: string }>;
    assert.ok(results.length === 3 && results.every((item) => item.type === "tool_result" && item.is_error === true), "모든 도구 부름에 오류 결과로 답한다");
    assert.ok(results[0].content.includes("준비 중") && results[1].content.includes("unknown tool") && results[2].content.includes("INVALID_JSON"));
    assert.equal(soon.cards.length, 0);

    // AI 호출 실패 · 거절 · 잘림 — 그 걸음의 도구는 실행하지 않고, 정직하게 답하지 못했다고 한다
    for (const failure of ["refusal", "output_limit", "unavailable"] as const) {
      const failing: TalkModel = async () => ({ ...turn([{ name: "make_plan" }]), ok: false, failure });
      const failed = await say("계획서 만들어 줘", { model: failing });
      assert.equal(failed.result.reason, "failed"); assert.deepEqual(failed.result.toolCalls, [], `${failure}: 도구를 실행하지 않는다`);
      // 실패 이름마다 표의 줄(lib/talk/fail-table.ts — 거절은 '다른 부탁을', 잘림은 '범위를 좁혀', 그 밖은 '다시 보내')
      assert.ok(failed.events.some((event) => event.type === "error" && event.code === failure && event.message === talkFailLine(failure)) && failed.cards.length === 0);
    }
  }

  // ── 말 먼저: AI 가 말 없이 도구만 불러도 화면에 한 줄이 반드시 나온다 · 보기 칩은 카드와 겹치지 않고 잇달아 되풀이하지 않는다(2026-12-04 실제 AI 확인) ──
  {
    let n = 0;
    const silent = (blocks: Array<{ name: string; input?: Record<string, unknown> }>): ToolTurnResult => { n += 1; return { ok: true, text: "", stopReason: blocks.length ? "tool_use" : "end_turn", usage: null,
      content: blocks.map((block, index) => ({ type: "tool_use", id: `s${n}-${index}`, name: block.name, input: block.input ?? {} })), calls: blocks.map((block, index) => ({ id: `s${n}-${index}`, name: block.name, input: block.input ?? {} })) }; };
    const script = (...steps: ToolTurnResult[]): TalkModel => async () => steps.shift() ?? silent([]);
    const savedPlan = planId, savedHistory = history.splice(0);
    planId = null;
    // 첫 말: 저장 + 보기만(말 없음) → 한 일 한 줄 + 질문 문장이 말로 나온다. AI 를 더 부르지 않는다(보기는 갈림길 — 금액 보기는 아래)
    const before = n;
    const first = await say("꽃집을 하고 싶어요", { model: script(silent([{ name: "save_facts", input: { business: "꽃집을 하고 싶어요" } }, { name: "offer_choices", input: { question: "어느 동네에서 열까요?", options: ["망원동", "연남동"] } }])) });
    assert.equal(n - before, 1, "말을 채우려고 AI 를 한 번 더 부르지 않는다");
    assert.equal(first.text, "말씀하신 내용은 적어 뒀어요. 나머지는 제가 먼저 정해 둘게요.\n\n어느 동네에서 열까요?", `말 없이 도구만 불러도 한 줄 + 질문이 나온다 — ${first.text}`);
    assert.deepEqual(first.choices, ["망원동", "연남동"]);
    // 금액 보기 — 내지 않고, 차례도 끝내지 않는다(AI 가 짐작으로 둔 채 이어 간다). 질문 문장도 말로 붙지 않는다
    const steps = n;
    const money = await say("예산은 아직 몰라요", { model: script(silent([{ name: "offer_choices", input: { question: "준비에 쓸 수 있는 돈은 얼마인가요?", options: ["100만원 미만", "300만원쯤"] } }])) });
    assert.deepEqual(money.choices, [], "금액 보기는 화면에 나가지 않는다");
    assert.equal(n - steps, 2, "막힌 보기 뒤에 AI 가 한 걸음 더 이어 간다");
    assert.ok(!money.text.includes("얼마인가요"), `막힌 질문 문장은 말로 붙지 않는다 — ${money.text}`);
    // 물음 + 부탁: 저장 → 작업 카드 → 보기(말 없음) → 카드의 한 줄이 말로 나오고, 보기 칩은 카드와 겹쳐 내지 않는다
    const asked = await say("사업자등록 해 줄 수 있어요?", { model: script(silent([{ name: "save_facts", input: {} }, { name: "start_work", input: { goal: "사업자등록 해 줘", plan: "", hint_recipe: "biz-registration" } }, { name: "offer_choices", input: { question: "어느 지점부터 할까요?", options: ["강남점", "홍대점"] } }])) });
    assert.equal(asked.cards.length, 1);
    assert.ok(asked.text.startsWith("사업자등록: 대신 해 드리는 건 아직 준비하고 있어요.") && !asked.text.includes("어느 지점"), `카드에 한 줄이 따라온다(진행 질문은 미룬다) — ${asked.text}`);
    assert.deepEqual(asked.choices, [], "카드를 낸 차례에는 보기 칩을 내지 않는다(한 상태에 한 가지)");
    // 손님이 정하지 않은 이름은 상호 줄에 '짐작' — 이름을 말하면 사라진다
    const nameRow = (asked.cards[0] as Extract<TalkCard, { kind: "task" }>).rows.find((row) => row.label === "상호")!;
    assert.equal(nameRow.guess, true, `서비스가 지은 이름(${nameRow.value})은 짐작 표시`);
    const named = await say("가게 이름은 봄날꽃집으로 할게요", { model: script(silent([{ name: "save_facts", input: { name: "봄날꽃집" } }, { name: "start_work", input: { goal: "사업자등록 해 줘", plan: "", hint_recipe: "biz-registration" } }])) });
    const namedRow = (named.cards[0] as Extract<TalkCard, { kind: "task" }>).rows.find((row) => row.label === "상호")!;
    assert.ok(namedRow.value === "봄날꽃집" && !namedRow.guess, "손님이 말한 이름은 짐작이 아니다");
    // 같은 보기를 잇달아 내지 않는다
    const tool = TALK_TOOLS.find((item) => item.name === "offer_choices")!, shown: TalkEvent[] = [];
    const base: TalkToolContext = { ownerHash: OPERATOR.ownerHash, planId, said: [], store, remoteAvailable: false, now: () => new Date(), emit: (event) => shown.push(event), lastChoices: ["강남점", "홍대점"], turn: { say: [], question: "", cards: 0 } };
    assert.equal((await tool.run!(base, { question: "?", options: ["홍대점", "강남 점"] }, "x") as { shown: number }).shown, 0, "바로 앞 차례와 같은 보기는 생략");
    assert.equal((await tool.run!(base, { question: "언제 열까요?", options: ["12월 5일", "12월 6일"] }, "y") as { shown: number }).shown, 2, "다른 보기는 낸다");
    assert.equal(shown.length, 1); assert.equal(base.turn!.question, "언제 열까요?");
    // 걸음이 바뀌면 문단도 바뀐다 — 도구를 부르기 전의 말과 그 뒤의 말이 한 줄로 붙지 않는다(2026-12-04 실제 AI: "…확인해 보세요.사업자등록 준비 카드를…")
    {
      const lines = [["네, 대신 준비해 드려요."], ["카드를 띄워 ", "뒀어요."], ["\n\n이어서 볼까요?"]];
      const stepped: TalkModel = async (request) => { const mine = lines.shift() ?? []; mine.forEach((chunk) => request.onText?.(chunk)); return lines.length ? { ...silent([{ name: "save_facts", input: {} }]), text: mine.join("") } : { ...silent([]), text: mine.join("") }; };
      const spoken = await say("사업자등록 해 줄 수 있어요?", { model: stepped });
      assert.equal(spoken.text, "네, 대신 준비해 드려요.\n\n카드를 띄워 뒀어요.\n\n이어서 볼까요?", `걸음 사이는 빈 줄 하나 — ${JSON.stringify(spoken.text)}`);
    }
    // 아무 도구도 말도 없으면 지어내지 않는다
    const nothing = await say("음", { model: script(silent([])) });
    assert.equal(nothing.text, "");
    planId = savedPlan; history.splice(0, history.length, ...savedHistory);
    assert.deepEqual(parseTalkRequest({ message: "안녕", history: [], shown: ["가", 3, "", "나"] })?.shown, ["가", "나"], "앞 차례의 보기는 글만 받는다");
    const speak = TALK_RULES.find((rule) => rule.id === "speak")!.text, askRule = TALK_RULES.find((rule) => rule.id === "ask")!.text;
    assert.ok(/begins with text for the founder/.test(speak) && /never appear without your words/.test(speak), "규칙 표: 말 먼저");
    assert.ok(/do not open a new set-up question in that turn/.test(askRule) && /never show the same reply options two turns in a row/i.test(askRule) && /never show reply options together with a card/.test(askRule), "규칙 표: 물음에는 답으로 끝내고, 같은 보기를 되풀이하지 않는다");
    assert.ok(/First write your reply to the founder as text/.test(tool.description) && (tool.input_schema.required as string[]).includes("question"), "보기 도구: 말 먼저 + 질문 문장");
  }

  // ── 소스 규칙: 서버는 대화를 저장하지 않고, 새 저장 모양 · 마이그레이션을 만들지 않는다 ──
  {
    const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
    const route = read("app/api/talk/route.ts"), server = read("lib/talk/server.ts"), business = read("lib/talk/business.ts"), turn = read("lib/llm/tool-turn.ts");
    assert.ok(/admitTalkTurn\(/.test(route) && route.indexOf("admitTalkTurn(") < route.indexOf("runTalkTurn("), "문 · 상한이 AI 호출보다 먼저");
    assert.ok(/crossSiteBlocked\(request\)/.test(route), "다른 사이트의 화면이 부르지 못한다");
    assert.ok(!/savePlanState|getServerSupabase|\.from\(/.test(route + server + business), "자율 채팅은 저장소를 직접 만지지 않는다 — 기존 저장 함수(saveIntakeCommand)로만");
    assert.ok(/saveIntakeCommand\(/.test(server) && /agentDeps\.isOperator/.test(server) && /checkRateLimit\(TALK_DAILY_BUCKET/.test(server) && /const TALK_DAILY_BUCKET = TALK_USAGE_BUCKET;/.test(server) && /talkPlanCapReached\(/.test(server) && !/planLifetime/.test(server), "기존 저장 · 운영자 판별 · 한도 카운터 · 비용 상한을 재사용한다");
    // 2026-12-10 기대 바뀜(규칙이 바뀜): 비용 상한은 평생 합(planFreeAiCapReached)이 아니라 오늘 창의 합(talkPlanCapReached) — 거절 줄이 '내일 다시'라서(scripts/rule-tomorrow-resets.test.ts)
    assert.ok(/recordLlmUsage\(/.test(turn) && /api\.anthropic\.com\/v1\/messages/.test(turn) && !/@anthropic-ai\/sdk/.test(turn), "AI 호출은 기존 호출 계층과 같은 길(사용량 기록 포함)");
    assert.ok(!/TALK_ENABLED/.test(read("wrangler.jsonc")), "운영 설정에는 켜는 값이 없다(꺼져 있다)");
  }

    console.log("talk-engine: 문 걸기 · 상한 · 지침 조립 · 도구 규칙 · 가짜 AI 대화 통과");
}

main().catch((error) => { console.error(error); process.exit(1); });
