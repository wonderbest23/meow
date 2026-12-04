import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { AD_OPT_OUT_LABEL, PUSH_KINDS, appNoticeMessages, appNoticeText } from "../lib/push/payload";
import { fakeSender } from "../lib/push/apns";
import { fakeFcmSender } from "../lib/push/fcm";
import { memoryPushStore } from "../lib/push/app-devices";
import { BROADCAST_LIMIT, broadcastNotice, markReadElsewhere, peopleElsewhere, promoConsent, secureEvent, type KindDeps } from "../lib/push/kinds-service";
import { MIGRATION_CHECKS } from "../lib/schema-readiness";

/*
 * 앱 푸시의 그 밖의 종류 시험(2026-12-05) — 가짜 발송기 · 메모리 저장소. 근거: 명세 04 1-2(참고 앱 코드 n10.java · kh9.java)
 *  1) read: 다른 기기에만 · 조용한 푸시(화면 알림 없음) · 대화 이름 모양 검사 · 앱은 그 묶음 알림을 지운다(안드로이드 PushKinds · 아이폰 handleSilent)
 *  2) secure: 접근 끔 · 새 열쇠는 조용히, 새 기기 연결 요청만 알림 · 금고 길이 성공했을 때만
 *  3) people(대입: 친구 요청 · 수락 → 사람 탭): 다른 기기에 · 내용 숨김이면 이름을 가린다 · 누르면 사람 탭
 *  4) operator_notice: 운영자만 · 내용 숨김이어도 본문 그대로 · 1분 2번(길에서)
 *  5) ad_notice: 동의한 계정에만(동의 0이면 발송 0) · 제목 '(광고)' · 수신거부 단추 · 소리 없이 · 기본 꺼짐 · 끄기는 늘
 *  6) 스위치 꺼짐 · 운영자 아님 → 없는 길(404)
 */
const USER = "11111111-1111-4111-8111-111111111111", OTHER = "22222222-2222-4222-8222-222222222222";
const A = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", B = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", C = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const op = { userId: USER, email: "op@example.com" };

async function setup(enabled = true) {
  const store = memoryPushStore();
  await store.register(USER, "tagU", { deviceId: A, token: "a".repeat(64), platform: "ios", appBuild: "9", taskProgress: true, contentHidden: false, startToken: null });
  await store.register(USER, "tagU", { deviceId: B, token: "b".repeat(120), platform: "android", appBuild: "1", taskProgress: true, contentHidden: true, startToken: null });
  await store.register(OTHER, "tagO", { deviceId: C, token: "c".repeat(64), platform: "ios", appBuild: "9", taskProgress: false, contentHidden: false, startToken: null });
  const sender = fakeSender(), fcm = fakeFcmSender();
  const deps: KindDeps = { enabled, isOperator: (email) => email === "op@example.com", store, sender, fcm, topic: "com.oneulstart.app", now: () => 1_700_000_000_000 };
  return { store, sender, fcm, deps };
}

