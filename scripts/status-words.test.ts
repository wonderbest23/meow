import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";

/*
 * 상태 한 줄 문구 = 참고 앱 실측 다섯 가지뿐(저장소 밖 명세 16 '정리' · 10 §3-1 · §12-5 · §12-9).
 *   생각 중…        두뇌가 다음 걸음을 고르는 동안(시작 · 걸음 사이)
 *   웹 검색 중      검색만 할 때(브라우저를 열지 않음)
 *   웹 둘러보는 중  서버 브라우저에서 무엇이든 하는 동안(열기 · 읽기 · 누르기 · 적기 — 참고 앱은 나누지 않는다)
 *   명령 실행 중    브라우저 밖 작업(도구 실행)
 *   입력 중…        답 말풍선을 쓰는 동안(답 바로 앞) — 답이 끝나거나 카드가 뜨면 사라진다
 * 문구는 lib/agent/status-words.ts 한 곳. 대화 엔진 · 도구 표 · 작업 서버 · 화면이 모두 그 표에서만 고른다(뒤에 '…'를 덧붙이지 않는다).
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const MEASURED = ["생각 중…", "웹 검색 중", "웹 둘러보는 중", "명령 실행 중", "입력 중…"];

async function main() {
  const table = existsSync(new URL("../lib/agent/status-words.ts", import.meta.url)) ? await import("../lib/agent/status-words" as string) as { STATUS_WORDS: Record<string, string>; STATUS_LINES: readonly string[] } : null;

  await rule("표 — 실측 다섯 가지 그대로(lib/agent/status-words.ts)", () => {
    assert.ok(table, "lib/agent/status-words.ts 가 없어요");
    assert.deepEqual({ ...table!.STATUS_WORDS }, { thinking: MEASURED[0], search: MEASURED[1], browse: MEASURED[2], command: MEASURED[3], typing: MEASURED[4] });
    assert.deepEqual([...table!.STATUS_LINES], MEASURED);
  });

  await rule("대화 엔진 · 도구 표 — 생각 중… 으로 시작하고, 도구 줄은 검색 · 둘러보기 · 명령 실행 셋 중 하나", async () => {
    const tools = await import("../lib/talk/tools" as string) as { TALK_THINKING: string; TALK_TOOLS: Array<{ name: string; activity: string }> };
    assert.equal(tools.TALK_THINKING, MEASURED[0], "생각 중 문구");
    for (const tool of tools.TALK_TOOLS) assert.ok([MEASURED[1], MEASURED[2], MEASURED[3]].includes(tool.activity), `도구 ${tool.name} 의 줄 '${tool.activity}' 이 실측 다섯 가지(검색 · 둘러보기 · 명령 실행)가 아니에요`);
  });

  await rule("작업 서버(서버 브라우저) — 생각 중… / 웹 둘러보는 중 둘만(걸음 종류로 나누지 않음 · 다시 시도도 생각 중…)", async () => {
    const run = await import("../lib/agent/run/activity" as string) as { THINKING_LABEL: string; RETRYING_LABEL: string; ACTIVITY_LABEL: Record<string, string>; ACTIVITY_LABELS: readonly string[] };
    assert.equal(run.THINKING_LABEL, MEASURED[0]); assert.equal(run.RETRYING_LABEL, MEASURED[0], "다시 시도는 실측에 없는 줄 — 생각 중…");
    for (const [kind, label] of Object.entries(run.ACTIVITY_LABEL)) assert.equal(label, MEASURED[2], `걸음 ${kind}: '${label}' — 브라우저 안의 일은 모두 '웹 둘러보는 중'`);
    for (const label of run.ACTIVITY_LABELS) assert.ok(MEASURED.includes(label), `표에 없는 줄: ${label}`);
  });

  await rule("작업 서버가 옛 글을 보내도 실측 다섯 가지로 — 웹 쪽이 state 로 고른다(버전이 달라도 상태 줄이 사라지지 않게)", () => {
    const service = read("lib/agent/remote/service.ts");
    assert.match(service, /STATUS_LINES\.includes\(/, "실측 표에 있는 글만 그대로");
    assert.match(service, /state === "tool" \? STATUS_WORDS\.browse : STATUS_WORDS\.thinking/, "모르는 글은 state 로(도구 → 웹 둘러보는 중, 그 밖 → 생각 중…)");
  });

  /*
   * 바꾼 까닭(2026-12-06 사장님 결정 "우리는 채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼"): 대화 화면은 머리줄 상태 줄을 그리지 않는다 —
   * 진행은 대화 안 '생각하는 중' 덩어리(우리 것 문구 lib/talk/thinking.ts THINKING_WORDS). 덩어리 줄도 표에서만 고르고(활동 글 · AI 가 지은 말을 그대로 쓰지 않는다),
   * 표의 다섯 가지 글이 오면 덩어리 문구 하나로 바꾼다. 작업 서버 · 작업 카드 · 대화 엔진은 지금처럼 이 표에서만 고른다.
   */
  await rule("화면 — 머리줄 상태 줄 없음(대화 안 덩어리) · 덩어리 줄은 표에서만 · 글이 오면 입력 중… · 카드가 뜨면 사라짐", async () => {
    const talk = read("app/plan/talk/Talk.tsx"), card = read("components/agent-run-card.tsx");
    assert.ok(!/statusText\.replace\(\/…\$\/, ""\)\}…/.test(talk) && !/\}…<\/small>/.test(talk), "대화 상태 줄이 글 뒤에 '…'를 덧붙여요(웹 둘러보는 중… — 실측은 '…' 없음)");
    assert.ok(!/data-talk-activity/.test(talk), "머리줄 상태 줄이 없다(진행은 대화 안 덩어리)");
    const thinking = await import("../lib/talk/thinking" as string) as { activityWord(event: object): string | null; liftedWord(text: string): string; THINKING_WORDS: Record<string, string>; THINKING_TOOL_WORDS: Record<string, string> };
    const words = new Set([...Object.values(thinking.THINKING_WORDS), ...Object.values(thinking.THINKING_TOOL_WORDS)]);
    for (const label of MEASURED) {
      const said = thinking.activityWord({ type: "activity", state: "tool", label });
      assert.ok(said === null || words.has(said), `활동 글 '${label}' 의 덩어리 줄 '${said}' 이 덩어리 표에 없어요`);
      assert.ok(words.has(thinking.liftedWord(label)), `올라온 한 줄 '${label}' 이 덩어리 표의 말로 바뀌지 않아요`);
    }
    assert.ok(words.has(thinking.activityWord({ type: "activity", state: "tool", label: "아무 글이나 AI 가 지은 말", tool: "모르는_도구" }) ?? ""), "모르는 도구 · 지은 말은 표의 '할 일 처리하는 중'");
    const typed = [...talk.matchAll(/setActivity\("([^"]+)"\)/g)].map((match) => match[1]);
    assert.deepEqual(typed, [], `대화 화면이 상태 글을 손으로 적었어요(표에서만): ${typed.join(" · ")}`);
    // 머리줄로 올리는 한 줄(onLine)도 표에서만 — 대화 · 통화 · 작업 카드 모두
    for (const file of readdirSync(new URL("../app/plan/talk/", import.meta.url)).filter((name) => name.endsWith(".tsx")).map((name) => `app/plan/talk/${name}`).concat("components/agent-run-card.tsx")) {
      const literal = [...read(file).matchAll(/onLine\(\{ text: (?:[^,]*\? )?"([^"]+)"/g)].map((match) => match[1]);
      assert.deepEqual(literal, [], `${file}: 머리줄 상태 한 줄을 손으로 적었어요(표에서만): ${literal.join(" · ")}`);
    }
    assert.match(talk, /event\.type === "text"\) \{ setActivity\(STATUS_WORDS\.typing\);/, "답 글이 오는 동안 '입력 중…'");
    assert.match(talk, /event\.type === "card"\) \{ setActivity\(""\);/, "카드가 뜨면 상태 줄이 사라진다(12-9)");
    assert.ok(!/label\}…`/.test(card), "작업 카드가 상태 글 뒤에 '…'를 덧붙여요");
    assert.ok(!/"일 시작하는 중"/.test(card), "작업 시작 전 줄 '일 시작하는 중' — 실측은 '생각 중…'");
    assert.match(card, /const liftedText = !state \? STATUS_WORDS\.thinking : state\.activity\?\.label \?\? STATUS_WORDS\.thinking;/, "위로 올리는 한 줄 = 실측 다섯 가지만(마지막 걸음 글 · 연결 안내 글을 올리지 않음)");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall status-words rules passed");
}

void main();
