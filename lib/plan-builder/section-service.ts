import "server-only";
import { withUsageContext } from "../llm/usage-context";
import { recordServiceFailure, runFailureAlertsNow } from "../ops/failure-alerts";
import { flushWorkNoticesNow } from "../agent/remote/notices";
import { sweepTalkSchedules } from "../schedule/server";
import { sweepMorningBriefNow } from "../brief/server";
import { briefShows } from "../brief/sweep";
import { sweepTalkWaits } from "../wait/server";
import { sweepInstagram } from "../instagram/service";
import { instagramDeps } from "../instagram/server";
import { sweepBrowserPosts } from "../instagram/browser";
import { browserDeps } from "../instagram/browser-server";
import { withWaitSweep } from "../wait/wire";
import { sweepDueLeadNotifications } from "../landing/lead-notifications";
import { runWeeklyReportsNow } from "../landing/weekly-report-runner";
import { pollAutoRegistrations } from "../landing/domain-registrar";
import { purgeExpiredLeadsNow } from "../landing/lead-retention";
import { purgeExpiredTalkThreadsNow } from "../cs-talktalk/retention";
import { purgeExpiredKakaoThreadsNow } from "../cs-kakao/retention";
import { runRetentionPurgeNow } from "../retention/purge";
import { sweepConfirmingOrders } from "../payments/stuck-confirming";
import { runTaxRemindersNow } from "../operations/tax-reminders";
import { runJourneyAlertsNow } from "../notify/journey-alerts";
import { PLAN_BLUEPRINT } from "./blueprint";
import { generateSection } from "./section-generator";
import { buildSectionOutline, OUTLINE_MAX_CHARS } from "./section-outline";
import { renderPlanMarkdown } from "./markdown";
import { resolveLLMConfig, resolvePlanWritingLLMConfig } from "../llm/config";
import { readCoach, coachContext, coachDocumentRevision, type CoachState } from "./coach";
import type { ServerPlan } from "./plan-server-store";
import { confirmedIntakeContext } from "./intake-context";
import { loadPlanState, savePlanState } from "./plan-server-store";
import { generateAndSaveCoach } from "./coach-job";
import { generateAndSaveDeck } from "./deck-job";
import { collectFinancialInputs, calculateFinancials, financialsToMarkdown, financialsToReference, projectYears, yearsToMarkdown } from "./financials";
import { financialTableOwner, needsMultiYear, chaptersForType } from "./blueprint";
import { decisionBlockOwner } from "./length-budget";
import { findConsistencyIssues, issuesForSection } from "./consistency";
import { loadPlanEvidence, evidenceForSection, toPromptEvidence, sectionUsesEvidence } from "./market-research";
import { buildPlanBusinessContext } from "./context/build";
import { contextForSection, type SectionBusinessContext } from "./context/section";
import { ANALYSIS_KEY } from "./analyzer/domain";
import { rewriteAllowed } from "./first-paid-run";
import { executeProposalUpdate, proposalBackgroundJobSchema } from "./proposal-background";
import { executeArtifactChunk } from "./artifact-update-service";
import { z } from "zod";
import { documentOperatingContext } from "./document-editorial";
import { runIntakeJobWithBudget } from "./intake-execution.server";
import { betaApiBoundary } from "../staging/beta-boundary";

import { verifyBody } from "./section-signature";
import { PLAN_SECTION_INTERNAL_PATH, PLAN_SECTION_API_PATH, type PlanSectionJob, type PlanOutlineJob } from "./section-protocol";
import { intakeCashflowMoney, intakeScenarioInputs, planFinancialReference, readIntake } from "./intake-core";
import { cashflowFromFields, cashflowMarkdown, cashflowMarkdownParts, cashflowScenariosEnabled, type CashflowScenarios, fixedCostAssumptionMarkdown, fixedCostAssumptionsFromFields, implausibleMoneyFromFields, implausibleMoneyMarkdown } from "./cashflow-scenarios";
export type { PlanSectionJob, PlanOutlineJob } from "./section-protocol";
export { callPlanSectionService, callPlanOutlineService, callCoachService, callDeckService, callProposalUpdateService, callArtifactChunkService, callIntakeService } from "./section-transport";

/**
 * 진단(intake) 계획의 12개월 손익표. 질문 화면·요약·AI 사업안과 같은 입력(실적 기준 판매량 포함)을 쓰고,
 * 손익표를 두는 섹션에만 붙인다. 가격·변동비·고정비 중 하나라도 없으면 표를 만들지 않고(추정치 금지),
 * 판매량만 없으면 건당 이익·손익분기점까지만 넣는다.
 */
