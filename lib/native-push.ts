/*
 * 앱 알림(푸시) · 진행 표시 · 휴대폰 금고 갱신 — 웹 화면이 앱의 네이티브 부품(OneulPush · OneulVault)을 부르는 다리.
 * 웹 브라우저에서는 아무것도 하지 않는다(nativePlatform() 이 null). 서버 길 규칙: lib/push/service.ts · lib/agent/vault-phone/service.ts
 *   syncAppPush      앱을 열 때 · 앞으로 올 때 — 기기 등록(같은 값이면 다시 보내지 않음) · 진행 표시 토큰 등록 · 진행 표시 맞추기
 *   askPushAfterWork 처음 일을 맡긴 직후 한 번 — 운영체제 알림 권한 묻기(명세 06 6-1)
 *   clearAppPush     로그아웃 직전 — 그 기기 등록 지우기 · 진행 표시 · 받은 알림 지우기(명세 04 1-8)
 *   markThreadRead   작업 대화를 열 때 — 이 기기의 그 대화 알림을 지우고 다른 기기들에도 지우라고 알린다(앱 코드: trigger=read)
 *   peopleAdded      사람 탭에서 사람을 추가했을 때 — 내 다른 기기에 알린다(대입: 친구 요청 · 수락 → 사람 탭)
 *   renewPhoneVault  앱이 앞으로 올 때 — 휴대폰 금고가 켜져 있으면 갱신 간격(min(24시간, 기간/2))마다 새 허락(명세 03 3-4)
 */
import { nativePlatform } from "./native-app";

type Registration = { deviceId: string; token: string; platform: "ios" | "android"; appBuild: string; taskProgress: boolean; contentHidden: boolean; startToken?: string; permission: string };
type PushPlugin = {
  registration(): Promise<Registration>;
  requestPermission(): Promise<{ granted: boolean }>;
  setAccount(input: { account: string }): Promise<void>;
  activityTokens(): Promise<{ deviceId: string; tokens: Array<{ displayId: string; token: string }> }>;
  reconcile(input: { displays: unknown[] }): Promise<void>;
  clear(): Promise<void>;
  clearThread?(input: { threadId: string }): Promise<void>;
  addListener?(event: string, callback: (data: { deviceId: string; displayId: string; token: string; event?: string }) => void): Promise<{ remove(): void }> | { remove(): void };
};
type VaultPlugin = {
  state(input: { userId: string }): Promise<{ deviceKeyId: string | null; deviceUser: string | null }>;
  grant(input: { userId: string; challenge: unknown; days: number }): Promise<{ sealed: { enc: string; ct: string }; days: number }>;
};
type CapacitorLike = { Plugins?: Record<string, unknown>; registerPlugin?: (name: string) => unknown };

function plugin<T>(name: string): T | null {
  if (typeof window === "undefined" || !nativePlatform()) return null;
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  return ((cap?.Plugins?.[name] as T | undefined) ?? (cap?.registerPlugin?.(name) as T | undefined)) ?? null;
}
const SYNCED = "oneul.push.synced", ASKED = "oneul.push.asked", RENEWED = "oneul.vault.renewedAt";
const store = { get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } }, set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 사생활 모드 */ } }, del: (key: string) => { try { localStorage.removeItem(key); } catch { /* 없음 */ } } };
const post = (url: string, body: unknown, method = "POST") => fetch(url, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);

export async function saveActivityToken(deviceId: string, displayId: string, token: string) {
  await post("/api/push/displays", { deviceId, displayId, token });
}

/** 앱을 열 때 · 앞으로 올 때. 스위치가 꺼져 있으면(404) 조용히 끝난다 */
export async function syncAppPush(): Promise<"skip" | "off" | "ok"> {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push) return "skip";
  const reg = await push.registration().catch(() => null);
  if (!reg) return "skip";
  const { permission: _permission, ...body } = reg;
  const fingerprint = JSON.stringify(body);
  const last = store.get(SYNCED);
  if (!last || JSON.parse(last).fingerprint !== fingerprint) {
    const res = await post("/api/push/devices", body);
    if (!res || res.status === 404) return "off";
    if (!res.ok) return "skip";
    const json = await res.json().catch(() => null) as { account?: string } | null;
    if (json?.account) await push.setAccount({ account: json.account }).catch(() => undefined);
    store.set(SYNCED, JSON.stringify({ fingerprint, deviceId: reg.deviceId }));
  }
  const pending = await push.activityTokens().catch(() => null);
  for (const item of pending?.tokens ?? []) await saveActivityToken(reg.deviceId, item.displayId, item.token);
  const listed = await fetch(`/api/push/displays?deviceId=${encodeURIComponent(reg.deviceId)}&contentHidden=${reg.contentHidden ? "1" : "0"}`).catch(() => null);
  const displays = listed?.ok ? ((await listed.json().catch(() => null)) as { displays?: unknown[] } | null)?.displays ?? [] : null;
  if (displays) await push.reconcile({ displays }).catch(() => undefined);
  return "ok";
}

