import assert from "node:assert/strict";
import { siteHostOf } from "../lib/agent/run/end-lines";
import { existsSync, readFileSync } from "node:fs";
import type { SupabaseClient } from "@supabase/supabase-js";
import { handleRunEvent, cleanEventRun, type RunEventDeps } from "../lib/agent/remote/events";
import { startAgentRun, type AgentDeps, type AgentIdentity } from "../lib/agent/remote/service";
import { AGENT_KEY_HEADER, ownerAlias } from "../lib/agent/remote/token";
import type { LeadEmailPayload } from "../lib/landing/lead-email";
import { DEFAULT_WORK_PREFS, standardChannels } from "../lib/notify-work/channels";
import { MAIL_NEED_WAIT_MS, flushDeferredNotices, memoryNoticeStore, type DispatchDeps, type NoticeStore } from "../lib/notify-work/dispatch";
import { NOTICE_HANDLE_PATTERN, noticeHandleSecret, openNoticeHandle, sealNoticeHandle } from "../lib/notify-work/handle";
import { WATCHING_WINDOW_MS } from "../lib/notify-work/rules";
import { fallbackNoticeStore, readWorkNoticePrefs, supabaseNoticeStore } from "../lib/notify-work/store-supabase";
import { FULL_VAULT, TEST_RECIPE, testSite } from "./agent-run-fake";
import { memorySummaries, readConfig, RunnerCore, type RunEventOut } from "./agent-runner/remote/core";
import { createEventPoster } from "./agent-runner/remote/main";
import { memoryLedger } from "../lib/agent/run/cost-meter";
import { createScriptedBrain } from "../lib/agent/run/scripted-brain";
import { flipTail } from "./test-tamper";

/*
 * 작업 알림을 실제로 잇는 길의 규칙 시험(2026-12-04) — 실제 메일 · 실제 DB · 실제 작업 서버 없이(가짜 발송기 · 가짜 DB · 가짜 서버).
 *  1) 키가 틀리면 401 · 남의 작업 404 · 본문이 틀리면 400
 *  2) 같은 상태가 두 번 와도 메일 한 번 · 진행 상태는 메일 없음 · '직접 하실 일'은 3분 뒤 예약 실행이 한 번
 *  3) 손님이 화면을 보고 있으면(1분 안에 붙어 있었음) 안 보낸다 — 이벤트 때도, 미뤄 둔 것을 보낼 때도
 *  4) 메일 본문에 사이트 화면 글 · 개인정보 · 비밀값(열쇠 · 봉인된 표 · 계정 번호 · 메일 주소 말고는) 없음
 *  5) 봉인된 표: 작업 서버의 열쇠로는 열리지 않고, 다른 가명과 짝지으면 열리지 않으며, 계정 번호가 글자로 보이지 않는다
 *  6) DB 저장: 한 번만 맡기 · 번호는 오르기만 · 미뤄 둔 것은 한 번만 꺼냄 · 표가 없으면 메모리로
 *  7) 작업 서버: 상태가 바뀔 때만 이벤트(글 없이) · 봉인된 표가 없으면 보내지 않음 · 주소 · 열쇠 머리글로 보냄(가짜 서버)
 *  8) 연결: 작업 시작이 봉인된 표를 싣고 · 이벤트 길이 있고 · 5분 예약 실행이 미뤄 둔 것을 보낸다
 */
const RUNNER_KEY = `runner-key-MARK-${"k".repeat(40)}`;
const SITE_SECRET = `site-secret-MARK-${"s".repeat(30)}`;
const USER_A = "11111111-aaaa-4aaa-8aaa-111111111111", USER_B = "22222222-bbbb-4bbb-8bbb-222222222222";
const EMAIL_A = "owner-a@example.com";
const PRIVATE = ["홍길동", "19900101", "01000000000"];
const SCREEN_TEXT = `비밀가게몰 주문서에 ${PRIVATE.join(" ")} 를 넣었어요`;
const NOON = Date.parse("2026-12-04T12:00:00+09:00");

