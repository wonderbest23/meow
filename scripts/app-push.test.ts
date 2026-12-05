import assert from "node:assert/strict";
import { generateKeyPairSync, verify as nodeVerify } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { DEFAULT_WORK_PREFS, chooseChannels, standardChannels } from "../lib/notify-work/channels";
import { WORK_NOTICE_TEXT, buildWorkNotice, type WorkEvent } from "../lib/notify-work/content";
import { dispatchWorkNotice, memoryNoticeStore } from "../lib/notify-work/dispatch";
import { apnsConfig, pushEnabled, APNS_SECRET_NAMES } from "../lib/push/config";
import { END_DISMISS_AFTER_S, HIDDEN_PROGRESS_SLOTS, hiddenProgressSlot, hideProgressContent, progressFromNotice, type TaskProgressContent } from "../lib/push/progress";
import { PUSH_KINDS, alertMessage, androidAlertMessage, androidProgressMessage, progressMessage, progressStartMessage } from "../lib/push/payload";
import { FCM_SECRET_NAMES, fakeFcmSender, fcmAssertion, fcmConfig, fcmSender } from "../lib/push/fcm";
import { apnsJwt, apnsSender, fakeSender } from "../lib/push/apns";
import { accountTagFor, cleanRegistration, memoryPushStore } from "../lib/push/app-devices";
import { appPushChannel } from "../lib/push/app-channel";
import { isAppRegistration, listPushDisplays, registerPushDevice, removePushDevice, savePushDisplay, type PushServiceDeps } from "../lib/push/service";
import { APP_DEVICE_TABLES, removeAppDeviceRows } from "../lib/push/rows-delete";
import { AI_CONSENT_EXEMPT, AI_CONSENT_ROUTES, routePattern } from "../lib/consent/ai-routes";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";
import { mv } from "../lib/measured/index.mjs";

/*
 * 앱 푸시 규칙 시험(2026-12-06) — 실제 애플 서버 · 실제 DB 없이(가짜 발송기 · 메모리 저장소).
 * 근거는 명세 04(참고 앱 코드 사실)와 10 5장(알림 실측):
 *  1) 종류: 메시지 알림(사람이 필요 · 끝 · 실패 — 단추 없음, 누르면 대화) · 진행 표시(일 하나에 한 자리, 제자리 갱신, 조용히)
 *  2) 진행 표시 내용 9칸(headline · detail · tone · badge · glyph · siteHost · progress · marks · complete) — 상태 판정은 서버, 앱은 고르기만
 *  3) tone: 사람이 필요 = attention · 실패 = failure · 그 밖 = normal / glyph: 승인 = approval · 입력 = input
 *  4) 끝난 진행 표시는 299초 뒤 사라진다(실측 timeout 4분 59초 — 실측 표에서 읽는다) · 소리는 사람이 필요 · 끝 · 실패에만(alert)
 *  5) 내용 숨김이면 사이트 · 세부가 실리지 않는다
 *  6) 알림이 여는 곳은 우리 주소뿐 · 승인 · 거절 동작이 없다 · 다른 계정의 알림은 앱이 버린다(계정 꼬리표)
 *  7) 기기 등록: device_id · token · platform · app_build · 진행 표시 가능 · 내용 숨김 / 로그아웃이면 지움 / 토큰이 죽으면 더 보내지 않음
 *  8) 앱을 열면 서버의 진행 중 표시 목록과 맞춘다(끝난 것은 목록에 없다)
 *  9) 스위치(PUSH_ENABLED) 꺼짐이면 길이 닫히고(404) 보내지 않는다 · 운영자만 · 알림을 거부해도 메일은 간다
 * 10) 새 표는 탈퇴 때 지운다 · 새 길은 AI 동의 표에 · 마이그레이션은 점검 목록에(꺼져 있으면 '준비됨' 그대로)
 * 11) 안드로이드: 같은 표 · 같은 길 · 같은 내용을 FCM '데이터 칸'으로만(알림 모양 없음) — 앱이 화면 알림을 만든다(명세 04 1-1)
 *     앱 매니페스트에 폰을 조종하는 권한(접근성 · 다른 앱 위에 그리기 · 문자 · 통화 기록 · 정확한 알람 · 부팅 뒤 실행)이 없다
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const USER_A = "11111111-aaaa-4aaa-8aaa-111111111111", USER_B = "22222222-bbbb-4bbb-8bbb-222222222222";
const OWNER = "o".repeat(32);
const TOKEN_A = "a1".repeat(32), TOKEN_B = "b2".repeat(32);
const NOON = Date.parse("2026-12-06T12:00:00+09:00");
const event = (status: WorkEvent["status"], stamp = 10, siteName: string | null = "가짜가게몰"): WorkEvent => ({ runId: "run_abc", owner: OWNER, stamp, status, siteName });

async function main() {
/* ── 1 · 2 · 3 · 4 · 5) 진행 표시 내용 ── */
{
  const running = progressFromNotice(buildWorkNotice(event({ kind: "running", detail: "주문 화면을 여는 중", done: 1, total: 4 })), "tagA");
  assert.equal(running.event, "update");
  assert.equal(running.alert, false, "진행 중 걸음은 조용히");
  assert.deepEqual(Object.keys(running.content).sort(), ["badge", "complete", "detail", "glyph", "headline", "marks", "progress", "siteHost", "tone"].sort(), "내용 칸은 9개 그대로");
  assert.equal(running.content.progress, 0.25);
  assert.equal(running.content.badge, "1/4");
  assert.equal(running.content.tone, "normal");
  assert.equal(running.content.glyph, "none");
  assert.equal(running.content.complete, false);
  assert.equal(running.displayId, "work:run_abc", "일 하나에 자리 하나(작업 번호)");

  const approval = progressFromNotice(buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 11)), "tagA");
  assert.equal(approval.content.tone, "attention");
  assert.equal(approval.content.glyph, "approval");
  assert.equal(approval.alert, true, "사람이 필요하면 울린다");
  const input = progressFromNotice(buildWorkNotice(event({ kind: "needs_human", need: "login" }, 12)), "tagA");
  assert.equal(input.content.glyph, "input", "로그인 · 인증 번호 · 입력은 입력 그림");

  const done = progressFromNotice(buildWorkNotice(event({ kind: "done" }, 13)), "tagA");
  assert.equal(done.event, "end");
  assert.equal(done.content.complete, true);
  assert.equal(done.content.progress, 1, "끝이면 가득");
  assert.equal(done.dismissAfterS, END_DISMISS_AFTER_S);
  assert.equal(END_DISMISS_AFTER_S, mv("doc10/5/progressNotice.autoDismiss"), "실측: 끝난 진행 알림이 4분 59초 뒤 사라짐");
  const failed = progressFromNotice(buildWorkNotice(event({ kind: "failed" }, 14)), "tagA");
  assert.equal(failed.event, "end");
  assert.equal(failed.content.tone, "failure");
  assert.equal(failed.content.complete, false);
  const stopped = progressFromNotice(buildWorkNotice(event({ kind: "stopped" }, 15)), "tagA");
  assert.equal(stopped.event, "end");
  assert.equal(stopped.alert, false, "손님이 멈춘 일은 조용히");

  const hidden = progressFromNotice(buildWorkNotice(event({ kind: "running", detail: "가짜가게몰 결제 화면", done: 2, total: 4 }), { hidden: true }), "tagA");
  assert.equal(hidden.content.detail, "");
  assert.equal(hidden.content.siteHost, "");
  assert.ok(!JSON.stringify(hidden).includes("가짜가게몰"), "내용 숨김이면 사이트 이름이 어디에도 없다");
  // 숨김 제목 자리 다섯 개(실패 · 끝 · 승인 · 입력 · 진행 중) — 문구는 서버 표에서
  assert.deepEqual(HIDDEN_PROGRESS_SLOTS, ["failure", "complete", "approval", "input", "working"]);
  assert.equal(hiddenProgressSlot(failed.content), "failure");
  assert.equal(hiddenProgressSlot(done.content), "complete");
  assert.equal(hiddenProgressSlot(approval.content), "approval");
  assert.equal(hiddenProgressSlot(input.content), "input");
  assert.equal(hiddenProgressSlot(running.content), "working");
  // 이미 보낸 내용을 나중에 숨김으로 맞출 때(앱을 열 때 목록) — 제목은 표의 숨김 글, 사이트 · 세부 없음
  const late = hideProgressContent(progressFromNotice(buildWorkNotice(event({ kind: "needs_human", need: "approval", detail: "가짜가게몰 결제" }, 16)), "tagA").content);
  assert.equal(late.headline, WORK_NOTICE_TEXT.need_approval.hiddenTitle);
  assert.ok(!JSON.stringify(late).includes("가짜가게몰"));
}

