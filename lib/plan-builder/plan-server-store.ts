// 플랜 빌더 서버 저장 — Supabase 설정 시 plan_states 테이블, 아니면 프로세스 메모리(데모).
// 소유권은 owner_hash(guest_token_hash)로 앱 레벨 검증.
// 구조: 사업 1개 + 플랜 여러 개.

import { getServerSupabase } from "../persistence";
import { readCoach } from "./coach";
import { planAccountLinkingEnabled } from "./account-linking";
import { OPERATING_KEY } from "./operating-records";
import { PROPOSAL_KEY } from "./proposal-editor";
import { assertPlanAvailable, planStateReadTable, readPlanQuarantine } from "./quarantine.server";
import { hiddenBefore, visibleAt, visiblePlanState } from "../visibility/hidden-before";
import { parseStartupProfile, profileIsEmpty, savedConditions, type StartupProfile } from "../startup-info/match";

export interface ServerBusinessProfile {
  name: string;
  description: string;
  role: string;
  industry: string;
  region: string;
  stage: string;
}

export interface ServerPlan {
  id: string;
  title: string;
  planType: string;
  createdAt: string;
  updatedAt: string;
  sections: Record<
    string,
    {
      markdown: string;
      html: string;
      generatedAt: string;
      coachRevision?: number;
      /** 사용자가 직접 고쳤는지 */
      edited?: boolean;
      /** 다시 생성이 덮어쓰지 못하게 잠금 */
      locked?: boolean;
      /** 되돌리기용 직전 본문 */
      previous?: { markdown: string; html: string };
    }
  >;
  answers: Record<string, Record<string, unknown>>;
  /** 답변 이어받기 출처 — 화면 안내용 */
  inheritedFrom?: { title: string; count: number };
}

export interface ServerPlanState {
  business: ServerBusinessProfile;
  plans: ServerPlan[];
  activePlanId: string | null;
  /*
   * 지운 사업 번호(최근 200개) — 지운 사업을 든 다른 기기·옛 탭이 저장해도 다시 생기지 않게 한다.
   * 예전엔 병합 저장이 '없는 사업은 더한다'만 해서, PC에 남은 옛 사본이 휴대폰에서 지운 사업을 되살렸다
   * (홈페이지·문의는 이미 지워진 채로).
   */
  deletedPlanIds?: string[];
  /*
   * 지운 사업 중 본문이 하나라도 있던 것(무료로 써 본 문서) — 지워도 무료 문서 수(FREE_PLAN_LIMIT)에 계속 센다.
   * 예전엔 지금 목록에 있는 문서로만 세어, 본문을 받은 문서를 지우고 새로 만들면 다시 무료가 됐다(lib/plan-builder/access.ts).
   * 지우는 길(deletePlanById)만 더하고, 저장 · 병합은 서버에 있던 값을 그대로 둔다 — 화면이 보낸 값으로 줄지 않는다.
   */
  freeUsedDeletedIds?: string[];
  /*
   * 지원사업 찾기 조건(대화 도구 find_support_programs — lib/startup-info/talk.ts) — 손님이 대화에서 말한 조건을 한 번 적어 두고 다음 대화에서 다시 묻지 않는다(2026-12-19 사장님 "한 번 설정하면 알아서").
   * 새 표 · 새 칸(마이그레이션) 없이 이 jsonb 안의 칸 하나. 읽을 때마다 엄격하게 읽는다(parseStartupProfile — 모르는 값은 버린다) · 없는 옛 줄은 그대로 읽힌다.
   * 사업 조건만(지역 · 창업 단계 · 업종 · 사업자 형태 · 소상공인) — 나이 · 청년 · 여성 · 장애인 같은 사람 조건은 저장하지 않는다(읽을 때도 쓸 때도 뺀다).
 * 서버만 쓴다(saveSupportProfile) — 화면이 보낸 상태 · 병합 저장은 서버에 있던 값을 그대로 둔다(지운 사업 기록과 같은 방식).
   * 찾아보기 화면의 조건(이 기기 localStorage — lib/startup-info/match.ts)과는 따로다. 규칙 시험: scripts/rule-support-finder.test.ts
   */
  supportProfile?: StartupProfile;
}

const MAX_DELETED_IDS = 200;
function deletedIds(input: unknown): string[] {
  return Array.isArray(input) ? input.filter((id): id is string => typeof id === "string" && id.length > 0 && id.length <= 60).slice(-MAX_DELETED_IDS) : [];
}
/** 저장된 지원사업 찾기 조건 — 엄격하게 읽고, 사업 조건만 남긴다(나이 · 해당 사항 같은 사람 조건은 이 칸에 두지 않는다 — match.ts savedConditions). 빈 조건이면 칸을 두지 않는다 */
function supportProfileOf(input: unknown): { supportProfile?: StartupProfile } {
  const profile = savedConditions(parseStartupProfile(input));
  return profileIsEmpty(profile) ? {} : { supportProfile: profile };
}
function withDeleted(state: ServerPlanState, planId: string): string[] {
  return [...(state.deletedPlanIds ?? []).filter(id => id !== planId), planId].slice(-MAX_DELETED_IDS);
}
/** 본문이 하나라도 있던 사업을 지우면 '무료로 써 본 문서' 기록에 남긴다(결제 여부는 세는 쪽 — access.ts — 이 거른다) */
function withFreeUsed(state: ServerPlanState, planId: string): { freeUsedDeletedIds?: string[] } {
  const plan = state.plans.find(p => p.id === planId);
  const hadBody = Boolean(plan && Object.values(plan.sections ?? {}).some(section => Boolean(section?.markdown)));
  const kept = (state.freeUsedDeletedIds ?? []).filter(id => id !== planId);
  const next = hadBody ? [...kept, planId] : state.freeUsedDeletedIds ?? [];
  return next.length ? { freeUsedDeletedIds: next.slice(-MAX_DELETED_IDS) } : {};
}

