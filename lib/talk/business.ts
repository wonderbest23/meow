import { readCoach } from "../plan-builder/coach";
import { createIntake, deferredIntakeQuestionIds, IntakeError, intakeChipSector, intakeSnapshot, readIntake, READ_SUFFIX } from "../plan-builder/intake-core";
import { amountRanges, numberPresetLabel, numberPresets } from "../plan-builder/intake-options";
import type { IntakeQuestion } from "../plan-builder/intake-questions";
import type { IntakeCommand, IntakeSnapshot } from "../plan-builder/intake-types";
import type { ServerPlan } from "../plan-builder/plan-server-store";
import type { TalkRow } from "./protocol";

/*
 * 자율 채팅이 보는 '지금 사업 상태'와 저장 — 새 저장 모양을 만들지 않는다. 기존 대화(/plan/studio)와 같은 저장 함수(saveIntakeCommand)로
 * 같은 자리(coach fields · intake answers)에 넣는다. 그래서 자율 채팅에서 만든 사업은 기존 화면에서도 그대로 열린다.
 *   첫 사업 문장   action "start"(questionId business) — 사업을 만들고, 말하지 않은 칸은 기존 규칙대로 업종 기준값(basis proposal · '짐작')으로 채워진다
 *   말한 사실      action "read" — 손님이 말한 값만 근거 구절(quote)과 함께 넣는다. 기준값 칸을 덮고 basis 가 user 가 된다
 *   사업 이름      action "name"
 * 계획서를 만든 뒤에는 read 가 값을 넣지 않는다(기존 규칙 — 계획서에서 고친다). 규칙 시험: scripts/talk-engine.test.ts
 */
export type TalkAsk = { key: string; label: string; question: string; choices: string[] };
export type TalkBusiness = {
  planId: string; title: string; revision: number;
  /** 손님이 말한 값 */ known: TalkRow[];
  /** 서비스가 먼저 정해 둔 값(짐작) */ guessed: TalkRow[];
  /** 아직 비어 있어 물어볼 만한 것 — 차례대로 */ open: TalkAsk[];
  /** save_facts 가 받는 칸 이름 */ keys: Array<{ key: string; label: string }>;
  hasDirection: boolean; hasPlan: boolean; ready: boolean;
};
export type SaveCommand = (ownerHash: string, command: IntakeCommand) => Promise<{ plan: ServerPlan; snapshot: IntakeSnapshot }>;
export type BusinessStore = { loadPlan(ownerHash: string, planId: string): Promise<ServerPlan | null>; save: SaveCommand };
export type SaveOutcome = { ok: true; business: TalkBusiness; saved: TalkRow[]; skipped: Array<{ key: string; why: string }> } | { ok: false; code: string; message: string };

const NOT_FACT_KEYS = new Set(["business", "industry", "candidate", "conditions"]);

function snapshotOf(plan: ServerPlan): IntakeSnapshot | null {
  const coach = readCoach(plan.answers);
  if (!coach) return null;
  const intake = readIntake(plan.answers) ?? createIntake(coach, coach.stage === "operating" ? "operating" : coach.stage === "exploring" ? "exploring" : "startup", plan.updatedAt);
  return intakeSnapshot(plan, coach, intake);
}

/** 질문 하나의 가벼운 보기(칩) — 기존 화면의 보기(업종별 보기 · 금액 구간 · 숫자 보기)에서 네 개까지 */
export function askChoices(snapshot: IntakeSnapshot, question: IntakeQuestion): string[] {
  if (question.options?.length) return question.options.slice(0, 4).map((option) => option.label);
  if (question.unit === "원") return amountRanges(intakeChipSector(snapshot.intake, snapshot.coach), question.id, snapshot.intake.mode, question.period).slice(0, 4).map((range) => range.label);
  return numberPresets(question).slice(0, 4).map((value) => numberPresetLabel(question, value));
}

export function talkBusiness(plan: ServerPlan, snapshot: IntakeSnapshot | null = snapshotOf(plan)): TalkBusiness | null {
  if (!snapshot) return null;
  const { coach, intake, questions } = snapshot;
  const row = (item: IntakeSnapshot["summary"][number]): TalkRow => ({ label: item.label, value: item.value, ...(item.basis === "user" ? {} : { guess: true }) });
  const deferred = deferredIntakeQuestionIds(intake, coach, questions);
  const answered = (question: IntakeQuestion) => Boolean(intake.answers[question.id]) || (Boolean(question.fieldKey) && coach.fields.some((field) => field.key === question.fieldKey && field.basis === "user"));
  return {
    planId: plan.id, title: plan.title, revision: coach.revision,
    known: snapshot.summary.filter((item) => item.basis === "user").map(row),
    guessed: snapshot.summary.filter((item) => item.basis !== "user").map(row),
    open: questions.filter((question) => !NOT_FACT_KEYS.has(question.id) && !deferred.has(question.id) && !answered(question)).map((question) => ({ key: question.id, label: question.label, question: question.prompt, choices: askChoices(snapshot, question) })),
    keys: questions.filter((question) => !NOT_FACT_KEYS.has(question.id)).map((question) => ({ key: question.id, label: question.label })),
    hasDirection: Boolean(coach.design), hasPlan: snapshot.hasDocuments, ready: coach.ready,
  };
}

