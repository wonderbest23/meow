import assert from "node:assert/strict";

/*
 * 규칙: '생각하는 중' 덩어리의 줄은 같은 글이 두 번 나오지 않는다 — 처음 나온 차례 그대로 하나씩.
 *   2026-12-10 손님 대화 점검 6차: 웹 검색 → 생각 → 웹 검색 → 생각 … 이 '웹 검색하는 중 / 생각하는 중 / 웹 검색하는 중 / 생각하는 중'으로 펼쳐졌다(바로 앞 줄만 비교).
 *   거르는 곳은 화면 · 서버 기록이 함께 쓰는 한 함수(lib/talk/thinking.ts — withLine · cleanThinking · thinkingPlan 이 모두 uniqueLines 를 지난다).
 * 칸(실제 AI 0):
 *   1) thinkingSee 로 도구 · 생각이 번갈아 와도 같은 줄은 하나(처음 나온 차례)
 *   2) 저장된 덩어리(cleanThinking — 서버 기록 meta · 이 기기 기록)에 겹친 줄이 있어도 하나씩
 *   3) 일 카드 덩어리(맡긴 차례 + 일의 걸음 + 결과 차례를 합친 것)도 하나씩
 *   4) 서버 기록(history.ts 의 runTalkTurn 기록 길)도 같은 함수 — thinkingSee 결과가 곧 기록
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T0 = Date.parse("2026-12-10T09:00:00Z");

async function main() {
  const T = await import("../lib/talk/thinking");
  type Ev = import("../lib/talk/protocol").TalkEvent;
  type Msg = import("../lib/talk/protocol").TalkMessage;
  const texts = (lines: ReadonlyArray<{ text: string }>) => lines.map((line) => line.text);
  const noRepeat = (list: string[], where: string) => assert.equal(new Set(list).size, list.length, `${where}: 겹친 줄 ${JSON.stringify(list)}`);

  await rule("1) 도구 · 생각이 번갈아 와도 같은 줄은 하나 — 처음 나온 차례 그대로", () => {
    let thinking = T.thinkingStart(T0) as ReturnType<typeof T.thinkingStart> | undefined;
    const events: Ev[] = [
      { type: "activity", state: "tool", label: "웹 검색 중", tool: "web_search" },
      { type: "activity", state: "thinking", label: "생각 중…" },
      { type: "activity", state: "tool", label: "명령 실행 중", tool: "find_priced_providers" },
      { type: "activity", state: "retrying", label: "다시" },
      { type: "activity", state: "tool", label: "웹 검색 중", tool: "web_search" },
      { type: "activity", state: "tool", label: "명령 실행 중", tool: "find_priced_providers" },
      { type: "activity", state: "retrying", label: "다시" },
      { type: "activity", state: "tool", label: "웹 검색 중", tool: "web_search" },
    ];
    events.forEach((event, i) => { thinking = T.thinkingSee(thinking, event, T0 + 10 + i); });
    const list = texts(thinking!.lines);
    noRepeat(list, "thinkingSee");
    const firsts: string[] = [];
    for (const event of events) { const word = event.type === "activity" ? T.activityWord(event) : null; if (word && !firsts.includes(word)) firsts.push(word); }
    assert.deepEqual(list.slice(1), firsts, "처음 나온 차례");
  });

  await rule("2) 저장된 덩어리(cleanThinking)에 겹친 줄이 있어도 하나씩", () => {
    const raw = { startedAt: T0, endedAt: T0 + 9, lines: ["부탁 읽는 중", "웹 검색하는 중", "생각하는 중", "웹 검색하는 중", "생각하는 중", "웹 검색하는 중"].map((text, i) => ({ text, at: T0 + i })) };
    const clean = T.cleanThinking(raw)!;
    assert.deepEqual(texts(clean.lines), ["부탁 읽는 중", "웹 검색하는 중", "생각하는 중"]);
  });

  await rule("3) 일 카드 덩어리(합친 줄)도 하나씩", () => {
    const line = (text: string, at: number) => ({ text, at });
    const messages: Msg[] = [
      { id: "u1", role: "user", text: "예스24 베스트셀러 알려 줘", at: T0 },
      { id: "u1-a", role: "assistant", text: "", at: T0 + 1, thinking: { startedAt: T0 + 1, endedAt: T0 + 3, lines: [line("부탁 읽는 중", T0 + 1), line("할 일 처리하는 중", T0 + 2)] },
        cards: [{ kind: "work", id: "w1", title: "베스트셀러", line: "", goal: "베스트셀러", runId: "run1", at: T0 + 2, thinking: { startedAt: T0 + 2, lines: [line("할 일 처리하는 중", T0 + 3), line("사이트 여는 중", T0 + 4), line("할 일 처리하는 중", T0 + 5)] } } as never] },
    ];
    const plan = T.thinkingPlan(messages, { now: T0 + 9 });
    noRepeat(texts(plan.work.get("w1")!.lines), "일 카드 덩어리");
  });

  await rule("4) 화면 · 서버 기록이 같은 함수 — uniqueLines 가 내보내지고 기록 길(history.ts)은 thinkingSee 를 쓴다", async () => {
    assert.equal(typeof (T as Record<string, unknown>).uniqueLines, "function", "lib/talk/thinking.ts uniqueLines");
    const { readFileSync } = await import("node:fs");
    const history = readFileSync(new URL("../lib/talk/history.ts", import.meta.url), "utf8");
    assert.match(history, /thinkingSee\(/, "서버 기록 길이 같은 함수를 쓴다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-thinking-unique-lines: all rules passed");
}
void main();
