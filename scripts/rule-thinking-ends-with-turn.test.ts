import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 차례가 끝났거나 멈췄으면 생각 줄은 진행형('…하는 중')으로 남지 않는다 — 끝 상태 한 줄('N초 동안 생각함' · '멈춤 · N초' · '끝내지 못함 · N초')로 접힌다.
 * 손님 확인을 기다리는 카드(연결 · 로그인 · 인증 코드 · 결제)가 떠 있어도 AI 차례 자체가 끝났으면 진행형 금지 — 기다림은 카드가 보여 준다.
 * 2026-12-07 운영: 연결 카드(로그인 필요) 위의 '생각하는 중 · 확인을 기다리는 중' 덩어리가 답이 끝난 뒤에도 펼쳐진 채 남았다.
 * 칸(실제 AI 0): 기다리는 카드 종류 4 + 카드 없음 × 카드 상태(기다림 · 답함) × 차례 끝(done · stopped · failed) → 모두 끝 상태 · 머리 글이 '…중'이 아니다 · 처음 그리면 접힘.
 *   대조: 흐르는 중인 차례는 진행형 그대로(덩어리가 사는 자리)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const T0 = Date.parse("2026-12-07T01:00:00Z");
const ONGOING = /중$/;

async function main() {
  const t = await import("../lib/talk/thinking");
  const cardOf = (kind: string): TalkCard => ({ kind, id: `card-${kind}`, title: "연결이 필요해요", line: "로그인해 주세요", apps: ["네이버"], site: "네이버", state: "waiting" } as unknown as TalkCard);
  const scene = (kind: string | null, end: "done" | "stopped" | "failed"): TalkMessage[] => [
    { id: "q", role: "user", text: "네이버 메일 정리해 줘", at: T0 },
    { id: "q-a", role: "assistant", text: "네이버에 로그인이 필요해요.", at: T0 + 1_000, thinking: { startedAt: T0, endedAt: T0 + 3_000, end, lines: [{ text: "부탁 읽는 중", at: T0 }, { text: "연결할 곳 확인하는 중", at: T0 + 1_000 }] }, ...(kind ? { cards: [cardOf(kind)] } : {}) },
  ];

  await rule("① 끝난 차례 — 기다리는 카드가 떠 있어도(연결 · 로그인 · 인증 코드 · 결제 · 없음 × 기다림 · 답함 × done · stopped · failed) 생각 줄은 끝 상태 한 줄로 접힌다", () => {
    for (const kind of ["login", "otp", "payment", "connections", null]) for (const card of ["waiting", "answered"]) for (const end of ["done", "stopped", "failed"] as const) {
      const messages = scene(kind, end);
      // 예전 화면이 넘기던 입력(기다리는 카드로 끝난 차례 번호)까지 그대로 넘겨도 끝 상태여야 한다
      const opts = { now: T0 + 60_000, waiting: new Set(card === "waiting" && kind ? ["q-a"] : []) } as Parameters<typeof t.thinkingPlan>[1];
      const view = t.thinkingPlan(messages, opts).top.get("q-a");
      const cell = `${kind ?? "카드 없음"} · ${card} · ${end}`;
      assert.ok(view, `덩어리(${cell})`);
      assert.equal(t.thinkingEnded(view!.state), true, `끝 상태여야 한다(${cell}): ${view!.state}`);
      assert.doesNotMatch(t.thinkingHead(view!), ONGOING, `머리 글이 진행형(${cell}): ${t.thinkingHead(view!)}`);
      assert.equal(t.thinkingOpenNext(false, null, view!.state), false, `처음 그리면 접힘(${cell})`);
      assert.notEqual(view!.lines.at(-1)?.text, t.THINKING_WORDS.wait, `'확인을 기다리는 중' 줄을 덧붙이지 않는다(${cell})`);
    }
  });

  await rule("② 대조 — 흐르는 중인 차례는 진행형 그대로", () => {
    const messages = scene("connections", "done");
    const live: TalkMessage[] = [messages[0]!, { ...messages[1]!, thinking: { startedAt: T0, lines: [{ text: "부탁 읽는 중", at: T0 }] } }];
    const view = t.thinkingPlan(live, { now: T0 + 2_000, streaming: "q-a" }).top.get("q-a")!;
    assert.equal(view.state, "live");
  });

  await rule("③ 화면이 끝난 AI 차례를 기다림으로 되돌리지 않는다 — thinkingPlan 에 기다리는 차례를 넘기지 않는다", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    const call = talk.slice(talk.indexOf("const thinking = thinkingPlan("), talk.indexOf("\n", talk.indexOf("const thinking = thinkingPlan(")));
    assert.ok(call.length > 30, "화면의 thinkingPlan 부름");
    assert.doesNotMatch(call, /waiting:/, `끝난 차례를 '확인을 기다리는 중'으로 되돌리는 입력: ${call.slice(0, 120)}`);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-thinking-ends-with-turn: all rules passed");
}
void main();
