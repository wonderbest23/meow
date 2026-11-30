import { createHash } from "node:crypto";
import { resolveLLMConfig, resolvePlanningLLMConfig } from "../llm/config";
import { coachContext, readCoach } from "./coach";
import { coachDocumentSnapshot } from "./coach-document";
import { chaptersForType } from "./blueprint";
import { buildDeckPlan, type DeckBuildInput } from "./deck-plan";
import { renderDeckPptx } from "./deck-render";
import { pickDeckTheme } from "./deck-themes";
import { DECK_JOB_KEY, readDeckJob, type DeckJob, type DeckJobRequest } from "./deck-job-types";
import { loadPlanState, savePlanState, type ServerPlan, type ServerBusinessProfile } from "./plan-server-store";

/**
 * allowOutdated — 계획서 PPT 내려받기(api/plan/deck · 이 파일의 작업): 아직 안 쓴 항목이 있을 때만 막고, 바꾼 답이 안 들어간 항목 · 직접 고친 항목은 쓴 그대로 쓴다.
 * 결제한 계획서는 AI로 다시 쓰지 않아(2026-11-30) 그런 항목을 맞출 길이 없다 — 막으면 예전 계획서의 PPT를 영영 못 만든다.
 * 운영에서 닫혀 있는 PPT 제안서 편집기(proposal-*) · 결과물 연동은 예전처럼 최신 계획서만 받는다.
 */
export function deckSource(plan: ServerPlan, business: ServerBusinessProfile, options: { allowOutdated?: boolean } = {}): DeckBuildInput {
  const coach = readCoach(plan.answers);
  const snapshot = coachDocumentSnapshot(plan);
  if (snapshot && (snapshot.missing.length || !options.allowOutdated && (snapshot.stale.length || snapshot.manualReview.length))) throw new Error("document_stale");
  const sections = snapshot?.sections ?? chaptersForType(plan.planType).flatMap(chapter => chapter.sections.flatMap(section => {
    const saved = plan.sections[`${chapter.id}/${section.id}`];
    return saved?.markdown ? [{ chapterTitle: chapter.title, sectionTitle: section.title, markdown: saved.markdown }] : [];
  }));
  if (sections.length < 3) throw new Error("not_enough_content");
  const sourceBusiness = snapshot?.business ?? business;
  return { businessName: sourceBusiness.name || plan.title, businessDescription: sourceBusiness.description, planType: plan.planType, sections, allAnswers: Object.fromEntries(Object.entries(plan.answers).filter(([key]) => !key.startsWith("__"))), ...(coach ? { businessContext: coachContext(coach) } : {}) };
}
export function deckFingerprint(source: DeckBuildInput) {
  const details = source.allAnswers["intake/details"], period = source.allAnswers["intake/period"];
  let input = source;
  if (details || period) {
    const allAnswers = { ...source.allAnswers };
    const withoutMessageId = ({ messageId: _messageId, ...value }: Record<string, unknown>) => value;
    if (details) allAnswers["intake/details"] = Object.fromEntries(Object.entries(details).map(([id, value]) => [id,
      value && typeof value === "object" && !Array.isArray(value) ? withoutMessageId(value as Record<string, unknown>) : value]));
    if (period) allAnswers["intake/period"] = withoutMessageId(period);
    input = { ...source, allAnswers };
  }
  return createHash("sha256").update(JSON.stringify(input)).digest("hex");
}
async function patchJob(request: DeckJobRequest, patch: Partial<DeckJob>, queuedOnly = false) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const state = await loadPlanState(request.ownerHash);
    const plan = state.plans.find(p => p.id === request.planId);
    const job = plan && readDeckJob(plan.answers);
    if (!plan || !job || job.token !== request.token || job.status === "complete" || (queuedOnly && job.status !== "queued")) throw new Error("deck_superseded");
    const previousUpdatedAt = plan.updatedAt;
    plan.answers[DECK_JOB_KEY] = { ...job, ...patch, updatedAt: new Date().toISOString() };
    plan.updatedAt = new Date().toISOString();
    try { await savePlanState(request.ownerHash, state, { planId: plan.id, coachRevision: readCoach(plan.answers)?.revision ?? 0, planUpdatedAt: previousUpdatedAt }); return; }
    catch (error) { if (!(error instanceof Error) || error.message !== "PLAN_VERSION_CONFLICT" || attempt === 4) throw error; }
  }
}
export async function generateAndSaveDeck(request: DeckJobRequest): Promise<{ ok: boolean }> {
  const state = await loadPlanState(request.ownerHash);
  const plan = state.plans.find(p => p.id === request.planId);
  const job = plan && readDeckJob(plan.answers);
  if (!plan || !job || job.token !== request.token) throw new Error("deck_not_found");
  if (job.status === "complete") return { ok: true };
  await patchJob(request, { status: "running" }, true);
  let code = "generation_failed";
  const startedAt = Date.now();
  let stageStartedAt = startedAt;
  let previousStage: string = "queued";
  try {
    const source = { ...deckSource(plan, state.business, { allowOutdated: true }), ...(job.presentation ? { presentation: job.presentation } : {}) };
    if (deckFingerprint(source) !== job.fingerprint) throw new Error("document_changed");
    const config = source.businessContext ? resolvePlanningLLMConfig(request.ownerHash) : resolveLLMConfig(request.ownerHash, "anthropic");
    const result = job.result ?? await buildDeckPlan(config, source, async event => {
      const now = Date.now();
      console.log("[deck]", JSON.stringify({ token: request.token, ...event, previousStage, stageElapsedMs: now - stageStartedAt, totalElapsedMs: now - startedAt }));
      previousStage = event.stage; stageStartedAt = now;
      if (event.code) code = event.code;
      await patchJob(request, { phase: event.stage === "ready" ? "validating" : event.stage, ...(event.code ? { code: event.code } : {}) });
    }, { draft: job.draft, saveDraft: async draft => patchJob(request, { draft }) });
    if (!result) throw new Error(code);
    await patchJob(request, { phase: "rendering", result });
    try {
      const buffer = await renderDeckPptx(result, pickDeckTheme(plan.planType, result.brandName, ""));
      if (buffer.length < 1000 || buffer.subarray(0, 2).toString() !== "PK") throw new Error("invalid_pptx");
    } catch { throw new Error("render_failed"); }
    const latest = await loadPlanState(request.ownerHash);
    const current = latest.plans.find(p => p.id === request.planId);
    if (!current || deckFingerprint({ ...deckSource(current, latest.business, { allowOutdated: true }), ...(job.presentation ? { presentation: job.presentation } : {}) }) !== job.fingerprint) throw new Error("document_changed");
    await patchJob(request, { status: "complete", phase: "ready", result, code: undefined });
    console.log("[deck]", JSON.stringify({ token: request.token, stage: "ready", totalElapsedMs: Date.now() - startedAt }));
    return { ok: true };
  } catch (error) {
    code = error instanceof Error ? error.message : "generation_failed";
    console.error("[deck]", JSON.stringify({ token: request.token, stage: "failed", code, totalElapsedMs: Date.now() - startedAt }));
    await patchJob(request, { status: "failed", phase: "failed", code }).catch(() => undefined);
    return { ok: false };
  }
}
