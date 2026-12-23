// 플랜 빌더 클라이언트 스토어 — 사업 1개 + 플랜 여러 개 구조.
// 로컬(localStorage) 캐시 + 서버(plan_states) 동기화.

import { sampleLaunchAnswers } from "./sample-launch";
import { chaptersForType, sectionKey, type PlanSectionStatus } from "./blueprint";
import type { SampleDoc } from "./samples";
import { isSamplePlan } from "./sample-id";
import { filterQuarantinedCache, parseQuarantineNotice, quarantineChangesCache, readQuarantineNotice } from "./quarantine-cache";
import { fetchWithTimeout } from "../client/user-error";
import { backupBeforeHiding, deviceHiddenBefore, rememberHiddenBefore, visiblePlanState } from "../visibility/hidden-before";
import { wipeAccountGroup, wipeAccountKeys } from "../client/device-keys";
import { dropDoneOneShots } from "../client/one-shot-open";
import { talkValueStays } from "../talk/device-owner";

export { isSamplePlan };

const KEY = "oneul-plan-demo-v1";
const OWNER_KEY = "oneul-plan-cache-owner";
let ownerEpoch = 0;
const ownerListeners = new Set<() => void>();

export function planOwnerEpoch() { return ownerEpoch; }
export function subscribePlanOwnerChange(listener: () => void) {
  ownerListeners.add(listener);
  return () => { ownerListeners.delete(listener); };
}
function invalidateMountedOwner(next: string | null = null) {
  ownerEpoch++;
  // 이 신호에 화면이 스스로 새로 불러온다(화면 틀 PlanShell · 아래의 새로 불러오기) — 이 화면이 이미 한 '한 번 하는 지시'(새 대화 ?new=1)는 알리기 전에 주소에서 뺀다.
  // 안 빼면 새로 불러온 화면이 그 지시를 지금 계정에게 다시 한다: 앞 계정이 연 새 대화가 지금 계정의 사업 전 대화를 비운다(lib/client/one-shot-open.ts)
  // next — 새로 불러온 뒤의 계정을 서버가 확인해 준 때(계정 경계)만 넘어온다: 그 계정이 스스로 한 지시는 남긴다(새로 불러온 화면도 그 계정의 것). 모르면 뺀다
  dropDoneOneShots(undefined, next);
  for (const listener of ownerListeners) listener();
}

function cachedOwnerKey(): string | null {
  try { return localStorage.getItem(OWNER_KEY); } catch { return null; }
}

/*
 * 이 기기 저장본이 어느 로그인 계정의 것인지(서버가 준 accountKey).
 * 계정 연결 기능(ownerKey)이 꺼진 운영에서도 늘 남긴다 — 로그아웃 없이 다른 계정으로 로그인하면
 * 이전 계정의 사업이 새 계정 화면에 보이고 서버에까지 올라가던 문제를 막는다. 비회원 저장본에는 남기지 않는다.
 */
const ACCOUNT_KEY = "oneul-plan-cache-account";
function cachedAccountKey(): string | null {
  try { return localStorage.getItem(ACCOUNT_KEY); } catch { return null; }
}
function writeCachedAccountKey(value: string | null) {
  try {
    if (value) localStorage.setItem(ACCOUNT_KEY, value);
    else localStorage.removeItem(ACCOUNT_KEY);
  } catch { /* 무해 */ }
}
function stateCacheKey() {
  const owner = cachedOwnerKey();
  return owner ? `${KEY}:${owner}` : KEY;
}

/*
 * 이 화면(문서)이 아는 기기 계정 표식(OWNER_KEY · ACCOUNT_KEY) — 문서를 열 때 기기에 있던 값, 그 뒤로는 이 문서가 서버 확인(hydrateFromServer) · 로그아웃(clearLocalState)으로 스스로 고쳐 적은 값.
 * 다른 탭이 표식을 바꾸면 storage 이벤트로 알지만, 브라우저가 보관해 둔 화면(뒤로 가기로 되살아나는 화면)은 그 이벤트를 받지 못한다 — 되살아날 때(pageshow) 지금 표식과 견준다(아래 창 이벤트 묶음).
 * 서버 확인을 한 문서에서는 마지막으로 확인한 계정(verifiedOwnerKey · verifiedAccountKey)과 같은 값이고, 서버에 한 번도 묻지 않은 문서(정적 화면)는 열 때의 표식이 기준이다.
 */
let knownMarks: { owner: string | null; account: string | null } = { owner: null, account: null };
function noteDeviceMarks() {
  knownMarks = { owner: cachedOwnerKey(), account: cachedAccountKey() };
}

/*
 * 기기 저장본을 읽고 쓰는 모든 길(loadState · persist · pushToServer)이 지나는 거르기 — 격리(귀속 확인 중) + 기준 시각 전 사업 숨기기.
 * 기준은 서버가 /api/plan/state 응답의 hiddenBefore 로 알려 준다(lib/visibility/hidden-before.ts). 숨기기 전 기기 사본은 한 번 남긴다(:hidden-backup).
 */
function safeCachedState(state: PlanState): PlanState {
  const raw = localStorage.getItem(`${stateCacheKey()}:quarantine`);
  const allowed = filterQuarantinedCache(state, raw ? readQuarantineNotice(JSON.parse(raw)) : null, EMPTY_BUSINESS);
  const visible = visiblePlanState(allowed, deviceHiddenBefore(), EMPTY_BUSINESS);
  if (visible !== allowed) backupBeforeHiding(stateCacheKey(), localStorage.getItem(stateCacheKey()));
  return visible;
}

function applyQuarantineNotice(value: unknown) {
  const q = readQuarantineNotice(value);
  if (!q) return;
  const key = stateCacheKey();
  const encoded = JSON.stringify(q);
  const previousRaw = localStorage.getItem(`${key}:quarantine`);
  if (previousRaw === encoded) return;
  const raw = localStorage.getItem(key);
  // Preserve the original local draft before hiding it; never clear an owner's storage.
  if (raw && (q.profileBlocked || q.blockedPlanIds.length)) {
    const backup = `${key}:quarantine-backup:${q.revision}`;
    if (!localStorage.getItem(backup)) localStorage.setItem(backup, raw);
  }
  localStorage.setItem(`${key}:quarantine`, encoded);
  // 가리는 대상이 그대로면(첫 방문의 빈 안내 포함) 화면을 다시 불러오지 않는다 — PlanShell 이 이 신호에 새로고침한다
  if (quarantineChangesCache(parseQuarantineNotice(previousRaw), q)) invalidateMountedOwner();
}

export interface StoredSection {
  markdown: string;
  html: string;
  generatedAt: string;
  coachRevision?: number;
  /** 사용자가 직접 손댄 본문인지 — 다시 생성할 때 경고한다 */
  edited?: boolean;
  /** 잠금. 켜져 있으면 다시 생성이 덮어쓰지 못한다 */
  locked?: boolean;
  /** 덮어쓰기 직전 본문 — 한 번은 되돌릴 수 있게 */
  previous?: { markdown: string; html: string };
}

/** 사업 정보 — 모든 플랜·섹션의 공통 맥락. 사업은 하나만 유지한다. */
export interface BusinessProfile {
  name: string;
  description: string;
  role: string;
  industry: string;
  region: string;
  stage: string;
}

export const EMPTY_BUSINESS: BusinessProfile = {
  name: "",
  description: "",
  role: "",
  industry: "",
  region: "",
  stage: "",
};

/** 개별 플랜 — 하나의 사업 아래 여러 개 만들 수 있다. */
export interface Plan {
  id: string;
  title: string;
  planType: string;
  createdAt: string;
  updatedAt: string;
  sections: Record<string, StoredSection>; // key = `${chapterId}/${sectionId}`
  /** 섹션별 질문 답변 (생성 전에도 보존) */
  answers: Record<string, Record<string, unknown>>;
  /** 답변을 이어받아 만든 플랜이면 출처 — 화면이 "왜 미리 채워져 있는지" 설명하는 데 쓴다 */
  inheritedFrom?: { title: string; count: number };
}

