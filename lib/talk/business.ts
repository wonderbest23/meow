import { readCoach } from "../plan-builder/coach";
import { createIntake, IntakeError, intakeSnapshot, readIntake, READ_SUFFIX } from "../plan-builder/intake-core";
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
 * 접수 질문표는 없다(2026-12-04 사장님: "자율채팅으로 가야 해 100%") — AI 에게 묻는 차례 · 질문 문장 · 보기(금액 구간 등)를 주지 않는다.
 *   말하지 않은 칸은 업종 기준값(짐작) 그대로 두고 일을 한다. 기준값이 없는 칸(예산 · 시간)은 비워 둔다 — 지어내지도 묻지도 않는다(말하면 그때 넣는다).
 *   AI 가 받는 것은 말한 것 · 짐작 · 칸 이름표(읽어 넣는 길의 이름일 뿐)뿐이다. 규칙 시험: scripts/talk-no-questionnaire.test.ts
 */
export type TalkBusiness = {
  planId: string; title: string; revision: number;
  /** 손님이 말한 사업 소개 문장(intake 'business' 칸, basis user) — 없으면 빈 글. 같은 사업인지 견주는 데 쓴다(lib/talk/biz-opening.ts) */ about?: string;
  /** 손님이 말한 값 */ known: TalkRow[];
  /** 서비스가 먼저 정해 둔 값(짐작) */ guessed: TalkRow[];
  /** save_facts 가 받는 칸 이름 — 손님이 말한 사실을 읽어 넣을 자리(묻는 목록이 아니다) */ keys: Array<{ key: string; label: string }>;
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

export function talkBusiness(plan: ServerPlan, snapshot: IntakeSnapshot | null = snapshotOf(plan)): TalkBusiness | null {
  if (!snapshot) return null;
  const { coach, questions } = snapshot;
  const row = (item: IntakeSnapshot["summary"][number]): TalkRow => ({ label: item.label, value: item.value, ...(item.basis === "user" ? {} : { guess: true }) });
  return {
    planId: plan.id, title: plan.title, revision: coach.revision,
    about: snapshot.summary.find((item) => item.id === "business" && item.basis === "user")?.value ?? "",
    known: snapshot.summary.filter((item) => item.basis === "user").map(row),
    guessed: snapshot.summary.filter((item) => item.basis !== "user").map(row),
    // 칸 이름표 — 읽어 넣는 길(read)의 이름과 칸 이름만. 질문 문장 · 묻는 차례 · 보기는 싣지 않는다
    keys: questions.filter((question) => !NOT_FACT_KEYS.has(question.id)).map((question) => ({ key: question.id, label: question.label })),
    hasDirection: Boolean(coach.design), hasPlan: snapshot.hasDocuments, ready: coach.ready,
  };
}

const failure = (error: unknown): SaveOutcome => error instanceof IntakeError ? { ok: false, code: error.code, message: error.message } : { ok: false, code: "save_failed", message: "저장하지 못했어요" };

/**
 * 저장된 사업의 업종 — 손님이 고른 · 말한 업종(intake 'industry' 칸, basis user)만. 짐작 · '아직 미정'은 빈 글.
 * 신청서(lib/apply/tool.ts savedApplyFacts)가 업종 칸을 미리 채우는 데 쓴다(2026-12-10 점검 13차 12: 저장된 사업이 있는데 사무실 신청서 업종 칸이 비었다)
 */
export function savedIndustry(plan: ServerPlan): string {
  const row = snapshotOf(plan)?.summary.find((item) => item.id === "industry" && item.basis === "user");
  const value = row?.value.trim() ?? "";
  return value && value !== "아직 미정" ? value : "";
}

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

/*
 * 짐작 칸 머리 바로 아래 한 줄 — 짐작 줄이 하나라도 있을 때만.
 * 2026-12-22 실제 AI 확인: 저장된 가죽 공방 손님 "이번 달까지만 하고 그만두려고요" → 답이 "스마트스토어: 진행 중인 주문과 정산 …"을 손님이 하는 일로 말했다.
 *   스마트스토어는 손님 말이 아니라 짐작 줄(고객을 만나는 곳)이었다 — 짐작 줄이 손님이 말한 줄과 같은 모양으로 나란히 있고, '짐작은 손님 말이 아니다'는 지침 글 먼 곳에만 있었다.
 * 그래서 값 바로 위에 적는다(모든 사업 같은 한 줄 · 사업 낱말 없음). 규칙 시험: scripts/rule-guessed-rows-not-said.test.ts
 */
/** 짐작 줄마다 값 앞에 붙는 표시 — 머리 아래 한 줄만으로는 실제 AI 가 짐작 값('스마트스토어' · '꼼꼼히 해 주는 곳')을 손님 것으로 말했다(2026-12-23 재확인). 값 옆에 붙어 있어야 값과 함께 읽힌다 */
export const GUESSED_ROW_MARK = "서비스 짐작 · 손님이 말한 적 없음";
/** 짐작 줄의 글 — AI 에게 짐작 값을 주는 모든 길(상태 글 businessState · 도구 결과 lib/talk/tools.ts guessed_by_service)이 이것 하나를 쓴다(2026-12-23 독립 대조: 도구 결과에는 표시가 없었다 · scripts/rule-guessed-rows-not-said.test.ts 7) */
export const guessedRowText = (row: { label: string; value: string }): string => `${row.label} (${GUESSED_ROW_MARK}): ${row.value}`;
export const GUESSED_NOTE = `The rows below, each marked (${GUESSED_ROW_MARK}), are the service's own guesses - the founder never said them. Never state one as a fact about the founder (something the founder has, does, uses or sells through). If one matters to your answer, put it as a condition ("…하신다면") or say that it is only a guess ("짐작으로 잡아 둔 값이에요").`;

/** AI 에게 주는 사업 상태 한 덩어리 — 손님 말마다 맨 앞에 붙는다(서버가 만든 자료). 사업이 없으면 없다고 적는다 */
/** 손님이 앞서 직접 말해 저장된 줄(짐작은 뺀다) — 공통 기준의 ② 에 그대로 싣는다(lib/talk/common-base.ts) */
export const savedRows = (business: Pick<TalkBusiness, "known"> | null): string[] => (business?.known ?? []).map((row) => `${row.label}: ${row.value}`);
export function businessState(business: TalkBusiness | null): string {
  if (!business) return "[지금 사업 상태 — 서버가 붙인 자료]\n아직 만든 사업이 없어요. The founder has not described a business yet.";
  const rows = (items: TalkRow[], text = (item: TalkRow) => `${item.label}: ${item.value}`) => (items.length ? items.map((item) => `- ${text(item)}`).join("\n") : "(none)");
  return [
    "[지금 사업 상태 — 서버가 붙인 자료]",
    `사업 이름: ${business.title}`,
    // 칸 이름이 '[손님이 말한 것]'이면 AI 가 옛 기록을 이번 말로 여겨 '말씀하신 …'이라고 했다(2026-12-09 점검 3차 — scripts/rule-memory-background.test.ts)
    `[예전에 저장해 둔 것 — 손님이 앞서 말했던 사업 정보]\n${rows(business.known)}`,
    `[서비스가 먼저 정해 둔 것(짐작)]\n${business.guessed.length ? `${GUESSED_NOTE}\n` : ""}${rows(business.guessed, guessedRowText)}`,
    `[save_facts 칸 이름]\n${business.keys.map((item) => `${item.key}=${item.label}`).join(", ")}`,
    ...(business.hasPlan ? ["[만들어 둔 것] 사업계획서"] : []),
    "This saved business is background for the conversation, not a checklist: do not steer toward 사업자등록, opening steps or a plan unless they ask. They may already be running it.",
    // 2026-12-28 운영: '기록 이야기를 하지 말라'만 있고 '그 값을 쓰라'가 없어, 저장된 지역을 두고 "말씀하신 적이 없어서 비워 뒀어요"라고 했다(scripts/rule-saved-shop-used.test.ts)
    "When they ask for something for this business, the rows under [예전에 저장해 둔 것] are facts they already told you: fill the work in with them, without asking again. A fact may sit inside a long sentence - the shop name and the area are often in 사업 소개. Never write that they have not told you something those rows hold, and never leave it blank, even if an earlier reply left it blank. What they say in this conversation wins over a saved row.",
    "Never talk about this saved record in your reply (no \"저장된 사업은 …\", no \"기록에는 …\", no saying what was or was not saved), and never present it as something the founder just said (no \"말씀하신 …\" unless they said it in this conversation). If the founder now talks about a different business, answer about what they said now; do not list saved rows that do not answer the request.",
  ].join("\n");
}

/*
 * 상태 덩어리의 머리 — 사업 상태는 사업이 있거나 계획서가 켜졌을 때(손님이 계획서를 원함 · 옛 '계획서 먼저' 스위치)만 붙인다(범용 비서, 2026-12-05).
 * 그 밖에는 사업 이야기 없이 머리 한 줄만 — "아직 만든 사업이 없어요" 같은 줄이 AI 를 사업 묻기로 끌지 않게. 규칙 시험: scripts/talk-general-assistant.test.ts
 */
export const TALK_STATE_HEAD = "[지금 상태 — 서버가 붙인 자료]";
export function talkStateHead(business: TalkBusiness | null, options: { planOn: boolean }): string {
  return business || options.planOn ? businessState(business) : TALK_STATE_HEAD;
}