type Mail = { payload: LeadEmailPayload; idempotency: string };
function mailDeps(mails: Mail[], userId: string, seenAt: number | null, store: NoticeStore, now: number): DispatchDeps {
  const fakeSend = async (payload: LeadEmailPayload, _key: string, idempotency: string) => { mails.push({ payload, idempotency }); return { ok: true as const, providerId: `p-${mails.length}` }; };
  return {
    store, now,
    channels: standardChannels({ mail: { key: "resend-key-MARK", from: "noreply@oneulstart.com" }, send: fakeSend }),
    prefsFor: async () => DEFAULT_WORK_PREFS,
    targetFor: async (_owner, route) => (userId === USER_A || (await openNoticeHandle(SITE_SECRET, route, await ownerAlias(RUNNER_KEY, USER_A))) === USER_A ? { email: EMAIL_A } : {}),
    watching: async (_o, _r, at) => seenAt !== null && at - seenAt >= 0 && at - seenAt <= WATCHING_WINDOW_MS,
  };
}

const runState = (id: string, status: string, extra: Record<string, unknown> = {}) => ({
  id, status, startedAt: NOON - 60_000, endedAt: ["done", "failed", "stopped"].includes(status) ? NOON - 1_000 : null,
  steps: [{ n: 1, at: NOON - 50_000, by: "agent", text: SCREEN_TEXT }],
  handoff: status === "needs_human" ? { reason: "login", message: SCREEN_TEXT, since: NOON - 40_000 } : null,
  result: status === "done" ? { summary: SCREEN_TEXT } : null, ended: status === "failed" ? SCREEN_TEXT : null, siteName: "비밀가게몰", ...extra,
});

