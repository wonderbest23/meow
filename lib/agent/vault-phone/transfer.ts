import type { SupabaseClient } from "@supabase/supabase-js";
import type { ApnsMessage } from "../../push/payload";
import type { FcmMessage } from "../../push/fcm";
import { unb64 } from "./proof";
import type { PhoneVaultDeps, PhoneVaultIdentity, PhoneVaultReply } from "./service";
import { agentAccess } from "../remote/access";
import { APPS_HREF } from "../apps-href";

/*
 * 새 기기로 휴대폰 금고 열쇠 옮기기 — 서버 길(2026-12-06). 시험: scripts/phone-vault-transfer.test.ts · 암호: transfer-crypto.ts(기준 구현)
 * 근거: 명세 06 7-2 · 03 3-7(새 기기 · 6자리 숫자). 구현(다른 길) — CryptoKit 에 PAKE 가 없어 해시 약속 + X25519 + 6자리 확인 숫자(SAS).
 *   대입: 같은 목적의 표준 짜임(ZRTP · Bluetooth 숫자 비교). 서버는 공개값(약속 · 임시 공개키)과 암호문만 나른다 — 열쇠를 볼 수 없다.
 * 차례(한 번에 하나, 10분):
 *   start   새 기기 B   {commit, deviceId}           → waiting  · 계정의 다른 앱 기기에 알림(transfer_request)
 *   offer   옛 기기 A   {id, pkA, deviceId}          waiting → offered (A 가 먼저 오면 나머지는 taken)
 *   reveal  B           {id, pkB}                    offered → revealed (SHA-256(pkB) = commit 일 때만 — 약속 순서)
 *   seal    A           {id, sealed{nonce, ct}}      revealed → sealed (A 가 사람이 입력한 숫자를 확인한 뒤에만 앱이 봉인을 만든다)
 *   done    B           {id, keyId}                  sealed → done (연 열쇠의 key_id = 계정 등록 key_id 일 때만)
 *   fail · decline · cancel                          → failed · declined · cancelled / 10분이 지나면 expired
 * 결과 상태: done · failed · expired · cancelled · declined · taken(다른 기기가 먼저 승인함 — 답으로만)
 * 스위치(PHONE_VAULT_ENABLED)가 꺼져 있으면 없는 길. 켜져 있어도 운영자 계정만(금고 길과 같은 문).
 */
export const TRANSFER_LIFETIME_MS = 600_000;
export const TRANSFER_STATES = ["waiting", "offered", "revealed", "sealed", "done", "failed", "expired", "cancelled", "declined"] as const;
export type TransferState = (typeof TRANSFER_STATES)[number];
export const TRANSFER_RESULTS = ["done", "failed", "expired", "cancelled", "declined", "taken"] as const;
const FINAL: ReadonlySet<TransferState> = new Set(["done", "failed", "expired", "cancelled", "declined"]);
export const isFinalTransfer = (state: TransferState) => FINAL.has(state);

export type TransferRow = {
  id: string; userId: string; state: TransferState; commit: string; newDevice: string | null; oldDevice: string | null;
  pkA: string | null; pkB: string | null; sealed: { nonce: string; ct: string } | null; createdAt: number; expiresAt: number;
};
export interface TransferStore {
  create(row: TransferRow): Promise<void>;
  get(userId: string, id: string): Promise<TransferRow | null>;
  /** 지금 상태가 from 일 때만 바꾼다(두 기기가 같이 눌러도 하나만) — 바꿨으면 true */
  move(userId: string, id: string, from: TransferState[], patch: Partial<TransferRow> & { state: TransferState }): Promise<boolean>;
  /** 그 계정의 끝나지 않은 옮기기(새것 먼저) */
  open(userId: string): Promise<TransferRow[]>;
}

/** 알림을 보낼 곳 — 계정의 다른 앱 기기(새 기기 자신은 뺀다) */
export type TransferNotify = (userId: string, exceptDevice: string | null, transferId: string) => Promise<number>;
export type TransferDeps = PhoneVaultDeps & { transfers: TransferStore | null; notify?: TransferNotify; newId?: () => string };