const EMPTY_BUSINESS: ServerBusinessProfile = { name: "", description: "", role: "", industry: "", region: "", stage: "" };

const EMPTY: ServerPlanState = {
  business: { ...EMPTY_BUSINESS },
  plans: [],
  activePlanId: null,
};

declare global {
  var __oneulPlanDemoStore: { plans: Map<string, ServerPlanState>; claims: Map<string, string> } | undefined;
}

// Keep demo state shared across route bundles and development module reloads, not server restarts.
const demoStore: NonNullable<typeof globalThis.__oneulPlanDemoStore> = globalThis.__oneulPlanDemoStore ?? (globalThis.__oneulPlanDemoStore = { plans: new Map(), claims: new Map() });
const memoryStore = demoStore.plans;
const memoryClaims = demoStore.claims;

export async function planGuestWasClaimed(ownerHash: string): Promise<boolean> {
  if (!planAccountLinkingEnabled()) return false;
  const supabase = getServerSupabase();
  if (!supabase) return memoryClaims.has(ownerHash);
  const { data, error } = await supabase.from("plan_owner_claims").select("guest_hash").eq("guest_hash", ownerHash).maybeSingle();
  if (error) throw claimError("PLAN_CLAIM_FAILED", error);
  return !!data;
}

function str(v: unknown, max: number): string {
  return typeof v === "string" ? v.slice(0, max) : "";
}

/*
 * 저장 전 정규화 — 형태 보정과 문자열 길이 제한만 한다.
 *
 * 여기서 플랜을 개수로 잘라내면 안 된다. 예전에는 plans.slice(0, 30)이 있었고,
 * 이 함수는 읽기(loadPlanState)와 쓰기(savePlanState) 양쪽을 다 지난다.
 * mergeStates가 플랜을 createdAt 오름차순(오래된 것이 앞)으로 정렬하므로
 * slice(0, 30)은 '가장 최근에 만든 플랜'부터 버렸다 — 31번째를 만드는 순간
 * 사용자가 지우지도 않은 최신 플랜이 조용히 사라진다.
 *
 * 저장된 플랜은 사용자 데이터다. 삭제는 deletePlanById(사용자가 직접 지운 경우)로만 한다.
 * 화면에 몇 개를 보여줄지는 화면에서 정한다 — 저장 계층은 전부 보존한다.
 */
export function normalizeState(input: Partial<ServerPlanState> | null | undefined): ServerPlanState {
  const b = (input?.business ?? {}) as Partial<ServerBusinessProfile>;
  const plans = Array.isArray(input?.plans) ? input!.plans! : [];
  const deleted = deletedIds((input as { deletedPlanIds?: unknown } | null | undefined)?.deletedPlanIds);
  const freeUsed = deletedIds((input as { freeUsedDeletedIds?: unknown } | null | undefined)?.freeUsedDeletedIds);
  return {
    business: {
      name: str(b.name, 120),
      description: str(b.description, 1000),
      role: str(b.role, 60),
      industry: str(b.industry, 60),
      region: str(b.region, 80),
      stage: str(b.stage, 60),
    },
    plans: plans.map((p) => ({
      id: str(p?.id, 60) || `plan_${Math.random().toString(36).slice(2, 10)}`,
      title: str(p?.title, 120) || "새 플랜",
      planType: str(p?.planType, 120) || "창업 초기 · 사업계획서",
      createdAt: str(p?.createdAt, 40) || new Date().toISOString(),
      updatedAt: str(p?.updatedAt, 40) || new Date().toISOString(),
      sections: p?.sections && typeof p.sections === "object" ? p.sections : {},
      answers: p?.answers && typeof p.answers === "object" ? p.answers : {},
      ...(p?.inheritedFrom && typeof p.inheritedFrom === "object"
        ? { inheritedFrom: { title: str(p.inheritedFrom.title, 120), count: Number(p.inheritedFrom.count) || 0 } }
        : {}),
    })),
    activePlanId: typeof input?.activePlanId === "string" ? input.activePlanId.slice(0, 60) : null,
    ...(deleted.length ? { deletedPlanIds: deleted } : {}),
    ...(freeUsed.length ? { freeUsedDeletedIds: freeUsed } : {}),
    ...supportProfileOf((input as { supportProfile?: unknown } | null | undefined)?.supportProfile)
  };
}

