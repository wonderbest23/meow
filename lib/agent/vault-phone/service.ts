import { accountProofMessage, keyIdOf, unb64, verifyEd25519 } from "./proof";
import { delegationState, grantDays } from "./rules";
import type { PhoneVaultStore } from "./store";

/*
 * 휴대폰 금고 길(Workers) 규칙(2026-12-06) — app/api/agent/phone-vault 가 부른다. 시험: scripts/phone-vault.test.ts
 * 이 서버는 열쇠를 갖지 않는다: 공개키를 등록하고, 봉인된 허락 · 서명된 끄기를 작업 서버로 넘기기만 한다(열 수 없다).
 *   GET   상태 — 계정 key_id · 허락 상태(active · none · off) · 기간
 *   PUT   계정 공개키 등록 {keyId, signPk, logPk, proof, replace} — 등록이 먼저, 키체인 쓰기는 앱이 그다음(명세 03 3-1)
 *         이미 다른 열쇠가 있으면 409(replace 는 앱이 '예전 항목을 못 쓰게 된다'는 동의를 받은 뒤에만 — R18)
 *   POST  {op:"challenge"}  작업 서버 도전값(+ 작업 서버 신원 공개키 — 앱이 자기 허용 목록과 대조한다)
 *         {op:"grant", sealed, days}  봉인된 허락을 작업 서버로 — 등록된 서명 공개키를 함께 실어 보낸다
 *         {op:"revoke", revoke, sig}  끄기 — 이 서버 표에 먼저 '꺼짐'을 적고 작업 서버로. 못 받으면 revoke_incomplete
 * 스위치(PHONE_VAULT_ENABLED)가 꺼져 있으면 없는 길. 켜져 있어도 운영자 계정만.
 */
export type PhoneVaultIdentity = { userId: string; email: string | null } | null;
export type RunnerVaultLink = {
  challenge(): Promise<{ node: string; challenge: string; issuedAtMs: number; sealPk: string } | null>;
  grant(body: { sealed: { enc: unknown; ct: unknown }; registeredSignPk: string; userId: string }): Promise<{ ok: true; notAfterMs: number } | { ok: false; reason: string } | null>;
  revoke(body: { revoke: unknown; sig: unknown; registeredSignPk: string; userId: string }): Promise<boolean | null>;
};
export type PhoneVaultDeps = { enabled: boolean; isOperator(email: string | null): boolean; store: PhoneVaultStore | null; runner: RunnerVaultLink | null; now?: () => number };
export type PhoneVaultReply = { status: number; body: Record<string, unknown> };

const fail = (status: number, code: string, message: string): PhoneVaultReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = fail(404, "NOT_FOUND", "찾을 수 없어요.");
const TROUBLE = fail(503, "UNAVAILABLE", "지금은 금고를 바꿀 수 없어요. 잠시 뒤 다시 해 주세요.");

function gate(identity: PhoneVaultIdentity, deps: PhoneVaultDeps) {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return fail(401, "UNAUTHORIZED", "로그인이 필요해요.");
  if (!deps.isOperator(identity.email)) return NOT_FOUND;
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
    return { status: 200, body: { ok: true, keyId: body.keyId } };
  } catch { return TROUBLE; }
}

export async function phoneVaultAction(identity: PhoneVaultIdentity, raw: unknown, deps: PhoneVaultDeps): Promise<PhoneVaultReply> {
  const open = gate(identity, deps);
  if ("status" in open) return open;
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const now = deps.now?.() ?? Date.now();
  let key, delegation;
  try { [key, delegation] = await Promise.all([open.store.key(open.userId), open.store.delegation(open.userId)]); } catch { return TROUBLE; }
  if (!key) return fail(409, "KEY_ABSENT", "휴대폰 금고 열쇠가 아직 없어요.");
  if (!deps.runner) return TROUBLE;
  const base = delegation ?? { days: grantDays(undefined), offAt: null, resumedAt: null, grantedAt: null, notAfter: null };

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
