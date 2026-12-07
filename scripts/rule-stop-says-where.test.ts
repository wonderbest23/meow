import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { BusinessStore } from "../lib/talk/business";
import type { TalkEvent } from "../lib/talk/protocol";
import { stopLines, stopWorkTool, runningWorkState, workPlace, type StopOutcome, type WorkPlace } from "../lib/talk/stop";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: AI · 손님에게 가는 멈춤 결과와 '돌고 있는 일' 상태 줄은 그 일이 실제로 돈 곳(서버 브라우저 · 손님 휴대폰 안 브라우저)과 실제로 한 일만 말한다.
 *   돈 곳을 모르면 장소를 말하지 않는다. 멈춤 결과는 한 문장.
 * 2026-12-07 운영 iOS 앱: 휴대폰 안 브라우저(where: device)로 돈 일을 "이 일 그만해 줘"로 멈췄는데
 *   답이 '하던 일을 멈추고 서버에서 열어 둔 화면을 닫았어요. 기다리던 승인 요청도 닫았어요…'(서버로 고정된 문장 · 두 문장 넘게)였다.
 * 칸: 돈 곳 3(서버 · 휴대폰 · 모름) × 기다리던 요청 2(있음 · 없음) = 6 칸 — 멈춤 문장 · 상태 줄 · 도구 결과(차례 끝 글)
 *     + 작업 서버 상태 → 돈 곳 읽기(where 있음 · 없음 · 상태 못 읽음) + 도구 설명 · 언제 줄에 장소를 박지 않음 + /api/talk 가 상태의 where 를 싣는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

const PLACES: (WorkPlace | undefined)[] = ["server", "device", undefined];
/** 장소를 말하는 낱말 — 돈 곳마다 이것만 허락한다 */
const SERVER_WORDS = /서버/;
const DEVICE_WORDS = /휴대폰|기기|앱 안/;
/** 실제로 하지 않은 일 — 멈춤은 '화면을 닫았다'고 확인하지 않는다(기기 일은 앱 부품이 닫았는지 모른다) */
const NOT_DONE = /화면을 닫았|열어 둔 화면/;
const sentences = (text: string) => text.split(/(?<=[.!?。])\s+/).filter(Boolean);

function placeWords(text: string, where: WorkPlace | undefined, cell: string) {
  if (where === "server") { assert.match(text, SERVER_WORDS, `${cell}: 서버 일이면 서버라고`); assert.doesNotMatch(text, DEVICE_WORDS, `${cell}: 서버 일에 휴대폰 말이 없다`); }
  else if (where === "device") { assert.match(text, DEVICE_WORDS, `${cell}: 휴대폰 일이면 휴대폰이라고`); assert.doesNotMatch(text, SERVER_WORDS, `${cell}: 휴대폰 일에 서버 말이 없다`); }
  else { assert.doesNotMatch(text, SERVER_WORDS, `${cell}: 모르면 서버라고 하지 않는다`); assert.doesNotMatch(text, DEVICE_WORDS, `${cell}: 모르면 휴대폰이라고 하지 않는다`); }
}

function context(events: TalkEvent[], stop: () => Promise<StopOutcome>): TalkToolContext {
  return { ownerHash: "owner", planId: null, said: [], store: {} as BusinessStore, remoteAvailable: true, now: () => new Date("2026-12-07T12:00:00Z"), emit: (event) => events.push(event),
    work: { start: async () => ({ ok: false, message: "" }), pending: async () => null, answer: async () => false, stop } };
}

