/**
 * 규칙 시험 — 이 기기에 남긴 계정의 것은, 그 계정이 아닌 사람에게 보이지도 그 사람의 서버 기록으로 올라가지도 않는다.
 * (2026-12-23 미리보기에서 확인: 계정 A 의 사업 전 대화 oneulstart.talk.new 가 같은 브라우저의 계정 B 대화 화면에 보이고 B 의 서버 기록으로 올라갔다)
 *   규칙 1 주인 판정    기기 대화 사본에는 주인(서버가 준 계정 구분값)이 적히고, 서버가 이번에 확인해 준 지금 계정과 같을 때만 읽힌다.
 *                       주인이 다르면 버리고, 주인 모를 옛 사본은 기기 계정 표식이 지금 계정일 때만 이어받고, 확인이 없으면 읽지도 쓰지도 올리지도 않는다.
 *   규칙 2 경계에서 지움 로그아웃(clearLocalState) · 계정 바뀜 뒤에는 oneulstart.talk.* 가 하나도 남지 않는다(oneulstart.talk.last 포함).
 *   규칙 3 빠져나갈 길 없음 저장소 모듈 밖에서 기기 대화를 주인 확인 없이 읽어 보이거나 올리는 길이 없다(소스를 본다).
 * 화면 규칙(규칙 4)은 scripts/ui-rules.d/device-talk-owner.mjs · 열쇠 표(규칙 5)는 scripts/rule-device-keys.test.ts. (실제 DB · AI 호출 없음)
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { scanStorageSites } from "./device-keys-scan";

const ROOT = new URL("..", import.meta.url).pathname;
/** 없는 파일은 빈 글 — 고치기 전 코드에서도 무엇이 빠졌는지 규칙의 말로 보이게 */
const read = (path: string) => { try { return readFileSync(join(ROOT, path), "utf8"); } catch { return ""; } };
const TALK = "oneulstart.talk.";
const MARK = "oneul-plan-cache-account";
const A = "account-a", B = "account-b";

function storage() {
  const values = new Map<string, string>();
  return {
    values,
    get length() { return values.size; },
    key: (index: number) => [...values.keys()][index] ?? null,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, String(value)); },
    removeItem: (key: string) => { values.delete(key); },
    clear: () => { values.clear(); },
  };
}
const local = storage(), session = storage();
const talkKeys = () => [...local.values.keys()].filter((key) => key.startsWith(TALK)).sort();
const said = (id: string, text: string) => ({ id, role: "user" as const, text, at: Date.parse("2026-12-23T01:00:00Z") });

