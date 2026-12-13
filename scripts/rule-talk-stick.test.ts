import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 답이 끝난 뒤 마지막 말풍선은 입력창에 가리지 않는다: 맨 아래에 붙은 화면은 손님이 위로 올리기 전까지 붙어 있다(2026-12-10 손님 대화 점검 13차 17).
 *   까닭: 우리가 맨 아래로 놓은 뒤 다음 그림 차례에 오는 스크롤 사건이, 그 사이 늘어난 내용(확정 답 다시 감기 · 카드)을 '멀어짐'으로 읽어 붙음을 풀었다.
 *   1) 판정 함수(app/plan/talk/talk-stick.ts) — {가까움 · 내용만 늘어남(작게 · 크게) · 손님이 위로 · 손님이 아래로(붙음 풀린 뒤)} 칸마다
 *   2) 흉내 — 놓기 → 내용 +300px(사건 전) → 사건: 붙음 그대로 · 다시 맨 아래 · 마지막 것 아래끝 ≤ 칸 아래끝
 *   3) 화면 코드 — 스크롤 사건은 이 함수로만 판정 · 놓기는 그리기 전(useLayoutEffect) · 답이 끝난 뒤 두 그림 차례 · 글꼴 · 그림 받음마다 다시 붙임 · 화면 규칙에 '답이 끝난 직후' 상태
 * 규칙 — 화면이 일부러 어떤 말로 가면(대화 찾기 결과 · 보관함 '대화에서 보기' · 알림 작업 열기) 그 말이 화면에 남는다(2026-12-13 화면 규칙 talk-search, #891 ~ #896 모든 PR 검사).
 *   까닭: 붙음을 스크롤 사건으로만 풀었다 — 그 말을 가운데로 내린 직후, 같은 차례에 걸린 다시 붙이기(답 끝난 뒤 0.4초 · 두 그림 차례 · 글꼴 · 크기 감시)가
 *   스크롤 사건보다 먼저 와 맨 아래로 되돌렸다. 손님은 누른 말을 못 보고 '최신으로' 단추도 없었다(13차 17 의 다시 붙이기가 들어온 #856 부터).
 *   4) 한 길(goToMessage) — 내리기 전에 붙음을 풀고, 간 자리로 붙음 · '최신으로'를 바로 정한다: {멀리 · 맨 아래 가까이} 칸마다, 다시 붙이기가 사건보다 먼저 와도 그 자리
 *   5) 화면 코드 — 대화 화면에서 말로 가는 곳(찾기 · 대화에서 보기 · 알림 작업)은 모두 이 한 길만 쓴다(scrollIntoView 는 talk-stick.ts 한 군데)
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
let failed = 0;
async function rule(name: string, body: () => void | Promise<void>) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  const { stickAfterScroll, STICK_NEAR_PX } = await import("../app/plan/talk/talk-stick");
  await rule("1) 판정 칸", () => {
    const base = { scrollHeight: 2000, clientHeight: 600 };
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: false }, "맨 아래");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1400 - STICK_NEAR_PX + 10, pinned: null, stick: false }), { stick: true, repin: false }, "가까우면 붙음");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2300, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: true }, "손님은 그대로 · 내용 +300 → 다시 붙임(13차 17)");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2040, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: true }), { stick: true, repin: false }, "내용 조금 늘어남 → 가까움");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 900, pinned: 1400, stick: true }), { stick: false, repin: false }, "손님이 위로 올림 → 풀림");
    assert.deepEqual(stickAfterScroll({ ...base, scrollTop: 1000, pinned: null, stick: false }), { stick: false, repin: false }, "풀린 뒤 조금 내림 → 그대로 풀림");
    assert.deepEqual(stickAfterScroll({ scrollHeight: 2300, clientHeight: 600, scrollTop: 1400, pinned: 1400, stick: false }), { stick: false, repin: false }, "풀려 있던 화면은 내용이 늘어도 끌어내리지 않는다");
  });

  await rule("2) 흉내 — 놓기 → 사건 전에 내용 +300 → 사건 → 마지막 것이 칸 안", () => {
    const view = { scrollHeight: 2000, clientHeight: 600, scrollTop: 0 };
    let stick = true, pinned: number | null = null;
    const pin = () => { view.scrollTop = view.scrollHeight - view.clientHeight; pinned = view.scrollTop; };
    pin();
    view.scrollHeight += 300; // 확정 답 다시 감김 + 카드(사건 전)
    const next = stickAfterScroll({ ...view, pinned, stick });
    stick = next.stick; if (next.repin) pin();
    assert.equal(stick, true);
    assert.ok(view.scrollHeight - view.scrollTop - view.clientHeight <= 0, "마지막 것 아래끝 ≤ 칸 아래끝");
  });

  await rule("3) 화면 코드 · 화면 규칙", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /stickAfterScroll\(\{/, "스크롤 사건은 판정 함수로");
    assert.doesNotMatch(talk, /stick\.current = node\.scrollHeight - node\.scrollTop - node\.clientHeight < 96/, "위치만 보는 예전 판정 없음");
    assert.match(talk, /useLayoutEffect\(\(\) => \{ const node = thread\.current; if \(node && stick\.current\) pin\(node\); \}/, "놓기는 그리기 전");
    assert.match(talk, /requestAnimationFrame\(\(\) => \{ again\(\); frame = requestAnimationFrame\(again\); \}\)/, "두 그림 차례");
    assert.match(talk, /document\.fonts\?\.ready\.then\(again\)/, "글꼴 준비");
    assert.match(talk, /addEventListener\("load", again, true\)/, "그림 받음");
    const ui = read("scripts/ui-rules.d/talk-bottom-visible.mjs");
    assert.match(ui, /답이 끝난 직후/, "화면 규칙에 답이 끝난 직후 상태");
  });

  await rule("4) 일부러 어떤 말로 가면 — 다시 붙이기가 스크롤 사건보다 먼저 와도 그 말이 화면에 남고 '최신으로'가 뜬다", async () => {
    const stickModule: Record<string, unknown> = await import("../app/plan/talk/talk-stick");
    const goToMessage = stickModule.goToMessage as undefined | ((node: { scrollIntoView(options: ScrollIntoViewOptions): void }, thread: { scrollTop: number; scrollHeight: number; clientHeight: number } | null, refs: { stick: { current: boolean }; pinned: { current: number | null } }) => boolean);
    assert.equal(typeof goToMessage, "function", "말로 가는 한 길 goToMessage 가 talk-stick.ts 에 있다");
    // 미리보기에서 잰 자리(375 · 2026-12-13): 맨 아래 3424 · 누른 말을 가운데로 = 331
    const scene = (target: number) => {
      const thread = { scrollTop: 3424, scrollHeight: 4129, clientHeight: 705 };
      const refs = { stick: { current: true }, pinned: { current: 3424 as number | null } };
      const options: ScrollIntoViewOptions[] = [];
      const node = { scrollIntoView: (option: ScrollIntoViewOptions) => { options.push(option); thread.scrollTop = target; } };
      // 같은 차례의 다시 붙이기(Talk.tsx again · 크기 감시) — 붙어 있으면 맨 아래로
      const again = () => { if (refs.stick.current) { thread.scrollTop = thread.scrollHeight - thread.clientHeight; refs.pinned.current = thread.scrollTop; } };
      return { thread, refs, options, node, again };
    };
    // 멀리 — 그 말이 남고 '최신으로'. 대화 찾기 결과(?msg=)와 보관함 '대화에서 보기'(?find=)는 같은 한 길(goTo)로 간다(5)
    const far = scene(331);
    const away = goToMessage!(far.node, far.thread, far.refs);
    // 늦게 오는 맨 아래로 내리기 — 답 끝 0.4초 · 두 그림 차례 · 글꼴 · 그림 받음 · 크기 감시 · 서버 기록 합치기 뒤 그리기 전 놓기(모두 붙어 있을 때만 — 5)
    for (const late of ["0.4초", "그림 차례", "글꼴", "그림 받음", "크기 감시", "서버 기록 합치기"]) {
      far.again();
      assert.equal(far.thread.scrollTop, 331, `${late} 다시 붙이기가 사건보다 먼저 와도 그 자리`);
    }
    assert.equal(away, true, "아래에서 멀어졌다 → '최신으로' 단추");
    assert.deepEqual(far.options, [{ block: "center" }], "그 말을 가운데로 한 번");
    const event = stickAfterScroll({ ...far.thread, pinned: far.refs.pinned.current, stick: far.refs.stick.current });
    assert.deepEqual(event, { stick: false, repin: false }, "늦게 온 스크롤 사건도 붙음을 다시 걸지 않는다");
    // 맨 아래 가까이 — 붙음 그대로(새 답을 따라간다) · 단추 없음
    const near = scene(3424 - STICK_NEAR_PX + 20);
    assert.equal(goToMessage!(near.node, near.thread, near.refs), false, "맨 아래 가까이면 단추 없음");
    assert.equal(near.refs.stick.current, true, "맨 아래 가까이면 붙음 그대로");
    // 대화 칸을 모르면(그리기 전) 붙음만 풀고 멀어진 것으로 본다
    const none = scene(331);
    assert.equal(goToMessage!(none.node, null, none.refs), true);
    assert.equal(none.refs.stick.current, false);
  });

  await rule("5) 화면 코드 — 찾기 결과 · 대화에서 보기 · 알림 작업 열기가 모두 이 한 길로 간다", () => {
    const talk = read("app/plan/talk/Talk.tsx"), extras = read("app/plan/talk/use-talk-extras.ts"), stick = read("app/plan/talk/talk-stick.ts");
    assert.equal(stick.match(/\.scrollIntoView\(/g)?.length, 1, "말로 내리는 곳은 talk-stick.ts 한 군데");
    assert.match(stick, /refs\.stick\.current = false;\s*refs\.pinned\.current = null;\s*node\.scrollIntoView\(\{ block: "center" \}\);/, "내리기 전에 붙음을 푼다");
    for (const [name, source] of [["Talk.tsx", talk], ["use-talk-extras.ts", extras]] as const) assert.doesNotMatch(source, /scrollIntoView\(/, `${name} 는 직접 내리지 않는다(goToMessage 로)`);
    assert.match(talk, /const goTo = useCallback\(\(node: Element\) => setAway\(goToMessage\(node, thread\.current, \{ stick, pinned \}\)\), \[\]\);/, "대화 화면의 한 길 — 붙음 두 값과 대화 칸을 넘기고 '최신으로'를 바로");
    assert.match(talk, /useTalkFind\(ready, messages, goTo\);/, "보관함 '대화에서 보기'");
    assert.match(talk, /useTalkJump\(ready, messages, goTo\);/, "대화 찾기 결과");
    assert.match(talk, /querySelector\("\[data-talk-open-run\]"\); if \(node\) goTo\(node\);/, "알림 [확인하기] 작업");
    const land = extras.slice(extras.indexOf("function useLandOnce("));
    assert.match(land, /go\(node\);\s*node\.setAttribute\(mark, ""\);/, "한 내리기(useLandOnce)는 넘겨받은 길로 간 뒤 표시를 단다");
    // 늦게 오는 맨 아래로 내리기(그리기 전 놓기 · 답 끝 다시 붙이기 · 크기 감시 · 스크롤 사건)는 모두 붙어 있을 때만 — 그래서 붙음을 먼저 푼 한 길이 자리를 지킨다
    const pins = talk.split("\n").filter((line) => /\bpin\((node|thread\.current)\)/.test(line));
    assert.ok(pins.length >= 4, `맨 아래로 내리는 곳 ${pins.length}곳을 찾았다`);
    for (const line of pins) assert.match(line, /if \([^()]*\bstick\.current\b[^()]*\) pin\(|if \(next\.repin\) pin\(/, `붙어 있을 때만 내린다: ${line.trim().slice(0, 90)}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-talk-stick: all rules passed");
}
void main();
