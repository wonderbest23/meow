import { readConsent, signConsent } from "./ai-consent-gate";
import { AI_CONSENT_VERSION } from "./ai-routes";

/*
 * AI 국외 이전 동의 — 상태 · 동의 · 철회의 규칙(next 를 가져오지 않아 시험이 그대로 돈다). 연결은 app/api/consent/ai/route.ts.
 * 저장 두 곳:
 *   1) 서명 쿠키(oneul_ai_consent) — 서버 문지기가 보는 것. 계정 · 손님 모두
 *   2) 계정 메타데이터(로그인 서버의 app_metadata.ai_transfer_consent — 손님이 직접 고칠 수 없는 칸) — 계정이 있을 때만.
 *      다른 기기에서 열면 이 기록으로 쿠키를 다시 만들어 준다(다시 묻지 않는다). 새 DB 표는 만들지 않았다.
 * 계정이 없는 손님(로그인 전)은 이 브라우저의 쿠키만 기록이다 — 서버 쪽 동의 기록 표는 표 승인 뒤(PR 설명의 마이그레이션 초안).
 */
/** runs: 이 계정이 동의 뒤 시작한 대행 작업 번호(최근 몇 개) — 철회하면 이 작업들을 멈춘다(작업 서버는 계정마다 한 번에 하나만 돌린다) */
export type AccountConsent = { version: string; agreedAt: string; runs?: string[] } | null;
/** 손님이 동의를 끈 기록 — 지우지 않고 남긴다. 간편 로그인(recordLoginConsent)이 끈 동의를 다시 켜지 않게(2026-12-30). 문구 버전이 아니라 어디서도 동의로 읽히지 않는다 */
export const AI_CONSENT_WITHDRAWN = "withdrawn";
export const CONSENT_RUNS_KEPT = 8;
export type AccountConsentStore = { read(userId: string): Promise<AccountConsent>; write(userId: string, value: AccountConsent): Promise<boolean> };
export type ConsentWho = { subject: string | null; userId: string | null };
export type ConsentStatus = { agreed: boolean; version: string; agreedAt: string | null; account: boolean };
type Env = Record<string, string | undefined>;

export async function consentStatus(who: ConsentWho, cookieValue: string | undefined, store: AccountConsentStore, env?: Env): Promise<{ status: ConsentStatus; setCookie: string | null }> {
  const read = await readConsent(cookieValue, who.subject, env);
  if (read.ok) return { status: { agreed: true, version: AI_CONSENT_VERSION, agreedAt: new Date(read.agreedAt).toISOString(), account: Boolean(who.userId) }, setCookie: null };
  // 다른 기기에서 동의한 계정 — 지금 문구 버전일 때만 쿠키를 다시 만든다(버전이 바뀌었으면 다시 묻는다)
  if (who.userId && who.subject) {
    const saved = await store.read(who.userId).catch(() => null);
    if (saved && saved.version === AI_CONSENT_VERSION) {
      const at = Date.parse(saved.agreedAt);
      const cookie = await signConsent(who.subject, Number.isFinite(at) ? at : Date.now(), env);
      if (cookie) return { status: { agreed: true, version: AI_CONSENT_VERSION, agreedAt: saved.agreedAt, account: true }, setCookie: cookie };
    }
  }
  return { status: { agreed: false, version: AI_CONSENT_VERSION, agreedAt: null, account: Boolean(who.userId) }, setCookie: null };
}

export type AgreeResult = { ok: true; status: ConsentStatus; setCookie: string } | { ok: false; status: 409 | 503; code: string; message: string };

/** 동의 — 화면이 보여 준 문구 버전이 지금 버전과 같아야 한다(낡은 카드로 동의하지 않게) */
export async function agreeConsent(who: ConsentWho, shownVersion: unknown, store: AccountConsentStore, now: Date, env?: Env): Promise<AgreeResult> {
  if (shownVersion !== AI_CONSENT_VERSION) return { ok: false, status: 409, code: "AI_CONSENT_VERSION_CHANGED", message: "안내 문구가 바뀌었어요. 새 안내를 보고 다시 눌러 주세요." };
  if (!who.subject) return { ok: false, status: 503, code: "AI_CONSENT_UNAVAILABLE", message: "지금은 동의를 저장하지 못했어요. 잠시 후 다시 눌러 주세요." };
  const cookie = await signConsent(who.subject, now.getTime(), env);
  if (!cookie) return { ok: false, status: 503, code: "AI_CONSENT_UNAVAILABLE", message: "지금은 동의를 저장하지 못했어요. 잠시 후 다시 눌러 주세요." };
  const agreedAt = now.toISOString();
  if (who.userId) await store.write(who.userId, { version: AI_CONSENT_VERSION, agreedAt }).catch(() => false);
  return { ok: true, status: { agreed: true, version: AI_CONSENT_VERSION, agreedAt, account: Boolean(who.userId) }, setCookie: cookie };
}

