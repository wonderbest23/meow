import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";

/*
 * 규칙 — 대화 안 '생각하는 중' 덩어리(2026-12-06 사장님: "[참고 앱]은 상단에 진행중이 뜨잖아. 우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼").
 *   1) 일이 도는 동안 진행은 대화 안 덩어리에만 있고 머리줄에는 없다(머리줄에는 이름 알약만 · 대화 맨 아래 점 셋도 덩어리가 대신한다)
 *   2) 끝나면 접히고(기본) 누르면 펼쳐진다 — 'N초 동안 생각함' · '멈춤' · '끝내지 못함'
 *   3) 단계 글에 주소의 쿼리 값 · 비밀 값 · 내부 오류 원문이 없다(사이트 이름 · 하는 일만)
 *   4) 다시 열어도 남는다 — AI 답의 덩어리는 서버 기록 meta · 이 기기 기록에, 맡긴 일의 걸음은 일 카드(서버 기록 cards · 이 기기 기록)에
 *   5) 승인 · 선택 카드가 뜨면 '확인을 기다리는 중'에서 멈추고 카드는 덩어리 아래에 따로 온다
 *   6) 생김새 값은 우리 것 표(lib/look/ours.json) 한 곳 — 부품 CSS 에 숫자 · 색을 직접 적지 않는다. 실측 표에서 빌린 값은 그 값 그대로
 * 화면 쪽(실제 크롬 · 가짜 AI): scripts/ui-rules.d/thinking-in-chat.mjs
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const T0 = Date.parse("2026-12-06T09:00:00Z");

async function main() {
  type Thinking = typeof import("../lib/talk/thinking");
  const T = await import("../lib/talk/thinking").catch(() => null) as Thinking | null;
  const need = () => { if (!T) throw new Error("lib/talk/thinking.ts 가 없어요(생각하는 중 덩어리의 한 곳)"); return T; };
  type Msg = import("../lib/talk/protocol").TalkMessage;
  type Card = import("../lib/talk/protocol").TalkCard;

  /* 장면 — 손님이 "예스24 베스트셀러 1~5위 알려 줘" → AI 가 일을 맡김 → 걸음 → 승인 카드 → 이어서 → 끝 → 결과 차례 */
  const scene = () => {
    const t = need();
    const said: Msg = { id: "u1", role: "user", text: "예스24 베스트셀러 1~5위 알려 줘", at: T0 };
    let reply: Msg = { id: "u1-a", role: "assistant", text: "", at: T0 + 1, thinking: t.thinkingStart(T0 + 1) };
    const events: import("../lib/talk/protocol").TalkEvent[] = [
      { type: "activity", state: "thinking", label: "생각 중…" },
      { type: "activity", state: "tool", label: "명령 실행 중", tool: "start_work" },
      { type: "card", card: { kind: "work", id: "w1", title: "베스트셀러 보기", line: "", goal: "베스트셀러", runId: "run1", startUrl: "https://www.yes24.com/main?ref=abc" } },
      { type: "activity", state: "thinking", label: "생각 중…", typing: true },
      { type: "text", text: "예스24에서 찾아볼게요." },
    ];
    events.forEach((event, i) => {
      reply = t.thinkingOn(reply, event, T0 + 100 * (i + 1));
      if (event.type === "card") reply = { ...reply, cards: [...(reply.cards ?? []), event.card] };
      if (event.type === "text") reply = { ...reply, text: reply.text + event.text };
    });
    reply = t.thinkingEnd(reply, T0 + 1_000);
    return { said, reply };
  };
  const workCard = (messages: Msg[]) => messages.flatMap((message) => message.cards ?? []).find((card) => card.kind === "work") as Extract<Card, { kind: "work" }>;
  const patchWork = (messages: Msg[], patch: { run?: unknown; at?: number; outcome?: unknown }, now: number): Msg[] => {
    const t = need();
    const change = t.workPatchOf(workCard(messages), patch as never, now);
    return change ? messages.map((message) => ({ ...message, ...(message.cards ? { cards: message.cards.map((card) => (card.kind === "work" ? { ...card, ...change } as Card : card)) } : {}) })) : messages;
  };
  const steps = (...items: Array<[number, "agent" | "human" | "system", string]>) => items.map(([n, by, text]) => ({ n, at: T0 + n, by, text }));

  await rule("1) 일이 도는 동안 진행은 대화 안 덩어리에만 — 머리줄에는 진행 글이 없다(이름 알약만)", () => {
    const frame = read("app/plan/talk/TalkFrame.tsx"), talk = read("app/plan/talk/Talk.tsx");
    assert.ok(!/status\?: ReactNode/.test(frame), "머리줄 틀(TalkFrame)이 진행 글(status)을 받아요 — 진행은 대화 안 덩어리에만");
    assert.match(frame, /working\?: boolean/, "머리줄 틀은 '일하는 중인가'만 받는다(이름 알약)");
    for (const name of readdirSync(new URL("../app/plan/talk/", import.meta.url)).filter((file) => file.endsWith(".tsx"))) {
      assert.ok(!/data-talk-activity/.test(read(`app/plan/talk/${name}`)), `app/plan/talk/${name}: 머리줄 상태 한 줄(data-talk-activity)이 남아 있어요`);
    }
    assert.ok(!/data-talk-working-dots|data-talk-typing/.test(talk), "대화 맨 아래 점 셋 · 답 앞 점 셋은 덩어리가 대신한다");
    const thread = talk.slice(talk.indexOf("data-talk-thread"), talk.indexOf("{chips &&"));
    assert.match(thread, /<TalkThinkingBlock/, "덩어리는 대화 칸(data-talk-thread) 안에 그린다");
    const t = need();
    const { said, reply } = scene();
    const live = t.thinkingPlan([said, { ...reply, cards: undefined, thinking: { ...reply.thinking!, endedAt: undefined, end: undefined } }], { streaming: reply.id });
    assert.equal(live.top.get(reply.id)?.state, "live", "보낸 직후 덩어리가 AI 답 자리에서 돈다");
    assert.equal(live.top.get(reply.id)?.lines[0]?.text, t.THINKING_WORDS.ask, "첫 줄 '부탁 읽는 중'");
    // 맡긴 일이 돌면 — 일을 맡긴 차례의 덩어리가 일 카드 덩어리로 합쳐져 그 자리에서 자란다
    let messages = patchWork([said, reply], { run: { status: "running", steps: steps([1, "system", "베스트셀러 보기 작업을 시작했어요"], [2, "agent", "사이트에 접속했어요"], [3, "agent", "'베스트셀러'을(를) 눌렀어요"]) } }, T0 + 5_000);
    const plan = t.thinkingPlan(messages, {});
    assert.equal(plan.top.has(reply.id), false, "일을 맡긴 차례는 위에 따로 그리지 않는다(한 덩어리)");
    const block = plan.work.get("w1");
    assert.equal(block?.state, "live");
    assert.deepEqual(block?.lines.map((line) => line.text), ["부탁 읽는 중", "일 맡기는 중", "yes24.com 여는 중", "'베스트셀러' 누르는 중"]);
    assert.ok(t.workPlaceAt(workCard(messages)) >= T0 + 5_000, "새 걸음이 오면 일 카드(와 덩어리)는 대화 맨 아래로 내려온다");
    // 위로 올라오던 한 줄 — 일 카드 덩어리가 돌면 따로 없다 · 전화 · 줄 서기처럼 덩어리가 없으면 대화 맨 아래 한 덩어리로
    assert.equal(t.thinkingPlan(messages, { line: "웹 둘러보는 중" }).extra, null);
    assert.equal(t.thinkingPlan([said], { line: "명령 실행 중", calling: true }).extra?.lines[0]?.text, t.THINKING_WORDS.call);
    assert.equal(t.thinkingPlan([said], { line: "준비하는 중" }).extra?.state, "live");
    messages = patchWork(messages, { run: { status: "running", steps: steps([4, "agent", "화면을 내렸어요"], [5, "agent", "화면을 내렸어요"]) } }, T0 + 6_000);
    assert.equal(t.thinkingPlan(messages, {}).work.get("w1")?.lines.filter((line) => line.text === "화면 내려 보는 중").length, 1, "같은 줄이 이어지면 한 번만");
    // 엔진이 도구 이름을 싣는다(덩어리 한 줄 표를 고르는 데 — AI 가 지은 말 · 영문 이름은 화면에 안 나간다)
    assert.match(read("lib/talk/engine.ts"), /emit\(\{ type: "activity", state: "tool", label: tool\.activity, tool: call\.name \}\)/);
    assert.ok(Object.values(t.THINKING_TOOL_WORDS).every((word) => /[가-힣]/.test(word) && !/[a-z_]{3,}/.test(word)), "도구 표는 쉬운 한국어");
    // AI 가 부를 수 있는 도구(lib · app 의 status: "ready" 도구 정의 전부)마다 덩어리 한 줄이 표에 있다 — 새 도구가 뭉뚱그린 '할 일 처리하는 중'으로 새지 않게(2026-12-06 캡처: 연결 카드 도구)
    const toolNames = new Set<string>();
    const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true }).flatMap((entry) => (entry.isDirectory() ? walk(`${dir}/${entry.name}`) : /\.tsx?$/.test(entry.name) ? [`${dir}/${entry.name}`] : []));
    for (const file of [...walk("lib"), ...walk("app")]) {
      const source = read(file);
      for (const hit of source.matchAll(/name:\s*(?:"([a-z_]+)"|([A-Z_]+)),\s*status:\s*"ready"/g)) {
        const name = hit[1] ?? source.match(new RegExp(`(?:export )?const ${hit[2]} = "([a-z_]+)"`))?.[1];
        assert.ok(name, `${file}: 도구 이름 상수 ${hit[2]} 를 못 읽었어요`);
        toolNames.add(name);
      }
    }
    assert.ok(toolNames.size >= 20 && toolNames.has("start_work") && toolNames.has("need_connection"), `도구 정의를 다 찾았다(${toolNames.size}개)`);
    const missing = [...toolNames].filter((name) => !t.THINKING_TOOL_WORDS[name]);
    assert.deepEqual(missing, [], `덩어리 한 줄이 없는 도구: ${missing.join(", ")}`);
  });

  await rule("2) 끝나면 접히고(기본) 누르면 펼쳐진다 — 'N초 동안 생각함' · 멈춤 · 끝내지 못함", () => {
    const t = need();
    const { said, reply } = scene();
    let messages = patchWork([said, reply], { run: { status: "running", steps: steps([1, "agent", "사이트에 접속했어요"]) } }, T0 + 5_000);
    messages = patchWork(messages, { at: T0 + 40_000, outcome: { status: "done", line: "1~5위를 모았어요" }, run: { status: "done", steps: steps([2, "agent", "목록을 읽었어요"]) } }, T0 + 40_000);
    const notice: Msg = { id: "r1", role: "user", text: "결과", at: T0 + 40_001, report: { runId: "run1" } };
    let answer: Msg = { id: "r1-a", role: "assistant", text: "", at: T0 + 40_002, thinking: t.thinkingStart(T0 + 40_002, "report") };
    assert.equal(t.thinkingPlan([...messages, notice], { busy: new Set(["r1"]) }).work.get("w1")?.state, "live", "결과 차례가 줄 서 있으면 아직 도는 중");
    assert.equal(t.thinkingPlan([...messages, notice, answer], { streaming: "r1-a" }).work.get("w1")?.state, "live", "결과를 정리하는 동안도 같은 덩어리에서");
    answer = t.thinkingOn({ ...answer, text: "1위는 …" }, { type: "text", text: "1위는 …" }, T0 + 42_000);
    const done = t.thinkingPlan([...messages, notice, answer], {}).work.get("w1")!;
    assert.equal(done.state, "done");
    assert.equal(t.thinkingPlan([...messages, notice, answer], {}).top.has("r1-a"), false, "결과 차례도 같은 덩어리(위에 따로 없음)");
    assert.equal(t.thinkingHead(done), "42초 동안 생각함", "맡긴 차례부터 결과를 말하기 시작할 때까지");
    assert.ok(done.lines.some((line) => line.text === t.THINKING_WORDS.report), "결과 정리하는 중 줄도 같은 덩어리에");
    // 접힘이 기본 — 도는 동안은 펼침, 끝나는 순간 접힘, 손님이 누르면 뒤집힘
    assert.equal(t.thinkingOpenNext(false, null, "live"), true, "도는 중 처음 그리면 펼침");
    assert.equal(t.thinkingOpenNext(false, null, "done"), false, "끝난 덩어리를 처음 그리면(다시 열었을 때) 접힘");
    assert.equal(t.thinkingOpenNext(true, "live", "done"), false, "끝나는 순간 접힌다");
    assert.equal(t.thinkingOpenNext(true, "done", "done"), true, "끝난 뒤 손님이 펼친 것은 그대로");
    assert.equal(t.thinkingOpenNext(false, "waiting", "live"), false, "도는 동안 손님이 접은 것은 그대로");
    const block = read("app/plan/talk/TalkThinking.tsx");
    assert.match(block, /aria-expanded=\{open\}/, "머리 글은 펼침 상태를 알리는 단추");
    assert.match(block, /onClick=\{\(\) => setOpen\(\(value\) => !value\)\}/, "누르면 펼치고 접는다");
    assert.match(block, /\{open && <ol/, "접혀 있으면 단계 목록을 그리지 않는다");
    assert.match(block, /thinkingOpenNext\(/, "펼침 규칙은 한 곳(lib/talk/thinking.ts)");
    // 멈춤 · 실패
    const stopped = patchWork([said, reply], { at: T0 + 9_000, outcome: { status: "stopped", line: "멈췄어요" }, run: { status: "stopped", steps: [] } }, T0 + 9_000);
    assert.equal(t.thinkingHead(t.thinkingPlan(stopped, {}).work.get("w1")!), "멈춤 · 9초");
    const failed = patchWork([said, reply], { at: T0 + 72_000, outcome: { status: "failed", line: "못 했어요" }, run: { status: "failed", steps: [] } }, T0 + 72_000);
    assert.equal(t.thinkingHead(t.thinkingPlan(failed, {}).work.get("w1")!), "끝내지 못함 · 1분 12초");
    // 말로 멈춘 일(stopped 소식 — 덩어리 없이 결과만 적힌 카드)도 멈춤
    const told = [said, { ...reply, cards: reply.cards?.map((card) => (card.kind === "work" ? { ...card, outcome: { status: "stopped" as const, line: "멈췄어요" } } : card)) }];
    assert.equal(t.thinkingPlan(told, {}).work.get("w1")?.state, "stopped");
    // AI 답만 있는 차례 — 실패면 끝내지 못함
    const plain: Msg = t.thinkingEnd({ id: "u2-a", role: "assistant", text: "지금은 답하지 못했어요.", at: T0, failed: true, thinking: t.thinkingStart(T0) }, T0 + 3_000);
    assert.equal(t.thinkingHead(t.thinkingPlan([plain], {}).top.get("u2-a")!), "끝내지 못함 · 3초");
  });

  await rule("3) 단계 글에 주소의 쿼리 값 · 비밀 값 · 내부 오류 원문이 없다 — 사이트 이름 · 하는 일만", async () => {
    const t = need();
    const leaks = ["query=", "token", "sid=", "eyJ", "@", "hunter2", "900101", "4111", "sk-ant", "TypeError", "ECONNREFUSED", "ERR_", "stack", "?"];
    const bad = [
      "https://www.yes24.com/Product/Search?query=%EC%B1%85&token=abc123def456ghi789 여는 중",
      "'https://shop.example.com/login?sid=12345abcdef67890xyz&next=/my' 칸을 채웠어요",
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJlc2lnbg 을(를) 넣었어요",
      "owner@example.com 으로 보냈어요",
      "비밀번호는 hunter22 넣었어요",
      "주민번호 900101-1234567 채웠어요",
      "카드 4111 1111 1111 1111 넣었어요",
      "열쇠 sk-ant-api03-abcdefghijklmnop1234 넣었어요",
      "TypeError: Cannot read properties of undefined (reading 'x') 때문에 멈췄어요",
      "연결 실패 connect ECONNREFUSED 127.0.0.1:443",
      "페이지 열기 실패 net::ERR_CONNECTION_REFUSED",
      "    at Object.<anonymous> (/srv/run.js:10:5) 에서 멈췄어요",
      "주소 끝 ?code=abcd&state=xyz 확인했어요",
    ];
    for (const raw of bad) for (const text of [t.thinkingLine(raw), t.stepWord(raw)]) {
      if (text === null) continue;
      const hit = leaks.find((leak) => text.includes(leak));
      assert.equal(hit, undefined, `'${raw}' → '${text}' 에 '${hit}'가 남았어요`);
      assert.ok(text.length <= t.THINKING_LIMITS.chars, `한 줄 ${t.THINKING_LIMITS.chars}자까지: ${text}`);
    }
    assert.equal(t.thinkingLine("https://www.yes24.com/main?ref=abc 여는 중"), "yes24.com 여는 중", "주소는 사이트 이름만");
    // 시스템 · 손님 걸음은 넣지 않는다(멈춘 까닭 원문 · 결제 확인 번호 · 손님 답)
    const thinking = t.workThinking(undefined, { status: "running", steps: steps([1, "system", "안전 규칙에 막혀서 멈췄어요: 금액 칸이 바뀌었어요"], [2, "system", "결제 확인 번호 20261206-0001"], [3, "human", "'2시'을(를) 골랐어요"], [4, "agent", "'다음'을(를) 눌렀어요"]) }, T0);
    assert.deepEqual(thinking.lines.map((line) => line.text), ["'다음' 누르는 중"]);
    // 붙여 쓴 말(접속했어요 · 확인했어요 · 알아봤어요)은 붙여 둔다 — '접속 하는 중'처럼 띄우지 않는다(2026-12-06 캡처에서 발견)
    assert.deepEqual(["신청 사이트에 접속했어요", "가격을 확인했어요", "주차 자리를 알아봤어요"].map((raw) => t.stepWord(raw)), ["신청 사이트에 접속하는 중", "가격을 확인하는 중", "주차 자리를 알아보는 중"]);
    // 저장된 덩어리도 믿지 않는다 — 기기 · 서버에서 읽을 때 줄 글을 다시 거른다
    const tampered = t.cleanThinking({ startedAt: T0, lines: [{ text: bad[0], at: T0 }, { text: bad[4], at: T0 }, { text: "목록 읽는 중", at: T0 }] });
    assert.deepEqual(tampered?.lines.map((line) => line.text), ["yes24.com 여는 중", "목록 읽는 중"]);
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    const stored = cleanTalkMessages([{ id: "a", role: "assistant", text: "답", at: T0, thinking: { startedAt: T0, lines: [{ text: bad[1], at: T0 }] } }]);
    assert.ok(!JSON.stringify(stored).includes("sid="), "이 기기 기록에도 쿼리 값이 남지 않는다");
  });

  await rule("4) 다시 열어도 남는다 — 서버 기록(답 meta · 일 카드) · 이 기기 기록 · 합치기", async () => {
    const t = need();
    const { TalkHistory, MemoryTalkHistoryStore, talkTurnRecorder, rowToMessage } = await import("../lib/talk/history");
    const { mergeTalk } = await import("../lib/talk/history-sync");
    const { cleanTalkMessages } = await import("../lib/talk/storage");
    let clock = T0;
    const now = () => clock;
    const store = new MemoryTalkHistoryStore(now), history = new TalkHistory(store, { now, log: () => undefined });
    const recorder = talkTurnRecorder(history, "A", { planId: "p1", clientMsgId: "m1", message: "날씨 알려 줘" }, "날씨 알려 줘", now)!;
    await recorder.begin();
    for (const event of [{ type: "activity", state: "thinking", label: "생각 중…" }, { type: "activity", state: "tool", label: "웹 검색 중", tool: "web_search" }, { type: "activity", state: "thinking", label: "생각 중…", typing: true }, { type: "text", text: "맑아요." }] as const) { clock += 1_000; recorder.see(event as never); }
    clock += 500; await recorder.finish(false);
    const row = store.dump().find((item) => item.clientMsgId === "m1-a")!;
    assert.ok(row.meta?.thinking, "서버 기록의 AI 답 줄 meta 에 덩어리가 남는다(있는 칸 — 표를 바꾸지 않는다)");
    const back = rowToMessage(row, clock);
    assert.deepEqual(back.thinking?.lines.map((line) => line.text), ["부탁 읽는 중", "웹 검색하는 중"]);
    assert.equal(t.thinkingHead(t.thinkingPlan([back], {}).top.get("m1-a")!), "3초 동안 생각함", "다른 기기 · 새로 고침에도 같은 요약");
    // meta 칸은 DB 가 2048바이트까지 — 긴 덩어리도 들어가게 줄인다
    const long = { startedAt: T0, lines: Array.from({ length: 60 }, (_, i) => ({ text: `아주 긴 단계 설명 글 ${i}번째 줄을 읽고 정리하는 중`, at: T0 + i })) };
    const meta = (await import("../lib/talk/history")).safeTalkRow({ clientMsgId: "m9-a", role: "assistant", kind: "answer", status: "done", text: "답", cards: null, choices: null, meta: { thinking: long }, at: new Date(T0).toISOString() })!.meta;
    assert.ok(meta?.thinking && new TextEncoder().encode(JSON.stringify(meta)).length <= 2048 - 300, "meta 가 DB 한도(2048) 안 — 여유를 두고");
    // 맡긴 일의 걸음 — 일 카드에 실려 서버 기록 cards 로 올라간다
    const { said, reply } = scene();
    const messages = patchWork([said, reply], { run: { status: "running", steps: steps([1, "agent", "사이트에 접속했어요"]) } }, T0 + 5_000);
    await history.upload("A", "p1", messages);
    const stored = store.dump().find((item) => item.clientMsgId === "u1-a");
    const card = stored?.cards?.find((item) => item.kind === "work");
    assert.ok(card?.kind === "work" && card.thinking?.lines.some((line) => line.text === "yes24.com 여는 중"), "일 카드의 걸음이 서버 기록에 남는다");
    // 이 기기 기록
    const device = cleanTalkMessages(JSON.parse(JSON.stringify(messages)));
    assert.ok(device[1].thinking?.lines.length, "AI 답의 덩어리가 이 기기 기록에 남는다");
    assert.ok(workCard(device).thinking?.lines.length, "일 카드의 걸음이 이 기기 기록에 남는다");
    // 합치기 — 서버 줄에 덩어리가 없으면(예전 답 · 만드는 중) 이 기기 것을 남기고, 기기 일 카드가 걸음을 더 가졌으면 기기 것을 올린다
    const serverCopy = device.map((message) => ({ ...message, thinking: undefined, cards: message.cards?.map((item) => (item.kind === "work" ? { ...item, thinking: undefined } : item)) }));
    const { merged, upload } = mergeTalk(serverCopy, device);
    assert.ok(merged[1].thinking, "합친 뒤에도 AI 답의 덩어리");
    assert.ok(workCard(merged).thinking, "합친 뒤에도 일 카드 걸음");
    assert.ok(upload.some((message) => message.id === "u1-a"), "더 나아간 기기 일 카드는 서버로 올린다");
    // 화면이 그 길을 쓴다
    const talk = read("app/plan/talk/Talk.tsx"), watch = read("app/plan/talk/TalkRunWatch.tsx"), cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(talk, /thinking: thinkingStart\(/, "보낸 직후 AI 답 자리에 덩어리");
    assert.match(talk, /thinkingOn\(message, event, Date\.now\(\)\)/, "흐름 소식마다 덩어리에");
    assert.match(talk, /thinkingEnd\(message, Date\.now\(\)\)/, "차례 끝에 덩어리를 끝낸다");
    assert.match(talk, /workPatchOf\(/, "일 카드에 걸음을 적는 길은 한 곳");
    assert.match(watch, /onState: \(run\) => notify\.current\.onWork\(cardId, \{ run \}\)/, "지킴이가 읽은 걸음을 일 카드로");
    assert.match(cards, /onState: \(state\) => onWork\(card\.id, \{ run: state \}\)/, "실시간 통로로 받은 걸음도 같은 길로");
  });

  await rule("5) 승인 · 선택 카드가 뜨면 '확인을 기다리는 중'에서 멈추고 카드는 덩어리 아래 — 답하면 '이어서 하는 중'", () => {
    const t = need();
    const { said, reply } = scene();
    let messages = patchWork([said, reply], { run: { status: "running", steps: steps([1, "agent", "사이트에 접속했어요"]) } }, T0 + 5_000);
    messages = patchWork(messages, { run: { status: "needs_human", steps: steps([2, "agent", "'예약'을(를) 눌렀어요"]) } }, T0 + 8_000);
    const waiting = t.thinkingPlan(messages, {}).work.get("w1")!;
    assert.equal(waiting.state, "waiting");
    assert.equal(waiting.lines.at(-1)?.text, t.THINKING_WORDS.wait, "마지막 줄이 '확인을 기다리는 중'(걸음 뒤)");
    assert.equal(t.thinkingEnded(waiting.state), false, "기다리는 동안은 접히지 않는다");
    messages = patchWork(messages, { run: { status: "running", steps: steps([3, "human", "승인했어요"], [4, "agent", "승인받고 '예약' 버튼을 눌렀어요"]) } }, T0 + 20_000);
    const resumed = t.thinkingPlan(messages, {}).work.get("w1")!;
    assert.equal(resumed.state, "live");
    assert.deepEqual(resumed.lines.slice(-2).map((line) => line.text), [t.THINKING_WORDS.resume, "승인받고 '예약' 버튼 누르는 중"], "이어서 하는 중이 새 걸음보다 먼저");
    // 카드는 덩어리 아래 — 덩어리는 일 카드 바로 앞에 그린다(승인 · 선택 카드는 일 카드 자리에서 나온다)
    const talk = read("app/plan/talk/Talk.tsx");
    const view = talk.slice(talk.indexOf("const cardView"), talk.indexOf("const rewindAsk"));
    assert.match(view, /thinking\.work\.get\(card\.id\)/, "일 카드 덩어리는 그 카드 바로 앞");
    assert.ok(view.indexOf("<TalkThinkingBlock") < view.indexOf("{shown}") && view.indexOf("<TalkThinkingBlock") > -1, "덩어리 → 카드 순서");
    const css = read("app/plan/talk/thinking.module.css");
    assert.match(css, /\[data-state="waiting"\][^{]*\[data-current\][^{]*\{[^}]*animation: none/, "기다리는 줄은 반짝이지 않는다(멈춰 있다)");
    // AI 차례가 손님을 기다리는 카드(연결 · 로그인 · 인증 코드 · 결제 카드)로 끝나도 같다 — 손님이 답하거나 다음 말을 하면 접힌다(카드는 덩어리 아래 AI 말 안)
    const ask: Msg = { id: "c", role: "user", text: "캘린더에 일정 넣어 줘", at: T0 + 30_000 };
    const turn: Msg = { id: "c-a", role: "assistant", text: "", at: T0 + 31_000, thinking: { startedAt: T0 + 30_000, endedAt: T0 + 33_000, end: "done", lines: [{ text: "부탁 읽는 중", at: T0 + 30_000 }] }, cards: [{ kind: "connections", id: "cc", title: "연결된 앱 및 서비스", line: "캘린더를 연결해 주세요", apps: ["캘린더"] } as Card] };
    const live = [ask, turn];
    const waits = t.thinkingWaitingTurns(live, new Map([["cc", { state: "waiting" }]]));
    assert.deepEqual([...waits], ["c-a"], "손님을 기다리는 카드로 끝난 AI 차례");
    const parked = t.thinkingPlan(live, { waiting: waits }).top.get("c-a")!;
    assert.equal(parked.state, "waiting");
    assert.equal(parked.lines.at(-1)?.text, t.THINKING_WORDS.wait, "마지막 줄이 '확인을 기다리는 중'");
    const later: Msg = { id: "d", role: "user", text: "나중에 할게", at: T0 + 40_000 };
    assert.equal(t.thinkingWaitingTurns([...live, later], new Map([["cc", { state: "waiting" }]])).size, 0, "손님이 다음 말을 하면 기다림이 끝난다");
    assert.equal(t.thinkingWaitingTurns(live, new Map([["cc", { state: "answered", said: "연결했어요" }]])).size, 0, "답한 카드는 기다리지 않는다");
    assert.equal(t.thinkingPlan(live, {}).top.get("c-a")?.state, "done", "기다리는 카드가 없으면 접힌다");
    assert.match(talk, /thinkingPlan\([^;]*waiting: thinkingWaitingTurns\(messages, rest\)/, "화면은 기다리는 차례를 thinkingPlan 에 넘긴다");
  });

  await rule("6) 생김새 값은 우리 것 표(lib/look/ours.json) 한 곳 — CSS 에 숫자 · 색 직접 없음 · 빌린 값은 실측 표 그대로", async () => {
    need();
    const ours = JSON.parse(read("lib/look/ours.json")) as { thinking: { vars: Record<string, string>; from?: Record<string, string> } };
    const { mv } = await import("../lib/measured/index.mjs");
    const css = read("app/plan/talk/thinking.module.css").replace(/\/\*[\s\S]*?\*\//g, "");
    const used = [...css.matchAll(/var\((--[a-z0-9-]+)\)/g)].map((match) => match[1]);
    assert.ok(used.length >= 6, "부품 CSS 는 표의 변수를 쓴다");
    for (const name of used) assert.ok(name in ours.thinking.vars, `CSS 의 ${name} 가 우리 것 표에 없어요`);
    const literal = css.replace(/var\(--[a-z0-9-]+\)/g, "").match(/#[0-9a-f]{3,8}\b|\b\d+(?:\.\d+)?(?:px|ms|s|rem|em)\b/gi) ?? [];
    assert.deepEqual(literal, [], `thinking.module.css 에 값이 직접 적혀 있어요: ${literal.join(" ")}`);
    for (const [name, id] of Object.entries(ours.thinking.from ?? {})) {
      const value = String(mv(id)), mine = ours.thinking.vars[name];
      assert.ok(mine && mine.toLowerCase().startsWith(value.toLowerCase()), `${name} 는 실측 ${id}(${value})에서 빌렸는데 값이 달라요(${mine})`);
    }
    assert.match(read("app/plan/talk/TalkThinking.tsx"), /oursVars\("thinking"\)/, "부품은 표의 변수를 style 로 받는다");
    assert.match(css, /prefers-reduced-motion: reduce/, "움직임 줄이기 설정이면 반짝이지 않는다");
  });

  if (failures.length) { console.error(`\n${failures.length}개 실패`); process.exit(1); }
  console.log("\ntalk thinking: 진행은 대화 안 덩어리에만 · 끝나면 접힘 · 단계 글에 비밀 값 없음 · 다시 열어도 남음");
}
void main();