/** 원본 표에서(격리 보기 없이) — 지운 사업 기록처럼 화면용 보기에 없는 칸이 필요할 때만 */
/** 이 주인이 지운 사업 번호 — 다른 기기의 옛 사본을 화면에서 지우게 /api/plan/state 가 함께 준다 */
export async function loadDeletedPlanIds(ownerHash: string): Promise<string[]> {
  if (!getServerSupabase()) return structuredClone(memoryStore.get(ownerHash)?.deletedPlanIds ?? []);
  const { data, error } = await getServerSupabase()!.from("plan_states").select("deleted:data->deletedPlanIds").eq("owner_hash", ownerHash).maybeSingle();
  if (error) throw new Error("PLAN_LOAD_FAILED");
  return deletedIds((data as { deleted?: unknown } | null)?.deleted);
}

/** 이 주인이 지운 사업 중 본문이 있던 것 — 무료 문서 수를 셀 때 지금 목록과 함께 센다(lib/plan-builder/access.ts freePlanLimitReached) */
export async function loadFreeUsedDeletedIds(ownerHash: string): Promise<string[]> {
  if (!getServerSupabase()) return structuredClone(memoryStore.get(ownerHash)?.freeUsedDeletedIds ?? []);
  const { data, error } = await getServerSupabase()!.from("plan_states").select("used:data->freeUsedDeletedIds").eq("owner_hash", ownerHash).maybeSingle();
  if (error) throw new Error("PLAN_LOAD_FAILED");
  return deletedIds((data as { used?: unknown } | null)?.used);
}

/*
 * 사업 읽기 관문 — 화면 · 대화 · 계획서 · 홈페이지 길이 모두 여기를 지난다. 기준 시각(HIDE_BEFORE) 전에 만든 사업은 빼고 돌려준다
 * (원본은 그대로 — lib/visibility/hidden-before.ts). 저장 길은 원본(loadRawPlanState · 표)을 읽고 병합하므로 숨긴 사업이 지워지지 않는다.
 */
export async function loadPlanState(ownerHash: string): Promise<ServerPlanState> {
  return visiblePlanState(await loadRawPlanState(ownerHash), hiddenBefore(), EMPTY_BUSINESS);
}

/** 원본 그대로(숨기기 없이) — 저장 · 지우기처럼 원본을 고쳐 쓰는 길만. 화면에 보여 줄 것을 여기서 읽지 않는다(scripts/hidden-before.test.ts R1) */
export async function loadRawPlanState(ownerHash: string): Promise<ServerPlanState> {
  const supabase = getServerSupabase();
  if (!supabase) {
    return structuredClone(memoryStore.get(ownerHash) ?? { ...EMPTY, business: { ...EMPTY_BUSINESS } });
  }
  const { data, error } = await supabase
    .from(planStateReadTable())
    .select("data")
    .eq("owner_hash", ownerHash)
    .maybeSingle();
  if (error) throw new Error("PLAN_LOAD_FAILED");
  if (!data) return structuredClone(EMPTY);
  return normalizeState(data.data as Partial<ServerPlanState>);
}

/*
 * 병합 저장.
 *
 * 예전에는 클라이언트가 보낸 상태로 서버를 통째로 갈아끼웠다. 그러면
 * 오래된 로컬 캐시를 든 브라우저(다른 기기, 오래 열린 탭)가 저장할 때마다
 * 최신 서버 플랜이 조용히 사라진다 — 실측에서 검증 플랜 5개가 이렇게 지워졌다.
 *
 * 플랜은 id 기준으로 합치고, 같은 id면 updatedAt이 최신인 쪽을 남긴다.
 * 페이로드에 없는 서버 플랜은 지우지 않는다 — 삭제는 deletePlanById로만 한다.
 */