export function intakeFinancialTable(plan: Pick<ServerPlan, "planType" | "answers">, coach: CoachState, key: string): string | undefined {
  if (key !== financialTableOwner(plan.planType)) return undefined;
  const intake = readIntake(plan.answers);
  const scenario = intake ? intakeScenarioInputs(coach, intake) : null;
  if (!scenario) return undefined;
  if ("missing" in scenario) {
    // 월 고정비만 모르면 세 가지 고정비 가정으로 본전 판매량 표(가정 표시) — 신규 사업만
    const assumed = cashflowScenariosEnabled() && intake?.mode !== "operating" ? fixedCostAssumptionsFromFields(coach.fields) : null;
    return assumed ? fixedCostAssumptionMarkdown(assumed) : undefined;
  }
  // 준비 예산·월 비용이 실제 금액으로 보기 어려우면 표·그래프 대신 빈 틀 한 블록만(판정은 cashflow-scenarios.ts)
  const implausible = implausibleMoneyFromFields(coach.fields);
  if (implausible.length) return implausibleMoneyMarkdown(implausible);
  // 돈 장(cashflow-scenarios.ts): 판매량 하나 대신 세 경우의 12개월 통장 흐름 — 운영 중인 사업도 지금 실적에서 시작해 같은 표를 쓴다(2026-11-16:
  // 예전 손익표는 부가세 없이 '1개월차 흑자 전환'과 12개월 합계 1억 5,501만 원을 보였다)
  // 한 건에 실제 남는 돈(부가세를 뺀 뒤)·본전 판매량은 세 경우 표 위에 있다(예전 손익표를 따로 두면 다른 본전이 두 번 나온다)
  const cash = intakeCashflow(plan, coach);
  if (cash) return cash.decorate(cashflowMarkdown(cash.flow));
  // 새로 시작하는 사업에서 처리량(최대치)만 있으면 판매량을 모르는 것과 같다 — 최대치를 매달 판다고 12개월 표를 만들지 않는다
  const capacityOnly = cashflowScenariosEnabled() && intake?.mode !== "operating" && scenario.volumeSource === "capacity";
  if (!scenario.volume || capacityOnly) {
    /*
     * 판매량을 아직 모르면 12개월 표는 만들지 않는다(추정치 금지). 다만 건당 이익과 손익분기점은 가격·변동비·고정비만으로
     * 계산되니 넣는다 — 예전엔 판매량 하나가 없다고 재무 숫자가 통째로 빠져, 계획서에 표·숫자가 거의 없었다.
     */
    const partial = calculateFinancials({ unitPrice: scenario.unitPrice, unitVariableCost: scenario.unitVariableCost, monthlyFixedCost: scenario.monthlyFixedCost, monthlyGrowthPct: 0 });
    if (!partial.unit) return undefined;
    const goal = partial.breakEven ? ` 한 달에 ${partial.breakEven.units.toLocaleString("ko-KR")}건 이상 팔면 고정비를 넘어 이익이 나요. 이 숫자를 첫 판매 목표로 삼아 보세요.` : "";
    return `${financialsToMarkdown(partial)}\n\n판매량을 아직 정하지 않아 12개월 손익표는 넣지 않았어요.${goal}`;
  }
  const result = calculateFinancials({ unitPrice: scenario.unitPrice, unitVariableCost: scenario.unitVariableCost, monthlyFixedCost: scenario.monthlyFixedCost, startingVolume: scenario.volume, monthlyGrowthPct: 0 });
  const table = financialsToMarkdown(result, { growthLabel: null, growthPct: 0 });
  // 판매량의 출처(실적 기준인지, 처리량 최대치인지)를 표 아래에 그대로 밝힌다.
  return scenario.notes.length ? `${table}\n\n판매량 기준: ${scenario.notes.join(" / ")}` : table;
}

