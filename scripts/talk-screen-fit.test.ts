import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { bubbleParts, paragraphRanges, splitByParts } from "../lib/talk/bubbles";
import { mv } from "../lib/measured/index.mjs";

/*
 * 규칙 — 대화 화면이 손님 눈에 다 보이는가(2026-12-06 운영 앱 실제 AI 3건 시험, iOS 375 — 찾은 문제 넷을 사례가 아니라 일반 규칙으로).
 *   A) 마지막 항목의 아래 끝은 늘 입력칸 위 끝보다 위 — 맨 아래에 붙어 있으면 대화 칸 · 내용의 크기가 바뀔 때마다(키보드가 열고 닫힘 · 새 말풍선 · 카드 ·
 *      카드 그림이 늦게 뜸 · 생각 덩어리 줄이 늘어남) 맨 아래를 다시 맞추고, 입력칸을 누르면(키보드가 뜬다) 맨 아래로 간다. 위로 올려 읽는 중이면 그대로 둔다
 *   E) 머리줄 단추 · 알약이 차지하는 띠에서는 대화 글이 비치지 않는다 — 위 흐림(높이는 실측 표 talk/frame.fade)은 단추 아래 끝까지 바탕색 그대로, 그 뒤에서 투명으로
 *   H) 여러 줄 입력칸은 실측 배치 그대로 — 글은 위 칸 꽉, ＋ · 🎤 · 보내기는 아래 줄(doc10/3-10 multilineButtonRow) · 5줄까지(maxVisibleLines).
 *      언제 여러 줄로 바뀌는지(한 줄 칸에서 글이 접힐 때인지)는 참고 앱 실측이 없다 — 저장소 밖 지식 폴더 05 빈칸 목록에 적고 측정을 요청했다
 *   L) 말풍선은 쉼표(문장 중간)로 끝나지 않는다 — 도구 앞 말이 문장 중간이면 다음 걸음 말과 한 문장으로 잇고(빈 줄을 넣지 않는다),
 *      AI 가 쓴 빈 줄도 쉼표 뒤에서는 말풍선을 나누지 않는다. 흐르는 중 · 확정 뒤 모두. 도구가 도는 동안에는 '답 쓰는 중'을 쓰지 않는다
 * 화면 쪽(실제 크롬 · 가짜 AI 375px · 키보드 있음/없음 × 내 말 · 생각 덩어리 · 답 말풍선 · 카드): scripts/ui-rules.d/talk-screen-fit.mjs
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** CSS 한 칸의 선언(맨 처음 나오는 같은 선택자) */
const decl = (css: string, selector: string): Record<string, string> => {
  const at = css.indexOf(`${selector} {`);
  assert.ok(at >= 0, `${selector} 가 없어요`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  return Object.fromEntries(body.split(";").map((line) => line.trim()).filter(Boolean).map((line) => [line.slice(0, line.indexOf(":")).trim(), line.slice(line.indexOf(":") + 1).trim()]));
};

async function main() {
  const talk = read("app/plan/talk/Talk.tsx");

  await rule("A) 마지막 항목의 아래 끝은 늘 입력칸 위 끝보다 위 — 맨 아래에 붙어 있으면 크기가 바뀔 때마다 맨 아래로, 입력칸을 누르면 맨 아래로", async () => {
    type Watch = { watchBottom: (thread: unknown, stuck: () => boolean, Observer?: unknown) => () => void };
    const W = await import("../lib/client/stick-bottom" as string).catch(() => null) as Watch | null;
    assert.ok(W, "lib/client/stick-bottom.ts(맨 아래 붙이기 — 대화 칸 · 내용 크기가 바뀌면) 가 없어요");
    const observers: Array<{ fire: () => void; seen: unknown[]; off: boolean }> = [];
    class FakeObserver {
      seen: unknown[] = []; off = false; fire: () => void;
      constructor(callback: () => void) { this.fire = () => { if (!this.off) callback(); }; observers.push(this); }
      observe(node: unknown) { this.seen.push(node); }
      disconnect() { this.off = true; }
    }
    const content = { id: "content" };
    const thread = { scrollTop: 100, scrollHeight: 900, clientHeight: 500, firstElementChild: content, children: [content] };
    let stuck = true;
    const stop = W!.watchBottom(thread, () => stuck, FakeObserver);
    const observer = observers.at(-1)!;
    assert.ok(observer.seen.includes(thread), "대화 칸 크기(키보드가 열고 닫힘 · 띠 · 입력칸 높이)를 본다");
    assert.ok(observer.seen.includes(content), "내용 크기(새 말풍선 · 카드 · 늦게 뜬 그림 · 생각 덩어리 줄)를 본다");
    thread.clientHeight = 200; observer.fire();
    assert.equal(thread.scrollTop, thread.scrollHeight, "키보드가 떠 칸이 줄면 맨 아래를 다시 맞춘다");
    thread.scrollHeight = 1300; observer.fire();
    assert.equal(thread.scrollTop, 1300, "내용이 늘면(카드 · 그림 · 줄) 맨 아래를 다시 맞춘다");
    const reading = thread.clientHeight / 5; // 위로 올려 읽는 자리(아무 값 — 실측 아님)
    stuck = false; thread.scrollTop = reading; thread.scrollHeight = 1600; observer.fire();
    assert.equal(thread.scrollTop, reading, "위로 올려 읽는 중이면 그대로 둔다");
    stop(); stuck = true; observer.fire();
    assert.equal(thread.scrollTop, reading, "화면을 떠나면 더 보지 않는다");
    // 붙음은 손님이 위로 올릴 때만 풀린다 — 브라우저가 낸 스크롤 사건(내용이 늘 때의 스크롤 고정 · 부드러운 ∨ 이동)이 크기 감시보다 먼저 와도 풀리지 않는다
    type Decide = { stuckAfterScroll: (was: boolean, top: number, lastTop: number, distance: number) => boolean; STICK_NEAR: number };
    const D = W as unknown as Decide;
    assert.equal(typeof D.stuckAfterScroll, "function", "스크롤 사건 뒤 붙음 판단(stuckAfterScroll)이 한 곳에 있어요");
    const near = D.STICK_NEAR, far = near * 2;
    assert.equal(D.stuckAfterScroll(true, 388, 346, far), true, "내용이 늘어 브라우저가 scrollTop 을 아래로 옮긴 사건 — 멀어졌어도 붙은 채(크기 감시가 맨 아래로 맞춘다)");
    assert.equal(D.stuckAfterScroll(true, 500, 300, far), true, "부드러운 ∨ 이동 중(아래로 가는 중) — 붙은 채");
    assert.equal(D.stuckAfterScroll(true, 200, 346, far), false, "손님이 위로 올림 — 풀림");
    assert.equal(D.stuckAfterScroll(false, 600, 200, far), false, "올려 둔 뒤 아래로 조금 내림(아직 멂) — 풀린 채");
    assert.equal(D.stuckAfterScroll(false, 640, 200, near - 1), true, "맨 아래 가까이 오면 다시 붙음");
    assert.equal(D.stuckAfterScroll(true, 300, 646, 0), true, "칸이 커져(키보드가 닫힘) 브라우저가 scrollTop 을 끌어내림 — 맨 아래 그대로면 붙은 채");
    assert.match(talk, /stick\.current = stuckAfterScroll\(stick\.current, node\.scrollTop, lastTop\.current, node\.scrollHeight - node\.scrollTop - node\.clientHeight\); lastTop\.current = node\.scrollTop;/, "대화 칸의 스크롤 사건은 이 판단 하나로");
    assert.doesNotMatch(talk, /stick\.current = node\.scrollHeight - node\.scrollTop - node\.clientHeight </, "거리만으로 붙음을 풀지 않는다(브라우저가 낸 사건도 '위로 올림'으로 읽힘)");
    // 화면 연결 — 대화 칸에 붙이고, 입력칸을 누르면(키보드가 뜬다) 맨 아래로
    assert.match(talk, /watchBottom\(node, \(\) => stick\.current\)/, "대화 칸에 맨 아래 붙이기를 건다(붙어 있는지는 손님이 마지막으로 스크롤한 자리 — stick)");
    assert.match(talk, /onFocus=\{\(\) => \{ setAttach\(false\); toBottom\(\); \}\}/, "입력칸을 누르면 맨 아래로(키보드가 떠도 최신 것이 입력칸 위에)");
    assert.match(talk, /const toBottom = \(\) => \{[^}]*stick\.current = true;[^}]*node\.scrollTop = node\.scrollHeight;/, "맨 아래로 = 붙임 표시 + 바로 맨 아래");
  });

  await rule("E) 머리줄 단추 · 알약이 차지하는 띠에서는 대화 글이 비치지 않는다 — 위 흐림은 단추 아래 끝까지 바탕색, 그 뒤 투명으로(높이는 실측 표 값 그대로)", () => {
    const frame = read("app/plan/talk/frame.module.css");
    const head = decl(frame, ".head"), round = decl(frame, ".round"), who = decl(frame, ".whoPlain"), fade = decl(frame, ".fade");
    const top = head["padding-top"].match(/^calc\((.+)\)$/)?.[1];
    assert.ok(top, `머리줄 위 여백 모양이 달라요(${head["padding-top"]})`);
    assert.equal(who["min-height"], round.height, "가운데 알약 칸도 단추와 같은 높이 띠 안에");
    assert.equal(fade.background, `linear-gradient(var(--talk-bg) calc(${top} + ${round.height}), transparent)`, "단추 아래 끝(머리줄 위 여백 + 단추 높이)까지 바탕색 그대로, 그 뒤 투명으로");
    assert.equal(fade.height, `calc(${mv("talk/frame.fade")}px + env(safe-area-inset-top))`, "흐림 높이는 실측 그대로");
    assert.ok(Number(fade["z-index"]) < Number(head["z-index"]), "흐림은 단추 밑, 대화 위");
  });

  await rule("H) 여러 줄 입력칸은 실측 배치 그대로 — 글은 위 칸 꽉, ＋ · 🎤 · 보내기는 아래 줄 · 5줄까지", () => {
    const css = read("app/plan/talk/talk.module.css");
    assert.equal(mv("doc10/3-10/input.multilineButtonRow"), "아래 줄", "실측: 여러 줄이면 단추는 아래 줄");
    assert.equal(decl(css, ".composer[data-multi]")["grid-template-areas"], '"text text text text" "plus . mic send"', "글은 위 칸 꽉 · ＋ · 🎤 · 보내기는 아래 줄");
    const lineHeight = parseFloat(decl(css, ".composer textarea")["line-height"]);
    const pad = decl(css, ".composer[data-multi] textarea").padding.split(/\s+/).map(parseFloat);
    const cap = Number(talk.match(/MAX_LINES_HEIGHT = (\d+)/)?.[1]);
    assert.equal(cap, mv("doc10/3-10/input.maxVisibleLines") * lineHeight + pad[0] + pad[2], "보이는 줄은 실측 줄 수까지(줄 높이 × 줄 수 + 위아래 안쪽 여백)");
  });

  await rule("L) 말풍선은 쉼표(문장 중간)로 끝나지 않는다 — 걸음 사이 · AI 의 빈 줄 모두, 흐르는 중 · 확정 뒤 모두. 도구가 도는 동안 '답 쓰는 중'을 쓰지 않는다", async () => {
    const midSentence = (bubble: string) => /[,，、]\s*$/.test(bubble);
    // ① 엔진 — 도구 앞 말이 쉼표로 끝나면 다음 걸음 말과 한 문장으로(빈 줄 없음). 문장으로 끝났으면 예전처럼 새 문단
    const { runTalkTurn } = await import("../lib/talk/engine");
    const say = async (lead: string, after: string) => {
      const events: Array<{ type: string; text?: string; parts?: number[] }> = [];
      let step = 0;
      const tool = { name: "stop_work", status: "ready" as const, activity: "명령 실행 중" as const, when: "", description: "", input_schema: { type: "object" }, run: async () => ({ ok: true }) };
      const model = async (request: { onText(chunk: string): void }) => {
        step += 1;
        if (step === 1) { request.onText(lead); return { ok: true, text: lead, content: [{ type: "text", text: lead }, { type: "tool_use", id: "c1", name: "stop_work", input: {} }], calls: [{ id: "c1", name: "stop_work", input: {} }], stopReason: "tool_use", usage: null }; }
        request.onText(after); return { ok: true, text: after, content: [{ type: "text", text: after }], calls: [], stopReason: "end_turn", usage: null };
      };
      await runTalkTurn({ message: "그만해 줘", history: [], state: "" }, { model: model as never, system: "", tools: [tool as never], context: { emit: (event: never) => events.push(event) } as never, maxSteps: 4 });
      const final = events.find((event) => event.type === "assistant")!;
      return { text: final.text!, parts: final.parts!, stream: events.filter((event) => event.type === "text").map((event) => event.text!) };
    };
    const joined = await say("네,", "하던 일을 멈췄어요. 아무것도 보내지 않았어요.");
    assert.equal(joined.text, "네, 하던 일을 멈췄어요. 아무것도 보내지 않았어요.", "쉼표로 끝난 도구 앞 말은 다음 말과 한 문장(빈 줄 없음)");
    assert.deepEqual(splitByParts(joined.text, joined.parts), [joined.text], "말풍선 하나");
    const apart = await say("네, 멈출게요.", "멈췄어요.");
    assert.equal(apart.text, "네, 멈출게요.\n\n멈췄어요.", "문장으로 끝났으면 예전처럼 새 문단(말풍선 둘)");
    // ② 말풍선 자르기 — AI 가 쓴 빈 줄도 쉼표 뒤에서는 나누지 않는다(목록이 앞 문단에 붙는 것과 같은 자리 · paragraphRanges)
    const typed = "네,\n\n안 읽은 메일은 확인하지 못했어요.\n\n다른 걸 도와 드릴까요?";
    assert.equal(paragraphRanges(typed).length, 2, "쉼표로 끝난 문단은 다음 문단과 한 말풍선");
    // ③ 흐르는 중 · 확정 뒤 — 어떤 글자 수까지 와도 보이는 말풍선과 확정 말풍선 어디에도 쉼표로 끝나는 것이 없다
    const { settledBubbles } = await import("../lib/talk/stream-events");
    for (const text of [typed, joined.text, apart.text, "첫째,\n\n둘째,\n\n끝이에요.", "좋아요, 그럼\n\n- 가\n- 나"]) {
      for (let at = 1; at <= text.length; at++) for (const bubble of settledBubbles(text.slice(0, at))) assert.ok(!midSentence(bubble), `흐르는 중 쉼표로 끝나는 말풍선: ${JSON.stringify(bubble)} (${JSON.stringify(text.slice(0, at))})`);
      for (const bubble of splitByParts(text, bubbleParts(text)).slice(0, -1)) assert.ok(!midSentence(bubble), `확정 말풍선이 쉼표로 끝남: ${JSON.stringify(bubble)}`);
    }
    // ④ 도구 앞 말('네,')이 숨어 있는 동안 도구가 돌면 덩어리는 다시 열려 도구 줄이 마지막 — '답 쓰는 중'은 도구가 끝나고 글이 다시 올 때만
    const T = await import("../lib/talk/thinking");
    const { talkWriting } = await import("../lib/talk/stream-events");
    const T0 = Date.parse("2026-12-06T12:23:00Z");
    let answer: import("../lib/talk/protocol").TalkMessage = { id: "s-a", role: "assistant", text: "", at: T0, thinking: T.thinkingStart(T0) };
    answer = T.thinkingOn(answer, { type: "activity", state: "thinking", label: "생각 중…", typing: true }, T0 + 1_000);
    answer = { ...answer, text: "네," };
    answer = T.thinkingOn(answer, { type: "activity", state: "tool", label: "명령 실행 중", tool: "stop_work" }, T0 + 2_000);
    const running = T.thinkingPlan([answer], { streaming: "s-a", writing: talkWriting([answer], "s-a") } as never).top.get("s-a")!;
    assert.equal(running.state, "live", "도구가 도는 동안 덩어리는 도는 중");
    assert.notEqual(running.lines.at(-1)?.text, T.THINKING_WORDS.write, "도구가 도는 동안 마지막 줄은 도구 줄('답 쓰는 중' 아님)");
    assert.deepEqual(settledBubbles(answer.text), [], "숨은 '네,' 는 보이지 않는다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙이 지켜지지 않아요`); process.exit(1); }
  console.log("\ntalk screen fit: 맨 아래는 입력칸 위 · 머리줄 띠에 글 비침 없음 · 여러 줄 입력칸 실측 배치 · 쉼표로 끝나는 말풍선 없음");
}
main().catch((error) => { console.error(error); process.exit(1); });
