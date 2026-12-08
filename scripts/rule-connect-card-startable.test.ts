import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { AGENT_CONNECTIONS, connectionStartable, findConnection } from "../lib/agent/connections";
import { CONNECTION_CATALOG } from "../lib/agent/connection-catalog";
import { connectCardShown, needConnectionCard, NEED_CONNECTION } from "../lib/talk/connect-need";
import type { TalkEvent } from "../lib/talk/protocol";
import type { ToolTurnResult } from "../lib/llm/tool-turn";

/*
 * 규칙: 대화에 뜬 연결 카드의 [연결하기]는 늘 시작할 수 있다.
 * 2026-12-08 운영: "오늘의집에 로그인해서 내 주문 내역 알려줘" → AI 가 need_connection 으로 '오늘의집 [연결하기]' 카드를 냈고,
 *   누르면 "이 서비스는 아직 연결할 수 없어요."(연결 표에 없는 서비스 — lib/agent/remote/service.ts) — 막다른 길이었다.
 * 판단은 연결 표 한 곳(findConnection · connectionStartable)만 본다 — 서비스 이름으로 가르지 않는다.
 * 칸(실제 AI 0 — 손으로 쓴 대본으로 엔진을 실제로 돌린다):
 *   ① 공간 전부 — 연결 표 · 준비 중 목록의 모든 이름 + 모르는 이름: 카드가 나오면 그 카드의 모든 줄 id 가 시작할 수 있는 연결이다
 *   ② 시작할 수 있는 서비스는 하나하나 카드가 나온다(카드를 아예 안 내서 초록이 되지 않게)
 *   ③ 섞여 있으면 시작할 수 있는 것만 카드에 싣고, 하나도 없으면 카드 없음(status not_connectable)
 *   ④ 도구 — 카드 없음이면 AI 에게 'start_work 로 바로 시작, 로그인은 대화 안 로그인 카드'를 돌려주고, 같은 차례 start_work 는 거절되지 않는다
 *   ⑤ 구조 — 연결 카드 코드에 서비스 이름 글자가 없고, 도구 설명이 '연결 표에 있는 서비스만 카드'라고 말한다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/\/\*\*[^\n]*\*\//g, "");
const NOW = new Date("2026-12-07T23:10:00Z");
const startableId = (id: string) => Boolean(id) && connectionStartable(findConnection(id));

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  type Ctx = Parameters<typeof runTalkTurn>[1]["context"];

  const tableNames = AGENT_CONNECTIONS.map((item) => item.name);
  const catalogNames = CONNECTION_CATALOG.flatMap((group) => group.items.map(([, name]) => name));
  const unknown = ["오늘의집", "어느 동네 꽃집 예약", "지메일", "Microsoft 365", "구글 캘린더", "네이버 캘린더"];
  const ready = AGENT_CONNECTIONS.filter((item) => connectionStartable(item));
  const closed = [...AGENT_CONNECTIONS.filter((item) => !connectionStartable(item)).map((item) => item.name), ...unknown];

  await rule("① 공간 전부 — 어떤 서비스 이름이든 카드가 나오면 그 카드의 모든 [연결하기]는 시작할 수 있는 연결이다", () => {
    let cards = 0;
    for (const name of [...new Set([...tableNames, ...catalogNames, ...unknown])]) {
      const out = needConnectionCard({ id: `k-${name}`, services: [name], then: "바로 볼게요", now: NOW });
      if (!out.ok) continue;
      cards++;
      const ids = out.card.ids ?? [];
      assert.equal(ids.length, out.card.apps.length, `${name}: 줄마다 연결 id`);
      for (const id of ids) assert.ok(startableId(id), `${name}: 카드 줄 id '${id}' 는 시작할 수 있어야 한다(누르면 '아직 연결할 수 없어요'가 되면 안 된다)`);
    }
    assert.ok(cards > 0, "카드가 하나도 안 나오면 이 칸은 아무것도 재지 않은 것");
  });

  await rule("② 시작할 수 있는 서비스는 하나하나 카드가 나온다", () => {
    assert.ok(ready.length >= 3, "시작할 수 있는 연결이 표에 있다");
    for (const item of ready) {
      const out = needConnectionCard({ id: `r-${item.id}`, services: [item.name], then: "바로 볼게요", now: NOW });
      assert.ok(out.ok, `${item.name} 은 카드가 나와야 한다`);
      assert.deepEqual(out.ok && out.card.ids, [item.id]);
    }
  });

  await rule("③ 섞여 있으면 시작할 수 있는 것만 카드에 — 하나도 없으면 카드 없음(not_connectable)", () => {
    const mixed = needConnectionCard({ id: "m1", services: ["오늘의집", ready[0].name, "구글 캘린더", ready[1].name], then: "주문을 볼게요", now: NOW });
    assert.ok(mixed.ok, "시작할 수 있는 것이 있으면 카드");
    assert.deepEqual(mixed.ok && mixed.card.apps, [ready[0].name, ready[1].name], "시작할 수 있는 것만 싣는다");
    for (const name of closed) {
      const none = needConnectionCard({ id: `n-${name}`, services: [name], then: "볼게요", now: NOW });
      assert.ok(!none.ok && none.status === "not_connectable", `${name}: 카드 없음(not_connectable) — 받은 것 ${JSON.stringify(none).slice(0, 80)}`);
    }
    const all = needConnectionCard({ id: "n-all", services: closed.slice(0, 4), then: "볼게요", now: NOW });
    assert.ok(!all.ok && all.status === "not_connectable", "여럿이어도 하나도 시작할 수 없으면 카드 없음");
  });

  await rule("④ 도구 — 카드 없음이면 start_work 로 바로 시작하라고 돌려주고, 같은 차례 start_work 는 거절되지 않는다", async () => {
    const events: TalkEvent[] = [], started: string[] = [];
    let n = 0, back = "";
    const step = (blocks: Array<{ name: string; input: Record<string, unknown> }>, text = ""): ToolTurnResult => {
      n += 1;
      return { ok: true, text, stopReason: blocks.length ? "tool_use" : "end_turn", usage: null,
        content: [...(text ? [{ type: "text" as const, text }] : []), ...blocks.map((block, index) => ({ type: "tool_use" as const, id: `c${n}-${index}`, name: block.name, input: block.input }))],
        calls: blocks.map((block, index) => ({ id: `c${n}-${index}`, name: block.name, input: block.input })) };
    };
    const ctx: Ctx = {
      ownerHash: `startable-${randomUUID()}`, planId: null, said: [], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } } as never,
      remoteAvailable: true, now: () => NOW, emit: (event) => events.push(event), restCards: true, connections: async () => [],
      work: { start: async (spec) => { started.push(spec.goal); return { ok: true as const, runId: "run-1" }; }, pending: async () => null, answer: async () => false, active: async () => null },
    };
    const message = "오늘의집에 로그인해서 내 주문 내역 알려줘", need = { name: NEED_CONNECTION, input: { services: ["오늘의집"], then: "주문 내역을 바로 알려 드릴게요" } };
    // 가) 같은 걸음에 카드 도구 + start_work — 일이 시작된다
    await runTalkTurn({ message, history: [], state: "[지금 상태]" }, {
      model: async () => (n === 0 ? step([need, { name: "start_work", input: { goal: "오늘의집 주문 내역 확인", plan: "주문 내역을 볼게요", title: "주문 내역 확인" } }]) : step([], "주문 내역을 보고 있어요.")),
      system: "", tools: TALK_TOOLS, context: ctx, maxSteps: 6,
    });
    // 나) 카드 도구만 — AI 가 받는 결과에 '카드 없음 · start_work · 로그인 카드'가 있고 차례가 끝나지 않는다
    const second = { ...ctx, ownerHash: `startable-${randomUUID()}`, turn: undefined };
    let calls = 0;
    await runTalkTurn({ message, history: [], state: "[지금 상태]" }, {
      model: async (request) => { calls += 1; if (calls === 1) return step([need]); back = JSON.stringify(request.messages.at(-1)?.content ?? ""); return step([], "바로 볼게요."); },
      system: "", tools: TALK_TOOLS, context: second, maxSteps: 6,
    });
    assert.equal(calls, 2, "카드를 내지 않았으니 차례가 끝나지 않고 AI 가 이어 간다");
    assert.equal(events.filter((event) => event.type === "card" && event.card.kind === "connections").length, 0, "누를 수 없는 연결 카드를 내지 않는다");
    assert.equal(connectCardShown(ctx), false, "카드를 내지 않았으니 '카드 낸 차례'가 아니다");
    assert.deepEqual(started, ["오늘의집 주문 내역 확인"], "같은 차례 start_work 는 거절되지 않고 일이 시작된다");
    assert.match(back, /not_connectable/, "AI 가 '카드 없음'을 받는다");
    assert.match(back, /start_work/, "AI 에게 start_work 로 바로 시작하라고 말한다");
    assert.match(back, /login card/i, "사이트가 로그인을 물으면 대화 안 로그인 카드가 뜬다고 말한다");
  });

  await rule("⑤ 구조 — 서비스 이름으로 가르지 않고(연결 표만 본다), 도구 설명이 사실과 같다", () => {
    const source = code(read("lib/talk/connect-need.ts"));
    assert.match(source, /connectionStartable\(/, "시작할 수 있는지는 연결 표 함수 하나로 본다");
    for (const name of [...tableNames, ...catalogNames.filter((name) => name.length >= 3)]) assert.ok(!source.includes(`"${name}"`), `연결 카드 코드에 서비스 이름 '${name}' 글자가 없다`);
    const tool = TALK_TOOLS.find((item) => item.name === NEED_CONNECTION)!;
    const said = `${tool.when ?? ""} ${tool.description}`;
    assert.match(said, /connection table|connect list/i, "연결 표에 있는 서비스만 카드라고 말한다");
    assert.match(said, /start_work/, "나머지는 start_work 로 바로 시작한다고 말한다");
  });

  if (failed) { console.error(`\n${failed}개 실패`); process.exit(1); }
  console.log("\nrule-connect-card-startable: 대화에 뜬 연결 카드의 [연결하기]는 늘 시작할 수 있다");
}
void main();
