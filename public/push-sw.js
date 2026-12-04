/*
 * 웹 푸시 서비스워커 — 서버가 보낸 '데이터만' 꾸러미로 브라우저 알림을 그린다(참고 앱의 동작 구조 그대로: 명세 04 의 1장). 꾸러미 모양: lib/push/web-push.ts PushMessage
 *   - 계정 표(account)가 이 브라우저에 적어 둔 값과 다르면 띄우지 않는다(로그아웃 · 다른 계정)
 *   - 우리 화면이 앞에 떠 있으면 띄우지 않는다(이미 보고 있다)
 *   - 같은 일(tag)은 같은 자리를 덮어쓰고, 이미 본 번호(stamp) 이하는 버린다
 *   - 제목 · 본문은 받은 글 그대로. 단추는 없다 — 누르면 우리 주소의 그 화면만 연다(알림에서 승인 · 결제 · 제출하지 않는다)
 * 요청 가로채기(fetch)는 하지 않는다 — 이 워커는 알림만 다룬다.
 */
const ACCOUNT_CACHE = "oneul-push";
const ACCOUNT_KEY = "/__oneul_push_account";

async function savedAccount() {
  try {
    const cache = await caches.open(ACCOUNT_CACHE);
    const hit = await cache.match(ACCOUNT_KEY);
    return hit ? (await hit.text()).trim() : "";
  } catch { return ""; }
}

function safePath(link) {
  try {
    const url = new URL(typeof link === "string" ? link : "/plan/talk", self.location.origin);
    return url.origin === self.location.origin ? url.pathname + url.search : "/plan/talk";
  } catch { return "/plan/talk"; }
}

async function show(data) {
  if (!data || data.v !== 1 || typeof data.title !== "string") return;
  const account = await savedAccount();
  if (!account || data.account !== account) return;
  const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  if (windows.some((client) => client.visibilityState === "visible" && client.focused)) return;
  const tag = typeof data.tag === "string" && data.tag ? data.tag : "oneulstart";
  const stamp = Number(data.stamp) || 0;
  const shown = await self.registration.getNotifications({ tag });
  if (shown.some((item) => Number(item.data && item.data.stamp) >= stamp)) return;
  await self.registration.showNotification(data.title, {
    body: typeof data.body === "string" ? data.body : "",
    tag,
    renotify: !data.silent,
    silent: Boolean(data.silent),
    icon: "/today-startup-mark-2026-128.webp",
    badge: "/today-startup-mark-2026-128.webp",
    data: { deeplink: safePath(data.deeplink), stamp },
  });
}

self.addEventListener("push", (event) => {
  let data = null;
  try { data = event.data ? event.data.json() : null; } catch { data = null; }
  event.waitUntil(show(data));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = safePath(event.notification.data && event.notification.data.deeplink);
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const same = windows.find((client) => new URL(client.url).origin === self.location.origin);
    if (same) { await same.focus(); if ("navigate" in same) await same.navigate(path).catch(() => undefined); return; }
    await self.clients.openWindow(path);
  })());
});

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
