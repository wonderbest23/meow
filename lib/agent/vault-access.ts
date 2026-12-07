import type { SupabaseClient } from "@supabase/supabase-js";
import { runnerConfig } from "./remote/config";
import type { AgentIdentity } from "./remote/service";
import { ownerAlias } from "./remote/token";
import { DAY_MS, delegationState, grantDays, renewIntervalMs, type DelegationState } from "./vault-phone/rules";
import { agentAccess } from "./remote/access";

/*
 * 서버 금고(웹 손님 — 작업 서버 열쇠 AGENT_VAULT_KEY 로 잠근 줄)의 접근 허락. 시험: scripts/vault-access.test.ts
 * 근거: 참고 앱 금고의 허락(위임) 규칙(명세 03 R7~R12 · 3-3 1단계 1-c · 1-d). 휴대폰 금고(#602)와 같은 표 · 같은 규칙(lib/agent/vault-phone/rules.ts)을 쓴다 —
 * 계정마다 허락 상태는 하나(기간 · 끄기 · 다시 켜기), 서버 금고는 그 위에 '오늘창업을 연 때'로 갱신되는 기한(server_not_after)을 더한다.
 *   기간       1~30 정수(일), 그 밖은 30, 기본 30(grantDays)
 *   갱신       로그인한 손님이 오늘창업(대화 화면)을 열 때 — 갱신 간격 = min(24시간, 기간/2) 에 한 번만 쓴다(R7 · R8)
 *   만료       마지막 갱신 + 기간이 지나면 작업 서버는 그 손님의 서버 금고 줄을 열지 못하고 새 줄도 만들지 못한다(grant_required, R8 · R10)
 *   끄기       그 순간부터 금고 API 가 서버 금고 줄을 내주지 않고 새 줄도 받지 않는다(delegation_off, R9). 꺼진 동안 갱신하지 않는다
 *   다시 켜기  켠 순간 갱신(R12 — 마지막 조작이 이긴다: 꺼진 동안의 갱신 요청은 아무것도 바꾸지 않는다)
 *   기간 바꾸기 바로 적용(줄이면 바로 줄어든다, R11). 꺼져 있으면 값만 적는다
 *   목록 · 지우기는 막지 않는다 — 값을 열지 않고, 지우기는 손님을 지키는 일이다
 * 스위치 AGENT_VAULT_ACCESS_ENABLED="1" 일 때만(기본 꺼짐 — 꺼져 있으면 지금과 같다). 손님 길은 운영자 계정만. AI 는 이 설정을 바꾸지 못한다(손님 길 하나뿐, R6).
 */
export const VAULT_ACCESS_ENV = "AGENT_VAULT_ACCESS_ENABLED";
export const vaultAccessEnabled = (env: Record<string, string | undefined> = process.env) => env[VAULT_ACCESS_ENV] === "1";

export type AccessRow = { days: number; offAt: string | null; resumedAt: string | null; serverRenewedAt: string | null; serverNotAfter: string | null };
export type AccessVerdict = "open" | "delegation_off" | "grant_required";
const iso = (ms: number) => new Date(ms).toISOString();
const off = (row: AccessRow | null) => Boolean(row?.offAt);

/** 작업 서버가 서버 금고 줄을 열 · 만들 수 있나 */
export function serverAccess(row: AccessRow | null, now: number): AccessVerdict {
  if (!row) return "grant_required";
  if (off(row)) return "delegation_off";
  const until = row.serverNotAfter ? Date.parse(row.serverNotAfter) : NaN;
  return Number.isFinite(until) && now < until ? "open" : "grant_required";
}

/** 오늘창업을 열었다 — 쓸 것이 있으면 새 줄, 없으면 null(꺼져 있음 · 갱신 간격 안) */
export function renewOnVisit(row: AccessRow | null, now: number): AccessRow | null {
  const base: AccessRow = row ?? { days: grantDays(undefined), offAt: null, resumedAt: null, serverRenewedAt: null, serverNotAfter: null };
  if (off(base)) return null;
  const days = grantDays(base.days);
  const last = base.serverRenewedAt ? Date.parse(base.serverRenewedAt) : NaN;
  if (row && Number.isFinite(last) && now - last < renewIntervalMs(days) && serverAccess(base, now) === "open") return null;
  return { ...base, days, serverRenewedAt: iso(now), serverNotAfter: iso(now + days * DAY_MS) };
}