/** 처음 일을 맡긴 직후 한 번 — 운영체제 알림 권한(거부해도 메일은 간다) */
export async function askPushAfterWork() {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push || store.get(ASKED)) return;
  store.set(ASKED, "1");
  await push.requestPermission().catch(() => undefined);
  await syncAppPush();
}

/** 로그아웃 직전(세션이 살아 있을 때) — 그 기기 등록만 지운다 */
export async function clearAppPush() {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push) return;
  const last = store.get(SYNCED);
  const deviceId = last ? (JSON.parse(last) as { deviceId?: string }).deviceId : null;
  if (deviceId) await post(`/api/push/devices/${encodeURIComponent(deviceId)}`, {}, "DELETE");
  await push.clear().catch(() => undefined);
  store.del(SYNCED);
}

const deviceIdOf = () => { const last = store.get(SYNCED); try { return last ? (JSON.parse(last) as { deviceId?: string }).deviceId ?? null : null; } catch { return null; } };
const READ_SENT = "oneul.push.readSent";

/** 작업 대화(work:<run>)를 열었다 — 이 기기 알림을 지우고, 같은 대화는 한 번만 다른 기기에 알린다 */
export async function markThreadRead(threadId: string) {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push || !/^work:[A-Za-z0-9_-]{1,80}$/.test(threadId)) return;
  await push.clearThread?.({ threadId }).catch(() => undefined);
  const deviceId = deviceIdOf();
  if (!deviceId || store.get(READ_SENT) === threadId) return;
  store.set(READ_SENT, threadId);
  await post("/api/push/read", { deviceId, threadId });
}

/** 사람을 추가했다 — 내 다른 기기에 알린다(사람 목록은 기기마다 따로 저장) */
export async function peopleAdded(name: string) {
  if (!plugin<PushPlugin>("OneulPush")) return;
  const deviceId = deviceIdOf();
  if (deviceId) await post("/api/push/people", { deviceId, name });
}

/** 앱이 앞으로 올 때 — 휴대폰 금고가 켜져 있으면 갱신 간격마다 새 허락(같은 기간이면 앱이 묻지 않는다) */
export async function renewPhoneVault() {
  const vault = plugin<VaultPlugin>("OneulVault");
  if (!vault) return;
  const state = await fetch("/api/agent/phone-vault").then((res) => (res.ok ? res.json() : null)).catch(() => null) as { userId?: string; keyId?: string | null; state?: string; days?: number } | null;
  const userId = state?.userId;
  if (!userId || !state?.keyId || state.state === "off" || !state.days) return;
  const device = await vault.state({ userId }).catch(() => null);
  if (device?.deviceKeyId !== state.keyId) return;
  const interval = Math.min(24 * 3_600_000, (state.days * 86_400_000) / 2);
  if (state.state === "active" && Date.now() - Number(store.get(RENEWED) ?? 0) < interval) return;
  const challenge = await post("/api/agent/phone-vault", { op: "challenge" }).then((res) => (res?.ok ? res.json() : null));
  if (!challenge) return;
  const granted = await vault.grant({ userId, challenge, days: state.days }).catch(() => null);
  if (!granted) return;
  const res = await post("/api/agent/phone-vault", { op: "grant", sealed: granted.sealed, days: granted.days });
  if (res?.ok) store.set(RENEWED, String(Date.now()));
}

export function onActivityToken(callback: (data: { deviceId: string; displayId: string; token: string }) => void): () => void {
  const push = plugin<PushPlugin>("OneulPush");
  const handle = push?.addListener?.("activityToken", callback);
  return () => { void Promise.resolve(handle).then((h) => h?.remove()); };
}

/** 금고 사건 푸시(접근 끔 · 새 열쇠 · 새 기기 연결 요청)가 오면 — 금고 상태를 다시 읽는다 */
export function onVaultChanged(callback: () => void): () => void {
  const push = plugin<PushPlugin>("OneulPush");
  const handle = push?.addListener?.("vault", () => callback());
  return () => { void Promise.resolve(handle).then((h) => h?.remove()); };
}
