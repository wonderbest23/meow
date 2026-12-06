import { accountProofMessage, keyIdOf, unb64, verifyEd25519 } from "./proof";
import { delegationState, grantDays } from "./rules";
import type { PushDeviceStore } from "../../push/app-devices";
import type { PhoneVaultStore } from "./store";
import { agentAccess } from "../remote/access";

/*
 * 휴대폰 금고 길(Workers) 규칙(2026-12-06) — app/api/agent/phone-vault 가 부른다. 시험: scripts/phone-vault.test.ts
 * 이 서버는 열쇠를 갖지 않는다: 공개키를 등록하고, 봉인된 허락 · 서명된 끄기를 작업 서버로 넘기기만 한다(열 수 없다).
 *   GET   상태 — 계정 key_id · 허락 상태(active · none · off) · 기간
 *   PUT   계정 공개키 등록 {keyId, signPk, logPk, proof, replace} — 등록이 먼저, 키체인 쓰기는 앱이 그다음(명세 03 3-1)
 *         이미 다른 열쇠가 있으면 409(replace 는 앱이 '예전 항목을 못 쓰게 된다'는 동의를 받은 뒤에만 — R18)
 *   POST  {op:"challenge"}  작업 서버 도전값(+ 작업 서버 신원 공개키 — 앱이 자기 허용 목록과 대조한다)
 *         {op:"grant", sealed, days}  봉인된 허락을 작업 서버로 — 등록된 서명 공개키를 함께 실어 보낸다
 *         {op:"revoke", revoke, sig}  끄기 — 이 서버 표에 먼저 '꺼짐'을 적고 작업 서버로. 못 받으면 revoke_incomplete
 *         {op:"devices"}  기기 목록(앱 줄 push_devices — 종류 · 마지막으로 연 때) — 설정 시트(명세 06 7-1)
 *         {op:"removeDevice", deviceId}  이 기기 빼기 — 그 기기로 알림 · 옮기기 요청이 가지 않는다
 *         {op:"offAll"}  모든 기기 금고 접근 끄기(웹에서도 — 분실, 명세 06 7-3). 끄기는 접근을 줄이기만 해서 기기 서명이 없어도 된다.
 *                        켜는 길은 이 서버에 없다 — 켜기 · 기간 바꾸기는 늘 휴대폰이 서명 · 봉인한 허락(grant)뿐
 *   PUT replace 로 열쇠를 바꾸면(새 열쇠 만들기) 예전 열쇠로 한 허락은 끈다
 * 스위치(PHONE_VAULT_ENABLED)가 꺼져 있으면 없는 길. 켜져 있어도 운영자 계정만.
 */
export type PhoneVaultIdentity = { userId: string; email: string | null } | null;
export type RunnerVaultLink = {
  challenge(): Promise<{ node: string; challenge: string; issuedAtMs: number; sealPk: string } | null>;
  grant(body: { sealed: { enc: unknown; ct: unknown }; registeredSignPk: string; userId: string }): Promise<{ ok: true; notAfterMs: number } | { ok: false; reason: string } | null>;
  revoke(body: { revoke: unknown; sig: unknown; registeredSignPk: string; userId: string }): Promise<boolean | null>;
  /** 서명 없는 끄기(웹의 모든 기기 끄기 · 열쇠 바꾸기) — 끄기만 한다 */
  off?(body: { registeredSignPk: string; userId: string }): Promise<boolean | null>;
};
export type PhoneVaultDeps = { enabled: boolean; isOperator(email: string | null): boolean; store: PhoneVaultStore | null; runner: RunnerVaultLink | null; devices?: PushDeviceStore | null; now?: () => number };
export type PhoneVaultReply = { status: number; body: Record<string, unknown> };

const fail = (status: number, code: string, message: string): PhoneVaultReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = fail(404, "NOT_FOUND", "찾을 수 없어요.");
const TROUBLE = fail(503, "UNAVAILABLE", "지금은 금고를 바꿀 수 없어요. 잠시 뒤 다시 해 주세요.");

