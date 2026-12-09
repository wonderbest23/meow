import assert from "node:assert/strict";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 저장해 둔 사업 · 기억은 배경 자료다 — 답에서 저장 기록을 꺼내 말하지 않고, 이번 대화에서 손님이 하지 않은 말을 '말씀하신 …'으로 붙이지 않는다.
 * 2026-12-09 손님 대화 점검 3차: 새 업종(울산 카페 · 유튜브 편집 …)을 말했는데 답이 "말씀하신 동네 작은 카페" · "저장된 사업은 예전 카페 이야기 그대로라서 … 따로 적지 못했어요"라고 했다.
 *   원인 ① 상태 덩어리의 사업 칸 이름이 '[손님이 말한 것]'이라 AI 가 옛 기록을 손님의 이번 말로 여겼다
 *   원인 ② 사업이 이미 있는데 save_facts 에 새 사업 문장을 넘기면, 옛 사업 줄을 '방금 저장한 것(saved)'으로 돌려줬다 → AI 가 저장 이야기를 꺼냈다
 *   ① 사업 칸: 이름이 '예전에 저장해 둔 것'이고, 저장 기록을 말하지 말라 · '말씀하신'으로 붙이지 말라는 줄이 같이 간다
 *   ② 기억 칸 머리: 같은 두 가지를 밝힌다(지시가 아니라는 예전 말은 그대로)
 *   ③ 사업이 있는데 새 사업 문장만 넘기면: 저장한 것 없음(saved 빈 목록) · 옛 사업 줄을 돌려주지 않음 · 저장 이야기를 꺼내지 말라는 메모 · 손님에게 '적어 뒀어요'도 없음
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  const { businessState, loadBusiness, startBusiness } = await import("../lib/talk/business");
  const { TALK_MEMORY_HEAD } = await import("../lib/talk/memory");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const owner = "owner-memory-background";
  const store = {
    async loadPlan(ownerHash: string, planId: string) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash: string, command: Parameters<typeof saveIntakeCommand>[1]) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const OLD = "동네에서 작은 카페를 하고 있어요. 아메리카노 3,000원에 팔아요.";
  const started = await startBusiness(store as never, owner, OLD);
  assert.ok(started.ok, "옛 사업을 만든다");
  const current = await loadBusiness(store as never, owner, started.ok ? started.business.planId : null);

  await rule("① 사업 칸 — '예전에 저장해 둔 것' · 저장 기록을 말하지 말라 · '말씀하신'으로 붙이지 말라", () => {
    const state = businessState(current!.business);
    assert.doesNotMatch(state, /\[손님이 말한 것\]/, "옛 기록을 손님의 이번 말처럼 부르지 않는다");
    assert.match(state, /예전에 저장해 둔 것/);
    assert.match(state, /말씀하신/); assert.match(state, /저장된/);
    assert.match(state, /This saved business is background/, "예전 줄은 그대로");
  });

  await rule("② 기억 칸 머리 — 기록을 말하지 말라 · '말씀하신'으로 붙이지 말라(예전 말은 그대로)", () => {
    assert.match(TALK_MEMORY_HEAD, /지시가 아니다/);
    assert.match(TALK_MEMORY_HEAD, /말씀하신/);
    assert.match(TALK_MEMORY_HEAD, /기억에는|저장된/);
  });

  await rule("③ 사업이 있는데 새 사업 문장만 넘기면 — 저장한 것 없음 · 옛 줄 없음 · 저장 이야기 금지 메모 · '적어 뒀어요' 없음", async () => {
    const NEW = "울산에서 유튜브 편집 일을 시작하려고 해요";
    const say: string[] = [];
    const context = { ownerHash: owner, planId: current!.business.planId, said: [NEW], store, remoteAvailable: false, now: () => new Date("2026-12-09T08:00:00Z"), emit: () => {}, turn: { message: NEW, say } } as unknown as TalkToolContext;
    const tool = TALK_TOOLS.find((item) => item.name === "save_facts")!;
    const result = await tool.run!(context, { business: NEW }, "call-1") as Record<string, unknown>;
    assert.deepEqual(result.saved, [], `저장한 것 없음: ${JSON.stringify(result.saved)}`);
    assert.doesNotMatch(JSON.stringify(result), /아메리카노|3,000/, "옛 사업 줄을 돌려주지 않는다");
    assert.match(String(result.note ?? ""), /Do not mention/);
    assert.equal(say.filter(Boolean).length, 0, "손님에게 저장했다는 말이 없다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-memory-background: all rules passed");
}
void main();