function mergeStates(stored: ServerPlanState, incoming: ServerPlanState): ServerPlanState {
  const byId = new Map(stored.plans.map((p) => [p.id, p]));
  // 지운 사업은 옛 사본이 들어와도 되살리지 않는다
  const deleted = new Set(stored.deletedPlanIds ?? []);
  for (const p of incoming.plans) {
    if (deleted.has(p.id)) continue;
    const prev = byId.get(p.id);
    if (prev && (readCoach(prev.answers) || readCoach(p.answers))) {
      const previousRevision = readCoach(prev.answers)?.revision ?? 0;
      const incomingRevision = readCoach(p.answers)?.revision ?? 0;
      const newest = incomingRevision < previousRevision ? prev : incomingRevision > previousRevision ? p : (p.updatedAt || "") >= (prev.updatedAt || "") ? p : prev;
      const sections = { ...prev.sections };
      for (const [key, value] of Object.entries(p.sections)) {
        if (!sections[key] || value.generatedAt >= sections[key].generatedAt) sections[key] = value;
      }
      const previousJob = prev.answers.__coach_job;
      const incomingJob = p.answers.__coach_job;
      const job = !incomingJob ? previousJob : !previousJob ? incomingJob
        : String(incomingJob.updatedAt ?? "") >= String(previousJob.updatedAt ?? "") ? incomingJob : previousJob;
      const previousDeck = prev.answers.__deck_job;
      const incomingDeck = p.answers.__deck_job;
      const deck = !incomingDeck ? previousDeck : !previousDeck ? incomingDeck : String(incomingDeck.updatedAt ?? "") >= String(previousDeck.updatedAt ?? "") ? incomingDeck : previousDeck;
      byId.set(p.id, { ...newest, answers: { ...newest.answers, ...(job ? { __coach_job: job } : {}), ...(deck ? { __deck_job: deck } : {}) }, sections });
    } else if (!prev || (p.updatedAt || "") >= (prev.updatedAt || "")) {
      const previousDeck = prev?.answers.__deck_job;
      const incomingDeck = p.answers.__deck_job;
      const deck = !incomingDeck ? previousDeck : !previousDeck ? incomingDeck : String(incomingDeck.updatedAt ?? "") >= String(previousDeck.updatedAt ?? "") ? incomingDeck : previousDeck;
      byId.set(p.id, { ...p, answers: { ...p.answers, ...(deck ? { __deck_job: deck } : {}) } });
    }
    // Coach/document workers can finish with an older snapshot of operating history.
    const previousOperations = prev?.answers[OPERATING_KEY];
    const incomingOperations = p.answers[OPERATING_KEY];
    const operations = !previousOperations ? incomingOperations : !incomingOperations ? previousOperations
      : Number(incomingOperations.revision) > Number(previousOperations.revision) ? incomingOperations : previousOperations;
    const merged = byId.get(p.id);
    if (operations && merged) byId.set(p.id, { ...merged, answers: { ...merged.answers, [OPERATING_KEY]: operations } });
    const previousProposal = prev?.answers[PROPOSAL_KEY];
    const incomingProposal = p.answers[PROPOSAL_KEY];
    const proposal = !previousProposal ? incomingProposal : !incomingProposal ? previousProposal
      : Number(incomingProposal.revision) > Number(previousProposal.revision) ? incomingProposal : previousProposal;
    const finalPlan = byId.get(p.id);
    if (proposal && finalPlan) byId.set(p.id, { ...finalPlan, answers: { ...finalPlan.answers, [PROPOSAL_KEY]: proposal } });
    const previousArtifacts = prev?.answers.__artifact_sources, incomingArtifacts = p.answers.__artifact_sources;
    const artifacts = !previousArtifacts ? incomingArtifacts : !incomingArtifacts ? previousArtifacts : Number(incomingArtifacts.revision) > Number(previousArtifacts.revision) ? incomingArtifacts : previousArtifacts;
    const artifactPlan = byId.get(p.id);
    if (artifacts && artifactPlan) byId.set(p.id, { ...artifactPlan, answers: { ...artifactPlan.answers, __artifact_sources: artifacts } });
    // Background document saves must not rewind independently completed intake jobs.
    const previousIntake = prev?.answers.__business_intake, incomingIntake = p.answers.__business_intake;
    const intakeRevision = (record: Record<string, unknown> | undefined) => Number((record?.state as { stateRevision?: number } | undefined)?.stateRevision ?? 0);
    const intake = !previousIntake ? incomingIntake : !incomingIntake ? previousIntake : intakeRevision(incomingIntake) >= intakeRevision(previousIntake) ? incomingIntake : previousIntake;
    const intakePlan = byId.get(p.id);
    if (intake && intakePlan) byId.set(p.id, { ...intakePlan, answers: { ...intakePlan.answers, __business_intake: intake } });
  }
  const plans = [...byId.values()].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));
  return {
    // 사업 정보는 이름이 있는 쪽 우선(수정 화면에서 온 값), 둘 다 있으면 들어온 값
    business: incoming.business.name ? incoming.business : stored.business.name ? stored.business : incoming.business,
    plans,
    activePlanId:
      incoming.activePlanId && byId.has(incoming.activePlanId)
        ? incoming.activePlanId
        : stored.activePlanId && byId.has(stored.activePlanId)
          ? stored.activePlanId
          : plans[0]?.id ?? null,
    ...(stored.deletedPlanIds?.length ? { deletedPlanIds: stored.deletedPlanIds } : {}),
    ...(stored.freeUsedDeletedIds?.length ? { freeUsedDeletedIds: stored.freeUsedDeletedIds } : {}),
    // 지원사업 찾기 조건은 서버에 있던 값 그대로(화면이 보낸 값으로 바뀌거나 지워지지 않는다 — 쓰는 길은 saveSupportProfile 하나)
    ...(stored.supportProfile ? { supportProfile: stored.supportProfile } : {})
  };
}

/** 손님 줄 → 계정 줄 합치기 — 화면 저장과 같은 합치기에, 계정에 지원사업 찾기 조건이 없으면 손님 줄의 조건(둘 다 서버 줄이다 — 화면이 보낸 값이 아니다)을 옮긴다(규칙 시험 rule-support-finder 2e) */
function claimMerge(account: ServerPlanState, guest: ServerPlanState): ServerPlanState {
  const merged = mergeStates(account, guest);
  return !merged.supportProfile && guest.supportProfile ? { ...merged, supportProfile: guest.supportProfile } : merged;
}

