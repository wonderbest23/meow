import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 손님에게 보이는 AI 글에는 도구 이름 · 내부 이름(밑줄로 이은 영문 · 낱말을 붙여 쓴 영문)이 없다.
 * 2026-12-09 손님 대화 점검 5차 11: 말풍선 하나가 통째로 "find_priced_providers를 바로 불러요." — 4차에 넣은 도구 설명 "write nothing before calling it"를 AI 가 말로 옮겼다.
 * 지침으로 막지 않고, AI 글이 손님 말풍선 · 기록이 되는 곳에서 코드가 그 문장을 뺀다(lib/talk/customer-words.ts — 모양은 data/talk/customer-words.json identifiers).
 * 칸(가짜 AI 대본 · 실제 AI 0원):
 *   1) 도구 표 전부 — lib 안에 등록된 모든 도구 이름이 걸린다(새 도구를 더해도 이 시험이 그 이름을 센다)
 *   2) 엔진의 확정 답(화면 · 서버 기록이 같은 글을 쓴다) — 도구 이름만 든 말풍선은 통째로, 섞인 문장은 그 문장만 빠진다
 *   3) 흐르는 동안 보이는 말풍선(talkBubbles · settledBubbles)에도 없다
 *   4) 지나치게 거르지 않는다 — 주소 · 메일 · @이름 · 파일 이름 · iPhone 같은 보통 글은 한 글자도 바뀌지 않는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const root = new URL("..", import.meta.url).pathname;
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => { const path = join(dir, name); return statSync(path).isDirectory() ? files(path) : /\.tsx?$/.test(name) ? [path] : []; });
}
/** lib 안에 등록된 도구 이름 전부 — 도구 줄은 name 바로 뒤에 status 가 온다(TalkTool) · 이름 상수(FIND_PRICED = "…")도 */
function registeredToolNames(): string[] {
  const names = new Set<string>();
  for (const path of files(join(root, "lib"))) {
    const source = readFileSync(path, "utf8");
    for (const hit of source.matchAll(/name:\s*"([a-z][a-z0-9_]*)",\s*status:/g)) names.add(hit[1]!);
  }
  return [...names].sort();
}
const done = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });

async function main() {
  const words = await import("../lib/talk/customer-words") as Record<string, unknown>;
  const hasIdentifier = words.hasIdentifier as ((text: string) => boolean) | undefined;
  const drop = words.dropIdentifierSentences as ((text: string) => string) | undefined;
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { FIND_PRICED, SHOW_PRICE_COMPARE } = await import("../lib/providers/tools");
  const { talkBubbles, settledBubbles } = await import("../lib/talk/stream-events");

  const said = async (pieces: string[]) => {
    const events: TalkEvent[] = [];
    const context = { ownerHash: "rule-names", planId: null, said: ["q"], store: { async loadPlan() { return null; }, async save() { throw new Error("no"); } } as unknown as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-09T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) } as TalkToolContext;
    const model: TalkModel = async (request) => { for (const piece of pieces) request.onText(piece); return done(); };
    await runTalkTurn({ message: "q", history: [], state: "[상태]" }, { model, system: "s", tools: TALK_TOOLS, context, maxSteps: 2 });
    return [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
  };

  await rule("1) 등록된 도구 이름 전부가 걸린다", () => {
    assert.equal(typeof hasIdentifier, "function", "hasIdentifier — lib/talk/customer-words.ts");
    assert.equal(typeof drop, "function", "dropIdentifierSentences — lib/talk/customer-words.ts");
    const names = new Set([...registeredToolNames(), ...TALK_TOOLS.map((tool) => tool.name), FIND_PRICED, SHOW_PRICE_COMPARE]);
    assert.ok(names.size >= 20, `도구 이름 ${names.size}개`);
    for (const name of names) {
      const line = `${name}를 바로 불러요.`;
      assert.equal(hasIdentifier!(line), true, `걸리지 않는 도구 이름: ${name}`);
      assert.equal(drop!(`좋아요. ${line} 잠시만요.`), "좋아요. 잠시만요.", `${name} 문장만 빠진다`);
    }
    assert.equal(hasIdentifier!("showPriceCompare 를 부를게요"), true, "낱말을 붙여 쓴 영문 이름도");
  });

  await rule("2) 확정 답(화면 · 서버 기록) — 도구 이름만 든 말풍선은 통째로, 섞인 문장은 그 문장만 빠진다", async () => {
    const only = await said([`${FIND_PRICED}를 바로 불러요.`]);
    assert.equal(only, "", `통째로 빠진다: ${only}`);
    const mixed = await said(["부산 서면 사무실을 볼게요. ", `${SHOW_PRICE_COMPARE}로 보여 드릴게요.`, "\n\n마음에 드는 곳이 있으면 알려 주세요."]);
    assert.ok(!mixed.includes(SHOW_PRICE_COMPARE), mixed);
    assert.equal(mixed, "부산 서면 사무실을 볼게요.\n\n마음에 드는 곳이 있으면 알려 주세요.");
  });

  await rule("3) 흐르는 동안 보이는 말풍선에도 없다", () => {
    const text = `${FIND_PRICED}를 바로 불러요.\n\n부산 서면 비상주 사무실을 찾아봤어요.\n\n다음 말풍선이에요.`;
    for (const bubble of [...settledBubbles(text), ...talkBubbles(text, undefined)]) assert.ok(!hasIdentifier!(bubble), bubble);
    assert.ok(settledBubbles(text).some((bubble) => bubble.includes("찾아봤어요")), "다른 말풍선은 남는다");
  });

  await rule("4) 보통 글은 한 글자도 바뀌지 않는다 — 주소 · 메일 · @이름 · 파일 이름 · iPhone", async () => {
    for (const text of [
      "출처: https://www.example.co.kr/price_list/page_2 에서 봤어요.",
      "메일은 help_desk@example.com 으로 보내 주세요.",
      "인스타 @art_andbridge 계정을 참고하세요.",
      "파일은 plan_v2.pdf 이름으로 모음함에 있어요.",
      "iPhone 과 macOS 에서도 돼요. YouTube 영상도 괜찮아요.",
      "1년 240,000원(월 20,000원꼴)이에요. 출처: coworkcity.co.kr",
      "#카페_창업 태그를 붙여 보세요.",
    ]) {
      assert.equal(hasIdentifier!(text), false, `걸리면 안 되는 글: ${text}`);
      assert.equal(await said([text]), text);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-no-tool-names: all rules passed");
}
void main();