/* ── 1 · 6) 꾸러미 모양 — 메시지 알림 · 진행 표시 ── */
{
  assert.deepEqual(PUSH_KINDS.map((kind) => kind.id), ["message", "task_progress"], "보내는 종류는 둘(그 밖 종류는 근거 기능이 생길 때)");
  const need = buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 20));
  const message = alertMessage(need, { account: "tagA", topic: "com.oneulstart.app" });
  assert.equal(message.pushType, "alert");
  assert.equal(message.priority, 10);
  assert.equal(message.collapseId, undefined, "메시지 알림은 덮어쓰지 않고 쌓인다(같은 일은 같은 묶음)");
  const aps = message.body.aps as Record<string, unknown>;
  assert.equal(aps["thread-id"], need.slot, "같은 일은 같은 묶음");
  assert.equal(aps.category, undefined, "단추(동작) 묶음이 없다 — 승인 · 거절은 화면 안에서만");
  assert.equal((aps.alert as Record<string, string>).title, need.title, "제목 · 본문은 서버가 완성(표의 글)");
  assert.equal((aps.alert as Record<string, string>).body, need.line);
  assert.equal(aps.sound, "default");
  assert.equal(aps["interruption-level"], "time-sensitive", "확인이 필요한 소식만 집중 모드를 뚫는다");
  assert.equal((alertMessage(buildWorkNotice(event({ kind: "done" }, 24)), { account: "tagA", topic: "t" }).body.aps as Record<string, unknown>)["interruption-level"], "active", "끝 · 실패는 보통");
  assert.equal(message.body.account, "tagA", "계정 꼬리표 — 앱이 지금 계정과 다르면 버린다");
  assert.equal(message.body.deeplink, "https://oneulstart.com/plan/talk?run=run_abc", "누르면 그 작업의 대화");
  const flat = JSON.stringify(message.body);
  for (const banned of ["approve", "reject", "승인하기", "거절", "결제하기", "actions"]) assert.ok(!flat.includes(banned), `꾸러미에 '${banned}' 없음`);
  // 소리 없는 소식(밤의 끝 · 실패)
  const quiet = alertMessage({ ...buildWorkNotice(event({ kind: "done" }, 21)), sound: false }, { account: "tagA", topic: "com.oneulstart.app" });
  assert.equal((quiet.body.aps as Record<string, unknown>).sound, undefined);
  // 바깥 주소가 섞인 알림은 만들지 않는다
  assert.throws(() => alertMessage({ ...need, link: "https://evil.example/x", action: { label: "확인하기", link: "https://evil.example/x" } }, { account: "tagA", topic: "t" }), /outside_link|규칙/);

  const live = progressMessage(progressFromNotice(buildWorkNotice(event({ kind: "running", done: 1, total: 2 }, 22)), "tagA"), { topic: "com.oneulstart.app", nowSec: 1000 });
  assert.equal(live.pushType, "liveactivity");
  assert.equal(live.topic, "com.oneulstart.app.push-type.liveactivity");
  const liveAps = live.body.aps as Record<string, unknown>;
  assert.equal(liveAps.event, "update");
  assert.equal(liveAps.timestamp, 1000);
  assert.equal(liveAps.alert, undefined, "진행 중 갱신은 조용히");
  assert.equal(live.priority, 5, "조용한 갱신은 전력 고려");
  const state = liveAps["content-state"] as TaskProgressContent & { stamp: number };
  assert.equal(state.stamp, 22, "옛 소식을 버릴 번호");
  const end = progressMessage(progressFromNotice(buildWorkNotice(event({ kind: "done" }, 23)), "tagA"), { topic: "com.oneulstart.app", nowSec: 1000 });
  const endAps = end.body.aps as Record<string, unknown>;
  assert.equal(endAps.event, "end");
  assert.equal(endAps["dismissal-date"], 1000 + END_DISMISS_AFTER_S, "끝나면 299초 뒤 사라짐");
  assert.ok(endAps.alert, "끝은 한 번 울린다");
}