/** 옮기기 실패 — 이름(PLAN_CLAIM_*)은 그대로 두고, 진짜 DB 오류를 cause 로 달아 운영 로그(account-auth claimFailureReason)가 읽게 한다 */
function claimError(name: "PLAN_CLAIM_FAILED" | "PLAN_CLAIM_BUSY", cause: unknown) {
  return Object.assign(new Error(name), { cause });
}

/** Authenticated server code only: the browser cannot submit a source owner or imported state. */
export async function claimGuestPlanState(guestHash: string, accountHash: string): Promise<"claimed" | "consumed" | "deferred"> {
  if (guestHash === accountHash) return "claimed";
  if ((await readPlanQuarantine(guestHash)).profileBlocked || (await readPlanQuarantine(accountHash)).profileBlocked) return "deferred";
  const supabase = getServerSupabase();
  if (!supabase) {
    const claimed = memoryClaims.get(guestHash);
    if (claimed) return claimed === accountHash ? "claimed" : "consumed";
    const guest = memoryStore.get(guestHash) ?? EMPTY;
    if ([...globalThis.__oneulArtifactUpdateStore?.values() ?? []].some(job => job.ownerHash === guestHash && ["queued", "running", "ready"].includes(job.status))) throw new Error("PLAN_CLAIM_BUSY");
    if (guest.plans.some(plan => ["__coach_job", "__deck_job"].some(key => ["queued", "running"].includes(String(plan.answers[key]?.status))) || ["queued", "running"].includes(String((plan.answers.__business_intake?.state as { job?: { status?: string } } | undefined)?.job?.status)))) throw new Error("PLAN_CLAIM_BUSY");
    const account = memoryStore.get(accountHash) ?? EMPTY;
    if (memoryStore.has(guestHash)) memoryStore.set(accountHash, structuredClone(claimMerge(account, guest)));
    memoryStore.delete(guestHash);
    memoryClaims.set(guestHash, accountHash);
    for (const [key, job] of globalThis.__oneulArtifactUpdateStore ?? []) if (job.ownerHash === guestHash) {
      globalThis.__oneulArtifactUpdateStore!.delete(key);
      globalThis.__oneulArtifactUpdateStore!.set(`${accountHash}:${job.planId}:${job.id}`, { ...job, ownerHash: accountHash });
    }
    return "claimed";
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const guestResult = await supabase.from("plan_states").select("data,updated_at").eq("owner_hash", guestHash).maybeSingle();
    const accountResult = await supabase.from("plan_states").select("data,updated_at").eq("owner_hash", accountHash).maybeSingle();
    if (guestResult.error || accountResult.error) throw claimError("PLAN_CLAIM_FAILED", guestResult.error ?? accountResult.error);
    const merged = claimMerge(normalizeState(accountResult.data?.data), normalizeState(guestResult.data?.data));
    const active = merged.plans.find(plan => plan.id === merged.activePlanId) ?? merged.plans[0];
    const { data, error } = await supabase.rpc("claim_plan_state", {
      p_guest_hash: guestHash, p_account_hash: accountHash,
      p_guest_at: guestResult.data?.updated_at ?? null, p_account_at: accountResult.data?.updated_at ?? null,
      p_data: merged, p_title: merged.business.name || active?.title || "새 플랜", p_plan_type: active?.planType || "창업 초기 · 사업계획서",
    });
    if (error) throw claimError(error.message.includes("PLAN_CLAIM_BUSY") ? "PLAN_CLAIM_BUSY" : "PLAN_CLAIM_FAILED", error);
    if (data === "claimed" || data === "consumed") return data;
    if (data === "busy") throw new Error("PLAN_CLAIM_BUSY");
    if (data !== "conflict") throw claimError("PLAN_CLAIM_FAILED", { code: "unexpected_result", message: String(data) });
  }
  throw new Error("PLAN_VERSION_CONFLICT");
}

/** Browser autosaves may edit documents, but cannot create or replace server job/context records. */
export function preserveServerCoachRecords(incoming: ServerPlanState, stored: ServerPlanState): ServerPlanState {
  const keys = ["__business_coach", "__business_intake", "__intake_legacy_job", "intake/details", "intake/period", "__coach_job", "__coach_generation", "__business_edit_history", "__business_edit_receipts", "__deck_job", "__artifact_sources", OPERATING_KEY, PROPOSAL_KEY];
  return { ...incoming, plans: incoming.plans.map(plan => {
    const saved = stored.plans.find(item => item.id === plan.id);
    const answers = { ...plan.answers };
    for (const key of keys) {
      if (saved?.answers[key]) answers[key] = saved.answers[key];
      else delete answers[key];
    }
    /*
     * 화면이 보낸 상태로는 서버에 본문이 있는 섹션을 지우지 못한다(빈 본문으로 덮기·빼기 모두).
     * '다시 생성' 횟수는 서버에 저장된 본문이 있는지로 세는데(app/api/plan/generate),
     * 화면에서 본문을 비워 보내면 횟수 확인을 건너뛰고 AI를 무제한으로 쓸 수 있었다.
     * 서버 안의 정당한 비우기(문서 갱신 등)는 이 함수를 거치지 않으므로 영향이 없다.
     */
    const sections = { ...plan.sections };
    for (const [key, value] of Object.entries(saved?.sections ?? {})) {
      if (value?.markdown?.trim() && !sections[key]?.markdown?.trim()) sections[key] = value;
    }
    return { ...plan, answers, sections };
  }) };
}

