/**
 * 규칙 시험 — 이 기기에 남긴 계정의 것은, 그 계정이 아닌 사람에게 보이지도 그 사람의 서버 기록으로 올라가지도 않는다.
 * (2026-12-23 미리보기에서 확인: 계정 A 의 사업 전 대화 oneulstart.talk.new 가 같은 브라우저의 계정 B 대화 화면에 보이고 B 의 서버 기록으로 올라갔다)
 *   규칙 1 주인 판정    기기 대화 사본에는 주인(서버가 준 계정 구분값)이 적히고, 서버가 이번에 확인해 준 지금 계정과 같을 때만 읽힌다.
 *                       주인이 다르면 버리고, 주인 모를 옛 사본은 기기 계정 표식이 지금 계정일 때만 이어받고, 확인이 없으면 읽지도 쓰지도 올리지도 않는다.
 *   규칙 2 경계에서 지움 로그아웃(clearLocalState) · 계정 바뀜 뒤에는 oneulstart.talk.* 가 하나도 남지 않는다(oneulstart.talk.last 포함).
 *   규칙 3 빠져나갈 길 없음 저장소 모듈 밖에서 기기 대화를 주인 확인 없이 읽어 보이거나 올리는 길이 없다(소스를 본다).
 *   규칙 6 옛 화면의 쓰기 대화 화면이 화면에 있던 대화 내용을 서버로 싣거나 계정의 대화 기록을 지우는 요청은, 그 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 함께 싣는다.
 *                       서버는 그 주인이 지금 로그인한 계정과 다르면 받지 않는다(409 TALK_OWNER_CHANGED). 주인을 안 실은 요청은 그대로 받는다(옛 화면 코드 · 배포 중 옛 묶음).
 *                       (PR 976 대조: 계정 A 로 그린 화면이 로그인이 B 로 바뀐 뒤 POST /api/talk 에 A 의 지난 말을 history 로 싣고, DELETE /api/talk/history 로 B 의 서버 기록을 비울 수 있었다)
 *                       서버 칸은 실제 route 함수를 합성 로그인 · 가짜 AI · 메모리 저장으로 부른다. 화면 칸은 보내는 자리를 소스에서 스스로 찾는다(scripts/talk-write-scan.ts).
 *   규칙 7 되풀이 없음  화면이 스스로 새로 불러올 때(계정이 바뀜 · 다른 탭의 소식 · 서버가 이 화면의 주인이 바뀌었다고 답함)는, 그 화면이 이미 한 '한 번 하는 지시'를 되풀이하지 않는다.
 *                       (2026-12-23 미리보기: 계정 A 의 화면이 새 대화 ?new=1 로 열려 있다가 로그인이 B 로 바뀌어 스스로 새로 불러오자, 새 화면이 그 지시를 B 의 이름으로 다시 해
 *                        B 가 전에 해 둔 사업 전 대화가 서버에서 지워졌다 — 주인 확인(규칙 6)은 지난다: 그 요청은 B 의 화면이 보낸 것이다)
 *                       이미 한 지시는 새로 불러오기 전에 주소에서 빠지고(비우지 않고 그 대화를 여는 주소로), 아직 하지 않은 지시는 그대로 남는다(새로 불러온 화면이 처음으로 한다).
 *   규칙 8 먼저 읽는 것  대화 화면 묶음(app/plan/talk · lib/talk)이 기기에서 읽는 계정의 것(열쇠 표 class: account)은, 값에 적힌 주인이 그 화면의 계정과 같을 때만 쓴다.
 *                       계정 경계에서 지우기(규칙 2 · 열쇠 표)는 서버가 계정을 확인해 준 뒤에야 돌고, 대화 화면은 그보다 먼저 열린다 — 지우기만 믿으면 그 사이에 읽힌다.
 *                       (2026-12-23 PR 972 병합 직전: 띠의 링크로 나가며 이 탭에 맡겨 둔 입력칸 글 coach-input:talk-keep 에 주인이 없어, 로그아웃 없이 로그인이 바뀐 탭에서
 *                        새 계정의 사업 전 대화 입력칸에 앞 계정이 쓰던 글이 들어갈 수 있었다 — 사업 전 대화는 열자마자 준비되고, 서버 확인은 그 뒤에 온다)
 *                       읽는 자리는 소스에서 스스로 찾는다(scripts/device-keys-scan.ts). 새 자리는 주인을 어떻게 보는지 적어야 지난다. 번호 · 수 · 시각뿐인 값은 그렇다고 적고, 적는 값을 시험이 본다.
 * 화면 규칙(규칙 4)은 scripts/ui-rules.d/device-talk-owner.mjs · 옛 화면(규칙 6 · 7)은 scripts/ui-rules.d/talk-stale-screen.mjs · 열쇠 표(규칙 5)는 scripts/rule-device-keys.test.ts. (실제 DB · AI 호출 없음)
 */
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import Module from "node:module";
import { join } from "node:path";
import { scanStorageSites } from "./device-keys-scan";
import { isTalkHistoryUrl, isTalkTurnUrl, isTalkUrl, isWrite, scanScreenSends, scanSends, type SendSite } from "./talk-write-scan";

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

/** 화면과 서버의 약속(규칙 6) — 주인을 싣는 머리줄 이름 · 거절 코드 · 손님이 읽는 거절 글. 여기 글자는 일부러 따로 적는다: 바뀌면 배포 중 옛 화면 묶음과 새 서버가 어긋난다 */
const OWNER_HEADER = "x-talk-owner", OWNER_CHANGED = "TALK_OWNER_CHANGED", OWNER_CHANGED_LINE = "로그인 계정이 바뀌었어요. 화면을 새로 고쳐 주세요.";
/** export async function <METHOD>( 한 덩어리 — 다음 export 앞까지 */
const handlerOf = (source: string, method: string) => { const from = source.indexOf(`export async function ${method}(`); if (from < 0) return ""; const next = source.indexOf("\nexport ", from + 1); return source.slice(from, next < 0 ? undefined : next); };

/*
 * 규칙 6 의 서버 칸 — 실제 route 함수(app/api/…/route.ts)를 부른다. scripts/customer-journey-sim.test.ts 와 같은 방식:
 * 운영 설정(wrangler.jsonc vars — 비밀값은 이름만 · 가짜 값) + 합성 로그인(syn_uid) + 가짜 AI(scripts/synthetic-e2e/fake-anthropic.mjs) + 메모리 저장. 실제 AI 0 · 운영 DB 0.
 * 가짜 기기(window · localStorage)를 깔기 전에 돈다 — 서버 코드가 브라우저인 줄 알지 않게.
 */
