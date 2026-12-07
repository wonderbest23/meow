/*
 * 웹 푸시 서비스워커 — 서버가 보낸 '데이터만' 꾸러미로 브라우저 알림을 그린다(참고 앱의 동작 구조 그대로: 명세 04 의 1장). 꾸러미 모양: lib/push/web-push.ts PushMessage
 *   - 계정 표(account)가 이 브라우저에 적어 둔 값과 다르면 띄우지 않는다(로그아웃 · 다른 계정)
 *   - 우리 화면이 앞에 떠 있으면 띄우지 않는다(이미 보고 있다)
 *   - 같은 일(tag)은 같은 자리를 덮어쓰고, 이미 본 번호(stamp) 이하는 버린다
 *   - 제목 · 본문은 받은 글 그대로. 단추는 사람이 필요할 때(attention) [확인하기] 하나뿐 — 누르면 우리 주소의 그 화면만 연다(알림에서 승인 · 결제 · 제출하지 않는다)
 * 요청 가로채기(fetch 이벤트)는 하지 않는다 — 이 워커는 알림만 다룬다(밀어 지운 알림을 서버에 알리는 POST 하나만 보낸다).
 */
const ACCOUNT_CACHE = "oneul-push";
const ACCOUNT_KEY = "/__oneul_push_account";
const CLEAR_TITLE = "오늘창업";
const CLEAR_BODY = "다른 기기에서 확인했어요";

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
  // 지우기 신호(다른 기기에서 그 작업을 열었다 · '내용 숨김'을 켰다) — 같은 tag(* = 전부)의 알림만 닫고 아무것도 띄우지 않는다
  if (data.kind === "clear") {
    const shown = await self.registration.getNotifications(data.tag === "*" ? {} : { tag: data.tag });
    shown.forEach((item) => item.close());
    // 브라우저는 푸시마다 보이는 알림을 요구한다 — 짧은 글 한 통을 같은 자리에 소리 없이 띄우고 곧바로 닫는다(결과는 '닫기'와 같다)
    const tag = data.tag === "*" ? "oneulstart-clear" : data.tag;
    await self.registration.showNotification(CLEAR_TITLE, { body: data.body || CLEAR_BODY, tag, silent: true, icon: "/today-startup-mark-2026-128.webp", data: { deeplink: "/plan/talk", stamp: Number(data.stamp) || 0 } });
    (await self.registration.getNotifications({ tag })).forEach((item) => item.close());
    return;
  }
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
    ...(data.attention === true ? { actions: [{ action: "open", title: "확인하기" }] } : {}),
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

// 손님이 알림을 밀어 지웠다 — 서버가 이 기기 · 이 자리에 48시간 다시 보내지 않는다(참고 앱 TaskProgressDismissReceiver). 작업 알림만
self.addEventListener("notificationclose", (event) => {
  const tag = event.notification.tag || "";
  if (!/^work:[A-Za-z0-9_-]{1,80}$/.test(tag)) return;
  event.waitUntil(fetch("/api/push/dismiss", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ tag }) }).catch(() => undefined));
});

self.addEventListener("install", () => { self.skipWaiting(); });
self.addEventListener("activate", (event) => { event.waitUntil(self.clients.claim()); });
