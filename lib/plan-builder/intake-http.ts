import { after } from "next/server";
import { withUsageContext } from "../llm/usage-context";
import { createHash } from "node:crypto";
import { readBoundedJson, RequestBodyError } from "../http/bounded-json";
import { getCloudflareContext } from "@opennextjs/cloudflare";
import { requireGuestIdentity } from "../api-auth";
import { authConfigured } from "../account-auth";
import { guestIntakeOpen, intakeLoginGate } from "./intake-login";
import { GUEST_AI_LIMIT_CODE, guestAiLimitBody, intakeJobUnits, spendGuestAiUnits } from "./guest-ai-budget";
import { enforceRateLimit } from "../rate-limit";
import { resolvePlanningLLMConfig } from "../llm/config";
import { intakeBetaSafetyRequired } from "../llm/intake-policy";
import { serverPersistenceMode } from "../persistence";
import { readCoach } from "./coach";
import { loadPlanState } from "./plan-server-store";
import { createIntake, IntakeError, intakeSnapshot, readIntake, intakeJobClock } from "./intake-core";
import { expireStaleIntakeJob, intakeCommandSchema, saveIntakeCommand, updateIntakeJob } from "./intake-service";
import { runIntakeJobWithBudget } from "./intake-execution.server";
import { intakeFeatureEnabled, type IntakeCommand, type IntakeJobRequest, type IntakePayload } from "./intake-types";
import { PLAN_FREE_AI_CAP_MESSAGE, planLifetimeFreeAiCapReached } from "../llm/plan-cost-cap";
import { ksicPath, searchKsic, sectorForKsic } from "./ksic";
import { intakeJobExpired } from "./intake-timing";
import { classifyEditRequest, EDIT_DAILY_LIMIT } from "./intake-edit-filter";
import { narrationFacts } from "./work-narration-facts";
import { resolvePlanAccess } from "./access";

// 진행 중인 AI 작업이 있으면 서버 시각 기준 경과 시간을 함께 보낸다. 화면은 이 값으로 게이지를 이어 그린다.
// 기본 질문을 다 마쳤으면 사업 방향 정리 대기 문구에 쓸 사실(코드 계산, AI 0회)도 붙인다 — 못 만들면 문구에서 빠질 뿐 응답은 그대로다.
function withNarration(plan: NonNullable<IntakePayload["plan"]>) {
  if (!plan.coreComplete) return null;
  try { return narrationFacts(plan.coach, plan.intake); } catch { return null; }
}
const json = (body: Partial<IntakePayload>, status = 200) => Response.json({ flowVersion: 2, enabled: intakeFeatureEnabled(), ...body, ...(body.plan ? { plan: { ...body.plan, jobClock: intakeJobClock(body.plan.intake.job, Date.now()), narration: withNarration(body.plan) } } : {}) }, { status, headers: { "Cache-Control": "private, no-store" } });
const ownerScope = (hash: string) => createHash("sha256").update(`intake-draft:${hash}`).digest("hex").slice(0, 32);
async function workflowBinding() { try { return (await getCloudflareContext({ async: true })).env.PLAN_SECTIONS_WORKFLOW ?? null; } catch { return null; } }

