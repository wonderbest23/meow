/*
 * 휴대폰 금고 설정 시트 · 새 휴대폰 옮기기 — 웹 화면과 앱 부품(OneulVault)을 잇는 다리(2026-12-06). 명세 06 7-1 ~ 7-3 · 03 3-7 · 3-8.
 * 화면: components/phone-vault-sheet.tsx · 서버 길: app/api/agent/phone-vault(+ /transfer) · 차례: lib/agent/vault-phone/transfer-flow.ts
 * 웹 브라우저(앱이 아님)에서는 끄기(offAll) · 기기 빼기만 된다 — 켜기 · 기간 바꾸기 · 새 열쇠 · 옮기기는 앱 부품이 서명 · 봉인해야 한다.
 */
import { nativePlatform } from "./native-app";
import { trustedNativeCaller } from "./native-caller";
import { appDeviceId, plugin } from "./native-push";
import { receiveOnNewPhone, sendFromOldPhone, type TransferNative, type TransferStep, type TransferView } from "./agent/vault-phone/transfer-flow";

type KeyMaterial = { keyId: string; signPk: string; logPk: string; proof: string };
type VaultPlugin = TransferNative & {
  state(input: { userId: string }): Promise<{ deviceKeyId: string | null; deviceUser: string | null }>;
  prepareKey(input: { userId: string }): Promise<KeyMaterial>;
  resetKey(input: { userId: string }): Promise<KeyMaterial>;
  commitKey(input: { userId: string; keyId: string }): Promise<{ keyId: string }>;
  grant(input: { userId: string; challenge: unknown; days: number }): Promise<{ sealed: { enc: string; ct: string }; days: number }>;
  revoke(input: { userId: string }): Promise<{ revoke: string; sig: string }>;
};
export type VaultDevice = { deviceId: string; platform: "ios" | "android"; lastSeenAt: string | null };
/** 연결 화면 맨 위 줄의 상태 — on(켜짐 · 기간) · off(꺼짐) · server(서버 금고) · waiting(계정 열쇠는 있는데 이 휴대폰엔 아직 없음) */
export type VaultStatus = { userId: string; keyId: string | null; days: number; notAfter: string | null; line: "on" | "off" | "server"; deviceKeyId: string | null; waiting: boolean; inApp: boolean };

const API = "/api/agent/phone-vault";
// 앱이 받아 주는 출처(우리 사이트)에서만 앱 부품을 부른다 — plugin() 도 거르지만 이 파일에서 문을 한 번 더 보이게(native-caller-gate)
const vault = () => (typeof window !== "undefined" && trustedNativeCaller(window.location) ? plugin<VaultPlugin>("OneulVault") : null);
async function send(url: string, body: unknown, method = "POST") {
  const res = await fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  return { status: res?.status ?? 0, body: (await res?.json().catch(() => ({}))) as Record<string, unknown> ?? {} };
}

