import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { NOTICE_ACTION_LABEL, NOTICE_KEYS, WORK_NOTICE_TEXT, WORK_NEEDS, buildWorkNotice, fromRunState, noticeKey, type WorkEvent, type WorkNotice, type WorkStatus } from "../lib/notify-work/content";
import { SITE_ORIGIN, inQuietHours, isNewer, isWatching, nextQuietEnd, noticeViolations, safeDeepLink } from "../lib/notify-work/rules";
import { CHANNEL_IDS, CHANNEL_NAME, DEFAULT_WORK_PREFS, SKIP_TEXT, buildWorkMail, chooseChannels, mailChannel, pendingChannel, standardChannels, type ChannelId, type ChannelTarget, type SendResult, type WorkChannel } from "../lib/notify-work/channels";
import { MAIL_NEED_WAIT_MS, dispatchWorkNotice, flushDeferredNotices, memoryNoticeStore, type DispatchDeps } from "../lib/notify-work/dispatch";
import { inJourneySendWindow } from "../lib/notify/journey-alerts";
import type { LeadEmailPayload } from "../lib/landing/lead-email";
import type { RunState } from "../lib/agent/run/types";

/*
 * 작업 알림 뼈대의 규칙 시험 — 실제 메일 · 문자는 한 통도 보내지 않는다(가짜 발송기).
 * 규칙 출처: 경쟁 제품 분석에서 뽑은 규칙 목록(문서는 저장소 밖). 문구는 전부 우리 말.
 */
const kst = (day: string, hour: number, minute = 0) => Date.parse(`${day}T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+09:00`);
const DAY = "2026-12-04";
const NOON = kst(DAY, 12);
/** 가짜 본인 정보 — 어떤 길로도 나가면 안 되는 글 */
const PRIVATE = ["홍길동", "19900101", "01000000000"];
const SITE = "비밀가게몰";
const DETAIL = `주문서에 ${PRIVATE.join(" ")} 를 넣었어요`;

const STATUSES: WorkStatus[] = [
  { kind: "running", detail: DETAIL, done: 2, total: 5 },
  ...WORK_NEEDS.map((need) => ({ kind: "needs_human" as const, need, detail: DETAIL })),
  { kind: "done", detail: DETAIL },
  { kind: "failed", detail: DETAIL },
  { kind: "stopped", detail: DETAIL },
];
const event = (status: WorkStatus, stamp = 1, runId = "run-1"): WorkEvent => ({ runId, owner: "owner-a", stamp, status, siteName: SITE });

type Sent = { channel: ChannelId; notice: WorkNotice; target: ChannelTarget };
/** 가짜 길 — 받은 것을 그대로 적어 둔다. 다섯 수단을 모두 '준비됨'으로 띄워 규칙이 수단과 상관없이 지켜지는지 본다 */
function fakeChannels(log: Sent[], reply: (id: ChannelId) => SendResult = () => ({ status: "sent" })): WorkChannel[] {
  return standardChannels({ mail: null }).map((base) => ({ ...base, ready: () => true, send: async (notice, target) => { log.push({ channel: base.id, notice, target }); return reply(base.id); } }));
}
const TARGET: ChannelTarget = { email: "customer@example.com", phone: "01012345678", webPush: true, iosPush: true };
function deps(log: Sent[], over: Partial<DispatchDeps> = {}): DispatchDeps {
  return { store: memoryNoticeStore(), channels: fakeChannels(log), prefsFor: async () => DEFAULT_WORK_PREFS, targetFor: async () => TARGET, watching: async () => false, now: NOON, ...over };
}

/** 손님이 읽는 글 규칙 — 영어 · 기술 낱말 · 오류 번호가 없다 */
const TECH_WORDS = ["서버", "오류 코드", "코드 ", "토큰", "세션", "타임아웃", "네트워크", "푸시", "데이터베이스", "요청", "응답", "시스템", "에러", "로그에", "인스턴스", "프로세스", "큐", "스레드", "널", "예외"];
function assertPlain(text: string, where: string) {
  assert.ok(text.trim().length > 0, `${where}: 빈 글`);
  assert.ok(!/[A-Za-z]/.test(text), `${where}: 영어가 있다 — ${text}`);
  assert.ok(!/\d{3,}/.test(text), `${where}: 번호가 있다 — ${text}`);
  for (const word of TECH_WORDS) assert.ok(!text.includes(word), `${where}: 기술 낱말 '${word}' — ${text}`);
  assert.ok(/[가-힣]/.test(text), `${where}: 한국어가 아니다 — ${text}`);
}

