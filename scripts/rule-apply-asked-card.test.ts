import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 손님이 사무실 계약 · 세무사 상담을 '신청하겠다'고 하면 그 차례에 신청 카드가 나온다 — "신청서를 띄워 드릴까요?"로 되묻고 끝나지 않는다.
 * 2026-12-09 손님 대화 점검 3차 12: "판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요" →
 *   AI 가 가격을 찾으려 start_work 를 불렀다가 '가격은 브라우저로 안 감'에 걸렸고, 끝에 "신청서를 띄워 드릴까요?"만 묻고 카드는 없었다.
 *   ⓪ 가르는 말 — 사무실 · 세무사 + 신청 말(신청하고 싶 · 계약 신청 · 연결해 주 · 상담 받고 싶 …)이면 그 종류, 묻기만 하는 말은 아니다
 *   ① 그 차례에 AI 가 start_work 를 불러도: 일은 시작되지 않고 신청 카드(지역 채움)가 나오고 차례가 끝난다
 *   ② AI 가 도구 없이 말만 해도: 차례 끝 덧붙임(ensure)이 신청 카드를 낸다 · 이미 카드를 냈으면 또 내지 않는다
 *   ③ 신청 흐름 스위치가 꺼져 있으면(apply 없음) 아무것도 바뀌지 않는다
 *   ④ /api/talk 이 apply 칸을 채우고, 차례 끝 덧붙임에 이 함수를 쓴다 · apply_request 설명이 되묻지 말라고 한다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[], text = "") => ({ ok: true as const, text, calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: [...(text ? [{ type: "text", text }] : []), ...calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call }))] });

const CASE12 = "판교에서 사업자등록용 주소만 빌리고 싶어요. 마음에 드는 곳이 있으면 계약 신청까지 하고 싶어요";
const ASKED: Array<[string, "office" | "tax"]> = [
  [CASE12, "office"], ["강남 비상주 사무실 계약하고 싶어요", "office"], ["공유오피스 신청해 주세요", "office"],
  ["세무사 연결해 주세요", "tax"], ["기장 대행 맡기고 싶어요", "tax"], ["전주 미용실인데 세무사 상담 받고 싶어요", "tax"], ["세무사 상담 신청할게요", "tax"],
];
const NOT_ASKED = ["사무실 계약서에 뭐 봐야 해요?", "세무사 비용 얼마예요?", "동네에 작은 꽃집을 열고 싶어요", "판교 비상주 사무실 가격 알려 줘", "부가세 신고는 언제 해요?"];

async function main() {
  const asked = await import("../lib/apply/asked").catch(() => null);
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { APPLY_TOOL } = await import("../lib/apply/tool");

  const turn = async (message: string, opts: { apply: boolean; calls: Call[]; text?: string; withEnsure?: boolean }) => {
    const events: TalkEvent[] = [], starts: string[] = [];
    let calls = 0;
    const shown = { apply: false };
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하면 안 된다"); } }, remoteAvailable: true, now: () => new Date("2026-12-09T08:00:00Z"),
      emit: (event: TalkEvent) => { events.push(event); if (event.type === "card" && event.card.kind === "apply") shown.apply = true; }, history: [], ...(opts.apply ? { apply: true } : {}),
      work: { start: async (spec: { goal: string }) => { starts.push(spec.goal); return { ok: true as const, runId: "run-1" }; }, pending: async () => null, answer: async () => true, active: async () => null, reap: async () => false } } as unknown as TalkToolContext;
    const model = async () => { calls += 1; return calls === 1 ? step(opts.calls, opts.text ?? "") : step([]); };
    const ensure = opts.withEnsure && asked ? (said: string, cards: number) => asked.applyCardIfAsked(context, message, { shown: shown.apply, said, cards }) : undefined;
    await runTalkTurn({ message, history: [], state: "", ...(ensure ? { ensure } : {}) }, { model: model as never, system: "", tools: [...TALK_TOOLS, ...(opts.apply ? [APPLY_TOOL] : [])], context, maxSteps: 3 });
    const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
    return { starts, applyCards: cards.filter((card) => card.kind === "apply") as Array<{ apply: string; prefill: Record<string, string> }>, calls };
  };

  await rule("⓪ 가르는 말 — 사무실 · 세무사 + 신청 말이면 그 종류, 묻기만 하는 말은 아니다", () => {
    assert.ok(asked, "lib/apply/asked.ts 가 있다");
    for (const [said, kind] of ASKED) assert.equal(asked!.applyAsked(said), kind, said);
    for (const said of NOT_ASKED) assert.equal(asked!.applyAsked(said), null, said);
  });

  await rule("① AI 가 start_work 를 불러도 — 시작 없음 · 신청 카드(지역 채움) · 차례 끝", async () => {
    const t = await turn(CASE12, { apply: true, calls: [{ name: "start_work", input: { goal: "판교 비상주 사무실 가격 비교", plan: "찾아볼게요.", title: "사무실 찾기", emoji: "🏢" } }] });
    assert.deepEqual(t.starts, []);
    assert.equal(t.applyCards.length, 1, "신청 카드 하나");
    assert.equal(t.applyCards[0].apply, "office");
    assert.ok(Object.values(t.applyCards[0].prefill).some((value) => /판교|성남|분당/.test(value)), `지역 채움: ${JSON.stringify(t.applyCards[0].prefill)}`);
    assert.equal(t.calls, 1, "카드를 내면 차례가 끝난다(AI 를 또 부르지 않는다)");
  });

  await rule("② AI 가 말만 해도 — 차례 끝 덧붙임이 카드를 낸다 · 이미 냈으면 또 내지 않는다", async () => {
    const t = await turn(CASE12, { apply: true, calls: [], text: "계약 신청은 신청서로 도와드릴 수 있어요. 신청서를 띄워 드릴까요?", withEnsure: true });
    assert.equal(t.applyCards.length, 1, "카드 하나");
    const once = await turn("세무사 상담 신청할게요", { apply: true, calls: [{ name: "apply_request", input: { kind: "tax" } }], withEnsure: true });
    assert.equal(once.applyCards.length, 1, "AI 가 이미 냈으면 하나뿐");
  });

  await rule("③ 신청 흐름이 꺼져 있으면 아무것도 바뀌지 않는다", async () => {
    const t = await turn(CASE12, { apply: false, calls: [], text: "알겠어요.", withEnsure: true });
    assert.equal(t.applyCards.length, 0);
  });

  await rule("④ /api/talk 이 apply 칸 · 차례 끝 덧붙임을 쓰고, apply_request 설명이 되묻지 말라고 한다", async () => {
    const route = readFileSync(new URL("../app/api/talk/route.ts", import.meta.url), "utf8");
    assert.match(route, /apply: Boolean\(applyTalkTools\(\)\)/);
    assert.match(route, /applyCardIfAsked\(/);
    assert.match(`${APPLY_TOOL.when} ${APPLY_TOOL.description}`, /same turn/);
    assert.match(APPLY_TOOL.description, /띄워 드릴까요/);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-apply-asked-card: all rules passed");
}
void main();
