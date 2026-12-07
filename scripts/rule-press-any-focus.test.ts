import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { createPressHold, PRESS_HOLD, type PressClock } from "../lib/talk/press-hold";

/*
 * 규칙: 길게 누르기는 입력창 초점 여부와 무관하게 뜬다 — 손가락이 움직였는지로만 끊고, 누른 요소가 손가락 밑에서 움직인 것(자리 이동)으로는 끊지 않는다.
 * 2026-12-07 사이트 점검 A-29: 말을 보낸 직후(입력창에 커서) 말풍선을 0.9초 눌러도 메뉴가 안 떴다. 누르는 순간 입력창 초점이 풀려 아래 탭 줄이 돌아오고
 *   말풍선이 손가락 밑에서 밀려 pointerleave 가 났는데, 길게 누르기가 그걸 '뗌'으로 보고 타이머를 지웠다(TalkPress.tsx onPointerLeave: clear).
 * 칸: 누른 뒤 일어나는 일 6 가지 × 결과(뜸 · 안 뜸)
 *   자리 이동(아무 이벤트 없음 — 끊는 길이 없다) · slop 안 움직임 · slop 넘게 움직임 · 뗌 · 브라우저 취소 · 다시 누름
 * + 길게 누르기를 쓰는 모든 곳(app · components 의 onContextMenu 와 함께 타이머를 거는 곳)은 lib/talk/press-hold.ts 한 판정만 쓴다 —
 *   pointerleave · pointerout · blur 로 끊는 손수 만든 판정이 없다.
 * 실제 화면(입력창 초점 → 말풍선 길게 누르기 → 메뉴)은 scripts/ui-rules.d/talk-press-while-typing.mjs.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 20).join("\n     ") : String(error)}`); }
}
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/** 가짜 시계 — 시간을 손으로 민다 */
function fakeClock() {
  let now = 0, next = 1;
  const jobs = new Map<number, { at: number; run: () => void }>();
  const clock: PressClock = { set: (run, ms) => { const id = next++; jobs.set(id, { at: now + ms, run }); return id; }, clear: (id) => { jobs.delete(id); } };
  const advance = (ms: number) => { now += ms; for (const [id, job] of [...jobs]) if (job.at <= now) { jobs.delete(id); job.run(); } };
  return { clock, advance };
}

type Step = "shift" | "smallMove" | "bigMove" | "up" | "cancel" | "pressAgain";
const EXPECT: Record<Step, boolean> = { shift: true, smallMove: true, bigMove: false, up: false, cancel: false, pressAgain: true };

rule("6 칸 — 누른 뒤 무엇이 일어나도 결과가 표와 같다(자리 이동은 끊지 않는다)", () => {
  for (const step of Object.keys(EXPECT) as Step[]) {
    const { clock, advance } = fakeClock();
    let fired = 0;
    const hold = createPressHold(() => { fired++; }, clock);
    hold.down(100, 200);
    advance(PRESS_HOLD.holdMs / 3);
    if (step === "smallMove") hold.move(100 + PRESS_HOLD.slop - 1, 200);
    if (step === "bigMove") hold.move(100, 200 + PRESS_HOLD.slop + 1);
    if (step === "up" || step === "cancel") hold.end();
    if (step === "pressAgain") hold.down(100, 200);
    // shift: 말풍선이 손가락 밑에서 밀렸다 — 좌표는 그대로라 아무 일도 하지 않는다
    advance(PRESS_HOLD.holdMs);
    assert.equal(fired, EXPECT[step] ? 1 : 0, `${step}: ${EXPECT[step] ? "떠야" : "안 떠야"} 해요`);
    assert.equal(hold.pending(), false, `${step}: 끝난 뒤 남은 타이머가 없어요`);
  }
});

rule("말풍선 길게 누르기(usePress) — 판정은 press-hold 한 곳 · 포인터를 잡는다 · leave/out/blur 로 끊지 않는다", () => {
  const press = read("app/plan/talk/TalkPress.tsx");
  const hook = press.slice(press.indexOf("export function usePress("), press.indexOf("export function TalkMenu("));
  assert.ok(hook.length > 100, "usePress 를 찾지 못했어요");
  assert.match(hook, /createPressHold\(/, "lib/talk/press-hold.ts 판정을 쓴다");
  assert.match(hook, /setPointerCapture\?\.\(event\.pointerId\)/, "누른 요소가 움직여도 move · up 이 오게 포인터를 잡는다");
  for (const bad of ["onPointerLeave", "onPointerOut", "onMouseLeave", "onBlur"]) assert.ok(!hook.includes(bad), `${bad} 로 길게 누르기를 끊어요 — 자리 이동 · 초점 풀림은 뗌이 아니에요`);
  assert.ok(!/setTimeout\([^)]*\b450\b/.test(press), "타이머를 손수 걸지 않는다(판정 한 곳)");
});

rule("길게 누르기를 쓰는 곳은 모두 같은 판정 — 손수 만든 0.45초 타이머 · leave 로 끊는 곳 없음", () => {
  const files: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) { if (name !== "node_modules") walk(path); } else if (name.endsWith(".tsx")) files.push(path); } };
  walk(join(ROOT, "app")); walk(join(ROOT, "components"));
  const bad: string[] = [];
  for (const file of files) {
    const code = readFileSync(file, "utf8");
    // 길게 누르기 모양: 오른쪽 클릭(onContextMenu)을 받으면서 누를 때 타이머를 거는 곳
    if (!/onContextMenu/.test(code) || !/onPointerDown/.test(code) || !/setTimeout/.test(code)) continue;
    if (/onPointerLeave\s*[:=]/.test(code) && !/createPressHold/.test(code)) bad.push(relative(ROOT, file));
  }
  assert.deepEqual(bad, [], `손수 만든 길게 누르기가 pointerleave 로 끊어요: ${bad.join(", ")}`);
});

if (failures.length) { console.log(`${failures.length} rule(s) failed`); process.exitCode = 1; }
else console.log("rule-press-any-focus: all rules passed");