type PlanSaveGuard = { planId: string; coachRevision: number; jobToken?: string | null; jobStatus?: string; planUpdatedAt?: string | null };
function checkSaveGuard(stored: ServerPlanState, guard?: PlanSaveGuard) {
  if (!guard) return;
  const plan = stored.plans.find(p => p.id === guard.planId);
  if ((readCoach(plan?.answers ?? {})?.revision ?? 0) !== guard.coachRevision
    || (guard.jobToken !== undefined && (plan?.answers.__coach_job?.token ?? null) !== guard.jobToken)
    || (guard.jobStatus !== undefined && plan?.answers.__coach_job?.status !== guard.jobStatus)
    || (guard.planUpdatedAt !== undefined && (plan?.updatedAt ?? null) !== guard.planUpdatedAt)) throw new Error("PLAN_VERSION_CONFLICT");
}

/*
 * 숨긴 사업(원본에 있고 기준 전에 만든 것)은 들어와도 조용히 뺀다 — 옛 기기 · 옛 탭이 덮지 않게(원본 그대로).
 * 원본에 없는 사업은 받는다: 기준 시각 전에 배포됐을 때 그사이 만든 사업을 버리면 되돌려도 돌아오지 않는다(받아 두면 숨겨질 뿐).
 */
function withoutHiddenPlans(state: ServerPlanState, stored: ServerPlanState): ServerPlanState {
  const cut = hiddenBefore();
  if (!cut) return state;
  const plans = state.plans.filter((plan) => visibleAt(stored.plans.find((item) => item.id === plan.id)?.createdAt, cut));
  return plans.length === state.plans.length ? state : { ...state, plans, activePlanId: state.activePlanId && plans.some((plan) => plan.id === state.activePlanId) ? state.activePlanId : null };
}

export async function savePlanState(ownerHash: string, state: ServerPlanState, guard?: PlanSaveGuard): Promise<void> {
  const supabase = getServerSupabase();
  const planIds = [...state.plans.map(plan => plan.id), ...(guard ? [guard.planId] : [])];
  if (!supabase) {
    await assertPlanAvailable(ownerHash, planIds);
    if (planAccountLinkingEnabled() && memoryClaims.has(ownerHash)) throw new Error("PLAN_OWNER_CHANGED");
    const stored = structuredClone(memoryStore.get(ownerHash) ?? EMPTY);
    checkSaveGuard(stored, guard);
    memoryStore.set(ownerHash, structuredClone(mergeStates(stored, withoutHiddenPlans(normalizeState(state), stored))));
    return;
  }
  // Compare-and-swap prevents simultaneous tabs/workers replacing an owner's whole document collection.
  /*
   * 저장 한 번에 DB 를 차례로 7번쯤 오가 운영에서 2.7초 넘게 걸렸다(2026-11-30) — 숨김(격리) 확인을 두 번 따로 하던 것을 한 번으로 합치고,
   * 지금 저장본 읽기와 동시에 한다. 숨긴 사업이면 예전처럼 쓰기 전에 PLAN_QUARANTINED 로 멈춘다.
   */
  for (let attempt = 0; attempt < 5; attempt++) {
  const [{ data: row, error: readError }, quarantine] = await Promise.all([
    supabase.from("plan_states").select("data,updated_at").eq("owner_hash", ownerHash).maybeSingle(),
    readPlanQuarantine(ownerHash, planIds),
  ]);
  if (planIds.some(id => quarantine.blockedPlanIds.includes(id))) throw new Error("PLAN_QUARANTINED");
  if (readError) throw new Error("PLAN_LOAD_FAILED");
  const stored = normalizeState(row?.data as Partial<ServerPlanState> | undefined);
  checkSaveGuard(stored, guard);
  const clean = mergeStates(stored, withoutHiddenPlans(normalizeState(state), stored));
  // Hidden records remain byte-for-byte intact; the database trigger also enforces this.
  if (quarantine.profileBlocked && row?.data) {
    const original = row.data as ServerPlanState;
    clean.business = original.business;
    clean.plans = clean.plans.map(plan => quarantine.blockedPlanIds.includes(plan.id)
      ? original.plans.find(item => item.id === plan.id)! : plan);
  }
  const active = clean.plans.find((p) => p.id === clean.activePlanId) ?? clean.plans[0];
  const payload = {
      owner_hash: ownerHash,
      // 목록 조회 편의를 위해 대표값은 컬럼에도 보관
      title: clean.business.name || active?.title || "새 플랜",
      plan_type: active?.planType || "창업 초기 · 사업계획서",
      data: clean,
      updated_at: new Date(Math.max(Date.now(), Date.parse(row?.updated_at ?? "") + 1 || 0)).toISOString(),
    };
  if (planAccountLinkingEnabled()) {
    const { data, error } = await supabase.rpc("commit_plan_state", {
      p_owner_hash: ownerHash, p_expected_at: row?.updated_at ?? null, p_data: clean,
      p_title: payload.title, p_plan_type: payload.plan_type,
    });
    if (error) throw new Error("PLAN_SAVE_FAILED");
    if (data === "saved") return;
    if (data === "transferred") throw new Error("PLAN_OWNER_CHANGED");
    if (data === "conflict") continue;
    throw new Error("PLAN_SAVE_FAILED");
  }
  if (!row) {
    const { error } = await supabase.from("plan_states").insert(payload);
    if (!error) return;
    if (error.code === "23505") continue;
    throw new Error("PLAN_SAVE_FAILED");
  }
  const { data, error } = await supabase.from("plan_states").update(payload).eq("owner_hash", ownerHash).eq("updated_at", row.updated_at).select("owner_hash");
  if (error) throw new Error("PLAN_SAVE_FAILED");
  if (data?.length) return;
  }
  throw new Error("PLAN_VERSION_CONFLICT");
}

