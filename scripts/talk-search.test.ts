import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mv, px } from "../lib/measured/index.mjs";

/*
 * 대화 찾기 규칙 — ☰ 서랍 돋보기 → /plan/talk/search(참고 앱 실측 2026-12-06 화면 002 ~ 005, 값은 lib/measured/registry.json 'talk-search/*' · 'talk/latest.*').
 *   a) 자기 계정 것만      찾기는 로그인한 계정(ownerHash)의 서버 대화 기록만 — 다른 계정의 같은 말은 나오지 않는다(메모리 · DB 저장소 둘 다 계정을 먼저 건다)
 *   b) 숨긴 것 제외        기준 시각(HIDE_BEFORE) 전 말 · 숨은 결과 차례(report) · 만드는 중 답(sending)은 찾기에 나오지 않는다 — 읽기 관문(shown)을 같이 지난다
 *   c) 한 줄 · 날짜        맞은 곳이 멀면 앞을 자르고 '… ' · 맞은 글자 자리 · 굵게 표시 지움 · 큰/작은 글자 무시 · 날짜는 서울 시각 'M월 D일'(다른 해는 연도)
 *   d) 누르면 그 말로      결과 주소 = 그 대화(사업 · 사업 전) + 그 말 번호 → 대화 화면이 그 말까지 내려 가운데에 두고 잠깐 강조(useTalkJump)
 *   e) 최신으로 단추       위로 올려 읽는 동안(찾기로 옛 말에 내려왔을 때도)만 — 누름 칸 48 안 흰 원 36 · 오른 6 · 입력창 위 3 · 꺾쇠 20
 *   f) 빈 · 불러오는 중    쓰기 전 → 찾는 중 → 결과 / 없음 / 못 찾음 — 앞 결과는 새 결과가 올 때까지 그대로 · 모양이 틀린 답은 버린다
 *   g) 문 · 길             API 는 대화와 같은 문(talkGate)과 다른 사이트 막기 · 찾는 말은 주소가 아니라 본문으로 · 서랍 돋보기 → 찾기 화면
 *   h) 화면 값             찾기 칸 · 결과 줄 · 상태 · 서랍 돋보기 CSS 가 실측 표 값과 같다
 * 실제 AI 0 · 운영 DB 0(메모리 저장소 · 가짜 DB). 화면 누르기 확인: scripts/ui-rules.d/talk-search.mjs
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
/** CSS 한 덩어리의 선언(주석 · @media 밖, 고른 선택자와 똑같은 것) */
function decl(css: string, selector: string): Record<string, string> {
  const body = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  throw new Error(`CSS 에 ${selector} 가 없다`);
}
const hex = (id: string) => String(mv(id)).toLowerCase();

