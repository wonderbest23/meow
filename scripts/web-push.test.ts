import assert from "node:assert/strict";
import { createDecipheriv, createECDH, generateKeyPairSync, hkdfSync, randomBytes, verify } from "node:crypto";
import { readFileSync } from "node:fs";
import vm from "node:vm";

/*
 * 웹 푸시(브라우저 알림) 규칙 — 실제 푸시 회사 0(가짜 fetch) · 운영 DB 0. 근거: 저장소 밖 명세 04 의 1장 · 규칙 1~19, 명세 06 의 6장(push-rules 목록 · push_devices 표).
 *   a) 암호화    aes128gcm 몸통을 Node 의 다른 암호 길(hkdfSync · aes-128-gcm)로 풀면 원문이 나온다(RFC 8291) · VAPID 서명은 ES256 로 검증된다(RFC 8292)
 *   b) 받을 곳   알려진 푸시 회사 https 주소만(아무 주소로나 요청을 보내지 않는다) · 구독 열쇠 모양 검사 · 기기 등록 몸통 검사
 *   c) 꾸러미    서버가 완성한 제목 · 본문 · 우리 경로만 · 단추(승인 · 결제) 칸 없음 · 같은 일은 같은 tag · 내용 숨김이면 세부 없음
 *   d) 보내기    201 → 보냄 · 404/410 → 기기 끔 · 429/5xx → 다시 · 스위치 · 열쇠가 없으면 '아직 없음' · 진행 중 걸음은 안 보냄 · 알림을 못 받아도 메일은 간다
 *   e) 서비스워커 다른 계정 꾸러미 버림 · 화면을 보고 있으면 안 띄움 · 옛 번호 버림 · 누르면 우리 주소만 · 요청 가로채기 없음
 *   f) 예약 알림  메일과 같은 때만 기기 알림(끄면 둘 다 안 감)
 *   g) 연결      SQL(명세 06 의 push_devices 그대로 · RLS) · 운영 상태 '선택' · 탈퇴 · 로그아웃 때 기기 지움 · API 는 운영자 + 스위치 · 묻는 때는 처음 일을 맡긴 직후
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const b64u = (bytes: Buffer | Uint8Array) => Buffer.from(bytes).toString("base64url");

async function main() {
  const wp = await import("../lib/push/web-push");
  const { webPushChannel, workPushMessage, pushToDevices } = await import("../lib/push/channel");
  const { deviceInput, memoryPushDevices, removePushDeviceRows } = await import("../lib/push/devices");
  const { chooseChannels, standardChannels, DEFAULT_WORK_PREFS } = await import("../lib/notify-work/channels");
  const { buildWorkNotice } = await import("../lib/notify-work/content");

  // 받는 브라우저의 열쇠(가짜) · 서버 VAPID 열쇠(가짜)
  const receiver = createECDH("prime256v1"); receiver.generateKeys();
  const keys = { p256dh: b64u(receiver.getPublicKey()), auth: b64u(randomBytes(16)) };
  const vapid = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = vapid.privateKey.export({ format: "jwk" }) as { d: string; x: string; y: string };
  const config = { publicKey: b64u(Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x, "base64url"), Buffer.from(jwk.y, "base64url")])), privateKey: jwk.d, subject: "mailto:ops@example.com" };
  const ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123";
  const device = { deviceId: "dev_0123456789abcdef", userId: "user-1", endpoint: ENDPOINT, keys, contentHidden: false };

  const decrypt = (body: Uint8Array) => {
    const buf = Buffer.from(body);
    const salt = buf.subarray(0, 16), rs = buf.readUInt32BE(16), idlen = buf[20], asPublic = buf.subarray(21, 21 + idlen), sealed = buf.subarray(21 + idlen);
    assert.equal(rs, 4096); assert.equal(idlen, 65);
    const ecdh = receiver.computeSecret(asPublic);
    const ikm = Buffer.from(hkdfSync("sha256", ecdh, Buffer.from(keys.auth, "base64url"), Buffer.concat([Buffer.from("WebPush: info\0"), receiver.getPublicKey(), asPublic]), 32));
    const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
    const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
    decipher.setAuthTag(sealed.subarray(sealed.length - 16));
    const padded = Buffer.concat([decipher.update(sealed.subarray(0, sealed.length - 16)), decipher.final()]);
    assert.equal(padded[padded.length - 1], 2, "마지막 덩어리 표시");
    return padded.subarray(0, padded.length - 1).toString("utf8");
  };

  // ── a) 암호화 ──
  await rule("a) aes128gcm — Node 의 다른 길(hkdfSync · aes-128-gcm)로 풀면 원문 · 같은 글도 매번 다른 암호문 · 3000바이트 넘으면 거절", async () => {
    const text = JSON.stringify({ v: 1, title: "맡기신 일을 마쳤어요", body: "결과는 화면에서 확인해 주세요." });
    const one = await wp.encryptPushPayload(new TextEncoder().encode(text), keys);
    const two = await wp.encryptPushPayload(new TextEncoder().encode(text), keys);
    assert.equal(decrypt(one), text);
    assert.equal(decrypt(two), text);
    assert.notDeepEqual(Buffer.from(one), Buffer.from(two), "salt · 서버 열쇠가 매번 새로");
    await assert.rejects(wp.encryptPushPayload(new Uint8Array(3001), keys), /too large/);
  });
  await rule("a) VAPID — ES256 서명이 공개 열쇠로 검증되고, aud = 푸시 회사 주소 · exp 12시간 · sub 연락처", async () => {
    const now = Date.parse("2026-12-07T00:00:00Z");
    const header = await wp.vapidAuthorization(ENDPOINT, config, now);
    const match = /^vapid t=([^.]+)\.([^.]+)\.([^,]+), k=(.+)$/.exec(header);
    assert.ok(match, header.slice(0, 20));
    const [, h, c, sig, k] = match!;
    assert.equal(k, config.publicKey);
    assert.ok(verify("sha256", Buffer.from(`${h}.${c}`), { key: vapid.publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url")), "서명 검증");
    const claims = JSON.parse(Buffer.from(c, "base64url").toString());
    assert.deepEqual(claims, { aud: "https://fcm.googleapis.com", exp: now / 1000 + 12 * 3600, sub: "mailto:ops@example.com" });
  });
  await rule("a) 열쇠 설정 — 모양이 틀리거나 하나라도 없으면 null · 스위치는 \"1\" 만", () => {
    assert.ok(wp.vapidConfig({ VAPID_PUBLIC_KEY: config.publicKey, VAPID_PRIVATE_KEY: config.privateKey, VAPID_SUBJECT: config.subject }));
    assert.equal(wp.vapidConfig({ VAPID_PUBLIC_KEY: config.publicKey, VAPID_PRIVATE_KEY: config.privateKey }), null, "연락처 없음");
    assert.equal(wp.vapidConfig({ VAPID_PUBLIC_KEY: "short", VAPID_PRIVATE_KEY: config.privateKey, VAPID_SUBJECT: config.subject }), null);
    assert.equal(wp.vapidConfig({ VAPID_PUBLIC_KEY: config.publicKey, VAPID_PRIVATE_KEY: config.privateKey, VAPID_SUBJECT: "ops@example.com" }), null, "mailto: 없이");
    for (const value of [undefined, "0", "true", ""]) assert.equal(wp.webPushEnabled(value === undefined ? {} : { WEB_PUSH_ENABLED: value }), false);
    assert.equal(wp.webPushEnabled({ WEB_PUSH_ENABLED: "1" }), true);
  });

  // ── b) 받을 곳 ──
  await rule("b) 푸시 회사 주소만 — http · 다른 회사 · 사용자 정보 · 다른 포트 · 비슷한 이름은 거절", () => {
    for (const ok of [ENDPOINT, "https://updates.push.services.mozilla.com/wpush/v2/x", "https://web.push.apple.com/abc", "https://wns2-par02p.notify.windows.com/w/?token=x"]) assert.ok(wp.pushEndpointOk(ok), ok);
    for (const bad of ["http://fcm.googleapis.com/x", "https://evil.example.com/x", "https://fcm.googleapis.com.evil.com/x", "https://user:pw@fcm.googleapis.com/x", "https://fcm.googleapis.com:8443/x", "https://169.254.169.254/latest", "javascript:alert(1)", 42]) assert.ok(!wp.pushEndpointOk(bad), String(bad));
  });
  await rule("b) 기기 등록 몸통 — 기기 번호 · 주소 · 열쇠 모양 · 내용 숨김 참/거짓 · 같은 브라우저는 한 줄 · 같은 번호가 다른 계정으로 오면 옮긴다", async () => {
    assert.ok(deviceInput("u1", { device_id: device.deviceId, endpoint: ENDPOINT, keys }).ok);
    for (const [body, why] of [[{ device_id: "short", endpoint: ENDPOINT, keys }, "device_id"], [{ device_id: device.deviceId, endpoint: "https://evil.example.com/x", keys }, "endpoint"], [{ device_id: device.deviceId, endpoint: ENDPOINT, keys: { p256dh: keys.p256dh, auth: "x" } }, "keys"], [{ device_id: device.deviceId, endpoint: ENDPOINT, keys, content_hidden: "yes" }, "content_hidden"]] as const) {
      const checked = deviceInput("u1", body);
      assert.ok(!checked.ok && checked.why === why, why);
    }
    const store = memoryPushDevices();
    const now = new Date();
    await store.upsert({ ...device, deviceId: "dev_aaaaaaaaaaaaaaaa" }, now);
    await store.upsert({ ...device, deviceId: "dev_bbbbbbbbbbbbbbbb" }, now);
    assert.equal(store.rows.length, 1, "같은 endpoint 는 한 줄");
    await store.upsert({ ...device, deviceId: "dev_bbbbbbbbbbbbbbbb", userId: "user-2" }, now);
    assert.equal((await store.active("user-1")).length, 0, "다른 계정으로 옮김");
    assert.equal((await store.active("user-2")).length, 1);
    assert.equal(await store.remove("user-1", "dev_bbbbbbbbbbbbbbbb"), false, "남의 기기는 못 지운다");
    assert.equal(await store.remove("user-2", "dev_bbbbbbbbbbbbbbbb"), true);
  });

  // ── c) 꾸러미 ──
  await rule("c) 꾸러미 — 칸이 정해져 있다(단추 · 승인 · 결제 칸 없음) · 경로는 우리 주소만 · 글자 길이 · 꺾쇠 거름", () => {
    const message = wp.pushMessage({ account: "acc", kind: "work", tag: "work:r1", stamp: 3, title: "<b>맡기신 일을 마쳤어요</b>", body: "x".repeat(400), deeplink: "https://evil.example.com/steal", silent: false });
    assert.deepEqual(Object.keys(message).sort(), ["account", "body", "deeplink", "kind", "silent", "stamp", "tag", "title", "v"]);
    assert.equal(message.deeplink, "/plan/talk");
    assert.ok(!/[<>]/.test(message.title));
    assert.equal(message.body.length, 160);
    assert.equal(wp.pushPath("javascript:alert(1)"), "/plan/talk");
    assert.equal(wp.pushPath("//evil.example.com/x"), "/plan/talk");
    assert.equal(wp.pushPath("https://oneulstart.com/plan/talk?run=r1"), "/plan/talk?run=r1");
  });
  await rule("c) 작업 알림 → 꾸러미: 문구 표 글 그대로 · 같은 일은 같은 tag · 기기가 '내용 숨김'이면 세부 없음", () => {
    const one = buildWorkNotice({ runId: "run-abc", owner: "alias-1", stamp: 1, status: { kind: "needs_human", need: "approval", detail: "스마트스토어 주문 확인" }, siteName: "스마트스토어" });
    const two = buildWorkNotice({ runId: "run-abc", owner: "alias-1", stamp: 2, status: { kind: "done", detail: "주문 3건 확인" } });
    const a = workPushMessage(one, "acc", false, true), b = workPushMessage(two, "acc", false, true);
    assert.equal(a.tag, b.tag, "같은 자리");
    assert.equal(a.title, one.title);
    assert.ok(a.body.includes("스마트스토어 주문 확인"));
    const hidden = workPushMessage(one, "acc", true, true);
    assert.ok(!hidden.body.includes("스마트스토어"), "내용 숨김");
    assert.equal(a.deeplink.startsWith("/plan/talk"), true);
  });

  // ── d) 보내기 ──
  const fakeFetch = (status: number, seen: Array<{ url: string; headers: Record<string, string>; body: Uint8Array }> = []) => (async (url: string, init: RequestInit) => { seen.push({ url, headers: init.headers as Record<string, string>, body: new Uint8Array(init.body as ArrayBuffer) }); return new Response(null, { status }); }) as unknown as typeof fetch;
  await rule("d) 보내기 — 201 보냄(암호문 · 머리) · 410 → 기기 끔 · 429 · 503 다시 · 다른 주소면 보내지 않음", async () => {
    const seen: Array<{ url: string; headers: Record<string, string>; body: Uint8Array }> = [];
    const message = wp.pushMessage({ account: "acc", kind: "work", tag: "work:r1", stamp: 1, title: "맡기신 일을 마쳤어요", body: "결과는 화면에서 확인해 주세요.", deeplink: "/plan/talk", silent: true });
    assert.deepEqual(await wp.sendWebPush(device, message, config, { fetcher: fakeFetch(201, seen) }), { status: "sent" });
    assert.equal(seen[0].headers["Content-Encoding"], "aes128gcm");
    assert.equal(seen[0].headers.Urgency, "normal", "소리 없는 소식은 보통");
    assert.ok(seen[0].headers.Topic.length <= 32);
    assert.deepEqual(JSON.parse(decrypt(seen[0].body)), message, "받는 브라우저만 풀 수 있는 꾸러미");
    assert.deepEqual(await wp.sendWebPush(device, message, config, { fetcher: fakeFetch(410) }), { status: "gone" });
    assert.deepEqual(await wp.sendWebPush(device, message, config, { fetcher: fakeFetch(429) }), { status: "failed", retryable: true });
    assert.deepEqual(await wp.sendWebPush(device, message, config, { fetcher: fakeFetch(400) }), { status: "failed", retryable: false });
    let called = false;
    assert.deepEqual(await wp.sendWebPush({ ...device, endpoint: "https://evil.example.com/x" }, message, config, { fetcher: (async () => { called = true; return new Response(null, { status: 201 }); }) as unknown as typeof fetch }), { status: "gone" });
    assert.equal(called, false, "다른 주소에는 요청 0");
    const disabled: string[] = [];
    const result = await pushToDevices([device], (_d, account) => ({ ...message, account }), { enabled: true, config, disable: async (id) => { disabled.push(id); }, fetcher: fakeFetch(404) });
    assert.deepEqual(result, { status: "no_target" });
    assert.deepEqual(disabled, [device.deviceId], "사라진 구독은 끈다");
  });
  await rule("d) 작업 알림 길 — 스위치 · 열쇠가 없으면 '아직 없음' · 진행 중 걸음은 안 보냄 · 웹 푸시를 못 받아도 메일은 간다 · 기본 수단 목록에 끼운다", async () => {
    const off = webPushChannel({ enabled: false, config, disable: async () => undefined });
    const noKey = webPushChannel({ enabled: true, config: null, disable: async () => undefined });
    const on = webPushChannel({ enabled: true, config, disable: async () => undefined, fetcher: fakeFetch(201) });
    const notice = buildWorkNotice({ runId: "run-1", owner: "alias-1", stamp: 1, status: { kind: "done" } });
    const running = buildWorkNotice({ runId: "run-1", owner: "alias-1", stamp: 1, status: { kind: "running", done: 1, total: 3 } });
    const plan = (channel: typeof on, n = notice, target: Record<string, unknown> = { email: "a@b.co", webPush: [device] }) => chooseChannels(n, { prefs: DEFAULT_WORK_PREFS, channels: standardChannels({ mail: { key: "k", from: "f@x.co" }, webPush: channel }), target, now: Date.parse("2026-12-07T03:00:00Z") });
    assert.equal(plan(off).find((item) => item.channel.id === "web_push")?.action, "skip");
    assert.equal(plan(noKey).find((item) => item.channel.id === "web_push")?.action, "skip");
    assert.equal(plan(on).find((item) => item.channel.id === "web_push")?.action, "send");
    const runningPlan = plan(on, running).find((item) => item.channel.id === "web_push");
    assert.ok(runningPlan?.action === "send" && runningPlan.sound === false, "진행 중 걸음은 같은 자리를 조용히 고친다(명세 04 의 2-4)");
    const noDevice = plan(on, notice, { email: "a@b.co" });
    assert.equal(noDevice.find((item) => item.channel.id === "mail")?.action, "send", "메일은 그대로");
    assert.equal(await on.send(notice, { webPush: [device] }).then((r) => r.status), "sent");
    assert.match(read("lib/agent/remote/notices.ts"), /standardChannels\(\{ mail: landingEmailConfiguration\(\), webPush: webPushChannelServer\(\)(, iosPush: appPushChannelFromEnv\(\))? \}\)/, "작업 알림이 이 길을 쓴다(앱 푸시 길과 나란히)");
    assert.match(read("lib/agent/remote/notices.ts"), /\.\.\.\(await webPushTarget\(userId\)\)/, "받을 곳에 켜 둔 브라우저");
  });

  // ── e) 서비스워커 ──
  await rule("e) 서비스워커 — 다른 계정 버림 · 화면을 보고 있으면 안 띄움 · 같은 tag 의 옛 번호 버림 · 누르면 우리 주소만 · 요청 가로채기 없음", async () => {
    const source = read("public/push-sw.js");
    assert.ok(!/addEventListener\("fetch"/.test(source), "요청 가로채기 없음");
    assert.equal((source.match(/actions\s*:/g) ?? []).length, 1, "단추는 한 곳 — attention 일 때 [확인하기] 하나");
    assert.match(source, /data\.attention === true \? \{ actions: \[\{ action: "open", title: "확인하기" \}\] \}/);
    const listeners: Record<string, (event: unknown) => void> = {};
    const shown: Array<{ title: string; options: { tag: string; data: { deeplink: string; stamp: number } } }> = [];
    const opened: string[] = [];
    let account = "acc-1";
    let windows: Array<{ url: string; visibilityState: string; focused: boolean; focus(): Promise<void>; navigate(path: string): Promise<void> }> = [];
    const self = {
      location: { origin: "https://oneulstart.com" },
      addEventListener: (name: string, fn: (event: unknown) => void) => { listeners[name] = fn; },
      skipWaiting: () => undefined,
      clients: { matchAll: async () => windows, openWindow: async (path: string) => { opened.push(path); }, claim: async () => undefined },
      registration: { getNotifications: async ({ tag }: { tag: string }) => shown.filter((item) => item.options.tag === tag).map((item) => ({ data: item.options.data })), showNotification: async (title: string, options: never) => { shown.push({ title, options }); } },
    };
    const caches = { open: async () => ({ match: async () => (account ? new Response(account) : undefined) }) };
    vm.runInNewContext(source, { self, caches, URL, Response, Number, Boolean, console });
    const push = async (data: Record<string, unknown>) => { let done: Promise<unknown> = Promise.resolve(); listeners.push({ data: { json: () => data }, waitUntil: (p: Promise<unknown>) => { done = p; } }); await done; };
    const base = { v: 1, account: "acc-1", kind: "work", tag: "work:r1", stamp: 2, title: "맡기신 일을 마쳤어요", body: "결과는 화면에서 확인해 주세요.", deeplink: "/plan/talk", silent: false };
    await push({ ...base, account: "acc-2" });
    assert.equal(shown.length, 0, "다른 계정");
    account = "";
    await push(base);
    assert.equal(shown.length, 0, "기기에 계정이 없으면(로그아웃) 안 띄움");
    account = "acc-1";
    windows = [{ url: "https://oneulstart.com/plan/talk", visibilityState: "visible", focused: true, focus: async () => undefined, navigate: async () => undefined }];
    await push(base);
    assert.equal(shown.length, 0, "보고 있으면 안 띄움");
    windows = [];
    await push(base);
    assert.equal(shown.length, 1);
    await push({ ...base, stamp: 1 });
    assert.equal(shown.length, 1, "옛 번호 버림");
    await push({ ...base, deeplink: "https://evil.example.com/x", tag: "work:r2" });
    assert.equal(shown[1].options.data.deeplink, "/plan/talk", "우리 주소만");
    let clickDone: Promise<unknown> = Promise.resolve();
    listeners.notificationclick({ notification: { close: () => undefined, data: { deeplink: "/plan/talk?run=r1" } }, waitUntil: (p: Promise<unknown>) => { clickDone = p; } });
    await clickDone;
    assert.deepEqual(opened, ["/plan/talk?run=r1"]);
  });

  // ── f) 예약 알림 ──
  await rule("f) 예약 작업 알림 — 메일 줄이 생길 때만 기기 알림 한 통 · '스스로 한 일'을 끄면 둘 다 안 감", async () => {
    const { memoryScheduleStore } = await import("../lib/schedule/store");
    const { draftSchedule } = await import("../lib/schedule/service");
    const { runTalkAction } = await import("../lib/schedule/actions");
    const { sweepSchedules } = await import("../lib/schedule/runner");
    const { memoryActivityStore, memoryNoticeSettings } = await import("../lib/schedule/notices");
    const { memoryOfferStore } = await import("../lib/suggest/offers");
    const MON_8 = new Date("2026-12-06T23:00:00Z"), AT_9 = new Date("2026-12-07T00:01:00Z");
    const run = async (systemOwned: boolean) => {
      const store = memoryScheduleStore();
      const drafted = await draftSchedule(store, { ownerHash: "o1", planId: null, name: "주간 매출 정리", task: "지난주 매출 정리해 줘", rule: { freq: "weekly", days: [1], at: "09:00" }, autonomy: "max_auto", now: MON_8 });
      assert.ok(drafted.ok);
      await runTalkAction({ kind: "create_scheduled_action", payload: { id: drafted.entry.schedule.id } }, { ownerHash: "o1", now: MON_8, scheduleOn: true, suggestOn: false, schedules: () => store, offers: () => memoryOfferStore(), confirmInput: async () => ({ autonomy: "max_auto", route: "n1.route" }) });
      const settings = memoryNoticeSettings();
      await settings.write("o1", { systemOwnedActions: systemOwned });
      const pushed: string[] = [];
      await sweepSchedules({ env: { TALK_SCHEDULE_ENABLED: "1" }, now: () => AT_9, store, activity: memoryActivityStore(), settings, identityFor: async () => ({ userId: "u1", email: "op@example.com", operator: true, consented: true }), accountAutonomy: async () => "max_auto", turn: async () => ({ reason: "done", text: "정리했어요.", cards: [], costWon: 0, agentRunId: null }), record: async () => true, push: async (row) => { pushed.push(row.kind); } });
      return pushed;
    };
    assert.deepEqual(await run(true), ["schedule_done"]);
    assert.deepEqual(await run(false), [], "끄면 기기 알림도 없음");
  });

  // ── g) 연결 ──
  await rule("g) SQL — 명세 06 의 push_devices 칸 그대로 · 반복 실행 안전 · RLS · 서비스 열쇠만 · 지우는 SQL 없음", () => {
    const sql = read("supabase/migrations/20261206140000_push_devices.sql");
    for (const column of ["device_id      text primary key", "user_id        uuid not null references auth.users(id) on delete cascade", "platform       text not null", "provider       text not null", "token          text not null", "webpush_keys   jsonb", "app_build      text", "content_hidden boolean not null default false", "attested       boolean not null default false", "disabled_at    timestamptz", "disabled_why   text"]) assert.ok(sql.includes(column), column);
    assert.match(sql, /create table if not exists public\.push_devices/);
    assert.match(sql, /check \(platform in \('ios','android','web'\)\)/);
    assert.match(sql, /check \(provider in \('fcm','apns','webpush'\)\)/);
    assert.match(sql, /alter table public\.push_devices enable row level security;/);
    assert.match(sql, /revoke all on public\.push_devices from public, anon, authenticated;/);
    assert.ok(!/drop table|truncate/i.test(sql));
  });
  await rule("g) 운영 상태 '선택'(스위치 꺼짐) · 탈퇴 · 로그아웃 때 이 브라우저 기기 지움 · API 는 운영자 + 스위치(끄기는 늘 됨) · 동의 표", async () => {
    const { MIGRATION_CHECKS, evaluateMigrations } = await import("../lib/schema-readiness");
    const check = MIGRATION_CHECKS.find((item) => item.file === "20261206140000_push_devices.sql");
    assert.equal(check?.onlyWhen?.env, "WEB_PUSH_ENABLED");
    const missing = { table: () => "missing" as const, column: () => "missing" as const, fn: () => "missing" as const };
    assert.equal(evaluateMigrations(missing, {}).find((item) => item.file === check!.file)?.status, "optional");
    const deleted: string[] = [];
    const fake = (code: string | null) => ({ from: (table: string) => ({ delete: () => ({ eq: async (column: string, value: string) => { deleted.push(`${table}.${column}=${value}`); return code ? { error: { code }, count: null } : { error: null, count: 1 }; } }) }) });
    assert.equal(await removePushDeviceRows(fake(null) as never, "user-1"), 1);
    assert.deepEqual(deleted, ["push_devices.user_id=user-1"]);
    assert.equal(await removePushDeviceRows(fake("42P01") as never, "user-1"), 0);
    await assert.rejects(removePushDeviceRows(fake("500") as never, "user-1"), /ACCOUNT_DELETE_FAILED:push_devices/);
    assert.match(read("lib/account-delete.ts"), /removePushDeviceRows\(supabase, userId\)/);
    assert.match(read("app/api/auth/logout/route.ts"), /forgetPushDeviceOnLogout\(/);
    const route = read("app/api/push/devices/route.ts");
    assert.match(route, /if \(!seesOperatorFeatures\(identity\) \|\| !webPushEnabled\(\) \|\| !vapidConfig\(\)\)/);
    assert.match(route, /export async function DELETE[\s\S]*끄기는 스위치 · 운영자와 상관없이 늘 된다/);
    const { AI_CONSENT_EXEMPT } = await import("../lib/consent/ai-routes");
    assert.ok(AI_CONSENT_EXEMPT.some((item) => item.path === "/api/push/devices"));
  });
  // 묻는 때는 2026-12-06 운영 실제 AI 시험 C 로 바뀌었다 — 맡긴 직후(도는 일 옆)에 떠 키보드 · 진행 화면을 덮었다. 이제 일이 끝난 뒤 한 번(표 lib/push/ask-moment.ts, scripts/push-ask-moment.test.ts)
  await rule("g) 권한을 묻는 때 — 일이 끝난 뒤(표가 '보임'일 때 끝난 일 카드 아래) · 손님이 누른 뒤에만 · 앱 안 · 미지원 · 이미 물었으면 안 묻는다", () => {
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /\{live && card\.runId && !card\.outcome \? <TalkNoticeSync runId=\{card\.runId\} \/> : null\}/, "도는 일 카드 아래는 알림 지킴이만");
    assert.match(cards, /\{live && pushAsk && card\.outcome \? <TalkPushAsk \/> : null\}/, "질문은 끝난 일 카드 아래, 표가 보임이라고 한 뒤");
    const ask = read("app/plan/talk/TalkPushAsk.tsx");
    assert.match(ask, /끝나거나 확인이 필요할 때 알려 드릴까요\?/);
    assert.match(ask, /<AgentChoiceCard /, "실측 선택지 카드 모양");
    const client = read("lib/push/web-client.ts");
    assert.match(client, /if \(typeof window === "undefined" \|\| nativePlatform\(\)\) return false;/, "앱 안이면 앱 푸시가 맡는다");
    assert.match(client, /Notification\.permission !== "default" \|\| asked\(\)/);
    assert.equal((client.match(/requestPermission\(/g) ?? []).length, 1, "권한 창은 enableWebPush(누른 뒤) 한 곳에서만");
    assert.ok(!/requestPermission/.test(ask.replace(/enableWebPush/g, "")), "카드가 그려질 때 묻지 않는다");
  });

  if (failures.length) { console.log(`\n${failures.length} failing: ${failures.join(" | ")}`); process.exitCode = 1; }
  else console.log("\nall web-push rules pass");
}
void main();