const fail = (status: number, code: string, message: string): PhoneVaultReply => ({ status, body: { error: { code, message } } });
const NOT_FOUND = fail(404, "NOT_FOUND", "찾을 수 없어요.");
const TROUBLE = fail(503, "UNAVAILABLE", "지금은 열쇠를 옮길 수 없어요. 잠시 뒤 다시 해 주세요.");
const GONE = fail(409, "TRANSFER_CLOSED", "이 옮기기는 끝났어요. 새 휴대폰에서 다시 시작해 주세요.");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const device = (value: unknown) => (typeof value === "string" && UUID.test(value) ? value : null);
/** 공개값 모양만 받는다 — 약속 · 공개키 32바이트, nonce 12바이트, 암호문 48바이트(마스터 키 32 + 꼬리표 16). 그 밖의 글은 저장하지 않는다 */
const b64of = (value: unknown, size: number) => (unb64(value, size) ? value as string : null);

/** 화면 · 기기가 보는 모양 — 공개값과 암호문뿐 */
export function publicTransfer(row: TransferRow, now: number) {
  const state: TransferState = !isFinalTransfer(row.state) && now >= row.expiresAt ? "expired" : row.state;
  return { id: row.id, state, commit: row.commit, pkA: row.pkA, pkB: row.pkB, sealed: state === "sealed" ? row.sealed : null, expiresAt: new Date(row.expiresAt).toISOString() };
}

