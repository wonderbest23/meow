import assert from "node:assert/strict";
import { talkFailure } from "../lib/talk/fail-table";
import { readFileSync } from "node:fs";

/*
 * 자율 채팅 — 보내기 · 열기 · 말풍선 다루기 규칙(실제 AI 0 · 작업 서버 0). 참고 앱 동등 재점검(2026-12-04, 저장소 밖 07 문서 4장)의 대화 화면 항목.
 *   a) 주소로 열기      ?task=(둘러보기 [시작])는 바로 보낼 말(2026-12-06 참고 앱 행동 표 — 보내는 쪽 규칙은 scripts/talk-explore-start.test.ts) · ?showcase= 는 입력창 초안(보내지 않는다) ·
 *                       ?run= 은 그 작업을 연다(알림 메일 [확인하기] 주소와 같은 모양) · 꺼낸 뒤 주소에서 지운다
 *   b) 보내기 실패      연결이 끊겨 못 보낸 말은 말풍선이 남고 '전송 안 됨' + 입력창 위 띠, 연결되면 저절로 다시 보낸다(단추 없음 — 참고 앱 실측 3-9) ·
 *                       서버가 거절한 말은 말풍선을 거두고 쓴 말을 입력창에, 까닭은 띠에 · 끊긴 차례는 하루 횟수에서 뺀다 · 한도 문구에 다시 차는 시각
 *   c) 같은 말 번호     화면은 말마다 번호(clientMsgId)를 싣고, 저절로 다시 보낼 때도 같은 번호 · 서버는 같은 번호를 하루 횟수에 두 번 세지 않는다
 *   d) 서식 없음        지침이 Markdown 을 금지하고, 화면은 ** · # · ` · [글](주소) 표시를 글자로 보이지 않는다
 *   e) 길게 누르기      말풍선을 길게 누르면 곁 상자에 [답장] [복사] [선택] (손님 말이면) [되돌리기] · 답장은 그 말풍선 글을 싣는다(상자 모양은 scripts/talk-frame-measured.test.ts · 반응 줄 · 선택은 scripts/talk-extras.test.ts)
 *   f) 넘겨받기 답      [다 했어요] 등 답이 연결 문제로 안 가면 저절로 다시 보내고, 끝내 안 되면 [다시 보내기] · 같은 답이 두 번 실행되지 않는다
 *   g) 되돌리기         고른 손님 말 뒤의 대화를 지운다(고른 말은 남는다) · 가운데 확인창을 거친다 · 서버 일은 계속된다고 말한다
 *   h) 공유             대화 안 결과물(서류 묶음)은 휴대폰 공유 시트로, 안 되면 내려받기 · 글은 공유 시트, 안 되면 복사
 *   i) 지난 서류 카드   서류 카드도 일 · 값 요약 카드와 같은 무리 — 마지막 하나만 살아 있고 지난 것은 접힌 한 줄
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
function browser(start: string) {
  const win = { location: { pathname: "", search: "", hash: "" }, history: { replaceState: (_d: unknown, _u: string, url: string) => { at = url; sync(); } } };
  let at = start;
  function sync() { const url = new URL(at, "https://oneulstart.com"); win.location = { pathname: url.pathname, search: url.search, hash: url.hash }; }
  sync();
  return { win, url: () => at };
}

async function main() {
  const { takeTalkOpen } = await import("../lib/talk/explore-start");
  const { EXPLORE_TASKS } = await import("../lib/explore/tasks");
  const talk = read("app/plan/talk/Talk.tsx");

  await rule("a) ?task= 는 바로 보낼 말(초안 아님) — 주소에서 지운다(새로 고침해도 다시 보내지 않는다) · 다른 초안은 보내지 않는다", () => {
    const task = EXPLORE_TASKS.find((item) => item.status === "ready")!;
    const page = browser(`/plan/talk?planId=p1&task=${task.id}`);
    const first = takeTalkOpen(page.win);
    assert.equal(first.draft, null, "입력창 초안이 아니다");
    assert.equal(first.start?.text, task.say, "그 일의 문장을 바로 보낸다");
    assert.equal(page.url(), "/plan/talk?planId=p1", "task 만 지운다");
    assert.deepEqual(takeTalkOpen(page.win), { draft: null, runId: null }, "두 번째는 없다");
    assert.match(talk, /const opened = takeTalkOpen\(window\);\s*if \(opened\.draft\) setDraft\(opened\.draft\);/, "화면은 초안을 입력창에 넣는다");
    assert.ok(!/send\(opened|startSay/.test(talk), "초안은 열 때 저절로 보내지 않는다(바로 보내는 것은 opened.start 하나)");
  });

  await rule("a) ?showcase= — 사업 구경 [이 사업처럼 시작하기] 주소를 열면 사업 표의 문장이 초안(보내지 않는다) · 표에 없는 글은 지우기만", async () => {
    const { SHOWCASE_BUSINESSES, showcaseStartHref, showcaseSentence } = await import("../lib/explore/showcase-data");
    for (const business of SHOWCASE_BUSINESSES) {
      const href = new URL(showcaseStartHref(business.id)!, "https://oneulstart.com");
      const page = browser(`${href.pathname}${href.search}`);
      const opened = takeTalkOpen(page.win);
      assert.equal(opened.draft, showcaseSentence(business.id), `${business.id}: 상세의 시작 주소 → 그 사업 문장이 초안`);
      assert.ok(opened.draft && opened.draft.includes(business.line), `${business.id}: 초안에 그 사업 한 줄이 들어간다`);
      assert.equal(page.url(), "/plan/talk", `${business.id}: showcase 를 주소에서 지운다`);
      assert.deepEqual(takeTalkOpen(page.win), { draft: null, runId: null }, `${business.id}: 새로 고침해도 다시 넣지 않는다`);
    }
    for (const bad of ["%EC%95%84%EB%AC%B4%20%EB%A7%90", "%3Cscript%3E", "", "없는-사업"]) {
      const raw = browser(`/plan/talk?planId=p1&showcase=${bad}`);
      assert.deepEqual(takeTalkOpen(raw.win), { draft: null, runId: null }, `"${bad}" — 주소의 글을 초안으로 쓰지 않는다`);
      assert.equal(raw.url(), "/plan/talk?planId=p1", `"${bad}" — showcase 만 지운다`);
    }
    assert.match(talk, /const opened = takeTalkOpen\(window\);\s*if \(opened\.draft\) setDraft\(opened\.draft\);/, "화면은 초안을 입력창에만 넣는다(보내기는 손님)");
  });

  await rule("a) ?run= — 알림 메일 [확인하기] 주소(lib/notify-work workLink)를 열면 그 작업 번호가 나온다 · 모양이 아니면 버린다", async () => {
    const { workLink } = await import("../lib/notify-work/content");
    const link = new URL(workLink("run_AB-12"));
    const page = browser(`${link.pathname}${link.search}`);
    assert.deepEqual(takeTalkOpen(page.win), { draft: null, runId: "run_AB-12" });
    assert.equal(page.url(), "/plan/talk", "주소에서 run 을 지운다");
    for (const bad of ["", "a b", "../x", "x".repeat(81), "%3Cscript%3E"]) assert.equal(takeTalkOpen(browser(`/plan/talk?run=${bad}`).win).runId, null, `"${bad}" 는 버린다`);
    assert.match(talk, /if \(opened\.runId\) setOpenRun\(opened\.runId\);/, "화면이 연 작업을 기억한다");
    assert.match(talk, /card\.kind === "work" && card\.runId === openRun/, "이 기기에 그 작업 카드가 있으면 그 카드");
    assert.match(talk, /cards: \[\{ kind: "work", id: uid\(\), title: "맡긴 일", line: "", goal: "", runId: openRun/, "없으면 그 작업 카드를 더한다(문지기는 작업 서버 쪽)");
    assert.match(talk, /\(card\.kind === "work" && !!openRun && card\.runId === openRun\)/, "연 작업은 지난 카드여도 펼친다");
  });

  await rule("b) 보내기 실패 — 끊기면 말풍선은 남고 '전송 안 됨' · 띠 · 저절로 다시(단추 없음) · 거절이면 말풍선은 '전송 안 됨'으로 남고 쓴 말은 입력창에 · 그 말은 AI 기록에 넣지 않는다", () => {
    assert.match(talk, /const offline = \([^)]*\) => \{[\s\S]*?pending\.current\.add\(said\.id\); setCut\(true\);[\s\S]*?\.\.\.sendMark\(TALK_MESSAGES\.unsent, kind\)/, "끊기면 말풍선에 '전송 안 됨' 표시를 달고 다시 보낼 말로 둔다");
    assert.ok(!/const offline = \([^)]*\) => \{[^}]*setDraft/.test(talk), "끊긴 말은 입력창에 되돌리지 않는다(말풍선이 남고 저절로 보낸다)");
    assert.match(talk, /const refused = \(why: string, kind: TalkFailKind\) => \{[\s\S]*?message\.id === said\.id \? \{ \.\.\.message, \.\.\.sendMark\(why, kind\) \}[\s\S]*?setDraft\(\(current\) => \(current\.trim\(\) \? current : said\.text\)\); setBand\(why\);/, "거절은 말풍선을 '전송 안 됨'으로 남기고 쓴 말을 입력창에(비었을 때), 까닭은 띠에 — scripts/talk-error-shape.test.ts");
    // 거절 답은 실패 표로 읽는다(lib/talk/fail-table.ts) — 까닭 코드가 있으면 거절(표의 한 줄), 코드 없는 응답 없음 · 408 · 5xx 는 끊김(저절로 다시)
    assert.match(talk, /talkFailure\(\{ status: res\.status, code: body\?\.error\?\.code, message: body\?\.error\?\.message \}\), why = failure\.line;\s*if \(said\.report\) fail\([^;]*\); else if \(failure\.next === "auto"\) offline\(failure\.kind\); else refused\(why, failure\.kind\);/, "서버가 까닭을 주면 거절, 아니면(연결 · 관문) 끊김");
    assert.notEqual(talkFailure({ status: 429, code: "TALK_DAILY_LIMIT", message: "오늘 쓸 수 있는 대화를 다 썼어요. 내일 보내 주세요." }).next, "auto", "까닭 있는 거절은 저절로 다시 보내지 않는다");
    for (const status of [0, 408, 502, 503]) assert.equal(talkFailure({ status }).next, "auto", `코드 없는 ${status} 는 끊김 — 저절로 다시`);
    assert.match(talk, /catch \{ if \(reached && finish\) await recover\(\); else if \(reached \|\| said\.report\) fail\(TALK_MESSAGES\.failed\); else offline\(\); \}/, "연결이 끊겨도 끊김으로(답을 받기 시작한 뒤면 답 실패 — 서버가 끝까지 하는 차례면 서버 기록에서 채움, scripts/talk-finish.test.ts)");
    assert.ok(!/다시 보내기|data-talk-resend|data-talk-unsent/.test(talk), "[다시 보내기] · 빨간 까닭 줄이 없다");
    assert.match(talk, /filter\(\(message\) => !message\.sendError && !\(isIntro\(message\.id\) && !all\.current\.some\(\(answer\) => answer\.id === talkAnswerId\(message\.id\)\)\)\)/, "닿지 못한 말 · 첫 대화 고정 글 · 답 못 받은 고른 단계는 기록에서 뺀다");
    // Y-70 은 2026-12-06 운영 실제 AI 시험 B 로 바뀌었다 — 고르면 AI 가 이어 말하던 것이 인사를 또 했다. 이제 서버가 저장하고 정해진 한 줄로 답한다(AI 0번, scripts/no-ai-turns.test.ts)
    assert.match(talk, /const picked = useCallback\(\(label: string, line: string\)[\s\S]{0,700}id: talkAnswerId\(INTRO_PICK_ID\), role: "assistant", text: line[\s\S]{0,200}pushServerTalk\(/, "Y-70 첫 대화 선택지를 고르면 손님 말풍선 + 서버의 한 줄로 끝난다(AI 를 부르지 않는다)");
  });

  await rule("b) 한도 문구에 다시 차는 시각 — 한국 시각 · 오늘/내일", async () => {
    const { refillAt, dailyLimitLine } = await import("../lib/talk/limits");
    const now = Date.UTC(2026, 11, 4, 5, 0); // 한국 14:00
    const untilMidnightUtc = (Date.UTC(2026, 11, 5) - now) / 1000; // 공유 카운터의 하루 창 끝 = 한국 다음 날 09:00
    assert.equal(refillAt(untilMidnightUtc, now), "내일 오전 9시");
    assert.equal(refillAt(80 * 60, now), "오늘 오후 3시 20분");
    assert.equal(refillAt(3 * 86400, now), "12월 7일 오후 2시");
    assert.match(dailyLimitLine(untilMidnightUtc, now), /내일 오전 9시에 다시 채워지니 그때 보내 주세요/);
    const { admitTalkTurn } = await import("../lib/talk/service");
    const refused = await admitTalkTurn({ userId: "u", email: "op@example.com", ownerHash: "h" }, { message: "안녕", history: [] }, { env: { TALK_ENABLED: "1", TALK_OPERATOR_ONLY: "0" }, isOperator: () => true, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => ({ ok: false, retryAfterSeconds: untilMidnightUtc }), now: () => now });
    assert.ok(!refused.ok && refused.code === "TALK_DAILY_LIMIT" && /내일 오전 9시/.test(refused.message), `거절 문구에 시각 (${!refused.ok ? refused.message : ""})`);
  });

  await rule("b) 우리 쪽 실패로 끊긴 차례는 하루 횟수에서 뺀다(손님이 끊은 차례는 센다) — 메모리 카운터는 바로 돌아온다", async () => {
    const { turnWasCut } = await import("../lib/talk/limits");
    assert.equal(turnWasCut({ reason: "failed" }, { aborted: false }), true);
    assert.equal(turnWasCut({ reason: "failed" }, { aborted: true }), false, "손님이 끊은 차례는 센다(scripts/rule-client-abort-counts.test.ts)");
    assert.equal(turnWasCut({ reason: "end" }, { aborted: false }), false);
    const { rateLimit, refundRateLimit } = await import("../lib/rate-limit");
    const key = `t${Date.now()}`;
    assert.ok(rateLimit("talk-send-test", key, { limit: 1, windowMs: 60_000 }).ok);
    assert.ok(!rateLimit("talk-send-test", key, { limit: 1, windowMs: 60_000 }).ok, "한도");
    await refundRateLimit("talk-send-test", key, { windowMs: 60_000 });
    assert.ok(rateLimit("talk-send-test", key, { limit: 1, windowMs: 60_000 }).ok, "돌려받은 만큼 다시 쓴다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /if \(turnWasCut\(result, \{ aborted: abort\.signal\.aborted \}\)\) await refundTalkTurn\(identity\.userId\)/, "차례 끝에 돌려준다(우리 쪽 오류로 끊긴 차례 — scripts/usage-period.test.ts 4)");
    assert.match(route, /if \(event\.type === "text" && event\.text\.trim\(\)\) shown\.text \+= 1; if \(event\.type === "card"\) shown\.cards \+= 1;/, "보인 글 · 카드를 센다");
    assert.match(read("lib/talk/server.ts"), /rateLimitRefunds\(TALK_DAILY_BUCKET, userId[\s\S]{0,120}limit: limit \+ back/, "공유 카운터는 돌려준 수만큼 한도에 더한다");
  });

  await rule("c) 같은 말 번호 — 화면이 번호를 싣고, 다시 보내기는 같은 번호 · 서버는 두 번 세지 않는다", async () => {
    assert.match(talk, /clientMsgId: said\.id/, "말 번호를 싣는다");
    assert.match(talk, /const retry = useCallback\(\(\) => \{[\s\S]*?const ids = backlog\(\);[\s\S]*?queue\.current\.push\(\.\.\.ids\)/, "저절로 다시 보낼 때는 같은 말(같은 번호)을 다시 줄 세운다");
    const { parseTalkRequest, admitTalkTurn } = await import("../lib/talk/service");
    assert.equal(parseTalkRequest({ message: "a", history: [], clientMsgId: "3f2a-11" })?.clientMsgId, "3f2a-11");
    assert.equal(parseTalkRequest({ message: "a", history: [], clientMsgId: "a b" })?.clientMsgId, undefined, "모양이 아니면 버린다");
    const seen = new Set<string>(); let counted = 0;
    const deps = { env: { TALK_ENABLED: "1", TALK_OPERATOR_ONLY: "0" }, isOperator: () => true, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => { counted += 1; return true; }, firstMessage: async (_u: string, id: string) => { const first = !seen.has(id); seen.add(id); return first; } };
    const who = { userId: "u", email: "op@example.com", ownerHash: "h" };
    for (let i = 0; i < 3; i++) assert.ok((await admitTalkTurn(who, { message: "안녕", history: [], clientMsgId: "same-1" }, deps)).ok);
    assert.equal(counted, 1, "같은 번호 세 번 → 한 번만 센다");
    await admitTalkTurn(who, { message: "안녕", history: [], clientMsgId: "other-2" }, deps);
    assert.equal(counted, 2, "다른 번호는 센다");
  });

  await rule("d) 서식 — 굵게는 말풍선에 한 번 · 제목 · 표 · 코드는 지침이 금지하고 화면은 표시를 지운다(목록 · 줄바꿈은 남긴다)", async () => {
    const { plainText } = await import("../lib/talk/bubbles");
    assert.equal(plainText("**통신판매업** 신고가 먼저예요"), "통신판매업 신고가 먼저예요");
    assert.equal(plainText("## 준비물\n1. 신분증\n2. 임대차계약서"), "준비물\n1. 신분증\n2. 임대차계약서");
    assert.equal(plainText("`홈택스`에서 [사업자등록](https://hometax.go.kr) 해요"), "홈택스에서 사업자등록 https://hometax.go.kr 해요");
    assert.equal(plainText("- 하나\n* 둘\n> 인용\n---"), "- 하나\n- 둘\n인용\n");
    assert.equal(plainText("3 * 4 = 12, 2*3"), "3 * 4 = 12, 2*3", "곱하기 별표는 그대로");
    assert.equal(plainText("| 항목 | 값 |\n|---|---|"), "| 항목 | 값 |\n");
    const { TALK_RULES } = await import("../lib/talk/prompt");
    const format = TALK_RULES.find((item) => item.id === "format");
    assert.ok(format && /at most once per message bubble/.test(format.text) && /\*\*bold\*\*/.test(format.text) && /no # headings/.test(format.text), "지침 — 굵게는 말풍선에 한 번, 제목 · 표 · 코드 없음(scripts/talk-reply-style.test.ts)");
    assert.ok(/talkBubbles\(/.test(talk) && /plainText\(piece, options\)/.test(readFileSync(new URL("../lib/talk/stream-events.ts", import.meta.url), "utf8")), "AI 말풍선은 서식을 지운 글(말풍선마다 plainText)");
  });

  await rule("e) 길게 누르기 — 곁 상자에 [답장] [복사] [선택] (손님 말 · 보내기 실패한 말 빼고) [되돌리기] · 답장은 그 말풍선 글을 싣는다", async () => {
    const menu = read("app/plan/talk/TalkPress.tsx");
    for (const item of ["reply", "copy", "select", "rewind"]) assert.match(menu, new RegExp(`data-talk-menu-item="${item}"`), item);
    assert.match(menu, /target\.rewind && <button/, "되돌리기는 고를 수 있을 때만");
    assert.match(menu, /onContextMenu/, "PC 오른쪽 클릭");
    const hold = read("lib/talk/press-hold.ts");
    assert.match(hold, /holdMs: 450,/, "휴대폰 길게 누르기");
    assert.match(hold, /slop: 8,/, "스크롤은 길게 누르기가 아니다");
    assert.match(hold, /> PRESS_HOLD\.slop\) end\(\)/, "움직임이 slop 을 넘으면 끊는다");
    assert.match(menu, /createPressHold\(/, "말풍선은 그 판정을 쓴다");
    assert.match(talk, /role: "user", part: 0, rewind: message\.sendError \? undefined : rewindAsk\(message\.id\)/, "손님 말에만 되돌리기(못 보낸 말은 빼고)");
    assert.match(talk, /press\(\{ id: message\.id, text, role: "assistant", part: n \}\)/, "AI 말풍선 하나하나(말풍선 단위)");
    assert.match(talk, /send\(draft, reply, tray\)/, "답장을 실어 보낸다");
    assert.match(talk, /data-talk-replying[\s\S]{0,300}aria-label="답장 취소"/, "답장 중 표시와 취소");
    const { parseTalkRequest } = await import("../lib/talk/service");
    const parsed = parseTalkRequest({ message: "이거요", history: [], replyTo: { text: `가${" 나".repeat(300)}`, role: "assistant" } });
    assert.ok(parsed?.replyTo && parsed.replyTo.text.length === 200 && parsed.replyTo.role === "assistant", "답장 글은 200자까지");
    assert.match(read("app/api/talk/route.ts"), /에 답장: "\$\{turn\.replyTo\.text\}"\]\\n\$\{turn\.message\}/, "AI 에게 무엇에 대한 답장인지");
    assert.match(menu, /Math\.max\(EDGE, window\.innerWidth - rect\.right\)/, "상자는 화면 폭 안(375px) — 가장자리에서 12 안쪽");
  });

  await rule("f) 넘겨받기 답 — 연결 문제면 저절로 두 번 더, 끝내 안 되면 [다시 보내기] · 앞 시도가 닿았으면(409) 성공으로", async () => {
    const { answerWithRetry } = await import("../lib/agent/remote/live");
    const waits: number[] = [];
    const wait = async (ms: number) => { waits.push(ms); };
    const script = (steps: Array<number | "throw">) => { let i = 0; return async () => { const step = steps[i++]; if (step === "throw") throw new Error("offline"); return { status: step, message: step === 400 ? "이 요청은 이미 끝났어요." : undefined }; }; };
    assert.deepEqual(await answerWithRetry(script(["throw", "throw", 200]), wait), { ok: true });
    assert.deepEqual(waits, [700, 2000]);
    const gave = await answerWithRetry(script([502, "throw", 503]), wait);
    assert.ok(!gave.ok && gave.retry === true, "끝내 못 보내면 retry");
    assert.deepEqual(await answerWithRetry(script(["throw", 409]), wait), { ok: true }, "끊긴 뒤 409 = 앞 시도가 닿음");
    const first409 = await answerWithRetry(script([409]), wait);
    assert.ok(!first409.ok && !first409.retry, "처음부터 409 면 다시 보내지 않는다");
    waits.length = 0;
    const refused = await answerWithRetry(script([400]), wait);
    assert.ok(!refused.ok && !refused.retry && waits.length === 0, "거절은 다시 보내지 않는다");
    const card = read("components/agent-request-card.tsx");
    assert.match(card, /if \(result\.retry\) setAgain\(\{ answer, line \}\)/, "같은 답을 기억한다");
    assert.match(card, /onClick=\{\(\) => void send\(again\.answer, again\.line\)\} data-agent-answer="again">다시 보내기</, "[다시 보내기]");
  });

  await rule("g) 되돌리기 — 고른 손님 말 뒤를 지운다(그 말은 남는다) · 확인 · 서버 일은 계속된다고 말한다", async () => {
    const { rewindTo } = await import("../lib/talk/rewind");
    const m = (id: string, role: "user" | "assistant", extra: Record<string, unknown> = {}) => ({ id, role, text: id, at: 1, ...extra });
    const list = [m("u1", "user"), m("a1", "assistant"), m("u2", "user"), m("a2", "assistant", { cards: [{ kind: "work", id: "w", title: "t", line: "", goal: "", runId: "r1" }] }), m("u3", "user", { report: { runId: "r1" } }), m("a3", "assistant")] as Parameters<typeof rewindTo>[0];
    const cut = rewindTo(list, "u1")!;
    assert.deepEqual(cut.kept.map((x) => x.id), ["u1"], "고른 말까지 남긴다");
    assert.equal(cut.dropped, 5);
    assert.ok(cut.work && /시작한 일은 되돌려지지 않고 서버에서 계속돼요/.test(cut.confirm), "서버 일은 계속된다고");
    const plain = rewindTo(list.slice(0, 2), "u1")!;
    assert.ok(!plain.work && !/시작한 일/.test(plain.confirm));
    assert.equal(rewindTo(list, "a1"), null, "AI 말은 고를 수 없다");
    assert.equal(rewindTo(list, "u3"), null, "숨은 결과 차례는 고를 수 없다");
    assert.equal(rewindTo(list.slice(0, 1), "u1"), null, "뒤에 대화가 없으면 없다");
    assert.match(talk, /const back = rewindTo\(all\.current, id\);\s*if \(!back\) return;\s*all\.current = back\.kept; setMessages\(back\.kept\);/, "기기 기록에서 지운다");
    assert.match(talk, /if \(busy\.current \|\| queue\.current\.length\) return;/, "답을 기다리는 중에는 하지 않는다");
    assert.match(read("app/plan/talk/TalkPress.tsx"), /if \(asking\) return <RewindDialog text=\{target\.rewind \?\? ""\}/, "가운데 확인창을 거친다(본문 = 확인 문구)");
  });

  await rule("h) 공유 — 파일은 공유 시트, 안 되면 내려받기 · 취소는 아무 일 없음 · 글은 공유 시트, 안 되면 복사", async () => {
    const { shareFile, shareText } = await import("../lib/talk/share");
    const file = new File([new Uint8Array([1, 2, 3])], "서류묶음.zip", { type: "application/zip" });
    const got: string[] = [];
    const download = (f: File) => { got.push(f.name); };
    assert.equal(await shareFile(file, { canShare: () => true, share: async () => undefined }, download), "shared");
    const abort = Object.assign(new Error("x"), { name: "AbortError" });
    assert.equal(await shareFile(file, { canShare: () => true, share: async () => { throw abort; } }, download), "cancelled");
    assert.equal(await shareFile(file, { canShare: () => false, share: async () => undefined }, download), "downloaded");
    assert.equal(await shareFile(file, {}, download), "downloaded");
    assert.deepEqual(got, ["서류묶음.zip", "서류묶음.zip"], "공유 시트가 없을 때만 내려받는다");
    let copied = "";
    assert.equal(await shareText("세무사님께", { clipboard: { writeText: async (t) => { copied = t; } } }), "copied");
    assert.equal(copied, "세무사님께");
    const view = read("app/plan/talk/TalkDocumentsCard.tsx");
    assert.match(view, /shareFile\(new File\(\[await res\.blob\(\)\], bundle\.download, \{ type: "application\/zip" \}\), navigator, downloadFile\)/, "서류 카드의 단추가 묶음을 공유 시트로");
  });

  await rule("i) 지난 서류 카드는 접힌다 — 일 · 값 요약 · 서류 카드 가운데 마지막 하나만 살아 있다", () => {
    assert.match(talk, /filter\(\(card\) => card\.kind === "work" \|\| card\.kind === "task" \|\| card\.kind === "documents"\)\.at\(-1\)\?\.id/, "같은 무리");
    assert.match(talk, /card\.kind !== "work" && card\.kind !== "task" && card\.kind !== "documents"\) \|\| card\.id === lastWork/, "서류 카드도 마지막만");
    assert.match(read("app/plan/talk/TalkCards.tsx"), /card\.kind === "documents"\) return live \? <TalkDocumentsCard card=\{card\} \/> : <FoldedLine kind="documents"/, "지난 것은 접힌 한 줄");
  });
}

main().then(() => {
  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-send: all rules passed");
});