/** 돈 장 계산(세 경우의 통장 흐름) — 계산할 수 없으면 null. decorate는 표의 '대표님이 정한 값'과 운영 중인 사업의 판매량 기준 줄을 고친다 */
function intakeCashflow(plan: Pick<ServerPlan, "planType" | "answers">, coach: CoachState): { flow: CashflowScenarios; decorate: (markdown: string) => string } | null {
  const intake = readIntake(plan.answers);
  const scenario = intake ? intakeScenarioInputs(coach, intake) : null;
  if (!intake || !scenario || "missing" in scenario || implausibleMoneyFromFields(coach.fields).length || !cashflowScenariosEnabled()) return null;
  const flow = cashflowFromFields(coach.fields, intakeCashflowMoney(intake, scenario));
  if (!flow) return null;
  // 표의 '대표님이 정한 값'은 직접 답한 값일 때만 맞다 — AI 초안으로 채운 값이면 그렇게 적는다
  const drafted = (key: string) => coach.fields.find(field => field.key === key)?.basis === "proposal";
  return {
    flow,
    decorate: markdown => {
      const table = markdown.split("\n").map(row => /^\| 판매가 \|/.test(row) && drafted("price") || /^\| 한 [^|]+당 비용 \|/.test(row) && drafted("unitCost") ? row.replace("대표님이 정한 값", "AI 초안 값(확인 필요)") : row).join("\n");
      // 운영 중인 사업은 '지금 실적'이 어디서 왔는지(실적 매출 ÷ 기간 ÷ 가격)를 표 아래에 그대로 밝힌다
      return flow.operating && scenario.notes.length ? `${table}\n\n판매량 기준: ${scenario.notes.join(" / ")}` : table;
    },
  };
}

/**
 * 장마다 시스템이 본문 끝에 붙이는 계산 블록 — 생성 경로는 이것을 쓴다.
 * 실행 요약이 있는 계획서는 돈 장 묶음(남는 돈 · 경우 · 12개월 통장)을 돈 장에, 지켜야 할 선 묶음(중단선 · 초기 지출 한도 · 자리 · 버티는 기간)을 실행 요약 끝에 붙인다.
 * 두 묶음을 합치면 intakeFinancialTable(돈 장 한 곳에 모두)과 같은 내용이다(규칙 시험 rule-plan-length-budget).
 * 왜(2026-12-13 망원동 카페 전체 점검): 돈 장에 계산 블록만 4,319자가 붙어 장 하나 한도 3,000자를 넘었다(장 6,148자).
 */
export function intakeSectionBlocks(plan: Pick<ServerPlan, "planType" | "answers">, coach: CoachState, key: string): { financialsMarkdown?: string; decisionsMarkdown?: string; decisionsIn?: string } {
  const owner = financialTableOwner(plan.planType), decision = decisionBlockOwner(plan.planType);
  if (key !== owner && key !== decision) return {};
  const cash = decision ? intakeCashflow(plan, coach) : null;
  if (!cash) return key === owner ? { financialsMarkdown: intakeFinancialTable(plan, coach, key) } : {};
  const parts = cashflowMarkdownParts(cash.flow);
  if (key === owner) return { financialsMarkdown: cash.decorate(parts.money), ...(parts.decisions ? { decisionsIn: decision! } : {}) };
  return parts.decisions ? { decisionsMarkdown: parts.decisions } : {};
}

/* 섹션을 최대 4개씩 동시에 저장하므로 충돌이 늘어난다(section-workflow.ts) */
const COMMIT_ATTEMPTS = 8;

/** 문서 설계도 — 저장하지 않고 워크플로에 돌려준다(워크플로가 단계 결과로 보관) */
export async function generatePlanOutline(job: PlanOutlineJob): Promise<{ ok: boolean; outline?: string }> {
  const state = await loadPlanState(job.ownerHash);
  const plan = state.plans.find((item) => item.id === job.planId);
  if (!plan) return { ok: false };
  const coach = readCoach(plan.answers);
  const config = coach ? resolvePlanWritingLLMConfig(job.ownerHash) : resolveLLMConfig(job.ownerHash, "anthropic");
  if (!config) return { ok: false };
  const context = coach ? coachContext(coach, planFinancialReference(coach, plan.answers)) : JSON.stringify(state.business ?? {});
  const outline = await buildSectionOutline(config, { planTitle: plan.title, planType: plan.planType, context, keys: job.sections.map(s => `${s.chapterId}/${s.sectionId}`) });
  return outline ? { ok: true, outline } : { ok: false };
}