export async function phoneVaultTransfer(identity: PhoneVaultIdentity, raw: unknown, deps: TransferDeps): Promise<PhoneVaultReply> {
  if (!deps.enabled) return NOT_FOUND;
  if (!identity) return fail(401, "UNAUTHORIZED", "로그인이 필요해요.");
  if (!agentAccess(identity.email, deps, "operator")) return NOT_FOUND;
  if (!deps.store || !deps.transfers) return TROUBLE;
  const userId = identity.userId, transfers = deps.transfers;
  const body = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const now = deps.now?.() ?? Date.now();

  if (body.op === "start") {
    const commit = b64of(body.commit, 32);
    if (!commit) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
    let key;
    try { key = await deps.store.key(userId); } catch { return TROUBLE; }
    // 옮길 열쇠가 계정에 없다 — 새 열쇠 만들기로(옮기기가 아님)
    if (!key) return fail(409, "KEY_ABSENT", "휴대폰 금고 열쇠가 아직 없어요.");
    const id = deps.newId?.() ?? crypto.randomUUID();
    const newDevice = device(body.deviceId);
    try {
      // 한 번에 하나 — 끝나지 않은 예전 옮기기는 닫는다
      for (const old of await transfers.open(userId)) await transfers.move(userId, old.id, [...TRANSFER_STATES.filter((s) => !FINAL.has(s))], { state: "cancelled" });
      await transfers.create({ id, userId, state: "waiting", commit, newDevice, oldDevice: null, pkA: null, pkB: null, sealed: null, createdAt: now, expiresAt: now + TRANSFER_LIFETIME_MS });
    } catch { return TROUBLE; }
    const notified = await deps.notify?.(userId, newDevice, id).catch(() => 0) ?? 0;
    return { status: 200, body: { id, state: "waiting", expiresAt: new Date(now + TRANSFER_LIFETIME_MS).toISOString(), notified } };
  }
  if (body.op === "pending") {
    // 옛 기기가 앱을 열 때 — 승인을 기다리는 옮기기(자기가 시작한 것은 빼고)
    let rows;
    try { rows = await transfers.open(userId); } catch { return TROUBLE; }
    const me = device(body.deviceId);
    const row = rows.find((item) => item.state === "waiting" && item.expiresAt > now && (!me || item.newDevice !== me));
    return { status: 200, body: { transfer: row ? publicTransfer(row, now) : null } };
  }

  const id = typeof body.id === "string" && UUID.test(body.id) ? body.id : null;
  if (!id) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
  let row: TransferRow | null;
  try { row = await transfers.get(userId, id); } catch { return TROUBLE; }
  if (!row) return NOT_FOUND;
  if (!isFinalTransfer(row.state) && now >= row.expiresAt) {
    await transfers.move(userId, id, [row.state], { state: "expired" }).catch(() => false);
    row = { ...row, state: "expired" };
  }
  const move = async (from: TransferState[], patch: Partial<TransferRow> & { state: TransferState }) => {
    try { return await transfers.move(userId, id, from, patch); } catch { return null; }
  };
  const reply = (patched: TransferRow) => ({ status: 200, body: { transfer: publicTransfer(patched, now) } });

  if (body.op === "get") return reply(row);
  if (isFinalTransfer(row.state)) return { ...GONE, body: { ...GONE.body, transfer: publicTransfer(row, now) } };

  if (body.op === "offer") {
    const pkA = b64of(body.pkA, 32), oldDevice = device(body.deviceId);
    if (!pkA) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
    if (oldDevice && oldDevice === row.newDevice) return fail(409, "SAME_DEVICE", "새 휴대폰이 아닌 다른 휴대폰에서 승인해 주세요.");
    if (row.state !== "waiting") return fail(409, "TAKEN", "다른 휴대폰이 먼저 승인했어요.");
    const moved = await move(["waiting"], { state: "offered", pkA, oldDevice });
    if (moved === null) return TROUBLE;
    return moved ? reply({ ...row, state: "offered", pkA, oldDevice }) : fail(409, "TAKEN", "다른 휴대폰이 먼저 승인했어요.");
  }
  if (body.op === "reveal") {
    const pkB = b64of(body.pkB, 32);
    if (!pkB) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
    // 약속 순서 — 옛 기기 공개키가 오기 전에는 열 수 없다
    if (row.state !== "offered") return fail(409, "OUT_OF_ORDER", "아직 다른 휴대폰의 승인을 기다리고 있어요.");
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", unb64(pkB, 32)!));
    if (btoa(String.fromCharCode(...digest)) !== row.commit) {
      await move(["offered"], { state: "failed" });
      return fail(409, "COMMIT_MISMATCH", "확인에 실패했어요. 새 휴대폰에서 다시 시작해 주세요.");
    }
    const moved = await move(["offered"], { state: "revealed", pkB });
    return moved ? reply({ ...row, state: "revealed", pkB }) : moved === null ? TROUBLE : GONE;
  }
  if (body.op === "seal") {
    const sealed = body.sealed && typeof body.sealed === "object" ? body.sealed as Record<string, unknown> : {};
    const nonce = b64of(sealed.nonce, 12), ct = b64of(sealed.ct, 48);
    if (!nonce || !ct) return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
    if (row.state !== "revealed") return fail(409, "OUT_OF_ORDER", "아직 보낼 차례가 아니에요.");
    const moved = await move(["revealed"], { state: "sealed", sealed: { nonce, ct } });
    return moved ? reply({ ...row, state: "sealed", sealed: { nonce, ct } }) : moved === null ? TROUBLE : GONE;
  }
  if (body.op === "done") {
    if (row.state !== "sealed") return fail(409, "OUT_OF_ORDER", "아직 받을 차례가 아니에요.");
    let key;
    try { key = await deps.store.key(userId); } catch { return TROUBLE; }
    // 받은 열쇠가 계정에 등록된 열쇠와 다르면 끝내지 않는다(앱도 보관하지 않는다)
    if (!key || body.keyId !== key.keyId) {
      await move(["sealed"], { state: "failed", sealed: null });
      return fail(409, "KEY_MISMATCH", "받은 열쇠가 계정 열쇠와 달라요. 다시 시작해 주세요.");
    }
    const moved = await move(["sealed"], { state: "done", sealed: null });
    return moved ? reply({ ...row, state: "done", sealed: null }) : moved === null ? TROUBLE : GONE;
  }
  const close: Record<string, { state: TransferState; from: TransferState[] }> = {
    fail: { state: "failed", from: ["waiting", "offered", "revealed", "sealed"] },
    decline: { state: "declined", from: ["waiting", "offered"] },
    cancel: { state: "cancelled", from: ["waiting", "offered", "revealed", "sealed"] },
  };
  const closing = typeof body.op === "string" ? close[body.op] : undefined;
  if (closing) {
    const moved = await move(closing.from, { state: closing.state, sealed: null });
    return moved ? reply({ ...row, state: closing.state, sealed: null }) : moved === null ? TROUBLE : GONE;
  }
  return fail(400, "BAD_REQUEST", "요청을 읽지 못했어요.");
}

/* 옛 기기에 가는 알림 — 종류 transfer_request. 누르면 연결 화면이 열리고 그 화면이 승인 창을 띄운다(앱이 그린 확인 창 + Face ID · 지문) */
export const TRANSFER_PUSH_TEXT = { title: "새 휴대폰이 금고 열쇠를 찾고 있어요", body: "지금 직접 설정하고 있는 내 휴대폰일 때만 승인해 주세요." } as const;
export const transferLink = (id: string) => `https://oneulstart.com${APPS_HREF}?vault=transfer&id=${id}`;
export function transferRequestApns(id: string, input: { account: string; topic: string }): ApnsMessage {
  return { pushType: "alert", priority: 10, topic: input.topic, collapseId: `transfer-${id}`.slice(0, 64), body: { aps: { alert: { title: TRANSFER_PUSH_TEXT.title, body: TRANSFER_PUSH_TEXT.body }, sound: "default", "interruption-level": "time-sensitive", "thread-id": "vault-transfer" }, account: input.account, deeplink: transferLink(id), kind: "transfer_request" } };
}
export function transferRequestFcm(id: string, input: { account: string }): FcmMessage {
  return { priority: "high", ttlS: TRANSFER_LIFETIME_MS / 1000, data: { type: "transfer_request", account: input.account, title: TRANSFER_PUSH_TEXT.title, body: TRANSFER_PUSH_TEXT.body, deeplink: transferLink(id), thread_id: "vault-transfer", stamp: "0", sound: "1" } };
}