/** 기간 바꾸기 — 바로 적용(꺼져 있으면 값만) */
export function setAccessDays(row: AccessRow | null, raw: unknown, now: number): AccessRow {
  const days = grantDays(raw);
  const base: AccessRow = row ?? { days, offAt: null, resumedAt: null, serverRenewedAt: null, serverNotAfter: null };
  if (off(base)) return { ...base, days };
  return { ...base, days, serverRenewedAt: iso(now), serverNotAfter: iso(now + days * DAY_MS) };
}

/** 끄기 — 그 순간부터. 기간은 그대로 둔다 */
export function turnAccessOff(row: AccessRow | null, now: number): AccessRow {
  const base: AccessRow = row ?? { days: grantDays(undefined), offAt: null, resumedAt: null, serverRenewedAt: null, serverNotAfter: null };
  // 마지막 조작이 이긴다 — 켠 시각보다 앞선 시각으로 끈 것으로 적히지 않게
  const resumed = base.resumedAt ? Date.parse(base.resumedAt) : 0;
  return { ...base, offAt: iso(Math.max(now, resumed + 1)), serverNotAfter: null };
}

/** 다시 켜기 — 켠 순간 갱신 */
export function turnAccessOn(row: AccessRow | null, now: number): AccessRow {
  const base: AccessRow = row ?? { days: grantDays(undefined), offAt: null, resumedAt: null, serverRenewedAt: null, serverNotAfter: null };
  const offAt = base.offAt ? Date.parse(base.offAt) : 0;
  const at = Math.max(now, offAt + 1);
  const days = grantDays(base.days);
  return { ...base, days, offAt: null, resumedAt: iso(at), serverRenewedAt: iso(at), serverNotAfter: iso(at + days * DAY_MS) };
}

/** 손님에게 보일 상태 — active · none · off(작업 서버는 하나라 partial 은 없다) · 기간 · 끝나는 때 */
export function accessView(row: AccessRow | null, now: number): { state: DelegationState; days: number; notAfter: string | null } {
  const verdict = serverAccess(row, now);
  return { state: delegationState({ off: off(row), nodes: 1, granted: verdict === "open" ? 1 : 0 }), days: grantDays(row?.days), notAfter: verdict === "open" ? row!.serverNotAfter : null };
}

/* ── 저장소 — #602 의 표 agent_vault_delegation 에 칸 셋을 더한다(마이그레이션 20261207130000) ── */
export interface AccessStore {
  read(userId: string): Promise<AccessRow | null>;
  /** 계정 줄 쓰기 — 작업 서버 가명도 함께 적어 금고 API 가 가명으로 찾게 한다 */
  write(userId: string, owner: string, row: AccessRow): Promise<void>;
  byOwner(owner: string): Promise<AccessRow | null>;
}
export function memoryAccessStore(): AccessStore & { rows: Map<string, { owner: string; row: AccessRow }> } {
  const rows = new Map<string, { owner: string; row: AccessRow }>();
  return {
    rows,
    async read(userId) { const found = rows.get(userId); return found ? { ...found.row } : null; },
    async write(userId, owner, row) { rows.set(userId, { owner, row: { ...row } }); },
    async byOwner(owner) { for (const item of rows.values()) if (item.owner === owner) return { ...item.row }; return null; },
  };
}
type Row = { days: number; off_at: string | null; resumed_at: string | null; server_renewed_at: string | null; server_not_after: string | null };
const COLUMNS = "days,off_at,resumed_at,server_renewed_at,server_not_after";
const toRow = (row: Row | null): AccessRow | null => row ? { days: row.days, offAt: row.off_at, resumedAt: row.resumed_at, serverRenewedAt: row.server_renewed_at, serverNotAfter: row.server_not_after } : null;
const check = (error: { code?: string } | null) => { if (error) throw new Error(`vault access db ${error.code ?? "error"}`); };
export function supabaseAccessStore(db: SupabaseClient): AccessStore {
  return {
    async read(userId) { const result = await db.from("agent_vault_delegation").select(COLUMNS).eq("user_id", userId).maybeSingle(); check(result.error); return toRow(result.data as Row | null); },
    async write(userId, owner, row) {
      check((await db.from("agent_vault_delegation").upsert({ user_id: userId, owner_alias: owner, days: row.days, off_at: row.offAt, resumed_at: row.resumedAt, server_renewed_at: row.serverRenewedAt, server_not_after: row.serverNotAfter, updated_at: new Date().toISOString() }, { onConflict: "user_id" })).error);
    },
    async byOwner(owner) { const result = await db.from("agent_vault_delegation").select(COLUMNS).eq("owner_alias", owner).maybeSingle(); check(result.error); return toRow(result.data as Row | null); },
  };
}