async function serverRules() {
  const vars = (JSON.parse(read("wrangler.jsonc").replace(/^\s*\/\/.*$/gm, "")) as { vars: Record<string, string> }).vars;
  Object.assign(process.env, vars, { TALK_ENABLED: "1", ANTHROPIC_API_KEY: "sk-ant-sim-fake", AUTH_PROJECT_SECRET: "synthetic-preview-only-secret", SYNTHETIC_AUTH: "1", PERSISTENCE_MODE: "demo-memory", APP_ENV: "prelaunch", NODE_ENV: "test", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", SYNTHETIC_TALK_DELAY_MS: "0" });
  // 합성 로그인 쿠키(next/headers 흉내)
  let jar: Record<string, string> = {};
  const loader = Module as unknown as { _load: (name: string, parent: unknown, isMain: boolean) => unknown };
  const originalLoad = loader._load;
  loader._load = function (this: unknown, name, parent, isMain) {
    if (name === "next/headers") return {
      cookies: async () => ({ get: (key: string) => (key in jar ? { name: key, value: jar[key] } : undefined), getAll: () => Object.entries(jar).map(([key, value]) => ({ name: key, value })), has: (key: string) => key in jar, set() {}, delete() {} }),
      headers: async () => new Headers({ host: "oneulstart.com" }),
    };
    return originalLoad.call(this, name, parent, isMain);
  };
  const realFetch = globalThis.fetch;
  try {
    await import("./synthetic-e2e/fake-anthropic.mjs" as string);
    // AI 를 부른 횟수 — 가짜 AI 앞에서 센다
    let aiCalls = 0;
    const fake = globalThis.fetch;
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      if (url.includes("api.anthropic.com")) aiCalls++;
      return fake(input, init);
    }) as typeof fetch;
    const talk = await import("../app/api/talk/route");
    const history = await import("../app/api/talk/history/route");
    const offers = await import("../app/api/talk/offers/route");
    const { agentIdentity } = await import("../lib/agent/remote/server");
    const { planOwnerKey } = await import("../lib/plan-builder/account-linking");
    const { talkHistoryServer } = await import("../lib/talk/history-server");
    const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
    /** 그 계정의 사업 번호 — 대화 길이 사업을 만들고 읽는 저장소(lib/talk/server.ts talkStore)와 같은 곳에서 읽는다 */
    const businesses = async (ownerHash: string) => (await loadPlanState(ownerHash)).plans.map((plan) => plan.id);
    /** 합성 계정 하나로 로그인 — 그 계정의 서버 구분값(ownerHash)과 화면이 받는 계정 값(planOwnerKey — /api/plan/state 의 accountKey 와 같은 값) */
    const login = async (uid: string) => { jar = { syn_uid: uid }; const identity = await agentIdentity(); assert.ok(identity, `${uid}: 합성 로그인이 되지 않는다`); return { uid, ownerHash: identity.ownerHash, account: planOwnerKey(identity.ownerHash) }; };
    let ip = 0;
    /** owner: 화면이 머리줄에 실어 보내는 주인(없으면 싣지 않는다 — 옛 화면 코드) */
    const req = (path: string, method: string, body?: unknown, owner?: string) => new Request(`https://oneulstart.com${path}`, { method, headers: { "content-type": "application/json", origin: "https://oneulstart.com", host: "oneulstart.com", "cf-connecting-ip": `10.8.${Math.floor(++ip / 250)}.${ip % 250}`, ...(owner ? { [OWNER_HEADER]: owner } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    const answer = async (res: Response | undefined | Promise<Response | undefined>) => { const got = await res; assert.ok(got, "라우트가 답을 돌려준다"); const text = await got.text(); let json: { error?: { code?: string; message?: string } } & Record<string, unknown> | null = null; try { json = JSON.parse(text); } catch { /* 흐르는 답(NDJSON) */ } return { status: got.status, text, json }; };
    const eventsOf = (text: string) => text.trim().split("\n").filter(Boolean).map((line) => JSON.parse(line) as Record<string, unknown> & { type: string });
    const refusedAsStale = (got: Awaited<ReturnType<typeof answer>>, what: string) => {
      assert.equal(got.status, 409, `${what}: 다른 주인을 실은 요청을 받았다(상태 ${got.status})`);
      assert.equal(got.json?.error?.code, OWNER_CHANGED, `${what}: 거절 코드`);
      assert.equal(got.json?.error?.message, OWNER_CHANGED_LINE, `${what}: 손님이 읽는 글은 쉬운 한 줄`);
    };
    const savedIds = async (ownerHash: string, planId: string | null) => ((await talkHistoryServer()!.read(ownerHash, planId))?.messages ?? []).map((message) => message.id);
    const MARKED = "표시-가나다-라마바";

    await rule("6-가) 서버 POST /api/talk — 다른 주인을 실은 요청은 409 이고 AI 를 부르지 않고 · 사업을 만들지 않고 · 기록에 적지 않는다. 주인을 안 실은 요청 · 지금 계정을 실은 요청은 그대로 받는다", async () => {
      const a = await login("syn-own-a1"), b = await login("syn-own-b1");
      assert.notEqual(a.account, b.account, "두 계정의 값이 같다 — 시험이 아무것도 보지 못한다");
      // 계정 A 로 그린 화면이 로그인이 B 로 바뀐 뒤 보내는 말: A 의 지난 말(표시가 든 말)을 history 로 싣는다
      const turn = (id: string) => ({ message: "동네에서 작은 꽃집을 하고 싶어요", clientMsgId: id, history: [{ role: "user", text: `A 만 아는 말 ${MARKED}` }, { role: "assistant", text: "네, 알겠어요." }] });
      const untouched = async (what: string) => {
        assert.equal(aiCalls, 0, `${what}: 거절한 요청으로 AI 를 불렀다`);
        assert.deepEqual(await businesses(b.ownerHash), [], `${what}: 거절한 요청으로 B 에게 사업이 생겼다`);
        assert.deepEqual(await savedIds(b.ownerHash, null), [], `${what}: 거절한 요청의 말이 B 의 서버 기록에 적혔다`);
      };
      aiCalls = 0;
      refusedAsStale(await answer(talk.POST(req("/api/talk", "POST", turn("own-1"), a.account))), "머리줄에 A");
      await untouched("머리줄에 A");
      refusedAsStale(await answer(talk.POST(req("/api/talk", "POST", { ...turn("own-2"), owner: a.account }))), "몸통에 A");
      await untouched("몸통에 A");
      // 견줌: 같은 말을 지금 계정(B)을 실어 보내면 지금처럼 받는다 — AI 를 부르고 사업이 생기고 기록에 적힌다(위 거절이 헛것이 아님을 본다)
      const mine = await answer(talk.POST(req("/api/talk", "POST", turn("own-3"), b.account)));
      assert.equal(mine.status, 200, `지금 계정을 실은 요청을 받지 않았다: ${mine.text.slice(0, 160)}`);
      const made = String(eventsOf(mine.text).find((event) => event.type === "plan")?.planId ?? "");
      assert.match(made, /^plan_/, "지금 계정의 말로는 사업이 만들어진다");
      assert.deepEqual(await businesses(b.ownerHash), [made], "지금 계정의 말로 만든 사업이 저장소에 있다(위 '사업이 생기지 않았다'가 같은 곳을 본다는 증거)");
      assert.ok(aiCalls > 0, "지금 계정의 말로는 AI 를 부른다");
      assert.ok((await savedIds(b.ownerHash, null)).concat(await savedIds(b.ownerHash, made)).includes("own-3"), "지금 계정의 말은 기록에 적힌다");
      // 주인을 안 실은 요청(옛 화면 코드 · 배포 중 옛 묶음)은 그대로 받는다
      const c = await login("syn-own-c1");
      const old = await answer(talk.POST(req("/api/talk", "POST", { message: "고마워요, 좋은 하루 보내요", clientMsgId: "own-4", history: [] })));
      assert.equal(old.status, 200, `주인을 안 실은 요청을 받지 않았다: ${old.text.slice(0, 160)}`);
      assert.ok((await savedIds(c.ownerHash, null)).includes("own-4"));
      // 구조 — 거절은 몸통의 내용을 쓰는 첫 자리보다 앞에 있다
      const post = handlerOf(read("app/api/talk/route.ts"), "POST");
      const at = post.indexOf("talkOwnerRefusal(");
      assert.ok(at > 0, "POST /api/talk 가 거절 함수(talkOwnerRefusal)를 지나지 않는다");
      for (const use of ["entryDecision(", "admitTalkTurn(", "talkTurnRecorder(", "startBusiness(", "runTalkTurn("]) assert.ok(post.indexOf(use) > at, `거절보다 앞에서 ${use} 를 부른다`);
    });

    await rule("6-나) 서버 DELETE /api/talk/history — 다른 주인을 실은 요청은 409 이고 지우지 않는다(사업 전 · 그 사업 · 전부). 주인을 안 실은 요청 · 지금 계정을 실은 요청은 지금처럼 받는다", async () => {
      const a = await login("syn-own-a2"), b = await login("syn-own-b2");
      const seedNew = async () => assert.equal((await answer(history.POST(req("/api/talk/history", "POST", { messages: [said("b-new", "B 의 사업 전 말")] })))).json?.saved, 1, "B 의 사업 전 말을 심지 못했다");
      const kept = async () => [await savedIds(b.ownerHash, null), await savedIds(b.ownerHash, "plan-own-b2")];
      await seedNew();
      assert.equal((await answer(history.POST(req("/api/talk/history", "POST", { planId: "plan-own-b2", messages: [said("b-plan", "B 의 사업 말")] })))).json?.saved, 1, "B 의 사업 말을 심지 못했다");
      for (const path of ["/api/talk/history", "/api/talk/history?planId=plan-own-b2", "/api/talk/history?all=1"]) {
        refusedAsStale(await answer(history.DELETE(req(path, "DELETE", undefined, a.account))), `DELETE ${path}`);
        assert.deepEqual(await kept(), [["b-new"], ["b-plan"]], `DELETE ${path}: 다른 주인을 실은 요청이 B 의 기록을 지웠다`);
      }
      // 주인을 안 실은 요청(옛 화면 코드)은 지금처럼: 사업 전 대화만 비운다
      const old = await answer(history.DELETE(req("/api/talk/history", "DELETE")));
      assert.equal(old.status, 200); assert.equal(old.json?.enabled, true);
      assert.deepEqual(await kept(), [[], ["b-plan"]], "주인을 안 실은 지우기는 지금처럼 사업 전 대화를 비운다");
      // 지금 계정을 실은 요청도 지금처럼: 전부
      await seedNew();
      assert.deepEqual(await kept(), [["b-new"], ["b-plan"]]);
      const mine = await answer(history.DELETE(req("/api/talk/history?all=1", "DELETE", undefined, b.account)));
      assert.equal(mine.status, 200); assert.equal(mine.json?.enabled, true);
      assert.deepEqual(await kept(), [[], []], "지금 계정을 실은 지우기는 지금처럼 전부 비운다");
      const remove = handlerOf(read("app/api/talk/history/route.ts"), "DELETE");
      assert.ok(remove.indexOf("talkOwnerRefusal(") > 0 && remove.indexOf("talkOwnerRefusal(") < remove.indexOf("history.clear"), "지우기 전에 거절 함수를 지나지 않는다");
    });

    await rule("6-다) 서버 POST /api/talk/history — 다른 주인을 실은 올리기 · 읽은 위치 · 되돌리기는 머리줄 · 몸통 어느 쪽에 실었든 409 이고 아무것도 바꾸지 않는다", async () => {
      const a = await login("syn-own-a3"), b = await login("syn-own-b3");
      assert.equal((await answer(history.POST(req("/api/talk/history", "POST", { messages: [said("b-1", "B 의 말"), said("b-2", "B 의 다음 말")] }, b.account)))).json?.saved, 2, "지금 계정을 실은 올리기는 그대로 받는다");
      for (const [what, body, owner] of [
        ["머리줄 · 올리기", { messages: [said("a-1", `A 의 말 ${MARKED}`)] }, a.account],
        ["몸통 · 올리기", { messages: [said("a-2", `A 의 말 ${MARKED}`)], owner: a.account }, undefined],
        ["머리줄 · 되돌리기", { rewind: "b-2" }, a.account],
        ["머리줄 · 읽은 위치", { read: 2 }, a.account],
      ] as const) {
        refusedAsStale(await answer(history.POST(req("/api/talk/history", "POST", body, owner))), what);
        assert.deepEqual(await savedIds(b.ownerHash, null), ["b-1", "b-2"], `${what}: 다른 주인을 실은 요청이 B 의 기록을 바꿨다`);
      }
      assert.equal((await talkHistoryServer()!.read(b.ownerHash, null))?.readSeq ?? 0, 0, "다른 주인을 실은 요청이 B 의 읽은 위치를 바꿨다");
      assert.equal((await answer(history.POST(req("/api/talk/history", "POST", { messages: [said("b-3", "주인을 안 실은 올리기")] })))).json?.saved, 1, "주인을 안 실은 올리기는 그대로 받는다");
    });

    await rule("6-라) 서버 — 거절은 한 함수(응답까지 만드는 한 곳)를 같이 쓴다 · 내 설정의 다른 지우기(지난 제안)도 같은 문을 지난다", async () => {
      const a = await login("syn-own-a4");
      await login("syn-own-b4");
      refusedAsStale(await answer(offers.DELETE(req("/api/talk/offers", "DELETE", undefined, a.account))), "DELETE /api/talk/offers");
      assert.equal((await answer(offers.DELETE(req("/api/talk/offers", "DELETE")))).status, 200, "주인을 안 실은 지우기는 지금처럼 받는다");
      // 시험 저장소에는 제안 표가 없어 '지우지 않았다'를 값으로 볼 수 없다 — 거절이 표를 여는 자리(getServerSupabase)보다 앞인 것을 본다
      const drop = handlerOf(read("app/api/talk/offers/route.ts"), "DELETE");
      assert.ok(drop.indexOf("talkOwnerRefusal(") > 0 && drop.indexOf("talkOwnerRefusal(") < drop.indexOf("getServerSupabase("), "지난 제안 지우기: 표를 열기 전에 거절 함수를 지나지 않는다");
      // 거절 함수 — 다른 주인이면 응답을, 아니면 null 을 돌려준다(머리줄 · 몸통 어느 쪽이든)
      const refusal = await import("../lib/talk/owner-refusal").catch(() => null) as { talkOwnerRefusal?: (request: Request, ownerHash: string, body?: unknown) => Response | null } | null;
      assert.ok(refusal?.talkOwnerRefusal, "거절 함수(lib/talk/owner-refusal.ts talkOwnerRefusal)가 없다");
      const me = await login("syn-own-b4"), ask = (owner?: string) => req("/api/talk", "POST", {}, owner);
      assert.equal(refusal.talkOwnerRefusal(ask(), me.ownerHash), null, "주인을 안 실은 요청");
      assert.equal(refusal.talkOwnerRefusal(ask(me.account), me.ownerHash, { owner: me.account }), null, "지금 계정을 실은 요청");
      assert.equal(refusal.talkOwnerRefusal(ask(), me.ownerHash, null), null); assert.equal(refusal.talkOwnerRefusal(ask(), me.ownerHash, [a.account]), null, "몸통이 객체가 아니면 주인을 실은 것이 아니다");
      for (const stale of [refusal.talkOwnerRefusal(ask(a.account), me.ownerHash), refusal.talkOwnerRefusal(ask(), me.ownerHash, { owner: a.account }), refusal.talkOwnerRefusal(ask(me.account), me.ownerHash, { owner: a.account })]) {
        assert.ok(stale, "다른 주인을 실은 요청을 거절하지 않는다");
        refusedAsStale(await answer(stale), "거절 함수");
        assert.match(stale.headers.get("cache-control") ?? "", /no-store/, "거절 답은 저장하지 않는다");
      }
      // 한 곳 — 거절 코드 글자는 상수 하나, 409 응답을 만드는 곳은 거절 함수 파일 하나, 길들은 그 함수만 부른다
      const sources = (dir: string, out: string[] = []): string[] => { for (const name of readdirSync(join(ROOT, dir))) { const path = `${dir}/${name}`; if (statSync(join(ROOT, path)).isDirectory()) sources(path, out); else if (/\.(ts|tsx)$/.test(name)) out.push(path); } return out; };
      const code = ["app", "lib", "components"].flatMap((dir) => sources(dir)).map((file) => [file, read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1")] as const);
      assert.deepEqual(code.filter(([, text]) => text.includes(`"${OWNER_CHANGED}"`)).map(([file]) => file), ["lib/talk/device-owner.ts"], "거절 코드 글자를 적는 곳은 상수 하나(lib/talk/device-owner.ts)");
      assert.deepEqual(code.filter(([, text]) => /\btalkUploadRefused\(/.test(text)).map(([file]) => file).sort(), ["lib/talk/owner-refusal.ts"], "주인을 견주는 곳은 거절 함수 하나");
      assert.deepEqual(code.filter(([file, text]) => file !== "lib/talk/owner-refusal.ts" && /\btalkOwnerRefusal\(/.test(text)).map(([file]) => file).sort(), ["app/api/talk/history/route.ts", "app/api/talk/offers/route.ts", "app/api/talk/route.ts"], "거절 함수를 부르는 길이 바뀌었다 — 새 길은 내용을 쓰기 전에 부르는지 보고 이 목록에 더한다");
      const constants = await import("../lib/talk/device-owner") as { TALK_OWNER_HEADER?: string; TALK_OWNER_CHANGED_CODE?: string };
      assert.equal(constants.TALK_OWNER_HEADER, OWNER_HEADER, "주인을 싣는 머리줄 이름"); assert.equal(constants.TALK_OWNER_CHANGED_CODE, OWNER_CHANGED, "거절 코드");
      // 화면 규칙(실제 브라우저에서 내 설정의 지우는 요청이 주인을 싣는지 본다)도 같은 머리줄 이름을 본다
      assert.match(read("scripts/ui-rules.d/erase-rows.mjs"), new RegExp(`const OWNER_HEADER = "${OWNER_HEADER}";[\\s\\S]*request\\.headers\\(\\)\\[OWNER_HEADER\\][\\s\\S]*deletes\\[0\\]\\.owner !== account`), "화면 규칙 erase-rows 가 지우는 요청의 주인 머리줄을 보지 않는다");
      const { talkFailure } = await import("../lib/talk/fail-table");
      assert.deepEqual(talkFailure({ status: 409, code: OWNER_CHANGED, message: "Conflict" }), { kind: "owner_changed", line: OWNER_CHANGED_LINE, next: "reopen" }, "화면이 읽는 실패 표에 이 거절의 한 줄이 있다(표에 없으면 '잠시 뒤에 다시 보내 주세요'가 뜬다)");
    });
  } finally { loader._load = originalLoad; globalThis.fetch = realFetch; }
}

/** 한 화면(문서)에서 window.location.reload 를 부른 횟수 */
let reloads = 0;

async function main() {
  await serverRules();
  const fetched: Array<{ url: string; method: string; body: Record<string, unknown> | null; owner: string | null; type: string | null }> = [];
  let server: Record<string, unknown> = { business: { name: "" }, plans: [], activePlanId: null, authenticated: false };
  /** /api/plan/state 가 답하는 상태 번호 — 200 이 아니면 서버가 답하지 못한 것 */
  let stateStatus = 200;
  /** 규칙 6 화면 칸 — 서버가 지금 로그인했다고 아는 계정. 정해 두면 가짜 서버가 진짜 서버처럼 다른 주인을 실은 쓰기를 409 로 거절한다 */
  let signedIn: string | null = null;
  Object.assign(globalThis, {
    window: { localStorage: local, sessionStorage: session, location: { reload: () => { reloads++; } }, addEventListener: () => {} },
    localStorage: local,
    sessionStorage: session,
    document: { visibilityState: "visible", addEventListener: () => {} },
  });
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { sendBeacon: () => true } });
  globalThis.fetch = (async (url: unknown, init?: { method?: string; body?: unknown; headers?: HeadersInit }) => {
    const text = String(url), method = init?.method ?? "GET", headers = new Headers(init?.headers), owner = headers.get(OWNER_HEADER);
    fetched.push({ url: text, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null, owner, type: headers.get("content-type") });
    if (text.includes("/api/plan/state")) return stateStatus === 200 ? Response.json(server) : new Response("{}", { status: stateStatus });
    if (signedIn && method !== "GET" && text.startsWith("/api/talk") && owner !== null && owner !== signedIn) return Response.json({ error: { code: OWNER_CHANGED, message: OWNER_CHANGED_LINE } }, { status: 409 });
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
    // 서버 길은 몸통의 주인 · 머리줄의 주인을 한 거절 함수로 견준다(규칙 6 — 실제로 거절하는지는 6-다 가 길을 불러 본다)
    const post = handlerOf(read("app/api/talk/history/route.ts"), "POST");
    assert.match(post, /talkOwnerRefusal\(request, checked\.ownerHash, body\)/, "서버 기록 올리기(POST /api/talk/history)가 주인을 견주지 않는다");
    assert.ok(post.indexOf("talkOwnerRefusal(") < post.indexOf("history.upload("), "주인을 견주기 전에 올린다");
    assert.match(read("lib/talk/owner-refusal.ts"), /talkUploadRefused\(sent, planOwnerKey\(ownerHash\)\)/, "거절 함수가 실려 온 주인을 지금 로그인한 계정 값(planOwnerKey)과 견주지 않는다");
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
    // 같은 것을 보내는 자리 찾기로도 본다 — fetch 말고 다른 길(sendBeacon · talkWrite)로 부르는 곳까지(주소를 표에서 읽어 보내는 내 설정의 지우기는 6-마 가 따로 센다)
    const callers = [...new Set(scanScreenSends(ROOT).sends.filter((site) => site.url !== null && isTalkHistoryUrl(site.url)).map((site) => site.file))];
    assert.deepEqual(callers, ["lib/talk/history-sync.ts"], "서버 대화 기록 주소를 적어 부르는 곳은 lib/talk/history-sync.ts 하나");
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

  /* ───────── 규칙 6 — 옛 화면의 쓰기(화면 쪽) ───────── */
  type TalkSync = { talkWrite?: (url: string, init: RequestInit, as?: string | null) => Promise<Response>; talkUploadsAs(account: string | null): void; pushServerTalk(planId: string | null, body: { messages?: unknown[]; read?: number; rewind?: string }): void; clearServerNewTalk(): void };
  const tick = () => new Promise<void>((resolve) => { setTimeout(resolve, 0); });
  /** 화면이 서버 확인을 다시 받고 끝낼 때까지(가짜 서버는 바로 답한다) */
  const settle = async () => { for (let turn = 0; turn < 20; turn++) await tick(); };
  const turnInit = () => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ message: "이어서 한 말", history: [{ role: "user", text: "이 화면에 있던 지난 말" }] }) });
  const talkWrites = () => fetched.filter((call) => call.url.startsWith("/api/talk") && call.method !== "GET").map((call) => [call.method, call.url, call.owner, call.type]);

  await rule("6-마) 화면 — 대화 내용을 싣는 쓰기 · 대화 기록의 모든 쓰기는 주인을 싣는 한 길(talkWrite)로 간다. 보내는 자리는 시험이 소스에서 스스로 찾는다(새 자리가 생겨도 잡는다)", () => {
    const { sends, mentions } = scanScreenSends(ROOT);
    const where = (site: SendSite) => `${site.file}:${site.line} ${site.via} ${site.method} ${site.url ?? site.expr}`;
    /** 갚을 자리 — /api/talk/history 로 가는 모든 쓰기 + 대화 한 차례(/api/talk 그 자체)로 가는 모든 쓰기(몸통을 변수로 넘겨 무엇을 싣는지 못 읽어도 잡는다) + 그 밖의 /api/talk… 쓰기 가운데 history · messages 를 싣는 자리 */
    const owes = (site: SendSite) => site.url !== null && isWrite(site) && (isTalkHistoryUrl(site.url) || isTalkTurnUrl(site.url) || (isTalkUrl(site.url) && site.carries));
    const owed = sends.filter(owes);
    // 찾기가 살아 있다 — 알려진 세 자리(말 보내기 · 기록 올리기 · 사업 전 대화 비우기)를 찾는다. 찾기가 고장 나 빈 목록으로 초록이 되지 않게
    const found = (file: string, method: string, test: (url: string) => boolean) => owed.some((site) => site.file === file && site.method === method && test(site.url!));
    assert.ok(found("app/plan/talk/Talk.tsx", "POST", isTalkTurnUrl), "대화 화면의 말 보내기(POST /api/talk — history 를 싣는다)를 찾지 못했다");
    assert.ok(found("lib/talk/history-sync.ts", "POST", isTalkHistoryUrl), "기록 올리기(POST /api/talk/history)를 찾지 못했다");
    assert.ok(found("lib/talk/history-sync.ts", "DELETE", isTalkHistoryUrl), "사업 전 대화 비우기(DELETE /api/talk/history)를 찾지 못했다");
    assert.deepEqual(owed.filter((site) => site.via !== "talkWrite").map(where), [], "주인을 싣는 길(talkWrite)을 거치지 않고 대화 내용을 싣거나 대화 기록을 바꾸는 자리가 있다");
    // 찾기 자체 — 주석 · 문자열 속 글은 보내는 자리가 아니고, 맨 fetch · sendBeacon · 방식을 알 수 없는 쓰기는 잡힌다
    const probe = scanSends("probe.tsx", [
      `// fetch("/api/talk/history", { method: "DELETE" })`,
      `const note = 'fetch("/api/talk", { method: "POST", body: JSON.stringify({ history }) })';`,
      `void fetch("/api/talk/history?planId=p", { method: "DELETE" });`,
      "void fetch(`/api/talk/history${query}`, { cache: \"no-store\" });",
      `void window.fetch("/api/talk", { method: "POST", body: JSON.stringify({ message, history: past }) });`,
      `void fetch("/api/talk", { method: "post", body: JSON.stringify({ messages }) });`,
      `void fetch("/api/talk/voice", { method: "POST", body: JSON.stringify({ action: "start" }) });`,
      `void navigator.sendBeacon("/api/talk/history", blob);`,
      `void fetch("/api/talk/history", init);`,
      `void talkWrite("/api/talk/history", { method: "DELETE" });`,
      `void talkWrite(row.url, { method: "DELETE" }, account);`,
      `const body = JSON.stringify({ message, history: past });`,
      `void fetch("/api/talk", { method: "POST", body });`,
      `void fetch("/api/talk", init);`,
      `void fetch("/api/talk?planId=p", { cache: "no-store" });`,
    ].join("\n"));
    // 13 · 14 줄 — 몸통을 변수로 넘기면 무엇을 싣는지 소스에서 읽을 수 없다. 대화 한 차례(/api/talk)는 늘 화면의 지난 말을 싣는 길이라, 읽지 못해도 갚을 자리다. 15 줄(읽기)은 아니다
    assert.deepEqual(probe.sends.filter(owes).map((site) => [site.line, site.via, site.method]), [[3, "fetch", "DELETE"], [5, "fetch", "POST"], [6, "fetch", "POST"], [8, "sendBeacon", "POST"], [9, "fetch", "?"], [10, "talkWrite", "DELETE"], [13, "fetch", "POST"], [14, "fetch", "?"]], "보내는 자리 찾기가 달라졌다");
    assert.deepEqual(probe.sends.filter((site) => site.url === null).map((site) => [site.line, site.expr, site.as]), [[11, "row.url", "account"]], "주소가 식인 자리 · 따로 넘긴 주인을 읽지 못한다");

    // 주소를 표 · 상수에 적어 두고 다른 곳이 읽어 보내면 위 찾기는 주소를 알 수 없다 — 적어 둔 곳을 모두 세고(새로 생기면 빨강) 그 표를 읽어 보내는 자리를 따로 본다
    const written = [...new Set(mentions.filter((mention) => isTalkTurnUrl(mention.text) || isTalkHistoryUrl(mention.text)).map((mention) => mention.file))].sort();
    assert.deepEqual(written, ["lib/consent/ai-routes.ts", "lib/prefs/erase-rows.ts"], "대화 주소(/api/talk · /api/talk/history)를 보내는 자리 밖에 적어 둔 곳이 바뀌었다 — 그 주소로 보내는 자리가 주인을 싣는지 보고 이 목록에 더한다");
    const screen = files.filter((file) => !file.startsWith("app/api/"));
    const code = (file: string) => read(file).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/[^\n]*/g, "$1");
    const sendsIn = (file: string) => sends.filter((site) => site.file === file);
    // ① lib/consent/ai-routes.ts — 동의 문지기가 'AI 를 부르는 길인가'를 견주는 표. 이 파일은 보내지 않고, 표는 밖으로 나가지 않는다(화면 쪽은 aiConsentRoute 의 참 · 거짓만 쓴다)
    assert.deepEqual(sendsIn("lib/consent/ai-routes.ts").map(where), [], "동의 문지기의 길 표 파일이 서버로 보낸다");
    assert.deepEqual(screen.filter((file) => file !== "lib/consent/ai-routes.ts" && /\bAI_CONSENT_(ROUTES|EXEMPT)\b/.test(code(file))), [], "동의 문지기의 길 표를 화면 쪽 다른 코드가 읽는다 — 그 주소로 보내는지 본다");
    for (const file of screen) if (file !== "lib/consent/ai-routes.ts") for (const use of code(file).matchAll(/(.?)\baiConsentRoute\(/g)) assert.equal(use[1], "!", `${file}: aiConsentRoute 의 결과(주소가 든 줄)를 참 · 거짓 말고 다른 데 쓴다`);
    // ② lib/prefs/erase-rows.ts — 내 설정 '지우기' 줄의 주소 표(대화 기록 전부 지우기 · 지난 제안 지우기). 이 표를 가져다 보내는 곳의 쓰기는 모두 talkWrite 로, 그 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 넘겨 보낸다
    assert.deepEqual(sendsIn("lib/prefs/erase-rows.ts").map(where), [], "지우기 줄의 주소 표 파일이 서버로 보낸다");
    assert.deepEqual(screen.filter((file) => /from "[^"]*\/erase-rows"/.test(read(file)) && sendsIn(file).some(isWrite)), ["app/plan/my/EraseRow.tsx"], "지우기 줄의 주소 표를 읽어 보내는 곳이 바뀌었다 — 주인을 싣는지 보고 이 목록에 더한다");
    assert.deepEqual(sendsIn("app/plan/my/EraseRow.tsx").filter(isWrite).map((site) => `${site.via} ${site.method} ${site.expr} as ${site.as}`), ["talkWrite DELETE row.url as account"], "내 설정의 지우기가 그 화면의 주인을 싣지 않는다");
    assert.match(read("app/plan/my/page.tsx"), /<My [^\n]*account=\{planOwnerKey\(identity\.ownerHash\)\}/, "내 설정 화면이 서버가 확인한 계정을 받지 않는다");
    assert.match(read("app/plan/my/page.tsx"), /import \{ planOwnerKey \} from "[./]+\/lib\/plan-builder\/account-linking";/, "내 설정 화면이 넘기는 계정 값이 /api/plan/state 와 같은 함수에서 나오지 않는다");
    assert.match(read("app/plan/my/My.tsx"), /<EraseRow [^\n>]*account=\{account\}/, "내 설정의 지우기 줄이 화면의 계정을 받지 않는다");
    // ③ 주인을 따로 넘기는 곳 · 대화 화면의 주인을 정하는 곳 — 서버가 화면을 그릴 때 확인한 계정만(새 자리는 그 값을 받는지 보고 더한다)
    assert.deepEqual(sends.filter((site) => site.via === "talkWrite" && site.as !== null).map((site) => `${site.file} ${site.as}`), ["app/plan/my/EraseRow.tsx account"], "talkWrite 에 주인을 따로 넘기는 곳이 바뀌었다");
    assert.deepEqual(screen.filter((file) => file !== "lib/talk/history-sync.ts").flatMap((file) => [...code(file).matchAll(/\btalkUploadsAs\(([^)]*)\)/g)].map((match) => `${file} ${match[1]}`)), ["app/plan/talk/Talk.tsx account"], "대화 화면의 주인(talkUploadsAs)을 정하는 곳이 바뀌었다");
  });

  await rule("6-바) 화면 — 주인을 싣는 한 길(talkWrite)은 대화 화면의 주인(talkUploadsAs 가 정한 값 한 곳)을 머리줄에 싣는다 · 주소에는 싣지 않는다 · 주인이 정해지지 않았으면 싣지 않는다", async () => {
    const sync = await import("../lib/talk/history-sync") as unknown as TalkSync;
    assert.ok(sync.talkWrite, "주인을 싣는 한 길(lib/talk/history-sync.ts talkWrite)이 없다");
    signedIn = null; fetched.length = 0;
    sync.talkUploadsAs(A);
    assert.equal((await sync.talkWrite("/api/talk", turnInit())).status, 200);
    sync.pushServerTalk("plan-a", { messages: [said("a1", "A 의 말")] });
    sync.clearServerNewTalk();
    await sync.talkWrite("/api/talk/history?all=1", { method: "DELETE", headers: { "content-type": "application/json" } }, B); // 다른 화면(내 설정)은 자기 주인을 따로 넘긴다
    await tick();
    assert.deepEqual(talkWrites(), [["POST", "/api/talk", A, "application/json"], ["POST", "/api/talk/history", A, "application/json"], ["DELETE", "/api/talk/history", A, null], ["DELETE", "/api/talk/history?all=1", B, "application/json"]], "쓰기에 그 화면의 주인이 실리지 않는다");
    assert.equal(fetched.find((call) => call.url === "/api/talk/history" && call.method === "POST")?.body?.owner, A, "기록 올리기는 몸통에도 주인을 싣는다(규칙 1-라)");
    assert.ok(fetched.every((call) => !call.url.includes(A) && !call.url.includes(B)), "주소(쿼리)에 주인을 실었다");
    // 주인이 정해지지 않은 화면 — 싣지 않는다(서버는 지금처럼 받는다). 기록 올리기 · 비우기는 아예 보내지 않는다(규칙 1-라)
    fetched.length = 0; sync.talkUploadsAs(null);
    await sync.talkWrite("/api/talk", turnInit());
    sync.pushServerTalk(null, { messages: [said("x1", "말")] }); sync.clearServerNewTalk();
    await tick();
    assert.deepEqual(talkWrites(), [["POST", "/api/talk", null, "application/json"]]);
  });

  for (const linking of [false, true]) {
    const mode = linking ? "계정 연결 켬(운영)" : "계정 연결 끔(미리보기)", tag = linking ? "on" : "off";
    await rule(`6-사) 화면 — 409 TALK_OWNER_CHANGED 를 받으면 서버 확인을 다시 받아 스스로 지금 계정 화면이 된다(기존 계정 바뀜 처리). 한 화면에서 새로 고침은 많아야 한 번 — ${mode}`, async () => {
      const sync = await import("../lib/talk/history-sync") as unknown as TalkSync;
      assert.ok(sync.talkWrite, "주인을 싣는 한 길(lib/talk/history-sync.ts talkWrite)이 없다");
      assert.ok((store as unknown as { recheckScreenOwner?: unknown }).recheckScreenOwner, "거절을 받은 화면이 서버 확인을 다시 받는 길(lib/plan-builder/plan-store.ts recheckScreenOwner)이 없다");
      const write = sync.talkWrite;
      const asks = () => fetched.filter((call) => call.url.includes("/api/plan/state") && call.method === "GET").length;
      let noticed = 0;
      const off = store.subscribePlanOwnerChange(() => { noticed++; });
      // 한 화면(문서)은 주인 하나에 한 번만 다시 확인한다 — 시험의 가짜 문서는 하나라서 칸마다 다른 계정 이름을 쓴다
      const name = (who: string, cell: number) => `${who}-${tag}-${cell}`;
      try {
        // ① 화면은 앞 계정으로 그려졌고 그사이 로그인이 다른 계정으로 바뀌었다(이 화면은 모른다) → 지난 말을 실어 보낸다
        let was = name("screen", 1), now = name("login", 1);
        await reset(was, linking); seedTalk(was); sync.talkUploadsAs(was);
        noticed = 0; reloads = 0; fetched.length = 0; server = account(now, linking); signedIn = now;
        const refused = await write("/api/talk", turnInit());
        assert.equal(refused.status, 409);
        assert.equal((await refused.json()).error.code, OWNER_CHANGED, "보낸 쪽(대화 화면)이 거절 답을 그대로 읽을 수 있어야 한다(까닭 한 줄을 띄운다)");
        await settle();
        assert.equal(asks(), 1, "거절을 받고도 서버 확인을 다시 받지 않는다");
        assert.equal(reloads, 1, "계정이 바뀐 화면이 스스로 새로 고치지 않는다");
        assert.ok(noticed >= 1, "열린 화면(구독자)에 계정 바뀜을 알리지 않는다");
        assert.equal(local.getItem(MARK), now, "기기 계정 표식이 지금 계정으로 고쳐지지 않았다");
        assert.deepEqual(talkKeys(), [], "앞 계정의 대화가 기기에 남았다");
        // 거절이 거듭 와도(늦게 끝난 쓰기 · 다시 누름 · 올리기 · 비우기) 새로 고침은 한 번이고 서버에 다시 묻지도 않는다
        for (let again = 0; again < 3; again++) assert.equal((await write("/api/talk", turnInit())).status, 409);
        sync.pushServerTalk(null, { messages: [said("late", "늦게 올리는 말")] }); sync.clearServerNewTalk();
        await settle();
        assert.equal(reloads, 1, "한 화면에서 새로 고침을 되풀이했다");
        assert.equal(asks(), 1, "같은 확인을 되풀이해 물었다");

        // ② 같은 사람에게 409 가 잘못 나와도(있어서는 안 되는 일) 새로 고치지 않는다 — 서버 확인이 '같은 계정'이면 그 자리에 둔다
        was = name("screen", 2);
        await reset(was, linking); seedTalk(was); sync.talkUploadsAs(was);
        const kept = talkKeys();
        noticed = 0; reloads = 0; fetched.length = 0; server = account(was, linking); signedIn = name("wrong", 2);
        for (let again = 0; again < 4; again++) { assert.equal((await write("/api/talk", turnInit())).status, 409); await settle(); }
        assert.equal(reloads, 0, "같은 사람인데 새로 고쳤다");
        assert.equal(noticed, 0, "같은 사람인데 열린 화면을 무효로 했다");
        assert.equal(asks(), 1, "같은 사람에게 거절이 거듭 올 때마다 서버에 다시 물었다");
        assert.deepEqual(talkKeys(), kept, "같은 사람인데 기기 대화를 지웠다");

        // ③ 서버가 답하지 못하면 아무것도 하지 않는다 — 다음 거절에서 다시 확인해 그때 새로 고친다
        was = name("screen", 3); now = name("login", 3);
        await reset(was, linking); sync.talkUploadsAs(was);
        noticed = 0; reloads = 0; fetched.length = 0; server = account(now, linking); signedIn = now; stateStatus = 500;
        assert.equal((await write("/api/talk", turnInit())).status, 409);
        await settle();
        assert.equal(reloads, 0, "서버 확인을 못 받았는데 새로 고쳤다");
        stateStatus = 200;
        assert.equal((await write("/api/talk", turnInit())).status, 409);
        await settle();
        assert.equal(reloads, 1, "서버가 다시 답했는데 계정이 바뀐 화면이 새로 고치지 않는다");
      } finally { off(); stateStatus = 200; signedIn = null; sync.talkUploadsAs(null); }
    });
  }

  /* ───────── 규칙 7 — 한 번 하는 지시는 그 지시를 한 계정에게만: 스스로 새로 불러올 때 이미 한 지시를 되풀이하지 않는다(새로 불러온 화면이 같은 계정의 것이라고 서버가 확인해 준 때만 그대로) ───────── */
  type OneShotRow = { path: string; param: string; value: string; stay: { param: string; value: string }; unless: string };
  type OneShots = { ONE_SHOT_OPENS: Record<string, OneShotRow>; oneShotDone(name: string, account?: string | null): void; oneShotLeft(name: string): void; withoutDoneOneShots(href: string, did?: ReadonlySet<string>): string | null; oneShotsToDrop?(next?: string | null, did?: ReadonlyMap<string, string | null>): Set<string> };
  const shots = await import("../lib/client/one-shot-open").catch(() => null) as unknown as OneShots | null;
  const NO_SHOTS = "한 번 하는 지시 표(lib/client/one-shot-open.ts)가 없다";

  await rule("7-가) 한 번 하는 지시 표 = 제품 주소 — 새 대화(/plan/talk?new=1)를 뺀 자리는 비우지 않고 그 사업 전 대화를 여는 주소(?thread=new)", async () => {
    assert.ok(shots, NO_SHOTS);
    const { TALK_PATH } = await import("../lib/talk/talk-links");
    const { TALK_SEARCH, opensNewThread } = await import("../lib/talk/search");
    const row = shots.ONE_SHOT_OPENS.newTalk;
    assert.deepEqual(row, { path: TALK_PATH, param: "new", value: "1", stay: { param: TALK_SEARCH.threadParam, value: TALK_SEARCH.threadNew }, unless: "planId" });
    assert.deepEqual(Object.keys(shots.ONE_SHOT_OPENS), ["newTalk"], "표에 줄이 늘었다 — 그 지시를 하는 화면이 했다고 적는지(oneShotDone) · 뺀 자리가 맞는지 이 시험에 칸을 더한다");
    const talk = read("app/plan/talk/Talk.tsx");
    assert.ok(talk.includes(`const fresh = params.get("${row.param}") === "${row.value}";`), "대화 화면이 읽는 새 대화 지시가 표와 다르다");
    assert.match(talk, new RegExp(`const wanted = params\\.get\\("${row.unless}"\\) \\?\\? \\([^;]*\\bfresh\\b[^;]*opensNewThread\\(params\\)[^;]*\\);`), "대화 화면이 여는 자리를 정하는 값(사업 · 새 대화 · 사업 전 대화)이 표와 다르다");
    assert.equal(opensNewThread(new URLSearchParams(`${row.stay.param}=${row.stay.value}`)), true, "뺀 자리의 주소가 사업 전 대화를 열지 않는다");
  });

  await rule("7-나) 이미 한 지시만 주소에서 뺀다 — 아직 하지 않은 지시 · 다른 화면의 주소 · 다른 값은 그대로(null)", () => {
    assert.ok(shots, NO_SHOTS);
    const did = new Set(["newTalk"]), none = new Set<string>();
    const table: Array<[string, ReadonlySet<string>, string | null]> = [
      ["https://oneulstart.com/plan/talk?new=1", did, "/plan/talk?thread=new"],
      ["https://oneulstart.com/plan/talk/?new=1", did, "/plan/talk/?thread=new"],
      ["https://oneulstart.com/plan/talk?planId=p1&new=1#end", did, "/plan/talk?planId=p1#end"], // 사업이 자리를 정하면 지시만 뺀다
      ["https://oneulstart.com/plan/talk?new=1&thread=new&msg=m1", did, "/plan/talk?thread=new&msg=m1"],
      ["https://oneulstart.com/plan/talk?ref=home&new=1", did, "/plan/talk?ref=home&thread=new"], // 다른 값은 남긴다
      ["https://oneulstart.com/plan/talk?new=1", none, null], // 아직 하지 않은 지시 — 새로 불러온 화면이 처음으로 한다
      ["https://oneulstart.com/plan/talk?new=2", did, null],
      ["https://oneulstart.com/plan/talk?thread=new", did, null],
      ["https://oneulstart.com/plan/talk", did, null],
      ["https://oneulstart.com/plan/studio?new=1&entry=startup", did, null], // 다른 화면의 new 는 이 표의 지시가 아니다
      ["https://oneulstart.com/plan/talk/search?new=1", did, null],
      ["주소가 아닌 글", did, null],
    ];
    for (const [href, set, want] of table) assert.equal(shots.withoutDoneOneShots(href, set), want, href);
  });

  await rule("7-다) 계정이 바뀌어 화면이 스스로 새로 불러올 때 — 이 화면이 이미 한 새 대화 지시는 열린 화면에 알리기 · 새로 불러오기보다 먼저 주소에서 빠진다. 아직 안 했거나 그 화면이 떠났으면 그대로", async () => {
    assert.ok(shots, NO_SHOTS);
    const sync = await import("../lib/talk/history-sync") as unknown as TalkSync;
    assert.ok(sync.talkWrite && (store as unknown as { recheckScreenOwner?: unknown }).recheckScreenOwner, "규칙 6 의 길(talkWrite · recheckScreenOwner)이 없다");
    const write = sync.talkWrite;
    const place = window.location as unknown as { href?: string; reload: () => void }, win = window as unknown as { history?: unknown };
    const counted = place.reload, steps: string[] = [], STATE = { kept: "앱이 적어 둔 것" };
    place.reload = () => { steps.push("reload"); counted(); };
    win.history = { state: STATE, replaceState: (data: unknown, _unused: string, url?: string) => { steps.push(`address ${url} ${data === STATE ? "(적어 둔 것 그대로)" : "(적어 둔 것을 바꿈)"}`); if (url) place.href = new URL(url, place.href).href; } };
    const off = store.subscribePlanOwnerChange(() => { steps.push("notice"); });
    let cell = 0;
    /** 한 장면 — 화면의 주소 · 그 화면이 새 대화 지시를 했는지. 그 뒤 로그인이 다른 계정으로 바뀌었고 화면은 말을 보내다 그것을 안다 → 일어난 일의 차례 */
    const scene = async (href: string, did: "했다" | "아직" | "떠났다") => {
      cell++;
      const was = `screen-7-${cell}`, now = `login-7-${cell}`;
      shots.oneShotLeft("newTalk"); delete place.href;
      await reset(was); sync.talkUploadsAs(was);
      if (did !== "아직") shots.oneShotDone("newTalk", was);
      if (did === "떠났다") shots.oneShotLeft("newTalk");
      place.href = href; steps.length = 0; fetched.length = 0; server = account(now); signedIn = now;
      assert.equal((await write("/api/talk", turnInit())).status, 409);
      await settle();
      return { steps: steps.slice(), href: place.href };
    };
    const MOVED = "(적어 둔 것 그대로)";
    try {
      // ① 이 화면이 새 대화를 열었다(앞 계정의 사업 전 대화를 비웠다) → 새로 불러올 주소에서 그 지시가 빠진다. 맨 먼저(열린 화면이 그 신호에 새로 불러온다 — app/plan/PlanShell.tsx)
      const first = await scene("https://oneulstart.com/plan/talk?new=1", "했다");
      assert.equal(first.steps[0], `address /plan/talk?thread=new ${MOVED}`, `새로 불러오기 전에 지시를 주소에서 빼지 않는다: ${JSON.stringify(first.steps)}`);
      assert.equal(first.steps.filter((step) => step.startsWith("address")).length, 1, "주소를 거듭 바꿨다");
      assert.ok(first.steps.includes("notice"), "열린 화면(구독자)에 알리지 않는다");
      assert.equal(first.steps.filter((step) => step === "reload").length, 1, "새로 불러오기가 한 번이 아니다");
      assert.equal(first.href, "https://oneulstart.com/plan/talk?thread=new");
      // 사업이 자리를 정하는 주소 — 지시만 뺀다
      assert.equal((await scene("https://oneulstart.com/plan/talk?planId=p1&new=1", "했다")).steps[0], `address /plan/talk?planId=p1 ${MOVED}`);
      // ② 아직 하지 않은 지시(대화 화면이 뜨기 전에 새로 불러옴) — 그대로 둔다: 새로 불러온 화면이 처음으로 한다
      const early = await scene("https://oneulstart.com/plan/talk?new=1", "아직");
      assert.deepEqual(early.steps.filter((step) => step.startsWith("address")), [], "아직 하지 않은 지시를 뺐다 — 새로 불러온 화면이 새 대화를 열지 못한다");
      assert.equal(early.steps.filter((step) => step === "reload").length, 1);
      // ③ 그 지시를 한 화면이 떠났다(다른 화면으로 옮김) — 지금 주소의 지시는 아직 아무도 하지 않았다
      assert.deepEqual((await scene("https://oneulstart.com/plan/talk?new=1", "떠났다")).steps.filter((step) => step.startsWith("address")), [], "그 지시를 한 화면이 떠난 뒤인데 뺐다");
      // ④ 다른 화면의 주소는 바꾸지 않는다
      assert.deepEqual((await scene("https://oneulstart.com/plan/studio?new=1", "했다")).steps.filter((step) => step.startsWith("address")), [], "다른 화면의 주소를 바꿨다");
      // ⑤ 로그아웃(clearLocalState — 이 뒤의 화면이 누구 것인지 모른다)도 같은 문을 지난다 — 열린 화면에 알리기 전에 뺀다
      shots.oneShotDone("newTalk", "screen-7-logout"); place.href = "https://oneulstart.com/plan/talk?new=1"; steps.length = 0;
      store.clearLocalState();
      assert.deepEqual(steps.slice(0, 2), [`address /plan/talk?thread=new ${MOVED}`, "notice"], "기기 저장본을 비울 때(로그아웃) 열린 화면에 알리기 전에 지시를 빼지 않는다");
    } finally { off(); place.reload = counted; delete place.href; delete win.history; shots.oneShotLeft("newTalk"); signedIn = null; sync.talkUploadsAs(null); }
  });

  await rule("7-마) 한 번 하는 지시는 그 지시를 한 계정에게만 — 기기 표식만 앞 계정 것이던 새 로그인(이 화면은 지금 계정의 것)이 스스로 새로 불러올 때는 주소 그대로 · 지시를 한 계정이 다르거나 어느 쪽이든 모르면 뺀다", async () => {
    assert.ok(shots, NO_SHOTS);
    const toDrop = shots.oneShotsToDrop;
    assert.ok(toDrop, "새로 불러올 때 뺄 지시를 정하는 함수(lib/client/one-shot-open.ts oneShotsToDrop)가 없다 — 지시를 한 계정과 새로 불러온 뒤의 계정을 견주지 않는다");
    // 표 — [지시를 한 계정(그 화면의 계정), 새로 불러온 뒤의 계정(서버가 확인해 준 값), 빼는가]
    const table: Array<[by: string | null, next: string | null, drop: boolean, why: string]> = [
      [A, A, false, "같은 계정 — 새로 불러온 화면도 그 계정의 것이라 되풀이해도 그 계정의 지시다"],
      [A, B, true, "다른 계정 — 앞 계정이 받은 지시를 지금 계정에게 하지 않는다"],
      [A, null, true, "새로 불러온 뒤의 계정을 모른다(로그아웃 · 다른 탭의 소식 · 서버의 거절)"],
      [null, A, true, "그 지시를 한 화면의 계정을 모른다"],
      [null, null, true, "둘 다 모른다"],
      ["", "", true, "빈 값은 계정이 아니다"],
    ];
    for (const [by, next, drop, why] of table) assert.deepEqual([...toDrop(next, new Map([["newTalk", by]]))], drop ? ["newTalk"] : [], why);
    assert.deepEqual([...toDrop(A, new Map())], [], "하지 않은 지시를 뺀다");

    // 장면 — 저장소의 계정 경계(계정 연결이 꺼진 설정): 기기 표식이 서버가 확인한 계정과 다르면 기기 저장본을 비우고 열린 화면에 알린다(화면 틀이 그 신호에 새로 불러온다)
    const place = window.location as unknown as { href?: string }, win = window as unknown as { history?: unknown };
    const steps: string[] = [];
    win.history = { state: null, replaceState: (_data: unknown, _unused: string, url?: string) => { steps.push(`address ${url}`); if (url) place.href = new URL(url, place.href).href; } };
    const off = store.subscribePlanOwnerChange(() => { steps.push("notice"); });
    const HREF = "https://oneulstart.com/plan/talk?new=1";
    /** 기기 표식은 mark · 화면은 by 의 것이고 새 대화 지시를 했다 · 서버는 now 라고 확인해 준다 → 일어난 일의 차례와 주소 */
    const boundary = async (mark: string, by: string | null, now: string) => {
      shots.oneShotLeft("newTalk"); delete place.href;
      await reset(mark);
      shots.oneShotDone("newTalk", by);
      place.href = HREF; steps.length = 0; server = account(now);
      await store.hydrateFromServer(false); await settle();
      return { steps: steps.slice(), href: place.href };
    };
    try {
      // ① 새 로그인 — 기기 표식은 앞 계정, 화면은 지금 계정이 방금 연 것이고 그 계정이 새 대화를 열었다 → 알리되(새로 불러온다) 주소는 그대로: 새로 불러온 화면이 그 계정의 새 대화를 다시 연다
      const fresh = await boundary("mark-7ma-before", "login-7ma", "login-7ma");
      assert.deepEqual(fresh.steps, ["notice"], `지금 계정이 스스로 연 새 대화 지시를 주소에서 뺐다 — 동의 단계 뒤 돌아갈 주소(/plan/talk?new=1)가 바뀐다: ${JSON.stringify(fresh.steps)}`);
      assert.equal(fresh.href, HREF);
      // ② 옛 화면 — 화면은 앞 계정의 것이고(그 계정이 새 대화를 열었다) 서버는 지금 계정을 확인해 준다 → 뺀다
      const stale = await boundary("screen-7ma", "screen-7ma", "login-7ma-2");
      assert.deepEqual(stale.steps, ["address /plan/talk?thread=new", "notice"], `앞 계정의 화면이 한 지시를 지금 계정에게 되풀이한다: ${JSON.stringify(stale.steps)}`);
      // ③ 그 지시를 한 화면의 계정을 모른다 → 뺀다
      const unknown = await boundary("mark-7ma-before-3", null, "login-7ma-3");
      assert.deepEqual(unknown.steps, ["address /plan/talk?thread=new", "notice"], `누가 한 지시인지 모르는데 남겼다: ${JSON.stringify(unknown.steps)}`);
    } finally { off(); delete place.href; delete win.history; shots.oneShotLeft("newTalk"); }
  });

  await rule("7-라) 소스 — 스스로 새로 불러오는 길은 모두 한 신호(invalidateMountedOwner)를 지나고 거기서 뺀다 · 지시를 하는 화면이 했다고 적고 떠나면 지운다 · 주소로 대화를 비우는 자리는 그 하나", () => {
    const plan = read("lib/plan-builder/plan-store.ts"), talk = read("app/plan/talk/Talk.tsx"), shell = read("app/plan/PlanShell.tsx");
    assert.match(plan, /function invalidateMountedOwner\(next: string \| null = null\) \{\n  ownerEpoch\+\+;\n(?:  \/\/[^\n]*\n)*  dropDoneOneShots\(undefined, next\);\n  for \(const listener of ownerListeners\) listener\(\);\n\}/, "열린 화면에 알리기 전에 이미 한 지시를 주소에서 빼지 않는다(lib/plan-builder/plan-store.ts invalidateMountedOwner)");
    // 새로 불러온 뒤의 계정을 넘기는 자리는 하나 — 서버가 계정을 확인해 준 계정 경계(나머지 길은 넘기지 않는다 = 이미 한 지시를 뺀다)
    const passed = (text: string, call: string) => [...text.matchAll(new RegExp(`\\b${call}\\(([^)\\n]*)\\)`, "g"))].map((found) => found[1].trim()).filter((arg) => arg !== "" && !arg.includes(":"));
    assert.deepEqual(passed(plan, "invalidateMountedOwner"), ["next"], "새로 불러온 뒤의 계정을 넘기는 자리가 달라졌다 — 서버가 확인해 준 계정만 넘긴다(모르면 넘기지 않는다)");
    assert.deepEqual(passed(plan, "clearLocalState"), ["nextAccount"], "기기 저장본을 비우면서 계정을 넘기는 자리가 계정 경계 하나가 아니다");
    assert.match(plan, /if \(cacheAccount && cacheAccount !== nextAccount\) clearLocalState\(nextAccount\);/, "계정 경계가 서버가 확인해 준 계정을 넘기지 않는다");
    assert.deepEqual(files.filter((file) => file !== "lib/plan-builder/plan-store.ts").flatMap((file) => passed(read(file), "clearLocalState").map(() => file)), [], "저장소 밖(로그아웃 단추 등)에서 clearLocalState 에 값을 넘긴다 — 그 뒤의 화면이 누구 것인지 아는 곳은 계정 경계뿐이다");
    // 저장소가 스스로 새로 불러오는 자리 — 모두 그 신호 뒤다(그 신호 없이 새로 불러오면 지시가 되풀이된다)
    const reloads = [...plan.matchAll(/window\.location\.reload\(\)/g)].map((found) => found.index ?? 0);
    assert.ok(reloads.length >= 1, "저장소의 새로 불러오기를 찾지 못했다(시험이 낡았다)");
    for (const at of reloads) {
      const head = Math.max(plan.lastIndexOf("\nfunction ", at), plan.lastIndexOf("\nexport function ", at), plan.lastIndexOf("\nasync function ", at), plan.lastIndexOf("\nexport async function ", at));
      assert.match(plan.slice(head, at), /invalidateMountedOwner\(\);/, `그 신호 없이 새로 불러오는 자리가 있다: …${plan.slice(Math.max(0, at - 80), at + 24).replace(/\s+/g, " ")}`);
    }
    // 화면 틀이 새로 불러오는 자리는 그 신호를 받는 곳 하나
    assert.equal(shell.split("window.location.reload()").length, 2, "화면 틀(PlanShell)이 새로 불러오는 자리가 하나가 아니다");
    assert.match(shell, /subscribePlanOwnerChange\(\(\) => \{\n    setOwnerChanged\(true\);\n    window\.location\.reload\(\);/, "화면 틀이 그 신호(subscribePlanOwnerChange)에 새로 불러오지 않는다");
    // 지시를 하는 화면 — 한 자리에서 하고, 했다고 적고, 떠나면 지운다
    assert.match(talk, /if \(fresh\) \{ mine\?\.forget\(null\); clearServerNewTalk\(\); oneShotDone\("newTalk", account\); \}/, "대화 화면이 새 대화 지시를 한 뒤 누구의 화면이 했는지(서버가 확인해 준 그 화면의 계정) 적지 않는다");
    assert.match(talk, /useEffect\(\(\) => \(\) => oneShotLeft\("newTalk"\), \[\]\);/, "대화 화면이 떠날 때 적어 둔 것을 지우지 않는다");
    const clears = files.filter((file) => file !== "lib/talk/history-sync.ts").flatMap((file) => read(file).split("clearServerNewTalk(").slice(1).map(() => file));
    assert.deepEqual(clears, ["app/plan/talk/Talk.tsx"], "주소의 지시로 서버 대화를 비우는 자리가 늘었다 — 한 번 하는 지시 표(lib/client/one-shot-open.ts)에 올리고 했다고 적는다");
  });

  /* ───────── 규칙 8: 먼저 읽는 것 — 대화 화면 묶음이 기기에서 읽는 계정의 것은 값에 적힌 주인을 본다 ───────── */
  type KeyRow = { store: "local" | "session"; match: "exact" | "prefix"; key: string; class: "account" | "device" | "held" };
  const keyTable = JSON.parse(read("lib/client/device-keys.json") || "{}") as { keys?: KeyRow[]; computed?: { file: string; expr: string; keys: string[] }[] };
  const keyRows = keyTable.keys ?? [], computedKeys = keyTable.computed ?? [];
  /** 대화 화면 묶음 — 대화 화면과 그 화면이 쓰는 모듈 */
  const inTalk = (file: string) => file.startsWith("app/plan/talk/") || file.startsWith("lib/talk/");
  /** 읽는 자리의 열쇠가 표의 어느 줄인가 — 이름이 꼭 같은 줄이 먼저, 그다음 가장 긴 앞머리(scripts/rule-device-keys.test.ts 와 같은 차례) */
  const rowFor = (store: "local" | "session" | "any", key: string): KeyRow | null => keyRows
    .filter((row) => (store === "any" || store === row.store) && (row.match === "exact" ? row.key === key : key.startsWith(row.key)))
    .sort((a, b) => Number(b.match === "exact") - Number(a.match === "exact") || b.key.length - a.key.length)[0] ?? null;
  /**
   * 이 묶음이 기기에서 읽는 계정의 것 — 자리마다 주인을 어떻게 보는지. 소스에서 찾은 자리와 꼭 같아야 한다.
   *   stamped 값의 봉투에 주인이 적혀 있고, 주인이 그 화면의 계정일 때만 읽힌다(규칙 1 · lib/talk/device-owner.ts)
   *   by      값에 맡긴 계정이 적혀 있고, 같은 계정에게만 돌려준다(8-나 · 8-다)
   *   mark    기기 계정 표식 — 주인을 판정하는 데 쓰는 값 그 자체다(손님 글이 아니다)
   *   no-text 번호 · 수 · 시각뿐이다 — 손님에게 보일 글도 손님 이름으로 올라갈 글도 없다(적는 값은 8-라가 본다). 계정 경계에서 지우고 서버가 다시 알려 준다
   */
  const OWNED_READS: Record<string, "stamped" | "by" | "mark" | "no-text"> = {
    "lib/talk/storage.ts · local · oneulstart.talk.": "stamped",
    "lib/talk/storage.ts · local · oneul-plan-cache-account": "mark",
    "lib/talk/draft-keep.ts · session · coach-input:": "by",
    "lib/talk/away-notice.ts · session · oneulstart.away.": "no-text",
    "lib/talk/seq-sync.ts · local · oneul:talk-epoch:v1": "no-text",
  };

  await rule("8-가) 대화 화면 묶음이 기기에서 읽는 계정의 것 — 자리마다 주인을 보는 길이 적혀 있다(자리는 소스에서 찾는다 · 새 자리는 주인을 보게 하고 여기 적어야 지난다)", () => {
    const found = new Set<string>(), lost: string[] = [];
    for (const site of scanStorageSites(ROOT)) {
      if (site.call !== "getItem" || !inTalk(site.file)) continue;
      const keys = site.keys?.map((one) => one.key) ?? computedKeys.find((one) => one.file === site.file && one.expr === site.expr)?.keys ?? null;
      if (!keys) { lost.push(`${site.file}:${site.line} ${site.expr}`); continue; }
      for (const key of keys) {
        const row = rowFor(site.store, key);
        if (!row) { lost.push(`${site.file}:${site.line} ${key}`); continue; }
        if (row.class === "account") found.add(`${site.file} · ${row.store} · ${row.key}`);
      }
    }
    assert.deepEqual(lost, [], "대화 화면 묶음의 읽는 자리 가운데 열쇠 표에서 줄을 찾지 못한 것이 있다(열쇠 표 시험 scripts/rule-device-keys.test.ts 가 먼저 잡아야 한다)");
    assert.ok(found.size >= 3, `대화 화면 묶음이 계정의 것을 읽는 자리를 ${found.size}곳만 찾았다(시험이 낡았다 — 대화 사본 · 계정 표식 · 맡겨 둔 글은 늘 있다)`);
    assert.deepEqual([...found].sort(), Object.keys(OWNED_READS).sort(), "대화 화면 묶음이 기기에서 계정의 것을 읽는 자리가 적어 둔 것과 다르다 — 새로 읽는 값에는 주인을 적고 그 화면의 계정과 같을 때만 쓰게 한 뒤(경계에서 지우기는 대화 화면이 열린 뒤에야 돈다), 어떻게 보는지 OWNED_READS 에 적는다");
  });

  await rule("8-나) 맡겨 둔 입력칸 글(띠의 링크로 다녀올 때)은 맡긴 계정에게만 돌려준다 — 다른 계정 · 계정을 모르는 화면에는 내놓지 않고, 누가 꺼내든 꺼내면 지운다", async () => {
    const kept = await import("../lib/talk/draft-keep");
    const keep = kept.keepTalkDraft as unknown as (tab: unknown, planId: string | null, text: string, now: number, by: string | null) => boolean;
    const take = kept.takeTalkDraft as unknown as (tab: unknown, planId: string | null, now: number, by: string | null) => string | null;
    const NOW = Date.parse("2026-12-23T02:00:00Z"), SAID = "A 가 보내려다 만 말";
    // [장면, 맡긴 화면의 계정, 꺼내는 화면의 계정, 돌려받는 글] — 사업 전 대화(planId null)는 계정마다 나뉘지 않는 자리라 여기서 본다
    const scenes: [string, string, string | null, string | null][] = [
      ["같은 계정이 돌아옴", A, A, SAID],
      ["로그아웃 없이 로그인이 바뀐 탭 — 다른 계정의 화면", A, B, null],
      ["계정을 모르는 화면", A, null, null],
    ];
    for (const [scene, by, reader, want] of scenes) {
      const tab = storage();
      assert.equal(keep(tab, null, SAID, NOW, by), true, `${scene}: 맡기지 못했다`);
      assert.equal(take(tab, null, NOW + 1_000, reader), want, `${scene}: ${want === null ? "앞 계정이 쓰던 글이 이 화면의 입력칸으로 나왔다" : "맡긴 계정이 돌아왔는데 글을 돌려받지 못했다"}`);
      assert.equal(tab.values.size, 0, `${scene}: 꺼낸 뒤에도 이 탭에 남아 있다`);
      assert.equal(take(tab, null, NOW + 2_000, by), null, `${scene}: 한 번 꺼낸 글이 다시 나온다`);
    }
    // 맡기는 화면이 계정을 모르면 맡기지 않는다(주인 없는 글을 기기에 두지 않는다) — 앞서 맡긴 것도 지운다
    const tab = storage();
    assert.equal(keep(tab, null, SAID, NOW, A), true);
    assert.equal(keep(tab, null, "주인 모를 글", NOW, null), false, "계정을 모르는 화면이 글을 맡겼다");
    assert.equal(tab.values.size, 0, "계정을 모르는 화면이 맡기려 한 뒤에도 앞서 맡긴 글이 남았다");
    // 주인이 적히지 않은 값(이 규칙 전의 모양) · 주인 칸이 글자가 아니거나 빈 값은 누구에게도 돌려주지 않는다
    for (const by of [undefined, null, 7, ""]) {
      const old = storage();
      old.setItem(kept.TALK_DRAFT_KEEP.key, JSON.stringify({ plan: null, text: SAID, at: NOW, ...(by === undefined ? {} : { by }) }));
      assert.equal(take(old, null, NOW + 1_000, A), null, `주인이 ${JSON.stringify(by) ?? "없는"} 값을 돌려줬다`);
      assert.equal(old.values.size, 0, "돌려주지 않은 값이 이 탭에 남았다");
    }
    // 기기에 적히는 값에 맡긴 계정이 들어 있다(사업이 있는 대화도 같다)
    const one = storage();
    assert.equal(keep(one, "plan-1", SAID, NOW, A), true);
    assert.equal((JSON.parse(one.getItem(kept.TALK_DRAFT_KEEP.key) ?? "{}") as { by?: unknown }).by, A, "맡긴 값에 맡긴 계정이 적히지 않았다");
    assert.equal(take(one, "plan-1", NOW + 1_000, B), null, "사업이 있는 대화에서도 다른 계정에게 내놓았다");
  });

  await rule("8-다) 소스 — 대화 화면은 맡길 때도 꺼낼 때도 그 화면의 계정(서버가 화면을 그릴 때 확인한 값)을 넘긴다 · 꺼내는 쪽은 주인을 견준 뒤에만 글을 내놓는다", () => {
    const talk = read("app/plan/talk/Talk.tsx"), kept = read("lib/talk/draft-keep.ts");
    const args = (name: string) => [...talk.matchAll(new RegExp(`\\b${name}\\(([^;\\n]*?)\\);`, "g"))].map((found) => found[1].replace(/\s+/g, " "));
    assert.deepEqual(args("keepTalkDraft"), ["tabStorage(), plan.current, draft, Date.now(), account"], "대화 화면이 입력칸 글을 맡길 때 그 화면의 계정을 함께 넘기지 않는다(맡기는 자리는 띠의 링크 하나)");
    assert.deepEqual(args("takeTalkDraft"), ["tabStorage(), plan.current, Date.now(), account"], "대화 화면이 맡겨 둔 글을 꺼낼 때 그 화면의 계정을 넘기지 않는다(꺼내는 자리는 대화가 열릴 때 하나)");
    assert.match(talk, /function Conversation\(\{ extras, artifacts, live, account \}: \{ extras: boolean; artifacts: boolean; live: boolean; account: string \| null \}\) \{/, "대화 화면의 account 가 서버가 그릴 때 넘겨준 값 그대로가 아니다(시험이 낡았을 수 있다)");
    // 계정은 빼먹을 수 없는 인자다 — 빼먹으면 타입 검사가 잡는다
    assert.match(kept, /export function keepTalkDraft\(storage: KeyStorage \| null \| undefined, planId: string \| null, text: string, now: number, by: string \| null\): boolean \{/, "맡기는 함수가 계정을 꼭 받지 않는다");
    assert.match(kept, /export function takeTalkDraft\(storage: KeyStorage \| null \| undefined, planId: string \| null, now: number, by: string \| null\): string \| null \{/, "꺼내는 함수가 계정을 꼭 받지 않는다");
    const take = /export function takeTalkDraft\([\s\S]*?\n\}/.exec(kept)?.[0] ?? "";
    const compared = take.search(/\bby\b[^\n]*!== /), given = take.search(/return text\.slice\(/);
    assert.ok(compared > 0 && given > compared, "꺼내는 함수에서 주인을 견주는 줄이 글을 내놓는 줄보다 앞에 없다");
    assert.equal(take.split("return text").length, 2, "꺼내는 함수가 글을 내놓는 자리가 하나가 아니다(주인을 견주지 않는 길이 생긴다)");
  });

  await rule("8-라) 주인을 적지 않는 두 자리(다른 화면 결과 알림 · 대화 기록 번호)가 기기에 적는 값은 번호 · 수 · 시각뿐이다 — 글을 적기 시작하면 주인을 적는다", () => {
    const away = read("lib/talk/away-notice.ts"), seq = read("lib/talk/seq-sync.ts");
    // 알림: 적는 길은 write 하나, 적는 값은 셋 — 본 알림의 열쇠 목록 · 안 본 수 · 어디부터 물을지(시각)
    assert.equal(away.split(".setItem(").length, 2, "다른 화면 결과 알림이 기기에 적는 길이 하나(write)가 아니다");
    assert.deepEqual([...away.matchAll(/this\.write\(([^,]+),/g)].map((found) => found[1].trim()).sort(), ["KEY.after", "KEY.seen", "KEY.unseen"], "다른 화면 결과 알림이 기기에 적는 칸이 달라졌다 — 글을 적는 칸이면 주인을 적는다");
    assert.match(away, /this\.write\(KEY\.unseen, this\.state\.unseen \? String\(this\.state\.unseen\) : null\);/, "안 본 알림 수가 수로 적히지 않는다");
    assert.match(away, /this\.write\(KEY\.seen, JSON\.stringify\(this\.seenKeys\)\);/, "본 알림이 열쇠 목록으로 적히지 않는다");
    assert.match(away, /this\.write\(KEY\.after, at && Number\.isFinite\(Date\.parse\(at\)\) \? at : null\);/, "어디부터 물을지가 시각으로 적히지 않는다");
    // 기록 번호: 대화마다 번호 하나
    assert.equal(seq.split(".setItem(").length, 2, "대화 기록 번호를 기기에 적는 자리가 하나가 아니다");
    assert.match(seq, /if \(typeof window === "undefined" \|\| !Number\.isInteger\(epoch\) \|\| !epoch \|\| epoch < 1\) return;\n  try \{ window\.localStorage\.setItem\(KEY, JSON\.stringify\(\{ \.\.\.readAll\(\), \[keyOf\(planId\)\]: epoch \}\)\); \}/, "대화 기록 번호가 정수 하나로 적히지 않는다");
  });

  console.log(failures.length ? `\n규칙 ${failures.length}개가 틀렸다:\n- ${failures.join("\n- ")}` : JSON.stringify({ deviceTalkOwner: "ok" }));
  try { store.clearLocalState(); } catch { /* 끝 */ }
  if (failures.length) process.exitCode = 1;
}

main().catch((error) => { console.error(error); process.exit(1); });