export async function generateAndSaveSection(job: PlanSectionJob): Promise<{ ok: boolean; skipped?: string }> {
  const state = await loadPlanState(job.ownerHash);
  const plan = state.plans.find((item) => item.id === job.planId);
  if (!plan) return { ok: false, skipped: "PLAN_NOT_FOUND" };

  const chapter = PLAN_BLUEPRINT.find((item) => item.id === job.chapterId);
  const section = chapter?.sections.find((item) => item.id === job.sectionId);
  if (!chapter || !section) return { ok: false, skipped: "SECTION_UNKNOWN" };

  const key = `${chapter.id}/${section.id}`;
  const existing = plan.sections[key];
  if (existing?.edited || existing?.locked) return { ok: true, skipped: "USER_EDITED" };
  const initialCoach = readCoach(plan.answers);
  if (!initialCoach && existing?.markdown) return { ok: true, skipped: "ALREADY_GENERATED" };
  if (initialCoach && !chaptersForType(plan.planType).some(c => c.id === job.chapterId && c.sections.some(s => s.id === job.sectionId))) throw new Error("SECTION_OUT_OF_SCOPE");
  const revision = initialCoach ? coachDocumentRevision(initialCoach) : undefined;
  if (existing && revision != null && existing.coachRevision === revision) return { ok: true, skipped: "ALREADY_GENERATED" };
  // 이미 쓴 항목은 AI로 다시 쓰지 않는다(2026-11-30). 결제 전에 써 본 첫 항목을 결제 뒤 첫 작성에서 맞춰 쓰는 것만 예외다(first-paid-run.ts)
  if (existing?.markdown && revision != null && !rewriteAllowed(plan.answers.__coach_generation, revision)) return { ok: true, skipped: "REWRITE_CLOSED" };

  const answers = plan.answers[key];
  if (!answers || Object.keys(answers).length === 0) return { ok: true, skipped: "NO_ANSWERS" };

  // 재무 표는 한 섹션에만 싣고 나머지에는 요약만 넘긴다(문서에 같은 표가 반복되지 않도록)
  const FINANCIAL_SECTIONS = new Set([
    "financials/revenue",
    "financials/expenses",
    "financials/financing",
    "financials/staffing",
    "financials/assets",
    "market/products",
    "summary/executive",
  ]);
  let financialsMarkdown: string | undefined;
  let financialsReference: string | undefined;
  let decisionsMarkdown: string | undefined;
  let decisionsIn: string | undefined;
  if (!initialCoach && FINANCIAL_SECTIONS.has(key)) {
    const { inputs, growthLabel, staffIncluded } = collectFinancialInputs(plan.answers);
    const result = calculateFinancials(inputs);
    if (result.unit || result.monthly.length) {
      if (key === financialTableOwner(plan.planType)) {
        financialsMarkdown = financialsToMarkdown(result, {
          growthLabel,
          growthPct: inputs.monthlyGrowthPct,
          staffIncluded,
          monthlyCapacity: inputs.monthlyCapacity,
        });
        if (needsMultiYear(plan.planType)) {
          const years = yearsToMarkdown(projectYears(inputs), { growthPct: inputs.monthlyGrowthPct, monthlyCapacity: inputs.monthlyCapacity });
          if (years) financialsMarkdown = `${financialsMarkdown}\n\n${years}`;
        }
      } else {
        financialsReference = financialsToReference(result);
      }
    }
  } else if (initialCoach) {
    ({ financialsMarkdown, decisionsMarkdown, decisionsIn } = intakeSectionBlocks(plan, initialCoach, key));
  }

  const all = findConsistencyIssues(plan.answers, state.business);
  const relevant = key === "summary/executive" ? all : issuesForSection(all, key);
  let conflicts = relevant.length ? relevant.map(({ title, detail }) => ({ title, detail })) : undefined;

  // AI 사업 분석 맥락 — 일반 생성 경로(app/api/plan/generate)와 같은 규칙
  let context: SectionBusinessContext | undefined;
  if (plan.answers[ANALYSIS_KEY]) {
    const ctx = buildPlanBusinessContext({ business: state.business, answers: plan.answers });
    context = contextForSection(key, ctx);
    if (ctx.conflicts.length) conflicts = [...(conflicts ?? []), ...ctx.conflicts];
  }

  // 앞 섹션 요약 — 뒤 섹션이 앞 내용을 이어받게 한다
  const priorSections = Object.entries(plan.sections)
    .filter(([sectionKey, value]) => sectionKey !== key && (!initialCoach || value.coachRevision === revision))
    .map(([, value]) => value.markdown);
  /*
   * 실행 장·실행 요약은 앞 장 전체를 보고 확인할 일·위험을 모아야 한다(2026-10-11: 4,000자로 잘려 9번째 장이 앞 3장만 봤다).
   * 다른 장은 겹침을 막는 정도면 되므로 예전처럼 짧게.
   */
  const priorLimit = key === "summary/roadmap" || key === "summary/executive" ? 16_000 : 4_000;
  const priorSummary = priorSections.join("\n\n").slice(0, priorLimit) || undefined;
  const operatingContext = documentOperatingContext(plan.answers);

  // 공식 시장 근거 — 일반 생성 경로(app/api/plan/generate)와 같은 규칙으로 같은 섹션에만
  const evidence = sectionUsesEvidence(key)
    ? toPromptEvidence(evidenceForSection(key, await loadPlanEvidence(job.planId, job.ownerHash)))
    : [];

  const coach = readCoach(plan.answers);
  const config = coach ? resolvePlanWritingLLMConfig(job.ownerHash) : resolveLLMConfig(job.ownerHash, "anthropic");
  const { markdown: written, source } = await generateSection(config, {
    chapter,
    section,
    answers,
    // 장마다 고르는 철학자의 말 후보 순서(같은 계획서는 같은 후보, 장끼리 겹치지 않음 — philosophy-quotes.ts)
    planId: plan.id,
    planTitle: plan.title,
    planType: plan.planType,
    business: coach?.business ?? state.business,
    coachContext: coach ? coachContext(coach, planFinancialReference(coach, plan.answers)) : undefined,
    intakeContext: confirmedIntakeContext(plan.answers) || undefined,
    priorSummary,
    priorSections,
    operatingContext,
    financialsMarkdown,
    financialsReference,
    decisionsMarkdown,
    decisionsIn,
    conflicts,
    evidence: evidence.length ? evidence : undefined,
    context,
    outline: job.outline,
  });

  /*
   * 실패했으면 저장하지 않고 던진다 — 워크플로가 다시 시도하고,
   * 끝내 안 되면 그 섹션만 실패로 남는다. 표를 본문인 척 저장하지 않는다.
   */
  if (source === "failed" || (coach && source !== "ai") || !written.trim()) throw new Error("SECTION_GENERATION_FAILED");
  // 지시문의 표시 낱말 '추가 정의 필요'가 본문에 그대로 나오면 읽는 사람은 뜻을 모른다 — 쉬운 말로 바꿔 저장한다
  // shortcut: 저장할 때만 바꾼다(지시문의 낱말은 그대로), 대화로 고친 글에도 보이면 그 저장 길에도 넣는다
  const markdown = written.replace(/추가 정의가 필요합니다/g, "확인이 필요합니다").replace(/추가 정의 필요/g, "확인 필요");

  let html = "";
  try {
    html = await renderPlanMarkdown(markdown);
  } catch {
    if (coach) throw new Error("SECTION_RENDER_FAILED");
    html = markdown.replace(/\n/g, "<br>");
  }

  // Retry only the commit, not the paid model call, when another tab or a sibling section saves meanwhile.
  for (let attempt = 0; attempt < COMMIT_ATTEMPTS; attempt++) {
    const fresh = await loadPlanState(job.ownerHash);
    const target = fresh.plans.find((item) => item.id === job.planId);
    if (!target) return { ok: false, skipped: "PLAN_NOT_FOUND" };
    const current = target.sections[key];
    const targetCoach = readCoach(target.answers);
    if (documentOperatingContext(target.answers) !== operatingContext) throw new Error("BUSINESS_CONTEXT_CHANGED");
    if (target.planType !== plan.planType || (targetCoach ? coachDocumentRevision(targetCoach) : undefined) !== revision) throw new Error("BUSINESS_CONTEXT_CHANGED");
    if (current?.edited || current?.locked) return { ok: true, skipped: "USER_EDITED" };
    if (current?.markdown && (!coach || current.coachRevision === coachDocumentRevision(coach))) return { ok: true, skipped: "ALREADY_GENERATED" };

    const updatedAt = target.updatedAt;
    const generatedAt = new Date(Math.max(Date.now(), Date.parse(updatedAt) + 1 || 0, Date.parse(current?.generatedAt ?? "") + 1 || 0)).toISOString();
    target.sections[key] = {
      markdown,
      html,
      generatedAt,
      ...(coach ? { coachRevision: coachDocumentRevision(coach) } : {}),
      ...(current ? { previous: { markdown: current.markdown, html: current.html } } : {}),
    };
    target.updatedAt = generatedAt;
    try {
      await savePlanState(job.ownerHash, fresh, { planId: target.id, coachRevision: targetCoach?.revision ?? 0, planUpdatedAt: updatedAt });
    } catch (error) {
      if (error instanceof Error && error.message === "PLAN_VERSION_CONFLICT" && attempt < COMMIT_ATTEMPTS - 1) { await new Promise(resolve => setTimeout(resolve, 50 + Math.random() * 250)); continue; }
      throw error;
    }
    return { ok: true };
  }
  throw new Error("PLAN_VERSION_CONFLICT");
}

