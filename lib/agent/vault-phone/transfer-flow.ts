/*
 * 새 휴대폰으로 금고 열쇠 옮기기 — 두 휴대폰의 차례(화면 없이, 부품을 끼워 쓴다). 화면: components/phone-vault-sheet.tsx · 다리: lib/native-vault.ts
 * 시험: scripts/phone-vault-transfer.test.ts 가 가짜 앱 부품(기준 암호 transfer-crypto.ts)과 진짜 서버 규칙(transfer.ts)을 이어 두 휴대폰을 끝까지 돌린다.
 * 열쇠 · 임시 비밀키는 앱 부품 안에만 있다. 이 차례가 만지는 것은 공개값 · 6자리 숫자(새 휴대폰 화면에 보여 줄 것) · 암호문뿐.
 */
import type { TransferState } from "./transfer";

export type TransferView = { id: string; state: TransferState; commit: string; pkA: string | null; pkB: string | null; sealed: { nonce: string; ct: string } | null; expiresAt: string };
export type TransferResult = "done" | "failed" | "expired" | "cancelled" | "declined" | "taken";
export type TransferCall = (body: Record<string, unknown>) => Promise<{ status: number; body: Record<string, unknown> }>;
export type TransferNative = {
  transferStart(input: { userId: string }): Promise<{ commit: string }>;
  transferCode(input: { userId: string; id: string; commit: string; pkA: string }): Promise<{ pkB: string; code: string }>;
  transferAccept(input: { userId: string; nonce: string; ct: string; accountKeyId: string }): Promise<{ keyId: string }>;
  transferApprove(input: { userId: string; id: string }): Promise<{ pkA: string }>;
  transferSeal(input: { userId: string; id: string; commit: string; pkB: string }): Promise<{ sealed: { nonce: string; ct: string } }>;
};
export type TransferStep =
  | { step: "waiting"; id: string; expiresAt: string }        // 새 휴대폰: 옛 휴대폰의 승인을 기다림
  | { step: "code"; id: string; code: string }                 // 새 휴대폰: 6자리 숫자를 보여 준다(옛 휴대폰에 입력)
  | { step: "typeCode"; id: string }                           // 옛 휴대폰: 새 휴대폰의 숫자를 입력할 차례
  | { step: "sent"; id: string }                               // 옛 휴대폰: 봉인을 보냄
  | { step: "end"; result: TransferResult };
export type FlowDeps = { call: TransferCall; native: TransferNative; sleep(ms: number): Promise<void>; now(): number; onStep?(step: TransferStep): void; pollMs?: number; deviceId?: string | null };

const errorCode = (error: unknown) => (error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : String(error));
const transferOf = (body: Record<string, unknown>) => (body.transfer && typeof body.transfer === "object" ? body.transfer as TransferView : null);
const FINAL: Record<string, TransferResult> = { done: "done", failed: "failed", expired: "expired", cancelled: "cancelled", declined: "declined" };

/** 상태가 바뀔 때까지 묻는다 — 끝난 상태나 만료면 그 결과 */
async function waitFor(deps: FlowDeps, id: string, until: TransferState, deadline: number): Promise<TransferView | TransferResult> {
  for (;;) {
    const res = await deps.call({ op: "get", id }).catch(() => null);
    const view = res ? transferOf(res.body) : null;
    if (view?.state === until) return view;
    if (view && FINAL[view.state]) return FINAL[view.state]!;
    if (deps.now() >= deadline) return "expired";
    await deps.sleep(deps.pollMs ?? 2000);
  }
}
const end = (deps: FlowDeps, result: TransferResult) => { deps.onStep?.({ step: "end", result }); return result; };

/** 새 휴대폰 — 약속 → 승인 기다림 → 숫자 보여 주기 → 받아서 key_id 확인 · 보관 */
export async function receiveOnNewPhone(deps: FlowDeps, input: { userId: string; accountKeyId: string }): Promise<TransferResult> {
  const { commit } = await deps.native.transferStart({ userId: input.userId });
  const started = await deps.call({ op: "start", commit, deviceId: deps.deviceId ?? null });
  const id = typeof started.body.id === "string" ? started.body.id : null;
  if (started.status !== 200 || !id) return end(deps, "failed");
  const deadline = Date.parse(String(started.body.expiresAt)) || deps.now() + 600_000;
  deps.onStep?.({ step: "waiting", id, expiresAt: String(started.body.expiresAt) });
  const offered = await waitFor(deps, id, "offered", deadline);
  if (typeof offered === "string") return end(deps, offered);
  const { pkB, code } = await deps.native.transferCode({ userId: input.userId, id, commit, pkA: offered.pkA! });
  const revealed = await deps.call({ op: "reveal", id, pkB });
  if (revealed.status !== 200) return end(deps, "failed");
  deps.onStep?.({ step: "code", id, code });
  const sealed = await waitFor(deps, id, "sealed", deadline);
  if (typeof sealed === "string") return end(deps, sealed);
  let keyId: string;
  try { keyId = (await deps.native.transferAccept({ userId: input.userId, nonce: sealed.sealed!.nonce, ct: sealed.sealed!.ct, accountKeyId: input.accountKeyId })).keyId; } catch {
    await deps.call({ op: "fail", id }).catch(() => null);
    return end(deps, "failed");
  }
  const done = await deps.call({ op: "done", id, keyId });
  return end(deps, done.status === 200 ? "done" : "failed");
}

/** 옛 휴대폰 — 확인 창 + 생체로 승인 → 숫자 입력 차례 → 같으면 봉인 보내기 → 새 휴대폰이 받을 때까지 */
export async function sendFromOldPhone(deps: FlowDeps, input: { userId: string; transfer: Pick<TransferView, "id" | "expiresAt"> }): Promise<TransferResult> {
  const id = input.transfer.id;
  const deadline = Date.parse(input.transfer.expiresAt) || deps.now() + 600_000;
  let pkA: string;
  try { pkA = (await deps.native.transferApprove({ userId: input.userId, id })).pkA; } catch (error) {
    if (errorCode(error) === "declined") { await deps.call({ op: "decline", id }).catch(() => null); return end(deps, "declined"); }
    return end(deps, "failed");
  }
  const offered = await deps.call({ op: "offer", id, pkA, deviceId: deps.deviceId ?? null });
  if (offered.status !== 200) {
    const code = (offered.body.error as { code?: string } | undefined)?.code;
    return end(deps, code === "TAKEN" ? "taken" : code === "TRANSFER_CLOSED" ? (FINAL[transferOf(offered.body)?.state ?? ""] ?? "failed") : "failed");
  }
  deps.onStep?.({ step: "typeCode", id });
  const revealed = await waitFor(deps, id, "revealed", deadline);
  if (typeof revealed === "string") return end(deps, revealed);
  let sealed: { nonce: string; ct: string };
  try { sealed = (await deps.native.transferSeal({ userId: input.userId, id, commit: revealed.commit, pkB: revealed.pkB! })).sealed; } catch (error) {
    const cancelled = errorCode(error) === "cancelled";
    await deps.call({ op: cancelled ? "cancel" : "fail", id }).catch(() => null);
    return end(deps, cancelled ? "cancelled" : "failed");
  }
  const sent = await deps.call({ op: "seal", id, sealed });
  if (sent.status !== 200) return end(deps, "failed");
  deps.onStep?.({ step: "sent", id });
  const done = await waitFor(deps, id, "done", deadline);
  return end(deps, typeof done === "string" ? done : "done");
}
