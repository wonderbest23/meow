import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent, TalkMessage } from "../lib/talk/protocol";
import type { TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 막힌 차례는 늘 보인다 — 기다리는 일은 그 카드로 보이고, 새 부탁에는 무응답도 옛 말도 답으로 나오지 않는다.
 * 2026-12-09 손님 대화 점검 2차 13→15(운영 앱): 가격 찾기가 서버 브라우저 일로 새어 승인을 기다렸는데(needs_human) 앱에 승인 카드가 없었고,
 *   14번 부탁에는 12-06 의 옛 말(교보문고)이 답처럼 나왔고 15번은 무응답이었다.
 * 칸(실제 AI 0 · 작업 서버 0):
 *   ① 카드 자리 — 카드는 늘 보이는 말 아래(숨은 말 = 다시 보낸 숨은 차례 · 결과 차례 · 할 말 없는 답). 숨은 말의 수 0~3 × 위치(카드 말 뒤 · 끝) × 카드 종류(일 · 다른 카드)
 *   ② 기다리는 앞 일 뒤의 새 부탁 — 화면이 지켜보든 아니든 줄 섰다는 한 줄(QUEUED_WAITING_SAY)이 그 차례에 보인다. 돌고 있는 일 뒤는 예전 그대로(지켜보면 말없이 · 아니면 QUEUED_SAY)
 *   ③ 옛 말이 되살아나지 않는다 — 서버가 덜어 낸 옛 기기 말을 다시 올려도 새 줄(맨 끝)로 만들지 않는다. 몇 분 늦은 기기 말 · 이미 있는 말의 카드 바꾸기는 그대로
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
type Call = { name: string; input: Record<string, unknown> };
const step = (calls: Call[]) => ({ ok: true as const, text: "", calls: calls.map((call, i) => ({ id: `call-${i}`, ...call })), content: calls.map((call, i) => ({ type: "tool_use", id: `call-${i}`, ...call })) });

async function main() {
  const { cardPlaces } = await import("../lib/talk/card-places");
  const { workPlaceAt } = await import("../lib/talk/thinking");
  const { isSilentAnswer } = await import("../lib/talk/no-reply");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { QUEUED_SAY, QUEUED_WAITING_SAY } = await import("../lib/talk/work-line");
  const { TalkHistory, MemoryTalkHistoryStore, TALK_UPLOAD_BEHIND_MS } = await import("../lib/talk/history");

  const hidden = (message: TalkMessage) => Boolean(message.report || message.again || isSilentAnswer(message));
  const workCard = (id: string, at: number): TalkCard => ({ kind: "work", id, title: "맡긴 일", line: "", goal: "", runId: `run-${id}`, at } as never);
  const otherCard = (id: string): TalkCard => ({ kind: "choice", id, title: "고르기", options: [] } as never);
  const hiddenKinds: Array<(at: number, n: number) => TalkMessage> = [
    (at, n) => ({ id: `again-${n}`, role: "user", text: "다시 보낸 부탁", at, again: { of: "m1", key: "k" } } as never),
    (at, n) => ({ id: `report-${n}`, role: "user", text: "결과", at, report: { runId: "run-x" } } as never),
    (at, n) => ({ id: `silent-${n}`, role: "assistant", text: "", at }),
  ];

  await rule("① 카드는 늘 보이는 말 아래 — 숨은 말 0~3개 × 종류 3 × 일 카드 · 다른 카드 × 카드 말이 숨음 · 보임", () => {
    let cells = 0;
    for (let count = 0; count <= 3; count++) for (let kind = 0; kind < hiddenKinds.length; kind++) for (const work of [true, false]) for (const ownHidden of [false, true]) {
      const card = work ? workCard("w", 100) : otherCard("c");
      const owner: TalkMessage = ownHidden ? { ...hiddenKinds[kind](2, 99), cards: [card] } as TalkMessage : { id: "a1", role: "assistant", text: "찾아볼게요.", at: 2, cards: [card] };
      const tail = Array.from({ length: count }, (_, n) => hiddenKinds[(kind + n) % hiddenKinds.length](10 + n, n));
      const messages: TalkMessage[] = [{ id: "u1", role: "user", text: "부탁", at: 1 }, owner, ...tail];
      const { moved, movedOut } = cardPlaces(messages, { hidden, placeAt: workPlaceAt });
      const where = movedOut.has(card.id) ? [...moved.entries()].find(([, cards]) => cards.some((item) => item.id === card.id))?.[0] : owner.id;
      const anchor = messages.find((message) => message.id === where);
      assert.ok(anchor && !hidden(anchor), `카드가 보이는 말 아래에 있다: ${JSON.stringify({ count, kind, work, ownHidden, where })}`);
      cells += 1;
    }
    assert.equal(cells, 4 * 3 * 2 * 2);
    // 보이는 말이 뒤에 있으면 일 카드는 시간 순서대로 그 아래로 간다(예전 동작 그대로)
    const messages: TalkMessage[] = [{ id: "u1", role: "user", text: "부탁", at: 1 }, { id: "a1", role: "assistant", text: "찾아볼게요.", at: 2, cards: [workCard("w", 100)] }, { id: "u2", role: "user", text: "다른 부탁", at: 50 }, hiddenKinds[0](60, 0)];
    const { moved } = cardPlaces(messages, { hidden, placeAt: workPlaceAt });
    assert.deepEqual([...moved.keys()], ["u2"], "마지막 보이는 말(손님 새 말) 아래");
  });

  await rule("① 화면은 카드 자리를 한 곳(cardPlaces)에서 받는다 — 숨은 말 판정과 같은 조건", () => {
    const talk = read("app/plan/talk/Talk.tsx");
    assert.match(talk, /cardPlaces\(messages, \{ placeAt: \(card\) => \{ const placeAt = workPlaceAt\(card\); return placeAt; \}, hidden: \(message\) => Boolean\(message\.report \|\| message\.again \|\| \(message\.id !== streaming && isSilentAnswer\(message\)\)\) \}\)/);
    assert.doesNotMatch(talk, /messages\[next\]\.at <= placeAt/, "예전처럼 숨은 말까지 세어 옮기지 않는다");
  });

  const turn = async (message: string, active: { runId: string; waiting: boolean } | null, watching?: string) => {
    const events: TalkEvent[] = [];
    let calls = 0;
    const work = { start: async () => ({ ok: true as const, runId: "run-new" }), pending: async () => null, answer: async () => true, reap: async () => false,
      active: async () => (active ? { runId: active.runId, state: "running" as const, ...(active.waiting ? { waiting: true } : {}) } : null) };
    const context = { ownerHash: "owner", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => undefined }, remoteAvailable: true, now: () => new Date("2026-12-09T08:00:00Z"), emit: (event: TalkEvent) => events.push(event),
      history: [], ...(watching ? { watching } : {}), work } as unknown as TalkToolContext;
    const model = async () => { calls += 1; return calls === 1 ? step([{ name: "start_work", input: { goal: message, plan: "할게요.", title: "맡긴 일", emoji: "🔎" } }]) : step([]); };
    await runTalkTurn({ message, history: [], state: "" }, { model: model as never, system: "", tools: TALK_TOOLS, context, maxSteps: 3 });
    return events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("").trim();
  };

  await rule("② 손님 손을 기다리는 앞 일 뒤의 새 부탁 — 지켜보든 아니든 한 줄이 그 차례에 보인다 · 돌고 있는 일은 예전 그대로", async () => {
    const ASK = "홈택스에서 사업자등록 신청 화면 열어 줘";
    assert.equal(await turn(ASK, { runId: "run-a", waiting: true }, "run-a"), QUEUED_WAITING_SAY, "지켜보는 기다림 → 기다린다는 한 줄(무응답 아님)");
    assert.equal(await turn(ASK, { runId: "run-a", waiting: false }, undefined), QUEUED_SAY, "지켜보지 않는 돌고 있는 일 → 이어서 한다는 한 줄");
    assert.equal(await turn(ASK, { runId: "run-a", waiting: false }, "run-a"), "", "지켜보는 돌고 있는 일 → 예전 그대로 말없이 줄(화면에 '차례를 기다려요')");
  });

  await rule("③ 덜어 낸 옛 기기 말은 다시 올려도 새 줄이 되지 않는다 — 늦은 기기 말 · 카드 바꾸기는 그대로", async () => {
    const base = Date.parse("2026-12-09T08:00:00Z");
    const store = new MemoryTalkHistoryStore(() => base);
    const history = new TalkHistory(store, { now: () => base, random: () => 1, log: () => undefined });
    const at = (ms: number) => new Date(ms).toISOString();
    await history.record("owner", null, { clientMsgId: "new-u", role: "user", kind: "said", status: "done", text: "새 부탁", cards: null, choices: null, meta: null, at: at(base) });
    const old: TalkMessage = { id: "old-a", role: "assistant", text: "교보문고에서 찾은 책 가격이에요", at: base - 3 * 86_400_000 };
    const late: TalkMessage = { id: "late-u", role: "user", text: "조금 늦게 올라온 말", at: base - 5 * 60_000 };
    const saved = await history.upload("owner", null, [old, late]);
    assert.equal(saved, 1, "늦은 말 하나만 새 줄");
    const rows = (await store.list("owner", "new")).rows.map((row) => row.clientMsgId);
    assert.ok(!rows.includes("old-a"), `옛 말은 되살아나지 않는다: ${rows.join(",")}`);
    assert.ok(rows.includes("late-u"));
    assert.ok(TALK_UPLOAD_BEHIND_MS >= 60 * 60_000, "늦게 오는 기기 말(오프라인)을 버리지 않을 만큼 넉넉하다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-blocked-turn-visible: all rules passed");
}
void main();