async function main() {
  await rule("1) 멈춤 문장 — 돈 곳 3 × 기다리던 요청 2 = 6 칸: 돈 곳만 · 실제로 한 일만 · 한 문장 · 완료형 · 앞으로 안 함", () => {
    let n = 0;
    for (const where of PLACES) for (const closedRequest of [false, true]) {
      const cell = `${where ?? "모름"}/${closedRequest ? "요청 있음" : "요청 없음"}`;
      const lines = stopLines({ ok: true, runId: "r1", closedRequest, ...(where ? { where } : {}) });
      const text = lines.join(" ");
      assert.equal(lines.length, 1, `${cell}: 한 줄`);
      assert.equal(sentences(text).length, 1, `${cell}: 한 문장 — "${text}"`);
      assert.ok(text.length <= 45, `${cell}: 짧게(45자 이하) — ${text.length}자`);
      placeWords(text, where, cell);
      assert.doesNotMatch(text, NOT_DONE, `${cell}: 하지 않은 일(화면 닫기)을 말하지 않는다`);
      assert.match(text, /멈췄/, `${cell}: 멈춘 것을 완료형으로`);
      assert.match(text, /더 진행하지 않아요/, `${cell}: 앞으로 하지 않을 것`);
      assert.equal(/승인 요청/.test(text), closedRequest, `${cell}: 기다리던 요청은 실제로 닫았을 때만 말한다`);
      n++;
    }
    assert.equal(n, 6, "칸 모두");
  });

  await rule("2) '돌고 있는 일' 상태 줄 — 돈 곳 3 칸: 돈 곳만 말한다 · 모르면 장소 없음 · 안 돌면 빈 줄", () => {
    for (const where of PLACES) {
      const line = runningWorkState(true, where);
      const head = line.split(".")[0]!;
      assert.match(head, /^\[돌고 있는 일\] /);
      placeWords(head, where, `상태 줄 ${where ?? "모름"}`);
      assert.match(line, /stop_work/, "멈추는 길은 그대로");
    }
    assert.equal(runningWorkState(false, "device"), "");
  });

  await rule("3) 도구 결과 — 돈 곳 3 × 요청 2: 차례 끝 글은 멈춤 문장 그대로 · AI 에게 가는 도구 설명 · 언제 줄은 장소를 박지 않는다", async () => {
    for (const where of PLACES) for (const closedRequest of [false, true]) {
      const events: TalkEvent[] = [];
      const ctx = context(events, async () => ({ ok: true, runId: "run-1", closedRequest, ...(where ? { where } : {}) }));
      ctx.turn = { say: [], question: "", cards: 0, tail: [] };
      const out = await stopWorkTool.run!(ctx, {}, "c") as { stopped: boolean; note: string };
      assert.equal(out.stopped, true);
      assert.deepEqual(ctx.turn.tail, stopLines({ ok: true, runId: "run-1", closedRequest, ...(where ? { where } : {}) }));
      placeWords(ctx.turn.tail!.join(" "), where, `도구 ${where ?? "모름"}/${closedRequest}`);
      assert.doesNotMatch(out.note, /server|device|phone|browser/i, "AI 에게 가는 결과도 장소를 짐작하지 않는다");
    }
    assert.doesNotMatch(`${stopWorkTool.when} ${stopWorkTool.description}`, /server|device|phone/i, "도구 설명 · 언제 줄에 장소를 박지 않는다(돈 곳은 상태 줄이 말한다)");
  });

  await rule("4) 돈 곳 읽기 — 작업 서버 상태의 where 하나에서: device → 휴대폰 · 없음 → 서버 · 상태를 못 읽음 → 모름", () => {
    assert.equal(workPlace({ where: "device" }), "device");
    assert.equal(workPlace({}), "server");
    assert.equal(workPlace(null), undefined);
    assert.equal(workPlace(undefined), undefined);
  });

  await rule("5) 이어짐 — /api/talk 가 멈춤 결과 · 상태 줄에 작업 서버 상태의 돈 곳을 싣고, 상태 읽기가 where 를 돌려준다", () => {
    const route = read("app/api/talk/route.ts"), service = read("lib/agent/remote/service.ts");
    assert.match(route, /closedRequest: Boolean\(now\.request\), where: workPlace\(now\)/, "멈춤 결과에 돈 곳");
    assert.match(route, /runningWorkState\(true, workPlace\(waiting\)\)/, "상태 줄에 돈 곳");
    assert.match(service, /return \{ runId: own\.runId, status: run\.status, request, \.\.\.\(run\.where \? \{ where: run\.where \} : \{\}\) \};/, "pendingAgentRequest 가 where 를 돌려준다");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n멈춤 결과 · 상태 줄의 돈 곳 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