async function main() {
  const { MemoryTalkHistoryStore, TalkHistory } = await import("../lib/talk/history");
  const { talkAnswerId } = await import("../lib/talk/history-sync");
  const { talkLikePattern, SupabaseTalkHistoryStore } = await import("../lib/talk/history-supabase");
  const search = await import("../lib/talk/search");
  const { TALK_SEARCH, TALK_SEARCH_TEXT, searchSnippet, searchDateLabel, talkJumpHref, readTalkJump, opensNewThread, talkSearchView, readSearchHits, cleanSearchQuery } = search;
  type Put = Parameters<InstanceType<typeof TalkHistory>["record"]>[2];

  let clock = Date.parse("2026-12-05T01:00:00Z");
  const now = () => clock;
  const iso = (ms: number) => new Date(ms).toISOString();
  const said = (id: string, text: string, at = clock, extra: Partial<Put> = {}): Put => ({ clientMsgId: id, role: "user", kind: "said", status: "received", text, cards: null, choices: null, meta: null, at: iso(at), ...extra });
  const answer = (id: string, text: string, at = clock + 1, extra: Partial<Put> = {}): Put => ({ clientMsgId: talkAnswerId(id), role: "assistant", kind: "answer", status: "done", text, cards: null, choices: null, meta: null, at: iso(at), ...extra });
  const fresh = (hideBefore: Date | null = null) => { const store = new MemoryTalkHistoryStore(now); return { store, history: new TalkHistory(store, { now, log: () => undefined, hideBefore }) }; };

  await rule("a) 자기 계정 것만 — 다른 계정의 같은 말은 나오지 않는다", async () => {
    const { history } = fresh();
    await history.record("A", "p1", said("a1", "내일 날씨 알려 줘"));
    await history.record("A", "p1", answer("a1", "내일 **날씨**는 맑아요"));
    await history.record("B", "p9", said("b1", "날씨 궁금해"));
    await history.record("B", "new", answer("b1", "날씨는 흐려요"));
    const mine = await history.search("A", "날씨");
    assert.deepEqual(mine?.map((row) => row.clientMsgId).sort(), ["a1", talkAnswerId("a1")].sort(), "A 의 말 둘만");
    assert.ok(mine?.every((row) => row.planKey === "p1"), "결과마다 그 대화(planKey)");
    const theirs = await history.search("B", "날씨");
    assert.ok(theirs?.every((row) => row.clientMsgId.startsWith("b")), "B 는 B 것만");
    assert.deepEqual(await history.search("C", "날씨"), [], "기록 없는 계정은 빈 목록");
  });

  await rule("a) DB 저장소도 계정을 먼저 건다 — 말 · 대화 이름 모두 owner_hash 로 좁히고, % _ 는 글자 그대로", async () => {
    const calls: Array<{ table: string; ops: Array<[string, unknown[]]> }> = [];
    const rows: Record<string, unknown[]> = {
      talk_messages: [{ seq: 1, client_msg_id: "m1", role: "user", kind: "said", status: "received", text: "100% 날씨", cards: null, choices: null, meta: null, at: iso(clock), thread_id: "t1" },
        { seq: 2, client_msg_id: "m2", role: "user", kind: "said", status: "received", text: "날씨", cards: null, choices: null, meta: null, at: iso(clock), thread_id: "t-gone" }],
      talk_threads: [{ id: "t1", plan_key: "p1" }],
    };
    const client = { from(table: string) {
      const call = { table, ops: [] as Array<[string, unknown[]]> }; calls.push(call);
      const chain: Record<string, unknown> = {};
      for (const op of ["select", "eq", "neq", "in", "ilike", "like", "gte", "gt", "order", "limit"]) chain[op] = (...args: unknown[]) => { call.ops.push([op, args]); return chain; };
      chain.then = (resolve: (value: unknown) => void) => resolve({ data: rows[table] ?? [], error: null });
      return chain;
    } };
    const store = new SupabaseTalkHistoryStore(client as never);
    const hits = await store.search("OWNER", { text: "100%_날씨", limit: 5 });
    const messages = calls.find((call) => call.table === "talk_messages")!, threads = calls.find((call) => call.table === "talk_threads")!;
    assert.deepEqual(messages.ops.find(([op]) => op === "eq"), ["eq", ["owner_hash", "OWNER"]], "말 표는 계정부터");
    assert.deepEqual(threads.ops.find(([op]) => op === "eq"), ["eq", ["owner_hash", "OWNER"]], "대화 이름도 그 계정 것만");
    assert.ok(messages.ops.some(([op, args]) => op === "neq" && args[0] === "kind" && args[1] === "report"), "숨은 결과 차례 빼기");
    assert.ok(messages.ops.some(([op, args]) => op === "neq" && args[0] === "status" && args[1] === "sending"), "만드는 중 답 빼기");
    assert.deepEqual(messages.ops.find(([op]) => op === "ilike"), ["ilike", ["text", talkLikePattern("100%_날씨")]]);
    assert.equal(talkLikePattern("100%_날씨"), "%100\\%\\_날씨%", "손님이 쓴 % _ 는 글자 그대로");
    assert.deepEqual(hits.map((row) => [row.clientMsgId, row.planKey]), [["m1", "p1"]], "대화 줄이 없는 말(지워짐)은 뺀다");
  });

  await rule("b) 숨긴 것 제외 — 기준 시각 전 말 · 숨은 결과 차례 · 만드는 중 답은 찾기에 없다", async () => {
    const cut = new Date(clock);
    const { history } = fresh(cut);
    await history.record("A", "p1", said("old1", "예전 날씨 이야기", clock - 60_000));
    await history.record("A", "p1", said("new1", "오늘 날씨 이야기", clock + 60_000));
    await history.record("A", "p1", said("rep1", "숨은 날씨 결과 차례", clock + 60_000, { kind: "report", meta: { report: { runId: "r1" } } as never }));
    await history.record("A", "p1", answer("new1", "날씨 답을 쓰는 중", clock + 61_000, { status: "sending" }));
    const found = await history.search("A", "날씨");
    assert.deepEqual(found?.map((row) => row.clientMsgId), ["new1"]);
    // 같은 관문 — 서비스가 기준 시각을 저장소에도 넘기고(since), 받은 줄을 shown 으로 한 번 더 거른다
    const source = read("lib/talk/history.ts");
    assert.match(source, /search\(ownerHash: string, text: string[\s\S]{0,400}this\.shown\(await this\.store\.search\(ownerHash, \{[^}]*since: this\.hideBefore/, "찾기는 읽기 관문(shown)을 지난다");
    assert.match(source, /posted\(ownerHash: string[\s\S]{0,200}this\.shown\(await this\.store\.posted\(ownerHash, \{[^}]*since: this\.hideBefore/, "결과 알림도 같은 관문");
    assert.match(read("lib/visibility/hidden-before.ts"), /export function visibleAt/, "기준 시각 판단은 한 곳");
  });

  await rule("c) 한 줄 — 맞은 곳이 멀면 앞을 자르고 '… ' · 맞은 글자 자리 · 굵게 지움 · 큰/작은 글자 무시", () => {
    const near = searchSnippet("**날씨** 알려 줘", "날씨")!;
    assert.deepEqual([near.text.slice(near.hit[0], near.hit[1]), near.text.startsWith("…")], ["날씨", false], "굵게 표시는 지우고 앞은 그대로");
    const longText = `${"가".repeat(40)}목표 날씨`;
    const far = searchSnippet(longText, "날씨")!;
    assert.ok(far.text.startsWith("… "), "멀면 앞에 '… '");
    assert.equal(far.text.slice(far.hit[0], far.hit[1]), "날씨");
    assert.equal(far.hit[0] - "… ".length, TALK_SEARCH.lead, "맞은 곳 앞에 lead 글자만 남긴다");
    const mixed = searchSnippet("Hello WORLD", "world")!;
    assert.equal(mixed.text.slice(mixed.hit[0], mixed.hit[1]), "WORLD", "큰/작은 글자 무시, 글은 원래 꼴로");
    assert.equal(searchSnippet("날씨", "비"), null);
    assert.equal(searchSnippet("날씨", "   "), null);
    assert.equal(cleanSearchQuery(` 날씨\n${"x".repeat(200)}`).length, TALK_SEARCH.maxQuery, "찾는 말 상한");
  });

  await rule("c) 날짜 — 서울 시각 'M월 D일', 다른 해는 연도를 붙인다(실측 꼴)", () => {
    const at = Date.parse("2026-12-05T15:30:00Z");
    assert.equal(searchDateLabel(at, at), "12월 6일", "서울은 이미 다음 날");
    assert.equal(searchDateLabel("2025-03-01T03:00:00Z", at), "2025년 3월 1일");
    assert.equal(searchDateLabel("모름", at), "");
    assert.match(String(mv("talk-search/row.dateFormat")), /^M월 D일$/, "실측 꼴");
  });

  await rule("d) 누르면 그 말로 — 결과 주소 = 그 대화 + 그 말 번호, 사업 전 대화는 thread=new", () => {
    const business = talkJumpHref("plan_1", "m-1");
    const params = new URL(business, "https://x.invalid").searchParams;
    assert.deepEqual([new URL(business, "https://x.invalid").pathname, params.get("planId"), params.get(TALK_SEARCH.jumpParam)], ["/plan/talk", "plan_1", "m-1"]);
    const before = new URL(talkJumpHref(null, "m-2"), "https://x.invalid").searchParams;
    assert.deepEqual([before.get("planId"), before.get(TALK_SEARCH.threadParam), before.get(TALK_SEARCH.jumpParam)], [null, TALK_SEARCH.threadNew, "m-2"]);
    assert.ok(opensNewThread(before), "사업 전 대화를 연다(마지막 사업 대신)");
    assert.equal(new URL(talkJumpHref("p", "bad id<script>"), "https://x.invalid").searchParams.get(TALK_SEARCH.jumpParam), null, "모양이 틀린 말 번호는 싣지 않는다");
    assert.equal(readTalkJump(`?planId=p&${TALK_SEARCH.jumpParam}=m-1`), "m-1");
    assert.equal(readTalkJump(`?${TALK_SEARCH.jumpParam}=..%2F`), null);
  });

  await rule("d) 대화 화면 — 주소의 말 번호를 읽어 그 말까지 내려 가운데에 두고 잠깐 강조한다", () => {
    const talk = read("app/plan/talk/Talk.tsx"), extras = read("app/plan/talk/use-talk-extras.ts"), css = read("app/plan/talk/talk.module.css");
    assert.match(talk, /useTalkJump\(ready, messages, goTo\);/, "대화 화면이 부른다(말로 가는 한 길 goTo 와 함께 — scripts/rule-talk-stick.test.ts 5)");
    assert.match(talk, /const wanted = params\.get\("planId"\) \?\? \(fresh \|\| opensNewThread\(params\) \|\| homeSay \? null : lastPlan\(\)\);/, "사업 전 대화 결과는 마지막 사업으로 가지 않는다(첫 화면에서 쓴 새 사업 이야기도 — scripts/home-input-to-talk.test.ts)");
    assert.match(talk, /className=\{styles\.mine\} data-side="me" data-talk-id=\{message\.id\}/, "손님 말에도 말 번호(손님 말 결과로도 간다)");
    assert.match(talk, /data-talk-message="assistant" data-talk-id=\{message\.id\}/, "AI 말 번호");
    const hook = extras.slice(extras.indexOf("export function useTalkJump"));
    assert.match(hook, /readTalkJump\(window\.location\.search\)/, "첫 그리기 전에 주소를 읽는다(대화 화면이 주소를 바꾸기 전)");
    assert.match(hook, /params\.delete\(TALK_SEARCH\.jumpParam\); params\.delete\(TALK_SEARCH\.threadParam\);/, "주소에서 지운다(새로 고침 · 뒤로 가기로 다시 내려가지 않게)");
    assert.match(hook, /messages\.some\(\(message\) => message\.id === id\)/, "그 말이 들어올 때까지(서버 기록 합치기) 기다린다");
    assert.match(hook, /useLandOnce\(ready, [^;]*"data-talk-jumped", TALK_SEARCH\.highlightMs\);/, "같은 한 내리기로 — 잠깐 강조 후 지운다");
    assert.match(hook, /go\(node\);/, "넘겨받은 한 길로 간다");
    assert.match(read("app/plan/talk/talk-stick.ts"), /node\.scrollIntoView\(\{ block: "center" \}\)/, "가운데로(talk-stick.ts goToMessage)");
    assert.match(hook, /setAttribute\(mark, ""\)[\s\S]*removeAttribute\(mark\), clearMs\)/, "표시를 달고, 시간이 있으면 지운다");
    assert.equal(TALK_SEARCH.highlightMs, mv("talk-search/jump.highlight"));
    const lit = decl(css, ".mine[data-talk-jumped] .me, .turn[data-talk-jumped] .ai");
    assert.equal(lit.outline, `${E.corner.small[0]} solid var(--app-focus-ring)`, "강조 테 — 2026-12-25 새 모양부터 실측 파랑 대신 초점 테와 같은 토큰(두 테마)");
  });

  await rule("d) 그 말로 내려가는 길은 하나 — 보관함 '대화에서 보기'와 대화 찾기가 같은 내리기를 쓰고, 서버 기록이 합쳐져 말이 늘어도 잡은 내리기를 지우지 않는다", () => {
    // 2026-12-06: 서버 기록이 켜진 미리보기에서 '대화에서 보기'가 말풍선에 닿지 못했다 — 기다리는 0.4초 사이 서버 기록 합치기로 말 목록이 바뀌면 effect 정리가 타이머를 지웠고, 한 번 했다는 표시 때문에 다시 걸지 않았다
    const extras = read("app/plan/talk/use-talk-extras.ts");
    const body = (name: string) => { const at = extras.indexOf(`function ${name}(`); assert.ok(at >= 0, `${name} 가 있다`); const next = extras.indexOf("\nexport function ", at + 1), last = extras.indexOf("\nfunction ", at + 1); return extras.slice(at, Math.min(...[next, last, extras.length].filter((n) => n > 0))); };
    for (const name of ["useTalkFind", "useTalkJump"]) {
      const hook = body(name);
      assert.match(hook, /useLandOnce\(ready, /, `${name} 는 같은 한 내리기를 쓴다`);
      assert.doesNotMatch(hook, /scrollIntoView|setTimeout/, `${name} 가 따로 내리거나 타이머를 걸지 않는다`);
    }
    // 2026-12-13: 내리는 곳은 대화 화면의 한 길(talk-stick.ts goToMessage — 붙음을 먼저 푼다)로 옮겼다. 여전히 한 군데
    assert.doesNotMatch(extras, /scrollIntoView\(/, "여기서 직접 내리지 않는다");
    assert.equal(read("app/plan/talk/talk-stick.ts").match(/\.scrollIntoView\(/g)?.length, 1, "내리는 곳은 한 군데");
    const land = body("useLandOnce");
    assert.match(land, /useEffect\(\(\) => \(\) => \{ for \(const timer of timers\.current\) window\.clearTimeout\(timer\); \}, \[\]\);/, "타이머는 떠날 때만 멈춘다");
    const schedule = land.slice(land.indexOf("done.current = true"));
    assert.doesNotMatch(schedule.slice(0, schedule.indexOf("}, [")), /return \(\) =>/, "말 목록이 바뀔 때 잡은 타이머를 지우지 않는다");
    assert.match(land, /if \(!ready \|\| !id \|\| done\.current\) return;/, "그 말이 보일 때까지 기다렸다가 한 번만");
    // 2026-12-07 PR 검사: 말이 기록에 있어도 0.4초에 말풍선이 아직 그려지지 않았으면 그대로 포기했다 — 정해진 횟수까지 다시 본다
    assert.match(land, /if \(!node\) \{ if \(tries > 1\) land\(tries - 1\); return; \}/, "말풍선이 아직 없으면 포기하지 않고 다시 본다");
    assert.match(extras, /const LAND_TRIES = \d+;/, "다시 보는 횟수는 한 곳");
  });

  await rule("e) 최신으로 단추 — 위로 올려 읽는 동안만 · 누름 칸 48 안 흰 원 36 · 오른 6 · 입력창 위 3 · 꺾쇠 20", () => {
    const css = read("app/plan/talk/talk.module.css"), talk = read("app/plan/talk/Talk.tsx");
    const button = decl(css, ".latest"), circle = decl(css, ".latest::before"), icon = decl(css, ".latest svg");
    assert.deepEqual([button.width, button.height, button.right, button.bottom, button.color], [px("talk/latest.size"), px("talk/latest.size"), px("talk/latest.right"), px("talk/latest.bottom"), hex("talk/latest.iconColor")]);
    assert.deepEqual([circle.width, circle.height, circle["border-radius"]], [px("talk/latest.circle"), px("talk/latest.circle"), "50%"]);
    assert.match(circle.border, new RegExp(`1px solid ${hex("talk/latest.border")}`));
    assert.deepEqual([icon.width, icon.height], [px("talk/latest.icon"), px("talk/latest.icon")]);
    // 새 답이 와 있으면 그 자리에 새 답 알약(#740 talk-bubble-delivery) — 둘 다 아래에 있지 않을 때만, 누르면 맨 아래로
    assert.match(talk, /\{away && \(fresh \? <TalkNewAnswer [^}]*\} onOpen=\{latest\} \/> : <button type="button" className=\{styles\.latest\}[^>]*onClick=\{latest\}/, "아래에 있지 않을 때만 · 누르면 맨 아래로");
    assert.match(talk, /const latest = \(\) => \{[^}]*node\.scrollTo\(\{ top: node\.scrollHeight/, "맨 아래로 내린다");
    assert.match(talk, /setAway\(!stick\.current\)/, "찾기로 옛 말에 내려와 아래에서 멀면 단추가 뜬다");
  });

  await rule("f) 빈 · 불러오는 중 — 쓰기 전 → 찾는 중 → 결과 / 없음 / 못 찾음, 앞 결과는 새 결과까지 그대로", () => {
    const hit = { id: "m1", planId: null, place: "대화", role: "user" as const, text: "날씨", hit: [0, 2] as [number, number], at: iso(clock) };
    assert.deepEqual([
      talkSearchView({ query: "  ", pending: false, failed: false, results: null }),
      talkSearchView({ query: "날", pending: true, failed: false, results: null }),
      talkSearchView({ query: "날씨", pending: true, failed: false, results: [hit] }),
      talkSearchView({ query: "날씨", pending: false, failed: false, results: [] }),
      talkSearchView({ query: "날씨", pending: false, failed: true, results: null }),
    ], ["idle", "loading", "list", "empty", "failed"]);
    assert.deepEqual(readSearchHits({ enabled: true, results: [hit, { ...hit, id: "bad id" }, { ...hit, hit: [1, 9] }, { ...hit, role: "system" }] })?.map((row) => row.id), ["m1"], "모양이 틀린 줄은 버린다");
    assert.equal(readSearchHits({ enabled: false }), null, "서버 기록이 꺼져 있으면 못 찾음");
    assert.equal(readSearchHits(null), null);
    const screen = read("app/plan/talk/search/TalkSearch.tsx");
    assert.match(screen, /window\.setTimeout\(async \(\) => \{[\s\S]*?\}, TALK_SEARCH\.debounceMs\)/, "쓰는 동안 기다렸다가 찾는다");
    assert.match(screen, /return \(\) => \{ window\.clearTimeout\(timer\); control\.abort\(\); \};/, "늦게 온 옛 답은 버린다");
    assert.match(screen, /setFound\(\(last\) => \(\{ \.\.\.last, failed: false, pending: true \}\)\)/, "찾는 동안 앞 결과를 지우지 않는다");
    for (const view of ["idle", "loading", "empty", "failed"] as const) assert.ok(TALK_SEARCH_TEXT[view].trim(), `${view} 글`);
    assert.equal(new Set([TALK_SEARCH_TEXT.idle, TALK_SEARCH_TEXT.loading, TALK_SEARCH_TEXT.empty, TALK_SEARCH_TEXT.failed]).size, ["idle", "loading", "empty", "failed"].length, "상태마다 다른 글");
    assert.equal(mv("talk-search/states.look"), "쓰기 전 모양", "찾는 중 · 없음 · 못 찾음은 쓰기 전 모양(대입)");
    assert.equal(TALK_SEARCH.debounceMs, mv("talk-search/debounce")); assert.equal(TALK_SEARCH.limit, mv("talk-search/limit")); assert.equal(TALK_SEARCH.lead, mv("talk-search/row.lead"));
  });

  await rule("g) 문 · 길 — 대화와 같은 문 · 다른 사이트 막기 · 찾는 말은 본문으로 · 서랍 돋보기 → 찾기 화면", () => {
    const route = read("app/api/talk/search/route.ts");
    assert.match(route, /export async function POST\(request: Request\)/);
    assert.doesNotMatch(route, /export async function GET/, "찾는 말을 주소(?q=)에 싣지 않는다 — 접속 기록에 남지 않게");
    assert.match(route, /const cross = crossSiteBlocked\(request\);\s*if \(cross\) return cross;/);
    assert.match(route, /talkGate\(await talkIdentity\(\), \{ isOperator: agentDeps\.isOperator \}\)/, "/api/talk 와 같은 문(손님에게 열면 로그인한 모든 계정)");
    assert.match(route, /const ownerHash = checked\.identity\.ownerHash;\s*const rows = await history\.search\(ownerHash, query, TALK_SEARCH\.limit\);/, "로그인한 계정으로만 찾는다");
    assert.doesNotMatch(route, /\.store\b|searchParams\.get\("owner|body\.owner/, "저장소 직접 · 손님이 보낸 계정 없음");
    assert.match(route, /loadBusiness\(talkStore, ownerHash, planKey\)/, "대화 이름은 그 계정의 사업에서 — 없는 사업의 말은 뺀다");
    assert.doesNotMatch(route, /isOperator\s*\?|operatorOnly|gate\.operator/, "운영자만으로 묶지 않는다(2026-12-06 사장님 '그냥 다 열어')");
    const screen = read("app/plan/talk/search/TalkSearch.tsx");
    assert.match(screen, /fetch\(TALK_SEARCH\.api, \{ method: "POST"[^)]*body: JSON\.stringify\(\{ q: clean \}\)/);
    assert.match(screen, /href=\{talkJumpHref\(row\.planId, row\.id\)\}/, "결과 줄 → 그 대화 그 말");
    const page = read("app/plan/talk/search/page.tsx");
    assert.match(page, /const gate = await talkPageGate\(\);\s*if \(!gate\.ok\) \{ if \(gate\.why === "login"\) return <TalkSideLogin[^;]*; notFound\(\); \}\s*return <TalkSearch \/>;/, "대화 화면과 같은 문 · 운영자 조건 없음");
    const nav = read("app/plan/talk/TalkNav.tsx");
    assert.match(nav, /<Link href=\{TALK_SEARCH\.path\} className=\{styles\.drawerSearch\} aria-label=\{TALK_SEARCH_TEXT\.open\} data-talk-search-open="">/, "서랍 이름 옆 돋보기");
    assert.equal(TALK_SEARCH.path, "/plan/talk/search");
  });

  await rule("h) 화면 값 — 찾기 칸 · 결과 줄 · 상태 · 서랍 돋보기가 실측 표와 같다", () => {
    const css = read("app/plan/talk/search/search.module.css"), frame = read("app/plan/talk/frame.module.css");
    const page = decl(css, ".page"), field = decl(css, ".field"), fieldIcon = decl(css, ".field > svg"), input = decl(css, ".input"), bar = decl(css, ".bar");
    assert.equal(page.background, hex("talk-search/page.background"));
    assert.deepEqual([field.height, field["border-radius"], field.background], [px("talk-search/field.height"), "var(--ui-r)", hex("talk-search/field.background")]);
    assert.deepEqual([fieldIcon.width, fieldIcon.left, fieldIcon.color], [px("talk-search/field.icon"), px("talk-search/field.iconLeft"), hex("talk-search/field.iconColor")]);
    assert.ok(input.padding.startsWith(`0 ${px("talk-search/field.textLeft")} 0 ${px("talk-search/field.textLeft")}`), "글 왼끝 44(오른쪽은 지우기 원 자리)");
    assert.deepEqual([input["font-size"], input.color], [px("talk-search/field.text"), hex("talk-search/field.textColor")]);
    assert.equal(decl(css, ".input::placeholder").color, hex("talk-search/field.placeholder"));
    assert.equal(bar.gap, px("talk-search/close.gap"));
    assert.ok(bar.padding.endsWith(` ${px("talk-search/field.left")} calc(env(safe-area-inset-bottom) + ${px("talk-search/field.bottom")})`), "좌우 16 · 아래 16(홈 막대 자리 위)");
    assert.equal(px("talk-search/field.left"), px("talk-search/close.right"), "좌우 같은 여백(실측)");
    const close = decl(css, ".close"), closeIcon = decl(css, ".close svg");
    assert.deepEqual([close.width, close.height, closeIcon.width], [px("talk-search/close.size"), px("talk-search/close.size"), px("talk-search/close.icon")]);
    const clearDot = decl(css, ".clear::before"), clearIcon = decl(css, ".clear svg"), clear = decl(css, ".clear");
    assert.deepEqual([clearDot.width, clearDot.background, clearIcon.width], [px("talk-search/clear.size"), hex("talk-search/clear.background"), px("talk-search/clear.icon")]);
    assert.equal(parseFloat(clear.right) + (parseFloat(clear.width) - parseFloat(clearDot.width)) / 2, mv("talk-search/clear.right"), "지우기 원 오른끝 → 알약 오른끝");
    const row = decl(css, ".row"), title = decl(css, ".title"), hit = decl(css, ".hit"), meta = decl(css, ".meta"), metaIcon = decl(css, ".meta svg"), divider = decl(css, ".item:not(:last-child)::after");
    assert.deepEqual([row.height, row.margin, row.padding], [px("talk-search/row.height"), `0 ${px("talk-search/row.side")}`, `${px("talk-search/row.titleTop")} ${mv("talk-search/row.textSide") - mv("talk-search/row.side")}px 0`]);
    assert.deepEqual([title["font-size"], hit.color, meta["font-size"], meta.color, meta.gap, metaIcon.width], [px("talk-search/row.title"), "var(--ui-accent)", px("talk-search/row.meta"), hex("talk-search/row.metaColor"), px("talk-search/row.metaGap"), px("talk-search/row.metaIcon")]);
    // 맞은 글자 = 새 모양 강조색(lib/look/editorial.json) + 굵게 — 색만으로 알리지 않는다
    assert.equal(hit["font-weight"], "700"); assert.ok(read("components/workspace-theme.module.css").includes(`--ui-accent: ${E.tokens["--ui-accent"]};`), "토큰 --ui-accent");
    assert.equal(row.color, hex("talk-search/row.titleColor"));
    assert.deepEqual([divider.background, divider.margin], [hex("talk-search/row.divider"), `0 ${px("talk-search/row.dividerSide")}`]);
    assert.match(decl(css, ".list")["padding-top"], new RegExp(`\\+ ${12 + mv("talk-search/list.top")}px\\)$`), "첫 줄은 머리줄 원 위끝 자리 아래 8");
    const state = decl(css, ".state"), stateIcon = decl(css, ".state svg"), stateText = decl(css, ".state p");
    assert.deepEqual([state.gap, state.color, stateIcon.width, stateText["font-size"]], [px("talk-search/empty.gap"), hex("talk-search/empty.color"), px("talk-search/empty.icon"), px("talk-search/empty.text")]);
    const drawer = decl(frame, ".drawerSearch"), drawerIcon = decl(frame, ".drawerSearch svg"), head = decl(frame, ".drawerHead");
    assert.deepEqual([drawer.width, drawer.height, drawer.color, drawerIcon.width], [px("talk-search/drawer.button"), px("talk-search/drawer.button"), hex("talk-search/drawer.iconColor"), px("talk-search/drawer.icon")]);
    assert.ok(head.padding.startsWith(`0 ${px("talk-search/drawer.right")} `), "서랍 오른끝에서 20");
    assert.equal(mv("talk-search/page.tabs"), "없음");
    assert.doesNotMatch(read("app/plan/talk/search/TalkSearch.tsx"), /TalkFrame|TalkTabBar/, "찾기 화면에는 머리줄 · 아래 탭 줄이 없다");
    assert.match(read("app/plan/talk/search/TalkSearch.tsx"), /data-screen-bg="gray"/, "바탕(앱 상태 표시줄 자리도) 회색");
  });

  if (failures.length) { console.log(`\n${failures.length}개 대화 찾기 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\ntalk-search: 자기 계정 것만 · 숨긴 것 제외 · 한 줄 · 날짜 · 누르면 그 말로 · 최신으로 단추 · 빈/불러오는 중 · 문 · 화면 값 통과");
}

void main();
