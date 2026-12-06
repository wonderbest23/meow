import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildWorkNotice } from "../lib/notify-work/content";
import { AD_UNSUBSCRIBE_LINE, AD_UNSUBSCRIBE_PATH, DISMISS_MS, announcementMessage, clearMessage, ghostTags, memoryDismissStore } from "../lib/push/notice-sync";
import { cleanActiveRuns } from "../lib/agent/remote/active-runs";
import { webPushChannel } from "../lib/push/channel";

/* 알림 남은 규칙 — 지우기 신호 · 지운 기억 · 맞추기 · 운영자 공지 · 광고(명세 04 규칙 10 · 11 · 12 · 15 · 16 · 18, 1-2 표) */
const read = (path: string) => readFileSync(path, "utf8");
async function rule(name: string, body: () => void | Promise<void>) { await body(); console.log(`  ok ${name}`); }
const kst = (hour: number) => Date.parse(`2026-12-07T${String((hour + 15) % 24).padStart(2, "0")}:00:00Z`) + (hour < 9 ? 0 : -86_400_000);

async function main() {
  await rule("a) 지우기 신호 — 짧은 글 clear 꾸러미 · 작업 자리 또는 전부(*) · 모양이 틀리면 전부가 아니라 * 로", () => {
    const message = clearMessage("acc", "work:run-1");
    assert.deepEqual([message.kind, message.tag, message.body, message.silent], ["clear", "work:run-1", "다른 기기에서 확인했어요", true]);
    assert.equal(clearMessage("acc", "*").tag, "*");
    assert.equal(clearMessage("acc", "<script>").tag, "*");
    const sw = read("public/push-sw.js");
    assert.match(sw, /if \(data\.kind === "clear"\) \{[\s\S]*?item\.close\(\)\);[\s\S]*?showNotification\(CLEAR_TITLE, \{[^}]*silent: true[\s\S]*?getNotifications\(\{ tag \}\)\)\.forEach\(\(item\) => item\.close\(\)\);\s*return;/, "짧은 글을 소리 없이 띄우고 곧바로 닫는다(브라우저가 '보이는 알림 없음'으로 세지 않게)");
  });

  await rule("b) 열면 다른 기기 알림을 닫고 미뤄 둔 것을 버린다 · 내용 숨김을 켜면 모든 알림을 닫는다", () => {
    const routes = read("lib/push/notice-routes.ts");
    assert.match(routes, /dropDeferred\(`work:\$\{runId\}`, Number\.MAX_SAFE_INTEGER\)/);
    assert.match(routes, /runOwnedBy\(runId, open\.identity\)/, "남의 작업이면 404");
    assert.match(routes, /pushClear\(open\.identity\.userId, "\*", await deviceCookie\(\)\)/);
    assert.match(read("app/plan/talk/TalkCards.tsx"), /<TalkNoticeSync runId=\{card\.runId\} \/>/);
    assert.match(read("app/plan/my/WorkAlerts.tsx"), /if \(saved\?\.hidden && key === "hidden"\) void clearAllShownNotices\(\);/);
  });

  await rule("c) 밀어 지운 작업은 그 기기에 48시간 다시 보내지 않는다 — 다른 기기는 그대로", async () => {
    assert.equal(DISMISS_MS, 48 * 3600_000);
    const store = memoryDismissStore();
    const now = new Date("2026-12-07T03:00:00Z");
    await store.dismiss("dev-a", "work:run-1", new Date(now.getTime() + DISMISS_MS));
    assert.deepEqual([...await store.dismissed(["dev-a", "dev-b"], "work:run-1", now)], ["dev-a"]);
    assert.deepEqual([...await store.dismissed(["dev-a"], "work:run-1", new Date(now.getTime() + DISMISS_MS + 1))], []);
    const sent: string[] = [];
    const device = (id: string) => ({ deviceId: id, userId: "u1", endpoint: "https://fcm.googleapis.com/fcm/send/x", keys: { p256dh: "x", auth: "y" }, contentHidden: false });
    const channel = webPushChannel({ enabled: true, config: { publicKey: "p", privateKey: "k", subject: "mailto:a@b.co" } as never, disable: async () => undefined, dismissed: (ids, slot) => store.dismissed(ids, slot, now), fetcher: (async (url: string) => { sent.push(url); return new Response(null, { status: 201 }); }) as never });
    const notice = buildWorkNotice({ runId: "run-1", owner: "o", stamp: 2, status: { kind: "done" } });
    assert.equal((await channel.send(notice, { webPush: [device("dev-a")] })).status, "no_target", "지운 기기만 있으면 보내지 않는다");
    assert.match(read("public/push-sw.js"), /addEventListener\("notificationclose"[\s\S]*?\/api\/push\/dismiss/);
  });

  await rule("d) 화면을 열면 진행 중 목록과 맞춘다 — 목록에 없는 작업 알림만 닫고, 예약 · 공지는 건드리지 않는다", () => {
    assert.deepEqual(ghostTags(["work:a", "work:b", "schedule:s", "notice"], ["a"]), ["work:b"]);
    assert.deepEqual(cleanActiveRuns({ runs: [{ id: "a", status: "running" }, { id: "b", status: "done" }, { id: "../x", status: "running" }] }), [{ id: "a", status: "running" }]);
    assert.match(read("scripts/agent-runner/remote/core.ts"), /req\.method === "GET" && req\.path === "\/runs"\) \{ route = "\/runs"; const owner = header\(req\.headers, "x-agent-owner"\)/);
  });

  await rule("e) 운영자 공지 — 기기가 '내용 숨김'이어도 본문 그대로(참고 앱 operator_notice)", () => {
    const message = announcementMessage({ kind: "notice", title: "점검 안내", body: "오늘 밤 2시에 10분간 점검해요." }, { account: "acc", adConsent: false, now: kst(13) });
    assert.equal(message?.body, "오늘 밤 2시에 10분간 점검해요.");
    assert.equal(message?.kind, "notice");
  });

  await rule("f) 광고 — 동의한 손님만 · 제목 앞 (광고) · 본문 끝 수신거부 · 누르면 광고 수신을 끄는 자리 · 밤에는 안 보냄", () => {
    const item = { kind: "ad" as const, title: "새 기능", body: "계획서 비교 기능이 생겼어요." };
    assert.equal(announcementMessage(item, { account: "acc", adConsent: false, now: kst(13) }), null);
    assert.equal(announcementMessage(item, { account: "acc", adConsent: true, now: kst(22) }), null);
    const ad = announcementMessage(item, { account: "acc", adConsent: true, now: kst(13) })!;
    assert.ok(ad.title.startsWith("(광고) "));
    assert.ok(ad.body.endsWith(AD_UNSUBSCRIBE_LINE));
    assert.equal(ad.deeplink, AD_UNSUBSCRIBE_PATH);
    // 동의는 계정의 광고성 정보 수신 기록에서만 — 끄면 꾸러미가 만들어지지 않는 것은 scripts/account-consents.test.ts 3) 이 보내는 길을 직접 돌려 본다
    assert.match(read("lib/push/server.ts"), /const adConsent = item\.kind === "ad" \? await adConsentFor\(marketingConsentStore\(\), userId\) : false;/, "광고 알림이 계정의 광고 수신 기록을 읽지 않아요");
    assert.equal(AD_UNSUBSCRIBE_PATH, "/plan/me?to=consents", "수신거부 길은 광고 수신 줄이 있는 내 계정 › 동의");
  });

  await rule("g) 운영자만 · 기본 꺼짐 · 표는 onlyWhen · 탈퇴 때 함께 지워짐", () => {
    assert.match(read("lib/push/notice-routes.ts"), /!agentDeps\.isOperator\(identity\.email\) \|\| !webPushEnabled\(\) \|\| !vapidConfig\(\)/);
    assert.match(read("lib/schema-readiness.ts"), /20261207140000_push_dismissed\.sql[^\n]*onlyWhen: \{ env: "WEB_PUSH_ENABLED"/);
    const sql = read("supabase/migrations/20261207140000_push_dismissed.sql");
    assert.match(sql, /references public\.push_devices\(device_id\) on delete cascade/);
    assert.ok(!/push_ad_consent/.test(sql), "광고 동의 표는 #644");
    assert.match(read("lib/push/notice-routes.ts"), /body\.audience !== "me"/, "공지는 운영자 본인 기기로만");
  });
  console.log("notice-sync: 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