async function main() {
  // 종류 표
  for (const id of ["message", "task_progress", "read", "secure", "people", "operator_notice", "ad_notice"]) assert.ok(PUSH_KINDS.some((kind) => kind.id === id), `종류 ${id}`);
  assert.ok(PUSH_KINDS.every((kind) => !/실측 대기|근거 없음|못 함|안 됨/.test(kind.what)), "종류 설명에 끝나지 않은 말이 없다");

  // 1) read
  {
    const { sender, fcm, deps } = await setup();
    const reply = await markReadElsewhere(op, { deviceId: A, threadId: "work:run_1" }, deps);
    assert.equal(reply.status, 200);
    assert.equal(sender.sent.length, 0, "연 기기(A)에는 보내지 않는다");
    assert.equal(fcm.sent.length, 1, "내 다른 기기(B)에만");
    assert.deepEqual(fcm.sent[0].message.data, { type: "read", trigger: "read", account: "tagU", thread_id: "work:run_1", stamp: "1700000000000" });
    assert.ok(!("title" in fcm.sent[0].message.data), "읽음은 화면 알림이 없다");
    assert.equal((await markReadElsewhere(op, { deviceId: A, threadId: "../x" }, deps)).status, 400, "대화 이름 모양 검사");
    const silent = appNoticeMessages({ kind: "read", threadId: "work:r", stamp: 1 }, { account: "t", topic: "com.oneulstart.app", contentHidden: false }).apns;
    assert.equal(silent.pushType, "background");
    assert.equal(silent.priority, 5, "조용한 푸시는 우선순위 5(애플 규칙)");
    assert.deepEqual(silent.body.aps, { "content-available": 1 });
  }

  // 2) secure
  {
    const { sender, fcm, deps } = await setup();
    assert.equal(await secureEvent(USER, "access_off", deps), 2);
    assert.equal(sender.sent[0].message.pushType, "background", "접근 끔은 조용히");
    assert.equal(fcm.sent[0].message.data.secure, "access_off");
    assert.ok(!fcm.sent[0].message.data.title);
    const loud = appNoticeMessages({ kind: "secure", event: "transfer_request", stamp: 2 }, { account: "t", topic: "x", contentHidden: false });
    assert.equal(loud.apns.pushType, "alert", "새 기기 연결 요청만 알림");
    assert.equal(loud.fcm.data.secure, "transfer_request");
    assert.ok(loud.fcm.data.deeplink.endsWith("/plan/agent/connections"));
    const { sender: s2, deps: off } = await setup(false);
    assert.equal(await secureEvent(USER, "new_key", off), 0, "스위치 꺼짐이면 보내지 않는다");
    assert.equal(s2.sent.length, 0);
    const vaultRoute = readFileSync("app/api/agent/phone-vault/route.ts", "utf8");
    assert.match(vaultRoute, /secureEvent\(identity\.userId, "new_key"/, "새 열쇠 등록 뒤 금고 사건");
    assert.match(vaultRoute, /op === "revoke"\) await secureEvent\(identity\.userId, "access_off"/, "접근 끔 뒤 금고 사건");
  }

  // 3) people
  {
    const { sender, fcm, deps } = await setup();
    assert.equal((await peopleElsewhere(op, { deviceId: B, name: "김사장" }, deps)).status, 200);
    assert.equal(fcm.sent.length, 0, "추가한 기기에는 보내지 않는다");
    const alert = sender.sent[0].message.body.aps as { alert: { body: string } };
    assert.match(alert.alert.body, /김사장님을 사람 목록에/);
    assert.equal(appNoticeText({ kind: "people", name: "김사장", stamp: 1 }, true)!.body.includes("김사장"), false, "내용 숨김이면 이름을 가린다");
    assert.equal((await peopleElsewhere(op, { deviceId: B, name: "x".repeat(41) }, deps)).status, 400);
    const people = readFileSync("app/plan/people/People.tsx", "utf8");
    assert.match(people, /peopleAdded\(name\.trim\(\)\)/, "사람 탭에서 추가하면 다른 기기에 알린다");
  }

  // 4) operator_notice
  {
    const { sender, fcm, deps } = await setup();
    const reply = await broadcastNotice(op, { kind: "operator_notice", title: "점검 안내", body: "오늘 밤 2시에 10분 쉬어요." }, deps);
    assert.equal(reply.status, 200);
    assert.equal((reply.body as { devices: number }).devices, 3, "꺼지지 않은 앱 기기 전부");
    assert.equal(fcm.sent[0].message.data.body, "오늘 밤 2시에 10분 쉬어요.", "내용 숨김 기기에도 공지 본문은 그대로(앱 코드 n10.java:382)");
    assert.equal(sender.sent.length, 2);
    assert.equal((await broadcastNotice({ userId: OTHER, email: "guest@example.com" }, { kind: "operator_notice", title: "x", body: "y" }, deps)).status, 404, "운영자만");
    assert.equal((await broadcastNotice(op, { kind: "operator_notice", title: "x", body: "y", link: "https://evil.example" }, deps)).status, 400, "우리 사이트 주소만");
    assert.ok(BROADCAST_LIMIT > 0);
    const route = readFileSync("app/api/push/notice/route.ts", "utf8");
    assert.match(route, /enforceRateLimit\("push-notice", request, \{ limit: 2, windowMs: 60_000 \}\)/, "공지는 1분 2번까지");
  }

  // 5) ad_notice — 동의한 계정에만
  {
    const { sender, fcm, deps, store } = await setup();
    const none = await broadcastNotice(op, { kind: "ad_notice", title: "새 기능", body: "할인해요" }, deps);
    assert.equal((none.body as { sent: number }).sent, 0, "동의 0이면 발송 0(명세 04 규칙 18)");
    assert.equal(sender.sent.length + fcm.sent.length, 0);
    assert.equal((await promoConsent(op, undefined, deps)).body.promo, false, "기본 꺼짐");
    assert.equal((await promoConsent(op, { promo: "yes" }, deps)).status, 400, "참 · 거짓만");
    await promoConsent(op, { promo: true }, deps);
    const sent = await broadcastNotice(op, { kind: "ad_notice", title: "새 기능", body: "할인해요" }, deps);
    assert.equal((sent.body as { devices: number }).devices, 2, "동의한 계정(USER)의 기기만 — 다른 계정 제외");
    const ios = sender.sent[0].message;
    const aps = ios.body.aps as { alert: { title: string }; category: string; "interruption-level": string };
    assert.ok(aps.alert.title.startsWith("(광고)"), "제목 앞 (광고)");
    assert.equal(aps.category, "AD_NOTICE", "수신거부 단추 범주");
    assert.equal(aps["interruption-level"], "passive");
    assert.equal(fcm.sent[0].message.data.category, "ad_notice");
    assert.equal(fcm.sent[0].message.data.sound, "0", "소리 없이");
    assert.ok(fcm.sent[0].message.data.opt_out.startsWith("https://oneulstart.com/plan/my/alerts"), "수신거부는 알림 설정 줄로");
    assert.equal(fcm.sent[0].message.data.body, "새 소식이 있어요.", "내용 숨김 기기는 광고 본문을 가린다");
    await promoConsent(op, { promo: false }, deps);
    assert.equal(await store.promoOf(USER), false, "끄기는 늘 된다");
  }

  // 6) 꺼짐 · 운영자 아님
  {
    const { deps } = await setup(false);
    for (const reply of [await markReadElsewhere(op, { deviceId: A, threadId: "work:r" }, deps), await promoConsent(op, undefined, deps), await broadcastNotice(op, { kind: "operator_notice", title: "a", body: "b" }, deps)]) assert.equal(reply.status, 404);
  }

  // 앱 · 화면 연결
  const droid = readFileSync("mobile/android/app/src/main/java/com/oneulstart/app/push/OneulMessagingService.kt", "utf8");
  for (const kind of ["PROGRESS", "READ", "SECURE", "MESSAGE"]) assert.match(droid, new RegExp(`PushKinds\\.Kind\\.${kind}`), `안드로이드가 ${kind} 를 고른다`);
  assert.match(readFileSync("mobile/android/app/src/main/java/com/oneulstart/app/push/PushKinds.kt", "utf8"), new RegExp(AD_OPT_OUT_LABEL));
  const ios = readFileSync("mobile/ios/App/App/OneulPushPlugin.swift", "utf8");
  assert.match(ios, /removeDeliveredNotifications/, "아이폰은 그 묶음의 받은 알림을 지운다");
  assert.match(ios, new RegExp(AD_OPT_OUT_LABEL), "아이폰 광고 수신거부 단추");
  assert.match(readFileSync("mobile/ios/App/App/AppDelegate.swift", "utf8"), /didReceiveRemoteNotification/);
  assert.match(readFileSync("mobile/ios/App/App/Info.plist", "utf8"), /remote-notification/, "조용한 푸시 배경 모드");
  assert.ok(existsSync("app/plan/my/PromoAlertSwitch.tsx"));
  assert.match(readFileSync("app/plan/my/alerts/page.tsx", "utf8"), /<PromoAlertSwitch initial=\{promo\} \/>/, "알림 화면에 광고 받기 줄");
  const promoCheck = MIGRATION_CHECKS.find((check) => check.file === "20261207150100_push_promo_consent.sql");
  assert.ok(promoCheck && JSON.stringify(promoCheck).includes("promo_ok") && JSON.stringify(promoCheck).includes("PUSH_ENABLED"), "운영 준비 점검에 promo_ok(PUSH_ENABLED 일 때만)");
  console.log("push kinds: ok (읽음 지우기 · 금고 사건 · 사람 · 운영자 공지 · 광고 동의)");
}
main().catch((error) => { console.error(error); process.exit(1); });
