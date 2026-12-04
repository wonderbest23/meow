/*
 * 앱 알림(푸시) · 진행 표시 · 휴대폰 금고 갱신 — 웹 화면이 앱의 네이티브 부품(OneulPush · OneulVault)을 부르는 다리.
 * 웹 브라우저에서는 아무것도 하지 않는다(nativePlatform() 이 null). 서버 길 규칙: lib/push/service.ts · lib/agent/vault-phone/service.ts
 *   syncAppPush      앱을 열 때 · 앞으로 올 때 — 기기 등록(같은 값이면 다시 보내지 않음) · 진행 표시 토큰 등록 · 진행 표시 맞추기
 *   appPushAskDue · enableAppPush · markAppPushAsked  처음 일을 맡긴 직후 한 번 — 우리 질문 카드('끝나거나 확인이 필요할 때 알려 드릴까요?', 명세 06 6-1 ·
 *                    app/plan/talk/TalkPushAsk.tsx, 웹 푸시와 같은 카드)에서 '알려 주세요'를 누른 뒤에만 운영체제 권한 창. 구현(앱 코드 + 실측 카드)
 *   clearAppPush     로그아웃 직전 — 그 기기 등록 지우기 · 진행 표시 · 받은 알림 지우기(명세 04 1-8)
 *   renewPhoneVault  앱이 앞으로 올 때 — 휴대폰 금고가 켜져 있으면 갱신 간격(min(24시간, 기간/2))마다 새 허락(명세 03 3-4)
 */
import { nativePlatform } from "./native-app";
import { trustedNativeCaller } from "./native-caller";

type Registration = { deviceId: string; token: string; platform: "ios" | "android"; appBuild: string; taskProgress: boolean; contentHidden: boolean; startToken?: string; permission: string };
type PushPlugin = {
  registration(): Promise<Registration>;
  requestPermission(): Promise<{ granted: boolean }>;
  setAccount(input: { account: string }): Promise<void>;
  activityTokens(): Promise<{ deviceId: string; tokens: Array<{ displayId: string; token: string }> }>;
  reconcile(input: { displays: unknown[] }): Promise<void>;
  clear(): Promise<void>;
  addListener?(event: string, callback: (data: { deviceId: string; displayId: string; token: string }) => void): Promise<{ remove(): void }> | { remove(): void };
};
type VaultPlugin = {
  state(input: { userId: string }): Promise<{ deviceKeyId: string | null; deviceUser: string | null }>;
  grant(input: { userId: string; challenge: unknown; days: number }): Promise<{ sealed: { enc: string; ct: string }; days: number }>;
};
type CapacitorLike = { Plugins?: Record<string, unknown>; registerPlugin?: (name: string) => unknown };

export function plugin<T>(name: string): T | null {
  if (typeof window === "undefined" || !nativePlatform()) return null;
  // 앱이 거절할 화면(우리 사이트가 아닌 곳)에서는 부르지 않는다 — 거절은 console.error 로 남는다(lib/native-caller.ts)
  if (!trustedNativeCaller(window.location)) return null;
  const cap = (window as unknown as { Capacitor?: CapacitorLike }).Capacitor;
  return ((cap?.Plugins?.[name] as T | undefined) ?? (cap?.registerPlugin?.(name) as T | undefined)) ?? null;
}
const SYNCED = "oneul.push.synced", ASKED = "oneul.push.asked", RENEWED = "oneul.vault.renewedAt";
const store = { get: (key: string) => { try { return localStorage.getItem(key); } catch { return null; } }, set: (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* 사생활 모드 */ } }, del: (key: string) => { try { localStorage.removeItem(key); } catch { /* 없음 */ } } };
/** 이 앱 기기 번호(앱 알림 등록 때 적어 둔 것) — 옮기기에서 새 휴대폰 자신에게 알림을 보내지 않게 */
export function appDeviceId(): string | null {
  const last = store.get(SYNCED);
  try { return last ? (JSON.parse(last) as { deviceId?: string }).deviceId ?? null : null; } catch { return null; }
}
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
/** 앱 안이고 아직 묻지 않았으면 true — 질문 카드를 그릴 차례 */
export function appPushAskDue(): boolean {
  return Boolean(plugin<PushPlugin>("OneulPush")) && !store.get(ASKED);
}
/** '괜찮아요' — 다시 묻지 않는다(권한 창을 띄우지 않음) */
export function markAppPushAsked() { store.set(ASKED, "1"); }
/** '알려 주세요'를 누른 뒤에만 운영체제 권한 창(명세 06 6-1: 우리 화면 한 장 → 권한). 거절해도 메일로 받는다 */
export async function enableAppPush(): Promise<{ ok: true } | { ok: false; why: string }> {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push) return { ok: false, why: "이 앱에서는 알림을 켤 수 없어요." };
  store.set(ASKED, "1");
  const result = await push.requestPermission().catch(() => ({ granted: false }));
  await syncAppPush();
  return result.granted ? { ok: true } : { ok: false, why: "알림이 꺼져 있어요. 휴대폰 설정 › 오늘창업에서 켤 수 있어요. 메일로는 계속 알려 드려요." };
}

/** 운영체제 알림 권한(granted · denied · prompt)과 이미 물었는지 — 앱 밖이면 null. 권한 창은 띄우지 않는다(내 설정 › 알림의 꺼짐 안내 줄, lib/push/os-settings.ts) */
export async function appPushPermission(): Promise<{ permission: string; asked: boolean } | null> {
  const push = plugin<PushPlugin>("OneulPush");
  if (!push) return null;
  const reg = await push.registration().catch(() => null);
  return reg ? { permission: reg.permission, asked: Boolean(store.get(ASKED)) } : null;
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

type WidgetPlugin = { homeWidget?(): Promise<{ addable: boolean }>; addHomeWidget?(): Promise<{ asked: boolean }> };
/** 홈 화면 위젯 — 안드로이드는 앱이 바로 붙이기를 요청할 수 있다(명세 04 6장 home_widget_add). 아이폰은 운영체제 규칙상 앱이 붙일 수 없어 안내만 */
export async function homeWidgetAddable(): Promise<"ask" | "guide" | null> {
  const push = plugin<PushPlugin & WidgetPlugin>("OneulPush");
  if (!push) return null;
  if (nativePlatform() === "ios") return "guide";
  const result = await push.homeWidget?.().catch(() => ({ addable: false }));
  return result?.addable ? "ask" : "guide";
}
export async function addHomeWidget(): Promise<boolean> {
  const push = plugin<PushPlugin & WidgetPlugin>("OneulPush");
  return Boolean((await push?.addHomeWidget?.().catch(() => ({ asked: false })))?.asked);
}