/* ── 손님 길 GET · POST /api/agent/vault-access ── */
export type AccessDeps = { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean; store: AccessStore | null; now?: () => number };
export type AccessReply = { status: number; body: Record<string, unknown> };
const fail = (status: number, code: string, message: string): AccessReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = fail(404, "NOT_FOUND", "찾을 수 없어요.");
const TROUBLE = fail(503, "UNAVAILABLE", "지금은 바꿀 수 없어요. 잠시 뒤 다시 해 주세요.");

async function open(identity: AgentIdentity | null, deps: AccessDeps) {
  const env = deps.env ?? process.env;
  const config = runnerConfig(env);
  if (!vaultAccessEnabled(env) || !config) return NOT_FOUND;
  if (!identity) return fail(401, "ACCOUNT_LOGIN_REQUIRED", "로그인이 필요해요.");
  if (!agentAccess(identity.email, deps, "operator")) return NOT_FOUND;
  if (!deps.store) return TROUBLE;
  return { userId: identity.userId, owner: await ownerAlias(config.key, identity.userId), store: deps.store };
}

export async function readVaultAccess(identity: AgentIdentity | null, deps: AccessDeps): Promise<AccessReply> {
  const gate = await open(identity, deps);
  if ("status" in gate) return gate;
  try { return { status: 200, body: accessView(await gate.store.read(gate.userId), deps.now?.() ?? Date.now()) }; } catch { return TROUBLE; }
}

/** 손님 조작 — {op:"days", days} · {op:"off"} · {op:"on"} · {op:"renew"}(오늘창업을 열었다) */
export async function changeVaultAccess(identity: AgentIdentity | null, raw: unknown, deps: AccessDeps): Promise<AccessReply> {
  const gate = await open(identity, deps);
  if ("status" in gate) return gate;
  const body = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const now = deps.now?.() ?? Date.now();
  try {
    const row = await gate.store.read(gate.userId);
    const next = body.op === "days" ? setAccessDays(row, body.days, now) : body.op === "off" ? turnAccessOff(row, now) : body.op === "on" ? turnAccessOn(row, now) : body.op === "renew" ? renewOnVisit(row, now) : undefined;
    if (next === undefined) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
    if (next) await gate.store.write(gate.userId, gate.owner, next);
    return { status: 200, body: accessView(next ?? row, now) };
  } catch { return TROUBLE; }
}

/** 오늘창업을 열 때(서버 화면) — 운영자 · 스위치일 때만, 실패해도 화면은 그대로 */
export async function renewVaultAccessOnVisit(identity: AgentIdentity | null, deps: AccessDeps): Promise<void> {
  await changeVaultAccess(identity, { op: "renew" }, deps).catch(() => undefined);
}

/** 금고 API 가 묻는 곳 — 가명으로. 스위치가 꺼져 있으면 늘 열림(지금과 같다) */
export function vaultAccessCheck(store: AccessStore | null, env: Record<string, string | undefined> = process.env): ((owner: string, now: number) => Promise<AccessVerdict>) | undefined {
  if (!vaultAccessEnabled(env)) return undefined;
  return async (owner, now) => {
    if (!store) return "grant_required";
    return serverAccess(await store.byOwner(owner), now);
  };
}