/* 내부 작업 요청 — Workflow 가 서명해서 보낸다 */
const ownerId = z.string().min(1).max(128);
const planIdSchema = z.string().min(1).max(60);
const token = z.string().min(1).max(256);
const serviceRequestSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("intake"), job: z.object({ ownerHash: ownerId, planId: planIdSchema, jobId: z.string().uuid() }).strict() }).strict(),
  z.object({ operation: z.literal("generateSection"), job: z.object({ ownerHash: ownerId, planId: planIdSchema, chapterId: z.string().min(1).max(128), sectionId: z.string().min(1).max(128), outline: z.string().max(OUTLINE_MAX_CHARS).optional() }).strict() }).strict(),
  z.object({ operation: z.literal("planOutline"), job: z.object({ ownerHash: ownerId, planId: planIdSchema, sections: z.array(z.object({ chapterId: z.string().min(1).max(128), sectionId: z.string().min(1).max(128) }).strict()).min(1).max(40) }).strict() }).strict(),
  z.object({ operation: z.literal("completeCoach"), job: z.object({ ownerHash: ownerId, planId: planIdSchema, token, operation: z.literal("coach").optional() }).strict() }).strict(),
  z.object({ operation: z.literal("completeDeck"), job: z.object({ ownerHash: ownerId, planId: planIdSchema, token, operation: z.literal("deck").optional() }).strict() }).strict(),
  z.object({ operation: z.literal("completeProposalUpdate"), job: proposalBackgroundJobSchema }).strict(),
  z.object({ operation: z.literal("artifactChunk"), job: z.object({ operation: z.literal("artifact_update"), ownerHash: ownerId, planId: planIdSchema, jobId: z.string().uuid(), index: z.number().int().min(0).max(79), attempt: z.number().int().min(0).max(2) }).strict() }).strict(),
  z.object({ operation: z.literal("sweepLeadNotifications"), job: z.object({}).strict() }).strict(),
]);

