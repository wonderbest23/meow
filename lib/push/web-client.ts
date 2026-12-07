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

/* ── 알림 남은 규칙의 화면 쪽(lib/push/notice-sync.ts) ── */
async function pushRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!webPushSupported()) return null;
  return (await navigator.serviceWorker.getRegistration("/").catch(() => undefined)) ?? null;
}
/** 이 기기에 떠 있는 알림 닫기 — tag 가 없으면 전부. 닫은 수 */
export async function closeShownNotices(tag?: string): Promise<number> {
  const registration = await pushRegistration();
  if (!registration) return 0;
  const shown = await registration.getNotifications(tag ? { tag } : {}).catch(() => [] as Notification[]);
  shown.forEach((item) => item.close());
  return shown.length;
}
/*
 * 꺼진 기능의 주소는 화면이 부르지 않는다(규칙 시험 scripts/site-check-doors.test.ts) — 웹 푸시가 꺼져 있으면(WEB_PUSH_ENABLED · 열쇠 · 문)
 * /api/push/web-read 는 404 라, 서버가 켜 두었는지(GET /api/push/devices 의 enabled — 이 길 자체는 꺼져 있어도 200)를 이 화면에서 한 번만 묻고
 * 켜져 있을 때만 부른다(2026-12-07 점검 C-23: '알림에서 내용 가리기'를 켜면 콘솔 404).
 */
let pushOpenOnce: Promise<boolean> | null = null;
export function webPushServerOpen(): Promise<boolean> {
  pushOpenOnce ??= fetch("/api/push/devices", { cache: "no-store" })
    .then(async (res) => res.ok && (await res.json().catch(() => null) as { enabled?: boolean } | null)?.enabled === true)
    .catch(() => false);
  return pushOpenOnce;
}
const pushRead = async (body: Record<string, unknown>) => {
  if (!(await webPushServerOpen())) return;
  await fetch("/api/push/web-read", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
};
/** 그 작업 화면을 열었다 — 이 기기 알림은 바로 닫고, 서버가 미뤄 둔 것을 버리고 다른 기기 알림을 닫는다 */
export async function markRunSeen(runId: string): Promise<void> {
  await closeShownNotices(`work:${runId}`);
  await pushRead({ run: runId });
}
/** '내용 숨김'을 켰다 — 모든 기기의 떠 있는 알림을 닫는다 */
export async function clearAllShownNotices(): Promise<void> {
  await closeShownNotices();
  await pushRead({ hidden: true });
}
/** 화면을 열 때 진행 중 작업 목록과 맞추기 — 목록에 없는 작업 알림(유령)을 닫는다. 목록을 못 받으면 아무것도 닫지 않는다 */
export async function syncShownNotices(ghosts: (shown: string[], active: string[]) => string[]): Promise<number> {
  const registration = await pushRegistration();
  if (!registration) return 0;
  const res = await fetch("/api/agent/runs/active", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) return 0;
  const body = await res.json().catch(() => null) as { runs?: Array<{ id: string }> } | null;
  if (!Array.isArray(body?.runs)) return 0;
  const shown = await registration.getNotifications().catch(() => [] as Notification[]);
  const close = new Set(ghosts(shown.map((item) => item.tag), body.runs.map((run) => run.id)));
  let closed = 0;
  for (const item of shown) if (close.has(item.tag)) { item.close(); closed += 1; }
  return closed;
}