const failure = (error: unknown): SaveOutcome => error instanceof IntakeError ? { ok: false, code: error.code, message: error.message } : { ok: false, code: "save_failed", message: "저장하지 못했어요" };

export async function loadBusiness(store: BusinessStore, ownerHash: string, planId: string | null): Promise<{ plan: ServerPlan; business: TalkBusiness } | null> {
  if (!planId) return null;
  const plan = await store.loadPlan(ownerHash, planId);
  const business = plan && talkBusiness(plan);
  return plan && business ? { plan, business } : null;
}

/** 첫 사업 문장으로 사업을 만든다 — 손님이 적은 말 그대로 */
export async function startBusiness(store: BusinessStore, ownerHash: string, sentence: string): Promise<SaveOutcome> {
  try {
    const { plan, snapshot } = await store.save(ownerHash, { action: "start", revision: 0, requestId: crypto.randomUUID(), mode: "startup", questionId: "business", value: sentence.slice(0, 1200) });
    const business = talkBusiness(plan, snapshot);
    return business ? { ok: true, business, saved: business.known, skipped: [] } : { ok: false, code: "save_failed", message: "저장하지 못했어요" };
  } catch (error) { return failure(error); }
}

/** 손님이 말한 사실을 넣는다 — 들어간 칸과 들어가지 않은 칸(모르는 칸 · 형식이 안 맞음 · 계획서를 만든 뒤)을 나눠 돌려준다 */
export async function saveFacts(store: BusinessStore, ownerHash: string, planId: string, facts: Array<{ key: string; value: string; quote: string }>, name?: string, unknown: string[] = []): Promise<SaveOutcome> {
  try {
    let current = await loadBusiness(store, ownerHash, planId);
    if (!current) return { ok: false, code: "not_found", message: "사업을 찾을 수 없어요" };
    const skipped: Array<{ key: string; why: string }> = [], saved: TalkRow[] = [];
    if (name) {
      const { plan, snapshot } = await store.save(ownerHash, { action: "name", planId, revision: current.business.revision, requestId: crypto.randomUUID(), value: name });
      const business = talkBusiness(plan, snapshot);
      if (business) { current = { plan, business }; saved.push({ label: "사업 이름", value: business.title }); }
    }
    const allowed = new Map(current.business.keys.map((item) => [item.key, item.label]));
    const answers = facts.filter((fact) => { if (allowed.has(fact.key)) return true; skipped.push({ key: fact.key, why: "unknown key" }); return false; });
    if (answers.length && current.business.hasPlan) for (const fact of answers.splice(0)) skipped.push({ key: fact.key, why: "the plan document already exists - values are changed in the document, not here" });
    // 손님이 모른다고 했거나 정해 달라고 한 칸 — 기존 규칙대로: 기준값이 있으면 그 값 그대로, 없으면 '아직 미정'으로 두고 다시 묻지 않는다
    const left = current.business.hasPlan ? [] : unknown.filter((key) => allowed.has(key) && !answers.some((fact) => fact.key === key));
    if (answers.length || left.length) {
      const requestId = crypto.randomUUID();
      const { plan, snapshot } = await store.save(ownerHash, { action: "read", planId, revision: current.business.revision, requestId, read: { answers: answers.map((fact) => ({ questionId: fact.key, value: fact.value.slice(0, 1200), quote: fact.quote.slice(0, 1200) })), unknown: left } });
      const business = talkBusiness(plan, snapshot);
      if (business) current = { plan, business };
      for (const fact of answers) {
        const answer = snapshot.intake.answers[fact.key];
        if (answer?.messageId === `${requestId}${READ_SUFFIX}`) saved.push({ label: allowed.get(fact.key) ?? fact.key, value: String(Array.isArray(answer.value) ? answer.value.join(", ") : answer.value ?? "") });
        else skipped.push({ key: fact.key, why: "value did not fit this field" });
      }
    }
    return { ok: true, business: current.business, saved, skipped };
  } catch (error) { return failure(error); }
}

/** AI 에게 주는 사업 상태 한 덩어리 — 손님 말마다 맨 앞에 붙는다(서버가 만든 자료). 사업이 없으면 없다고 적는다 */
export function businessState(business: TalkBusiness | null): string {
  if (!business) return "[지금 사업 상태 — 서버가 붙인 자료]\n아직 만든 사업이 없어요. The founder has not described a business yet.";
  const rows = (items: TalkRow[]) => (items.length ? items.map((item) => `- ${item.label}: ${item.value}`).join("\n") : "(none)");
  return [
    "[지금 사업 상태 — 서버가 붙인 자료]",
    `사업 이름: ${business.title}`,
    `[손님이 말한 것]\n${rows(business.known)}`,
    `[서비스가 먼저 정해 둔 것(짐작)]\n${rows(business.guessed)}`,
    `[아직 비어 있는 것 — 물어볼 만한 순서]\n${business.open.length ? business.open.slice(0, 3).map((ask) => `- ${ask.key} | ${ask.question}${ask.choices.length ? ` | 보기: ${ask.choices.join(" / ")}` : ""}`).join("\n") : "(none)"}`,
    `[save_facts 칸 이름]\n${business.keys.map((item) => `${item.key}=${item.label}`).join(", ")}`,
    `[진행] 사업 방향 정리: ${business.hasDirection ? "했어요" : "아직"} · 사업계획서: ${business.hasPlan ? "있어요" : "아직"}`,
  ].join("\n");
}