async function currentSnapshot(ownerHash: string, planId?: string | null) {
  const state = await loadPlanState(ownerHash);
  const plan = planId ? state.plans.find(item => item.id === planId) : state.plans.filter(item => readCoach(item.answers)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  const coach = plan && readCoach(plan.answers);
  if (!plan || !coach) return null;
  const intake = readIntake(plan.answers) ?? createIntake(coach, coach.stage === "operating" ? "operating" : coach.stage === "exploring" ? "exploring" : "startup", plan.updatedAt);
  if (intake.job && intakeJobExpired(intake.job, Date.now())) {
    const recovered = await expireStaleIntakeJob({ ownerHash, planId: plan.id, jobId: intake.job.id });
    if (recovered) return intakeSnapshot(recovered.plan, recovered.coach, recovered.intake);
  }
  return intakeSnapshot(plan, coach, intake);
}

/** 사업 기획 대화와 같은 로그인 규칙 — 대화 보조(첫 설명 의견·답변 추천)도 이것을 따른다 */
export function intakeLoginRequired(userId: string | null) {
  return loginRequired(userId);
}

function loginRequired(userId: string | null) {
  return intakeLoginGate({ authConfigured: authConfigured(), guestAllowed: guestIntakeOpen(), userId });
}

/**
 * 손님 AI 하루 한도(guest-ai-budget.ts)에서 단위를 쓴다 — AI를 부르기 바로 앞에서만 부른다. false 면 AI를 부르지 않는다.
 * 로그인한 사람 · 로그인 서버가 없는 곳은 세지 않고 true.
 */
export async function chargeGuestAi(identity: { userId: string | null; hash: string }, units: number, work: string) {
  const spent = await spendGuestAiUnits({ userId: identity.userId, guestHash: identity.hash, units, loginAvailable: authConfigured() });
  if (!spent.ok) console.info("[guest-ai-budget]", JSON.stringify({ event: "limit", limit: spent.limit, work, units }));
  return spent.ok;
}

export async function intakeGet(request: Request) {
  if (!intakeFeatureEnabled()) return json({ plan: null, code: "disabled", message: "새 사업 기획은 아직 공개 전이에요" }, 404);
  try {
    const identity = await requireGuestIdentity();
    const url = new URL(request.url);
    const search = url.searchParams.get("ksic");
    if (search !== null) {
      // 업종 이름 검색: 규칙 기반, 저장 없음, AI 0회. 6개까지.
      const candidates = searchKsic(search.slice(0, 80), { limit: 6, minLevel: 5 }).map(match => ({ code: match.entry.code, name: match.entry.name, path: ksicPath(match.entry.code), sector: sectorForKsic(match.entry.code) ?? "general" as const }));
      return json({ plan: null, ksicCandidates: candidates, authenticated: !!identity.userId, ownerScope: ownerScope(identity.hash) });
    }
    // 로그인 전에는 사업을 보여 주지 않는다. 이 브라우저에서 작성하던 사업은 로그인할 때 계정으로 옮겨진다.
    if (loginRequired(identity.userId)) return json({ plan: null, loginRequired: true, authenticated: false, ownerScope: ownerScope(identity.hash) });
    const plan = await currentSnapshot(identity.hash, url.searchParams.get("planId"));
    return json({ plan, authenticated: !!identity.userId, ownerScope: ownerScope(identity.hash) });
  } catch { return json({ code: "load_failed", message: "저장된 대화를 불러오지 못했어요. 새로 시작하지 말고 다시 불러와 주세요" }, 503); }
}

export async function dispatchIntakeJob(request: IntakeJobRequest) {
  const workflow = await workflowBinding();
  if (workflow && serverPersistenceMode() === "supabase") {
    const runId = `intake-${request.jobId}`;
    try { await workflow.create({ id: runId, params: { operation: "intake", ...request } }); }
    catch {
      try { await (await workflow.get(runId)).status(); }
      catch { return; }
    }
    await updateIntakeJob(request, (_plan, _coach, _intake, job) => { job.dispatched = true; }).catch(() => undefined);
  } else {
    // Local requests finish after persistence. No durable background promise is made here.
    after(async () => { await runIntakeJobWithBudget(request).catch(() => undefined); });
  }
}

export async function intakePost(request: Request, prepare: (request: Request) => Promise<Response>) {
  if (!intakeFeatureEnabled()) return json({ plan: null, code: "disabled", message: "새 사업 기획은 아직 공개 전이에요" }, 404);
  /*
   * 요청 수 확인과 누구인지 확인(로그인 · 손님)은 서로를 기다릴 필요가 없다 — 같이 시작한다(2026-11-30: 저장 한 번에 DB 를 차례로 7번쯤 오가 2.7초 넘게 걸렸다).
   * 누구인지 확인이 실패해도 여기서 터지지 않게 잡아 두고, 아래 try 안에서 예전처럼 다룬다.
   */
  const identityRun = requireGuestIdentity();
  identityRun.catch(() => undefined);
  const limited = await enforceRateLimit("business-intake-save", request, { limit: 120, windowMs: 600_000 });
  if (limited) return json({ code: "rate_limited", message: "입력은 그대로 두고 잠시 후 저장해 주세요" }, 429);
  let body: unknown;
  try { body = await readBoundedJson(request, 48 * 1024); }
  catch (error) { return json({ code: error instanceof RequestBodyError ? error.code : "invalid_command", message: "입력 내용을 읽지 못했어요. 긴 메모는 나눠서 저장해 주세요" }, error instanceof RequestBodyError ? error.status : 400); }
  const parsed = intakeCommandSchema.safeParse(body);
  if (!parsed.success) return json({ code: "invalid_command", message: "입력 내용을 다시 확인해 주세요" }, 400);
  const command: IntakeCommand = parsed.data;
  try {
    const identity = await identityRun;
    const scope = ownerScope(identity.hash);
    if (loginRequired(identity.userId)) return json({ code: "login_required", login: true, loginRequired: true, authenticated: false, ownerScope: scope, message: "로그인하면 사업 기획을 시작할 수 있어요. 입력한 내용은 이 화면에 그대로 있어요" }, 401);
    if (request.headers.has("x-business-intake-owner") && request.headers.get("x-business-intake-owner") !== scope) return json({ code: "owner_changed", message: "로그인 계정이 바뀌었어요. 임시 입력은 보관하고 현재 계정을 다시 확인해 주세요", ownerScope: scope }, 409);
    if (command.action === "prepare") {
      if (intakeBetaSafetyRequired()) return json({ code: "beta_scope_restricted", message: "한정 베타에서는 사업안 저장까지 이용할 수 있어요." }, 403);
      const forwarded = new Request(request.url, { method: "POST", headers: request.headers, body: JSON.stringify({ action: "prepare", planId: command.planId, revision: command.revision, requestId: command.requestId }) });
      const result = await prepare(forwarded);
      const payload = await result.json();
      return json({ plan: await currentSnapshot(identity.hash, command.planId), authenticated: !!identity.userId, ownerScope: scope,
        message: payload.message, code: payload.code, login: payload.login, started: payload.started, paid: payload.paid }, result.status);
    }
    // 계획서 채팅 수정: 규칙으로 먼저 거른다. 범위 밖 요청은 AI·AI 한도를 건드리지 않고 정해진 답으로 끝난다.
    const editRoute = command.action === "edit" ? classifyEditRequest(command.message ?? "") : undefined;
    // 말투(style) · 새 사업(new_business)으로 보이는 말은 계획서 뒤에만 정해진 답으로 끝난다 — 계획서 전에는 사업 이야기일 수 있어 AI가 읽는다(intake-service edit)
    const editNeedsAI = editRoute === "in_scope" || editRoute === "style" || editRoute === "new_business";
    const needsAI = ["message", "extract", "extract-pending", "help", "design", "ideas"].includes(command.action) || editNeedsAI;
    if (needsAI && intakeBetaSafetyRequired() && !identity.userId) return json({ code: "login_required", login: true, authenticated: false, ownerScope: scope, message: "AI 생성은 로그인 후 이용할 수 있어요. 입력한 내용은 유지되며 로그인하고 이어갈 수 있어요." }, 401);
    const aiAvailable = needsAI && !!resolvePlanningLLMConfig(identity.hash);
    const aiLimited = needsAI && aiAvailable ? await enforceRateLimit("business-intake-ai", request, { key: identity.hash, limit: 24, windowMs: 600_000 }) : null;
    // 같은 계획서의 수정 요청은 하루 20번까지 — 계정 한도와 별개로, 한 계획서를 끝없이 고치며 AI를 쓰지 않도록.
    const editLimited = editNeedsAI && aiAvailable && !aiLimited ? await enforceRateLimit("business-intake-edit-daily", request, { key: `${identity.hash}:${command.planId ?? ""}`, limit: EDIT_DAILY_LIMIT, windowMs: 86_400_000 }) : null;
    // 사업 1건당 무료 AI 비용 평생 상한(lib/llm/plan-cost-cap.ts — 문구는 내일을 약속하지 않는다). 원문 메모 저장은 AI 없이 계속되고, AI 작업만 멈춘다.
    const capReached = needsAI && aiAvailable && !aiLimited && !editLimited ? await planLifetimeFreeAiCapReached(command.planId) : false;
    if (capReached && command.action !== "message") return json({ code: "ai_limit", message: PLAN_FREE_AI_CAP_MESSAGE }, 429);
    // AI 사용 기록에 사업(계획서)을 붙인다 — 사업별 비용 집계
    // 손님 AI 하루 한도: AI 작업을 만들기 바로 앞에서 센다(saveIntakeCommand 안 — 거절 · 같은 요청 다시 보내기 · AI가 필요 없는 메모는 세지 않는다).
    // 한도에 닿으면 이번 요청은 저장하지 않고(입력은 화면에 남는다) 로그인 필요 응답과 같은 모양으로 돌려준다. 이미 저장된 답은 그대로다.
    const beforeAiJob = (kind: string) => chargeGuestAi(identity, intakeJobUnits(kind), `intake-${kind}`);
    const result = await withUsageContext({ planId: command.planId, ownerHash: identity.hash }, () => saveIntakeCommand(identity.hash, command, { aiAvailable, aiAllowed: !aiLimited && !editLimited && !capReached, editRoute, beforeAiJob, isPaid: async plan => (await resolvePlanAccess(plan.planType, plan.id)).paid }))
      .catch(error => { if (error instanceof IntakeError && error.code === GUEST_AI_LIMIT_CODE) return null; throw error; });
    if (!result) return json(guestAiLimitBody(scope), 401);
    if (result.job) await withUsageContext({ planId: result.plan.id, ownerHash: identity.hash }, () => dispatchIntakeJob({ ownerHash: identity.hash, planId: result.plan.id, jobId: result.job!.id }));
    return json({ plan: result.snapshot, authenticated: !!identity.userId, ownerScope: scope,
      ...(!aiAvailable && command.action === "message" && result.snapshot.intake.notes.some(note => note.status === "failed") ? { message: "원문은 저장했어요. 자동 정리는 나중에 다시 요청하거나 직접 항목에 입력할 수 있어요" } : {}) }, result.job ? 202 : 200);
  } catch (error) {
    if (error instanceof IntakeError) return json({ code: error.code, message: error.message }, error.status);
    const conflict = error instanceof Error && ["PLAN_VERSION_CONFLICT", "PLAN_OWNER_CHANGED"].includes(error.message);
    return json({ code: conflict ? "revision_conflict" : "save_failed", message: conflict ? "계정 또는 사업 정보가 바뀌었어요. 입력은 보관한 뒤 최신 내용과 비교해 주세요" : "저장하지 못했어요. 입력한 내용은 그대로 두고 다시 시도해 주세요" }, conflict ? 409 : 503);
  }
}