export function memoryTransferStore(): TransferStore & { dump(): TransferRow[] } {
  const rows = new Map<string, TransferRow>();
  const copy = (row: TransferRow) => JSON.parse(JSON.stringify(row)) as TransferRow;
  return {
    async create(row) { rows.set(row.id, copy(row)); },
    async get(userId, id) { const row = rows.get(id); return row && row.userId === userId ? copy(row) : null; },
    async move(userId, id, from, patch) {
      const row = rows.get(id);
      if (!row || row.userId !== userId || !from.includes(row.state)) return false;
      rows.set(id, { ...row, ...patch });
      return true;
    },
    async open(userId) { return [...rows.values()].filter((row) => row.userId === userId && !FINAL.has(row.state)).sort((a, b) => b.createdAt - a.createdAt).map(copy); },
    dump: () => [...rows.values()].map(copy),
  };
}

type Row = { id: string; user_id: string; state: TransferState; commit_hash: string; new_device: string | null; old_device: string | null; pk_a: string | null; pk_b: string | null; sealed_nonce: string | null; sealed_ct: string | null; created_at: string; expires_at: string };
const fromRow = (row: Row): TransferRow => ({ id: row.id, userId: row.user_id, state: row.state, commit: row.commit_hash, newDevice: row.new_device, oldDevice: row.old_device, pkA: row.pk_a, pkB: row.pk_b, sealed: row.sealed_nonce && row.sealed_ct ? { nonce: row.sealed_nonce, ct: row.sealed_ct } : null, createdAt: Date.parse(row.created_at), expiresAt: Date.parse(row.expires_at) });
const COLUMNS = "id,user_id,state,commit_hash,new_device,old_device,pk_a,pk_b,sealed_nonce,sealed_ct,created_at,expires_at";
const check = (error: { code?: string } | null) => { if (error) throw new Error(`vault transfer db ${error.code ?? "error"}`); };

/** 운영 DB 표 agent_vault_transfers(supabase/migrations/20261207150000_vault_transfers.sql, 서비스 열쇠로만) */
export function supabaseTransferStore(db: SupabaseClient): TransferStore {
  const patchRow = (patch: Partial<TransferRow> & { state: TransferState }) => ({
    state: patch.state, updated_at: new Date().toISOString(),
    ...(patch.pkA !== undefined ? { pk_a: patch.pkA } : {}), ...(patch.pkB !== undefined ? { pk_b: patch.pkB } : {}),
    ...(patch.oldDevice !== undefined ? { old_device: patch.oldDevice } : {}),
    ...(patch.sealed !== undefined ? { sealed_nonce: patch.sealed?.nonce ?? null, sealed_ct: patch.sealed?.ct ?? null } : {}),
  });
  return {
    async create(row) {
      check((await db.from("agent_vault_transfers").insert({ id: row.id, user_id: row.userId, state: row.state, commit_hash: row.commit, new_device: row.newDevice, old_device: null, created_at: new Date(row.createdAt).toISOString(), expires_at: new Date(row.expiresAt).toISOString() })).error);
    },
    async get(userId, id) {
      const result = await db.from("agent_vault_transfers").select(COLUMNS).eq("user_id", userId).eq("id", id).maybeSingle();
      check(result.error);
      return result.data ? fromRow(result.data as Row) : null;
    },
    async move(userId, id, from, patch) {
      const result = await db.from("agent_vault_transfers").update(patchRow(patch)).eq("user_id", userId).eq("id", id).in("state", from).select("id");
      check(result.error);
      return (result.data ?? []).length > 0;
    },
    async open(userId) {
      const result = await db.from("agent_vault_transfers").select(COLUMNS).eq("user_id", userId).in("state", ["waiting", "offered", "revealed", "sealed"]).order("created_at", { ascending: false }).limit(5);
      check(result.error);
      return ((result.data ?? []) as Row[]).map(fromRow);
    },
  };
}