/* ── 7) 애플 서버로 보내기 — 열쇠 서명 · 머리글 · 죽은 토큰 ── */
{
  assert.deepEqual(APNS_SECRET_NAMES, ["APNS_AUTH_KEY", "APNS_KEY_ID", "APNS_TEAM_ID"], "비밀값 이름(값은 사장님이 넣는다)");
  assert.equal(apnsConfig({}), null, "열쇠가 없으면 보내지 않는다");
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const config = apnsConfig({ APNS_AUTH_KEY: pem, APNS_KEY_ID: "KEY1234567", APNS_TEAM_ID: "TEAM123456" })!;
  assert.equal(config.host, "https://api.push.apple.com", "기본은 운영 서버");
  assert.equal(config.topic, "com.oneulstart.app");
  const jwt = await apnsJwt(config, 1_700_000_000);
  const [h, c, s] = jwt.split(".");
  const header = JSON.parse(Buffer.from(h, "base64url").toString());
  assert.deepEqual(header, { alg: "ES256", kid: "KEY1234567" });
  assert.deepEqual(JSON.parse(Buffer.from(c, "base64url").toString()), { iss: "TEAM123456", iat: 1_700_000_000 });
  assert.ok(nodeVerify("sha256", Buffer.from(`${h}.${c}`), { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64url")), "ES256 서명이 맞다");

  const calls: Array<{ url: string; headers: Record<string, string>; body: string }> = [];
  let status = 200, reason = "";
  const transport = (async (url: string, init: RequestInit) => {
    calls.push({ url, headers: init.headers as Record<string, string>, body: String(init.body) });
    return new Response(status === 200 ? "" : JSON.stringify({ reason }), { status });
  }) as unknown as typeof fetch;
  const sender = apnsSender(config, transport, () => 1_700_000_000);
  const need = buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 30));
  assert.deepEqual(await sender.send(TOKEN_A, alertMessage(need, { account: "tagA", topic: config.topic })), { ok: true });
  assert.equal(calls[0].url, `https://api.push.apple.com/3/device/${TOKEN_A}`);
  assert.equal(calls[0].headers["apns-push-type"], "alert");
  assert.equal(calls[0].headers["apns-topic"], "com.oneulstart.app");
  assert.match(calls[0].headers.authorization, /^bearer [\w-]+\.[\w-]+\.[\w-]+$/);
  status = 410; reason = "Unregistered";
  assert.deepEqual(await sender.send(TOKEN_A, alertMessage(need, { account: "tagA", topic: config.topic })), { ok: false, gone: true, retryable: false, status: 410 });
  status = 400; reason = "BadDeviceToken";
  assert.equal((await sender.send(TOKEN_A, alertMessage(need, { account: "tagA", topic: config.topic }))).ok === false && (await sender.send(TOKEN_A, alertMessage(need, { account: "tagA", topic: config.topic })) as { gone: boolean }).gone, true, "틀린 토큰도 죽은 토큰");
  status = 503; reason = "ServiceUnavailable";
  assert.deepEqual(await sender.send(TOKEN_A, alertMessage(need, { account: "tagA", topic: config.topic })), { ok: false, gone: false, retryable: true, status: 503 });
  assert.equal(new Set(calls.map((call) => call.headers.authorization)).size, 1, "서명 열쇠는 다시 만들지 않고 잠깐 쓴다");
}

/* ── 7) 기기 등록 모양 ── */
{
  assert.equal(cleanRegistration(null), null);
  assert.equal(cleanRegistration({ deviceId: "x", token: TOKEN_A, platform: "ios" }), null, "기기 번호 모양");
  assert.equal(cleanRegistration({ deviceId: "d".repeat(36), token: "not-hex", platform: "ios" }), null, "토큰 모양");
  assert.equal(cleanRegistration({ deviceId: "d".repeat(36), token: TOKEN_A, platform: "web" }), null, "앱만");
  const reg = cleanRegistration({ deviceId: "11111111-2222-4333-8444-555555555555", token: TOKEN_A.toUpperCase(), platform: "ios", appBuild: "7", taskProgress: true, contentHidden: true, extra: "버림" })!;
  assert.deepEqual(reg, { deviceId: "11111111-2222-4333-8444-555555555555", token: TOKEN_A, platform: "ios", appBuild: "7", taskProgress: true, contentHidden: true, startToken: null });
  assert.notEqual(await accountTagFor(USER_A), await accountTagFor(USER_B));
  assert.ok(!(await accountTagFor(USER_A)).includes(USER_A.slice(0, 8)), "꼬리표에 계정 번호가 보이지 않는다");
}

/* ── 7 · 8 · 9) 길(서비스) — 스위치 · 운영자 · 등록 · 지우기 · 진행 표시 맞추기 ── */
const store = memoryPushStore();
const deps = (over: Partial<PushServiceDeps> = {}): PushServiceDeps => ({ enabled: true, isOperator: (email) => email === "op@example.com", store, ...over });
const op = { userId: USER_A, email: "op@example.com" }, guest = { userId: USER_B, email: "guest@example.com" };
const DEVICE_A = "11111111-2222-4333-8444-555555555555", DEVICE_B = "99999999-2222-4333-8444-555555555555";
{
  assert.equal((await registerPushDevice(op, { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios" }, deps({ enabled: false }))).status, 404, "스위치가 꺼져 있으면 없는 길");
  assert.equal((await registerPushDevice(null, { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios" }, deps())).status, 401);
  assert.equal((await registerPushDevice(guest, { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios" }, deps())).status, 404, "운영자만");
  assert.equal((await registerPushDevice(op, { deviceId: "bad", token: TOKEN_A }, deps())).status, 400);
  const ok = await registerPushDevice(op, { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios", appBuild: "7", taskProgress: true, contentHidden: false }, deps());
  assert.equal(ok.status, 200);
  assert.equal(ok.body.account, await accountTagFor(USER_A), "등록하면 계정 꼬리표를 돌려준다(앱이 받은 알림을 견준다)");
  assert.ok(!JSON.stringify(ok.body).includes(TOKEN_A), "답에 토큰을 싣지 않는다");
  await registerPushDevice(op, { deviceId: DEVICE_B, token: TOKEN_B, platform: "ios", taskProgress: true }, deps());
  assert.equal((await store.list(USER_A)).length, 2);
  // 진행 표시 토큰(작업 하나 × 기기 하나)
  assert.equal((await savePushDisplay(op, { deviceId: DEVICE_A, displayId: "work:run_abc", token: "c3".repeat(40) }, deps())).status, 200);
  assert.equal((await savePushDisplay(op, { deviceId: DEVICE_A, displayId: "https://evil.example", token: "c3".repeat(40) }, deps())).status, 400, "진행 표시 이름은 작업 자리 모양만");
  assert.equal((await savePushDisplay(op, { deviceId: DEVICE_B, displayId: "work:run_abc", token: "d4".repeat(40) }, deps())).status, 200);
  assert.equal((await savePushDisplay(guest, { deviceId: DEVICE_A, displayId: "work:run_abc", token: "c3".repeat(40) }, deps())).status, 404, "남의 기기에 붙일 수 없다");
}

/* ── 보내기(작업 알림 길 하나로) ── */
{
  const sender = fakeSender();
  const channel = appPushChannel({ enabled: () => true, sender, store, topic: "com.oneulstart.app", now: () => NOON });
  assert.equal(channel.id, "ios_push");
  assert.equal(channel.canProgress, true, "진행 표시를 고칠 수 있는 길");
  const target = { iosPush: { userId: USER_A } };
  // 진행 중: 진행 표시 토큰이 있는 기기에만 조용한 갱신, 메시지 알림 없음
  const running = buildWorkNotice(event({ kind: "running", done: 1, total: 4 }, 40));
  assert.deepEqual(await channel.send(running, target), { status: "sent" });
  assert.equal(sender.sent.filter((item) => item.message.pushType === "alert").length, 0, "진행 중에는 메시지 알림 없음");
  assert.equal(sender.sent.filter((item) => item.message.pushType === "liveactivity").length, 2);
  // 사람이 필요: 진행 표시(attention) + 메시지 알림(모든 기기)
  sender.sent.length = 0;
  const need = buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 41));
  assert.deepEqual(await channel.send(need, target), { status: "sent" });
  assert.deepEqual(sender.sent.filter((item) => item.message.pushType === "alert").map((item) => item.token).sort(), [TOKEN_A, TOKEN_B].sort());
  // 옛 소식(작은 번호)은 진행 표시를 되돌리지 않는다
  sender.sent.length = 0;
  await channel.send(buildWorkNotice(event({ kind: "running", done: 0, total: 4 }, 39)), target);
  assert.equal(sender.sent.filter((item) => item.message.pushType === "liveactivity").length, 0, "옛 번호는 버린다");
  // 앱을 열면 맞추기 — 진행 중인 표시가 목록에 있다
  const open = await listPushDisplays(op, { deviceId: DEVICE_A }, deps());
  assert.equal(open.status, 200);
  assert.deepEqual((open.body.displays as Array<{ displayId: string }>).map((item) => item.displayId), ["work:run_abc"]);
  // 끝: 진행 표시 end + 메시지 알림 → 그 뒤 목록에서 빠진다
  sender.sent.length = 0;
  await channel.send(buildWorkNotice(event({ kind: "done" }, 42)), target);
  assert.equal(sender.sent.filter((item) => item.message.pushType === "liveactivity" && (item.message.body.aps as Record<string, unknown>).event === "end").length, 2);
  assert.deepEqual(((await listPushDisplays(op, { deviceId: DEVICE_A }, deps())).body.displays as unknown[]).length, 0, "끝난 표시는 목록에 없다(앱이 지운다)");
  // 기기의 내용 숨김: 그 기기에는 사이트 이름 없이
  await registerPushDevice(op, { deviceId: DEVICE_B, token: TOKEN_B, platform: "ios", contentHidden: true }, deps());
  sender.sent.length = 0;
  await channel.send(buildWorkNotice(event({ kind: "failed", detail: "가짜가게몰 결제 화면에서 멈춤" }, 50), { hidden: false }), target);
  const toB = sender.sent.filter((item) => item.token === TOKEN_B);
  assert.ok(toB.length >= 1 && toB.every((item) => !JSON.stringify(item.message.body).includes("가짜가게몰")), "숨김 기기에는 사이트 이름이 가지 않는다");
  // 죽은 토큰은 끈다 — 다음부터 보내지 않는다
  sender.failNext(TOKEN_B, { ok: false, gone: true, retryable: false, status: 410 });
  await channel.send(buildWorkNotice(event({ kind: "needs_human", need: "input" }, 60)), target);
  assert.ok((await store.list(USER_A)).find((device) => device.deviceId === DEVICE_B)?.disabledAt, "죽은 토큰은 꺼진다");
  sender.sent.length = 0;
  await channel.send(buildWorkNotice(event({ kind: "needs_human", need: "input" }, 61)), target);
  assert.ok(!sender.sent.some((item) => item.token === TOKEN_B), "꺼진 기기에는 보내지 않는다");
  // 받을 기기가 없으면 '받을 곳 없음'
  assert.deepEqual(await channel.send(need, { iosPush: { userId: "33333333-cccc-4ccc-8ccc-333333333333" } }), { status: "no_target" });
  // 시작 토큰(아이폰 17.2 이상): 진행 표시가 아직 없는 기기에는 진행 중일 때 새로 띄운다 · 끝 소식으로는 새로 띄우지 않는다
  const startStore = memoryPushStore();
  const startSender = fakeSender();
  await startStore.register(USER_A, "tagA", { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios", appBuild: null, taskProgress: true, contentHidden: false, startToken: "e5".repeat(40) });
  const starter = appPushChannel({ enabled: () => true, sender: startSender, store: startStore, topic: "com.oneulstart.app", now: () => NOON });
  await starter.send(buildWorkNotice({ ...event({ kind: "done" }, 5), runId: "run_new" }), target);
  assert.equal(startSender.sent.filter((item) => item.message.pushType === "liveactivity").length, 0, "끝 소식은 진행 표시를 새로 띄우지 않는다");
  await starter.send(buildWorkNotice({ ...event({ kind: "running", done: 1, total: 3 }, 6), runId: "run_two" }), target);
  const started = startSender.sent.find((item) => item.message.pushType === "liveactivity");
  assert.equal(started?.token, "e5".repeat(40));
  assert.equal((started?.message.body.aps as Record<string, unknown>).event, "start");
  assert.deepEqual((started?.message.body.aps as Record<string, unknown>).attributes, { displayId: "work:run_two" });
  assert.equal(progressStartMessage(progressFromNotice(buildWorkNotice(event({ kind: "running" }, 1)), "t"), { topic: "x", nowSec: 1 }).pushType, "liveactivity");
  // 스위치가 꺼지면 길이 준비되지 않음
  assert.equal(appPushChannel({ enabled: () => false, sender, store, topic: "t", now: () => NOON }).ready(), false);
}

/* ── 11) 안드로이드 — 같은 기기 표 · 같은 길, FCM 데이터 칸만 ── */
{
  const FCM_A = `fcm_${"Ab1-_:".repeat(30)}`;
  assert.equal(cleanRegistration({ deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: FCM_A, platform: "android", taskProgress: true })?.token, FCM_A, "FCM 토큰 모양(대소문자 · : _ -)을 그대로 받는다");
  assert.equal(cleanRegistration({ deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: "a1".repeat(32), platform: "android" }), null, "안드로이드에 아이폰 토큰 모양은 받지 않는다");
  assert.equal(cleanRegistration({ deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: FCM_A, platform: "ios" }), null, "아이폰에 FCM 토큰 모양은 받지 않는다");
  assert.equal(cleanRegistration({ deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: FCM_A, platform: "android", startToken: "e5".repeat(40) })?.startToken, null, "시작 토큰은 아이폰만");

  // 꾸러미: 데이터 칸만 · 전부 글자 · 단추 없음 · 같은 내용
  const need = buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 80));
  const message = androidAlertMessage(need, { account: "tagA" });
  assert.equal(message.priority, "high");
  assert.ok(Object.values(message.data).every((value) => typeof value === "string"), "FCM 데이터 칸은 전부 글자");
  assert.deepEqual(Object.keys(message.data).sort(), ["account", "body", "deeplink", "sound", "stamp", "thread_id", "title", "type"].sort());
  assert.equal(message.data.type, "message");
  assert.equal(message.data.title, need.title, "제목은 서버가 완성(표의 글 그대로)");
  assert.equal(message.data.thread_id, need.slot, "같은 일은 같은 묶음");
  assert.match(message.data.deeplink, /^https:\/\/oneulstart\.com\//);
  assert.ok(!/approve|reject|action|notification/i.test(Object.keys(message.data).join(",")), "승인 · 거절 동작도, 알림 모양(notification) 칸도 없다");
  const progress = androidProgressMessage(progressFromNotice(buildWorkNotice(event({ kind: "running", done: 1, total: 4 }, 81)), "tagA"));
  assert.deepEqual(Object.keys(progress.data).sort(), ["account", "alert", "content", "dismiss_after_s", "display_id", "event", "stamp", "type"].sort(), "진행 알림 칸(명세 04 2-1)");
  assert.equal(progress.data.type, "task_progress");
  assert.equal(progress.data.alert, "0", "진행 중 걸음은 조용히");
  assert.equal(progress.priority, "normal");
  assert.deepEqual(Object.keys(JSON.parse(progress.data.content)).sort(), ["badge", "complete", "detail", "glyph", "headline", "marks", "progress", "siteHost", "tone"].sort(), "아이폰과 같은 9칸");
  const ended = androidProgressMessage(progressFromNotice(buildWorkNotice(event({ kind: "done" }, 82)), "tagA"));
  assert.equal(ended.data.event, "end");
  assert.equal(ended.data.dismiss_after_s, String(END_DISMISS_AFTER_S));
  assert.equal(ended.data.alert, "1");

  // 보내기: 기기 표에 아이폰과 안드로이드가 함께 — 각자 자기 길로
  const mixed = memoryPushStore();
  await mixed.register(USER_A, "tagA", { deviceId: DEVICE_A, token: TOKEN_A, platform: "ios", appBuild: null, taskProgress: false, contentHidden: false, startToken: null });
  await mixed.register(USER_A, "tagA", { deviceId: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", token: FCM_A, platform: "android", appBuild: "1", taskProgress: true, contentHidden: false, startToken: null });
  const apns = fakeSender(), fcm = fakeFcmSender();
  const both = appPushChannel({ enabled: () => true, sender: apns, fcm, store: mixed, topic: "com.oneulstart.app", now: () => NOON });
  const target = { iosPush: { userId: USER_A } };
  await both.send(buildWorkNotice(event({ kind: "running", done: 1, total: 4 }, 90)), target);
  assert.deepEqual(fcm.sent.map((item) => item.message.data.type), ["task_progress"], "안드로이드 진행 알림은 같은 FCM 토큰으로");
  assert.equal(apns.sent.length, 0, "진행 표시를 못 하는 아이폰에는 진행 중 걸음을 보내지 않는다");
  fcm.sent.length = 0;
  await both.send(buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 91)), target);
  assert.deepEqual(fcm.sent.map((item) => item.message.data.type).sort(), ["message", "task_progress"]);
  assert.ok(apns.sent.every((item) => item.token === TOKEN_A) && fcm.sent.every((item) => item.token === FCM_A), "아이폰 토큰은 애플로, FCM 토큰은 파이어베이스로만");
  fcm.sent.length = 0;
  await both.send(buildWorkNotice(event({ kind: "running", done: 0, total: 4 }, 89)), target);
  assert.equal(fcm.sent.length, 0, "옛 번호는 안드로이드에도 보내지 않는다");
  // 끝 소식인데 그 기기에 진행 알림이 없던 일 → 진행 알림을 보내지 않는다
  fcm.sent.length = 0;
  await both.send(buildWorkNotice({ ...event({ kind: "done" }, 5), runId: "run_other" }), target);
  assert.deepEqual(fcm.sent.map((item) => item.message.data.type), ["message"], "없던 진행 알림을 끝 소식으로 새로 만들지 않는다");
  // 죽은 FCM 토큰(UNREGISTERED)은 끈다
  fcm.failNext(FCM_A, { ok: false, gone: true, retryable: false, status: 404 });
  await both.send(buildWorkNotice(event({ kind: "needs_human", need: "input" }, 92)), target);
  assert.ok((await mixed.list(USER_A)).find((device) => device.platform === "android")?.disabledAt, "죽은 FCM 토큰은 꺼진다");
  // 파이어베이스 열쇠만 있어도 길은 준비됨 · 애플 열쇠만 있으면 안드로이드 기기는 건너뜀
  assert.equal(appPushChannel({ enabled: () => true, sender: null, fcm, store: mixed, topic: "t", now: () => NOON }).ready(), true);

  // 실제 FCM 모양(가짜 전송): 접근 토큰 → messages:send, 꾸러미에 notification 칸 없음, 404 = gone
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  assert.deepEqual(FCM_SECRET_NAMES, ["FCM_SERVICE_ACCOUNT"]);
  assert.equal(fcmConfig({}), null, "열쇠가 없으면 보내지 않는다");
  assert.equal(fcmConfig({ FCM_SERVICE_ACCOUNT: "{not json" }), null);
  const config = fcmConfig({ FCM_SERVICE_ACCOUNT: JSON.stringify({ project_id: "oneul-test", client_email: "push@oneul-test.iam.gserviceaccount.com", private_key: pem }) });
  assert.ok(config);
  const assertion = await fcmAssertion(config!, 1_000);
  const [head, claims, sig] = assertion.split(".");
  assert.equal(JSON.parse(Buffer.from(head, "base64url").toString()).alg, "RS256");
  assert.equal(JSON.parse(Buffer.from(claims, "base64url").toString()).scope, "https://www.googleapis.com/auth/firebase.messaging");
  assert.ok(nodeVerify("RSA-SHA256", Buffer.from(`${head}.${claims}`), privateKey, Buffer.from(sig, "base64url")), "RS256 서명이 맞다");
  const calls: Array<{ url: string; body: string }> = [];
  let status = 200;
  const transport = (async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), body: String(init.body) });
    if (String(url).includes("oauth2")) return new Response(JSON.stringify({ access_token: "ya29.test", expires_in: 3600 }), { status: 200 });
    return new Response(status === 200 ? "{}" : JSON.stringify({ error: { status: "NOT_FOUND", details: [{ errorCode: "UNREGISTERED" }] } }), { status });
  }) as typeof fetch;
  const live = fcmSender(config!, transport, () => 2_000);
  assert.deepEqual(await live.send(FCM_A, message), { ok: true });
  const sent = JSON.parse(calls.find((call) => call.url.includes("messages:send"))!.body);
  assert.equal(calls.find((call) => call.url.includes("messages:send"))!.url, "https://fcm.googleapis.com/v1/projects/oneul-test/messages:send");
  assert.equal(sent.message.notification, undefined, "알림 모양 칸 없음 — 데이터 메시지만");
  assert.equal(sent.message.android.priority, "HIGH");
  assert.equal(sent.message.data.title, need.title);
  await live.send(FCM_A, message);
  assert.equal(calls.filter((call) => call.url.includes("oauth2")).length, 1, "접근 토큰은 다시 쓴다");
  status = 404;
  assert.deepEqual(await live.send(FCM_A, message), { ok: false, gone: true, retryable: false, status: 404 });
  assert.equal((await live.send("short", message) as { gone?: boolean }).gone, true, "토큰 모양이 틀리면 보내지 않는다");

  // 앱 매니페스트 — 알림 · 생체 · 마이크(+ 안드로이드 16 진행 알림 승격)만, 폰을 조종하는 권한 없음(참고 앱도 없음 — 일은 전부 서버에서)
  const manifest = read("mobile/android/app/src/main/AndroidManifest.xml");
  const permissions = [...manifest.matchAll(/<uses-permission([^>]*)android:name="([^"]+)"([^>]*)>/g)].filter((match) => !`${match[1]}${match[3]}`.includes('tools:node="remove"')).map((match) => match[2]).sort();
  const removed = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"[^>]*tools:node="remove"/g)].map((match) => match[1]);
  assert.ok(removed.includes("com.google.android.gms.permission.AD_ID"), "꾸러미가 끌고 오는 광고 추적 권한은 뺀다");
  assert.deepEqual(permissions, ["android.permission.INTERNET", "android.permission.POST_NOTIFICATIONS", "android.permission.POST_PROMOTED_NOTIFICATIONS", "android.permission.RECORD_AUDIO", "android.permission.USE_BIOMETRIC"].sort(), "권한은 명세 06 표 그대로");
  for (const banned of ["BIND_ACCESSIBILITY_SERVICE", "SYSTEM_ALERT_WINDOW", "_SMS", "CALL_LOG", "READ_PHONE", "SCHEDULE_EXACT_ALARM", "RECEIVE_BOOT_COMPLETED", "QUERY_ALL_PACKAGES", "MANAGE_EXTERNAL_STORAGE", "accessibilityservice"]) {
    assert.ok(!manifest.includes(banned), `폰을 조종하는 권한 없음: ${banned}`);
  }
  // 앱 코드(코틀린) — 데이터 칸만 읽고, 계정이 다르면 버리고, 앱이 앞에 있으면 메시지 알림을 띄우지 않는다
  const service = read("mobile/android/app/src/main/java/com/oneulstart/app/push/OneulMessagingService.kt");
  assert.match(service, /remoteMessage\.data/, "데이터 칸만 읽는다");
  assert.match(service, /task_progress/, "type=task_progress 면 진행 알림, 그 밖은 메시지 알림");
  const notices = read("mobile/android/app/src/main/java/com/oneulstart/app/push/OneulNotices.kt");
  assert.equal((notices.match(/data\["account"\] != account\(context\)/g) ?? []).length, 2, "메시지 · 진행 알림 모두 계정 꼬리표가 다르면 버린다");
  assert.match(notices, /if \(foreground \|\| !canPost\(context\)\) return/, "앱이 앞에 있으면 메시지 알림을 띄우지 않는다");
  assert.match(notices, /"messages"/);
  assert.match(notices, /"task_progress"/);
  assert.match(notices, /PROGRESS_ID = 4003/, "진행 알림 번호 4003 고정 · 태그 = display_id(명세 04 1-4)");
  assert.match(notices, /8L \* 3600_000L|8 \* 60 \* 60 \* 1000/, "진행 알림 자동 시간 초과 8시간");
  assert.match(notices, /48L \* 3600_000L/, "밀어서 지운 목록 · 번호 기록은 48시간");
  assert.match(notices, /setRequestPromotedOngoing\(true\)/, "안드로이드 16 승격 진행 알림");
  assert.match(notices, /0xFF4797EF/i, "attention 파랑(#4797EF)");
  assert.match(notices, /0xFFFF6822/i, "failure 주황(#FF6822)");
  assert.ok(!/addAction\([^)]*(승인|거절|approve|reject)/i.test(notices), "알림에 승인 · 거절 단추 없음");
}

/* ── 9) 작업 알림 고르기 — 앱 알림을 거부해도 메일은 간다 · 앱 길이 있으면 진행 중도 앱으로 ── */
{
  const sender = fakeSender();
  const push = appPushChannel({ enabled: () => true, sender, store, topic: "com.oneulstart.app", now: () => NOON });
  const channels = standardChannels({ mail: { key: "k", from: "a@oneulstart.com" }, send: async () => ({ ok: true as const, providerId: "p" }), iosPush: push });
  assert.equal(channels.find((item) => item.id === "ios_push"), push, "작업 알림 길에 앱 푸시가 끼워진다");
  const need = buildWorkNotice(event({ kind: "needs_human", need: "approval" }, 70));
  const noDevice = chooseChannels(need, { prefs: DEFAULT_WORK_PREFS, channels, target: { email: "a@example.com" }, now: NOON });
  assert.equal(noDevice.find((plan) => plan.channel.id === "mail")?.action, "defer", "앱이 없어도 메일은 간다(3분 기다림)");
  assert.equal(noDevice.find((plan) => plan.channel.id === "ios_push")?.action, "skip");
  const withDevice = chooseChannels(buildWorkNotice(event({ kind: "running", done: 1, total: 3 }, 71)), { prefs: DEFAULT_WORK_PREFS, channels, target: { email: "a@example.com", iosPush: { userId: USER_A } }, now: NOON });
  assert.equal(withDevice.find((plan) => plan.channel.id === "ios_push")?.action, "send", "진행 중 걸음은 앱 진행 표시로");
  assert.equal(withDevice.find((plan) => plan.channel.id === "mail")?.action, "skip", "진행 중은 메일 없음");
  // 다른 수단과 함께 한 번에(dispatch) — 보고 있으면 보내지 않음
  const result = await dispatchWorkNotice(event({ kind: "done" }, 72), { store: memoryNoticeStore(), channels, prefsFor: async () => DEFAULT_WORK_PREFS, targetFor: async () => ({ iosPush: { userId: USER_A } }), watching: async () => true, now: NOON });
  assert.equal(result.outcome, "watching");
  assert.equal(pushEnabled({ PUSH_ENABLED: "1" }), true);
  assert.equal(pushEnabled({ PUSH_ENABLED: "0" }), false);
  assert.equal(pushEnabled({}), false, "기본 꺼짐");
}

/* ── 7) 로그아웃 — 그 기기만 지운다 ── */
{
  assert.equal((await removePushDevice(op, DEVICE_A, deps())).status, 200);
  assert.deepEqual((await store.list(USER_A)).map((device) => device.deviceId), [DEVICE_B]);
  assert.equal((await removePushDevice(guest, DEVICE_B, deps())).status, 404, "남의 기기는 지우지 못한다");
}

/* ── 10) 탈퇴 · 길 표 · 마이그레이션 점검 · 연결 ── */
{
  const appSql = read("supabase/migrations/20261206140100_app_push_columns.sql");
  // 기기 표 push_devices 는 웹 푸시(#596)의 표 — 앱은 만들지 않고 칸만 더한다(NOT NULL 은 기본값과 함께)
  assert.ok(!/create table (if not exists )?public\.push_devices\b/.test(appSql.replace(/--[^\n]*/g, "")), "앱 마이그레이션은 push_devices 를 다시 만들지 않는다");
  for (const name of ["start_token", "task_progress", "account_tag"]) assert.match(appSql, new RegExp(`alter table public\\.push_devices add column if not exists ${name}\\b`), `push_devices.${name} 는 칸 더하기로`);
  for (const line of appSql.split("\n").filter((item) => /add column/.test(item) && /not null/.test(item))) assert.match(line, /default /, `NOT NULL 칸은 기본값과 함께 — ${line.trim()}`);
  assert.match(appSql, /to_regclass\('public\.push_devices'\) is null then\s*raise exception/, "push_devices 가 없으면 칸이 빠진 채 지나가지 않고 멈춘다");
  const sql = appSql + read("supabase/migrations/20261206140200_vault_device_keys.sql") + read("supabase/migrations/20261207150000_vault_transfers.sql");
  const created = [...sql.matchAll(/create table if not exists public\.(\w+)/g)].map((match) => match[1]).sort();
  assert.deepEqual(APP_DEVICE_TABLES.map((item) => item.table).sort(), created, "새 표는 모두 탈퇴 삭제 목록에");
  const rows: Record<string, Array<Record<string, string>>> = Object.fromEntries(created.map((table) => [table, [{ user_id: USER_A }, { user_id: USER_A }, { user_id: USER_B }]]));
  const fake = { from: (table: string) => ({ delete: () => ({ eq: async (column: string, value: string) => { const before = rows[table].length; rows[table] = rows[table].filter((row) => row[column] !== value); return { error: null, count: before - rows[table].length }; } }) }) };
  const removed = await removeAppDeviceRows(fake as never, USER_A);
  for (const table of created) { assert.equal(removed[table], 2, `${table}: 그 계정 줄을 지운다`); assert.equal(rows[table].length, 1, `${table}: 남의 줄은 남는다`); }
  const missing = { from: () => ({ delete: () => ({ eq: async () => ({ error: { code: "PGRST205" }, count: null }) }) }) };
  assert.equal((await removeAppDeviceRows(missing as never, USER_A)).push_progress_displays, 0, "표가 없어도 탈퇴는 이어진다");
  assert.match(read("lib/account-delete.ts"), /removeAppDeviceRows\(supabase, userId\)/, "회원 탈퇴가 진행 표시 · 금고 열쇠 표를 지운다");
  assert.match(read("lib/account-delete.ts"), /removePushDeviceRows\(supabase, userId\)/, "기기 표(웹 · 앱 줄 모두)는 웹 푸시 쪽 삭제가 지운다");

  for (const path of ["/api/push/devices", "/api/push/devices/[deviceId]", "/api/push/displays"]) {
    assert.ok(AI_CONSENT_EXEMPT.some((item) => item.path === path && item.why.length > 10), `${path}: AI 동의 표의 '막지 않는 길'에 까닭과 함께`);
    assert.ok(!AI_CONSENT_ROUTES.some((item) => routePattern(item.path).test(path)), `${path}: AI 를 부르지 않는다`);
    assert.ok(existsSync(new URL(`../app${path}/route.ts`, import.meta.url)), `${path}: 길 파일`);
  }
  const check = MIGRATION_CHECKS.find((item) => item.file === "20261206140100_app_push_columns.sql");
  assert.deepEqual(check?.onlyWhen?.env, "PUSH_ENABLED", "스위치가 꺼져 있으면 운영 상태 '준비됨'이 그대로");
  assert.deepEqual(check?.tables, ["push_progress_displays"]);
  assert.deepEqual(check?.columns, [["push_devices", "start_token"], ["push_devices", "task_progress"], ["push_devices", "account_tag"]], "앱이 더한 칸도 운영 점검");
  // 같은 POST 길을 웹 푸시와 나눠 쓴다 — 앱 몸통(platform ios · android)만 앱 길로
  const route = read("app/api/push/devices/route.ts");
  assert.match(route, /if \(isAppRegistration\(body\)\) return pushJson\(await registerPushDevice\(await agentIdentity\(\), body, pushServiceDeps\(\)\)\);/, "앱 등록은 앱 길로");
  assert.equal(isAppRegistration({ platform: "ios" }), true);
  assert.equal(isAppRegistration({ platform: "android" }), true);
  assert.equal(isAppRegistration({ device_id: "x", endpoint: "https://fcm.googleapis.com/x", keys: {} }), false, "웹 푸시 몸통은 웹 길로");
  assert.equal(isAppRegistration({ platform: "web" }), false);
  // 작업 알림 길에 끼워짐 · 받을 곳에 기기
  const notices = read("lib/agent/remote/notices.ts");
  assert.match(notices, /iosPush: appPushChannelFromEnv\(\)/, "작업 알림이 앱 푸시 길을 쓴다");
  assert.match(notices, /iosPush: \{ userId \}/, "받을 곳에 계정(기기는 보내는 순간에 찾는다)");
}

console.log("app push rules: ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
