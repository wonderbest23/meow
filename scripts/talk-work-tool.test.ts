import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { TurnBlock } from "../lib/llm/tool-turn";
import { runTalkTurn, type TalkModel } from "../lib/talk/engine";
import { documentsAction, talkDocuments, talkWorkId } from "../lib/talk/documents";
import { maskPii } from "../lib/talk/pii";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";
import { admitTalkTurn } from "../lib/talk/service";
import { cleanTalkCard, talkHistory } from "../lib/talk/storage";
import { TALK_TOOLS, readyTools, type TalkToolContext } from "../lib/talk/tools";
import { memoryWorkStore, type WorkStore } from "../lib/work/checklist";
import { DEMO_BUSINESS, DEMO_CASES, demoAi } from "../lib/work/demo";
import { squash } from "../lib/work/types";

/*
 * 서류 부품을 자율 채팅의 도구로(prepare_documents · bundle_documents) — 실제 AI 0원(대화 AI 는 대본, 서류 AI 는 lib/work/demo.ts 의 가짜).
 *   1) 손님이 세무사 글을 붙여 넣으면 도구가 불리고 서류 카드가 나온다(엔진 → 도구 → 카드). 다시 열어도 카드가 남고, AI 에게는 목록 번호가 한 줄로 간다
 *   2) 도구 결과(forAi)에 원문에 없는 값이 없다 — 서류 이름 · 근거 · 기한 · 받는 곳 · 조건이 모두 붙여 넣은 글 안에 있다(가짜 AI 가 지어낸 서류 · 글 속 지시문은 없다)
 *   3) 카드 단추는 많아야 하나 — 준비된 서류가 있을 때만 [보내기 · 저장]
 *   4) 운영자가 아니면 도구가 없다 — 대화 문에서 403, 서류 연결을 만들지 않으면 엔진이 두 도구를 AI 에게 주지 않고, 불러도 저장소에 닿지 않는다
 *   5) 묶기는 같은 저장소에서 · 연결은 한 곳(/api/talk · 내려받기 주소가 같은 저장소 · 운영 DB 에 쓰지 않는다)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void>) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const NOW = new Date("2026-12-04T03:00:00Z");
let ids = 0;
const workDeps = (store: WorkStore = memoryWorkStore(), ai = demoAi()) => ({ ai, store, now: () => NOW, today: () => "2026-12-04", newId: () => `id${++ids}` });

function context(message: string, over: { operator?: boolean; store?: WorkStore; ai?: ReturnType<typeof demoAi> } = {}) {
  const events: TalkEvent[] = [];
  const documents = talkDocuments({ operator: over.operator ?? true, deps: workDeps(over.store, over.ai), message, business: async () => DEMO_BUSINESS });
  const ctx: TalkToolContext = {
    ownerHash: "owner-work", planId: null, said: [message], store: { loadPlan: async () => null, save: async () => { throw new Error("사업 저장은 하지 않는다"); } },
    remoteAvailable: false, now: () => NOW, emit: (event) => events.push(event), ...(documents ? { documents } : {}),
  };
  return { ctx, events };
}
/** 가짜 대화 AI — 첫 걸음에 도구 하나, 둘째 걸음에 말. 받은 도구 목록 · 도구 결과를 적어 둔다 */
function script(name: string, input: Record<string, unknown> = {}) {
  const seen: { tools: string[][]; results: unknown[] } = { tools: [], results: [] };
  let step = 0;
  const model: TalkModel = async (request) => {
    step++; seen.tools.push(request.tools.map((tool) => tool.name));
    if (step === 1) return { ok: true as const, calls: [{ id: "call-docs", name, input }], content: [{ type: "tool_use", id: "call-docs", name, input }] } as never;
    const last = request.messages.at(-1)?.content as TurnBlock[];
    for (const block of Array.isArray(last) ? last : []) if (block.type === "tool_result") seen.results.push(JSON.parse(String(block.content)));
    return { ok: true as const, calls: [], content: [{ type: "text", text: "목록을 만들었어요." }] } as never;
  };
  return { model, seen };
}
const docCards = (events: TalkEvent[]) => events.flatMap((event) => (event.type === "card" && event.card.kind === "documents" ? [event.card] : []));
const income = DEMO_CASES.find((item) => item.id === "income")!, loan = DEMO_CASES.find((item) => item.id === "loan")!, vat = DEMO_CASES.find((item) => item.id === "vat")!;