export interface PlanState {
  business: BusinessProfile;
  plans: Plan[];
  /** 현재 작업 중인 플랜 id */
  activePlanId: string | null;
}

const EMPTY_STATE: PlanState = {
  business: { ...EMPTY_BUSINESS },
  plans: [],
  activePlanId: null,
};

function newId(): string {
  return `plan_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

/** 구버전(플랜 1개) 데이터를 새 구조로 옮긴다. */
function migrate(parsed: Record<string, unknown>): PlanState {
  // 이미 새 구조
  if (Array.isArray(parsed.plans)) {
    const plans = (parsed.plans as Plan[]).map((p) => ({
      id: p.id || newId(),
      title: p.title || "새 플랜",
      planType: p.planType || "창업 초기 · 사업계획서",
      createdAt: p.createdAt || new Date().toISOString(),
      updatedAt: p.updatedAt || new Date().toISOString(),
      sections: p.sections || {},
      answers: p.answers || {},
      ...(p.inheritedFrom ? { inheritedFrom: p.inheritedFrom } : {}),
    }));
    return {
      business: { ...EMPTY_BUSINESS, ...((parsed.business as Partial<BusinessProfile>) || {}) },
      plans,
      activePlanId: (parsed.activePlanId as string) || plans[0]?.id || null,
    };
  }
  // 구버전: title/planType/sections가 최상위에 있던 형태
  const hasOld = parsed.title || parsed.sections;
  if (!hasOld) return { ...EMPTY_STATE, business: { ...EMPTY_BUSINESS } };
  const now = new Date().toISOString();
  const plan: Plan = {
    id: newId(),
    title: (parsed.title as string) || "새 플랜",
    planType: (parsed.planType as string) || "창업 초기 · 사업계획서",
    createdAt: now,
    updatedAt: now,
    sections: (parsed.sections as Record<string, StoredSection>) || {},
    answers: {},
  };
  return {
    business: { ...EMPTY_BUSINESS, ...((parsed.business as Partial<BusinessProfile>) || {}) },
    plans: [plan],
    activePlanId: plan.id,
  };
}

/*
 * 샘플 본문(약 0.9MB)은 화면에서만 불러온다(2026-11-30).
 * 이 저장소는 로그인 창 · 고객센터 위젯을 거쳐 홈을 포함한 모든 화면의 서버 렌더에 들어가, 서버가 첫 요청마다 샘플 본문까지 읽었다.
 * 서버 렌더는 기기 저장본이 없어 샘플을 그리지 않는다(샘플 있음/없음의 서버 HTML이 같은 것을 확인함) — 묶음 도구가 서버 쪽에서
 * typeof window 를 "undefined"로 바꿔 아래 require 를 지우므로 서버 묶음에 들어가지 않는다.
 */
/** 화면 쪽에서 샘플 원본(업종 등)을 볼 때도 이 함수를 쓴다 — samples 를 직접 import 하면 서버 묶음에 본문이 다시 들어간다 */
export function sampleDocs(): SampleDoc[] {
  // 한 식(삼항)이어야 묶음 도구가 서버 쪽 require 를 지운다 — if 로 먼저 돌려주면 지우지 못하고 서버 묶음에 따로 남는다
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return typeof window === "undefined" ? [] : (require("./samples") as typeof import("./samples")).SAMPLE_DOCS;
}

/** 샘플 3종을 Plan 모양으로 — 항상 목록 뒤에 붙는 읽기 전용 문서 */
function samplePlans(): Plan[] {
  return sampleDocs().map((d) => ({
    id: d.id,
    title: d.title,
    planType: d.planType,
    createdAt: "2026-01-15T09:00:00.000Z",
    updatedAt: "2026-01-15T09:00:00.000Z",
    sections: Object.fromEntries(
      Object.entries(d.sections).map(([k, v]) => [k, { markdown: v.markdown, html: v.html, generatedAt: "2026-01-15T09:00:00.000Z", locked: true, ...(v.coachRevision != null ? { coachRevision: v.coachRevision } : {}) }]),
    ),
    answers: sampleLaunchAnswers(d.id, d.answers),
  }));
}

function withSamples(state: PlanState): PlanState {
  const own = state.plans.filter((p) => !isSamplePlan(p.id));
  return { ...state, plans: [...own, ...samplePlans()] };
}

export function loadState(): PlanState {
  if (typeof window === "undefined") return withSamples({ ...EMPTY_STATE, business: { ...EMPTY_BUSINESS } });
  try {
    const raw = window.localStorage.getItem(stateCacheKey());
    if (!raw) return withSamples({ ...EMPTY_STATE, business: { ...EMPTY_BUSINESS } });
    return withSamples(safeCachedState(migrate(JSON.parse(raw) as Record<string, unknown>)));
  } catch {
    return withSamples({ ...EMPTY_STATE, business: { ...EMPTY_BUSINESS } });
  }
}

function persist(state: PlanState) {
  if (typeof window === "undefined") return;
  try {
    // 샘플은 화면에만 존재한다 — 저장소에 남기지 않는다
    const clean = safeCachedState({ ...state, plans: state.plans.filter((p) => !isSamplePlan(p.id)) });
    window.localStorage.setItem(stateCacheKey(), JSON.stringify(clean));
  } catch {
    // ignore quota errors
  }
  /* 왼쪽 메뉴의 사업 목록처럼 저장된 사업을 보여 주는 곳이 다시 그리도록 알린다 */
  queueMicrotask(() => { for (const fn of stateListeners) fn(); });
}

const stateListeners = new Set<() => void>();
/** 저장된 사업이 바뀔 때마다 부른다(같은 탭 안). 반환값으로 구독을 끊는다 */
export function subscribePlanState(fn: () => void): () => void {
  stateListeners.add(fn);
  return () => void stateListeners.delete(fn);
}

/*
 * 서버에서 사업 이름이 바뀌었다고 알린다(같은 탭 안) — 대화 화면은 이 기기 저장본을 거치지 않고 서버에 바로 저장해서,
 * 사업 방향이 정리돼 이름이 '새 사업 구상'에서 바뀌어도 왼쪽 목록은 처음 읽은 서버 목록의 옛 이름을 새로고침 전까지 보였다(점검 2026-10-22).
 */
export type PlanTitleNotice = { planId: string; title: string; updatedAt: string };
const titleListeners = new Set<(notice: PlanTitleNotice) => void>();
export function announcePlanTitle(notice: PlanTitleNotice) {
  if (!notice.planId || !notice.title.trim() || isSamplePlan(notice.planId)) return;
  queueMicrotask(() => { for (const fn of titleListeners) fn(notice); });
}
export function subscribePlanTitle(fn: (notice: PlanTitleNotice) => void): () => void {
  titleListeners.add(fn);
  return () => void titleListeners.delete(fn);
}

/*
 * 머리줄 '이름 바꾸기' → 열린 대화 화면에 넘긴다(같은 탭 안). 대화가 있는 사업은 이름이 대화(서버)에 있어서,
 * 이 기기 저장본 제목만 바꾸면 다음 답 저장·사업 방향 정리 때 AI가 지은 이름으로 돌아갔다(점검 2026-11-16).
 * 대화 화면이 받아 '이름 정하기'로 저장하면 true — 받는 화면이 없으면 false(제목만 바꾸고 서버가 확정 이름으로 받는다).
 */
type PlanRenameHandler = (planId: string, title: string) => boolean;
const renameHandlers = new Set<PlanRenameHandler>();
export function requestPlanRename(planId: string, title: string): boolean {
  for (const fn of renameHandlers) { try { if (fn(planId, title)) return true; } catch { /* 다른 화면 오류로 이름 바꾸기를 막지 않는다 */ } }
  return false;
}
export function handlePlanRename(fn: PlanRenameHandler): () => void {
  renameHandlers.add(fn);
  return () => void renameHandlers.delete(fn);
}

/*
 * 사업 이름 바꾸기 — 머리줄 '이름 바꾸기'와 홈페이지의 '사업 이름도 바꿀까요?'가 같은 길을 쓴다.
 * 이 기기 저장본 제목 + 열린 대화(서버의 확정 이름) + 머리줄·왼쪽 목록 알림을 한 번에 한다.
 * 예전엔 홈페이지 쪽이 홈페이지 초안의 이름만 바꿔 머리줄·내 사업 목록에 옛 이름이 남았다(손님 여정 2026-11-30 장면 49·52·71).
 * 이 기기 저장본에 없는 사업이면 false(아무것도 바꾸지 않는다).
 */
export function renameBusiness(planId: string, title: string): boolean {
  const name = title.replace(/\s+/g, " ").trim().slice(0, 100);
  if (!name || readOnlyPlan(planId)) return false;
  renamePlan(planId, name);
  if (loadState().plans.find(item => item.id === planId)?.title !== name) return false;
  requestPlanRename(planId, name);
  announcePlanTitle({ planId, title: name, updatedAt: new Date().toISOString() });
  return true;
}

/** Cache an acknowledged server version without launching another whole-state autosave. */
export function cacheDocumentSection(planId: string, key: string, section: StoredSection, updatedAt: string) {
  const state = loadState();
  const plan = state.plans.find(p => p.id === planId);
  if (!plan || isSamplePlan(planId)) return;
  const existing = plan.sections[key];
  if (existing && existing.generatedAt > section.generatedAt) return;
  plan.sections[key] = section;
  plan.updatedAt = plan.updatedAt > updatedAt ? plan.updatedAt : updatedAt;
  persist(state);
}

/**
 * 현재 활성 플랜 (없으면 null).
 *
 * 활성 id를 잃었을 때 예시 플랜으로 넘어가면 안 된다 — 남의 사업 내용이
 * AI 추천과 본문 생성의 맥락으로 들어간다(꽃집 답변이 싱크대 사업에 나왔다).
 * 내 플랜 중에서만 고르고, 하나도 없을 때만 예시를 본다.
 */
export function activePlan(state?: PlanState): Plan | null {
  const s = state ?? loadState();
  const own = s.plans.filter((p) => !isSamplePlan(p.id));
  const byId = s.activePlanId ? s.plans.find((p) => p.id === s.activePlanId) : undefined;
  if (byId) return byId;
  return own[0] ?? s.plans[0] ?? null;
}

/*
 * 직전에 로그인 상태였는지 기억한다.
 * 로컬 캐시를 지울지 판단하는 유일한 근거 — '로그인했다가 풀린 경우'와
 * '처음부터 로그인하지 않은 경우'를 구분하지 못하면 남의 글을 지우게 된다.
 */
const AUTH_FLAG = "oneul-plan-authed";

export function readAuthFlag(): boolean {
  try {
    return localStorage.getItem(AUTH_FLAG) === "1";
  } catch {
    return false;
  }
}

function writeAuthFlag(value: boolean) {
  try {
    localStorage.setItem(AUTH_FLAG, value ? "1" : "0");
  } catch {
    /* 무해 */
  }
}

/**
 * 로그아웃 시 로컬 캐시 제거 — 다음 사용자에게 이전 계정의 플랜이 보이면 안 된다.
 * 무엇을 지우는지는 기기 저장소 열쇠 표(lib/client/device-keys.json)의 '계정 것'이 정한다 — 사업 저장본 묶음 · 주인/계정 표식 · 문서 초안 · 대화 사본 · 쓰던 대화 입력 …
 * 지우는 열쇠 이름을 여기에 다시 적지 않는다(2026-12-23: 여기 목록에 없던 대화 사본이 로그아웃 뒤에 남아 다음 계정에 보였다 — scripts/rule-device-keys.test.ts)
 * next — 이 비움 뒤 화면이 누구의 것으로 새로 불러와지는지 서버가 확인해 준 때(계정 경계 한 곳)만 그 계정. 로그아웃 · 로그인 풀림은 넘기지 않는다(invalidateMountedOwner)
 */
export function clearLocalState(next: string | null = null) {
  invalidateMountedOwner(next);
  cancelPendingSync();
  hydrationRequest++;
  ownerVerified = false;
  verifiedOwnerKey = null;
  verifiedAccountKey = null;
  accountConfirmed = null;
  wipeAccountKeys("logout");
  writeAuthFlag(false);
  noteDeviceMarks();
}

/** 쓰던 대화 입력 — 표의 한 묶음(conversation-draft) */
function clearConversationDrafts() {
  wipeAccountGroup("conversation-draft");
}

/**
 * 계정 경계 — 서버가 확인해 준 계정이 이 기기 계정 표식과 달라진 순간(다른 계정으로 바뀜 · 로그인 풀림 · 표식 없는 기기의 첫 로그인).
 * 앞 계정이 이 기기에 남긴 것을 표(lib/client/device-keys.json wipe: boundary)대로 지운다. 표식을 새 계정으로 고쳐 적기 전에 부른다.
 *   값마다 주인이 적히는 것(대화 사본 — 표의 stamped)은 주인이 지금 계정인 값만 남긴다 — 대화 화면이 서버 확인보다 먼저 열려 지금 계정 것을 이미 적었을 수 있다(lib/talk/device-owner.ts)
 *   표식 없는 기기의 첫 로그인(previous 가 null)에는 주인이 적히는 것만 본다 — 주인 모를 옛 대화 사본은 지우고, 비회원이 쓰던 것 · 새 계정이 방금 적은 것은 그대로 잇는다(의도한 동작)
 */
function wipeAtAccountBoundary(previous: string | null, next: string | null) {
  wipeAccountKeys("boundary", { firstLogin: previous === null, keep: (_store, _key, value) => talkValueStays(value, next) });
}

/** 사업 정보 저장 (플랜은 유지) */
export function saveBusiness(business: BusinessProfile) {
  const s = loadState();
  s.business = business;
  persist(s);
  void pushToServer();
}

/**
 * 새 플랜 추가 후 활성화 → 생성된 id 반환.
 *
 * 답변은 가장 최근에 손댄 플랜에서 물려받는다. 같은 사업으로 유형만 바꿔
 * 두 번째 플랜을 만들 때, 판매가·고정비·고객 같은 사실 답변을 처음부터
 * 다시 묻지 않기 위해서다. 생성된 본문(sections)은 물려받지 않는다 —
 * 유형이 다르면 같은 답이라도 글이 달라야 하므로 새로 생성한다.
 */
/*
 * 답변이 아닌 가상 섹션 키.
 * __analysis: AI 사업 분석 결과 — 같은 사업이면 물려받는 게 맞다(다시 분석하지 않아도 된다).
 * __review:   사업계획서 검토 결과 — 본문이 다른 새 플랜으로 따라가면 낡은 평가가 최신처럼 보인다.
 * 둘 다 '답변 개수'에는 세지 않는다 — 손님에게 보여 주는 숫자가 부풀기 때문이다.
 */
const VIRTUAL_ANSWER_KEYS = ["__analysis", "__review"];
const NOT_INHERITED_KEYS = ["__review"];

/** 실제로 채워진 답변 수 — 빈 문자열·빈 배열·초기화로 남은 빈 섹션은 세지 않는다 */
function realAnswerCount(p: Plan): number {
  return Object.entries(p.answers ?? {})
    .filter(([key]) => !VIRTUAL_ANSWER_KEYS.includes(key))
    .map(([, sec]) => sec)
    .reduce((n, sec) => {
    return (
      n +
      Object.values(sec ?? {}).filter(
        (v) => v != null && v !== "" && !(Array.isArray(v) && v.length === 0),
      ).length
    );
  }, 0);
}

/** 답변을 물려줄 플랜 — 진짜 답변이 1개 이상 있는 것 중 가장 최근 */
function pickDonor(s: PlanState): Plan | undefined {
  return s.plans
    .filter((p) => !isSamplePlan(p.id) && realAnswerCount(p) > 0)
    .sort((a, b) => (b.updatedAt || "").localeCompare(a.updatedAt || ""))[0];
}

export function createPlan(planType: string, title?: string, opts?: { inheritAnswers?: boolean }): string {
  const s = loadState();
  const now = new Date().toISOString();
  const donor = opts?.inheritAnswers === false ? undefined : pickDonor(s);
  const inherited: Plan["answers"] = donor ? JSON.parse(JSON.stringify(donor.answers)) : {};
  // 검토 결과는 그 문서의 본문에 대한 평가다 — 새 문서로 따라오면 안 된다
  for (const key of NOT_INHERITED_KEYS) delete inherited[key];
  const plan: Plan = {
    id: newId(),
    title: title || s.business.name || "새 플랜",
    planType,
    createdAt: now,
    updatedAt: now,
    sections: {},
    answers: inherited,
    ...(donor ? { inheritedFrom: { title: donor.title, count: realAnswerCount(donor) } } : {}),
  };
  s.plans.push(plan);
  s.activePlanId = plan.id;
  persist(s);
  void pushToServer();
  return plan.id;
}

/** 답변을 물려줄 수 있는 기존 플랜(가장 최근) — 새 플랜 만들 때 선택지를 보여줄지 판단용 */
export function answerDonor(): { title: string; planType: string; count: number } | null {
  const donor = pickDonor(loadState());
  if (!donor) return null;
  return { title: donor.title, planType: donor.planType, count: realAnswerCount(donor) };
}

/**
 * 예시(샘플) 플랜은 저장 대상이 아니다.
 * 모든 쓰기 함수(답변·본문·잠금·되돌리기·이름·복제·삭제)가 여기서 먼저 걸러진다 —
 * 화면에서 버튼을 감추는 것과 별개로, 저장 계층에서 한 번 더 막는다.
 */
function readOnlyPlan(planId: string | null | undefined): boolean {
  return isSamplePlan(planId);
}

/** 작업할 플랜 전환 — 샘플도 열람은 가능하다(저장·전송에서는 걷어낸다) */
export function setActivePlan(planId: string) {
  const s = loadState();
  if (!s.plans.some((p) => p.id === planId)) return;
  // 이미 그 사업이면 아무것도 올리지 않는다 — 화면을 열 때마다 전체 상태를 올려 서버의 계획서 작성과 부딪혔다
  if (s.activePlanId === planId) return;
  s.activePlanId = planId;
  persist(s);
  if (!isSamplePlan(planId)) void pushToServer();
}

/** 플랜 삭제 — 서버는 병합 저장이라, 삭제는 명시적 DELETE로 알려야 지워진다. */
/*
 * 이 기기에서 지운 사업 — 서버가 지운 것을 확인하기 전에 늦게 온 목록·다른 탭이 되살리지 않게 잠시 기억한다.
 * (서버도 지운 사업 번호를 남겨 다른 기기의 옛 사본을 받지 않는다)
 */
const LOCAL_DELETED_KEY = "plan-builder-deleted-ids";
function localDeletedIds(): string[] {
  try { const value = JSON.parse(localStorage.getItem(LOCAL_DELETED_KEY) || "[]"); return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string").slice(-50) : []; } catch { return []; }
}
/** 이 기기(다른 탭 포함)에서 지운 사업 번호 — 왼쪽 목록이 서버의 옛 목록으로 지운 사업을 되살리지 않게 */
export function locallyDeletedPlanIds(): string[] {
  return localDeletedIds();
}
/*
 * 이 사업이 지워졌는지 — 이 기기·다른 탭에서 지웠거나 서버가 지운 사업 번호로 알고 있을 때만 true.
 * 목록에 없을 뿐이면(다른 기기에서 만든 사업, 연결 실패) 지웠다고 하지 않는다.
 */
export async function planWasDeleted(planId: string): Promise<boolean> {
  if (isSamplePlan(planId)) return false;
  if (localDeletedIds().includes(planId)) return true;
  try {
    const res = await fetchWithTimeout("/api/plan/state", { cache: "no-store" });
    if (!res.ok) return false;
    const body = (await res.json()) as { deletedPlanIds?: unknown };
    return Array.isArray(body.deletedPlanIds) && body.deletedPlanIds.includes(planId);
  } catch { return false; }
}
function rememberDeleted(planId: string) {
  try { localStorage.setItem(LOCAL_DELETED_KEY, JSON.stringify([...localDeletedIds().filter(id => id !== planId), planId].slice(-50))); } catch { /* 이번 화면에서만 */ }
}

export function deletePlan(planId: string) {
  if (readOnlyPlan(planId)) return;
  // 지금 오가는 서버 불러오기는 버린다 — 지우기 전 목록이 늦게 오면 이 사업을 되살렸다
  hydrationRequest++;
  rememberDeleted(planId);
  const s = loadState();
  s.plans = s.plans.filter((p) => p.id !== planId);
  if (s.activePlanId === planId) s.activePlanId = s.plans[0]?.id ?? null;
  persist(s);
  const owner = cachedOwnerKey();
  void fetch(`/api/plan/state?planId=${encodeURIComponent(planId)}${owner ? `&ownerKey=${encodeURIComponent(owner)}` : ""}`, { method: "DELETE" }).catch(() => {});
  void pushToServer();
}

/**
 * 플랜 복제 — 답변과 생성 결과를 그대로 가진 사본을 만든다.
 * 유형만 바꿔 다른 형태의 계획서를 만들 때 쓴다.
 */
export function duplicatePlan(planId: string, options?: { title?: string; planType?: string }): string | null {
  if (readOnlyPlan(planId)) return null;
  const s = loadState();
  const src = s.plans.find((p) => p.id === planId);
  if (!src) return null;
  const now = new Date().toISOString();
  const copy: Plan = {
    id: newId(),
    title: options?.title || `${src.title} (사본)`,
    planType: options?.planType || src.planType,
    createdAt: now,
    updatedAt: now,
    sections: JSON.parse(JSON.stringify(src.sections ?? {})),
    answers: JSON.parse(JSON.stringify(src.answers ?? {})),
  };
  s.plans.push(copy);
  s.activePlanId = copy.id;
  persist(s);
  void pushToServer();
  return copy.id;
}

/** 플랜 이름 변경 */
export function renamePlan(planId: string, title: string) {
  if (readOnlyPlan(planId)) return;
  const s = loadState();
  const p = s.plans.find((x) => x.id === planId);
  if (!p) return;
  p.title = title;
  p.updatedAt = new Date().toISOString();
  persist(s);
  void pushToServer();
}

/** 활성 플랜의 섹션 답변 불러오기 */
export function loadAnswers(key: string, state?: PlanState): Record<string, unknown> {
  const p = activePlan(state);
  return p?.answers?.[key] ?? {};
}

/*
 * 저장 대상 플랜을 정한다.
 *
 * planId를 준 호출은 '그 플랜'에만 쓴다. 비동기로 끝나는 일(본문 생성)은
 * 시작할 때와 끝날 때의 활성 플랜이 다를 수 있고, 그때 활성 플랜에 쓰면
 * 다른 사업의 문서에 남의 본문이 들어간다. 못 찾으면 쓰지 않는다.
 */
function targetPlan(state: PlanState, planId?: string): Plan | null {
  if (planId) return state.plans.find((p) => p.id === planId) ?? null;
  return activePlan(state);
}

/**
 * 섹션 답변 저장 (생성 전에도 보존).
 * 저장하지 못하면 false — 호출부가 '저장됨'이라고 잘못 알리지 않도록.
 */
export function saveAnswers(key: string, answers: Record<string, unknown>, planId?: string): boolean {
  const s = loadState();
  const p = targetPlan(s, planId);
  if (!p || readOnlyPlan(p.id)) return false;
  if (!p.answers) p.answers = {};
  p.answers[key] = answers;
  p.updatedAt = new Date().toISOString();
  persist(s);
  void pushToServer();
  return true;
}

/** 답변이 하나라도 있는 섹션 키 목록 (작성 중 표시용) */
export function answeredSectionKeys(state?: PlanState): string[] {
  const p = activePlan(state);
  if (!p?.answers) return [];
  return Object.entries(p.answers)
    .filter(([, a]) => a && Object.values(a).some((v) => v != null && v !== "" && !(Array.isArray(v) && v.length === 0)))
    .map(([k]) => k);
}

/** 활성 플랜에 섹션 생성 결과 저장 */
/**
 * 섹션 본문을 저장한다.
 * 활성 플랜이 없으면 저장할 곳이 없으므로 false를 돌려준다 —
 * 호출부가 '저장됨'이라고 잘못 알리지 않도록.
 */
export function saveSection(
  key: string,
  markdown: string,
  html: string,
  options?: {
    /** 사용자가 직접 고친 저장인지 (AI 생성이면 false) */
    edited?: boolean;
    /** 덮어쓰기 전 본문을 되돌리기용으로 남길지 */
    keepPrevious?: boolean;
    /** 이 플랜에만 저장한다 — 생성이 끝날 때 활성 플랜이 바뀌어 있을 수 있다 */
    planId?: string;
  },
): boolean {
  const s = loadState();
  const p = targetPlan(s, options?.planId);
  // 예시 플랜은 저장 대상이 아니다 — 조용히 사라지는 대신 실패를 알린다
  if (!p || readOnlyPlan(p.id)) return false;
  const before = p.sections[key];
  p.sections[key] = {
    markdown,
    html,
    generatedAt: new Date().toISOString(),
    edited: options?.edited ?? false,
    coachRevision: before?.coachRevision,
    // 잠금은 본문을 갈아끼워도 유지된다
    locked: before?.locked,
    previous:
      options?.keepPrevious && before
        ? { markdown: before.markdown, html: before.html }
        : before?.previous,
  };
  p.updatedAt = new Date().toISOString();
  persist(s);
  void pushToServer();
  return true;
}

/** 섹션 잠금 토글. 잠긴 섹션은 다시 생성이 덮어쓰지 못한다. */
export function toggleSectionLock(key: string): boolean {
  const s = loadState();
  const p = activePlan(s);
  const sec = p?.sections[key];
  if (!p || readOnlyPlan(p.id) || !sec) return false;
  sec.locked = !sec.locked;
  p.updatedAt = new Date().toISOString();
  persist(s);
  void pushToServer();
  return sec.locked;
}

/** 직전 본문으로 한 번 되돌린다. 되돌릴 게 없으면 null. */
export function restorePreviousSection(key: string): StoredSection | null {
  const s = loadState();
  const p = activePlan(s);
  const sec = p?.sections[key];
  if (!p || readOnlyPlan(p.id) || !sec?.previous) return null;
  const restored: StoredSection = {
    markdown: sec.previous.markdown,
    html: sec.previous.html,
    generatedAt: new Date().toISOString(),
    edited: true,
    locked: sec.locked,
  };
  p.sections[key] = restored;
  p.updatedAt = new Date().toISOString();
  persist(s);
  void pushToServer();
  return restored;
}

/**
 * 앞선 섹션들의 생성 결과 요약 — 뒤 섹션 생성 시 일관성 유지용.
 * blueprint 순서상 현재 섹션보다 앞에 있는 것만, 각 400자로 잘라 최대 6개.
 */
export function priorSectionsSummary(currentKey: string, state?: PlanState): string {
  const p = activePlan(state);
  if (!p) return "";
  const ordered: Array<{ key: string; title: string }> = [];
  for (const ch of chaptersForType(p.planType)) {
    for (const sec of ch.sections) {
      ordered.push({ key: sectionKey(ch.id, sec.id), title: `${ch.title} · ${sec.title}` });
    }
  }
  const idx = ordered.findIndex((o) => o.key === currentKey);
  if (idx <= 0) return "";
  const prior = ordered
    .slice(0, idx)
    .filter((o) => p.sections[o.key])
    .slice(-6); // 가장 가까운 앞 섹션 6개
  if (!prior.length) return "";
  return prior
    .map((o) => {
      const md = p.sections[o.key].markdown
        .replace(/^#+\s*/gm, "")
        .replace(/\|/g, " ")
        .replace(/\n{2,}/g, "\n")
        .trim()
        .slice(0, 400);
      return `▸ ${o.title}\n${md}`;
    })
    .join("\n\n");
}

/** AI 프롬프트에 넣을 사업 맥락 문자열 */
export function businessContext(business?: BusinessProfile): string {
  const b = business ?? loadState().business;
  const lines: string[] = [];
  if (b.name) lines.push(`사업명: ${b.name}`);
  if (b.description) lines.push(`사업 설명: ${b.description}`);
  if (b.industry) lines.push(`업종: ${b.industry}`);
  if (b.region) lines.push(`지역: ${b.region}`);
  if (b.role) lines.push(`대표자 역할: ${b.role}`);
  if (b.stage) lines.push(`진행 단계: ${b.stage}`);
  return lines.join("\n");
}

/** 섹션 상태 맵 (활성 플랜 기준) */
export function planStatuses(state?: PlanState): Record<string, PlanSectionStatus> {
  const p = activePlan(state);
  const out: Record<string, PlanSectionStatus> = {};
  if (!p) return out;
  for (const key of Object.keys(p.sections)) out[key] = "done";
  return out;
}

/** 활성 플랜의 생성 섹션을 blueprint 순서로 조립 */
export function assembleSections(state?: PlanState): Array<{
  key: string;
  chapterTitle: string;
  sectionTitle: string;
  markdown: string;
  html: string;
}> {
  const p = activePlan(state);
  const out: Array<{ key: string; chapterTitle: string; sectionTitle: string; markdown: string; html: string }> = [];
  if (!p) return out;
  for (const chapter of chaptersForType(p.planType)) {
    for (const section of chapter.sections) {
      const key = sectionKey(chapter.id, section.id);
      const stored = p.sections[key];
      if (stored) {
        out.push({
          key,
          chapterTitle: chapter.title,
          sectionTitle: section.title,
          markdown: stored.markdown,
          html: stored.html,
        });
      }
    }
  }
  return out;
}

// ── 서버 동기화 ──

/** 현재 로컬 상태를 서버에 저장(fire-and-forget) */
/*
 * 서버 저장.
 *
 * 원래 상태는 계정(서버)에 있다. 브라우저 저장분은 잠깐 들고 있는 사본일
 * 뿐이다 — 기기를 바꾸면 따라오지 않기 때문이다.
 *
 * 예전에는 fire-and-forget이었다. 응답 코드조차 보지 않아서 500이든
 * 401이든 성공으로 쳤고, 실패하면 아무도 몰랐다. 이제는
 *  - 한 번에 하나씩만 보낸다(빠른 두 번의 저장이 뒤바뀌어 덮어쓰지 않게)
 *  - 실패하면 물러났다가 다시 시도한다
 *  - 지금 저장 상태를 화면이 물어볼 수 있다
 */
export type PlanSyncStatus = "idle" | "saving" | "saved" | "offline";

let syncStatus: PlanSyncStatus = "idle";
let pushInFlight = false;
let pushQueued = false;
/* 보내는 중에 들어온 요청들 — 뒤이어 나갈 저장의 결과를 함께 받는다 */
let queuedWaiters: Array<(ok: boolean) => void> = [];
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retryDelay = 2000;
let syncEpoch = 0;
let activePush: AbortController | null = null;
let ownerVerified = false;
let verifiedOwnerKey: string | null = null;
/** 마지막으로 확인한 로그인 계정 — 다른 탭이 다른 계정으로 바꿨으면 이 탭은 올리지 않는다 */
let verifiedAccountKey: string | null = null;
let hydrationRequest = 0;
/** 서버가 이 화면(문서)에서 확인해 준 지금 계정(비회원이면 key null) — 아직 확인이 없으면 null. confirmedAccount(아래)가 읽는다 */
let accountConfirmed: { key: string | null } | null = null;
/** 지금 오가는 서버 확인(hydrateFromServer)의 수 · 그것이 끝나기를 기다리는 쪽 */
let hydrating = 0;
const hydrateWaiters: Array<() => void> = [];
const syncListeners = new Set<() => void>();

function cancelPendingSync() {
  syncEpoch++;
  activePush?.abort();
  activePush = null;
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  retryDelay = 2000;
  pushInFlight = false;
  pushQueued = false;
  const waiters = queuedWaiters;
  queuedWaiters = [];
  waiters.forEach(resolve => resolve(false));
  setSync("idle");
}

function setSync(next: PlanSyncStatus) {
  if (syncStatus === next) return;
  syncStatus = next;
  for (const fn of syncListeners) fn();
}

/** 지금 저장 상태 — 화면이 '저장 안 됨'을 알릴 수 있게 */
export function planSyncStatus(): PlanSyncStatus {
  return syncStatus;
}

export function subscribePlanSync(fn: () => void): () => void {
  syncListeners.add(fn);
  return () => void syncListeners.delete(fn);
}

function payload() {
  const state = loadState();
  // 예시는 계정 것이 아니다 — 올리지 않는다
  return { ...state, plans: state.plans.filter((p) => !isSamplePlan(p.id)), ...(verifiedOwnerKey ? { ownerKey: verifiedOwnerKey } : {}) };
}

function scheduleRetry() {
  if (retryTimer) return;
  retryTimer = setTimeout(() => {
    retryTimer = null;
    void pushToServer();
  }, retryDelay);
  // 계속 실패하면 간격을 늘린다 — 끊긴 망을 계속 두드리지 않는다
  retryDelay = Math.min(retryDelay * 2, 60_000);
}

export async function pushToServer(): Promise<boolean> {
  if (typeof window === "undefined") return false;
  /*
   * 이미 보내는 중이면 끝난 뒤 한 번만 더 보낸다(순서가 뒤바뀌지 않게).
   * 이때 false를 돌려주면 '실패'와 구분이 안 된다 — 뒤이어 나갈 저장의
   * 결과를 기다렸다가 그대로 알려준다.
   */
  if (pushInFlight) {
    pushQueued = true;
    return new Promise<boolean>((resolve) => queuedWaiters.push(resolve));
  }
  pushInFlight = true;
  const epoch = syncEpoch;
  setSync("saving");
  try {
    // 다른 탭에서 다른 계정으로 로그인했으면 이 탭의 옛 화면 내용을 새 계정에 올리지 않는다 — 먼저 지금 계정을 다시 확인한다
    if (cachedAccountKey() !== verifiedAccountKey) ownerVerified = false;
    if (!ownerVerified) {
      await hydrateFromServer(false);
      if (epoch !== syncEpoch) return false;
      if (!ownerVerified) throw new Error("PLAN_OWNER_UNVERIFIED");
    }
    if (cachedOwnerKey() !== verifiedOwnerKey) throw new Error("PLAN_OWNER_CHANGED");
    if (cachedAccountKey() !== verifiedAccountKey) { ownerVerified = false; throw new Error("PLAN_ACCOUNT_CHANGED"); }
    activePush = new AbortController();
    const res = await fetch("/api/plan/state", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload()),
      signal: activePush.signal,
    });
    if (epoch !== syncEpoch) return false;
    if (res.status === 409) {
      const body = await res.json().catch(() => ({}));
      if (["PLAN_OWNER_CHANGED", "PLAN_QUARANTINED"].includes(body.error?.code)) {
        invalidateMountedOwner();
        cancelPendingSync();
        ownerVerified = false;
        await hydrateFromServer(false);
        if (typeof window.location?.reload === "function") window.location.reload();
        return false;
      }
    }
    if (!res.ok) throw new Error(`PLAN_STATE_${res.status}`);
    if (retryTimer) clearTimeout(retryTimer);
    retryTimer = null;
    retryDelay = 2000;
    setSync("saved");
    return true;
  } catch {
    if (epoch !== syncEpoch) return false;
    setSync("offline");
    scheduleRetry();
    return false;
  } finally {
    if (epoch === syncEpoch) {
      activePush = null;
      pushInFlight = false;
      if (pushQueued) {
        pushQueued = false;
        const waiters = queuedWaiters;
        queuedWaiters = [];
        void pushToServer().then((result) => waiters.forEach((resolve) => resolve(result)));
      } else if (queuedWaiters.length) {
        const waiters = queuedWaiters;
        queuedWaiters = [];
        waiters.forEach((resolve) => resolve(syncStatus === "saved"));
      }
    }
  }
}

/*
 * 이 화면(문서)이 그려진 뒤 계정이 바뀌었다 — 열린 화면을 무효로 하고(구독자: 쓰던 편집기 · PlanShell), 오가던 저장 · 서버 확인을 버리고, 앞 계정이 쓰던 대화 입력을 지운 뒤 화면을 새로 불러온다.
 * 부르는 곳(아래): 다른 탭이 계정 표식을 바꿈(storage) · 보관돼 있던 화면이 되살아남(pageshow) · 서버가 '이 화면의 주인은 지금 계정이 아니다'라고 답함(recheckScreenOwner)
 */
function reloadForAnotherAccount() {
  invalidateMountedOwner();
  cancelPendingSync();
  ownerVerified = false;
  verifiedOwnerKey = null;
  accountConfirmed = null;
  hydrationRequest++;
  clearConversationDrafts();
  if (typeof window.location?.reload === "function") window.location.reload();
}

/*
 * 화면을 떠날 때 마지막 한 번 — fetch는 문서가 사라지면 취소되므로
 * 종료 시점에도 살아남는 sendBeacon으로 보낸다.
 */
if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  const flush = () => {
    if (syncStatus === "saved" || syncStatus === "idle") return;
    if (!ownerVerified || cachedOwnerKey() !== verifiedOwnerKey || cachedAccountKey() !== verifiedAccountKey) return;
    try {
      navigator.sendBeacon?.(
        "/api/plan/state?beacon=1",
        new Blob([JSON.stringify(payload())], { type: "application/json" }),
      );
    } catch {
      /* 무해 */
    }
  };
  noteDeviceMarks();
  window.addEventListener("pagehide", flush);
  window.addEventListener("storage", (event: StorageEvent) => {
    if (event.key === `${stateCacheKey()}:quarantine` && event.oldValue !== event.newValue) {
      // 다른 탭이 빈 안내를 처음 적은 것처럼 가리는 대상이 같으면 이 탭은 그대로 둔다
      if (!quarantineChangesCache(parseQuarantineNotice(event.oldValue), parseQuarantineNotice(event.newValue))) return;
      invalidateMountedOwner();
      cancelPendingSync();
      ownerVerified = false;
      void hydrateFromServer(false);
      return;
    }
    // 다른 탭이 계정(OWNER_KEY·ACCOUNT_KEY)을 바꾸면 이 탭도 지금 계정으로 다시 불러온다
    if (event.key !== null && ((event.key !== OWNER_KEY && event.key !== ACCOUNT_KEY) || event.oldValue === event.newValue)) return;
    reloadForAnotherAccount();
  });
  /*
   * 뒤로 가기로 브라우저가 되살린 화면(pageshow 의 persisted 가 참) — 보관돼 있던 동안에는 위 storage 이벤트를 받지 못했다.
   * 이 화면이 아는 표식(= 마지막으로 확인한 계정)과 지금 기기의 계정 표식이 다르면 storage 가지와 같은 일을 한다. 같으면 아무 일도 하지 않는다
   * (새로 고친 화면은 보관본이 아니므로 되풀이하지 않는다 · 보통의 화면 열기(persisted 거짓)는 보지 않는다). 규칙 시험: scripts/plan-account-switch.test.ts · scripts/plan-cache-owner.test.ts
   */
  window.addEventListener("pageshow", (event: PageTransitionEvent) => {
    if (!event.persisted) return;
    if (cachedOwnerKey() === knownMarks.owner && cachedAccountKey() === knownMarks.account) return;
    reloadForAnotherAccount();
  });
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") flush();
    });
  }
}

/**
 * 같은 플랜의 서버본과 로컬본을 합친다.
 * 통째로 덮어쓰면 아직 업로드되지 않은 최신 섹션이 사라진다 —
 * 섹션은 키별 생성 시각으로, 답변은 섹션 키 단위로 최신 쪽을 남긴다.
 */
function mergePlan(serverPlan: Plan, localPlan: Plan): Plan {
  const localNewer = (localPlan.updatedAt || "") > (serverPlan.updatedAt || "");
  const base = localNewer ? localPlan : serverPlan;
  const other = localNewer ? serverPlan : localPlan;

  const sections: Record<string, StoredSection> = { ...(other.sections ?? {}) };
  for (const [key, sec] of Object.entries(base.sections ?? {})) {
    const prev = sections[key];
    // 어느 쪽에 있든 '나중에 만든 본문'이 이긴다
    if (!prev || (sec.generatedAt || "") >= (prev.generatedAt || "")) sections[key] = sec;
  }

  return {
    ...base,
    sections,
    answers: { ...(other.answers ?? {}), ...(base.answers ?? {}) },
    updatedAt: localNewer ? localPlan.updatedAt : serverPlan.updatedAt,
  };
}

/** 서버 상태와 로컬 상태를 합친 결과 */
function mergeStates(server: PlanState, local: PlanState): PlanState {
  const ownOf = (s: PlanState) => s.plans.filter((p) => !isSamplePlan(p.id));
  const byId = new Map<string, Plan>();
  for (const p of ownOf(server)) byId.set(p.id, p);
  for (const p of ownOf(local)) {
    const fromServer = byId.get(p.id);
    byId.set(p.id, fromServer ? mergePlan(fromServer, p) : p);
  }
  const plans = [...byId.values()].sort((a, b) => (a.createdAt || "").localeCompare(b.createdAt || ""));

  // 지금 보고 있는 플랜(샘플 포함)을 그대로 유지한다 — 화면이 다른 문서로 튀지 않게
  const keepActive =
    local.activePlanId && (isSamplePlan(local.activePlanId) || byId.has(local.activePlanId))
      ? local.activePlanId
      : server.activePlanId && byId.has(server.activePlanId)
        ? server.activePlanId
        : plans[0]?.id ?? null;

  return {
    business: local.business.name ? local.business : server.business,
    plans,
    activePlanId: keepActive,
  };
}

/** 서버에 없는 로컬 내용이 남아 있는지 — 있으면 업로드해야 한다 */
function stateSignature(s: PlanState): string {
  return s.plans
    .filter((p) => !isSamplePlan(p.id))
    .map((p) => `${p.id}:${p.updatedAt}:${Object.keys(p.sections ?? {}).length}:${Object.keys(p.answers ?? {}).length}`)
    .sort()
    .join("|");
}

/*
 * 마지막 서버 불러오기가 실패했는지 — 실패하면 이 기기 저장본을 돌려주는데, 그것만 보고 '사업이 없어요'라고
 * 하면 다른 기기에서 만든 사업이 없는 줄 안다. 화면은 이것으로 '목록을 확인하지 못했어요'를 띄운다.
 */
let hydrationFailed = false;
export function lastHydrationFailed(): boolean {
  return hydrationFailed;
}

/** 서버에서 상태를 불러와 로컬과 병합한다(최신 것이 이긴다) */
export async function hydrateFromServer(autoPush = true): Promise<PlanState> {
  if (typeof window === "undefined") return loadState();
  const request = ++hydrationRequest;
  hydrating++;
  try {
    // 서버가 답을 주지 않으면 20초 뒤 끊는다 — 실패로 보고 기기 저장본을 보여 준다(화면이 '불러오고 있어요'에 멈추지 않게)
    const res = await fetchWithTimeout("/api/plan/state", { cache: "no-store" });
    if (res.ok) {
      const payload = (await res.json()) as Record<string, unknown>;
      if (request !== hydrationRequest) return loadState();
      /*
       * 로그인 계정 확인 — 계정 연결 기능(ownerKey)이 꺼져 있으면 저장본이 계정별로 나뉘지 않는다.
       * 그래서 로그아웃 없이 다른 계정으로 로그인하면 이전 계정의 사업이 새 계정에 합쳐져 올라갔다.
       * 저장본에 남긴 계정과 지금 계정이 다르면 합치지도 올리지도 않고 비운다(이전 계정 내용은 그 계정 서버에 있다).
       * 비회원 저장본(표식 없음 + 로그인한 적 없음)은 처음 로그인하는 계정으로 이어 준다 — 의도한 동작이다.
       */
      const nextAccount = payload.authenticated === true && typeof payload.accountKey === "string" ? payload.accountKey : null;
      const cacheAccount = cachedAccountKey();
      let unknownAccountCache = false;
      if (nextAccount && typeof payload.ownerKey !== "string") {
        if (cacheAccount && cacheAccount !== nextAccount) clearLocalState(nextAccount);
        // 표식이 생기기 전에 로그인해 쓰던 저장본 — 누구 것인지 모르니 서버에 있는 사업만 이어 쓴다
        else if (!cacheAccount && readAuthFlag()) unknownAccountCache = true;
      }
      const nextOwner = typeof payload.ownerKey === "string" ? payload.ownerKey : null;
      const previousOwner = cachedOwnerKey();
      const wasAuthenticated = readAuthFlag();
      const oldLocal = loadState();
      if (previousOwner && !nextOwner) {
        ownerVerified = false;
        setSync("offline");
        return oldLocal;
      }
      if (nextOwner && nextOwner !== previousOwner) {
        if (previousOwner || wasAuthenticated) cancelPendingSync();
        clearConversationDrafts();
        try { localStorage.setItem(OWNER_KEY, nextOwner); } catch { return oldLocal; }
        // Only a first-time anonymous cache may acquire an owner without a server handoff.
        if (!previousOwner && !wasAuthenticated && payload.authenticated === false) persist(mergeStates(loadState(), oldLocal));
      }
      ownerVerified = true;
      verifiedOwnerKey = nextOwner;
      /*
       * 로그아웃·세션 만료면 이전 계정의 로컬 캐시를 비운다.
       *
       * 단, '로그인한 적 있는 사람이 로그아웃된 경우'에만이다.
       * 예전에는 authenticated=false이기만 하면 지웠는데, 로그인하지 않고
       * 쓰던 사람의 작성 중인 답변까지 화면을 옮길 때마다 날아갔다.
       * (그러고 나면 활성 플랜을 잃어 예시 플랜으로 넘어가는 2차 피해까지 났다.)
       */
      if (payload.authenticated === false) {
        if (wasAuthenticated && !nextOwner) {
          clearLocalState();
          writeAuthFlag(false);
          ownerVerified = true;
          return loadState();
        }
        writeAuthFlag(false);
      } else if (payload.authenticated === true) {
        writeAuthFlag(true);
      }
      // 계정 경계 — 앞 계정이 이 기기에 남긴 것(대화 사본 등)을 표식을 고쳐 적기 전에 지운다. 같은 계정이 계속 쓰면 아무것도 지우지 않는다
      if (cacheAccount !== nextAccount) wipeAtAccountBoundary(cacheAccount, nextAccount);
      writeCachedAccountKey(nextAccount);
      verifiedAccountKey = nextAccount;
      accountConfirmed = { key: nextAccount };
      noteDeviceMarks();
      // 기준 시각 — 서버가 숨긴 사업을 이 기기 저장본에서도 뺀다(값이 없다는 답이면 기준을 지운다 = 되돌림)
      rememberHiddenBefore(payload.hiddenBefore);
      const server = migrate(payload);
      applyQuarantineNotice(payload.quarantine);
      const cached = loadState();
      const serverIds = new Set(server.plans.map(plan => plan.id));
      const local = unknownAccountCache
        ? { ...cached, business: server.business, plans: cached.plans.filter(plan => isSamplePlan(plan.id) || serverIds.has(plan.id)) }
        : cached;
      /*
       * 예전에는 서버 응답으로 로컬을 통째로 덮어썼다.
       * 방금 생성한 섹션이 아직 업로드되지 않았으면 그 순간 화면에서 사라졌다가
       * (개요가 "1번부터 다시"라고 안내) 업로드가 끝난 뒤에야 되살아났다.
       * 이제는 플랜·섹션 단위로 최신 것을 남기고, 로컬에만 있는 내용은 올린다.
       */
      const merged = mergeStates(server, local);
      // 서버·이 기기에서 지운 사업은 옛 사본이 남아 있어도 뺀다(다른 기기에서 지운 사업이 되살아나지 않게)
      const deleted = new Set([...(Array.isArray(payload.deletedPlanIds) ? payload.deletedPlanIds.filter((id): id is string => typeof id === "string") : []), ...localDeletedIds()]);
      // 이 기기에서 지웠는데 서버에 아직 남아 있으면(지우기 요청이 실패했으면) 다시 지운다
      for (const id of localDeletedIds()) {
        if (server.plans.some(plan => plan.id === id)) void fetch(`/api/plan/state?planId=${encodeURIComponent(id)}${nextOwner ? `&ownerKey=${encodeURIComponent(nextOwner)}` : ""}`, { method: "DELETE" }).catch(() => {});
      }
      if (deleted.size) {
        merged.plans = merged.plans.filter(plan => !deleted.has(plan.id));
        if (merged.activePlanId && deleted.has(merged.activePlanId)) merged.activePlanId = merged.plans[0]?.id ?? null;
      }
      persist(merged);
      hydrationFailed = false;
      if (autoPush && stateSignature(merged) !== stateSignature(server)) void pushToServer();
    } else if (request === hydrationRequest) {
      ownerVerified = false;
      hydrationFailed = true;
    }
  } catch {
    if (request === hydrationRequest) { ownerVerified = false; hydrationFailed = true; }
    // 서버 실패 → 로컬 캐시 사용
  } finally {
    hydrating--;
    for (const done of hydrateWaiters.splice(0)) done();
  }
  return loadState();
}

/*
 * 서버가 이 화면(문서)에서 확인해 준 지금 계정 — 이 기기에 남은 '계정 것'(대화 사본)을 여는 쪽이 묻는다(lib/talk/storage.ts openTalkDevice).
 * 기기 표식을 읽어 주는 것이 아니다: /api/plan/state 가 이번에 답한 값이고, 그 답을 받을 때 앞 계정이 남긴 것은 이미 지웠다(위 hydrateFromServer 의 계정 경계).
 * 아직 확인이 없으면 오가는 확인을 기다리고, 없으면 한 번만 묻는다(읽기만 — 올리지 않는다). 서버가 답하지 못했거나 비회원이면 null — 부르는 쪽은 기기 사본을 열지 않는다.
 * 규칙 시험: scripts/rule-device-talk-owner.test.ts 1-마
 */
export async function confirmedAccount(): Promise<string | null> {
  if (typeof window === "undefined") return null;
  // 같은 화면의 다른 부품이 곧 시작할 확인이 있으면 그것을 쓴다(한 번 양보 — 확인을 두 번 묻거나 올리기를 맡은 남의 확인을 밀어내지 않게)
  if (!accountConfirmed && !hydrating) await new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  let asked = false;
  // 내가 물은 것이 뒤에 시작한 남의 확인에 밀렸으면 그 확인을 기다린다. 물었는데 답이 없으면(서버 실패) 다시 묻지 않는다
  for (let turn = 0; turn < 4 && !accountConfirmed; turn++) {
    if (hydrating) await new Promise<void>((resolve) => { hydrateWaiters.push(resolve); });
    else if (!asked) { asked = true; await hydrateFromServer(false).catch(() => undefined); }
    else break;
  }
  return accountConfirmed?.key ?? null;
}

/*
 * 서버가 '이 화면의 주인은 지금 로그인한 계정이 아니다'(409 TALK_OWNER_CHANGED — lib/talk/owner-refusal.ts)라고 답했을 때 화면이 부른다(lib/talk/history-sync.ts talkWrite).
 * screenOwner: 그 화면의 주인(서버가 화면을 그릴 때 확인해 넘긴 계정 값). 서버 확인을 새로 받아, 정말 다른 계정이면 계정 바뀜 처리(위 reloadForAnotherAccount)로 화면을 새로 불러온다.
 *   한 화면(문서)에서 주인 하나에 한 번만 확인한다 — 거절이 거듭 와도 다시 묻지도 다시 새로 고치지도 않는다(새로 고침은 많아야 한 번)
 *   서버가 '같은 계정'이라고 답하면(같은 사람에게 거절이 잘못 온 것) 그대로 둔다 — 끝없이 새로 고치지 않는다
 *   서버가 답하지 못했으면 아무것도 하지 않고, 다음 거절에서 다시 확인한다
 * 새로 고쳤으면 true. 규칙 시험: scripts/rule-device-talk-owner.test.ts 6-사
 */
const ownerRechecks = new Map<string, Promise<boolean>>();
const confirmedNow = () => accountConfirmed;
export function recheckScreenOwner(screenOwner: string): Promise<boolean> {
  if (typeof window === "undefined") return Promise.resolve(false);
  const going = ownerRechecks.get(screenOwner);
  if (going) return going;
  const check = (async () => {
    // 이미 오가던 확인의 답은 로그인이 바뀌기 전 것일 수 있다 — 끝나기를 기다린 뒤, 앞선 확인값을 버리고 새로 묻는다
    for (let turn = 0; turn < 4 && hydrating; turn++) await new Promise<void>((resolve) => { hydrateWaiters.push(resolve); });
    accountConfirmed = null;
    await confirmedAccount();
    const now = confirmedNow();
    if (!now) { ownerRechecks.delete(screenOwner); return false; }
    if (now.key === screenOwner) return false;
    reloadForAnotherAccount();
    return true;
  })();
  ownerRechecks.set(screenOwner, check);
  return check;
}

/** Finish pending anonymous saves before the login cookie changes identity. */
export async function prepareAccountSignIn() {
  const state = await hydrateFromServer(false);
  if (!state.plans.some(plan => !isSamplePlan(plan.id))) return;
  if (!await pushToServer()) throw new Error("작성한 사업을 아직 서버에 저장하지 못했어요. 연결을 확인한 뒤 다시 로그인해 주세요.");
}
