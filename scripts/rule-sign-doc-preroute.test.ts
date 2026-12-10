import assert from "node:assert/strict";
import type { TalkEvent } from "../lib/talk/protocol";
import type { TalkModel } from "../lib/talk/engine";
import type { ToolTurnResult } from "../lib/llm/tool-turn";
import type { TalkTool, TalkToolContext } from "../lib/talk/tools";

/*
 * 규칙: 서명을 받으려는데 그 문서가 아직 없으면 — 묻는 것은 AI 가 도구를 부르든 말든 늘 표(data/talk/document-asks.json)의 고정 목록 + 끝줄. 같은 부탁 = 같은 글.
 * 2026-12-10 손님 대화 점검 6차 23: "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요" — 표는 있었지만 AI 가 request_signature 를 부르지 않아
 *   AI 가 지은 다른 두 질문(서명할 분 이름 · 계약서 파일)이 나갔고 서명 카드 약속도 없었다. 표가 도는 것이 AI 의 선택에 달려 있었다.
 * 구조: 엔진이 AI 를 부르기 전에 도구의 before(이번 말) 를 본다 — 이번 말이 표의 문서 종류 + 서명 부탁이고 모음함에 그 문서가 없으면 코드가 글을 쓰고 차례를 닫는다(AI 0번).
 * 칸(실제 AI 0):
 *   1) 표의 모든 종류 × 두 길(자체 서명 링크 · 업체) — AI 가 즉흥 질문을 쓰려 해도 답은 정확히 표의 목록 + 끝줄 · AI 를 부르지 않는다 · 두 번 = 같은 글
 *   2) AI 가 도구를 부르는 길(예전 길)도 같은 글
 *   3) 그 문서가 이미 모음함에 있으면(제목이 그 종류) · 서명 말이 없으면(만들기만) · 표에 없는 문서면 — 미리 닫지 않고 AI 차례
 *   4) 모음함 맨 위 문서가 다른 종류(사업계획서)여도 그 종류 문서는 없다고 본다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const step = (calls: ToolTurnResult["calls"] = []): ToolTurnResult => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
const IMPROV = "알바생과 근로계약서를 쓰시는군요. 먼저 두 가지만 알려 주세요.\n\n1. 서명할 분 이름\n2. 계약서 파일";

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const asks = await import("../lib/integrations/document-asks");
  const { REQUEST_SIGNATURE_TOOL } = await import("../lib/integrations/tools");

  async function turn(message: string, opts: { own: boolean; doc?: { title: string } | null; callTool?: boolean }) {
    const events: TalkEvent[] = [];
    let calls = 0;
    const integrations = { document: async () => (opts.doc ? { artifactId: "doc-1", version: 1, title: opts.doc.title } : null), texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x", signTicket: async () => "t", ...(opts.own ? { ownSign: true, canText: false } : {}) };
    const context = { ownerHash: "rule-sign", planId: null, said: [message], store: {} as TalkToolContext["store"], remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: TalkEvent) => events.push(event), integrations } as unknown as TalkToolContext;
    const model: TalkModel = async (request) => {
      calls += 1;
      if (opts.callTool && calls === 1) return step([{ id: "s1", name: REQUEST_SIGNATURE_TOOL.name, input: { document: "latest" } }]);
      request.onText(IMPROV);
      return step();
    };
    const tools = [...TALK_TOOLS.filter((tool) => tool.name !== REQUEST_SIGNATURE_TOOL.name), REQUEST_SIGNATURE_TOOL] as TalkTool[];
    await runTalkTurn({ message, history: [], state: "[상태]" }, { model, system: "s", tools, context, maxSteps: 3 });
    const final = [...events].reverse().find((event): event is Extract<TalkEvent, { type: "assistant" }> => event.type === "assistant")?.text ?? "";
    return { final, calls };
  }

  await rule("1) 표의 모든 종류 × 두 길 — 답은 정확히 표의 목록 + 끝줄 · AI 를 부르지 않는다 · 두 번 = 같은 글", async () => {
    assert.equal(typeof (asks as Record<string, unknown>).signatureAsk, "function", "이번 말이 서명 부탁인지 가리는 함수 signatureAsk — lib/integrations/document-asks.ts");
    for (const kind of asks.DOCUMENT_ASK_KINDS) for (const name of kind.names) for (const own of [true, false]) {
      const said = `직원이랑 ${name}를 쓰려고 하는데 서명을 받을 수 있게 해 주세요`;
      const first = await turn(said, { own, doc: null }), again = await turn(said, { own, doc: null });
      assert.equal(first.final, asks.documentAskText(kind, own ? "link" : "service"), `${kind.id}/${name}/${own ? "링크" : "업체"}: ${first.final}`);
      assert.equal(first.calls, 0, `${name}: AI 를 불렀다(${first.calls}번)`);
      assert.equal(first.final, again.final, "같은 부탁 = 같은 글");
    }
  });

  await rule("2) AI 가 도구를 부르는 길(모음함 맨 위가 다른 종류 문서)도 같은 글", async () => {
    const kind = asks.DOCUMENT_ASK_KINDS[0]!;
    const tail: string[] = [];
    const integrations = { document: async () => ({ artifactId: "doc-9", version: 1, title: "카페 사업계획서" }), ownSign: true, canText: false };
    const ctx = { said: ["근로계약서 서명 받을 수 있게 해 주세요"], turn: { say: [], tail, cards: 0, question: "" }, integrations, emit: () => {} } as never;
    const out = await REQUEST_SIGNATURE_TOOL.run!(ctx, { document: "latest" }, "s2") as Record<string, unknown>;
    assert.equal(out.status, "needs_details", JSON.stringify(out));
    assert.equal(tail.join("\n\n"), asks.documentAskText(kind, "link"));
  });

  await rule("3) 문서가 이미 있으면 · 서명 말이 없으면 · 표에 없는 문서면 — AI 차례", async () => {
    const has = await turn("방금 만든 근로계약서로 서명을 받을 수 있게 해 주세요", { own: true, doc: { title: "근로계약서 (홍길동)" } });
    assert.ok(has.calls > 0, "이번 부탁이 이미 만든 문서를 가리키면 AI 가 답한다");
    // 2026-12-10 점검 14차 23: 가리키지 않았으면 예전 같은 종류 문서는 이번 부탁의 문서가 아니다 — 새로 만들 목록 전부(AI 0번)
    const older = await turn("알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요", { own: true, doc: { title: "근로계약서 (홍길동)" } });
    assert.equal(older.final, asks.documentAskText(asks.DOCUMENT_ASK_KINDS[0]!, "link", "renew"), older.final);
    assert.equal(older.calls, 0);
    const make = await turn("근로계약서 양식 좀 만들어 주세요", { own: true, doc: null });
    assert.ok(make.calls > 0, "서명 말이 없으면 AI 차례");
    const other = await turn("임대차 계약서 서명 받게 해 주세요", { own: true, doc: null });
    assert.ok(other.calls > 0, "표에 없는 문서는 AI 차례");
  });

  await rule("4) 모음함 맨 위 문서가 다른 종류여도 그 종류 문서는 없다고 본다", async () => {
    const out = await turn("알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요", { own: true, doc: { title: "카페 사업계획서" } });
    assert.equal(out.final, asks.documentAskText(asks.DOCUMENT_ASK_KINDS[0]!, "link"), out.final);
    assert.equal(out.calls, 0);
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-doc-preroute: all rules passed");
}
void main();