export async function handlePlanSectionServiceRequest(request: Request, env: { SUPABASE_SERVICE_ROLE_KEY?: string }) {
  const pathname = new URL(request.url).pathname;
  if (pathname !== PLAN_SECTION_INTERNAL_PATH && pathname !== PLAN_SECTION_API_PATH) return null;
  const betaBlocked = betaApiBoundary(request, process.env.INTAKE_BETA_SAFETY);
  if (betaBlocked) return betaBlocked;
  if (request.method !== "POST") return new Response(null, { status: 405 });
  const timestamp = request.headers.get("x-plan-timestamp") ?? "";
  const signature = request.headers.get("x-plan-signature") ?? "";
  const timestampNumber = Number(timestamp);
  const body = await request.text();
  const recent = /^\d+$/.test(timestamp) && Number.isFinite(timestampNumber) && Math.abs(Date.now() - timestampNumber) <= 60_000;
  const secret = env.SUPABASE_SERVICE_ROLE_KEY;
  const valid = !!secret && recent && await verifyBody(secret, timestamp, body, signature);
  if (!valid) return Response.json({ error: "NOT_FOUND" }, { status: 404 });
  let raw: unknown;
  try { raw = JSON.parse(body); } catch { return Response.json({ error: "INVALID_REQUEST" }, { status: 400 }); }
  const parsed = serviceRequestSchema.safeParse(raw);
  if (!parsed.success) return Response.json({ error: "INVALID_REQUEST" }, { status: 400 });
  const input = parsed.data;
  if (process.env.INTAKE_BETA_SAFETY === "1" && input.operation !== "intake" && input.operation !== "sweepLeadNotifications") return Response.json({ error: "BETA_SCOPE_RESTRICTED" }, { status: 403 });
  // 이 작업에서 부르는 AI 호출 기록에 사업(계획서)을 붙인다 — 사업별 비용 집계(lib/llm/usage-context.ts)
  const owner = input.job as { planId?: string; ownerHash?: string };
  return await withUsageContext({ planId: owner.planId, ownerHash: owner.ownerHash }, () => runServiceOperation(input));
}

