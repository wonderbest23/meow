import assert from "node:assert/strict";

/*
 * 규칙: 서명을 받으려는데 모음함에 문서가 아직 없으면 — 무엇을 물을지는 문서 종류마다 표 한 곳(data/talk/document-asks.json)의 고정 목록이고, 코드가 쓴다.
 *   같은 부탁에는 늘 같은 목록 · 같은 수. 끝줄은 '만들면 서명 카드로 이어 간다'(카드는 실제로 있는 길만 — 자체 서명 링크면 링크 카드, 업체면 서명 요청 카드).
 * 2026-12-09 손님 대화 점검 5차 23: 같은 부탁에 앞 차례는 둘, 이번엔 셋을 물었고 계약서를 만든 뒤 무엇이 오는지 말하지 않았다(AI 가 그때그때 골랐다).
 * 칸(실제 AI 0):
 *   1) 표 — 종류마다 이름 · 묻는 것 2~6개 · 값(원 · 날짜)을 지어 넣지 않는다(16차 23: 근로계약서는 법이 적으라고 한 칸이 모두 목록에 — 넷에서 여섯 줄로, scripts/rule-sign-doc-ready.test.ts)
 *   2) 문서가 없고 이번 말이 근로계약서 → 고정 목록 + 서명 링크 카드 약속 · 차례를 닫고(ends) 글은 코드가 쓴다(narrated) · 같은 부탁 두 번 = 같은 글
 *   3) 업체 길(자체 서명 링크 꺼짐)이면 '서명 요청 카드' — 없는 카드를 약속하지 않는다
 *   4) 문서가 이미 있으면 · 표에 없는 문서면 예전 길 그대로(목록 없음)
 *   5) 도구 설명 — 문서가 없을 때는 묻지 말고 이 도구부터(두 갈래 설명 모두) · 자체 서명 링크 길은 서명할 사람 이름 없이도 부를 수 있다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const SAID = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";

async function main() {
  const asks = await import("../lib/integrations/document-asks");
  const { REQUEST_SIGNATURE_TOOL } = await import("../lib/integrations/tools");
  const { OWN_SIGN_SHAPE } = await import("../lib/sign-link/tool");

  const run = async (opts: { said?: string; own: boolean; doc: boolean }) => {
    const tail: string[] = [], cards: unknown[] = [];
    const integrations = { document: async () => (opts.doc ? { artifactId: "doc-1", version: 1, title: "근로계약서" } : null), texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x", signTicket: async () => "t", ...(opts.own ? { ownSign: true, canText: false } : {}) };
    const ctx = { ownerHash: "o", planId: null, said: [opts.said ?? SAID], store: {}, now: () => new Date(), emit: (event: { card: unknown }) => cards.push(event.card), turn: { say: [], tail, cards: 0, question: "" }, integrations } as never;
    const out = await REQUEST_SIGNATURE_TOOL.run!(ctx, { document: "latest" }, "call-s") as Record<string, unknown>;
    return { out, text: tail.join("\n\n"), cards };
  };

  await rule("1) 표 — 종류마다 이름 · 묻는 것 2~6개 · 값을 지어 넣지 않는다", () => {
    assert.ok(asks.DOCUMENT_ASK_KINDS.some((kind) => kind.title === "근로계약서"), "근로계약서 줄");
    for (const kind of asks.DOCUMENT_ASK_KINDS) {
      assert.ok(kind.names.length > 0, kind.id);
      assert.ok(kind.asks.length >= 2 && kind.asks.length <= 6, `${kind.id}: 묻는 것 ${kind.asks.length}개`);
      for (const ask of kind.asks) assert.doesNotMatch(ask, /\d/, `${kind.id}: 지어낸 값 '${ask}'`);
    }
  });

  await rule("2) 문서 없음 + 근로계약서 → 고정 목록 + 서명 링크 카드 약속 · 차례 닫음 · 같은 부탁 = 같은 글", async () => {
    const first = await run({ own: true, doc: false }), again = await run({ own: true, doc: false });
    const kind = asks.documentKind(SAID)!;
    assert.equal(first.out.status, "needs_details");
    assert.equal(first.out.narrated, true, "글은 코드가 쓴다(AI 가 앞서 쓴 글은 엔진이 거둔다)");
    assert.equal(REQUEST_SIGNATURE_TOOL.ends && typeof REQUEST_SIGNATURE_TOOL.ends === "function" ? REQUEST_SIGNATURE_TOOL.ends(first.out) : false, true, "차례를 닫는다");
    for (const [index, ask] of kind.asks.entries()) assert.ok(first.text.includes(`${index + 1}. ${ask}`), `목록 ${ask}: ${first.text}`);
    assert.match(first.text, /서명 링크 카드를 띄워 드릴게요\.$/, "끝줄 = 서명 링크 카드 약속");
    assert.equal(first.text, again.text, "같은 부탁 두 번 = 같은 글");
    assert.equal(first.cards.length, 0, "만들 문서가 없으니 카드도 아직 없다");
  });

  await rule("3) 업체 길이면 '서명 요청 카드' — 없는 카드를 약속하지 않는다", async () => {
    const { text } = await run({ own: false, doc: false });
    assert.match(text, /서명 요청 카드를 띄워 드릴게요\.$/);
    assert.doesNotMatch(text, /링크/);
  });

  await rule("4) 이번 부탁이 이미 만든 문서를 가리키면 · 표에 없는 문서면 예전 길 그대로 / 예전 같은 종류 문서만 있으면 새로 만들 목록(14차 23)", async () => {
    const has = await run({ said: "모음함에 있는 근로계약서로 알바생 서명 받게 해 주세요", own: true, doc: true });
    assert.notEqual(has.out.status, "needs_details");
    assert.equal(has.text, "", "목록 없음");
    // 2026-12-10 점검 14차 23: 예전(다른 대화)에 만든 계약서가 맨 위에 있다고 이름만 묻고 그 빈 문서에 서명 카드를 냈다 — 가리키지 않았으면 이번 조건으로 새로 만들 목록 전부를 한 번에
    const older = await run({ own: true, doc: true });
    assert.equal(older.out.status, "needs_details");
    assert.equal(older.text, asks.documentAskText(asks.documentKind(SAID)!, "link", "renew"));
    const other = await run({ said: "임대차 계약서 서명 받게 해 주세요", own: true, doc: false });
    assert.notEqual(other.out.status, "needs_details");
    assert.match(String(other.out.error ?? ""), /signer name|make the document/, "예전 오류 길");
  });

  await rule("5) 도구 설명 — 문서가 없으면 이 도구부터(두 갈래) · 자체 서명 링크 길은 서명할 사람 이름 없이도 부를 수 있다", () => {
    for (const [name, description] of [["업체", REQUEST_SIGNATURE_TOOL.description], ["자체 링크", OWN_SIGN_SHAPE.description]] as const) assert.match(description, /not in 모음함 yet[\s\S]*call this tool straight away/, `${name} 설명`);
    // 업체 길(스위치 꺼짐)의 입력 모양은 예전 그대로(받을 곳 필수 — scripts/sign-link.test.ts 9 가 잠근다). 자체 링크 길은 문서만 필수(이름은 run 이 이 대화에서 말했는지 따진다)
    assert.deepEqual([...OWN_SIGN_SHAPE.input_schema.required], ["document"], "자체 링크: 필수는 문서뿐");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-doc-asks: all rules passed");
}
void main();