/** 플랜 삭제 — 병합 저장에서는 페이로드 누락이 삭제가 아니므로, 삭제는 이 경로로만 한다. */
export async function deletePlanById(ownerHash: string, planId: string): Promise<void> {
  await assertPlanAvailable(ownerHash, [planId]);
  if (planAccountLinkingEnabled() && getServerSupabase()) {
    const supabase = getServerSupabase()!;
    for (let attempt = 0; attempt < 5; attempt++) {
      const { data: row, error } = await supabase.from("plan_states").select("data,updated_at").eq("owner_hash", ownerHash).maybeSingle();
      if (error) throw new Error("PLAN_LOAD_FAILED");
      const stored = normalizeState(row?.data);
      const quarantine = await readPlanQuarantine(ownerHash);
      if (quarantine.profileBlocked && row?.data) {
        const original = row.data as ServerPlanState;
        stored.business = original.business;
        stored.plans = stored.plans.map(plan => quarantine.blockedPlanIds.includes(plan.id)
          ? original.plans.find(item => item.id === plan.id)! : plan);
      }
      const plans = stored.plans.filter(plan => plan.id !== planId);
      if (plans.length === stored.plans.length && stored.deletedPlanIds?.includes(planId)) return;
      const next = { ...stored, plans, activePlanId: stored.activePlanId === planId ? plans[0]?.id ?? null : stored.activePlanId, deletedPlanIds: withDeleted(stored, planId), ...withFreeUsed(stored, planId) };
      const active = plans.find(plan => plan.id === next.activePlanId) ?? plans[0];
      const result = await supabase.rpc("commit_plan_state", {
        p_owner_hash: ownerHash, p_expected_at: row?.updated_at ?? null, p_data: next,
        p_title: next.business.name || active?.title || "새 플랜", p_plan_type: active?.planType || "창업 초기 · 사업계획서",
      });
      if (result.error) throw new Error("PLAN_SAVE_FAILED");
      if (result.data === "saved") return;
      if (result.data === "transferred") throw new Error("PLAN_OWNER_CHANGED");
      if (result.data !== "conflict") throw new Error("PLAN_SAVE_FAILED");
    }
    throw new Error("PLAN_VERSION_CONFLICT");
  }
  const supabase = getServerSupabase();
  const deleteFrom = (stored: ServerPlanState): ServerPlanState | null => {
    const plans = stored.plans.filter((p) => p.id !== planId);
    if (plans.length === stored.plans.length && stored.deletedPlanIds?.includes(planId)) return null;
    return {
      business: stored.business,
      plans,
      activePlanId: stored.activePlanId === planId ? plans[0]?.id ?? null : stored.activePlanId,
      deletedPlanIds: withDeleted(stored, planId),
      ...withFreeUsed(stored, planId),
      ...(stored.supportProfile ? { supportProfile: stored.supportProfile } : {}),
    };
  };
  if (!supabase) {
    // 원본에서 지운다 — 숨긴 사업까지 함께 덮어 지우지 않게
    const next = deleteFrom(await loadRawPlanState(ownerHash));
    if (next) memoryStore.set(ownerHash, next);
    return;
  }
  /*
   * 저장 결과를 보고, 그사이 다른 저장(문서 작성 작업 등)이 끼면 다시 읽어 지운다 — 예전엔 결과를 보지 않는 덮어쓰기라
   * 실패해도 홈페이지·문의까지 지운 뒤 '삭제됨'이라고 답했고(새로 고치면 사업이 돌아옴), 그사이 저장된 문서를 덮어 지웠다.
   * 지운 기록(deletedPlanIds)은 화면용 읽기 뷰에 없으므로 원본 표에서 읽는다.
   */
  for (let attempt = 0; attempt < 5; attempt++) {
    const { data: row, error: readError } = await supabase.from("plan_states").select("data,updated_at").eq("owner_hash", ownerHash).maybeSingle();
    if (readError) throw new Error("PLAN_LOAD_FAILED");
    const next = deleteFrom(normalizeState((row?.data ?? null) as Partial<ServerPlanState> | null));
    if (!next) return;
    const active = next.plans.find((p) => p.id === next.activePlanId) ?? next.plans[0];
    const payload = {
      owner_hash: ownerHash,
      title: next.business.name || active?.title || "새 플랜",
      plan_type: active?.planType || "창업 초기 · 사업계획서",
      data: next,
      updated_at: new Date(Math.max(Date.now(), Date.parse(row?.updated_at ?? "") + 1 || 0)).toISOString(),
    };
    if (!row) {
      const { error } = await supabase.from("plan_states").insert(payload);
      if (!error) return;
      if (error.code === "23505") continue;
      throw new Error("PLAN_SAVE_FAILED");
    }
    const { data, error } = await supabase.from("plan_states").update(payload).eq("owner_hash", ownerHash).eq("updated_at", row.updated_at).select("owner_hash");
    if (error) throw new Error("PLAN_SAVE_FAILED");
    if (data?.length) return;
  }
  throw new Error("PLAN_VERSION_CONFLICT");
}