/** 규칙마다 따로 본다 — 하나가 틀려도 나머지를 끝까지 보고 한꺼번에 적는다 */
const failures: string[] = [];
async function rule(name: string, run: () => void | Promise<void>) {
  try { await run(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${String((error as Error)?.message ?? error).split("\n").slice(0, 6).join("\n     ")}`); }
}

async function main() {
  const fetched: Array<{ url: string; method: string; body: Record<string, unknown> | null }> = [];
  let server: Record<string, unknown> = { business: { name: "" }, plans: [], activePlanId: null, authenticated: false };
  /** /api/plan/state 가 답하는 상태 번호 — 200 이 아니면 서버가 답하지 못한 것 */
  let stateStatus = 200;
  Object.assign(globalThis, {
    window: { localStorage: local, sessionStorage: session, location: { reload: () => {} }, addEventListener: () => {} },
    localStorage: local,
    sessionStorage: session,
    document: { visibilityState: "visible", addEventListener: () => {} },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: () => true } });
  globalThis.fetch = (async (url: unknown, init?: { method?: string; body?: unknown }) => {
    const text = String(url);
    fetched.push({ url: text, method: init?.method ?? "GET", body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    if (text.includes("/api/plan/state")) return stateStatus === 200 ? Response.json(server) : new Response("{}", { status: stateStatus });
    if (text.includes("/api/talk/history")) return Response.json({ enabled: true, messages: [], readSeq: 0, lastSeq: 0, saved: 0 });
    return Response.json({});
  }) as typeof fetch;
  const account = (key: string | null, linking = false) => ({ business: { name: "" }, plans: [], activePlanId: null, authenticated: key !== null, ...(key ? { accountKey: key } : {}), ...(linking ? { ownerKey: key ?? "guest-owner" } : {}) });

  /* ───────── 규칙 1 — 주인 판정(순수 함수 · 표) ───────── */
  await rule("1-가) 주인 판정 표 — 같은 주인만 보인다 · 다르면 버린다 · 주인 모를 옛 사본은 기기 표식이 지금 계정일 때만 · 확인이 없으면 멈춘다", async () => {
    const owner = await import("../lib/talk/device-owner").catch(() => null) as { talkOwnerVerdict?: (input: { owner: string | null; mark: string | null; account: string | null }) => string } | null;
    assert.ok(owner?.talkOwnerVerdict, "주인 판정 함수(lib/talk/device-owner.ts talkOwnerVerdict)가 없다 — 기기 대화를 주인 확인 없이 읽는다");
    const table: Array<[owner: string | null, mark: string | null, account: string | null, want: string, why: string]> = [
      [A, A, A, "show", "내 사본"],
      [A, null, A, "show", "내 사본 — 기기 표식이 아직 없어도 사본의 주인으로 판단한다"],
      [A, B, A, "show", "내 사본 — 기기 표식이 남의 것이어도(다른 탭) 사본의 주인으로 판단한다"],
      [A, A, B, "drop", "남의 사본 — 기기 표식이 아직 앞 계정이어도"],
      [A, B, B, "drop", "남의 사본"],
      [A, null, B, "drop", "남의 사본 — 표식이 지워진 뒤에도(로그아웃한 기기)"],
      [null, B, B, "show", "주인 모를 옛 사본 — 기기 표식이 지금 계정이면 이어받는다"],
      [null, A, B, "drop", "주인 모를 옛 사본 — 기기 표식이 다른 계정이면 서버 기록만 쓴다"],
      [null, null, B, "drop", "주인 모를 옛 사본 — 기기 표식이 없으면 서버 기록만 쓴다"],
      [A, A, null, "hold", "서버 확인을 못 받음 — 보이지도 올리지도(지우지도) 않는다"],
      [null, null, null, "hold", "서버 확인을 못 받음"],
      [null, A, null, "hold", "서버 확인을 못 받음 — 기기 표식만으로는 읽지 않는다"],
    ];
    for (const [who, mark, now, want, why] of table) assert.equal(owner.talkOwnerVerdict({ owner: who, mark, account: now }), want, why);
  });

  await rule("1-나) 기기 사본은 지금 계정으로 열어야만 읽힌다 — A 가 남긴 사업 전 대화는 B 에게 읽히지 않고 그 자리에서 지워진다", async () => {
    const talk = await import("../lib/talk/storage") as unknown as { openTalkDevice?: (account: string | null) => { owner: string; read(planId: string | null): Array<{ id: string }>; write(planId: string | null, messages: unknown[]): void; forget(planId: string | null): void; lastPlan(): string | null; rememberPlan(planId: string | null): void; threads(): Array<{ planId: string | null; messages: Array<{ id: string }> }> } | null };
    assert.ok(talk.openTalkDevice, "주인 확인을 거치는 읽기 길(lib/talk/storage.ts openTalkDevice)이 없다");
    local.clear();
    assert.equal(talk.openTalkDevice(null), null, "서버 확인이 없으면(계정 모름) 기기 사본을 열 수 없다 — 읽지도 쓰지도 못한다");
    local.setItem(MARK, A);
    const mine = talk.openTalkDevice(A)!;
    mine.write(null, [said("a1", "A 만 아는 사업 전 대화")]); mine.write("plan-a", [said("a2", "A 의 사업 대화")]); mine.rememberPlan("plan-a");
    const copy = JSON.parse(local.getItem(`${TALK}new`)!);
    assert.equal(copy.owner, A, "기기 사본에 주인(계정 구분값)이 적힌다");
    assert.equal(JSON.parse(local.getItem(`${TALK}last`)!).owner, A, "마지막으로 이야기한 사업에도 주인이 적힌다");
    assert.deepEqual(talk.openTalkDevice(A)!.read(null).map((message) => message.id), ["a1"], "같은 계정은 다시 열어도 그대로 읽는다(혼자 쓰는 기기는 달라지지 않는다)");
    assert.equal(talk.openTalkDevice(A)!.lastPlan(), "plan-a");

    // 로그아웃 없이 B 로 바뀐 기기 — 서버 확인(B)이 기기 표식(A)을 고치기 전
    const other = talk.openTalkDevice(B)!;
    assert.deepEqual(other.read(null), [], "A 의 사업 전 대화가 B 에게 읽힌다");
    assert.equal(local.getItem(`${TALK}new`), null, "주인이 다른 사본은 그 자리에서 지운다");
    assert.deepEqual(other.read("plan-a"), [], "A 의 사업 대화가 B 에게 읽힌다");
    assert.equal(other.lastPlan(), null, "A 가 마지막으로 이야기한 사업이 B 에게 넘어간다");
    assert.equal(local.getItem(`${TALK}last`), null);

    // B 가 쓴 것은 B 것으로 남고, A 가 돌아와도 B 것은 읽히지 않는다
    other.write(null, [said("b1", "B 의 대화")]);
    assert.equal(JSON.parse(local.getItem(`${TALK}new`)!).owner, B);
    assert.deepEqual(other.threads().map((thread) => [thread.planId, thread.messages.map((message) => message.id)]), [[null, ["b1"]]], "이 기기의 대화 목록(통화 줄 · 결과 알림이 읽는다)에는 지금 계정 것만");
    assert.deepEqual(talk.openTalkDevice(A)!.read(null), [], "B 의 대화가 A 에게 읽힌다");
  });

  await rule("1-다) 주인 모를 옛 사본(고치기 전에 남은 것) — 기기 표식이 지금 계정일 때만 이어받고, 아니면 지운다", async () => {
    const talk = await import("../lib/talk/storage") as unknown as { openTalkDevice?: (account: string | null) => { read(planId: string | null): Array<{ id: string }>; write(planId: string | null, messages: unknown[]): void; lastPlan(): string | null } | null };
    assert.ok(talk.openTalkDevice, "openTalkDevice 가 없다");
    const open = talk.openTalkDevice;
    const old = JSON.stringify([said("o1", "주인 표시 없이 남은 옛 대화")]);
    // 같은 계정이 계속 쓰던 기기
    local.clear(); local.setItem(MARK, B); local.setItem(`${TALK}new`, old); local.setItem(`${TALK}last`, "plan-b");
    const same = open(B)!;
    assert.deepEqual(same.read(null).map((message) => message.id), ["o1"], "쓰던 계정의 옛 사본은 이어받는다");
    assert.equal(same.lastPlan(), "plan-b");
    same.write(null, [said("o1", "주인 표시 없이 남은 옛 대화"), said("o2", "이어서 한 말")]);
    assert.equal(JSON.parse(local.getItem(`${TALK}new`)!).owner, B, "이어받은 사본은 다음에 적을 때 주인을 적는다");
    // 기기 표식이 다른 계정 · 없음(고치기 전 로그아웃은 표식만 지우고 대화는 남겼다)
    for (const mark of [A, null]) {
      local.clear(); if (mark) local.setItem(MARK, mark); local.setItem(`${TALK}new`, old); local.setItem(`${TALK}last`, "plan-x");
      const next = open(B)!;
      assert.deepEqual(next.read(null), [], `기기 표식 ${mark ?? "없음"}: 주인 모를 옛 사본이 B 에게 읽힌다`);
      assert.equal(local.getItem(`${TALK}new`), null, "이어받지 않은 옛 사본은 지운다(뒤에 표식이 바뀌어도 되살아나지 않게)");
      assert.equal(next.lastPlan(), null);
    }
  });

  await rule("1-라) 올리기 — 확인된 계정이 없으면 서버로 올리지 않고, 올릴 때는 주인을 함께 보내 서버가 지금 계정과 다르면 거절한다", async () => {
    const sync = await import("../lib/talk/history-sync") as unknown as { pushServerTalk(planId: string | null, body: { messages?: unknown[] }): void; talkUploadsAs?: (account: string | null) => void };
    const owner = await import("../lib/talk/device-owner").catch(() => null) as { talkUploadRefused?: (sent: unknown, account: string) => boolean } | null;
    assert.ok(sync.talkUploadsAs, "올리는 대화의 주인을 정하는 길(lib/talk/history-sync.ts talkUploadsAs)이 없다 — 누구 것인지 모르고 올린다");
    const posts = () => fetched.filter((call) => call.url.includes("/api/talk/history") && call.method === "POST");
    fetched.length = 0;
    sync.talkUploadsAs(null);
    sync.pushServerTalk(null, { messages: [said("a1", "A 만 아는 사업 전 대화")] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(posts().length, 0, "서버 확인을 못 받았는데 기기 대화를 올렸다");
    sync.talkUploadsAs(B);
    sync.pushServerTalk(null, { messages: [said("b1", "B 의 대화")] });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.equal(posts().length, 1);
    assert.equal(posts()[0].body?.owner, B, "올리는 몸통에 주인이 없다 — 서버가 계정이 바뀐 화면의 올리기를 가려낼 수 없다");
    assert.ok(owner?.talkUploadRefused, "서버 쪽 판정(talkUploadRefused)이 없다");
    assert.equal(owner.talkUploadRefused(A, B), true, "주인이 지금 계정과 다르면 거절");
    assert.equal(owner.talkUploadRefused(B, B), false);
    assert.equal(owner.talkUploadRefused(undefined, B), false, "주인을 안 보낸 옛 화면의 올리기는 그대로 받는다(계정은 늘 로그인에서 정한다)");
    const route = read("app/api/talk/history/route.ts");
    assert.match(route, /talkUploadRefused\(body\.owner, planOwnerKey\(checked\.ownerHash\)\)/, "서버 기록 올리기(POST /api/talk/history)가 주인을 견주지 않는다");
    assert.ok(route.indexOf("talkUploadRefused(") < route.indexOf("history.upload("), "주인을 견주기 전에 올린다");
  });

  /* ───────── 규칙 2 — 경계에서 지움 ───────── */
  const seedTalk = (owner: string | null) => {
    const copy = (messages: unknown[]) => (owner ? JSON.stringify({ v: 1, owner, messages }) : JSON.stringify(messages));
    local.setItem(`${TALK}new`, copy([said("a1", "A 만 아는 사업 전 대화")]));
    local.setItem(`${TALK}plan-a`, copy([said("a2", "A 의 사업 대화")]));
    local.setItem(`${TALK}plan-a:hidden-backup`, copy([said("a0", "숨기기 전 보관본")]));
    local.setItem(`${TALK}last`, owner ? JSON.stringify({ v: 1, owner, planId: "plan-a" }) : "plan-a");
  };
  const store = await import("../lib/plan-builder/plan-store");
  const reset = async (first: string | null, linking = false) => {
    store.clearLocalState(); local.clear(); session.clear();
    server = account(first, linking); await store.hydrateFromServer(false);
  };

  await rule("2-가) 로그아웃(clearLocalState) 뒤 oneulstart.talk.* 가 하나도 남지 않는다 — 마지막 사업(oneulstart.talk.last) · 보관본 포함", async () => {
    for (const owner of [A, null]) {
      await reset(A); seedTalk(owner);
      store.clearLocalState();
      assert.deepEqual(talkKeys(), [], `로그아웃 뒤에도 기기에 대화가 남았다(${owner ? "주인 적힌 사본" : "옛 사본"})`);
    }
  });

  for (const linking of [false, true]) {
    const mode = linking ? "계정 연결 켬(운영)" : "계정 연결 끔(미리보기)";
    await rule(`2-나) 로그아웃 없이 다른 계정으로 바뀌면 앞 계정의 대화가 남지 않는다 — ${mode}`, async () => {
      for (const owner of [A, null]) {
        await reset(A, linking); seedTalk(owner);
        // 새 계정의 대화 화면이 서버 확인보다 먼저 적은 사본(주인 B)
        local.setItem(`${TALK}plan-b`, JSON.stringify({ v: 1, owner: B, messages: [said("b1", "B 의 대화")] }));
        server = account(B, linking); await store.hydrateFromServer(false);
        // 계정 연결을 켠 곳(운영): 새 계정이 적은 사본은 남긴다. 끈 곳: 기기 저장본을 통째로 비우고 화면을 새로 불러온다(앞에서부터 그랬다 — clearLocalState · PlanShell) — 새 계정 것은 서버 기록에서 다시 받는다
        assert.deepEqual(talkKeys(), linking ? [`${TALK}plan-b`] : [], `계정이 바뀐 뒤에도 A 의 대화가 기기에 남았다(${owner ? "주인 적힌 사본" : "옛 사본"})`);
        assert.equal(local.getItem(MARK), B);
      }
    });
    await rule(`2-다) 로그인이 풀리면(세션 만료) 그 계정의 대화가 남지 않는다 — ${mode}`, async () => {
      await reset(A, linking); seedTalk(A);
      server = account(null, linking); await store.hydrateFromServer(false);
      assert.deepEqual(talkKeys(), [], "로그인이 풀린 뒤에도 기기에 대화가 남았다");
    });
    await rule(`2-라) 표식 없는 기기에 처음 로그인 — 남의 사본 · 주인 모를 옛 사본은 지우고 지금 계정 것만 남긴다 — ${mode}`, async () => {
      await reset(null, linking);
      seedTalk(null); // 고치기 전 로그아웃이 남긴 것(표식은 지워지고 대화만 남았다)
      local.setItem(`${TALK}plan-c`, JSON.stringify({ v: 1, owner: A, messages: [said("c1", "A 의 다른 대화")] }));
      local.setItem(`${TALK}plan-b`, JSON.stringify({ v: 1, owner: B, messages: [said("b1", "B 의 대화")] }));
      server = account(B, linking); await store.hydrateFromServer(false);
      assert.deepEqual(talkKeys(), [`${TALK}plan-b`], "처음 로그인한 계정에게 남의 대화 · 주인 모를 대화 · 그 계정의 마지막 사업이 남았다");
      // 지금 계정이 적은 대화 · 마지막 사업은 남긴다(대화 화면이 서버 확인보다 먼저 적었을 수 있다)
      await reset(null, linking);
      local.setItem(`${TALK}plan-b`, JSON.stringify({ v: 1, owner: B, messages: [said("b1", "B 의 대화")] })); local.setItem(`${TALK}last`, JSON.stringify({ v: 1, owner: B, planId: "plan-b" }));
      server = account(B, linking); await store.hydrateFromServer(false);
      assert.deepEqual(talkKeys(), [`${TALK}last`, `${TALK}plan-b`], "지금 계정이 방금 적은 대화 · 마지막 사업을 지웠다");
    });
    await rule(`2-마) 같은 계정이 계속 쓰면 아무것도 지우지 않는다(혼자 쓰는 기기) — ${mode}`, async () => {
      await reset(A, linking); seedTalk(A);
      const before = talkKeys();
      await store.hydrateFromServer(false); await store.hydrateFromServer(false);
      assert.deepEqual(talkKeys(), before, "같은 계정인데 기기 대화를 지웠다");
    });
  }

  await rule("2-바) 비회원 → 첫 로그인으로 넘기는 것은 그대로 — 첫 화면에서 쓴 말 · 돌아갈 곳 · 쓰던 대화 입력", async () => {
    await reset(null);
    session.setItem("oneul-landing-idea", JSON.stringify({ idea: "동네 책방" })); session.setItem("oneul:guest-next", "/plan/talk"); session.setItem("coach-input:new", "쓰던 말");
    server = account(A); await store.hydrateFromServer(false);
    assert.ok(session.getItem("oneul-landing-idea") && session.getItem("oneul:guest-next"), "비회원이 남긴 넘김 값이 첫 로그인에서 지워졌다");
    assert.equal(session.getItem("coach-input:new"), "쓰던 말", "비회원이 쓰던 대화 입력이 첫 로그인에서 지워졌다(계정 연결 끔)");
  });

  /* ───────── 규칙 1 의 나머지 — 화면이 서버에 묻는 계정 ───────── */
  await rule("1-마) 서버에 묻는 계정(confirmedAccount)은 기기 표식이 아니라 서버의 이번 답 — 답하지 못하면 null(기기 사본을 열지도 지우지도 않는다) · 오가는 확인이 있으면 두 번 묻지 않는다", async () => {
    const ask = (store as unknown as { confirmedAccount?: () => Promise<string | null> }).confirmedAccount;
    assert.ok(ask, "서버가 확인해 준 계정을 묻는 길(lib/plan-builder/plan-store.ts confirmedAccount)이 없다 — 화면이 기기 표식만 보고 기기 대화를 연다");
    const asks = () => fetched.filter((call) => call.url.includes("/api/plan/state") && call.method === "GET").length;
    /** 새로 연 화면(문서) — 아직 서버 확인이 없고, 기기에는 표식 A 와 A 의 대화가 남아 있다 */
    const fresh = async () => { await reset(A); store.clearLocalState(); local.setItem(MARK, A); seedTalk(A); fetched.length = 0; };
    try {
      for (const linking of [false, true]) {
        // 기기 표식은 A, 서버의 이번 답은 B
        await fresh(); server = account(B, linking);
        assert.equal(await ask(), B, "기기 표식(A)이 아니라 서버가 이번에 답한 계정(B)이어야 한다");
        assert.equal(asks(), 1, "서버에 한 번 묻는다");
        assert.deepEqual(talkKeys(), [], "계정을 알려 줄 때는 앞 계정(A)이 남긴 대화가 이미 지워져 있어야 한다");
        assert.equal(await ask(), B); assert.equal(asks(), 1, "이 화면에서 이미 확인했으면 다시 묻지 않는다");
        // 로그인하지 않은 사람
        await fresh(); server = account(null, linking);
        assert.equal(await ask(), null, "로그인하지 않았는데 계정을 돌려줬다");
      }
      // 서버가 답하지 못함 — 기기 표식(A)을 믿지 않는다. 아무것도 지우지 않는다(다음에 확인되면 그때 가린다)
      await fresh(); server = account(B); stateStatus = 500;
      const before = talkKeys();
      assert.equal(await ask(), null, "서버가 답하지 못했는데 계정을 돌려줬다(기기 표식만으로는 기기 대화를 열지 않는다)");
      assert.equal(asks(), 1, "답이 없으면 다시 묻지 않는다");
      assert.deepEqual(talkKeys(), before, "서버 확인을 못 받았는데 기기 대화를 지웠다");
      stateStatus = 200;
      // 이미 오가는 확인이 있으면 그것을 기다린다(확인을 두 번 묻거나 남의 확인을 밀어내지 않는다)
      await fresh(); server = account(A);
      const going = store.hydrateFromServer(false), asked = ask();
      assert.equal(await asked, A); await going;
      assert.equal(asks(), 1, "오가는 확인이 있는데 한 번 더 물었다");
      assert.deepEqual(talkKeys().length, before.length, "같은 계정인데 기기 대화를 지웠다");
    } finally { stateStatus = 200; }
  });

  /* ───────── 규칙 3 — 빠져나갈 길 없음(소스) ───────── */
  const sources = (dir: string, out: string[] = []): string[] => { for (const name of readdirSync(join(ROOT, dir))) { const path = `${dir}/${name}`; if (statSync(join(ROOT, path)).isDirectory()) sources(path, out); else if (/\.(ts|tsx)$/.test(name)) out.push(path); } return out; };
  const files = ["app", "lib", "components"].flatMap((dir) => sources(dir));

  await rule("3-가) 기기 대화 열쇠(oneulstart.talk.*)를 읽고 쓰는 곳은 저장소 모듈 하나 — 화면이 저장소를 직접 만지지 않는다", () => {
    const outside = scanStorageSites(ROOT).filter((site) => site.store !== "session" && site.file !== "lib/talk/storage.ts" && (site.keys ?? []).some((found) => found.key.startsWith(TALK)));
    assert.deepEqual(outside.map((site) => `${site.file}:${site.line} ${site.call}(${site.expr})`), [], "저장소 모듈(lib/talk/storage.ts) 밖에서 기기 대화 열쇠를 직접 읽고 쓴다");
    const named = files.filter((file) => file !== "lib/talk/storage.ts" && /talkKey\(/.test(read(file)));
    assert.deepEqual(named, [], "talkKey 는 저장소 모듈 안에서만 부른다");
  });

  await rule("3-나) 저장소 모듈은 주인 확인 없는 읽기 · 쓰기를 내보내지 않는다 — 여는 길은 openTalkDevice(계정) 하나", () => {
    const storageSource = read("lib/talk/storage.ts");
    const open = [...storageSource.matchAll(/export (?:const|function) (readTalk|writeTalk|forgetTalk|lastTalkPlan|clearNewTalk)\b/g)].map((match) => match[1]);
    assert.deepEqual(open, [], "주인 확인 없이 기기 대화를 읽고 쓰는 함수를 내보낸다");
    assert.match(storageSource, /export function openTalkDevice\(account: string \| null\)/, "openTalkDevice(account) 가 없다");
    assert.match(storageSource, /talkOwnerVerdict\(/, "읽을 때 주인 판정을 거치지 않는다");
    const users = files.filter((file) => /\b(readTalk|writeTalk|lastTalkPlan|clearNewTalk|forgetTalk)\(/.test(read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1")));
    assert.deepEqual(users, [], "주인 확인 없는 옛 읽기 · 쓰기를 아직 부른다");
  });

  await rule("3-다) 기기 사본을 여는 계정은 서버가 확인해 준 것뿐 — 대화 화면 · 통화 방은 서버 화면이 넘긴 값, 다른 화면은 서버에 물은 값", () => {
    const calls = files.flatMap((file) => [...read(file).matchAll(/openTalkDevice\(([^)]*)\)/g)].filter(() => file !== "lib/talk/storage.ts").map((match) => `${file} ${match[1]}`)).sort();
    assert.deepEqual(calls, ["app/plan/talk/DrawerCalls.tsx account", "app/plan/talk/Talk.tsx account", "app/plan/talk/TalkAwayNotice.tsx account", "app/plan/talk/call/CallRoomScreen.tsx account"], "기기 대화를 여는 곳이 바뀌었다 — 새 자리는 서버가 확인해 준 계정을 받는지 보고 이 목록에 더한다");
    assert.match(read("app/plan/talk/page.tsx"), /<Talk [^\n]*account=\{planOwnerKey\(gate\.identity\.ownerHash\)\}/, "대화 화면이 서버가 확인한 계정을 받지 않는다");
    assert.match(read("app/plan/talk/call/page.tsx"), /<CallRoomScreen account=\{planOwnerKey\(gate\.identity\.ownerHash\)\} \/>/, "통화 방이 서버가 확인한 계정을 받지 않는다");
    assert.match(read("app/plan/talk/Talk.tsx"), /function Conversation\(\{[^)]*\baccount\b[^)]*\}: \{[^)]*account: string \| null/, "대화 화면(Conversation)이 계정을 인자로 받지 않는다");
    for (const file of ["app/plan/talk/DrawerCalls.tsx", "app/plan/talk/TalkAwayNotice.tsx"]) assert.match(read(file), /confirmedAccount\(\)\.then\(\(account\) => \{[\s\S]{0,200}openTalkDevice\(account\)/, `${file}: 서버에 계정을 물은 뒤에 기기 대화를 열지 않는다`);
    const planStore = read("lib/plan-builder/plan-store.ts");
    assert.match(planStore, /export async function confirmedAccount\(\): Promise<string \| null>/, "서버가 확인해 준 계정을 묻는 길(confirmedAccount)이 없다");
  });

  await rule("3-라) 서버 대화 기록으로 올리는 길은 하나 — 주인이 정해지지 않으면 올리지 않는다", () => {
    const posters = files.filter((file) => !file.startsWith("app/api/") && /fetch\(\s*[`"']\/api\/talk\/history/.test(read(file)));
    assert.deepEqual(posters, ["lib/talk/history-sync.ts"], "서버 대화 기록을 부르는 곳은 lib/talk/history-sync.ts 하나");
    const sync = read("lib/talk/history-sync.ts");
    assert.match(sync, /export function pushServerTalk\([^)]*\) \{\s*if \(off \|\| !owner \|\|/, "pushServerTalk 가 주인 없이도 올린다");
    assert.match(read("app/plan/talk/Talk.tsx"), /talkUploadsAs\(/, "대화 화면이 올리는 주인을 정하지 않는다");
  });

  await rule("3-마) 서버가 확인해 준 계정 값은 /api/plan/state 가 주는 값과 같다(planOwnerKey 한 곳)", () => {
    assert.match(read("app/api/plan/state/route.ts"), /accountKey: planOwnerKey\(identity\.hash\)/);
    // 대화 문의 계정 값(ownerHash)과 /api/plan/state 의 계정 값(identity.hash)은 로그인 계정에서 같은 식으로 나온다
    assert.match(read("lib/agent/remote/server.ts"), /ownerHash: hashIdentityToken\(userProjectToken\(user\.id\)\)/, "대화 문이 쓰는 계정 값이 로그인 계정에서 오지 않는다");
    assert.match(read("lib/api-auth.ts"), /const token = userProjectToken\(user\.id\);\s*return \{ token, hash: hashIdentityToken\(token\)/, "/api/plan/state 가 쓰는 계정 값이 로그인 계정에서 오지 않는다");
    for (const page of ["app/plan/talk/page.tsx", "app/plan/talk/call/page.tsx"]) assert.match(read(page), /import \{ planOwnerKey \} from "[./]+\/lib\/plan-builder\/account-linking";/, `${page}: 화면이 넘기는 계정 값이 /api/plan/state 와 같은 함수에서 나오지 않는다`);
    assert.equal(JSON.parse(read("lib/client/device-keys.json") || "{}").accountMark, MARK, "열쇠 표의 기기 계정 표식 이름이 다르다");
    assert.match(read("lib/talk/storage.ts"), /storage\.getItem\(DEVICE_ACCOUNT_MARK\)/, "기기 대화를 열 때 기기 계정 표식을 읽지 않는다");
    assert.match(read("lib/plan-builder/plan-store.ts"), new RegExp(`const ACCOUNT_KEY = "${MARK}";`), "plan-store 의 기기 계정 표식 열쇠가 다르다");
  });

  console.log(failures.length ? `\n규칙 ${failures.length}개가 틀렸다:\n- ${failures.join("\n- ")}` : JSON.stringify({ deviceTalkOwner: "ok" }));
  try { store.clearLocalState(); } catch { /* 끝 */ }
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exit(1); });