function gate(identity: PhoneVaultIdentity, deps: PhoneVaultDeps) {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return fail(401, "UNAUTHORIZED", "로그인이 필요해요.");
  if (!agentAccess(identity.email, deps, "operator")) return NOT_FOUND;
  if (!deps.store) return TROUBLE;
  return { userId: identity.userId, store: deps.store };
}

export async function phoneVaultState(identity: PhoneVaultIdentity, deps: PhoneVaultDeps): Promise<PhoneVaultReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  try {
    const [key, delegation] = await Promise.all([open.store.key(open.userId), open.store.delegation(open.userId)]);
    const now = deps.now?.() ?? Date.now();
    const live = Boolean(delegation?.notAfter && Date.parse(delegation.notAfter) > now);
    return { status: 200, body: { userId: open.userId, keyId: key?.keyId ?? null, days: delegation?.days ?? grantDays(undefined), state: delegationState({ off: Boolean(delegation?.offAt), nodes: 1, granted: live ? 1 : 0 }), notAfter: live ? delegation!.notAfter : null } };
  } catch { return TROUBLE; }
}

export async function registerAccountKey(identity: PhoneVaultIdentity, raw: unknown, deps: PhoneVaultDeps): Promise<PhoneVaultReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const signPk = unb64(body.signPk, 32), logPk = unb64(body.logPk, 32), proof = unb64(body.proof, 64);
  if (!signPk || !logPk || !proof || typeof body.keyId !== "string") return fail(400, "BAD_REQUEST", "열쇠 정보를 읽지 못했어요.");
  if ((await keyIdOf(signPk)) !== body.keyId) return fail(400, "BAD_KEY_ID", "열쇠 정보를 읽지 못했어요.");
  if (!(await verifyEd25519(signPk, accountProofMessage(open.userId), proof))) return fail(400, "BAD_PROOF", "열쇠 정보를 읽지 못했어요.");
  try {
    const existing = await open.store.key(open.userId);
    if (existing && existing.keyId === body.keyId) return { status: 200, body: { ok: true, keyId: body.keyId } };
    if (existing && body.replace !== true) return { status: 409, body: { error: { code: "KEY_EXISTS", message: "이미 다른 열쇠가 등록돼 있어요." }, keyId: existing.keyId } };
    await open.store.saveKey(open.userId, { keyId: body.keyId, signPk: body.signPk as string, logPk: body.logPk as string }, Boolean(existing));
    if (existing) {
      // 새 열쇠 만들기 — 예전 열쇠로 한 허락은 끈다(새 열쇠로 다시 허락해야 작업 서버가 쓴다)
      const now = deps.now?.() ?? Date.now();
      const base = await open.store.delegation(open.userId);
      await open.store.saveDelegation(open.userId, { days: base?.days ?? grantDays(undefined), offAt: new Date(now).toISOString(), resumedAt: base?.resumedAt ?? null, grantedAt: base?.grantedAt ?? null, notAfter: null });
      await deps.runner?.off?.({ registeredSignPk: existing.signPk, userId: open.userId }).catch(() => null);
    }
    return { status: 200, body: { ok: true, keyId: body.keyId, ...(existing ? { replaced: true, state: "off" } : {}) } };
  } catch { return TROUBLE; }
}