async function main() {
  /* ── (a) 모든 상태가 문구 표에 있고, 표 밖 문구는 나오지 않는다 ── */
  const tableTitles = new Set(Object.values(WORK_NOTICE_TEXT).flatMap((row) => [row.title, row.hiddenTitle]));
  const tableLines = new Set(Object.values(WORK_NOTICE_TEXT).flatMap((row) => [row.line, row.hiddenLine]));
  const seenKeys = new Set<string>();
  for (const status of STATUSES) for (const hidden of [false, true]) {
    const notice = buildWorkNotice(event(status), { hidden });
    seenKeys.add(notice.key);
    assert.ok(NOTICE_KEYS.includes(notice.key), `표에 없는 상태 ${notice.key}`);
    assert.ok(tableTitles.has(notice.title), `표 밖 제목: ${notice.title}`);
    assert.ok(tableLines.has(notice.line), `표 밖 한 줄: ${notice.line}`);
    assert.equal(notice.title, hidden ? WORK_NOTICE_TEXT[notice.key].hiddenTitle : WORK_NOTICE_TEXT[notice.key].title);
  }
  assert.deepEqual([...seenKeys].sort(), [...NOTICE_KEYS].sort(), "표의 모든 줄이 실제 상태에서 나온다(안 쓰는 줄 · 빠진 줄 없음)");
  assert.deepEqual(Object.keys(WORK_NOTICE_TEXT).sort(), [...NOTICE_KEYS].sort());
  // 모르는 종류가 와도 표 안의 문구로 떨어진다
  assert.equal(noticeKey({ kind: "needs_human", need: "새로운것" as never }), "need_takeover");
  assert.equal(noticeKey({ kind: "이상한상태" as never }), "running");
  // 작업 서버의 상태 모양(RunState)을 그대로 넣을 수 있다 — 넘김 까닭 다섯 가지가 모두 표 안으로
  const run: RunState = { id: "run-9", recipeId: "biz-registration", status: "needs_human", steps: [{ n: 1, at: 1000, by: "agent", text: "화면을 열었어요" }], handoff: { reason: "login", message: "로그인해 주세요", since: 2000, offerSave: false }, result: null, ended: null, startedAt: 500, endedAt: null };
  const step2: RunState["steps"][number] = { n: 2, at: 3000, by: "human", text: "직접 하셨어요" };
  for (const [reason, key] of [["login", "need_login"], ["captcha", "need_takeover"], ["payment", "need_approval"], ["submit", "need_approval"], ["confirm", "need_approval"], ["모름", "need_takeover"]] as const) {
    assert.equal(buildWorkNotice(fromRunState({ ...run, handoff: { ...run.handoff!, reason: reason as never } }, "owner-a")).key, key);
  }
  // 작업 서버 상태에서 만든 stamp 는 뒤로 가지 않는다(걸음 → 사람 필요 → 다시 진행 → 끝)
  const stamps = [
    fromRunState({ ...run, status: "running", handoff: null }, "o").stamp,
    fromRunState(run, "o").stamp,
    fromRunState({ ...run, status: "running", handoff: null, steps: [...run.steps, step2] }, "o").stamp,
    fromRunState({ ...run, status: "done", handoff: null, steps: [...run.steps, step2], result: { summary: "마쳤어요" }, endedAt: 3000 }, "o").stamp,
  ];
  for (let i = 1; i < stamps.length; i++) assert.ok(stamps[i] > stamps[i - 1], `stamp 가 늘지 않았다: ${stamps.join(", ")}`);

  /* ── (b) 진행 중 걸음은 소리 없음 — 사람이 필요할 때 · 끝났을 때 · 실패했을 때만 ── */
  for (const status of STATUSES) {
    const notice = buildWorkNotice(event(status));
    assert.equal(notice.sound, status.kind === "needs_human" || status.kind === "done" || status.kind === "failed", `소리 규칙: ${notice.key}`);
  }
  assert.equal(buildWorkNotice(event({ kind: "running" })).sound, false);

  /* ── 같은 작업은 같은 자리(덮어쓰기), 다른 작업은 다른 자리 ── */
  const slots = new Set(STATUSES.map((status, i) => buildWorkNotice(event(status, i + 1)).slot));
  assert.equal(slots.size, 1, "같은 작업의 알림 꼬리표는 모두 같다");
  assert.notEqual(buildWorkNotice(event({ kind: "done" }, 1, "run-2")).slot, [...slots][0]);
  // 진행률
  assert.deepEqual(buildWorkNotice(event({ kind: "running", done: 2, total: 5 })).progress, { done: 2, total: 5 });
  assert.deepEqual(buildWorkNotice(event({ kind: "running", done: 9, total: 5 })).progress, { done: 5, total: 5 });
  assert.equal(buildWorkNotice(event({ kind: "running", done: 1, total: 0 })).progress, null);
  assert.equal(buildWorkNotice(event({ kind: "running" })).progress, null);

  /* ── 딥링크는 우리 도메인 아래 경로만 ── */
  assert.equal(SITE_ORIGIN, "https://oneulstart.com");
  assert.equal(safeDeepLink("/plan/talk?run=abc"), "https://oneulstart.com/plan/talk?run=abc");
  assert.equal(safeDeepLink("https://oneulstart.com/plan/talk"), "https://oneulstart.com/plan/talk");
  for (const bad of ["https://evil.example/plan/talk", "//evil.example/x", "/\\evil.example", "javascript:alert(1)", "JaVaScript:alert(1)", " javascript:alert(1)", "data:text/html,x", "http://oneulstart.com/plan", "https://oneulstart.com.evil.example/", "https://oneulstart.com@evil.example/", "plan/talk", "", "/plan/talk\n//evil.example", "/plan//evil.example", "/plan/talk#javascript:x\u0000", "https://www.oneulstart.com/plan", "/plan/talk\tx", "/plan/talk x", "/plan\\talk", "/" + "a".repeat(600), null, undefined, 3]) {
    assert.equal(safeDeepLink(bad as never), null, `거절해야 하는 주소: ${String(bad)}`);
  }
  for (const status of STATUSES) for (const runId of ["run-1", "https://evil.example", "javascript:alert(1)", "../../x", PRIVATE[0]]) {
    const link = buildWorkNotice(event(status, 1, runId)).link;
    assert.equal(safeDeepLink(link), link, `알림 주소는 늘 우리 주소: ${link}`);
    assert.ok(link.startsWith("https://oneulstart.com/plan/talk"), link);
    for (const secret of PRIVATE) assert.ok(!link.includes(secret) && !decodeURIComponent(link).includes(secret), "주소에 본인 정보가 없다");
  }
  assert.equal(buildWorkNotice(event({ kind: "done" }, 1, "run-1")).link, "https://oneulstart.com/plan/talk?run=run-1");

  /* ── 알림에는 승인 · 결제 · 제출을 바로 하는 단추가 없다 — 행동은 [확인하기] 하나 ── */
  assert.equal(NOTICE_ACTION_LABEL, "확인하기");
  for (const status of STATUSES) for (const hidden of [false, true]) {
    const notice = buildWorkNotice(event(status), { hidden });
    assert.deepEqual(notice.action, { label: "확인하기", link: notice.link });
    assert.deepEqual(noticeViolations(notice), []);
  }
  const okNotice = buildWorkNotice(event({ kind: "needs_human", need: "approval" }));
  assert.ok(noticeViolations({ ...okNotice, action: { label: "승인하기", link: okNotice.link } as never }).length > 0, "승인 단추는 규칙 위반");
  assert.ok(noticeViolations({ ...okNotice, actions: [{ label: "결제하기" }] } as never).length > 0, "단추가 더 있으면 규칙 위반");
  assert.ok(noticeViolations({ ...okNotice, link: "https://evil.example/" }).length > 0, "바깥 주소는 규칙 위반");
  assert.ok(noticeViolations({ ...okNotice, action: { label: "확인하기", link: "https://evil.example/" } }).length > 0);
  assert.ok(noticeViolations({ ...okNotice, title: "표에 없는 제목" }).length > 0, "표 밖 문구는 규칙 위반");

  /* ── stamp 가 작거나 같은 소식은 버린다 ── */
  assert.equal(isNewer(3, 2), true);
  assert.equal(isNewer(2, 3), false);
  assert.equal(isNewer(3, 3), false);
  assert.equal(isNewer(1, null), true);
  assert.equal(isNewer(Number.NaN, null), false);
  {
    const log: Sent[] = [];
    const d = deps(log);
    assert.equal((await dispatchWorkNotice(event({ kind: "done" }, 3), d)).outcome, "handled");
    const before = log.length;
    assert.ok(before > 0);
    assert.equal((await dispatchWorkNotice(event({ kind: "failed" }, 2), d)).outcome, "stale", "3 다음 2 는 버린다");
    /* (e) 같은 stamp 는 두 번 보내지 않는다 */
    assert.equal((await dispatchWorkNotice(event({ kind: "done" }, 3), d)).outcome, "stale", "같은 stamp 는 한 번만");
    assert.equal(log.length, before, "버린 소식은 어떤 길로도 나가지 않는다");
    // 다른 작업은 따로 센다
    assert.equal((await dispatchWorkNotice(event({ kind: "done" }, 1, "run-2"), d)).outcome, "handled");
  }
  {
    // 같은 소식이 동시에 두 번 들어와도(예약 실행과 작업 서버가 겹침) 한 번만 나간다
    const log: Sent[] = [];
    const d = deps(log);
    const results = await Promise.all([dispatchWorkNotice(event({ kind: "done" }, 5), d), dispatchWorkNotice(event({ kind: "done" }, 5), d)]);
    assert.deepEqual(results.map((r) => r.outcome).sort(), ["handled", "stale"]);
    assert.equal(log.filter((s) => s.channel === "mail").length, 1);
  }

  /* ── 손님이 지금 그 화면을 보고 있으면 보내지 않는다 ── */
  assert.equal(isWatching(NOON - 10_000, NOON), true);
  assert.equal(isWatching(NOON - 10 * 60_000, NOON), false);
  assert.equal(isWatching(null, NOON), false);
  {
    const log: Sent[] = [];
    const result = await dispatchWorkNotice(event({ kind: "needs_human", need: "login" }, 1), deps(log, { watching: async () => true, mailNeedWaitMs: 0 }));
    assert.equal(result.outcome, "watching");
    assert.equal(log.length, 0, "보는 중이면 보낼 것이 없다");
  }

  /* ── 밤 금지 시간(기존 단계 안내와 같은 시간대) — 울리는 수단(문자 · 알림톡)은 미루거나 건너뛴다 ── */
  for (const hour of [0, 3, 7, 8, 12, 20, 21, 23]) assert.equal(inQuietHours(kst(DAY, hour)), !inJourneySendWindow(kst(DAY, hour)), `기존 규칙과 같은 시간대: ${hour}시`);
  assert.equal(nextQuietEnd(kst(DAY, 22)), kst("2026-12-05", 8));
  assert.equal(nextQuietEnd(kst(DAY, 3)), kst(DAY, 8));
  {
    const night = kst(DAY, 22);
    const channels = fakeChannels([]);
    const plan = (status: WorkStatus, now: number) => Object.fromEntries(chooseChannels(buildWorkNotice(event(status)), { prefs: DEFAULT_WORK_PREFS, channels, target: TARGET, now, mailNeedWaitMs: 0 }).map((p) => [p.channel.id, p]));
    const doneNight = plan({ kind: "done" }, night);
    assert.equal(doneNight.mail.action, "send", "메일은 소리가 없어 밤에도 간다");
    assert.equal(doneNight.alimtalk.action, "defer", "밤의 끝 소식은 아침으로 미룬다");
    assert.equal(doneNight.alimtalk.action === "defer" && doneNight.alimtalk.until, kst("2026-12-05", 8));
    assert.equal(doneNight.sms.action, "skip", "울리는 수단은 하나만 — 알림톡이 가면 문자는 가지 않는다");
    assert.equal(doneNight.web_push.action === "send" && doneNight.web_push.sound, false, "밤의 끝 소식은 소리 없이");
    const needNight = plan({ kind: "needs_human", need: "login" }, night);
    assert.equal(needNight.alimtalk.action, "send", "밤의 '직접 하실 일'은 손님이 맡긴 일이 기다리는 것 — 울리는 수단도 바로(명세 04 규칙 17)");
    assert.equal(needNight.sms.action, "skip", "울리는 수단은 하나만");
    assert.equal(needNight.ios_push.action === "send" && needNight.ios_push.sound, true, "손님이 방금 시킨 일의 '직접 하실 일'은 밤에도 바로");
    const doneDay = plan({ kind: "done" }, NOON);
    assert.equal(doneDay.alimtalk.action, "send");
    assert.equal(doneDay.sms.action, "skip");
    // 진행 중 걸음 · 손님이 멈춘 일은 고칠 수 있는 자리(진행 표시)가 있는 수단에만 — 메일 · 문자 · 알림톡으로는 가지 않는다
    for (const status of [{ kind: "running" }, { kind: "stopped" }] as WorkStatus[]) {
      const p = plan(status, NOON);
      assert.deepEqual([p.mail.action, p.sms.action, p.alimtalk.action], ["skip", "skip", "skip"]);
      assert.equal(p.ios_push.action === "send" && p.ios_push.sound, false);
    }
  }
  {
    // 밤에 미룬 소식은 아침 첫 실행이 보내고, 그 사이 새 소식이 오면 미룬 것은 버린다
    const log: Sent[] = [];
    const d = deps(log, { now: kst(DAY, 22) });
    const result = await dispatchWorkNotice(event({ kind: "done" }, 1), d);
    assert.deepEqual(result.deferred, ["alimtalk"]);
    assert.ok(!log.some((s) => s.channel === "alimtalk" || s.channel === "sms"), "밤에는 울리는 수단으로 나가지 않는다");
    assert.equal((await flushDeferredNotices({ ...d, now: kst("2026-12-05", 7) })).sent.length, 0, "아직 밤이면 그대로 둔다");
    assert.deepEqual((await flushDeferredNotices({ ...d, now: kst("2026-12-05", 8, 5) })).sent, ["alimtalk"]);
    assert.equal(log.filter((s) => s.channel === "alimtalk").length, 1);
    assert.equal((await flushDeferredNotices({ ...d, now: kst("2026-12-05", 9) })).sent.length, 0, "미룬 것도 한 번만");
    await dispatchWorkNotice(event({ kind: "failed" }, 1, "run-3"), { ...d, now: kst("2026-12-05", 22) });
    await dispatchWorkNotice(event({ kind: "done" }, 2, "run-3"), { ...d, now: kst("2026-12-05", 22, 30) });
    const morning = await flushDeferredNotices({ ...d, now: kst("2026-12-06", 8, 5) });
    assert.deepEqual(morning.sent, ["alimtalk"], "같은 작업의 옛 소식은 버리고 마지막 것만");
    assert.equal(log.filter((s) => s.channel === "alimtalk" && s.notice.slot.includes("run-3")).map((s) => s.notice.key).join(), "done");
  }

  /* ── '직접 하실 일' 메일은 잠깐 기다렸다가(그 사이 손님이 화면을 열면 보내지 않는다) ── */
  assert.ok(MAIL_NEED_WAIT_MS > 0);
  {
    const log: Sent[] = [];
    let watching = false;
    const d = deps(log, { channels: fakeChannels(log).filter((c) => c.id === "mail"), watching: async () => watching });
    const first = await dispatchWorkNotice(event({ kind: "needs_human", need: "code" }, 1), d);
    assert.deepEqual([first.sent, first.deferred], [[], ["mail"]]);
    assert.equal((await flushDeferredNotices({ ...d, now: NOON + MAIL_NEED_WAIT_MS - 1 })).sent.length, 0);
    assert.deepEqual((await flushDeferredNotices({ ...d, now: NOON + MAIL_NEED_WAIT_MS })).sent, ["mail"]);
    await dispatchWorkNotice(event({ kind: "needs_human", need: "code" }, 1, "run-4"), d);
    watching = true;
    assert.equal((await flushDeferredNotices({ ...d, now: NOON + MAIL_NEED_WAIT_MS })).sent.length, 0, "기다리는 사이 화면을 열었으면 보내지 않는다");
    watching = false;
    assert.equal((await flushDeferredNotices({ ...d, now: NOON + MAIL_NEED_WAIT_MS * 3 })).sent.length, 0, "한 번 버린 것은 되살리지 않는다");
    assert.equal(log.length, 1);
    // 끝 · 실패 메일은 기다리지 않는다
    assert.deepEqual((await dispatchWorkNotice(event({ kind: "failed" }, 1, "run-5"), d)).sent, ["mail"]);
  }

  /* ── (c) 내용 숨김이면 사이트 이름 · 세부가 어떤 길로도 나가지 않는다 ── */
  {
    const usedChannels = new Set<ChannelId>();
    // 알림톡을 끈 손님도 함께 본다 — 울리는 수단은 하나만 가므로, 그래야 문자 길까지 다 지나간다
    for (const now of [NOON, kst(DAY, 23)]) for (const off of [[], ["alimtalk"]] as ChannelId[][]) {
      const log: Sent[] = [];
      const d = deps(log, { prefsFor: async () => ({ ...DEFAULT_WORK_PREFS, hidden: true, off }), now, mailNeedWaitMs: 0 });
      for (const [i, status] of STATUSES.entries()) await dispatchWorkNotice(event(status, i + 1), d);
      await flushDeferredNotices({ ...d, now: kst("2026-12-05", 9) });
      assert.ok(log.length > 0);
      for (const sent of log) {
        usedChannels.add(sent.channel);
        const text = JSON.stringify(sent.notice);
        assert.ok(!text.includes(SITE), `숨김인데 사이트 이름이 ${sent.channel} 로 나갔다`);
        for (const secret of PRIVATE) assert.ok(!text.includes(secret), `숨김인데 세부가 ${sent.channel} 로 나갔다`);
        assert.deepEqual([sent.notice.siteName, sent.notice.detail, sent.notice.progress, sent.notice.hidden], [null, null, null, true]);
        assert.equal(sent.notice.title, WORK_NOTICE_TEXT[sent.notice.key].hiddenTitle);
      }
    }
    assert.deepEqual([...usedChannels].sort(), [...CHANNEL_IDS].sort(), "다섯 수단 모두로 나가 봤다");
    // 미뤄 둔 사이 '내용 숨김'을 켜면, 나갈 때는 숨긴 글로 나간다
    const log: Sent[] = [];
    let hidden = false;
    const d = deps(log, { prefsFor: async () => ({ ...DEFAULT_WORK_PREFS, hidden }), channels: fakeChannels(log).filter((c) => c.id === "mail") });
    await dispatchWorkNotice(event({ kind: "needs_human", need: "login", detail: DETAIL }, 1), d);
    hidden = true;
    await flushDeferredNotices({ ...d, now: NOON + MAIL_NEED_WAIT_MS });
    assert.deepEqual(log.map((s) => [s.notice.title, s.notice.hidden]), [[WORK_NOTICE_TEXT.need_login.hiddenTitle, true]]);
  }
  // 숨김이 아니면 사이트 이름 · 세부는 '내용을 싣는 길'(기기 알림)에만 — 메일 · 문자 · 알림톡은 늘 정해진 문구뿐
  {
    const log: Sent[] = [];
    const d = deps(log, { mailNeedWaitMs: 0 });
    for (const [i, status] of STATUSES.entries()) await dispatchWorkNotice(event(status, i + 1), d);
    for (const sent of log) {
      const fixed = sent.channel === "mail" || sent.channel === "sms" || sent.channel === "alimtalk";
      if (fixed) assert.deepEqual([sent.notice.siteName, sent.notice.detail], [null, null], `${sent.channel} 는 정해진 문구만`);
    }
    assert.ok(log.some((s) => s.channel === "ios_push" && s.notice.siteName === SITE));
  }

  /* ── (d) 메일 본문 — 제목 · 한 줄 · [확인하기] 주소뿐. 상태에 본인 정보를 섞어도 나오지 않는다 ── */
  {
    const mails: Array<{ payload: LeadEmailPayload; key: string; idempotencyKey: string }> = [];
    const mail = mailChannel({ config: { key: "test-key", from: "오늘창업 <notice@example.com>" }, send: async (payload, key, idempotencyKey) => { mails.push({ payload, key, idempotencyKey }); return { ok: true, providerId: "p1" }; } });
    assert.equal(mail.ready(), true);
    const log: Sent[] = [];
    const d = deps(log, { channels: [mail], mailNeedWaitMs: 0 });
    for (const hidden of [false, true]) for (const [i, status] of STATUSES.entries()) {
      const poisoned: WorkEvent = { runId: `run-${hidden ? "h" : "v"}-${i}`, owner: PRIVATE[0], stamp: 1, status, siteName: `${SITE} ${PRIVATE.join(" ")}` };
      await dispatchWorkNotice(poisoned, { ...d, prefsFor: async () => ({ ...DEFAULT_WORK_PREFS, hidden }) });
    }
    assert.equal(mails.length, 2 * STATUSES.filter((s) => s.kind !== "running" && s.kind !== "stopped").length, "진행 중 · 멈춤은 메일로 가지 않는다");
    for (const { payload, idempotencyKey } of mails) {
      const all = JSON.stringify(payload) + idempotencyKey;
      for (const secret of [...PRIVATE, SITE]) assert.ok(!all.includes(secret), `메일에 '${secret}' 가 나왔다`);
      assert.equal(payload.to, "customer@example.com");
      assert.equal(payload.html, undefined, "글만 보낸다");
      const lines = payload.text.split("\n").filter((line) => line.trim());
      assert.equal(lines.length, 3, `메일은 세 줄: ${payload.text}`);
      assert.ok(tableTitles.has(lines[0]) && tableLines.has(lines[1]));
      assert.equal(payload.subject, `[오늘창업] ${lines[0]}`);
      const urls = payload.text.match(/https?:\/\/\S+/g) ?? [];
      assert.equal(urls.length, 1, "주소는 하나");
      assert.equal(safeDeepLink(urls[0]), urls[0]);
      assert.equal(lines[2], `확인하기: ${urls[0]}`);
      for (const word of ["승인하기", "결제하기", "제출하기", "거절하기"]) assert.ok(!payload.text.includes(word));
      assertPlain(payload.subject.replace("[오늘창업] ", ""), "메일 제목");
      assertPlain(lines[1], "메일 한 줄");
    }
    assert.equal(new Set(mails.map((m) => m.idempotencyKey)).size, mails.length);
    // 메일 설정이 없으면 '아직 없음' — 던지지 않는다
    const off = mailChannel({ config: null });
    assert.equal(off.ready(), false);
    assert.deepEqual(await off.send(okNotice, TARGET), { status: "not_ready" });
    assert.deepEqual(await mail.send(okNotice, { email: null }), { status: "no_target" });
    assert.deepEqual(await mail.send(okNotice, { email: "주소아님" }), { status: "no_target" });
    // 메일 글 만들기에 내용을 억지로 넣어도 싣지 않는다(구조로 막는다)
    const forced = buildWorkMail({ ...okNotice, detail: DETAIL, siteName: SITE }, "from@example.com", "to@example.com");
    assert.ok(!JSON.stringify(forced).includes(PRIVATE[0]) && !JSON.stringify(forced).includes(SITE));
    // 규칙을 어긴 알림(바깥 주소)은 메일로 만들지 않는다
    assert.deepEqual(await mail.send({ ...okNotice, link: "https://evil.example/" }, TARGET), { status: "failed", retryable: false });
  }

  /* ── 아직 없는 수단은 '아직 없음'을 돌려주고, 고르는 함수가 건너뛴다 ── */
  {
    const real = standardChannels({ mail: null });
    assert.deepEqual(real.map((c) => c.id).sort(), [...CHANNEL_IDS].sort());
    for (const channel of real) {
      assert.equal(channel.ready(), false);
      assert.deepEqual(await channel.send(okNotice, TARGET), { status: "not_ready" });
    }
    assert.deepEqual(await pendingChannel("sms").send(okNotice, TARGET), { status: "not_ready" });
    const plan = chooseChannels(buildWorkNotice(event({ kind: "done" })), { prefs: DEFAULT_WORK_PREFS, channels: real, target: TARGET, now: NOON });
    assert.ok(plan.every((p) => p.action === "skip" && p.why === "not_ready"));
    const log: Sent[] = [];
    const result = await dispatchWorkNotice(event({ kind: "done" }), deps(log, { channels: real }));
    assert.deepEqual([result.outcome, result.sent, log.length], ["handled", [], 0]);
    // 손님 설정 — 전체 끄기 · 종류 끄기 · 수단 끄기 · 받을 곳 없음
    const channels = fakeChannels([]);
    const choose = (status: WorkStatus, prefs = DEFAULT_WORK_PREFS, target = TARGET) => chooseChannels(buildWorkNotice(event(status)), { prefs, channels, target, now: NOON, mailNeedWaitMs: 0 });
    assert.ok(choose({ kind: "done" }, { ...DEFAULT_WORK_PREFS, enabled: false }).every((p) => p.action === "skip" && p.why === "turned_off"));
    assert.ok(choose({ kind: "done" }, { ...DEFAULT_WORK_PREFS, done: false }).every((p) => p.action === "skip"));
    assert.ok(choose({ kind: "running" }, { ...DEFAULT_WORK_PREFS, progress: false }).every((p) => p.action === "skip"));
    assert.ok(choose({ kind: "needs_human", need: "input" }, { ...DEFAULT_WORK_PREFS, done: false, progress: false }).some((p) => p.action === "send"), "'직접 하실 일'은 종류 끄기와 상관없이 간다");
    assert.equal(choose({ kind: "done" }, { ...DEFAULT_WORK_PREFS, off: ["mail"] }).find((p) => p.channel.id === "mail")?.action, "skip");
    assert.ok(choose({ kind: "done" }, DEFAULT_WORK_PREFS, {}).every((p) => p.action === "skip" && p.why === "no_target"));
    // 알림톡을 못 쓰면 문자가 대신 간다(울리는 수단은 하나만)
    const noAlimtalk = chooseChannels(buildWorkNotice(event({ kind: "done" })), { prefs: { ...DEFAULT_WORK_PREFS, off: ["alimtalk"] }, channels, target: TARGET, now: NOON });
    assert.equal(noAlimtalk.find((p) => p.channel.id === "sms")?.action, "send");
  }

  /* ── 보냄 기록 · 실패한 길은 한 번 더 ── */
  {
    const log: Sent[] = [];
    let fail = true;
    const store = memoryNoticeStore();
    const channels = fakeChannels(log, (id) => (id === "mail" && fail ? { status: "failed", retryable: true } : { status: "sent" })).filter((c) => c.id === "mail");
    const d = deps(log, { store, channels });
    const first = await dispatchWorkNotice(event({ kind: "done" }, 1), d);
    assert.deepEqual([first.sent, first.deferred], [[], ["mail"]]);
    fail = false;
    assert.deepEqual((await flushDeferredNotices({ ...d, now: NOON + 10 * 60_000 })).sent, ["mail"]);
    const records = await store.records();
    assert.deepEqual(records.map((r) => r.result), ["failed", "sent"]);
    for (const record of records) {
      assert.deepEqual(Object.keys(record).sort(), ["at", "channel", "key", "owner", "result", "slot", "stamp"], "기록에는 내용이 없다(누가 · 어느 자리 · 어느 길 · 결과뿐)");
    }
    // 끝내 실패하면 그만둔다(끝없이 다시 보내지 않는다)
    fail = true;
    await dispatchWorkNotice(event({ kind: "done" }, 1, "run-x"), d);
    for (let i = 1; i <= 5; i++) await flushDeferredNotices({ ...d, now: NOON + i * 10 * 60_000 });
    assert.ok(log.filter((s) => s.notice.slot.includes("run-x")).length <= 3, "다시 보내기는 정해진 횟수까지만");
    // 발송기가 던져도 알림 함수는 던지지 않는다(작업을 멈추게 하지 않는다)
    const throwing: WorkChannel = { ...channels[0], send: async () => { throw new Error("boom"); } };
    const thrown = await dispatchWorkNotice(event({ kind: "done" }, 1, "run-y"), deps([], { channels: [throwing] }));
    assert.equal(thrown.outcome, "handled");
  }

  /* ── (f) 모든 알림 · 안내 문구는 쉬운 한국어 — 영어 · 기술 낱말 · 오류 번호 없음 ── */
  for (const [key, row] of Object.entries(WORK_NOTICE_TEXT)) for (const [field, text] of Object.entries(row)) assertPlain(text, `문구 표 ${key}.${field}`);
  assertPlain(NOTICE_ACTION_LABEL, "단추");
  for (const [id, name] of Object.entries(CHANNEL_NAME)) assertPlain(name, `수단 이름 ${id}`);
  for (const [why, text] of Object.entries(SKIP_TEXT)) assertPlain(text, `안내 ${why}`);
  // 작업이 남긴 실패 까닭에 영어 오류가 섞여 있으면 세부를 통째로 버린다(표의 문구만 남는다)
  for (const raw of ["TypeError: Cannot read properties of undefined", "HTTP 502 Bad Gateway", "net::ERR_CONNECTION_RESET", "오류 500 이 났어요", "{\"error\":\"x\"}", "at run (engine.ts:10)"]) {
    assert.equal(buildWorkNotice(event({ kind: "failed", detail: raw })).detail, null, `기술 글은 세부로 쓰지 않는다: ${raw}`);
  }
  assert.equal(buildWorkNotice(event({ kind: "failed", detail: "  사이트가   열리지 않았어요\n" })).detail, "사이트가 열리지 않았어요");
  assert.ok((buildWorkNotice(event({ kind: "done", detail: "가".repeat(500) })).detail ?? "").length <= 80);

  /* ── 운영(Cloudflare Workers)에서 도는 코드 규칙 — node 전용 기능 · 받지 않는 fetch 옵션 · 환경값 직접 읽기 없음 ── */
  {
    const dir = new URL("../lib/notify-work/", import.meta.url);
    const files = readdirSync(dir).filter((name) => name.endsWith(".ts"));
    assert.deepEqual(files.sort(), ["channels.ts", "content.ts", "dispatch.ts", "handle.ts", "rules.ts", "store-supabase.ts"]);
    for (const name of files) {
      const source = readFileSync(new URL(name, dir), "utf8");
      assert.ok(!/from\s+["']node:|require\(/.test(source), `${name}: node 전용 기능`);
      assert.ok(!/redirect:\s*["']error["']/.test(source), `${name}: Workers 가 받지 않는 fetch 옵션`);
      assert.ok(!/setInterval|setTimeout\(/.test(source), `${name}: 요청이 끝나면 사라지는 타이머에 기대지 않는다`);
      assert.ok(!/process\.env/.test(source), `${name}: 환경값은 받아서 쓴다`);
      assert.ok(!/console\.(log|info|warn|error)/.test(source), `${name}: 알림 내용이 로그에 남지 않게 여기서는 찍지 않는다`);
      assert.ok(!/["'`]\s*https?:\/\/(?!oneulstart\.com)/.test(source), `${name}: 우리 주소가 아닌 주소가 적혀 있다`);
    }
  }

  console.log("notify-work ok");
}
main().catch((error) => { console.error(error); process.exit(1); });