/**
 * 가입 양식에서 받은 동의(2026-12-06) — 이메일 가입은 확인 메일 전이라 로그인 쿠키가 없다. 계정 기록에만 남기고,
 * 처음 로그인해 화면에 들어오면 consentStatus 가 이 기록으로 쿠키를 만든다(대화 중에 다시 묻지 않는다).
 * 체크하지 않았거나 양식이 보여 준 문구 버전이 지금과 다르면 남기지 않는다 — 그때는 화면에 들어올 때 묻는다.
 */
export async function recordSignupConsent(store: AccountConsentStore, userId: string, agreed: unknown, shownVersion: unknown, now: Date): Promise<boolean> {
  if (agreed !== true || shownVersion !== AI_CONSENT_VERSION || !userId) return false;
  return store.write(userId, { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() }).catch(() => false);
}

/**
 * 간편 로그인(구글 · 카카오)에서 받은 동의 — 로그인 화면의 한 줄을 보고 누른 로그인만 여기로 온다(lib/consent/login-line.ts loginLineShown).
 * 이미 지금 문구로 동의했으면 처음 때를 지키고, 손님이 끈 동의는 건드리지 않는다(다시 켜는 일은 손님이 직접).
 */
export async function recordLoginConsent(store: AccountConsentStore, account: { id: string; saved: AccountConsent }, now: Date): Promise<boolean> {
  if (!account.id || account.saved?.version === AI_CONSENT_VERSION || account.saved?.version === AI_CONSENT_WITHDRAWN) return false;
  return store.write(account.id, { version: AI_CONSENT_VERSION, agreedAt: now.toISOString() }).catch(() => false);
}

/** 대행 작업을 시작했을 때 — 계정 기록에 작업 번호를 남긴다(철회할 때 멈출 목록). 기록이 없으면(동의 전) 남기지 않는다 */
export async function rememberConsentRun(store: AccountConsentStore, userId: string, runId: string): Promise<void> {
  const saved = await store.read(userId).catch(() => null);
  if (!saved || saved.version === AI_CONSENT_WITHDRAWN) return;
  const runs = [...(saved.runs ?? []).filter((id) => id !== runId), runId].slice(-CONSENT_RUNS_KEPT);
  await store.write(userId, { ...saved, runs }).catch(() => false);
}

/**
 * 철회 — 이 계정이 돌리는 대행 작업을 기존 멈추기 길(stopAgentRun)로 멈추고, 계정 기록을 끈 기록(AI_CONSENT_WITHDRAWN · 끈 때)으로 바꾼다. 쿠키는 라우트가 지운다.
 * 그 뒤 AI 길(대화 · 새 대행 시작 · 승인 답하기)은 서버 문에서 다시 막힌다. 이미 끝난 작업은 멈추기가 실패해도 괜찮다.
 */
export async function withdrawConsent(who: ConsentWho, store: AccountConsentStore, stopRun?: (runId: string) => Promise<unknown>, now: Date = new Date()): Promise<{ status: ConsentStatus; accountCleared: boolean; stopped: string[] }> {
  const stopped: string[] = [];
  if (who.userId) {
    const saved = await store.read(who.userId).catch(() => null);
    for (const runId of saved?.runs ?? []) { await stopRun?.(runId).catch(() => null); stopped.push(runId); }
  }
  const accountCleared = who.userId ? await store.write(who.userId, { version: AI_CONSENT_WITHDRAWN, agreedAt: now.toISOString() }).catch(() => false) : true;
  return { status: { agreed: false, version: AI_CONSENT_VERSION, agreedAt: null, account: Boolean(who.userId) }, accountCleared, stopped };
}

/** 메모리 저장(시험 · 합성 미리보기) */
export function memoryConsentStore(map = new Map<string, AccountConsent>()): AccountConsentStore {
  return {
    async read(userId) { return map.get(userId) ?? null; },
    async write(userId, value) { map.set(userId, value); return true; },
  };
}

export function readAccountConsent(appMetadata: unknown): AccountConsent {
  const value = (appMetadata as { ai_transfer_consent?: unknown } | null | undefined)?.ai_transfer_consent as { version?: unknown; agreedAt?: unknown } | null | undefined;
  if (!value || typeof value.version !== "string" || typeof value.agreedAt !== "string") return null;
  const runs = Array.isArray((value as { runs?: unknown }).runs) ? ((value as { runs: unknown[] }).runs).filter((id): id is string => typeof id === "string" && /^[A-Za-z0-9_-]{1,80}$/.test(id)).slice(-CONSENT_RUNS_KEPT) : [];
  return { version: value.version, agreedAt: value.agreedAt, ...(runs.length ? { runs } : {}) };
}