/** 스위치가 꺼져 있거나 운영자가 아니면 null(줄을 그리지 않는다) */
export async function vaultStatus(): Promise<VaultStatus | null> {
  const res = await fetch(API, { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return null;
  const json = await res.json().catch(() => null) as { userId?: string; keyId?: string | null; days?: number; state?: string; notAfter?: string | null } | null;
  if (!json?.userId) return null;
  const plug = vault();
  const device = plug ? await plug.state({ userId: json.userId }).catch(() => null) : null;
  const keyId = json.keyId ?? null;
  return {
    userId: json.userId, keyId, days: json.days ?? 30, notAfter: json.notAfter ?? null, deviceKeyId: device?.deviceKeyId ?? null, inApp: Boolean(plug && nativePlatform()),
    line: !keyId ? "server" : json.state === "active" || json.state === "partial" ? "on" : "off",
    waiting: Boolean(plug && keyId && !device?.deviceKeyId),
  };
}

/** 허락 기간 1 · 3 · 7 · 14 · 30일(앱만) — 늘리기 · 켜기는 앱이 그린 확인 창 + Face ID · 지문 */
export async function setVaultDays(userId: string, days: number): Promise<boolean> {
  const plug = vault();
  if (!plug) return false;
  const challenge = await send(API, { op: "challenge" });
  if (challenge.status !== 200) return false;
  const granted = await plug.grant({ userId, challenge: challenge.body, days }).catch(() => null);
  if (!granted) return false;
  return (await send(API, { op: "grant", sealed: granted.sealed, days: granted.days })).status === 200;
}

/** 접근 끄기 — 앱이면 서명된 끄기, 웹이면 서명 없는 끄기(끄기만 된다) */
export async function turnVaultOff(userId: string): Promise<boolean> {
  const plug = vault();
  const signed = plug ? await plug.revoke({ userId }).catch(() => null) : null;
  const res = signed ? await send(API, { op: "revoke", revoke: signed.revoke, sig: signed.sig }) : await send(API, { op: "offAll" });
  return res.status === 200;
}
/** 모든 기기 금고 접근 끄기(분실 — 웹에서도) */
export async function turnVaultOffEverywhere(): Promise<boolean> { return (await send(API, { op: "offAll" })).status === 200; }

export async function vaultDevices(): Promise<VaultDevice[] | null> {
  const res = await send(API, { op: "devices" });
  return res.status === 200 && Array.isArray(res.body.devices) ? res.body.devices as VaultDevice[] : null;
}
export async function removeVaultDevice(deviceId: string): Promise<boolean> { return (await send(API, { op: "removeDevice", deviceId })).status === 200; }

/** 새 열쇠 만들기(있으면 바꾸기) — 앱 부품이 경고 창 + 생체 → 계정 등록(바꾸기면 replace) → 그다음 이 휴대폰에 보관. 처음이면 30일 허락까지 */
export async function makeVaultKey(userId: string, replace: boolean): Promise<boolean> {
  const plug = vault();
  if (!plug) return false;
  const made = await (replace ? plug.resetKey({ userId }) : plug.prepareKey({ userId })).catch(() => null);
  if (!made) return false;
  const registered = await send(API, { keyId: made.keyId, signPk: made.signPk, logPk: made.logPk, proof: made.proof, replace }, "PUT");
  if (registered.status !== 200) return false;
  if (!(await plug.commitKey({ userId, keyId: made.keyId }).catch(() => null))) return false;
  return setVaultDays(userId, 30);
}

const flowDeps = (onStep: (step: TransferStep) => void) => ({
  call: (body: Record<string, unknown>) => send(`${API}/transfer`, body),
  native: vault()!,
  sleep: (ms: number) => new Promise<void>((done) => setTimeout(done, ms)),
  now: () => Date.now(),
  onStep,
  deviceId: appDeviceId(),
});
/** 새 휴대폰 — 옛 휴대폰에서 열쇠를 옮겨 온다 */
export function receiveVaultKey(status: VaultStatus, onStep: (step: TransferStep) => void) {
  if (!vault() || !status.keyId) return Promise.resolve("failed" as const);
  return receiveOnNewPhone(flowDeps(onStep), { userId: status.userId, accountKeyId: status.keyId });
}
/** 옛 휴대폰 — 기다리는 옮기기 요청(알림을 눌렀거나 앱을 열었을 때) */
export async function pendingVaultTransfer(id: string | null): Promise<TransferView | null> {
  if (!vault()) return null;
  const res = id ? await send(`${API}/transfer`, { op: "get", id }) : await send(`${API}/transfer`, { op: "pending", deviceId: appDeviceId() });
  const view = res.body.transfer as TransferView | null | undefined;
  return view && view.state === "waiting" ? view : null;
}
export function sendVaultKey(userId: string, transfer: TransferView, onStep: (step: TransferStep) => void) {
  return sendFromOldPhone(flowDeps(onStep), { userId, transfer });
}
/** 진행 중 카드의 [취소] — 두 휴대폰의 차례가 다음 물음에서 '요청이 취소됐어요'로 끝난다 */
export async function cancelVaultTransfer(id: string): Promise<boolean> { return (await send(`${API}/transfer`, { op: "cancel", id })).status === 200; }
