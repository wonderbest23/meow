import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { CoachJob } from "../lib/plan-builder/coach-job-types";
import { ksicStructure } from "../lib/plan-builder/ksic";
import type { IntakeCommand, IntakeJobRequest, IntakeSnapshot } from "../lib/plan-builder/intake-types";
import type { IntakeMode, IntakeQuestion } from "../lib/plan-builder/intake-questions";
import type { IntakeExtractCandidate, IntakeExtractNote } from "../lib/plan-builder/intake-extraction";

type ProviderBody = {
  model: string;
  input: Array<{ role: string; content: string }>;
  text?: { format?: { name?: string; type?: string; strict?: boolean } };
  max_output_tokens?: number;
};
type Session = { ownerHash: string; planId: string };
type Saved = Awaited<ReturnType<typeof import("../lib/plan-builder/intake-service").saveIntakeCommand>>;
type Command = Omit<IntakeCommand, "planId" | "revision" | "requestId">;

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}

function completion(value: unknown) {
  return Response.json({ status: "completed", output_text: typeof value === "string" ? value : JSON.stringify(value) });
}

async function main() {
  // Never load an env file or inspect inherited credentials. All relevant config is synthetic.
  Object.assign(process.env, {
    NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "",
    NEXT_PUBLIC_SUPABASE_URL: "", NEXT_PUBLIC_SUPABASE_ANON_KEY: "", RATE_LIMIT_BACKEND: "memory",
    PLAN_ACCOUNT_LINKING_ENABLED: "false", NEXT_PUBLIC_BUSINESS_INTAKE_V2: "1",
    OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "", OPENAI_MODEL: "intake-service-fixture",
    // 가짜 응답이 OpenAI 형식이라 예전 OpenAI 우선 경로로 고정한다(Claude 통일 기본값은 llm-config 테스트가 검사).
    LLM_TEXT_PROVIDER: "openai",
    ANTHROPIC_MODEL: "intake-fallback-fixture", PLANNING_MODEL: "intake-service-fixture",
  });
  const originalFetch = globalThis.fetch;
  const calls: Array<{ url: string; body: ProviderBody }> = [];
  const unexpected: string[] = [];
  let respond: (body: ProviderBody) => Response | Promise<Response> = () => { throw new Error("Unexpected provider call"); };
  globalThis.fetch = async (url, init) => {
    const target = String(url);
    if (target !== "https://api.openai.com/v1/responses") {
      unexpected.push(target);
      throw new Error(`Unexpected network destination (never contacted): ${target}`);
    }
    const body = JSON.parse(String(init?.body)) as ProviderBody;
    calls.push({ url: target, body });
    const authorization = new Headers(init?.headers).get("authorization");
    if (authorization !== "Bearer intake-service-dummy-openai") {
      unexpected.push("non-fixture authorization");
      throw new Error("Only synthetic credentials are allowed");
    }
    return respond(body);
  };

  const failures: string[] = [];
  let passed = 0;
  try {
    const { saveIntakeCommand, executeIntakeJob, updateIntakeJob, expireStaleIntakeJob, intakeDailyAllowance } = await import("../lib/plan-builder/intake-service");
    const { readIntake, IntakeError, intakeJobClock } = await import("../lib/plan-builder/intake-core");
    const { intakeStructureBrief } = await import("../lib/plan-builder/intake-structure-brief");
    const { COACH_KEY, COACH_TYPES, readCoach, coachDocumentRevision } = await import("../lib/plan-builder/coach");
    const { emptyCoach, generateAndSaveCoach } = await import("../lib/plan-builder/coach-job");
    const { COACH_JOB_KEY, readCoachJob } = await import("../lib/plan-builder/coach-job-types");
    const { loadPlanState, savePlanState, normalizeState } = await import("../lib/plan-builder/plan-server-store");
    const { resolvePlanningLLMConfig } = await import("../lib/llm/config");

    function configureAI(enabled: boolean) {
      process.env.OPENAI_API_KEY = enabled ? "intake-service-dummy-openai" : "";
      // A configured alternate makes unintended fallback observable in the fetch mock.
      process.env.ANTHROPIC_API_KEY = enabled ? "intake-service-dummy-anthropic" : "";
    }

    async function check(name: string, run: () => Promise<void>) {
      calls.length = 0; unexpected.length = 0;
      configureAI(false);
      respond = () => { throw new Error(`Unexpected provider call in ${name}`); };
      try {
        await run();
        assert.deepEqual(unexpected, [], "no storage network, live calls, or cross-provider fallback");
        passed++;
        console.log(`PASS ${name}`);
      } catch (error) {
        failures.push(name);
        console.error(`FAIL ${name}`, error);
      }
    }

    async function load(session: Session) {
      const state = await loadPlanState(session.ownerHash);
      const plan = state.plans.find(item => item.id === session.planId);
      assert.ok(plan, "saved plan exists");
      const coach = readCoach(plan.answers), intake = readIntake(plan.answers);
      assert.ok(coach, "saved coach exists");
      assert.ok(intake, "saved intake exists");
      return { state, plan, coach, intake };
    }

    async function start(mode: IntakeMode = "startup") {
      const ownerHash = `intake-service-${randomUUID()}`;
      const result = await saveIntakeCommand(ownerHash, { action: "start", mode, revision: 0, requestId: randomUUID() });
      return { ownerHash, planId: result.plan.id, result };
    }

    async function send(session: Session, command: Command, ai = false): Promise<Saved> {
      const current = await load(session);
      return saveIntakeCommand(session.ownerHash, {
        ...command, planId: session.planId, revision: current.coach.revision, requestId: randomUUID(),
      }, { aiAvailable: ai, aiAllowed: ai });
    }

    function jobRequest(session: Session, saved: Saved): IntakeJobRequest {
      assert.ok(saved.job, "AI job must be durably queued before execution");
      return { ownerHash: session.ownerHash, planId: session.planId, jobId: saved.job.id };
    }

    function assertIntakeError(code: string, status: number) {
      return (error: unknown) => error instanceof IntakeError && error.code === code && error.status === status;
    }

    function extracted(body: ProviderBody, fieldKey: IntakeExtractCandidate["fieldKey"], value: string, quote: string) {
      assert.equal(body.text?.format?.name, "intake_extract");
      assert.equal(body.text?.format?.strict, true);
      assert.equal(body.max_output_tokens, 1200);
      const payload = JSON.parse(body.input[1].content) as { notes: IntakeExtractNote[] };
      assert.equal(payload.notes.length, 1);
      assert.deepEqual(Object.keys(payload.notes[0]).sort(), ["id", "text"], "stored metadata must be projected out before extraction");
      assert.ok(payload.notes[0].text.includes(quote));
      return completion({ candidates: [{ fieldKey, value, quote, noteId: payload.notes[0].id }] });
    }

    function answerFor(question: IntakeQuestion, snapshot: IntakeSnapshot): Pick<IntakeCommand, "value" | "unknown"> {
      if (question.id === "capacity") return { unknown: true };
      if (question.id === "candidate") {
        assert.ok(snapshot.candidateIdeas.length > 0);
        return { value: snapshot.candidateIdeas[0].id };
      }
      if (question.kind === "single" || question.kind === "multi") {
        assert.ok(question.options?.length);
        return { value: question.kind === "multi" ? [question.options[0].value] : question.options[0].value };
      }
      const values: Record<string, string | number> = {
        business: "직장인 프로필 촬영 사업", experience: "사진 촬영과 고객 응대 경험", customer: "직장인",
        problem: "예약 가능한 촬영 시간을 찾기 어려움", offer: "프로필 촬영 1회", channel: "직접 예약",
        price: "50000원", budget: 1000000, livingCost: 1500000, hoursPerWeek: 10, sales: 500000, cost: 100000,
        "structure.unitCost": 10000, "structure.cost": 100000,
        period: "2026-08-01 / 2026-08-31", goal: "다음 달 고객 반응 확인",
      };
      assert.ok(question.id in values, `add an explicit fixture for ${question.id}`);
      return { value: values[question.id] };
    }

    await check("plain new chat reuses an untouched business instead of piling up empty ones", async () => {
      const first = await start();
      const requestId = randomUUID();
      const again = await saveIntakeCommand(first.ownerHash, { action: "start", mode: "startup", revision: 0, requestId });
      assert.equal(again.plan.id, first.planId, "아무것도 답하지 않은 사업 자리를 다시 쓴다");
      const replay = await saveIntakeCommand(first.ownerHash, { action: "start", mode: "startup", revision: 0, requestId });
      assert.equal(replay.plan.id, first.planId, "같은 요청을 다시 보내도 같은 사업");
      assert.equal(replay.duplicate, true);
      assert.equal((await loadPlanState(first.ownerHash)).plans.length, 1, "빈 '새 사업'이 쌓이지 않는다");
      await send(first, { action: "answer", questionId: "business", value: "직장인 프로필 촬영 사업" });
      const fresh = await saveIntakeCommand(first.ownerHash, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
      assert.notEqual(fresh.plan.id, first.planId, "답을 시작한 사업은 다시 쓰지 않는다");
      const operating = await saveIntakeCommand(first.ownerHash, { action: "start", mode: "operating", revision: 0, requestId: randomUUID() });
      assert.notEqual(operating.plan.id, fresh.plan.id, "다른 유형으로 시작하면 빈 사업을 가져가지 않는다");
    });

    await check("plan limit names the limit", async () => {
      const ownerHash = `intake-limit-${randomUUID()}`;
      for (let index = 0; index < 20; index++) await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: `동네 사업 ${index + 1}`, revision: 0, requestId: randomUUID() });
      await assert.rejects(saveIntakeCommand(ownerHash, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() }), (error: unknown) => error instanceof IntakeError && error.code === "plan_limit" && error.status === 429 && /최대 20개/.test(error.message));
    });

    await check("unified start stores an unclassified question atomically without AI or confirmed facts", async () => {
      configureAI(true);
      const ownerHash = `intake-note-start-${randomUUID()}`;
      const command: IntakeCommand = { action: "start", mode: "exploring", message: "카페가 괜찮을까요?", noteIntent: "question", revision: 0, requestId: randomUUID() };
      const first = await saveIntakeCommand(ownerHash, command, { aiAvailable: true, aiAllowed: true });
      assert.equal(first.snapshot.coach.fields.length, 0);
      assert.equal(first.snapshot.intake.notes[0].status, "stored");
      assert.equal(first.snapshot.intake.notes[0].intent, "question");
      assert.equal(first.job, null);
      const replay = await saveIntakeCommand(ownerHash, command, { aiAvailable: true, aiAllowed: true });
      assert.equal(replay.snapshot.coach.messages.length, 1);
      assert.equal(replay.snapshot.intake.notes.length, 1);
      assert.equal(calls.length, 0);
      await assert.rejects(saveIntakeCommand(`invalid-${randomUUID()}`, { ...command, questionId: "business", value: "카페" }), assertIntakeError("invalid_start", 400));
    });

    await check("selected answer and supplementary prose save atomically without confirming prose or calling AI", async () => {
      const session = await start();
      const request: IntakeCommand = { action: "answer", planId: session.planId, revision: session.result.snapshot.coach.revision, requestId: randomUUID(), questionId: "industry", value: "software", message: "예산: 0원. 온라인으로만 제공하고 싶어요" };
      const before = await load(session);
      const result = await saveIntakeCommand(session.ownerHash, request, { aiAvailable: true, aiAllowed: true });
      assert.equal(result.snapshot.intake.answers.industry.value, "software");
      assert.equal(result.snapshot.intake.notes.at(-1)?.text, request.message);
      assert.equal(result.snapshot.intake.notes.at(-1)?.intent, "memo");
      assert.equal(result.snapshot.intake.notes.at(-1)?.status, "stored");
      assert.equal(result.snapshot.coach.fields.find(field => field.key === "budget"), undefined, "additional prose is not silently treated as a confirmed budget");
      assert.equal(result.snapshot.intake.candidates.length, 0);
      assert.equal(result.job, null);
      const duplicate = await saveIntakeCommand(session.ownerHash, request);
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.snapshot.intake.notes.length, 1);
      assert.equal(duplicate.snapshot.coach.messages.length, before.coach.messages.length + 2);
      await assert.rejects(saveIntakeCommand(`unrelated-${randomUUID()}`, request), assertIntakeError("not_found", 404));
      await assert.rejects(saveIntakeCommand(session.ownerHash, { ...request, requestId: randomUUID(), message: "stale note" }), assertIntakeError("revision_conflict", 409));
      const reload = await load(session);
      assert.equal(reload.intake.notes.length, 1);
      assert.equal(reload.intake.notes[0].text, request.message);
      assert.equal(calls.length, 0);
    });

    await check("explicit help stores the question once and replays the same queued job", async () => {
      const session = await start();
      const request: IntakeCommand = { action: "help", planId: session.planId, revision: session.result.snapshot.coach.revision, requestId: randomUUID(), message: "첫 고객을 어떻게 찾을까요?" };
      await assert.rejects(saveIntakeCommand(session.ownerHash, request), assertIntakeError("ai_unavailable", 503));
      assert.equal((await load(session)).intake.notes.length, 0, "rejected calls do not partially persist; the browser retains the draft");
      const queued = await saveIntakeCommand(session.ownerHash, request, { aiAvailable: true, aiAllowed: true });
      assert.equal(queued.snapshot.intake.notes[0].intent, "question");
      assert.equal(queued.snapshot.coach.messages.at(-1)?.text, request.message);
      assert.equal(queued.job?.kind, "help");
      const replay = await saveIntakeCommand(session.ownerHash, request, { aiAvailable: true, aiAllowed: true });
      assert.equal(replay.snapshot.intake.job?.id, queued.job!.id);
      assert.equal(replay.snapshot.intake.notes.length, 1);
      assert.equal(replay.snapshot.coach.messages.length, queued.snapshot.coach.messages.length);
      assert.equal(calls.length, 0, "saving an explicit job never sends the provider request inline");
    });

    await check("deferred notes preserve original input and document version even when AI is configured", async () => {
      const session = await start();
      await send(session, { action: "answer", questionId: "business", value: "사진 촬영 서비스" });
      const before = await load(session);
      configureAI(true);
      const note = await send(session, { action: "note", message: "예산: 100만원\n고객: 직장인", noteIntent: "memo" }, true);
      assert.equal(note.job, null);
      assert.equal(note.snapshot.intake.candidates.length, 0);
      assert.equal(note.snapshot.intake.notes.at(-1)?.status, "stored");
      assert.equal(coachDocumentRevision(note.snapshot.coach), coachDocumentRevision(before.coach));
      assert.deepEqual(note.snapshot.coach.fields, before.coach.fields);
      const extraction = await send(session, { action: "extract" }, true);
      assert.equal(extraction.job?.kind, "extract");
      assert.equal(extraction.job?.noteIds.length, 1);
      assert.equal(calls.length, 0, "Scheduling is not execution; note collection never calls the provider");
    });

    await check("typed first message atomically starts, saves and replays without AI", async () => {
      configureAI(true);
      const ownerHash = `intake-entry-${randomUUID()}`;
      const command: IntakeCommand = { action: "start", mode: "startup", questionId: "business", value: "2d게임 만들어주는 웹사이트", revision: 0, requestId: randomUUID() };
      const initial = await saveIntakeCommand(ownerHash, command, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: initial.plan.id };
      assert.equal(initial.snapshot.coach.fields.find(field => field.key === "business")?.value, command.value);
      assert.equal(initial.snapshot.intake.answers.business.messageId, command.requestId);
      assert.equal(initial.snapshot.nextQuestion?.id, "industry");
      assert.equal(initial.job, null);
      const replay = await saveIntakeCommand(ownerHash, command, { aiAvailable: true, aiAllowed: true });
      assert.equal(replay.duplicate, true);
      assert.equal((await load(session)).coach.messages.filter(message => message.id === command.requestId).length, 1);
      const next = await send(session, { action: "answer", questionId: "industry", value: "software" });
      assert.equal(next.snapshot.nextQuestion?.id, "customer", "Do not ask the already typed business description again");
      await assert.rejects(() => saveIntakeCommand(ownerHash, { ...command, value: "changed payload" }), assertIntakeError("request_reused", 409));
      await assert.rejects(() => send(session, { action: "start", mode: "startup", questionId: "business", value: "덮어쓰기 시도" }), assertIntakeError("start_exists", 409));
      assert.equal((await load(session)).coach.fields.find(field => field.key === "business")?.value, command.value);
      assert.equal(calls.length, 0);
    });

    await check("a making-code business sold online is labelled 제조 · 온라인 판매, and a 0원 price is still saved", async () => {
      // 캔들 공방(33992 연소물 제조)은 판매 방식을 따라 온라인 판매 업종으로 묶는다 — 대화 말풍선에는 '…제조업 (유통 · 온라인 판매)' 대신 제조로 보인다
      const ownerHash = `intake-ksic-candle-${randomUUID()}`;
      const initial = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "직접 만든 캔들을 스마트스토어에서 팔고 싶어요", revision: 0, requestId: randomUUID() });
      const session = { ownerHash, planId: initial.plan.id };
      const picked = await send(session, { action: "answer", questionId: "industry", value: "retail_commerce", ksic: "33992" });
      assert.equal(picked.snapshot.intake.sector, "retail_commerce", "the stored sector is unchanged");
      assert.equal(picked.snapshot.coach.business.industry, "유통 · 온라인 판매", "the stored industry label keeps mapping back to the sector");
      const bubble = (await load(session)).coach.messages.filter(message => message.role === "user").at(-1)?.text ?? "";
      assert.ok(bubble.includes("(제조 · 온라인 판매)") && !bubble.includes("유통"), bubble);
      // 0원은 서버가 그대로 받는다(무료 상품) — 확인은 보내기 전에 화면이 한 번 묻는다
      const priced = await send(session, { action: "answer", questionId: "price", value: "0원" });
      assert.equal(priced.snapshot.intake.answers.price?.status, "answered");
      assert.match(String(priced.snapshot.intake.answers.price?.value), /^0(원)?$/);
    });

    await check("industry answer with a KSIC code stores the code, derives the sector and labels the message", async () => {
      configureAI(true);
      const ownerHash = `intake-ksic-${randomUUID()}`;
      const initial = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "동네에서 작은 카페를 하고 싶어요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: initial.plan.id };
      assert.ok(initial.snapshot.ksicCandidates.some(item => item.code === "56221"), `KSIC candidates from the business text: ${initial.snapshot.ksicCandidates.map(item => item.code).join(",")}`);
      await assert.rejects(() => send(session, { action: "answer", questionId: "industry", value: "food_beverage", ksic: "99999" }), assertIntakeError("invalid_ksic", 400));
      const next = await send(session, { action: "answer", questionId: "industry", value: "general", ksic: "56221" });
      assert.equal(next.snapshot.intake.sector, "food_beverage", "the sector follows the KSIC code, not the coarse value");
      assert.equal(next.snapshot.intake.answers.industry.value, "food_beverage");
      assert.equal(next.snapshot.ksic?.code, "56221");
      assert.equal(next.snapshot.ksic?.structure?.license, "registration");
      assert.equal(next.snapshot.coach.business.industry, "카페 · 음식점");
      assert.ok((await load(session)).coach.messages.some(message => message.role === "user" && message.text.includes("커피 전문점")), "the user message carries the KSIC name");
      const again = await send(session, { action: "answer", questionId: "industry", value: "software" });
      assert.equal(again.snapshot.ksic, null, "re-answering without a code clears it");
      assert.equal(again.snapshot.intake.sector, "software");
      // 구조 기본값 반영: 월 구독형 소프트웨어는 가격 기준이 "1명 한 달", 요약에 구조 라벨이 붙는다
      const saasOwner = `intake-ksic-saas2-${randomUUID()}`;
      const saas2 = await saveIntakeCommand(saasOwner, { action: "start", mode: "startup", questionId: "business", value: "소규모 팀용 예약 관리 SaaS를 만들고 있어요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const saasNext = await send({ ownerHash: saasOwner, planId: saas2.plan.id }, { action: "answer", questionId: "industry", value: "software", ksic: "58222" });
      assert.equal(saasNext.snapshot.questions.find(question => question.id === "price")?.period, "1명 한 달", "price basis follows the KSIC revenue structure");
      assert.ok(saasNext.snapshot.ksic?.summary.includes("월 정기 결제"), `summary labels: ${saasNext.snapshot.ksic?.summary.join(",")}`);
      assert.equal(saasNext.snapshot.ksic?.licenseHint, null);
      // 구조 기준 상세 팩과 손익 계산: 월 구독 모델은 유지 기간 → 변동비 → 고정비가 업종 상세 앞에 오고, 답이 차면 손익분기·생애 매출이 계산된다(AI 0회)
      const saasSession = { ownerHash: saasOwner, planId: saas2.plan.id };
      assert.ok(saasNext.snapshot.financialSummary.includes("아직 없는 값"), saasNext.snapshot.financialSummary);
      const withDetails = await send(saasSession, { action: "details" });
      const ids = withDetails.snapshot.questions.map(question => question.id), at = ids.indexOf("structure.retentionMonths");
      assert.deepEqual(ids.slice(at, at + 2), ["structure.retentionMonths", "software.workflow"], ids.join(","));
      // 변동비·고정비는 추가 팩이 아니라 기본 질문(가격 바로 뒤)에서 묻는다: 손익 계산 세 값이 기본 흐름에서 모두 모인다
      assert.deepEqual(ids.slice(ids.indexOf("price"), ids.indexOf("price") + 3), ["price", "structure.unitCost", "structure.cost"], ids.join(","));
      assert.equal(ids.filter(id => id === "structure.unitCost").length, 1, "no duplicate cost question in the extra pack");
      assert.equal(withDetails.snapshot.questions.find(question => question.id === "structure.unitCost")?.period, "이용자 1명(월)");
      await send(saasSession, { action: "answer", questionId: "price", value: "30000원" });
      await send(saasSession, { action: "answer", questionId: "capacity", value: "대표자 혼자 / 한 달 50명" });
      await send(saasSession, { action: "answer", questionId: "structure.retentionMonths", value: "12개월" });
      await send(saasSession, { action: "answer", questionId: "structure.unitCost", value: "3000원" });
      const priced = await send(saasSession, { action: "answer", questionId: "structure.cost", value: "100만원" });
      for (const text of ["월 정기 결제 기준", "손익분기: 월 42명", "이용 기간 평균 12개월", "생애 매출 360,000원", "월 이탈률 약 8%", "매달 신규 약 5명", "월 50명 감당 기준"]) assert.ok(priced.snapshot.financialSummary.includes(text), `${text} in: ${priced.snapshot.financialSummary}`);
      assert.equal(priced.snapshot.intake.answers["structure.retentionMonths"]?.value, 12);
      assert.equal(priced.snapshot.summary.find(item => item.id === "unitCost")?.label, "이용자 1명당 월 비용");
      assert.equal(priced.snapshot.coreAnswered, saasNext.snapshot.coreAnswered + 4, "price, capacity and the two core cost answers count toward core progress; the revenue-model extra does not");
      // 문서용 구조 브리프: 수익 모델 산식·입력, 인허가 체크리스트, 초기 자본 항목이 결정적으로 채워진다
      const saasLoaded = await load(saasSession);
      const brief = intakeStructureBrief(saasLoaded.coach, saasLoaded.intake);
      assert.ok(brief.source.startsWith("표준산업분류 58222"), brief.source);
      assert.equal(brief.revenueModel.kind, "월 정기 결제"); assert.equal(brief.revenueModel.priceBasis, "1명 한 달");
      assert.ok(brief.revenueModel.inputs.some(input => input.startsWith("월 이용료: 30000원")), brief.revenueModel.inputs.join(" | "));
      assert.ok(brief.revenueModel.metrics.some(metric => metric === "평균 이용 기간: 12개월"), brief.revenueModel.metrics.join(" | "));
      assert.equal(brief.licenseChecklist.status, "인허가 없음");
      assert.equal(brief.capitalPlan.form, "무점포 가능");
      assert.ok(brief.capitalPlan.inputs.some(input => input.includes("= 3,000,000원")), brief.capitalPlan.inputs.join(" | "));
      assert.ok(brief.financialScenario.includes("손익분기: 월 42명"));
      const { confirmedIntakeContext, intakeContextEvidence } = await import("../lib/plan-builder/intake-context");
      const evidence = intakeContextEvidence(confirmedIntakeContext(saasLoaded.plan.answers));
      for (const number of ["360,000원", "3,000,000원", "손익분기: 월 42명", "12개월"]) assert.ok(evidence.includes(number), `documents may cite ${number}: ${evidence}`);
      // 공간 제공(공유오피스)은 처리량 단위 칩이 좌석·룸부터
      const spaceOwner = `intake-ksic-space-${randomUUID()}`;
      const space = await saveIntakeCommand(spaceOwner, { action: "start", mode: "startup", questionId: "business", value: "공유오피스를 열려고 해요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const spaceNext = await send({ ownerHash: spaceOwner, planId: space.plan.id }, { action: "answer", questionId: "industry", value: "space_hospitality", ksic: "68112" });
      const capacityUnits = spaceNext.snapshot.questions.find(question => question.id === "capacity")?.options?.filter(option => option.group === "unit").map(option => option.label) ?? [];
      assert.equal(capacityUnits[0], "좌석·룸", `capacity units: ${capacityUnits.join(",")}`);
      assert.equal(spaceNext.snapshot.ksic?.summary[1], "공간 제공");
      const spaceDetails = await send({ ownerHash: spaceOwner, planId: space.plan.id }, { action: "details" });
      assert.ok(spaceDetails.snapshot.questions.some(question => question.id === "structure.occupancy"), "rental model asks the occupancy rate");
      await send({ ownerHash: spaceOwner, planId: space.plan.id }, { action: "answer", questionId: "structure.occupancy", value: "70%" });
      await assert.rejects(() => send({ ownerHash: spaceOwner, planId: space.plan.id }, { action: "answer", questionId: "structure.occupancy", value: "170%" }), assertIntakeError("invalid_number", 400));
      // 사용자 수정이 KSIC 기본값을 덮어쓴다: 카페를 월 구독(정기 구독 커피)으로 바꾸면 가격 기준이 따라온다
      const spaceSession = { ownerHash: spaceOwner, planId: space.plan.id };
      const fixed = await send(spaceSession, { action: "structure", structure: { revenue: "subscription" } });
      assert.equal(fixed.snapshot.structure?.values.revenue, "subscription");
      assert.equal(fixed.snapshot.structure?.basis.revenue, "user");
      assert.equal(fixed.snapshot.structure?.basis.payer, "ksic", "untouched axes keep the KSIC basis");
      assert.ok(fixed.snapshot.questions.some(question => question.id === "structure.retentionMonths") && !fixed.snapshot.questions.some(question => question.id === "structure.occupancy"), "the structure pack follows the edited revenue model");
      assert.equal((fixed.snapshot.intake.answers["structure.occupancy"] as { value?: unknown } | undefined)?.value, 70, "the inactive answer stays in the question audit");
      assert.equal(fixed.snapshot.questions.find(question => question.id === "price")?.period, "1명 한 달");
      assert.ok((await load(spaceSession)).coach.messages.some(message => message.text.startsWith("사업 구조 수정:") && message.text.includes("월 정기 결제")));
      await assert.rejects(() => send(spaceSession, { action: "structure", structure: {} }), assertIntakeError("structure_required", 400));
      await assert.rejects(() => send(spaceSession, { action: "structure", structure: { revenue: "weird" } as never }));
      const cleared = await send(session, { action: "structure", structure: { payer: "b2b" } });
      assert.equal(cleared.snapshot.structure?.basis.payer, "user");
      assert.equal(cleared.snapshot.structure?.basis.revenue, "sector", "without a KSIC code the remaining axes come from the sector default");
      assert.equal(calls.length, 0);
    });

    await check("a missing shared counter falls back to the in-memory daily allowance instead of failing every AI job", async () => {
      assert.deepEqual(intakeDailyAllowance({ error: null, data: 5 }, () => { throw new Error("memory limiter must not run when the shared counter works"); }), { ok: true, source: "shared" });
      assert.deepEqual(intakeDailyAllowance({ error: null, data: 25 }, () => true), { ok: false, source: "shared" }, "the shared count is authoritative when it works");
      assert.deepEqual(intakeDailyAllowance({ error: { code: "PGRST202", message: "Could not find the function public.bump_rate_limit" }, data: null }, () => true), { ok: true, source: "memory" }, "production without migration 0018 keeps working");
      assert.deepEqual(intakeDailyAllowance({ error: null, data: "3" }, () => false), { ok: false, source: "memory" }, "a malformed answer is not trusted and the memory limiter decides");
      assert.deepEqual(intakeDailyAllowance(null, () => true), { ok: true, source: "memory" });
    });

    await check("a design job runs on the server without the screen: request time recorded, finished unattended, result waiting on return", async () => {
      configureAI(true);
      const ownerHash = `intake-design-${randomUUID()}`;
      const started = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "동네 원두 정기 구독 카페. 5,500원 정도 받을까 해요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: started.plan.id };
      const queued = await send(session, { action: "design" }, true);
      assert.equal(queued.job?.kind, "design"); assert.equal(queued.job?.status, "queued");
      assert.ok(queued.job?.createdAt && queued.job.createdAt === queued.job.updatedAt, "the request time is recorded for the progress gauge");
      assert.deepEqual(intakeJobClock(queued.snapshot.intake.job, Date.parse(queued.job!.createdAt!) + 12_000), { elapsedMs: 12_000, expectedMs: 35_000, limitMs: 60_000 });
      // 화면은 아무것도 하지 않는다(상태 확인 요청 없음). 서버 실행만으로 끝나고 결과가 저장돼 있어야 한다.
      respond = body => {
        // 첫 문장 읽기가 빠진 사업은 방향을 정리하기 전에 문장을 한 번 더 읽는다(말한 값만) — 그 값이 기준값 대신 들어간다
        if (body.text?.format?.name === "understood_idea") return completion({ price: "5,500원" });
        assert.equal(body.text?.format?.name, "intake_design");
        return completion({ identity: { headline: "출근길 커피, 한 달에 한 번 결제로 끝", pitch: "동네 직장인에게 월 구독 커피 패스를 파는 원두 카페", names: [{ name: "커피패스", why: "구독형이라는 게 바로 보임" }, { name: "단골원두", why: "동네 단골 느낌" }] }, approach: "known-business", startingPlan: { scope: "월 구독 커피 패스 50명으로 시작", connectionToVision: "동네 단골 기반 구독 카페", whyThis: "고정 매출을 먼저 확인", notIncluded: ["배달"] },
          alternatives: [{ name: "테이크아웃 전용", scope: "매장 없이 픽업만", tradeoff: "체류 고객을 포기" }], assumptions: [{ statement: "직장인이 월 3만원을 낸다", howToCheck: "사전 예약 20명 모집" }],
          nextAction: { action: "사전 예약 페이지 열기", doneWhen: "20명 예약", usableText: "월 3만원 커피 패스 사전 예약을 받습니다." } });
      };
      assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
      const returned = await load(session);
      assert.equal(returned.intake.job?.status, "complete");
      assert.equal(returned.coach.design?.status, "proposal");
      assert.equal(returned.coach.design?.startingPlan.scope, "월 구독 커피 패스 50명으로 시작");
      assert.equal(returned.coach.design?.identity?.headline, "출근길 커피, 한 달에 한 번 결제로 끝");
      assert.match(returned.intake.job?.reply ?? "", /^출근길 커피/, "the chat reply opens with the headline");
      // 이름 후보를 고르면 이름만 바뀌고, 정리한 방향은 여전히 현재 입력 기준이다
      const docRevision = returned.coach.documentRevision;
      const named = await send(session, { action: "name", value: "  커피패스 " });
      assert.equal(named.plan.title, "커피패스");
      assert.equal(named.snapshot.coach.business.name, "커피패스");
      assert.equal(named.snapshot.coach.business.nameConfirmed, true, "a picked name is treated as confirmed in documents");
      assert.equal(named.snapshot.coach.documentRevision, docRevision, "renaming does not mark the design or documents stale");
      assert.equal(named.snapshot.coach.design?.sourceRevision, named.snapshot.coach.documentRevision);
      await assert.rejects(send(session, { action: "name", value: "가".repeat(41) }), assertIntakeError("name_invalid", 400));
      await assert.rejects(send(session, { action: "name", value: "   " }), assertIntakeError("name_invalid", 400));
      assert.equal(intakeJobClock(returned.intake.job, Date.now()), null, "a finished job has no running clock");
      const legacy = { ...queued.job!, createdAt: undefined };
      assert.equal(intakeJobClock(legacy, Date.parse(legacy.updatedAt) + 5_000)?.elapsedMs, 5_000, "older records fall back to the last status time");
      assert.equal(calls.length, 2, "first-message reread + design");
      assert.equal(returned.intake.understood, true, "the reread marks the first message as read");
      assert.equal(returned.intake.answers.price?.value, 5500, "a stated price read before the design replaces the default");
      assert.match(returned.intake.answers.price?.messageId ?? "", /:said$/);
    });

    await check("picking another AI-suggested start option swaps it in without an AI call, keeps the direction current, and feeds the plan (2026-11-30)", async () => {
      configureAI(true);
      const ownerHash = `intake-start-option-${randomUUID()}`;
      const started = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "동네 원두 정기 구독 카페. 5,500원 정도 받을까 해요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: started.plan.id };
      const queued = await send(session, { action: "design" }, true);
      respond = body => {
        if (body.text?.format?.name === "understood_idea") return completion({ price: "5,500원" });
        return completion({ identity: { headline: "출근길 커피, 한 달에 한 번 결제로 끝", pitch: "동네 직장인에게 월 구독 커피 패스를 파는 원두 카페", names: [{ name: "커피패스", why: "구독형" }, { name: "단골원두", why: "단골" }] }, approach: "known-business",
          startingPlan: { scope: "월 구독 커피 패스 50명으로 시작", connectionToVision: "동네 단골 기반 구독 카페", whyThis: "고정 매출을 먼저 확인", notIncluded: ["배달"] },
          alternatives: [
            { name: "테이크아웃 전용", scope: "매장 없이 픽업만 받아요", tradeoff: "임대료가 적지만 머무는 손님은 없어요", action: "픽업 예약 글을 단지 카페에 올리기", doneWhen: "날짜·수량을 남긴 예약 10건" },
            { name: "사무실 납품", scope: "근처 사무실 3곳에 원두를 납품해요", tradeoff: "물량은 크지만 첫 계약까지 오래 걸려요", action: "근처 사무실 5곳에 시음 제안하기", doneWhen: "시음해 보겠다는 답 2곳" },
            { name: "옛 대안", scope: "주말 시장 판매", tradeoff: "주말만 일해요" },
          ],
          assumptions: [{ statement: "직장인이 월 3만원을 낸다", howToCheck: "사전 예약 20명 모집" }],
          nextAction: { action: "사전 예약 페이지 열기", doneWhen: "20명 예약", usableText: "월 3만원 커피 패스 사전 예약을 받습니다." } });
      };
      assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
      const designed = await load(session);
      assert.equal(designed.coach.design?.alternatives.length, 3, "up to three alternatives are kept");
      const callsBefore = calls.length, docRevision = designed.coach.documentRevision;
      // 사무실 납품을 고른다 — AI 를 부르지 않고 시작안 · 먼저 해볼 일이 그 안으로 바뀐다
      const picked = await send(session, { action: "start-option", value: 1 });
      const design = picked.snapshot.coach.design!;
      assert.equal(calls.length, callsBefore, "no AI call");
      assert.equal(design.startingPlan.name, "사무실 납품");
      assert.equal(design.startingPlan.scope, "근처 사무실 3곳에 원두를 납품해요");
      assert.equal(design.startingPlan.whyThis, "물량은 크지만 첫 계약까지 오래 걸려요");
      assert.deepEqual(design.startingPlan.notIncluded, [], "the old plan's exclusions do not carry over");
      assert.equal(design.startingPlan.connectionToVision, "동네 단골 기반 구독 카페", "the link to the long-term idea stays");
      assert.equal(design.nextAction.action, "근처 사무실 5곳에 시음 제안하기");
      assert.equal(design.nextAction.doneWhen, "시음해 보겠다는 답 2곳");
      // 앞 시작안은 대안 자리로 — 다시 되돌릴 수 있다
      assert.deepEqual(design.alternatives[1], { name: "처음 추천한 방법", scope: "월 구독 커피 패스 50명으로 시작", tradeoff: "고정 매출을 먼저 확인", action: "사전 예약 페이지 열기", doneWhen: "20명 예약" });
      assert.equal(picked.snapshot.coach.documentRevision, docRevision, "the business facts did not change");
      assert.equal(design.sourceRevision, picked.snapshot.coach.documentRevision, "the direction stays current (no redo)");
      // 계획서 작성이 읽는 자료에도 고른 안이 시작안이다
      const { businessSourceProjection } = await import("../lib/plan-builder/business-source-projection");
      const projected = businessSourceProjection((await load(session)).coach)!;
      assert.equal(projected.design?.startingPlan.scope, "근처 사무실 3곳에 원두를 납품해요");
      assert.equal(projected.design?.nextAction.action, "근처 사무실 5곳에 시음 제안하기");
      assert.ok(projected.design?.alternatives.some(item => item.scope === "월 구독 커피 패스 50명으로 시작"), "the first suggestion is now an unchosen alternative");
      // 되돌리기 — 처음 추천한 방법을 다시 고르면 원래대로, 사무실 납품이 대안으로 돌아간다
      const back = (await send(session, { action: "start-option", value: 1 })).snapshot.coach.design!;
      assert.equal(back.startingPlan.scope, "월 구독 커피 패스 50명으로 시작");
      assert.equal(back.nextAction.action, "사전 예약 페이지 열기");
      assert.equal(back.alternatives[1].name, "사무실 납품");
      // 먼저 해볼 일이 없는 옛 대안 · 없는 번호는 고를 수 없다
      await assert.rejects(send(session, { action: "start-option", value: 2 }), assertIntakeError("start_option_invalid", 400));
      await assert.rejects(send(session, { action: "start-option", value: 9 }), assertIntakeError("start_option_invalid", 400));
      const { PAID_LOCKED_ACTIONS } = await import("../lib/plan-builder/first-paid-run");
      assert.ok(PAID_LOCKED_ACTIONS.has("start-option"), "locked once the paid plan starts");
    });

    await check("ux-operating: an operating shop keeps its own name instead of the AI label; a new business still gets the label", async () => {
      configureAI(true);
      const design = (label: string) => completion({ identity: { headline: "점심 도시락을 미리 주문받는 가게", pitch: "근처 직장인에게 점심 도시락을 파는 가게", label, names: [{ name: "점심찬방", why: "이유" }, { name: "도시락공방", why: "이유" }] }, approach: "known-business", startingPlan: { scope: "점심 예약 30개로 시작", connectionToVision: "동네 점심 단골", whyThis: "재고를 줄인다", notIncluded: ["배달"] },
        alternatives: [{ name: "저녁 반찬", scope: "저녁 반찬만", tradeoff: "점심 손님을 놓친다" }], assumptions: [{ statement: "직장인이 미리 주문한다", howToCheck: "예약 20건" }],
        nextAction: { action: "예약 받기", doneWhen: "20건", usableText: "내일 점심 도시락 예약을 받습니다." } });
      for (const mode of ["operating", "startup"] as const) {
        const ownerHash = `intake-design-name-${mode}-${randomUUID()}`;
        const started = await saveIntakeCommand(ownerHash, { action: "start", mode, questionId: "business", value: "회사 근처에서 점심 도시락 가게를 하고 있어요", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
        const session = { ownerHash, planId: started.plan.id };
        const before = started.snapshot.coach.business.name;
        const queued = await send(session, { action: "design" }, true);
        respond = () => design("직장인 점심 도시락");
        assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
        const returned = await load(session);
        if (mode === "operating") {
          assert.equal(returned.coach.business.name, before, "the AI label is not put in as the shop's name");
          assert.notEqual(returned.coach.business.nameConfirmed, true, "the result screen still asks the real shop name");
        } else assert.equal(returned.coach.business.name, "직장인 점심 도시락", "a new business without a name still shows the short label");
      }
    });

    await check("a malformed design response is retried once and then saved", async () => {
      configureAI(true);
      const ownerHash = `intake-design-retry-${randomUUID()}`;
      const started = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "동네 반찬 정기배송", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: started.plan.id };
      const queued = await send(session, { action: "design" }, true);
      let attempt = 0;
      respond = () => {
        attempt += 1;
        if (attempt === 1) return completion("{\"identity\": {\"headline\": \"깨진 JSON");
        return completion({ approach: "known-business", startingPlan: { scope: "단지 한 곳에서 주 2회 배송으로 시작", connectionToVision: "동네 구독", whyThis: "동선을 묶기 위해", notIncluded: [] },
          alternatives: [{ name: "픽업", scope: "단지 픽업", tradeoff: "문앞 수령 포기" }], assumptions: [{ statement: "맞벌이 가정이 구독한다", howToCheck: "사전 신청 20가구" }],
          nextAction: { action: "사전 신청 받기", doneWhen: "20가구", usableText: "반찬 구독 사전 신청을 받습니다." } });
      };
      assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
      assert.equal(attempt, 2, "exactly one retry after the malformed response");
      const returned = await load(session);
      assert.equal(returned.intake.job?.status, "complete");
      assert.equal(returned.coach.design?.startingPlan.scope, "단지 한 곳에서 주 2회 배송으로 시작");
      assert.equal(returned.coach.design?.identity, undefined, "a design without identity is still saved");
    });

    await check("unclassified and compound businesses flag the structure fallback without changing defaults", async () => {
      const compoundOwner = `intake-compound-${randomUUID()}`;
      const compound = await saveIntakeCommand(compoundOwner, { action: "start", mode: "startup", questionId: "business", value: "카페와 도자기 공방을 함께 운영하려고 해요", revision: 0, requestId: randomUUID() });
      assert.equal(compound.snapshot.structure?.fallback, "compound", "two sectors joined by a connective");
      const picked = await send({ ownerHash: compoundOwner, planId: compound.plan.id }, { action: "answer", questionId: "industry", value: "food_beverage", ksic: "56221" });
      assert.equal(picked.snapshot.structure?.fallback, "compound", "picking the main code keeps the compound note");
      assert.equal(picked.snapshot.structure?.values.revenue, "per_unit", "defaults follow the picked code and are not rewritten");
      const plainOwner = `intake-plain-${randomUUID()}`;
      const plain = await saveIntakeCommand(plainOwner, { action: "start", mode: "startup", questionId: "business", value: "소규모 팀용 예약 관리 SaaS를 만들고 있어요", revision: 0, requestId: randomUUID() });
      assert.equal(plain.snapshot.structure?.fallback, null, "name-token noise without a connective is not compound");
      const newOwner = `intake-unclassified-${randomUUID()}`;
      const fresh = await saveIntakeCommand(newOwner, { action: "start", mode: "startup", questionId: "business", value: "세상에 없던 새로운 서비스를 만들고 싶어요", revision: 0, requestId: randomUUID() });
      assert.equal(fresh.snapshot.structure?.fallback, null, "before the industry answer nothing is flagged");
      const general = await send({ ownerHash: newOwner, planId: fresh.plan.id }, { action: "answer", questionId: "industry", value: "general" });
      assert.equal(general.snapshot.structure?.fallback, "unclassified");
      const chosen = await send({ ownerHash: newOwner, planId: fresh.plan.id }, { action: "structure", structure: { revenue: "subscription", payer: "b2b" } });
      assert.equal(chosen.snapshot.structure?.fallback, "unclassified", "the note stays; the user's axes now lead");
      assert.equal(chosen.snapshot.questions.find(question => question.id === "price")?.period, "1명 한 달");
      assert.equal(calls.length, 0);
    });

    await check("exploring mode adds KSIC map candidates from interest, experience and start conditions, and picking one sets the code", async () => {
      configureAI(true);
      const ownerHash = `intake-map-${randomUUID()}`;
      const initial = await saveIntakeCommand(ownerHash, { action: "start", mode: "exploring", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: initial.plan.id };
      assert.equal(initial.snapshot.candidateIdeas.length, 3, "without any signal only the curated templates show");
      assert.equal(initial.snapshot.questions.length, 14, "exploring core now includes the two cost questions after price");
      // 사업을 정하기 전에는 그 사업의 고객·가격·월세 질문을 뒤로 미룬다(ux-unknown 2026-11-16) — 진행 수도 사업 정하기까지만 센다
      assert.equal(initial.snapshot.coreTotal, 6, "questions after the candidate wait until a business is chosen");
      await send(session, { action: "answer", questionId: "interest", value: ["local_service"] });
      const withExperience = await send(session, { action: "answer", questionId: "experience", value: "네일아트 자격증이 있고 손님 응대를 오래 했어요" });
      const ideas = withExperience.snapshot.candidateIdeas;
      assert.ok(ideas.slice(0, 3).every(idea => !idea.id.startsWith("ksic:")), "curated templates stay first");
      assert.ok(ideas.length > 3 && ideas.length <= 8, `map candidates appended: ${ideas.map(idea => idea.id).join(",")}`);
      const nail = ideas.find(idea => idea.id === "ksic:96119");
      assert.ok(nail, `nail salon from the experience text: ${ideas.map(idea => idea.id).join(",")}`);
      assert.ok(nail!.reasons.some(reason => reason.includes("네일")), nail!.reasons.join(" | "));
      assert.ok(!nail!.description.includes("96119") && !nail!.description.includes("표준산업분류") && nail!.description.includes("자격·면허 필요"), `미용업은 면허가 전제(공중위생관리법 제8조): ${nail!.description}`);
      assert.equal(ideas.indexOf(nail!), 3, "the experience match leads the map candidates");
      assert.ok(nail!.reasons.some(reason => reason.startsWith("흔히 부르는 말:") && reason.includes("네일")), "the dry official name comes with its colloquial names");
      assert.ok(ideas.filter(idea => idea.id.startsWith("ksic:") && !idea.reasons.some(reason => reason.includes("경험"))).length <= 2, "fillers stay at two when the experience already matches");
      await send(session, { action: "answer", questionId: "hoursPerWeek", value: "20시간" });
      await send(session, { action: "answer", questionId: "budget", value: "300만원" });
      await send(session, { action: "answer", questionId: "interest", value: ["software"] });
      await assert.rejects(() => send(session, { action: "answer", questionId: "conditions", value: ["무점포로 시작", "nope"] }), assertIntakeError("invalid_option", 400));
      const conditioned = await send(session, { action: "answer", questionId: "conditions", value: ["무점포로 시작", "인허가 없이 시작"] });
      assert.equal(conditioned.snapshot.nextQuestion?.id, "candidate");
      assert.equal(conditioned.snapshot.summary.find(item => item.id === "conditions")?.value, "무점포로 시작, 인허가 없이 시작");
      // 서로 모순되는 조건이면 지도 후보가 0개가 되고 후보 질문이 조건을 줄이라고 안내한다
      const contradictory = await send(session, { action: "answer", questionId: "conditions", value: ["무점포로 시작", "매장·공간에서 제공"] });
      assert.ok(!contradictory.snapshot.candidateIdeas.some(idea => idea.id.startsWith("ksic:")));
      assert.ok(contradictory.snapshot.questions.find(question => question.id === "candidate")?.hint?.includes("시작 조건을 바꾸"), "empty map result explains how to widen");
      const restored = await send(session, { action: "answer", questionId: "conditions", value: ["무점포로 시작", "인허가 없이 시작"] });
      assert.equal(restored.snapshot.questions.find(question => question.id === "candidate")?.hint, undefined);
      const mapIdeas = restored.snapshot.candidateIdeas.filter(idea => idea.id.startsWith("ksic:"));
      assert.ok(mapIdeas.length > 0 && mapIdeas.length <= 5, `software map candidates: ${mapIdeas.map(idea => idea.id).join(",")}`);
      for (const idea of mapIdeas) {
        const structure = ksicStructure(idea.id.slice(5))!;
        assert.equal(structure.capital, "remote", idea.id); assert.equal(structure.license, "none", idea.id); assert.ok(structure.smallBusiness, idea.id);
        assert.ok(idea.reasons.some(reason => reason.includes("무점포로 시작") && reason.includes("인허가 없이 시작")), idea.reasons.join(" | "));
        assert.equal(idea.sector, "software");
      }
      const chosen = mapIdeas[0];
      const picked = await send(session, { action: "answer", questionId: "candidate", value: chosen.id });
      assert.equal(picked.snapshot.intake.ksic, chosen.id.slice(5));
      assert.equal(picked.snapshot.ksic?.code, chosen.id.slice(5));
      assert.equal(picked.snapshot.coach.business.name, chosen.title);
      assert.equal(picked.snapshot.coach.fields.find(field => field.key === "business")?.value, chosen.title);
      assert.equal(picked.snapshot.intake.sector, "software");
      assert.equal(picked.snapshot.structure?.basis.payer, "ksic", "the picked code becomes the structure basis");
      assert.equal(picked.snapshot.coreTotal, 14, "picking a business brings the deferred questions back");
      assert.ok(picked.snapshot.nextQuestion && ["customer", "problem", "offer", "channel", "price", "structure.unitCost", "structure.cost", "goal"].includes(picked.snapshot.nextQuestion.id), "the rest is asked after the business is chosen");
      await assert.rejects(() => send(session, { action: "answer", questionId: "candidate", value: "ksic:99999" }), assertIntakeError("invalid_option", 400));
      const unpicked = await send(session, { action: "answer", questionId: "candidate", unknown: true });
      assert.equal(unpicked.snapshot.intake.ksic, null, "clearing the candidate clears the code too");
      // '잘 모르겠어요'로 넘기면 정해지지 않은 사업의 질문 대신 바로 '사업 하나만 정하면 시작할 수 있어요'로 간다
      assert.equal(unpicked.snapshot.nextQuestion, null, "no questions about an undecided business");
      assert.equal(unpicked.snapshot.coreComplete, true);
      assert.equal(unpicked.snapshot.coach.ready, false);
      assert.equal(calls.length, 0, "the map costs no AI calls");
    });

    await check("invalid initial answer is rejected without creating a partial conversation", async () => {
      const ownerHash = `intake-entry-invalid-${randomUUID()}`;
      await assert.rejects(() => saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "budget", value: "1000", revision: 0, requestId: randomUUID() }), assertIntakeError("invalid_start", 400));
      assert.equal((await loadPlanState(ownerHash)).plans.length, 0);
      const operating = await saveIntakeCommand(ownerHash, { action: "start", mode: "operating", questionId: "business", value: "작은 카페를 운영 중이에요", revision: 0, requestId: randomUUID() });
      assert.equal(operating.snapshot.intake.mode, "operating");
      assert.equal(operating.snapshot.coach.stage, "operating");
      assert.equal(operating.snapshot.intake.answers.business.value, "작은 카페를 운영 중이에요");
      assert.equal(calls.length, 0);
    });

    for (const mode of ["exploring", "startup", "operating"] as const) await check(`${mode}: complete basic questions without AI configuration or fetch`, async () => {
      const session = await start(mode);
      assert.equal(resolvePlanningLLMConfig(session.ownerHash), null);
      assert.equal(session.result.snapshot.intake.mode, mode);
      assert.equal(session.result.snapshot.coach.stage, mode);
      let snapshot = session.result.snapshot;
      const seen = new Set<string>();
      while (snapshot.nextQuestion) {
        const question = snapshot.nextQuestion;
        // 고른 업종(첫 보기)과 사업 설명이 어긋나면 업종 확인 전에는 다음 답을 받지 않는다(sector_check) — '그대로 둘게요'로 넘어간다
        if (snapshot.sectorSuggestion && question.id !== "industry" && question.id !== "business") {
          await assert.rejects(send(session, { action: "answer", questionId: question.id, ...answerFor(question, snapshot) }), assertIntakeError("sector_check", 422));
          snapshot = (await send(session, { action: "sector-keep" })).snapshot;
          assert.equal(snapshot.sectorSuggestion, null);
          continue;
        }
        assert.ok(!seen.has(question.id), `question ${question.id} must advance`);
        seen.add(question.id);
        assert.ok(seen.size <= 20, "basic flow must terminate");
        const saved = await send(session, { action: "answer", questionId: question.id, ...answerFor(question, snapshot) });
        assert.equal(saved.job, null);
        snapshot = saved.snapshot;
      }
      const current = await load(session);
      assert.equal(snapshot.coreComplete, true);
      assert.equal(snapshot.coreAnswered, snapshot.coreTotal);
      assert.equal(current.coach.stage, mode === "operating" ? "operating" : "startup");
      assert.equal(current.coach.ready, true);
      assert.equal(current.intake.job, null);
      assert.equal(current.coach.design, undefined);
      assert.deepEqual(current.plan.sections, {});
      assert.ok(current.coach.messages.every(message => message.role === "user"));
      if (mode !== "exploring") {
        assert.equal(current.intake.answers.capacity.status, "unknown");
        assert.ok(!current.coach.fields.some(field => field.key === "capacity"), "unknown is not an invented zero");
      }
      if (mode === "operating") {
        assert.equal(current.coach.fields.find(field => field.key === "sales")?.value, "500000원");
        assert.deepEqual(current.plan.answers["intake/period"].value, "2026-08-01 / 2026-08-31");
      }
      assert.equal(calls.length, 0);
    });

    await check("request replay is idempotent; reuse and stale revisions are rejected without mutation", async () => {
      const ownerHash = `intake-idempotency-${randomUUID()}`;
      const command: IntakeCommand = { action: "start", mode: "startup", revision: 0, requestId: randomUUID() };
      const first = await saveIntakeCommand(ownerHash, command);
      const session = { ownerHash, planId: first.plan.id };
      const initial = await loadPlanState(ownerHash);
      assert.equal((await saveIntakeCommand(ownerHash, command)).duplicate, true);
      assert.deepEqual(await loadPlanState(ownerHash), initial);
      const answer: IntakeCommand = { action: "answer", planId: session.planId, revision: first.snapshot.coach.revision, requestId: randomUUID(), questionId: "price", value: "5000원" };
      const saved = await saveIntakeCommand(ownerHash, answer);
      const after = await loadPlanState(ownerHash);
      const duplicate = await saveIntakeCommand(ownerHash, answer);
      assert.equal(duplicate.duplicate, true);
      assert.equal(duplicate.snapshot.coach.revision, saved.snapshot.coach.revision);
      assert.deepEqual(await loadPlanState(ownerHash), after);
      await assert.rejects(() => saveIntakeCommand(ownerHash, { ...answer, value: "9000원" }), assertIntakeError("request_reused", 409));
      await assert.rejects(() => saveIntakeCommand(ownerHash, { ...answer, requestId: randomUUID(), value: "9000원" }), assertIntakeError("revision_conflict", 409));
      assert.deepEqual(await loadPlanState(ownerHash), after);
      assert.equal(calls.length, 0);
    });

    await check("concurrent replay creates one plan and one receipt", async () => {
      const ownerHash = `intake-concurrent-save-${randomUUID()}`;
      const command: IntakeCommand = { action: "start", mode: "startup", revision: 0, requestId: randomUUID() };
      const results = await Promise.all([saveIntakeCommand(ownerHash, command), saveIntakeCommand(ownerHash, command)]);
      assert.deepEqual(results.map(result => result.duplicate).sort(), [false, true]);
      const current = await load({ ownerHash, planId: results[0].plan.id });
      assert.equal(current.state.plans.length, 1);
      assert.equal(current.intake.receipts.length, 1);
      assert.equal(current.coach.revision, 1);
      assert.equal(calls.length, 0);
    });

    await check("label notes require explicit confirmation and never call AI", async () => {
      const session = await start();
      await send(session, { action: "answer", questionId: "business", value: "직장인 사진 촬영" });
      const before = await load(session);
      const text = "예산: 100만원\n고객: 직장인";
      const saved = await send(session, { action: "message", message: text }, true);
      assert.equal(saved.job, null);
      assert.deepEqual(saved.snapshot.coach.fields, before.coach.fields);
      assert.equal(coachDocumentRevision(saved.snapshot.coach), coachDocumentRevision(before.coach));
      assert.equal(saved.snapshot.intake.notes[0].text, text);
      assert.equal(saved.snapshot.intake.notes[0].status, "review");
      assert.equal(saved.snapshot.intake.candidates.length, 2);
      assert.ok(saved.snapshot.intake.candidates.every(candidate => candidate.status === "pending" && candidate.baseValue === null));
      const confirmed = await send(session, { action: "confirm-extraction", candidateIds: saved.snapshot.intake.candidates.map(candidate => candidate.id) });
      assert.ok(confirmed.snapshot.intake.candidates.every(candidate => candidate.status === "applied"));
      for (const candidate of saved.snapshot.intake.candidates) {
        const field = confirmed.snapshot.coach.fields.find(item => item.key === candidate.fieldKey);
        assert.deepEqual(field, { key: candidate.fieldKey, value: candidate.value, quote: candidate.quote, messageId: candidate.noteId, basis: "user" });
      }
      assert.equal(confirmed.snapshot.intake.notes[0].text, text);
      assert.equal(calls.length, 0);
    });

    await check("conflicting label candidates cannot both be confirmed", async () => {
      const session = await start();
      const saved = await send(session, { action: "message", message: "예산: 100만원\n예산: 200만원" });
      const candidates = saved.snapshot.intake.candidates;
      assert.equal(candidates.length, 2);
      const before = await loadPlanState(session.ownerHash);
      await assert.rejects(() => send(session, { action: "confirm-extraction", candidateIds: candidates.map(candidate => candidate.id) }), assertIntakeError("ambiguous_candidate", 400));
      assert.deepEqual(await loadPlanState(session.ownerHash), before);
      const confirmed = await send(session, { action: "confirm-extraction", candidateIds: [candidates[0].id], rejectIds: [candidates[1].id] });
      assert.equal(confirmed.snapshot.coach.fields.find(field => field.key === "budget")?.value, "100만원");
      assert.deepEqual(confirmed.snapshot.intake.candidates.map(candidate => candidate.status), ["applied", "rejected"]);
      assert.equal(calls.length, 0);
    });

    await check("stale rule candidate returns 409 without overwriting a direct answer", async () => {
      const session = await start();
      await send(session, { action: "answer", questionId: "price", value: "5000원" });
      const saved = await send(session, { action: "message", message: "가격: 7000원" });
      const candidate = saved.snapshot.intake.candidates[0];
      assert.ok(candidate);
      assert.equal(candidate.baseValue, "5000원");
      await send(session, { action: "answer", questionId: "price", value: "9000원" });
      const before = await loadPlanState(session.ownerHash);
      await assert.rejects(() => send(session, { action: "confirm-extraction", candidateIds: [candidate.id] }), assertIntakeError("candidate_conflict", 409));
      assert.deepEqual(await loadPlanState(session.ownerHash), before);
      const current = await load(session);
      assert.equal(current.coach.fields.find(field => field.key === "price")?.value, "9000원");
      assert.equal(current.intake.candidates[0].status, "pending");
      assert.equal(calls.length, 0);
    });

    await check("field revision catches edit-and-revert and newly undecided answers", async () => {
      const session = await start();
      await send(session, { action: "answer", questionId: "price", value: "5000원" });
      const saved = await send(session, { action: "message", message: "가격: 7000원\n고객: 새로운 고객" });
      const price = saved.snapshot.intake.candidates.find(candidate => candidate.fieldKey === "price")!;
      const customer = saved.snapshot.intake.candidates.find(candidate => candidate.fieldKey === "customer")!;
      await send(session, { action: "answer", questionId: "price", value: "9000원" });
      await send(session, { action: "answer", questionId: "price", value: "5000원" });
      await send(session, { action: "answer", questionId: "customer", unknown: true });
      await assert.rejects(() => send(session, { action: "confirm-extraction", candidateIds: [price.id] }), assertIntakeError("candidate_conflict", 409));
      await assert.rejects(() => send(session, { action: "confirm-extraction", candidateIds: [customer.id] }), assertIntakeError("candidate_conflict", 409));
      assert.equal(calls.length, 0);
    });

    await check("unavailable AI preserves raw notes before queueing and after configuration disappears", async () => {
      const session = await start();
      const raw = "직장인을 위한 사진 촬영을 하고 싶고 예산은 아직 고민 중입니다.";
      const saved = await send(session, { action: "message", message: raw });
      assert.equal(saved.job, null);
      assert.equal(saved.snapshot.intake.notes[0].status, "failed");
      assert.equal(saved.snapshot.intake.notes[0].text, raw);
      assert.equal(saved.snapshot.coach.messages.at(-1)?.text, raw);
      assert.equal(saved.snapshot.intake.candidates.length, 0);
      assert.equal(saved.snapshot.coach.fields.length, 0);
      const queued = await send(session, { action: "extract" }, true);
      assert.equal(resolvePlanningLLMConfig(session.ownerHash), null);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: false });
      const after = await load(session);
      assert.equal(after.intake.job?.status, "failed");
      assert.equal(after.intake.notes[0].text, raw);
      assert.equal(after.intake.notes[0].status, "failed");
      assert.equal(after.coach.messages.at(-1)?.text, raw);
      assert.equal(after.coach.fields.length, 0);
      assert.equal(calls.length, 0);
    });

    await check("8000-character raw note is split and retained without AI", async () => {
      const session = await start();
      const raw = "가".repeat(4000) + "나".repeat(4000);
      const saved = await send(session, { action: "message", message: raw });
      assert.deepEqual(saved.snapshot.intake.notes.map(note => note.text.length), [4000, 4000]);
      assert.equal(saved.snapshot.intake.notes.map(note => note.text).join(""), raw);
      assert.equal(saved.snapshot.coach.messages.at(-1)?.text, raw);
      assert.equal(calls.length, 0);
    });

    await check("queued extraction projects stored notes to the helper and saves candidates only", async () => {
      configureAI(true);
      const session = await start();
      assert.equal(resolvePlanningLLMConfig(session.ownerHash)?.model, "intake-service-fixture");
      const raw = "예산은 100만원으로 생각하고 있습니다.";
      const queued = await send(session, { action: "message", message: raw }, true);
      respond = body => extracted(body, "budget", "100만원", "예산은 100만원");
      const result = await executeIntakeJob(jobRequest(session, queued));
      assert.equal(calls.length, 1, "queued extraction must reach the provider once, not reject stored at/status metadata");
      assert.deepEqual(result, { ok: true });
      const after = await load(session);
      assert.equal(after.intake.job?.status, "complete");
      assert.equal(after.intake.notes[0].status, "review");
      assert.equal(after.intake.notes[0].text, raw);
      assert.equal(after.intake.candidates[0].value, "100만원");
      assert.equal(after.intake.candidates[0].status, "pending");
      assert.deepEqual(after.coach.fields, queued.snapshot.coach.fields);
      assert.equal(after.coach.revision, queued.snapshot.coach.revision);
      assert.equal(coachDocumentRevision(after.coach), coachDocumentRevision(queued.snapshot.coach));
    });

    await check("delayed extraction cannot overwrite a newer price; confirmation conflicts without explicit overwrite", async () => {
      configureAI(true);
      const session = await start();
      await send(session, { action: "answer", questionId: "business", value: "커피 판매" });
      await send(session, { action: "answer", questionId: "price", value: "5000원" });
      const queued = await send(session, { action: "message", message: "한 잔 판매가는 7000원으로 생각합니다." }, true);
      const entered = deferred<void>(), release = deferred<void>();
      respond = async body => { entered.resolve(); await release.promise; return extracted(body, "price", "7000원", "한 잔 판매가는 7000원"); };
      const running = executeIntakeJob(jobRequest(session, queued));
      try {
        await Promise.race([entered.promise, running.then(() => { throw new Error("Extraction finished before the mocked provider was called"); })]);
        const processing = await load(session);
        assert.equal(processing.intake.job?.status, "running");
        assert.equal(processing.intake.notes[0].status, "processing");
        const direct = await send(session, { action: "answer", questionId: "price", value: "9000원" });
        release.resolve();
        assert.deepEqual(await running, { ok: true });
        const finished = await load(session);
        assert.equal(finished.coach.fields.find(field => field.key === "price")?.value, "9000원");
        assert.equal(coachDocumentRevision(finished.coach), coachDocumentRevision(direct.snapshot.coach));
        const candidate = finished.intake.candidates.find(item => item.fieldKey === "price");
        assert.ok(candidate);
        assert.equal(candidate.baseValue, "5000원");
        assert.equal(candidate.value, "7000원");
        assert.equal(candidate.status, "pending");
        const before = await loadPlanState(session.ownerHash);
        await assert.rejects(() => send(session, { action: "confirm-extraction", candidateIds: [candidate.id] }), assertIntakeError("candidate_conflict", 409));
        assert.deepEqual(await loadPlanState(session.ownerHash), before, "409 must not mutate the newer answer or pending candidate");
        const explicit = await send(session, { action: "confirm-extraction", candidateIds: [candidate.id], overwriteIds: [candidate.id] });
        assert.equal(explicit.snapshot.coach.fields.find(field => field.key === "price")?.value, "7000원");
        assert.equal(calls.length, 1);
      } finally { release.resolve(); await running; }
    });

    await check("duplicate execute claims one provider call while running and after completion", async () => {
      configureAI(true);
      const session = await start();
      const queued = await send(session, { action: "message", message: "준비 예산은 100만원으로 정했습니다." }, true);
      const request = jobRequest(session, queued);
      const entered = deferred<void>(), release = deferred<void>();
      respond = async body => { entered.resolve(); await release.promise; return extracted(body, "budget", "100만원", "준비 예산은 100만원"); };
      const running = executeIntakeJob(request);
      try {
        await Promise.race([entered.promise, running.then(() => { throw new Error("Extraction finished before the mocked provider was called"); })]);
        assert.deepEqual(await executeIntakeJob(request), { ok: true });
        assert.equal(calls.length, 1);
        assert.equal((await load(session)).intake.job?.status, "running");
        release.resolve();
        assert.deepEqual(await running, { ok: true });
        const before = await loadPlanState(session.ownerHash);
        assert.deepEqual(await executeIntakeJob(request), { ok: true });
        assert.deepEqual(await loadPlanState(session.ownerHash), before);
        assert.equal(calls.length, 1);
        assert.equal((await load(session)).intake.candidates.length, 1);
      } finally { release.resolve(); await running; }
    });

    for (const failure of ["malformed", "quota429", "rate429"] as const) await check(`${failure}: one attempt, no fallback, preserved raw source`, async () => {
      configureAI(true);
      const session = await start();
      const raw = "구독 서비스를 준비하며 예산은 100만원으로 생각합니다.";
      const queued = await send(session, { action: "message", message: raw }, true);
      respond = () => failure === "malformed" ? completion('{"candidates":') : Response.json({ error: { code: failure === "quota429" ? "insufficient_quota" : "rate_limit_exceeded" } }, { status: 429 });
      const request = jobRequest(session, queued);
      assert.deepEqual(await executeIntakeJob(request), { ok: false });
      assert.equal(calls.length, 1, "a malformed/quota response is one paid attempt, never a retry");
      const after = await load(session);
      assert.equal(after.intake.job?.status, "failed");
      assert.ok(after.intake.job?.error);
      assert.equal(after.intake.notes[0].text, raw);
      assert.equal(after.intake.notes[0].status, "failed");
      assert.equal(after.coach.messages.at(-1)?.text, raw);
      assert.deepEqual(after.coach.fields, queued.snapshot.coach.fields);
      assert.equal(after.intake.candidates.length, 0);
      const beforeReplay = await loadPlanState(session.ownerHash);
      assert.deepEqual(await executeIntakeJob(request), { ok: true });
      assert.deepEqual(await loadPlanState(session.ownerHash), beforeReplay);
      assert.equal(calls.length, 1);
    });

    await check("explicit help persists one transcript reply across subsequent jobs without changing document revision", async () => {
      configureAI(true);
      const session = await start();
      const initial = await load(session);
      const documentRevision = coachDocumentRevision(initial.coach);
      respond = () => completion({ message: "먼저 고객이 비용을 내는 대상을 구분해 보세요." });
      const queued = await send(session, { action: "help", message: "고객은 어떻게 정하나요?" }, true);
      const request = jobRequest(session, queued);
      assert.deepEqual(await executeIntakeJob(request), { ok: true });
      assert.deepEqual(await executeIntakeJob(request), { ok: true });
      const completed = await load(session);
      const replyId = `${request.jobId}:reply`;
      assert.equal(completed.coach.messages.filter(message => message.id === replyId).length, 1);
      assert.equal(coachDocumentRevision(completed.coach), documentRevision);
      assert.equal(calls.length, 1);
      await send(session, { action: "note", message: "문의가 많은 상품부터 확인하고 있어요", noteIntent: "memo" }, true);
      await send(session, { action: "extract" }, true);
      const next = await load(session);
      assert.equal(next.intake.job?.kind, "extract");
      assert.equal(next.coach.messages.filter(message => message.id === replyId).length, 1);
      assert.equal(coachDocumentRevision(next.coach), documentRevision);
      assert.equal(calls.length, 1, "queuing the next job must not synchronously call a provider");
    });

    await check("demo-memory daily quota permits 24 calls and blocks call 25 without blocking local answers", async () => {
      configureAI(true);
      const session = await start();
      respond = () => completion({ message: "가격은 상품 한 건의 판매 금액입니다." });
      for (let index = 0; index < 24; index++) {
        const queued = await send(session, { action: "help", message: "가격은 무엇인가요?" }, true);
        const request = jobRequest(session, queued);
        assert.deepEqual(await executeIntakeJob(request), { ok: true });
        assert.deepEqual(await executeIntakeJob(request), { ok: true }, "completed redelivery must not consume another daily allowance");
        assert.equal((await load(session)).intake.job?.status, "complete");
        assert.equal(calls.length, index + 1);
      }
      const denied = await send(session, { action: "help", message: "예산은 무엇인가요?" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, denied)), { ok: false });
      assert.equal(calls.length, 24);
      assert.equal((await load(session)).intake.job?.status, "failed");
      const edited = await send(session, { action: "answer", questionId: "price", value: "9000원" });
      assert.equal(edited.snapshot.coach.fields.find(field => field.key === "price")?.value, "9000원");
      assert.equal(calls.length, 24);
    });

    /** A finished plan: answers in place and one generated section written for the current facts. */
    async function withDocument(session: Session) {
      await send(session, { action: "answer", questionId: "customer", value: "맞벌이 30대 부부" });
      await send(session, { action: "answer", questionId: "price", value: 59000 });
      const state = await loadPlanState(session.ownerHash);
      const plan = state.plans.find(item => item.id === session.planId)!;
      plan.sections["market/customer"] = { markdown: "맞벌이 30대 부부를 위한 반찬, 한 세트 59,000원", html: "<p>맞벌이 30대 부부를 위한 반찬, 한 세트 59,000원</p>", generatedAt: new Date().toISOString(), coachRevision: coachDocumentRevision(readCoach(plan.answers)!) } as never;
      plan.updatedAt = new Date(Date.now() + 1000).toISOString();
      await savePlanState(session.ownerHash, state);
    }

    await check("a typed price change swaps the amount in the document and keeps it stale for a rewrite", async () => {
      const session = await start();
      await withDocument(session);
      const saved = await send(session, { action: "answer", questionId: "price", value: 49000 });
      const section = (await loadPlanState(session.ownerHash)).plans.find(item => item.id === session.planId)!.sections["market/customer"];
      assert.ok(section.markdown.endsWith("한 세트 49,000원"));
      assert.equal(saved.snapshot.documentStatus, "stale");
    });

    await check("after the paid writing starts, answers and chat edits are refused; questions and the name stay open (2026-11-30)", async () => {
      const session = await start();
      await withDocument(session);
      const lockPaid = async () => {
        const state = await loadPlanState(session.ownerHash);
        const plan = state.plans.find(item => item.id === session.planId)!;
        plan.answers.__coach_generation = { revision: coachDocumentRevision(readCoach(plan.answers)!), runId: "coach-paid", keys: ["market/customer"], paid: true, receipts: [], dispatchState: "dispatched" } as never;
        plan.updatedAt = new Date(Date.now() + 2000).toISOString();
        await savePlanState(session.ownerHash, state);
      };
      const sendPaid = async (command: Command, paid: boolean) => {
        const current = await load(session);
        return saveIntakeCommand(session.ownerHash, { ...command, planId: session.planId, revision: current.coach.revision, requestId: randomUUID() }, { aiAvailable: false, aiAllowed: false, isPaid: async () => paid });
      };
      // 결제했어도 작성을 시작하기 전(결제 전 첫 항목만)에는 답을 고칠 수 있다
      await sendPaid({ action: "answer", questionId: "price", value: 52000 }, true);
      await lockPaid();
      const before = await load(session);
      for (const command of [{ action: "answer", questionId: "price", value: 48000 }, { action: "edit", message: "가격을 4만 8천원으로" }, { action: "edit-apply" }, { action: "design" }] as Command[]) {
        await assert.rejects(sendPaid(command, true), (error: unknown) => error instanceof IntakeError && error.code === "paid_locked" && error.status === 409, `${command.action} is refused`);
      }
      assert.deepEqual((await load(session)).intake.answers, before.intake.answers, "nothing changed");
      // 결제 확인이 '아니요'(예: 환불로 다시 잠김)면 예전처럼 고칠 수 있다
      await sendPaid({ action: "answer", questionId: "price", value: 48000 }, false);
      await sendPaid({ action: "name", value: "새 이름 반찬" }, true);
    });

    await check("plan edit chat needs a document and answers off-topic requests without any AI call", async () => {
      configureAI(true);
      const session = await start();
      await assert.rejects(send(session, { action: "edit", message: "가격을 6만 5천원으로" }, true), (error: unknown) => error instanceof IntakeError && error.code === "edit_requires_document");
      await withDocument(session);
      // 사업 내용이 없는 잡담만 AI 없이 정해진 답 — "새 사업" · "말투"처럼 보이는 말은 계획서 뒤에도 AI가 판단한다(2026-12-01: "예약은 앱으로 하고 싶어요"가 '새 대화' 안내를 받았다)
      for (const message of ["오늘 날씨 어때", "ㅋㅋㅋ"]) {
        const saved = await send(session, { action: "edit", message }, true);
        assert.equal(saved.job, null, `${message}: no AI job`);
      }
      const current = await load(session);
      const replies = current.coach.messages.filter(item => item.role === "assistant").map(item => item.text);
      assert.ok(replies.some(text => text.includes("계획서 내용 수정만")), "small talk gets its fixed reply");
      assert.equal(calls.length, 0, "filtered requests never reach the provider");
      const judged = await send(session, { action: "edit", message: "예약은 앱으로 하고 싶어요" }, true);
      assert.equal(judged.job?.kind, "edit", "a business change that looks like a new business goes to the AI, not the '새 대화' reply");
    });

    await check("before the plan, a change typed after the direction waits for 바꾸기, then is kept as a memo and the direction is redone with it", async () => {
      configureAI(true);
      const DESIGN = { identity: { headline: "출근길 커피, 한 달에 한 번 결제로 끝", pitch: "동네 직장인에게 월 구독 커피 패스를 파는 원두 카페", names: [{ name: "커피패스", why: "구독형이라는 게 바로 보임" }, { name: "단골원두", why: "동네 단골 느낌" }] }, approach: "known-business", startingPlan: { scope: "월 구독 커피 패스 50명으로 시작", connectionToVision: "동네 단골 기반 구독 카페", whyThis: "고정 매출을 먼저 확인", notIncluded: ["배달"] },
        alternatives: [{ name: "테이크아웃 전용", scope: "매장 없이 픽업만", tradeoff: "체류 고객을 포기" }], assumptions: [{ statement: "직장인이 월 3만원을 낸다", howToCheck: "사전 예약 20명 모집" }],
        nextAction: { action: "사전 예약 페이지 열기", doneWhen: "20명 예약", usableText: "월 3만원 커피 패스 사전 예약을 받습니다." } };
      const ownerHash = `intake-reflect-${randomUUID()}`;
      const started = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: "동네 원두 정기 구독 카페", revision: 0, requestId: randomUUID() }, { aiAvailable: true, aiAllowed: true });
      const session = { ownerHash, planId: started.plan.id };
      await send(session, { action: "answer", questionId: "customer", value: "근처 직장인" });
      await assert.rejects(send(session, { action: "edit", message: "고객을 대학생으로" }, true), (error: unknown) => error instanceof IntakeError && error.code === "edit_requires_document", "before the direction there is nothing to change yet");
      const direction = async () => {
        const queued = await send(session, { action: "design" }, true);
        assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
        const current = await load(session);
        assert.equal(current.coach.design?.sourceRevision, current.coach.documentRevision, "the direction is current");
      };
      respond = () => completion(DESIGN);
      await direction();

      const quiet = calls.length;
      const thanks = await send(session, { action: "edit", message: "고마워요" }, true);
      assert.equal(thanks.job, null, "small talk needs no AI");
      assert.equal(calls.length, quiet);
      // 고맙다는 말은 인사로 받는다(2026-12-01 운영 점검)
      assert.match((await load(session)).coach.messages.at(-1)?.text ?? "", /다행이에요/, "thanks is answered as thanks");
      await send(session, { action: "edit", message: "ㅋㅋㅋ" }, true);
      assert.equal(calls.length, quiet, "chit-chat needs no AI");
      assert.match((await load(session)).coach.messages.at(-1)?.text ?? "", /바꿀 내용을 먼저 보여 드릴게요/, "before the plan the fixed reply promises a confirm step, not an instant change");

      respond = () => completion({ answer: "대학생 손님이면 시험 기간 아침이 기회예요.", changes: [{ questionId: "customer", value: "근처 대학생" }], rethink: true });
      const changed = await send(session, { action: "edit", message: "고객은 근처 대학생으로 할래요" }, true);
      assert.equal(changed.job?.kind, "edit");
      assert.deepEqual(await executeIntakeJob(jobRequest(session, changed)), { ok: true });
      // 계획서 전에도 바로 넣지 않는다 — 바꿀 내용을 보여 주고 '바꾸기 · 그대로 두기'를 기다린다(대표 결정 2026-11-26)
      const proposed = await load(session);
      assert.equal(proposed.intake.answers.customer.value, "근처 직장인", "nothing changes before the owner confirms");
      assert.deepEqual(proposed.intake.job?.proposal, [{ questionId: "customer", value: "근처 대학생" }]);
      assert.equal(proposed.intake.job?.proposalStatus, undefined, "waiting for the owner");
      assert.equal(proposed.coach.design?.sourceRevision, proposed.coach.documentRevision, "the direction stays current until the owner confirms");
      assert.ok(!proposed.intake.notes.some(note => note.text === "고객은 근처 대학생으로 할래요"), "a typed line is not kept as a memo before it is confirmed");
      assert.equal(proposed.coach.messages.at(-1)?.text, "대학생 손님이면 시험 기간 아침이 기회예요.\n\n바꿀 내용을 정리했어요. 아래에서 확인해 주세요.", "the AI's words first, then the ask");
      // 그대로 두기 — 값도 방향도 그대로
      const leftAlone = await send(session, { action: "edit-dismiss" });
      assert.equal(leftAlone.snapshot.intake.job?.proposalStatus, "dismissed");
      const untouched = await load(session);
      assert.equal(untouched.intake.answers.customer.value, "근처 직장인", "a dismissed change leaves the answer alone");
      assert.equal(untouched.coach.design?.sourceRevision, untouched.coach.documentRevision, "and the direction is not redone");
      // 다시 요청하고 바꾸기 — 이때 값이 바뀌고 방향을 다시 정리한다
      const again = await send(session, { action: "edit", message: "고객은 근처 대학생으로 할래요" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, again)), { ok: true });
      await send(session, { action: "edit-apply" });
      const applied = await load(session);
      assert.equal(applied.intake.answers.customer.value, "근처 대학생", "applied once the owner pressed 바꾸기");
      assert.equal(applied.intake.job?.proposalStatus, "applied");
      assert.notEqual(applied.coach.design?.sourceRevision, applied.coach.documentRevision, "the direction is out of date, so the screen redoes it");
      assert.ok(applied.intake.notes.some(note => note.text.startsWith("고객은 근처 대학생으로 할래요") && note.intent === "memo"), "the words are kept for the next direction");
      // AI 가 대화에서 골라 준 것(답)도 같은 메모에 — 다시 정리할 때 무엇으로 바꿀지 알게(2026-12-01 '디스코드 말고')
      const memo = applied.intake.notes.find(note => note.text.startsWith("고객은 근처 대학생으로 할래요"));
      assert.ok(!applied.intake.job?.reply || memo?.text.includes(`대화에서 함께 정한 방향: ${applied.intake.job.reply}`), "the AI's pick travels with the memo");
      assert.equal(applied.coach.messages.at(-1)?.text, "말씀하신 대로 주요 고객을 바꿨어요. 이 기준으로 사업 방향을 다시 정리할게요.", "what changed, then the redo");
      await assert.rejects(send(session, { action: "edit-apply" }), (error: unknown) => error instanceof IntakeError && error.code === "edit_missing", "a proposal applies once");

      respond = () => completion(DESIGN);
      await direction();
      // 다시 정리한 결과는 '다시 정리할게요' 말 뒤 자리 — 새 결과 카드가 그 말 아래에 온다
      const redone = await load(session);
      assert.ok(Date.parse(redone.coach.design?.madeAt ?? "") >= Date.parse(applied.coach.messages.at(-1)?.at ?? ""), "the redone card sits after the redo message");
      respond = () => completion({ answer: "정기배송은 단골을 만드는 좋은 길이에요.", changes: [], rethink: true });
      const wish = await send(session, { action: "edit", message: "원두 정기배송도 같이 하고 싶어요" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, wish)), { ok: true });
      const wished = await load(session);
      assert.equal(wished.intake.job?.rethink, true, "nothing maps to a fact, so the ask is about redoing the direction");
      assert.equal(wished.coach.design?.sourceRevision, wished.coach.documentRevision, "the direction is not redone before the owner confirms");
      assert.equal(wished.coach.messages.at(-1)?.text, "정기배송은 단골을 만드는 좋은 길이에요.\n\n말씀하신 내용을 넣어 사업 방향을 다시 정리할 수 있어요. 아래에서 골라 주세요.");
      await send(session, { action: "edit-apply" });
      const kept = await load(session);
      assert.notEqual(kept.coach.design?.sourceRevision, kept.coach.documentRevision, "nothing maps to a fact, yet the direction is redone once confirmed");
      assert.equal(kept.coach.messages.at(-1)?.text, "말씀하신 내용을 넣어 사업 방향을 다시 정리할게요.");
      respond = body => {
        assert.ok(JSON.stringify(body).includes("원두 정기배송도 같이 하고 싶어요"), "the redone direction reads the words");
        return completion(DESIGN);
      };
      await direction();

      // 묻는 말 — 물음표가 없어도 AI가 질문으로 읽으면 답만 하고 방향은 그대로 둔다(예전엔 답 없이 방향만 다시 만들었다)
      const notesBefore = (await load(session)).intake.notes.length;
      // 결과 카드는 정리를 마친 시각 자리에 남는다(대화 칸 designResultPlace) — 묻는 말은 그 시각을 바꾸지 않는다(2026-12-01)
      const madeBefore = (await load(session)).coach.design?.madeAt;
      assert.ok(madeBefore && Number.isFinite(Date.parse(madeBefore)), "a finished direction records when it was made");
      respond = body => {
        assert.ok(JSON.stringify(body).includes("출근길 커피"), "the answer can see the direction the founder is looking at");
        return completion({ answer: "카페 영업 신고는 가게가 있는 구청 위생과에 물어보시면 돼요.", changes: [], rethink: false });
      };
      const asked = await send(session, { action: "edit", message: "영업신고는 구청 어디로 전화하면 됨" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, asked)), { ok: true });
      const answered = await load(session);
      assert.equal(answered.coach.messages.at(-1)?.text, "카페 영업 신고는 가게가 있는 구청 위생과에 물어보시면 돼요.", "a question gets an answer");
      assert.equal(answered.coach.design?.sourceRevision, answered.coach.documentRevision, "a question does not redo the direction");
      assert.equal(answered.intake.notes.length, notesBefore, "a question is not kept as a business memo");
      assert.equal(answered.coach.design?.madeAt, madeBefore, "a question leaves the direction card where it was");

      // 부탁을 물음으로 해도("~해 주실 수 있나요?") 바꿀 말이면 바꿀 내용으로 보여 주고, 바꾸기를 누르면 넣는다
      respond = () => completion({ answer: "네, 그렇게 할게요.", changes: [{ questionId: "price", value: "15,000원" }], rethink: true });
      const polite = await send(session, { action: "edit", message: "가격을 만오천원으로 넣어 주실 수 있나요?" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, polite)), { ok: true });
      assert.deepEqual((await load(session)).intake.job?.proposal, [{ questionId: "price", value: "15,000원" }], "shown as a change to confirm");
      await send(session, { action: "edit-apply" });
      const politeDone = await load(session);
      assert.equal(politeDone.intake.answers.price.value, 15000);
      assert.match(politeDone.coach.messages.at(-1)?.text ?? "", /판매 가격을 바꿨어요/);

      // 계획서 전에는 말투 · 새 사업처럼 보이는 말도 사업 이야기로 AI가 읽는다(계획서 뒤에는 정해진 답)
      for (const [message, why] of [["친근하게 다가가는 동네 가게로 하고 싶어요", "a wish the rules took for a new business"], ["말투는 좀 더 친근하게요", "a tone wish"]] as const) {
        respond = () => completion(DESIGN);
        await direction();
        const quietStyle = calls.length;
        respond = () => completion({ answer: "친근한 동네 가게는 단골이 빨리 생겨요.", changes: [], rethink: true });
        const style = await send(session, { action: "edit", message }, true);
        assert.equal(style.job?.kind, "edit", `before the plan ${why} reaches the AI`);
        assert.deepEqual(await executeIntakeJob(jobRequest(session, style)), { ok: true });
        assert.equal(calls.length, quietStyle + 1);
        assert.equal((await load(session)).intake.job?.rethink, true, "asks before redoing the direction");
        await send(session, { action: "edit-apply" });
      }

      // 대화로 못 바꾸는 항목(업종)은 AI가 표시만 하고, 바꾸는 방법은 서비스가 정해진 말로 붙인다
      respond = () => completion({ answer: "공연 일이시군요, 좋은 방향이에요.", changes: [], rethink: false, cannotChange: ["업종"] });
      const industry = await send(session, { action: "edit", message: "업종이 제조로 돼 있는데 공연 서비스예요" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, industry)), { ok: true });
      assert.equal((await load(session)).coach.messages.at(-1)?.text, "공연 일이시군요, 좋은 방향이에요.\n\n업종은 대화에 있는 그 항목을 눌러 바꿀 수 있어요.");
    });

    await check("a typed answer the screen rules could not read is read by AI: the words stay in the chat and the filled value is said back", async () => {
      const session = await start();
      const before = await load(session);
      const requestId = randomUUID();
      await saveIntakeCommand(session.ownerHash, { action: "read", planId: session.planId, revision: before.coach.revision, requestId, read: { answers: [{ questionId: "hoursPerWeek", value: 48, quote: "주6일 48시간" }], unknown: [] }, message: "하루8시간 주6일 48시간" }, { aiAvailable: false, aiAllowed: false });
      const after = await load(session);
      assert.equal(after.intake.answers.hoursPerWeek.value, 48);
      const tail = after.coach.messages.slice(-2);
      assert.deepEqual(tail.map(message => message.role), ["user", "assistant"]);
      assert.equal(tail[0].text, "하루8시간 주6일 48시간", "the founder's own words stay in the chat");
      assert.match(tail[1].text, /이렇게 넣었어요: .*48시간/, "the value is said back so a wrong read is easy to spot");
      assert.ok(after.intake.notes.some(note => note.text === "하루8시간 주6일 48시간" && note.intent === "memo"), "other details in the sentence reach the direction as a memo");

      const quiet = await load(session);
      await saveIntakeCommand(session.ownerHash, { action: "read", planId: session.planId, revision: quiet.coach.revision, requestId: randomUUID(), read: { answers: [{ questionId: "budget", value: 3000000, quote: "300" }], unknown: [] } }, { aiAvailable: false, aiAllowed: false });
      assert.equal((await load(session)).coach.messages.length, quiet.coach.messages.length, "a background read without the typed words adds no chat lines");

      // 서비스가 먼저 채운 값과 같은 값은 손님 답으로 바꾸지 않는다("하루 50건은 좀 많은 것 같아요" — 거절한 기본값을 확정해 버렸다)
      const priorEstimate = process.env.INTAKE_ESTIMATE; process.env.INTAKE_ESTIMATE = "1";
      try {
        const owner = `intake-read-estimate-${randomUUID()}`;
        const made = await saveIntakeCommand(owner, { action: "start", mode: "startup", questionId: "business", value: "동네 반찬 정기배송", revision: 0, requestId: randomUUID() }, { aiAvailable: false, aiAllowed: false });
        const estimated = Object.entries(made.snapshot.intake.answers).find(([, answer]) => answer.status === "answered" && answer.messageId.endsWith(":estimate") && typeof answer.value === "number");
        assert.ok(estimated, "an estimated number to repeat");
        const [questionId, answer] = estimated!;
        await saveIntakeCommand(owner, { action: "read", planId: made.plan.id, revision: made.snapshot.coach.revision, requestId: randomUUID(), read: { answers: [{ questionId, value: answer.value, quote: "x" }], unknown: [] } }, { aiAvailable: false, aiAllowed: false });
        const kept = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!;
        assert.ok(String(readIntake(kept.answers)?.answers[questionId]?.messageId).endsWith(":estimate"), "repeating the service's own value does not turn it into the founder's answer");
        // 손님이 아니라고 한 칸(doubted, 2026-11-18): 먼저 채운 값이면 걷어 내고 다시 묻는다 · 들었다고 한 줄 알린다. 손님이 직접 답한 값은 걷어 내지 않는다
        const capacityId = made.snapshot.questions.find(question => question.fieldKey === "capacity")?.id;
        if (capacityId && made.snapshot.intake.answers[capacityId]?.messageId.endsWith(":estimate")) {
          const state = (await loadPlanState(owner)).plans.find(item => item.id === made.plan.id)!;
          const doubted = await saveIntakeCommand(owner, { action: "read", planId: made.plan.id, revision: readCoach(state.answers)!.revision, requestId: randomUUID(), read: { answers: [], unknown: [], doubted: [capacityId, "no-such-question"] } }, { aiAvailable: false, aiAllowed: false });
          assert.equal(doubted.snapshot.intake.answers[capacityId], undefined, "a doubted estimate is cleared so the question is asked");
          assert.ok(!readCoach(doubted.plan.answers)!.fields.some(field => field.key === "capacity"), "the filled value leaves the table");
          assert.ok(readCoach(doubted.plan.answers)!.messages.some(message => message.id.endsWith(":read-reopen") && /다시 여쭤볼게요/.test(message.text)), "the founder is told it will be asked again");
          const answered = await saveIntakeCommand(owner, { action: "answer", planId: made.plan.id, revision: doubted.snapshot.coach.revision, requestId: randomUUID(), questionId: capacityId, value: "대표자 혼자 / 하루 10건" }, { aiAvailable: false, aiAllowed: false });
          const again = await saveIntakeCommand(owner, { action: "read", planId: made.plan.id, revision: answered.snapshot.coach.revision, requestId: randomUUID(), read: { answers: [], unknown: [], doubted: [capacityId] } }, { aiAvailable: false, aiAllowed: false });
          assert.equal(again.snapshot.intake.answers[capacityId]?.status, "answered", "a value the founder gave is never cleared by a doubt");
        } else assert.fail("the estimate should fill capacity for this business");
      } finally { if (priorEstimate === undefined) delete process.env.INTAKE_ESTIMATE; else process.env.INTAKE_ESTIMATE = priorEstimate; }
    });

    await check("plan edit chat proposes only valid fact changes; apply marks the document stale, dismiss leaves it", async () => {
      configureAI(true);
      const session = await start();
      await withDocument(session);
      respond = () => completion({ answer: "고객과 가격을 바꿔 볼게요.", rethink: false, changes: [{ questionId: "customer", value: "1인 가구" }, { questionId: "price", value: "65000원" }, { questionId: "customer", value: "중복" }] });
      const queued = await send(session, { action: "edit", message: "고객을 1인 가구로, 가격은 6만 5천원으로 바꿔줘" }, true);
      assert.equal(queued.job?.kind, "edit");
      assert.deepEqual(await executeIntakeJob(jobRequest(session, queued)), { ok: true });
      const proposed = await load(session);
      assert.deepEqual(proposed.intake.job?.proposal?.map(change => change.questionId), ["customer", "price"], "one change per fact, in order");
      assert.equal(proposed.intake.answers.customer.value, "맞벌이 30대 부부", "nothing changes before the owner confirms");
      const applied = await send(session, { action: "edit-apply" });
      assert.equal(applied.snapshot.intake.answers.customer.value, "1인 가구");
      assert.equal(applied.snapshot.intake.job?.proposalStatus, "applied");
      assert.equal(applied.snapshot.documentStatus, "stale", "the plan must be re-applied after a fact change");
      const swapped = (await loadPlanState(session.ownerHash)).plans.find(item => item.id === session.planId)!.sections["market/customer"];
      assert.ok(swapped.markdown.includes("한 세트 65,000원") && swapped.html.includes("한 세트 65,000원"), "the new price is written into the document right away, without AI");
      await assert.rejects(send(session, { action: "edit-apply" }), (error: unknown) => error instanceof IntakeError && error.code === "edit_missing", "a proposal applies once");

      respond = () => completion({ answer: "가격을 7만 원으로 바꿔 볼게요.", rethink: false, changes: [{ questionId: "price", value: "7만원" }] });
      const again = await send(session, { action: "edit", message: "가격을 7만원으로" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, again)), { ok: true });
      const before = (await load(session)).intake.answers.price.value;
      const dismissed = await send(session, { action: "edit-dismiss" });
      assert.equal(dismissed.snapshot.intake.job?.proposalStatus, "dismissed");
      assert.equal((await load(session)).intake.answers.price.value, before, "a dismissed proposal changes nothing");

      // 계획서 뒤에도 묻는 말에는 AI 답이 그대로 대화에 — 바꿀 값이 없으면 확인 카드 없이 답만(2026-12-01: 예전엔 바꿀 칸만 찾아 '찾지 못했어요'로 끝났다)
      respond = () => completion({ answer: "지금 가격이면 한 달 12세트가 본전이에요.", rethink: true, changes: [] });
      const asked = await send(session, { action: "edit", message: "가격 이대로 괜찮을까요?" }, true);
      assert.deepEqual(await executeIntakeJob(jobRequest(session, asked)), { ok: true });
      const answered = await load(session);
      assert.equal(answered.coach.messages.at(-1)?.text, "지금 가격이면 한 달 12세트가 본전이에요.", "the answer alone, no confirm sentence");
      assert.equal(answered.intake.job?.proposal?.length ?? 0, 0);
      assert.ok(!answered.intake.job?.rethink, "after the plan is written the direction is not redone");
    });

    await check("background document saves cannot rewind independently completed intake jobs", async () => {
      const session = await start();
      const queued = await send(session, { action: "message", message: "새로운 고객을 찾으면서 업무를 정리하고 싶어요" }, true);
      const request = jobRequest(session, queued);
      const stale = await loadPlanState(session.ownerHash);
      await updateIntakeJob(request, (_plan, _coach, intake, job) => { job.status = "complete"; intake.notes[0].status = "stored"; });
      stale.plans[0].updatedAt = new Date(Date.now() + 1000).toISOString();
      stale.plans[0].sections.generated = { markdown: "늦게 끝난 문서", html: "<p>늦게 끝난 문서</p>", generatedAt: stale.plans[0].updatedAt };
      await savePlanState(session.ownerHash, stale);
      const latest = await load(session);
      assert.equal(latest.intake.job?.status, "complete");
      assert.equal(latest.intake.notes[0].status, "stored");
      assert.equal(latest.plan.sections.generated.markdown, "늦게 끝난 문서");
      assert.equal(calls.length, 0);
    });

    await check("stale jobs expire without retrying and pending extraction excludes failed notes", async () => {
      const session = await start();
      const saved = await send(session, { action: "message", message: "이전 메모는 정리하지 못했지만 그대로 보관해 주세요" }, true);
      const request = jobRequest(session, saved);
      const old = await load(session);
      old.intake.job!.updatedAt = new Date(Date.now() - 125000).toISOString();
      await savePlanState(session.ownerHash, old.state);
      const expired = await expireStaleIntakeJob(request);
      assert.equal(expired?.intake.job?.status, "failed");
      assert.equal(expired?.intake.notes[0].status, "failed");
      const next = await send(session, { action: "message", message: "새로운 상담 내용도 원문부터 저장해서 나중에 정리하고 싶어요" }, true);
      assert.equal(next.job!.noteIds.length, 1);
      assert.notEqual(next.job!.noteIds[0], expired!.intake.notes[0].id);
      assert.equal(calls.length, 0);
    });

    await check("in-flight legacy coach job cannot overwrite intake migration or subsequent answers", async () => {
      configureAI(true);
      const ownerHash = `intake-legacy-${randomUUID()}`;
      const at = new Date().toISOString();
      const coach = emptyCoach();
      coach.revision = 3; coach.documentRevision = 2; coach.stage = "startup";
      coach.business.name = "기존 사진 사업"; coach.business.description = "기존 사진 사업";
      coach.fields = [{ key: "business", value: "기존 사진 사업", basis: "user", quote: "기존 사진 사업", messageId: "legacy-source" }, { key: "price", value: "5000원", basis: "user", quote: "5000원", messageId: "legacy-price" }];
      const legacy: CoachJob = { token: randomUUID(), runId: randomUUID(), baseRevision: coach.revision, status: "queued", phase: "queued", durable: false, attempt: 1, updatedAt: at, message: { id: randomUUID(), role: "user", text: "예전 사업 구상을 수정해 주세요", at } };
      const plan = { id: `legacy-${randomUUID()}`, title: coach.business.name, planType: COACH_TYPES.startup, createdAt: at, updatedAt: at, sections: { original: { markdown: "기존 문서", html: "<p>기존 문서</p>", generatedAt: at } }, answers: { [COACH_KEY]: { state: coach }, [COACH_JOB_KEY]: legacy } };
      await savePlanState(ownerHash, normalizeState({ plans: [plan], activePlanId: plan.id }));
      const session = { ownerHash, planId: plan.id };
      const request = { ownerHash, planId: plan.id, token: legacy.token };
      const entered = deferred<void>(), release = deferred<void>();
      respond = async () => {
        entered.resolve(); await release.promise;
        return completion({ message: "예전 결과입니다.", title: "늦게 도착한 예전 사업", stage: "startup", depth: "quick", fields: [{ key: "price", value: "1000원", basis: "proposal", quote: "", messageId: "" }], ready: false, suggestions: [] });
      };
      const running = generateAndSaveCoach(request).then(value => ({ value }), error => ({ error }));
      try {
        await Promise.race([entered.promise, running.then(() => { throw new Error("Legacy job finished before provider entry"); })]);
        const migrated = await saveIntakeCommand(ownerHash, { action: "start", planId: plan.id, mode: "startup", revision: coach.revision, requestId: randomUUID() });
        assert.equal(readCoachJob(migrated.plan.answers)?.status, "failed");
        assert.notEqual(readCoachJob(migrated.plan.answers)?.token, legacy.token);
        await send(session, { action: "answer", questionId: "price", value: "9000원" });
        const beforeCompletion = await loadPlanState(ownerHash);
        release.resolve();
        const outcome = await running;
        assert.ok("error" in outcome);
        assert.match(String(outcome.error), /COACH_JOB_SUPERSEDED|PLAN_VERSION_CONFLICT/);
        assert.deepEqual(await loadPlanState(ownerHash), beforeCompletion, "late legacy completion must not write coach, intake, or documents");
        const after = await load(session);
        assert.equal(after.coach.fields.find(field => field.key === "price")?.value, "9000원");
        assert.equal(after.plan.title, "기존 사진 사업");
        assert.deepEqual(after.plan.sections, plan.sections);
        assert.equal(calls.length, 1);
        await assert.rejects(() => generateAndSaveCoach(request), /COACH_JOB_NOT_FOUND|COACH_JOB_SUPERSEDED/);
        assert.equal(calls.length, 1, "retired delivery must not call the provider again");
        assert.deepEqual(await loadPlanState(ownerHash), beforeCompletion);
      } finally { release.resolve(); await running; }
    });

    await check("first answer after a background revision bump retries once at the latest revision and moves on (2026-11-17 guest 409)", async () => {
      // 운영 재현: 일반 모드 첫 문장 → 화면은 판 1 · 준비 예산 질문. 적은 글 읽기(understand)가 화면이 8초에 끊은 뒤에도 끝까지 돌아 판 2로 저장.
      // 화면은 판 1로 첫 답(예산 칩)을 보내 409 → 예산이 저장되지 않고 두 번째 질문에서 막혔다.
      const { answerConflictRetry } = await import("../app/plan/chat/intake-ui/model");
      const { intakeSnapshot } = await import("../lib/plan-builder/intake-core");
      const previousEstimate = process.env.INTAKE_ESTIMATE;
      process.env.INTAKE_ESTIMATE = "1";
      try {
        const sentence = "동네 골목에 작은 반찬가게를 열려고 해요";
        const opened = async () => {
          const ownerHash = `intake-background-revision-${randomUUID()}`;
          const made = await saveIntakeCommand(ownerHash, { action: "start", mode: "startup", questionId: "business", value: sentence, revision: 0, requestId: randomUUID() });
          return { session: { ownerHash, planId: made.plan.id }, screen: made.snapshot };
        };
        const latestOf = async (session: Session) => { const current = await load(session); return intakeSnapshot(current.plan, current.coach, current.intake); };

        const { session, screen } = await opened();
        assert.equal(screen.coach.revision, 1);
        assert.equal(screen.nextQuestion?.id, "budget", "일반 모드 첫 질문은 준비 예산");
        // 보통 사업 문장은 기준표가 칸을 먼저 채워 화면이 읽기를 기다리지 않는다(2026-11-30)
        const { understandHoldsQuestion } = await import("../lib/plan-builder/intake-timing");
        assert.equal(understandHoldsQuestion(screen.intake.answers), false, "사업 문장은 예산 질문을 바로 보인다");
        // 화면 몰래 올라간 판 — 읽은 것이 없어도 저장하면 판이 오른다
        await saveIntakeCommand(session.ownerHash, { action: "understand", planId: session.planId, revision: 1, requestId: randomUUID(), understood: [] });
        const answer: IntakeCommand = { action: "answer", planId: session.planId, revision: screen.coach.revision, requestId: randomUUID(), questionId: "budget", value: 30_000_000 };
        await assert.rejects(() => saveIntakeCommand(session.ownerHash, answer), assertIntakeError("revision_conflict", 409));
        const stale = await latestOf(session);
        assert.equal(stale.coach.revision, 2);
        assert.equal(stale.intake.answers.budget, undefined, "막힌 답은 저장되지 않는다(운영: nextQuestion=budget, revision=2)");
        // 화면: 최신 상태에서도 그 질문이 지금 질문이면 같은 답(같은 요청 번호)을 최신 판으로 한 번 다시 보낸다
        const revision = answerConflictRetry(answer, stale);
        assert.equal(revision, 2);
        const retried = await saveIntakeCommand(session.ownerHash, { ...answer, revision: revision! });
        assert.equal(retried.duplicate, false);
        assert.equal(retried.snapshot.coach.revision, 3);
        assert.equal(retried.snapshot.nextQuestion?.id, "hoursPerWeek", "저장되고 다음 질문(주당 시간)으로 넘어간다");
        assert.match(String(retried.snapshot.intake.answers.budget?.value), /^30000000/);
        // 응답을 잃어 '다시 시도'로 같은 요청을 또 보내도 한 번만 저장된다
        const replay = await saveIntakeCommand(session.ownerHash, { ...answer, revision: revision! });
        assert.equal(replay.duplicate, true);
        assert.equal((await latestOf(session)).coach.revision, 3);

        // 사업이 아닌 말(2026-11-19): 첫 문장 읽기가 그 말로 잡은 사업이 사업 설명 · 제목이 되고, 처음 적은 말은 그대로 남는다
        const wish = "퇴사하고 싶다 돈 많이 벌고 싶다 ㅋㅋ", shaped = "퇴근 뒤 집에서 하는 문서 정리 대행";
        const wishOwner = `intake-shaped-${randomUUID()}`;
        const wishMade = await saveIntakeCommand(wishOwner, { action: "start", mode: "startup", questionId: "business", value: wish, revision: 0, requestId: randomUUID() });
        const wishSession = { ownerHash: wishOwner, planId: wishMade.plan.id };
        assert.equal(understandHoldsQuestion(wishMade.snapshot.intake.answers), true, "기준표가 못 채운 첫 말은 읽기를 기다린다(사업을 새로 잡는다)");
        await saveIntakeCommand(wishOwner, { action: "understand", planId: wishMade.plan.id, revision: wishMade.snapshot.coach.revision, requestId: randomUUID(), understood: [], guessed: [
          { questionId: "__business", value: shaped }, { questionId: "industry", value: "local_service" }, { questionId: "offer", value: "문서 정리 1건" }, { questionId: "price", value: 30_000 },
        ] });
        const wishNow = await load(wishSession);
        const wishField = wishNow.coach.fields.find(field => field.key === "business");
        assert.equal(wishField?.value, shaped, "사업 설명은 잡은 사업으로");
        assert.equal(wishField?.basis, "user");
        assert.equal(wishField?.quote, wish, "근거로 처음 적은 말을 남긴다");
        assert.equal(wishNow.intake.answers.business?.value, shaped);
        assert.equal(wishNow.coach.ideaOrigin?.text, wish, "처음 이야기한 아이디어는 지우지 않는다");
        assert.equal(wishNow.coach.business.name, shaped, "제목도 잡은 사업으로(처음 적은 말이 제목으로 남지 않는다)");
        assert.equal(wishNow.intake.sector, "local_service");
        assert.equal(wishNow.coach.fields.find(field => field.key === "offer")?.value, "문서 정리 1건", "다른 짐작은 잡은 사업에 맞춰 들어간다");
        assert.ok(wishNow.coach.messages.some(message => message.role === "assistant" && message.text.includes(shaped)), "무엇으로 잡았는지 대화에 알린다");
        assert.ok(wishNow.coach.messages.some(message => message.role === "user" && message.text.includes("퇴사하고 싶다")), "처음 적은 말은 대화에 남는다");
        assert.equal(wishNow.coach.ready, true);
        // 화면은 답의 번호로 말풍선을 찾는다 — 번호가 바뀌면 처음 적은 말풍선이 '고친 예전 답'으로 숨는다(미리보기에서 실제로 사라졌다)
        assert.ok(wishNow.coach.messages.some(message => message.role === "user" && message.id === wishNow.intake.answers.business?.messageId), "사업 답의 번호는 처음 적은 말풍선 그대로");
        const order = wishNow.coach.messages.filter(message => message.role === "assistant").map(message => message.text);
        assert.ok(order.findIndex(text => text.includes(shaped)) < order.findIndex(text => text.startsWith("나머지는")), "안내 순서: 잡은 사업 → 나머지를 채웠다");
        assert.deepEqual(wishNow.intake.shaped, { from: wish, to: shaped });
        // 질문에 적은 말을 읽지 못해 '아직 미정'으로 넘긴 답(적은 말이 함께 온다)은 한 줄로 알리고 다음 질문으로 간다 — 같은 질문을 되풀이하지 않는다
        const beforeSkip = await latestOf(wishSession);
        assert.equal(beforeSkip.nextQuestion?.id, "budget");
        const skipped = await saveIntakeCommand(wishOwner, { action: "answer", planId: wishMade.plan.id, revision: beforeSkip.coach.revision, requestId: randomUUID(), questionId: "budget", value: null, unknown: true, message: "ㅋㅋㅋ 몰라 그냥" });
        assert.notEqual(skipped.snapshot.nextQuestion?.id, "budget", "다음 질문으로 넘어간다");
        assert.equal(skipped.snapshot.intake.answers.budget?.status, "unknown");
        const afterSkip = await load(wishSession);
        assert.ok(afterSkip.coach.messages.some(message => message.role === "assistant" && /아직 미정으로 두고 넘어갈게요/.test(message.text)), "넘어간다고 알린다");
        assert.ok(afterSkip.coach.messages.some(message => message.role === "user" && message.text.includes("ㅋㅋㅋ 몰라 그냥")), "적은 말은 대화에 남는다");
        // '잘 모르겠어요'를 직접 누른 답(적은 말 없음)에는 안내를 붙이지 않는다
        const pressed = await saveIntakeCommand(wishOwner, { action: "answer", planId: wishMade.plan.id, revision: skipped.snapshot.coach.revision, requestId: randomUUID(), questionId: skipped.snapshot.nextQuestion!.id, value: null, unknown: true });
        assert.equal((await load(wishSession)).coach.messages.filter(message => /아직 미정으로 두고 넘어갈게요/.test(message.text)).length, 1);
        assert.ok(pressed.snapshot);
        // 멀쩡한 사업 문장은 신호가 없으니 그대로다
        const plain = await opened();
        await saveIntakeCommand(plain.session.ownerHash, { action: "understand", planId: plain.session.planId, revision: 1, requestId: randomUUID(), understood: [], guessed: [{ questionId: "industry", value: "food_beverage" }] });
        assert.equal((await load(plain.session)).coach.fields.find(field => field.key === "business")?.value, sentence);

        /*
         * 2026-11-30: 화면은 읽기를 기다리지 않고 예산 질문을 바로 보인다 — 읽은 값(문장 속 예산)이 늦게 와도 지금 보이는 질문(budget)은 채우지 않는다.
         * 그래서 질문이 바뀌지 않고, 그 사이 손님이 고른 답은 최신 판으로 한 번 다시 보내져 그대로 저장된다(예전 2026-11-14: 질문이 바뀌며 답이 사라졌다).
         * 다음 질문(hoursPerWeek)처럼 아직 보이지 않는 칸은 읽은 값이 채운다.
         */
        const said = await opened();
        await saveIntakeCommand(said.session.ownerHash, { action: "understand", planId: said.session.planId, revision: 1, requestId: randomUUID(), understood: [{ questionId: "budget", value: 10_000_000 }, { questionId: "hoursPerWeek", value: 20 }] });
        const saidAnswer: IntakeCommand = { ...answer, planId: said.session.planId, requestId: randomUUID() };
        await assert.rejects(() => saveIntakeCommand(said.session.ownerHash, saidAnswer), assertIntakeError("revision_conflict", 409));
        const saidLatest = await latestOf(said.session);
        assert.equal(saidLatest.nextQuestion?.id, "budget", "읽은 값이 지금 보이는 질문을 바꾸지 않는다");
        assert.equal(saidLatest.intake.answers.budget, undefined, "지금 보이는 질문은 읽은 값으로 채우지 않는다");
        assert.match(String(saidLatest.intake.answers.hoursPerWeek?.value), /^20/, "아직 안 보인 칸은 읽은 값이 채운다");
        const saidRetry = answerConflictRetry(saidAnswer, saidLatest);
        assert.equal(saidRetry, saidLatest.coach.revision, "손님 답은 최신 판으로 다시 보낸다");
        await saveIntakeCommand(said.session.ownerHash, { ...saidAnswer, revision: saidRetry! });
        assert.equal((await load(said.session)).intake.answers.budget?.value, 30_000_000, "손님이 고른 예산이 남는다");
        // 읽는 동안 손님이 먼저 답했어도(예산) 읽기를 버리지 않는다 — 답한 칸은 덮지 않고, 그때 보이는 질문(hoursPerWeek)도 채우지 않는다
        const quick = await opened();
        const quickAnswered = await saveIntakeCommand(quick.session.ownerHash, { action: "answer", planId: quick.session.planId, revision: 1, requestId: randomUUID(), questionId: "budget", value: 30_000_000 });
        assert.equal(quickAnswered.snapshot.nextQuestion?.id, "hoursPerWeek");
        await saveIntakeCommand(quick.session.ownerHash, { action: "understand", planId: quick.session.planId, revision: quickAnswered.snapshot.coach.revision, requestId: randomUUID(), understood: [{ questionId: "budget", value: 10_000_000 }, { questionId: "hoursPerWeek", value: 20 }] });
        const quickNow = await latestOf(quick.session);
        assert.equal((await load(quick.session)).intake.answers.budget?.value, 30_000_000, "손님이 답한 칸은 읽은 값이 덮지 않는다");
        assert.equal(quickNow.nextQuestion?.id, "hoursPerWeek", "지금 보이는 질문은 그대로");
        assert.equal(quickNow.intake.understood, true, "읽기는 한 번으로 끝난다");

        // 다른 화면에서 같은 질문에 먼저 답했으면 그 답을 지킨다
        const elsewhere = await opened();
        await saveIntakeCommand(elsewhere.session.ownerHash, { action: "answer", planId: elsewhere.session.planId, revision: 1, requestId: randomUUID(), questionId: "budget", value: 50_000_000 });
        const elsewhereAnswer: IntakeCommand = { ...answer, planId: elsewhere.session.planId, requestId: randomUUID() };
        await assert.rejects(() => saveIntakeCommand(elsewhere.session.ownerHash, elsewhereAnswer), assertIntakeError("revision_conflict", 409));
        assert.equal(answerConflictRetry(elsewhereAnswer, await latestOf(elsewhere.session)), null);
        assert.match(String((await latestOf(elsewhere.session)).intake.answers.budget?.value), /^50000000/);
        assert.equal(calls.length, 0);
      } finally {
        if (previousEstimate === undefined) delete process.env.INTAKE_ESTIMATE; else process.env.INTAKE_ESTIMATE = previousEstimate;
      }
    });
  } finally {
    globalThis.fetch = originalFetch;
  }
  console.log(`business-intake-service: ${passed} passed, ${failures.length} failed (demo-memory; mocked provider only)`);
  if (failures.length) throw new Error(`Failing service cases: ${failures.join("; ")}`);
}

void main().catch(error => { console.error(error); process.exitCode = 1; });