/*
 * 지원사업 찾기 조건 쓰기 — 이 칸 하나만 바꾸고 나머지(사업 · 문서 · 지운 기록)는 원본 그대로 다시 쓴다. 병합 저장(savePlanState)은 이 칸을 서버 값 그대로 두므로 쓰는 길은 여기 하나.
 * 저장 한 번 = 원본 읽기 → 칸 바꾸기 → 읽은 때(updated_at)가 같을 때만 쓰기(다른 저장이 끼면 다시). 숨긴(격리) 사업 · 사업 정보는 원본 그대로 돌려놓는다(savePlanState 와 같은 방식).
 * 빈 조건이면 칸을 지운다. 규칙 시험: scripts/rule-support-finder.test.ts
 */
export async function saveSupportProfile(ownerHash: string, input: StartupProfile): Promise<void> {
  const profile = parseStartupProfile(input);
  const withProfile = (stored: ServerPlanState): ServerPlanState => {
    const { supportProfile: _old, ...rest } = stored;
    return { ...rest, ...supportProfileOf(profile) };
  };
  const supabase = getServerSupabase();
  if (!supabase) {
    if (planAccountLinkingEnabled() && memoryClaims.has(ownerHash)) throw new Error("PLAN_OWNER_CHANGED");
    memoryStore.set(ownerHash, structuredClone(withProfile(normalizeState(memoryStore.get(ownerHash) ?? EMPTY))));
    return;
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const [{ data: row, error: readError }, quarantine] = await Promise.all([
      supabase.from("plan_states").select("data,updated_at").eq("owner_hash", ownerHash).maybeSingle(),
      readPlanQuarantine(ownerHash),
    ]);
    if (readError) throw new Error("PLAN_LOAD_FAILED");
    const next = withProfile(normalizeState(row?.data as Partial<ServerPlanState> | undefined));
    if (quarantine.profileBlocked && row?.data) {
      const original = row.data as ServerPlanState;
      next.business = original.business;
      next.plans = next.plans.map(plan => quarantine.blockedPlanIds.includes(plan.id) ? original.plans.find(item => item.id === plan.id)! : plan);
    }
    const active = next.plans.find((p) => p.id === next.activePlanId) ?? next.plans[0];
    const title = next.business.name || active?.title || "새 플랜", planType = active?.planType || "창업 초기 · 사업계획서";
    if (planAccountLinkingEnabled()) {
      const { data, error } = await supabase.rpc("commit_plan_state", { p_owner_hash: ownerHash, p_expected_at: row?.updated_at ?? null, p_data: next, p_title: title, p_plan_type: planType });
      if (error) throw new Error("PLAN_SAVE_FAILED");
      if (data === "saved") return;
      if (data === "transferred") throw new Error("PLAN_OWNER_CHANGED");
      if (data === "conflict") continue;
      throw new Error("PLAN_SAVE_FAILED");
    }
    const payload = { owner_hash: ownerHash, title, plan_type: planType, data: next, updated_at: new Date(Math.max(Date.now(), Date.parse(row?.updated_at ?? "") + 1 || 0)).toISOString() };
    if (!row) {
      const { error } = await supabase.from("plan_states").insert(payload);
      if (!error) return;
      if (error.code === "23505") continue;
      throw new Error("PLAN_SAVE_FAILED");
    }
    const { data, error } = await supabase.from("plan_states").update(payload).eq("owner_hash", ownerHash).eq("updated_at", row.updated_at).select("owner_hash");
    if (error) throw new Error("PLAN_SAVE_FAILED");
    if (data?.length) return;
  }
  throw new Error("PLAN_VERSION_CONFLICT");
}