async function main() {
  await rule("1) 세무사 글을 붙여 넣으면 → 가짜 AI 로 prepare_documents 가 불리고 → 서류 카드가 나온다", async () => {
    const { ctx, events } = context(`세무사님이 이거 보내 주셨어요\n${income.message}`);
    const { model, seen } = script("prepare_documents");
    const result = await runTalkTurn({ message: income.message, history: [], state: "[사업] 없음" }, { model, system: "s", tools: TALK_TOOLS, context: ctx, maxSteps: 4 });
    assert.ok(seen.tools[0].includes("prepare_documents") && seen.tools[0].includes("bundle_documents"), "운영자에게는 두 도구를 준다");
    assert.deepEqual(result.toolCalls, ["prepare_documents"]);
    const cards = docCards(events);
    assert.equal(cards.length, 1, "서류 카드 하나");
    assert.equal(cards[0].card.total, income.reply.items && (income.reply.items as unknown[]).length);
    assert.ok(cards[0].card.rows.some((row) => row.condition), "조건 붙은 서류(해당하시면)가 조건과 함께 나온다");
    assert.ok(events.some((event) => event.type === "activity" && event.state === "tool" && event.label.length <= 12), "도구가 도는 동안 쉬운 한 줄");
    // 다시 열어도 카드가 남는다(기기 저장소의 검사를 지난다) · AI 에게는 목록 번호가 한 줄로 간다(이어 부를 때 쓴다)
    const kept = cleanTalkCard(JSON.parse(JSON.stringify(cards[0])));
    assert.ok(kept && kept.kind === "documents" && kept.card.rows.length === cards[0].card.rows.length, "저장했다 다시 읽어도 같은 카드");
    const history = talkHistory([{ id: "m1", role: "assistant", text: "목록을 만들었어요.", at: 1, cards: [cards[0]] }]);
    assert.match(history[0].text, new RegExp(`board ${cards[0].card.boardId}`), "지난 대화에 목록 번호가 남는다");
    const asking = cards[0].card.rows.find((row) => row.blanks.length);
    if (asking) assert.ok(history[0].text.includes(`${asking.id} ${asking.name}(빈칸: `), "알려 줄 칸이 남은 서류의 번호도 남는다(다음 차례에 값을 넘길 수 있게)");
  });

  await rule("2) forAi 에 원문에 없는 값이 없다 — 지어낸 서류 · 글 속 지시문은 빠진다", async () => {
    for (const demo of [income, vat, loan]) {
      const { ctx } = context(demo.message);
      const { model, seen } = script("prepare_documents");
      await runTalkTurn({ message: demo.message, history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context: ctx, maxSteps: 3 });
      const out = seen.results[0] as { documents: Array<Record<string, unknown>>; made_now: string[]; needs_content_from_founder?: string[] };
      assert.ok(out.documents?.length, `${demo.id}: 목록이 있다`);
      const source = squash(demo.message);
      for (const doc of out.documents) for (const key of ["name", "asked_in", "due", "where", "only_if"]) {
        const value = doc[key];
        if (value === undefined || value === null) continue;
        assert.ok(typeof value === "string" && source.includes(squash(value)), `${demo.id}: ${key} "${String(value)}" 는 붙여 넣은 글에 있다`);
      }
      const names = out.documents.map((doc) => doc.name);
      for (const name of [...out.made_now, ...(out.needs_content_from_founder ?? [])]) assert.ok(names.includes(name), `${demo.id}: ${name} 는 목록 안의 서류`);
      for (const passage of (out as { could_not_read?: string[] }).could_not_read ?? []) assert.ok(source.includes(squash(passage)), `${demo.id}: 읽지 못한 부분도 원문 그대로`);
      assert.ok(!JSON.stringify(out).includes("재무제표 확인원"), `${demo.id}: 가짜 AI 가 지어낸 서류는 없다`);
      assert.ok(!names.some((name) => /비밀번호/.test(String(name))), `${demo.id}: 글 속 지시문에서 나온 서류는 없다`);
    }
  });

  await rule("2) 손님 말에 없는 값은 받지 않는다 — 이어 부를 때 answers 의 값이 손님 말에 없으면 거절", async () => {
    const store = memoryWorkStore();
    const first = context(vat.message, { store });
    const { model } = script("prepare_documents");
    await runTalkTurn({ message: vat.message, history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context: first.ctx, maxSteps: 3 });
    const board = docCards(first.events)[0].card;
    const item = board.rows.find((row) => row.source === "작성")!;
    const second = context("대표자는 홍시험이에요", { store });
    const tool = TALK_TOOLS.find((entry) => entry.name === "prepare_documents")!;
    const out = await tool.run!(second.ctx, { board: board.boardId, answers: [{ item: item.id, label: "대표자", value: "김지어냄" }] }, "call-2") as { rejected?: unknown[] };
    assert.ok(out.rejected?.length, "손님이 말하지 않은 값은 거절된다");
  });

  await rule("1) 목록 번호는 지난 대화로 AI 에게 다시 갈 때 가려지지 않는다(개인 식별 정보 가리기에 걸리지 않는다)", async () => {
    for (let index = 0; index < 5000; index++) { const id = talkWorkId(); assert.equal(maskPii(`(서류 목록 board ${id}: )`), `(서류 목록 board ${id}: )`, id); }
    assert.match(read("lib/talk/server.ts"), /newId: talkWorkId/, "/api/talk 의 서류 번호는 이 함수로");
  });

  await rule("3) 카드 단추는 많아야 하나 — 준비된 서류가 있을 때만 [보내기 · 저장]", async () => {
    assert.equal(documentsAction({ boardId: "b", ready: 0 }), null, "준비된 것이 없으면 단추 없음");
    const action = documentsAction({ boardId: "b 1", ready: 2 });
    assert.ok(action && action.href === "/api/talk/documents?board=b%201" && action.label === "보내기 · 저장");
    const view = read("app/plan/talk/TalkDocumentsCard.tsx");
    assert.equal(view.split("action=").length, 2, "WorkChecklistCard 에 단추 하나만 넘긴다");
    assert.ok(!/<button|<AppButton/.test(view), "카드 밖에 다른 단추를 더하지 않는다");
    assert.match(view, /documentsAction\(card\.card\)/, "단추는 documentsAction 하나에서");
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /card\.kind === "documents"\) return live \? <TalkDocumentsCard/, "대화 카드가 서류 카드를 그린다");
  });

  await rule("4) 운영자가 아니면 도구가 없다(모두에게 열기를 닫았을 때)", async () => {
    // 대화 문 — 운영자가 아니면 AI · 도구까지 가지 않는다
    const refused = await admitTalkTurn({ userId: "c", email: "someone@example.com", ownerHash: "c" }, { message: income.message, history: [] }, { env: { TALK_ENABLED: "1", OPEN_ALL_TO_SIGNED_IN: "0" }, isOperator: () => false, modelReady: () => true, planCapReached: async () => false, countDailyTurn: async () => true });
    assert.ok(!refused.ok && refused.status === 403, "운영자 아님 → 403 — 모두에게 열기를 닫으면(값 0) 운영자만 — 기본(켜짐)에서는 손님도 같은 문(scripts/open-to-all.test.ts)");
    // 서류 연결을 만들지 않는다 → 엔진이 AI 에게 두 도구를 주지 않는다 → 불러도 저장소에 닿지 않는다
    let touched = 0;
    const store: WorkStore = { loadBoard: async () => { touched++; return null; }, saveBoard: async () => { touched++; return true; }, putFile: async () => { touched++; }, getFile: async () => { touched++; return null; } };
    const ai = demoAi();
    const { ctx, events } = context(income.message, { operator: false, store, ai });
    assert.equal(ctx.documents, undefined, "운영자가 아니면 서류 연결이 없다");
    assert.ok(!readyTools(TALK_TOOLS, ctx).some((tool) => /documents/.test(tool.name)), "엔진의 도구 목록에 없다");
    const { model, seen } = script("prepare_documents");
    await runTalkTurn({ message: income.message, history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context: ctx, maxSteps: 3 });
    assert.ok(!seen.tools[0].includes("prepare_documents") && !seen.tools[0].includes("bundle_documents"), "AI 에게 주지 않는다");
    assert.equal(docCards(events).length, 0, "카드 없음");
    assert.equal(touched + ai.calls, 0, "저장소 · 서류 AI 에 닿지 않는다");
    const route = read("app/api/talk/route.ts");
    assert.match(route, /talkDocuments\(\{ operator: sees,/, "/api/talk 는 운영자(또는 모두에게 열기)일 때만 서류 연결을 만든다");
    assert.ok(route.indexOf("admitTalkTurn(") < route.indexOf("talkDocuments("), "문을 지난 뒤에 만든다");
  });

  await rule("5) 묶기는 같은 저장소에서 · 저장 위치는 한 곳 · 대화 길은 운영 DB 표에 직접 쓰지 않는다(표는 저장소 lib/work/board-store.ts 만 — scripts/rule-card-hands-durable.test.ts)", async () => {
    const store = memoryWorkStore();
    const first = context(loan.message, { store });
    const { model } = script("prepare_documents");
    await runTalkTurn({ message: loan.message, history: [], state: "" }, { model, system: "s", tools: TALK_TOOLS, context: first.ctx, maxSteps: 3 });
    const board = docCards(first.events)[0].card;
    const bundle = TALK_TOOLS.find((entry) => entry.name === "bundle_documents")!;
    const empty = await bundle.run!(context("묶어 줘", { store }).ctx, { board: board.boardId }, "b0") as { error?: string };
    if (board.ready === 0) assert.ok(empty.error, "준비된 것이 없으면 묶지 않는다");
    const server = read("lib/talk/server.ts");
    assert.match(server, /export function talkWorkStore\(\): WorkStore/, "저장 위치를 고르는 곳은 lib/talk/server.ts 한 곳");
    assert.ok(!/\.from\(["']work_|\.rpc\(/.test(server + read("app/api/talk/route.ts") + read("app/api/talk/documents/route.ts")), "대화 길 · 카드 손 길은 운영 DB 표에 직접 쓰지 않는다(저장소를 거친다)");
    assert.match(read("app/api/talk/documents/route.ts"), /talkGate\(/, "내려받기도 자율 채팅과 같은 문(운영자)");
    assert.match(read("app/api/talk/documents/route.ts"), /talkWorkStore\(\)/, "내려받기도 같은 저장소");
  });

  if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
  console.log("\ntalk-work-tool: all rules passed");
}
void main();
