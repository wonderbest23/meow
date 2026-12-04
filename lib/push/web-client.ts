import { nativePlatform } from "../native-app";

/*
 * 브라우저 쪽 웹 푸시 켜기(화면 코드) — 권한은 '처음 일을 맡긴 직후' 우리 질문 카드 한 장을 보인 뒤에만 묻는다(명세 06 의 6-1: 사용자가 알림을 원할 행동 직후).
 *   묻는 조건  웹 브라우저(앱 안이면 앱 푸시가 맡는다) · 서비스워커와 푸시를 지원 · 권한이 아직 '묻기 전' · 이 브라우저에서 아직 묻지 않음 · 서버가 켜 둠(GET /api/push/devices)
 *   켜기       권한 묻기 → 서비스워커(/push-sw.js) 등록 → 구독 → POST /api/push/devices → 받은 계정 표를 브라우저 저장소(Cache)에 적어 둔다(서비스워커가 다른 계정 알림을 버리려고)
 *   거절 · 실패  다시 조르지 않는다(이 브라우저에 '물었음'만 적는다). 알림을 거부해도 메일은 그대로 간다
 */
export const PUSH_SW_PATH = "/push-sw.js";
const ASKED_KEY = "oneul.push.asked.v1";
const DEVICE_KEY = "oneul.push.device.v1";
const ACCOUNT_CACHE = "oneul-push";
const ACCOUNT_KEY = "/__oneul_push_account";

export function webPushSupported(): boolean {
  if (typeof window === "undefined" || nativePlatform()) return false;
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window && window.isSecureContext;
}
const asked = () => { try { return window.localStorage.getItem(ASKED_KEY) === "1"; } catch { return true; } };
export const markPushAsked = () => { try { window.localStorage.setItem(ASKED_KEY, "1"); } catch { /* 저장소를 못 쓰면 다음에 또 물을 수 있다 */ } };

/** 지금 물어도 되나 — 되면 서버의 공개 열쇠 */
export async function pushAskDue(): Promise<string | null> {
  if (!webPushSupported() || Notification.permission !== "default" || asked()) return null;
  const res = await fetch("/api/push/devices", { cache: "no-store" }).catch(() => null);
  const body = res?.ok ? await res.json().catch(() => null) as { enabled?: boolean; publicKey?: string | null } | null : null;
  return body?.enabled && typeof body.publicKey === "string" ? body.publicKey : null;
}

function keyBytes(text: string): Uint8Array<ArrayBuffer> {
  const clean = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(clean + "=".repeat((4 - (clean.length % 4)) % 4));
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
  return out;
}
function deviceId(): string {
  try {
    const kept = window.localStorage.getItem(DEVICE_KEY);
    if (kept && /^[A-Za-z0-9_-]{16,64}$/.test(kept)) return kept;
    const made = crypto.randomUUID().replace(/-/g, "");
    window.localStorage.setItem(DEVICE_KEY, made);
    return made;
  } catch { return crypto.randomUUID().replace(/-/g, ""); }
}

export type PushEnableResult = { ok: true; granted: boolean } | { ok: false; why: string };
/** 누르는 순간 부른다(권한 창은 손님이 누른 직후에만 뜬다) */
export async function enableWebPush(publicKey: string): Promise<PushEnableResult> {
  markPushAsked();
  const permission = await Notification.requestPermission().catch(() => "denied" as NotificationPermission);
  if (permission !== "granted") return { ok: true, granted: false };
  try {
    const registration = await navigator.serviceWorker.register(PUSH_SW_PATH, { scope: "/" });
    await navigator.serviceWorker.ready;
    const subscription = await registration.pushManager.getSubscription() ?? await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
    const json = subscription.toJSON() as { endpoint?: string; keys?: { p256dh?: string; auth?: string } };
    const res = await fetch("/api/push/devices", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ device_id: deviceId(), endpoint: json.endpoint, keys: json.keys, content_hidden: false }) });
    const body = await res.json().catch(() => null) as { account?: string; error?: { message?: string } } | null;
    if (!res.ok || typeof body?.account !== "string") return { ok: false, why: body?.error?.message ?? "알림을 켜지 못했어요. 잠시 후 다시 해 주세요." };
    const cache = await caches.open(ACCOUNT_CACHE);
    await cache.put(ACCOUNT_KEY, new Response(body.account));
    return { ok: true, granted: true };
  } catch {
    return { ok: false, why: "알림을 켜지 못했어요. 잠시 후 다시 해 주세요." };
  }
}
