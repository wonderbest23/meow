import assert from "node:assert/strict";
import type { TalkCard, TalkMessage } from "../lib/talk/protocol";

/*
 * 규칙: 끝난 일은 끝난 채로 그 자리에 남는다 — 결과 글이 길어도, 저장 · 동기화를 몇 번 거쳐도 '생각하는 중'으로 되살아나거나 맨 아래로 내려오지 않는다.
 * 2026-12-09 손님 대화 점검 3차(20-c 캡처): 17번 일의 결과 요약이 300자를 넘자 저장 거르기(cleanOutcome)가 결과를 통째로 버렸다 →
 *   카드가 '안 끝난 일'로 보여 지킴이가 다시 붙고 '생각하는 중' + 17번 걸음이 다른 차례 아래에 나왔다 → 지킴이가 끝을 읽어 { at: 지금, outcome }을 적어 카드가 맨 아래로 → 되풀이.
 *   또 휴대폰으로 이어 간 카드의 덩어리가 앞 카드의 결과 차례 줄을 한 번 더 그렸다(줄이 섞임).
 *   ① 결과 글이 길어도 저장 거르기에서 결과가 남는다(줄여서) — 다른 칸(라벨 · 값)도 길면 줄인다
 *   ② 작업 서버의 결과 요약이 길어도 일 카드 결과는 저장 거르기 길이 안
 *   ③ 이미 끝난 카드에 또 끝 소식(at · outcome)이 와도 바뀌지 않는다(자리 그대로)
 *   ④ 한 결과 차례의 줄은 한 덩어리에만 — 그 차례 안에서 이어 간 카드가 같은 줄을 또 그리지 않는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T0 = 1_765_000_000_000;

async function main() {
  const { cleanTalkMessages } = await import("../lib/talk/storage");
  const { workOutcome } = await import("../lib/agent/remote/run-watch");
  const { workPatchOf, workPlaceAt, thinkingPlan } = await import("../lib/talk/thinking");
  const LONG = "울산 카페 창업자가 받을 수 있는 정책자금을 찾았어요. ".repeat(20);
  const work = (extra: Record<string, unknown> = {}) => ({ kind: "work", id: "w1", title: "정책자금 찾기", line: "찾는 중", goal: "울산 정책자금 찾아 줘", runId: "run-17", at: T0, ...extra });

  await rule("① 결과 글이 길어도 저장 거르기에서 결과가 남는다(줄여서)", () => {
    const [message] = cleanTalkMessages([{ id: "m1", role: "assistant", text: "", at: T0, cards: [work({ outcome: { status: "done", line: LONG, label: "찾은 곳".repeat(20), value: "3곳".repeat(80) } })] }]);
    const card = message?.cards?.[0] as Extract<TalkCard, { kind: "work" }> | undefined;
    assert.ok(card?.outcome, "결과가 남는다(안 끝난 일로 되살아나지 않는다)");
    assert.equal(card!.outcome!.status, "done");
    assert.ok(card!.outcome!.line.length <= 300 && card!.outcome!.line.startsWith("울산 카페"), card!.outcome!.line);
    assert.ok((card!.outcome!.label ?? "").length <= 40 && (card!.outcome!.value ?? "").length <= 120);
    const again = cleanTalkMessages(cleanTalkMessages([message]));
    assert.deepEqual(again[0].cards?.[0], card, "거르기를 몇 번 거쳐도 같다");
  });

  await rule("② 작업 서버의 결과 요약이 길어도 일 카드 결과는 저장 거르기 길이 안", () => {
    const outcome = workOutcome({ status: "done", result: { summary: LONG }, ended: null } as never);
    assert.ok(outcome.line.length <= 300, String(outcome.line.length));
    const failedOutcome = workOutcome({ status: "failed", result: null, ended: LONG } as never);
    assert.ok(failedOutcome.line.length <= 300);
  });

  await rule("③ 이미 끝난 카드에 또 끝 소식이 와도 바뀌지 않는다(자리 그대로)", () => {
    const ended = work({ outcome: { status: "done", line: "찾았어요" }, thinking: { startedAt: T0, endedAt: T0 + 5_000, end: "done", lines: [{ text: "목록 읽는 중", at: T0 + 1_000 }] } }) as unknown as TalkCard;
    const patch = workPatchOf(ended, { at: T0 + 600_000, outcome: { status: "done", line: "찾았어요" }, run: { status: "done", steps: [] } }, T0 + 600_000);
    const after = { ...ended, ...(patch ?? {}) } as TalkCard;
    assert.equal(workPlaceAt(after), workPlaceAt(ended), `자리가 그대로: ${JSON.stringify(patch)}`);
  });

  await rule("④ 한 결과 차례의 줄은 한 덩어리에만", () => {
    const line = (text: string, at: number) => ({ text, at });
    const messages = [
      { id: "u1", role: "user", text: "울산 정책자금 찾아 줘", at: T0 },
      { id: "a1", role: "assistant", text: "찾아볼게요.", at: T0 + 1, thinking: { startedAt: T0, endedAt: T0 + 2, lines: [line("부탁 읽는 중", T0 + 1)] }, cards: [work({ outcome: { status: "failed", line: "열리지 않았어요" } })] },
      { id: "n1", role: "user", text: "(결과)", at: T0 + 10, report: { runId: "run-17" } },
      { id: "n1-a", role: "assistant", text: "휴대폰으로 이어서 할게요.", at: T0 + 11, thinking: { startedAt: T0 + 10, endedAt: T0 + 12, lines: [line("결과 읽는 중", T0 + 11)] }, cards: [{ kind: "work", id: "w2", title: "정책자금 찾기", line: "찾는 중", goal: "울산 정책자금 찾아 줘", runId: "run-dev", at: T0 + 11, thinking: { startedAt: T0 + 12, lines: [line("목록 읽는 중", T0 + 13)] } }] },
    ] as unknown as TalkMessage[];
    const plan = thinkingPlan(messages, { now: T0 + 20 });
    const all = [...plan.work.values()].flatMap((view) => view.lines.map((item) => item.text));
    assert.equal(all.filter((text) => text === "결과 읽는 중").length, 1, `한 번만: ${JSON.stringify([...plan.work.entries()].map(([id, view]) => [id, view.lines.map((item) => item.text)]))}`);
    assert.deepEqual(plan.work.get("w2")?.lines.map((item) => item.text), ["목록 읽는 중"]);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-finished-job-stays: all rules passed");
}
void main();