async function main() {
  const ownerA = await ownerAlias(RUNNER_KEY, USER_A), ownerB = await ownerAlias(RUNNER_KEY, USER_B);
  const handleA = await sealNoticeHandle(SITE_SECRET, { userId: USER_A, owner: ownerA });
  const handleB = await sealNoticeHandle(SITE_SECRET, { userId: USER_B, owner: ownerB });

  /* ── 5) 봉인된 표 ── */
  assert.match(handleA, NOTICE_HANDLE_PATTERN);
  assert.ok(!handleA.includes(USER_A) && !handleA.includes(ownerA) && !handleA.includes("aaaa"), "계정 번호 · 가명이 글자로 보이지 않는다");
  assert.equal(await openNoticeHandle(SITE_SECRET, handleA, ownerA), USER_A);
  assert.equal(await openNoticeHandle(RUNNER_KEY, handleA, ownerA), null, "작업 서버의 열쇠로는 열리지 않는다");
  assert.equal(await openNoticeHandle(SITE_SECRET, handleA, ownerB), null, "다른 가명과 짝지으면 열리지 않는다");
  assert.equal(await openNoticeHandle(SITE_SECRET, flipTail(handleA), ownerA), null, "한 글자라도 바뀌면 열리지 않는다");
  assert.equal(await openNoticeHandle(null, handleA, ownerA), null);
  assert.equal(noticeHandleSecret({}), null);
  assert.equal(noticeHandleSecret({ AUTH_PROJECT_SECRET: SITE_SECRET }), SITE_SECRET);

  /* ── 1) 문 ── */
  const mails: Mail[] = [];
  const store = memoryNoticeStore();
  let clock = NOON;
  let seen: number | null = null;
  const eventDeps: RunEventDeps = { runnerKey: RUNNER_KEY, handleSecret: SITE_SECRET, dispatchDeps: (userId, seenAt) => mailDeps(mails, userId, seenAt ?? seen, store, clock) };
  const send = (runId: string, body: unknown, key: string | null = RUNNER_KEY, deps = eventDeps) => handleRunEvent({ key, runId, body }, deps);
  const body = (state: unknown, extra: Record<string, unknown> = {}) => ({ owner: ownerA, notify: handleA, seenAt: null, state, ...extra });

  for (const key of [null, "", `${RUNNER_KEY}x`, RUNNER_KEY.slice(1), "x".repeat(RUNNER_KEY.length)]) {
    const reply = await send("run-a1", body(runState("run-a1", "done")), key);
    assert.equal(reply.status, 401, `열쇠 ${String(key).length}`); assert.deepEqual(reply.body, { error: "unauthorized" });
  }
  assert.equal((await send("run-a1", body(runState("run-a1", "done")), RUNNER_KEY, { ...eventDeps, runnerKey: null })).status, 401, "기능이 꺼져 있으면 401");
  // 남의 작업 — 없는 작업과 똑같이 404
  const notFound: Array<[string, unknown]> = [
    ["남의 봉인", body(runState("run-a1", "done"), { notify: handleB })],
    ["남의 가명", body(runState("run-a1", "done"), { owner: ownerB })],
    ["봉인 없음", body(runState("run-a1", "done"), { notify: undefined })],
    ["바뀐 봉인", body(runState("run-a1", "done"), { notify: flipTail(handleA) })],
  ];
  for (const [name, input] of notFound) { const reply = await send("run-a1", input); assert.equal(reply.status, 404, name); assert.deepEqual(reply.body, { error: "not_found" }, name); }
  assert.equal((await send("../etc", body(runState("../etc", "done")))).status, 404, "작업 번호 모양이 틀리면 404");
  assert.equal((await send("run-a1", body(runState("run-a1", "done")), RUNNER_KEY, { ...eventDeps, handleSecret: null })).status, 404, "봉인 열쇠가 없으면 아무 작업도 찾지 못한다");
  for (const bad of [null, [], "x", { owner: "short", notify: handleA, state: runState("run-a1", "done") }, body(runState("run-zz", "done")), body(runState("run-a1", "weird")), body(null)]) assert.equal((await send("run-a1", bad)).status, 400, JSON.stringify(bad)?.slice(0, 60));
  assert.equal(mails.length, 0, "거절된 이벤트로는 메일이 가지 않는다");

  /* ── 2) 진행은 조용히 · 같은 상태 두 번 = 한 번 · 끝은 바로 ── */
  const ok = await send("run-a1", body(runState("run-a1", "running")));
  assert.equal(ok.status, 200); assert.deepEqual(ok.body, { ok: true }, "답에는 보냈는지 싣지 않는다");
  assert.equal(mails.length, 0, "진행 상태는 메일 없음");
  assert.equal((await send("run-a1", body(runState("run-a1", "done")))).status, 200);
  assert.equal((await send("run-a1", body(runState("run-a1", "done")))).status, 200);
  assert.equal(mails.length, 1, "같은 상태가 두 번 와도 메일 한 번");
  assert.equal(mails[0].payload.to, EMAIL_A);
  // 실패도 바로 한 번
  await send("run-a2", body(runState("run-a2", "failed")));
  await send("run-a2", body(runState("run-a2", "failed")));
  assert.equal(mails.length, 2, "실패도 한 번");
  // 손님이 스스로 멈춘 일은 조용히
  await send("run-a3", body(runState("run-a3", "stopped")));
  assert.equal(mails.length, 2, "멈춤은 메일 없음");

  /* ── 2') 사람이 필요함 → 3분 기다렸다가 예약 실행이 한 번 ── */
  await send("run-a4", body(runState("run-a4", "needs_human")));
  await send("run-a4", body(runState("run-a4", "needs_human")));
  assert.equal(mails.length, 2, "'직접 하실 일'은 바로 보내지 않는다(그 사이 화면을 열 수 있다)");
  const flushAt = (now: number, seenAt: number | null) => flushDeferredNotices(mailDeps(mails, "", seenAt, store, now));
  await flushAt(NOON + MAIL_NEED_WAIT_MS - 1, null);
  assert.equal(mails.length, 2, "3분 전에는 안 보낸다");
  await flushAt(NOON + MAIL_NEED_WAIT_MS, null);
  await flushAt(NOON + MAIL_NEED_WAIT_MS + 300_000, null);
  assert.equal(mails.length, 3, "예약 실행이 한 번 보낸다(두 번 돌아도 한 번)");
  assert.match(mails[2].payload.subject, /로그인/);

  /* ── 3) 화면을 보고 있으면 안 보냄 ── */
  const before = mails.length;
  await send("run-a5", body(runState("run-a5", "done"), { seenAt: NOON - 10_000 }));
  assert.equal(mails.length, before, "화면을 보고 있으면(1분 안) 끝 소식도 안 보낸다");
  await send("run-a6", body(runState("run-a6", "done"), { seenAt: NOON - WATCHING_WINDOW_MS - 1 }));
  assert.equal(mails.length, before + 1, "1분이 지났으면 보낸다");
  // 미뤄 둔 사이 화면을 열었으면 버린다
  await send("run-a7", body(runState("run-a7", "needs_human")));
  await flushAt(NOON + MAIL_NEED_WAIT_MS, NOON + MAIL_NEED_WAIT_MS - 5_000);
  await flushAt(NOON + MAIL_NEED_WAIT_MS + 300_000, null);
  assert.equal(mails.length, before + 1, "기다리는 사이 화면을 열었으면 보내지 않는다");

  /* ── 4) 메일 본문 ── */
  for (const { payload, idempotency } of mails) {
    const text = JSON.stringify(payload) + idempotency;
    for (const bad of [...PRIVATE, "비밀가게몰", SCREEN_TEXT, USER_A, ownerA, handleA, RUNNER_KEY, SITE_SECRET, "resend-key-MARK", "MARK"]) assert.ok(!text.includes(bad), `메일에 '${bad.slice(0, 12)}'`);
    assert.deepEqual(Object.keys(payload).sort(), ["from", "subject", "text", "to"], "메일 칸은 넷뿐");
    const lines = payload.text.split("\n");
    assert.equal(lines.length, 4); assert.equal(lines[2], "");
    assert.match(lines[3], /^확인하기: https:\/\/oneulstart\.com\/plan\/talk\?run=run-a\d$/, "단추는 [확인하기] 하나, 우리 주소");
    assert.ok(!/승인하기|결제하기|제출하기/.test(payload.text));
  }
  // 이벤트 본문을 지우는 함수 — 글이 모두 비워진다
  const cleaned = JSON.stringify(cleanEventRun(runState("run-x", "needs_human"), "run-x"));
  for (const bad of [...PRIVATE, "비밀가게몰"]) assert.ok(!cleaned.includes(bad), `지운 상태에 '${bad}'`);

  /* ── 6) DB 저장(가짜 DB) ── */
  {
    const db = fakeDb();
    const real = supabaseNoticeStore(db.client);
    assert.equal(await real.advance("work:r1", 10, ownerA), true);
    assert.equal(await real.advance("work:r1", 10, ownerA), false, "같은 번호는 한 번만");
    assert.equal(await real.advance("work:r1", 9, ownerA), false, "작은 번호는 버린다");
    assert.equal(await real.advance("work:r1", 11, ownerA), true);
    assert.equal(await real.latest("work:r1"), 11);
    assert.equal(await real.claim("work:r1", 11, "mail", { owner: ownerA, key: "done" }), true);
    assert.equal(await real.claim("work:r1", 11, "mail", { owner: ownerA, key: "done" }), false, "같은 자리 · 번호 · 길은 한 번만 맡는다");
    await real.release("work:r1", 11, "mail");
    assert.equal(await real.claim("work:r1", 11, "mail", { owner: ownerA, key: "done" }), true, "놓으면 다시 맡을 수 있다");
    const notice = { key: "need_login", title: "t", line: "l", detail: null, siteName: null, progress: null, sound: true, slot: "work:r1", stamp: 11, link: "https://oneulstart.com/plan/talk", action: { label: "확인하기", link: "https://oneulstart.com/plan/talk" }, owner: ownerA, hidden: false } as never;
    await real.defer({ slot: "work:r1", stamp: 11, channel: "mail", until: NOON, owner: ownerA, runId: "r1", notice, attempt: 0, route: handleA });
    assert.equal((await real.takeDue(NOON - 1)).length, 0);
    const due = await real.takeDue(NOON);
    assert.equal(due.length, 1); assert.equal(due[0].route, handleA, "봉인된 표가 함께 돌아온다"); assert.equal(due[0].until, NOON);
    assert.equal((await real.takeDue(NOON)).length, 0, "꺼낸 것은 다시 나오지 않는다");
    assert.ok(!JSON.stringify(db.tables).includes(EMAIL_A), "표에 메일 주소가 없다");
    // 줄 결과
    await real.record({ slot: "work:r1", stamp: 11, channel: "mail", key: "need_login", owner: ownerA, result: "sent", at: NOON });
    assert.equal(db.tables.work_notice_sends.find((row) => row.stamp === 11)?.result, "sent");
    // 손님 설정
    db.tables.work_notice_prefs.push({ owner: ownerA, enabled: true, progress: false, done: false, hidden: true, off_channels: ["sms", "nope"] });
    assert.deepEqual(await readWorkNoticePrefs(db.client, ownerA), { enabled: true, progress: false, done: false, hidden: true, off: ["sms"] });
    assert.deepEqual(await readWorkNoticePrefs(db.client, ownerB), DEFAULT_WORK_PREFS);
    assert.deepEqual(await readWorkNoticePrefs(null, ownerA), DEFAULT_WORK_PREFS);
    // 표가 없으면 메모리로
    const missing = fakeDb({ missing: true });
    const fallback = fallbackNoticeStore(supabaseNoticeStore(missing.client));
    assert.equal(await fallback.advance("work:r9", 1, ownerA), true);
    assert.equal(fallback.mode(), "memory");
    assert.equal(await fallback.advance("work:r9", 1, ownerA), false, "메모리로 떨어진 뒤에도 규칙은 같다");
    assert.deepEqual(await readWorkNoticePrefs(missing.client, ownerA), DEFAULT_WORK_PREFS);
    assert.equal(fallbackNoticeStore(null).mode(), "memory", "DB 모드가 아니면 메모리");
    // 같은 이벤트를 DB 저장으로 끝까지 — 같은 상태 두 번 = 메일 한 번
    const dbMails: Mail[] = [];
    const dbStore = supabaseNoticeStore(fakeDb().client);
    const dbDeps: RunEventDeps = { runnerKey: RUNNER_KEY, handleSecret: SITE_SECRET, dispatchDeps: (userId, seenAt) => mailDeps(dbMails, userId, seenAt, dbStore, NOON) };
    await send("run-d1", body(runState("run-d1", "done")), RUNNER_KEY, dbDeps);
    await send("run-d1", body(runState("run-d1", "done")), RUNNER_KEY, dbDeps);
    assert.equal(dbMails.length, 1, "DB 저장으로도 같은 상태 두 번 = 메일 한 번");
  }

  /* ── 7) 작업 서버가 상태가 바뀔 때 이벤트를 보낸다 ── */
  {
    const events: RunEventOut[] = [];
    const read = readConfig({ AGENT_RUNNER_KEY: RUNNER_KEY, ANTHROPIC_API_KEY: "sk-ant-MARK", AGENT_ALLOWED_ORIGINS: "https://oneulstart.com" });
    assert.ok(read.ok);
    let at = NOON;
    const core = new RunnerCore({
      config: read.config, log: () => {}, summaries: memorySummaries(), stepDelayMs: 0, now: () => at,
      ledgerFor: () => memoryLedger(), schedule: () => () => {},
      recipes: (id) => (id === TEST_RECIPE.id ? TEST_RECIPE : undefined),
      createDriver: async () => ({ driver: testSite(), dispose: async () => {} }),
      createBrain: () => createScriptedBrain(),
      notify: (event) => { events.push(event); },
    });
    const call = (method: string, path: string, payload?: unknown) => core.handle({ method, path, headers: { [AGENT_KEY_HEADER]: RUNNER_KEY }, body: async () => payload ?? null });
    const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
    const settle = async (id: string, want: string) => { for (let i = 0; i < 2000; i++) { const reply = await call("GET", `/runs/${id}`); if ((reply.body as { status?: string }).status === want) return reply.body as Record<string, unknown>; await tick(); } throw new Error(`${want} 가 되지 않았어요`); };
    // 봉인된 표가 없으면 보내지 않는다
    const quiet = String(((await call("POST", "/runs", { owner: ownerB, planId: "p1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT })).body as { runId: string }).runId);
    await settle(quiet, "needs_human");
    await call("POST", `/runs/${quiet}/stop`); await settle(quiet, "stopped");
    assert.equal(events.length, 0, "봉인된 표 없이 시작한 작업은 알리지 않는다");
    // 봉인된 표가 있으면 상태가 바뀔 때마다 한 번씩
    const id = String(((await call("POST", "/runs", { owner: ownerA, planId: "p1", recipeId: TEST_RECIPE.id, vault: FULL_VAULT, notify: handleA })).body as { runId: string }).runId);
    const waiting = await settle(id, "needs_human");
    assert.equal(waiting.seenAt, null, "아무도 붙지 않았으면 seenAt 없음");
    assert.ok(!("notify" in waiting), "봉인된 표는 상태 답에 실리지 않는다");
    const sink = { send() {}, close() {} };
    at += 1_000;
    const session = core.attach(id, Math.floor(at / 1000) + 300, sink);
    assert.equal((await call("GET", `/runs/${id}`)).body && ((await call("GET", `/runs/${id}`)).body as { seenAt: number }).seenAt, at, "붙어 있으면 지금");
    at += 5_000; session.detach();
    assert.equal(((await call("GET", `/runs/${id}`)).body as { seenAt: number }).seenAt, at, "떨어지면 떨어진 시각");
    at += 1_000;
    await call("POST", `/runs/${id}/stop`); await settle(id, "stopped");
    for (let i = 0; i < 20; i++) await tick();
    const statuses = events.map((event) => event.body.state.status);
    assert.deepEqual(statuses, ["running", "needs_human", "stopped"], `상태가 바뀔 때만 한 번씩: ${statuses.join(",")}`);
    for (const event of events) {
      assert.equal(event.runId, id); assert.equal(event.body.owner, ownerA); assert.equal(event.body.notify, handleA);
      assert.deepEqual(Object.keys(event.body).sort(), ["notify", "owner", "seenAt", "state"]);
      assert.deepEqual(Object.keys(event.body.state).sort(), ["ended", "endedAt", "handoff", "id", "site", "startedAt", "status", "steps"]);
      // 사이트는 호스트만(lib/agent/run/end-lines.ts)
      assert.ok(event.body.state.site === null || siteHostOf(event.body.state.site) === event.body.state.site);
      const text = JSON.stringify(event);
      for (const bad of ["text", "message", "summary", FULL_VAULT.bizName!, FULL_VAULT.address!, RUNNER_KEY]) assert.ok(!text.includes(bad), `이벤트에 '${bad}'`);
    }
    assert.equal(events[2].body.seenAt, NOON + 6_000, "마지막으로 붙어 있던 시각이 실린다");
    // 이벤트를 받은 오늘창업 서버가 그대로 받아들인다(모양이 맞다)
    const accept: RunEventDeps = { runnerKey: RUNNER_KEY, handleSecret: SITE_SECRET, dispatchDeps: () => mailDeps([], USER_A, null, memoryNoticeStore(), NOON) };
    for (const event of events) assert.equal((await handleRunEvent({ key: RUNNER_KEY, runId: event.runId, body: event.body }, accept)).status, 200, "작업 서버가 보낸 모양을 받는다");

    // 보내는 길 — 가짜 서버로 주소 · 열쇠 머리글 · 본문
    const posted: Array<{ url: string; init: RequestInit }> = [];
    const fakeFetch = (async (url: string, init: RequestInit) => { posted.push({ url, init }); return new Response("{}", { status: 200 }); }) as unknown as typeof fetch;
    const logs: string[] = [];
    const poster = createEventPoster({ AGENT_EVENT_API_URL: "https://oneulstart.com/api/agent/runs/", AGENT_RUNNER_KEY: RUNNER_KEY }, (line) => logs.push(line), fakeFetch);
    assert.ok(poster.notify && !poster.warning);
    poster.notify!(events[1]);
    await tick();
    assert.equal(posted.length, 1);
    assert.equal(posted[0].url, `https://oneulstart.com/api/agent/runs/${id}/event`);
    assert.equal((posted[0].init.headers as Record<string, string>)[AGENT_KEY_HEADER], RUNNER_KEY);
    assert.equal(posted[0].init.method, "POST");
    assert.deepEqual(JSON.parse(String(posted[0].init.body)), events[1].body);
    assert.deepEqual(createEventPoster({ AGENT_RUNNER_KEY: RUNNER_KEY }, () => {}, fakeFetch), {}, "주소가 없으면 알리지 않는다");
    const badUrl = createEventPoster({ AGENT_EVENT_API_URL: "http://oneulstart.com/api/agent/runs", AGENT_RUNNER_KEY: RUNNER_KEY }, () => {}, fakeFetch);
    assert.ok(!badUrl.notify && /AGENT_EVENT_API_URL/.test(badUrl.warning ?? "") && !badUrl.warning!.includes("oneulstart.com/api/agent/runs\""), "https 가 아니면 경고만");
    // 받는 쪽이 거절해도 던지지 않고 로그에는 번호만
    const failing = createEventPoster({ AGENT_EVENT_API_URL: "https://oneulstart.com/api/agent/runs", AGENT_RUNNER_KEY: RUNNER_KEY }, (line) => logs.push(line), (async () => new Response("{}", { status: 404 })) as unknown as typeof fetch);
    failing.notify!(events[1]); await tick(); await tick();
    assert.ok(logs.some((line) => line === `event post 404 run=${id}`));
    assert.ok(!logs.join("\n").includes(RUNNER_KEY) && !logs.join("\n").includes(handleA), "로그에 열쇠 · 봉인 없음");
  }

  /* ── 8) 연결 ── */
  {
    // 작업 시작이 봉인된 표를 싣는다(계정 번호는 봉인 안에만)
    const sent: Array<Record<string, unknown>> = [];
    const fetcher = (async (_url: string, init: RequestInit) => { sent.push(JSON.parse(String(init.body))); return new Response(JSON.stringify({ runId: "run-s1" }), { status: 200 }); }) as unknown as typeof fetch;
    const operator: AgentIdentity = { userId: USER_A, email: "op@example.com", ownerHash: "hash-a" };
    const deps: AgentDeps = {
      env: { AGENT_RUNNER_URL: "https://runner.example", AGENT_RUNNER_KEY: RUNNER_KEY }, fetch: fetcher, isOperator: () => true,
      loadPlan: async () => null, countDailyStart: async () => true,
      noticeHandle: (userId, owner) => sealNoticeHandle(SITE_SECRET, { userId, owner }),
    };
    const started = await startAgentRun(operator, { goal: "가게 정보 찾아 줘", startUrl: "https://example.com/" }, deps);
    assert.equal(started.status, 200);
    assert.deepEqual(Object.keys(sent[0]).sort(), ["allowSave", "autonomy", "goal", "notify", "owner", "startUrl", "vault", "viewport"]);
    assert.ok(!JSON.stringify(sent[0]).includes(USER_A) && !JSON.stringify(sent[0]).includes("op@example.com"), "계정 번호 · 메일이 작업 서버로 가지 않는다");
    assert.equal(await openNoticeHandle(SITE_SECRET, sent[0].notify, String(sent[0].owner)), USER_A);
    // 봉인을 못 만들면 알림 없이 시작한다
    const noHandle = await startAgentRun(operator, { goal: "가게 정보 찾아 줘", startUrl: "https://example.com/" }, { ...deps, noticeHandle: async () => { throw new Error("x"); } });
    assert.equal(noHandle.status, 200); assert.ok(!("notify" in sent[1]));

    const route = "app/api/agent/runs/[id]/event/route.ts";
    assert.ok(existsSync(route), "이벤트 길이 있다");
    const routeText = readFileSync(route, "utf8");
    assert.match(routeText, /handleRunEvent/); assert.match(routeText, /runEventDeps\(\)/); assert.match(routeText, /export async function POST/);
    assert.match(readFileSync("lib/plan-builder/section-service.ts", "utf8"), /step\("work_notices", flushWorkNoticesNow\)/, "5분 예약 실행이 미뤄 둔 알림을 보낸다");
    assert.match(readFileSync("lib/agent/remote/server.ts", "utf8"), /noticeHandle: \(userId, owner\) => noticeHandleFor\(userId, owner\)/, "운영 연결이 봉인된 표를 만든다");
    assert.match(readFileSync("lib/agent/remote/notices.ts", "utf8"), /dispatchDeps: \(userId: string, seenAt: number \| null\) => workNoticeDeps\(\{ userId, seenAt \}\)/, "이벤트가 실제 알림 준비물로 이어진다");
    assert.match(readFileSync("scripts/agent-runner/remote/main.ts", "utf8"), /notify: events\.notify/, "작업 서버가 보내는 길을 끼운다");
    assert.match(readFileSync("ops/agent-runner/README.md", "utf8"), /AGENT_EVENT_API_URL/, "환경값이 README 표에 있다");
  }

  console.log("notify-work-wired: 모든 규칙 통과");
}

/* ── 가짜 DB — store-supabase.ts 가 쓰는 모양만(PostgREST 의 기본 키 겹침 23505 · 표 없음 PGRST205) ── */
type Row = Record<string, unknown>;
const PKS: Record<string, string[]> = { work_notice_slots: ["slot"], work_notice_sends: ["slot", "stamp", "channel"], work_notice_deferred: ["slot", "channel"], work_notice_prefs: ["owner"] };
function fakeDb(options: { missing?: boolean } = {}) {
  const tables: Record<string, Row[]> = { work_notice_slots: [], work_notice_sends: [], work_notice_deferred: [], work_notice_prefs: [] };
  const samePk = (table: string, a: Row, b: Row) => PKS[table].every((key) => a[key] === b[key]);
  function from(table: string) {
    let op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
    let values: Row = {};
    const filters: Array<(row: Row) => boolean> = [];
    let returning = false, single = false, limit = Infinity;
    let order: { col: string; asc: boolean } | null = null;
    const run = () => {
      if (options.missing) return { data: null, error: { code: "PGRST205", message: "missing" } };
      const rows = tables[table];
      const match = (row: Row) => filters.every((fn) => fn(row));
      if (op === "insert") { if (rows.some((row) => samePk(table, row, values))) return { data: null, error: { code: "23505" } }; rows.push({ ...values }); return { data: null, error: null }; }
      if (op === "upsert") { const found = rows.find((row) => samePk(table, row, values)); if (found) Object.assign(found, values); else rows.push({ ...values }); return { data: null, error: null }; }
      if (op === "update") { const hit = rows.filter(match); hit.forEach((row) => Object.assign(row, values)); return { data: returning ? hit.map((row) => ({ ...row })) : null, error: null }; }
      if (op === "delete") { const hit = rows.filter(match); tables[table] = rows.filter((row) => !match(row)); return { data: returning ? hit : null, error: null }; }
      let hit = rows.filter(match).map((row) => ({ ...row }));
      if (order) { const { col, asc } = order; hit.sort((a, b) => (String(a[col]) < String(b[col]) ? -1 : 1) * (asc ? 1 : -1)); }
      hit = hit.slice(0, limit);
      return { data: single ? hit[0] ?? null : hit, error: null };
    };
    const builder: Record<string, unknown> = {
      select() { if (op !== "select") returning = true; return builder; },
      insert(row: Row) { op = "insert"; values = row; return builder; },
      upsert(row: Row) { op = "upsert"; values = row; return builder; },
      update(row: Row) { op = "update"; values = row; return builder; },
      delete() { op = "delete"; return builder; },
      eq(col: string, value: unknown) { filters.push((row) => row[col] === value); return builder; },
      lt(col: string, value: number) { filters.push((row) => Number(row[col]) < value); return builder; },
      lte(col: string, value: string) { filters.push((row) => String(row[col]) <= value); return builder; },
      order(col: string, opts: { ascending: boolean }) { order = { col, asc: opts.ascending }; return builder; },
      limit(n: number) { limit = n; return builder; },
      maybeSingle() { single = true; return builder; },
      then(resolve: (value: unknown) => unknown, reject?: (error: unknown) => unknown) { try { return Promise.resolve(run()).then(resolve, reject); } catch (error) { return reject ? reject(error) : Promise.reject(error); } },
    };
    return builder;
  }
  return { tables, client: { from } as unknown as SupabaseClient };
}

main().catch((error) => { console.error(error); process.exit(1); });