export async function phoneVaultAction(identity: PhoneVaultIdentity, raw: unknown, deps: PhoneVaultDeps): Promise<PhoneVaultReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const now = deps.now?.() ?? Date.now();
  if (body.op === "devices") {
    if (!deps.devices) return { status: 200, body: { devices: [] } };
    try {
      const rows = (await deps.devices.list(open.userId)).filter((row) => !row.disabledAt);
      return { status: 200, body: { devices: rows.map((row) => ({ deviceId: row.deviceId, platform: row.platform, lastSeenAt: row.lastSeenAt ?? null })).sort((a, b) => String(b.lastSeenAt).localeCompare(String(a.lastSeenAt))) } };
    } catch { return TROUBLE; }
  }
  if (body.op === "removeDevice") {
    if (!deps.devices || typeof body.deviceId !== "string" || !/^[0-9a-f-]{36}$/.test(body.deviceId)) return fail(400, "BAD_REQUEST", "기기를 읽지 못했어요.");
    try { return { status: 200, body: { ok: true, removed: await deps.devices.remove(open.userId, body.deviceId) } }; } catch { return TROUBLE; }
  }
  let key, delegation;
  try { [key, delegation] = await Promise.all([open.store.key(open.userId), open.store.delegation(open.userId)]); } catch { return TROUBLE; }
  if (!key) return fail(409, "KEY_ABSENT", "휴대폰 금고 열쇠가 아직 없어요.");
  const base = delegation ?? { days: grantDays(undefined), offAt: null, resumedAt: null, grantedAt: null, notAfter: null };

  if (body.op === "offAll") {
    // 웹에서도 된다 — 이 서버 표에 먼저 '꺼짐', 그다음 작업 서버가 빌린 열쇠를 버린다(서명 없이 · 끄기만)
    try { await open.store.saveDelegation(open.userId, { ...base, offAt: new Date(now).toISOString(), notAfter: null }); } catch { return TROUBLE; }
    const done = await deps.runner?.off?.({ registeredSignPk: key.signPk, userId: open.userId }).catch(() => null);
    return { status: 200, body: done ? { ok: true, state: "off" } : { ok: false, state: "off", error: { code: "REVOKE_INCOMPLETE", message: "작업 서버에 아직 전하지 못했어요. 잠시 뒤 다시 눌러 주세요." } } };
  }
  if (!deps.runner) return TROUBLE;

  if (body.op === "challenge") {
    const challenge = await deps.runner.challenge().catch(() => null);
    return challenge ? { status: 200, body: challenge } : TROUBLE;
  }
  if (body.op === "grant") {
    const sealed = body.sealed && typeof body.sealed === "object" ? body.sealed as { enc: unknown; ct: unknown } : null;
    if (!sealed) return fail(400, "BAD_REQUEST", "허락을 읽지 못했어요.");
    const days = grantDays(body.days);
    const result = await deps.runner.grant({ sealed: { enc: sealed.enc, ct: sealed.ct }, registeredSignPk: key.signPk, userId: open.userId }).catch(() => null);
    // 작업 서버가 못 받았다 — 예전 기간을 그대로 두고 알린다(R11 grant_incomplete)
    if (!result) return { status: 503, body: { error: { code: "GRANT_INCOMPLETE", message: "작업 서버가 허락을 받지 못했어요. 잠시 뒤 다시 해 주세요." }, days: base.days } };
    if (!result.ok) return fail(409, "GRANT_REJECTED", "허락을 받지 못했어요. 다시 해 주세요.");
    const at = new Date(now).toISOString();
    try { await open.store.saveDelegation(open.userId, { days, offAt: null, resumedAt: base.offAt ? at : base.resumedAt, grantedAt: at, notAfter: new Date(result.notAfterMs).toISOString() }); } catch { return TROUBLE; }
    return { status: 200, body: { ok: true, state: "active", days, notAfter: new Date(result.notAfterMs).toISOString() } };
  }
  if (body.op === "revoke") {
    // 이 서버 표에 먼저 '꺼짐' — 작업 서버가 못 받아도 손님이 고른 것은 꺼짐이다
    try { await open.store.saveDelegation(open.userId, { ...base, offAt: new Date(now).toISOString(), notAfter: null }); } catch { return TROUBLE; }
    const done = await deps.runner.revoke({ revoke: body.revoke, sig: body.sig, registeredSignPk: key.signPk, userId: open.userId }).catch(() => null);
    return { status: 200, body: done ? { ok: true, state: "off" } : { ok: false, state: "off", error: { code: "REVOKE_INCOMPLETE", message: "작업 서버에 아직 전하지 못했어요. 앱을 열 때 다시 보낼게요." } } };
  }
  return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
}

/** 작업 시작 때 '이 손님은 휴대폰 금고' 표시 — 계정 공개키가 등록돼 있으면 */
export async function vaultCustodyOf(userId: string, deps: Pick<PhoneVaultDeps, "enabled" | "store">): Promise<"phone" | "server"> {
  if (!deps.enabled || !deps.store) return "server";
  return (await deps.store.key(userId).catch(() => null)) ? "phone" : "server";
}