async function runServiceOperation(input: z.infer<typeof serviceRequestSchema>) {
  try {
    switch (input.operation) {
      case "intake": return Response.json({ result: await runIntakeJobWithBudget(input.job) });
      case "generateSection": return Response.json({ result: await generateAndSaveSection(input.job) });
      case "planOutline": return Response.json({ result: await generatePlanOutline(input.job) });
      case "completeCoach": return Response.json({ result: await generateAndSaveCoach(input.job) });
      case "completeDeck": return Response.json({ result: await generateAndSaveDeck(input.job) });
      case "completeProposalUpdate": return Response.json({ result: await executeProposalUpdate(input.job) });
      case "sweepLeadNotifications": {
        // 같은 5분 예약 실행에서 주간 리포트도 몇 곳씩 보낸다 — 리포트가 실패해도 문의 알림 재시도는 그대로
        // 하나가 실패해도 나머지는 이번 회차에 돈다. 실패는 이름과 함께 남긴다(예전엔 사유 없이 버려 아무도 몰랐다).
        const step = <T,>(name: string, run: () => Promise<T>) => run().catch((error: unknown) => {
          console.error("[sweep] failed", JSON.stringify({ step: name, message: error instanceof Error ? error.message.slice(0, 160) : String(error).slice(0, 160), code: (error as { code?: string } | null)?.code ?? null }));
          return { error: `${name.toUpperCase()}_FAILED` };
        });
        const leads = await step("lead_notifications", sweepDueLeadNotifications);
        const weekly = await step("weekly_report", runWeeklyReportsNow);
        // 세금 신고 마감 문자 — 마감 7일·1일 전 9시 이후에만 일한다(그 밖에는 바로 돌아온다)
        const tax = await step("tax_reminder", runTaxRemindersNow);
        // 진행 단계 안내 — 번호를 등록하고 켜 둔 계정에, 넘어간 단계만, 아침 8시 ~ 밤 9시에
        const journey = await step("journey_alerts", runJourneyAlertsNow);
        // 도메인 자동 등록(.com) 진행 상태 확인 — 끝나면 등록 완료·연결·알림까지
        const domains = await step("domain_registrar", () => pollAutoRegistrations());
        // 승인 응답을 놓쳐 '확인 중'에 멈춘 카드 결제 다시 맞추기
        const payments = await step("payment_sweep", () => sweepConfirmingOrders());
        // 보관 기간이 지난 홈페이지 문의 지우기(개인정보 안내문의 보유 기간)
        const purged = await step("lead_purge", purgeExpiredLeadsNow);
        // 보관 기간이 지난 네이버 톡톡 문의 지우기(홈페이지 문의와 같은 기간) — 스위치(CS_TALKTALK_ENABLED)와 상관없이 돈다: 꺼도 이미 모은 것은 기한대로 지운다. 표가 아직 없으면 { deleted: 0, reason: "no_table" }(lib/cs-talktalk/retention.ts)
        const talkPurged = await step("talk_purge", purgeExpiredTalkThreadsNow);
        // 카카오톡 채널 문의도 같은 기간 — 스위치(CS_KAKAO_ENABLED)와 상관없이(lib/cs-kakao/retention.ts)
        const kakaoPurged = await step("kakao_purge", purgeExpiredKakaoThreadsNow);
        // 손님 작업 실패 알림 — 크레딧 소진 · 키 오류는 바로, 그 밖은 매시 정각에 묶어서(lib/ops/failure-alerts)
        const failures = await step("failure_alerts", runFailureAlertsNow);
        // 실패 알림 결과는 따로 한 줄 — 예약 실행 결과 로그는 앞 200자만 남아 이 값이 잘려, 알림을 보냈는지(0통 · N통 · 건너뜀) 운영 로그로 볼 수 없었다(2026-12-01)
        console.info("[failure-alerts]", JSON.stringify(failures));
        // 서버 작업 알림 중 미뤄 둔 것('직접 하실 일' 메일 3분 기다림 · 밤 · 다시 보내기) — lib/agent/remote/notices.ts
        const workNotices = await step("work_notices", flushWorkNoticesNow);
        // 아침 챙김 — 한국 시간 8시대에 계정마다 하루 한 번 '오늘 챙길 일'을 대화에 남긴다(AI 를 부르지 않는다). TALK_MORNING_BRIEF_ENABLED 가 꺼져 있으면 저장소도 부르지 않고 { off: true }(lib/brief/server.ts). 메일은 바로 아래 예약 작업 걸음이 보낸다
        const brief = await step("morning_brief", () => sweepMorningBriefNow());
        // 예약 작업(자율 채팅) — TALK_SCHEDULE_ENABLED 가 꺼져 있으면 저장소도 부르지 않고 { off: true } (lib/schedule/server.ts)
        const talkSchedules = await step("talk_schedules", () => sweepTalkSchedules());
        // 기다렸다 깨어나 잇기 — TALK_WAIT_ENABLED 가 꺼져 있으면 저장소도 만들지 않고 { off: true }, 결과 줄에도 칸이 생기지 않는다(lib/wait/server.ts · wire.ts)
        const waits = await step("talk_waits", () => sweepTalkWaits());
        // 인스타그램에 대신 올리기 — 때가 된 예약 글을 올리고 연결 열쇠를 새로 고친다. INSTAGRAM_PUBLISH_ENABLED 가 꺼져 있으면 저장소도 부르지 않고 { off: true }(lib/instagram/service.ts)
        const instagram = await step("instagram_publish", () => sweepInstagram(instagramDeps));
        // 브라우저 제어 길(주 길) — 때가 된 예약 글로 서버 브라우저를 띄우고, 올리는 중인 글이 끝났는지 본다. INSTAGRAM_BROWSER_POST_ENABLED 가 꺼져 있으면 { off: true }(lib/instagram/browser.ts)
        const instagramBrowser = await step("instagram_browser", () => sweepBrowserPosts(browserDeps));
        // 보관 기간이 지난 줄 지우기(lib/retention/rules.ts 표) — 하루 한 번 KST 4시, 스위치 RETENTION_PURGE_ENABLED 가 꺼져 있으면 { off: true }
        const retention = await step("retention_purge", () => runRetentionPurgeNow());
        const result = withWaitSweep({ ok: true, ...leads, weekly, tax, journey, domains, purged, payments, failures, workNotices, talkSchedules, retention }, waits);
        // 인스타그램 칸은 켜져 있을 때만 결과 줄에 생긴다(꺼져 있으면 결과 줄은 예전 그대로)
        if (!("off" in instagram && instagram.off === true)) Object.assign(result, { instagram });
        if (!("off" in instagramBrowser && instagramBrowser.off === true)) Object.assign(result, { instagramBrowser });
        // 아침 챙김 칸은 일했거나 실패했을 때만 결과 줄에 생긴다(꺼짐 · 8시대가 아님이면 결과 줄은 예전 그대로)
        if (briefShows(brief)) Object.assign(result, { morningBrief: brief });
        // 톡톡 칸은 지운 것이 있거나 실패했을 때만 결과 줄에 생긴다(지운 것 없음 · 표가 아직 없음이면 결과 줄은 예전 그대로)
        if ("error" in talkPurged || talkPurged.deleted > 0 || (talkPurged.reason !== undefined && talkPurged.reason !== "no_table")) Object.assign(result, { talkPurged });
        if ("error" in kakaoPurged || kakaoPurged.deleted > 0 || (kakaoPurged.reason !== undefined && kakaoPurged.reason !== "no_table")) Object.assign(result, { kakaoPurged });
        // 실패·마이그레이션 필요 사유가 있으면 전체 결과를 남긴다(예약 실행 로그는 앞 200자만 남겨 뒤쪽 결과가 잘렸다)
        if (/_FAILED|query_failed|migration_required|delete_failed/.test(JSON.stringify(result))) console.warn("[sweep] attention", JSON.stringify(result).slice(0, 2000));
        return Response.json({ result });
      }
      case "artifactChunk": return Response.json({ result: await executeArtifactChunk(input.job.ownerHash, input.job.planId, input.job.jobId, input.job.index, input.job.attempt) });
    }
  } catch (error) {
    // 실패 이름을 남긴다(본문·개인정보 없이). 예전엔 버려서 로그에 "500"만 보였다.
    console.error("[plan-service] failed", JSON.stringify({ operation: input.operation, error: error instanceof Error ? error.message.slice(0, 120) : "UNKNOWN" }));
    if (input.operation !== "sweepLeadNotifications") await recordServiceFailure("plan", input.operation);
    return Response.json({ error: "PLAN_SECTION_FAILED" }, { status: 500 });
  }
}
