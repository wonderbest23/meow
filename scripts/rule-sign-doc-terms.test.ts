import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙 — 서명 카드는 늘 서명할 그 문서를 같은 차례에 볼 수 있게(문서 카드) 나오고, 손님이 새 조건을 주면 서명할 문서는 그 조건을 담는다. 한 차례에 묻는 것 하나.
 * 2026-12-10 손님 대화 점검 14차 23(운영 rev 215c3eec):
 *   1차례 "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요" → "먼저 계약서에 넣을 기본 내용을 여쭤볼게요." + 이름만 물음
 *     (까닭: 모음함 맨 위에 다른 대화에서 만든 같은 종류 계약서가 있어 '문서 있음'으로 보고 AI 차례로 넘겼다 — lib/integrations/document-asks.ts)
 *   2차례 이름 · 시급 · 요일 · 시간 · 시작일 → 문서 카드 없이 서명 카드(문서 '근로계약서 김민지' — 예전 빈 계약서) + "카드에서 서명 링크 만들기를 눌러 주세요." + "이대로 서명 링크를 만들까요?"
 *     (까닭: AI 가 make_document 없이 request_signature(latest)를 불렀고, 도구는 맨 위 문서가 이번 조건을 담았는지 보지 않았다)
 * 칸(실제 AI 0 · 진짜 엔진 runTalkTurn + 가짜 AI + 진짜 결과물 저장소 · 자체 서명 링크):
 *   {모음함에 예전 같은 종류 문서(빈 조건) 있음 · 없음} × {2차례 조건을 줌 · 안 줌} × {2차례 AI 가 request_signature 바로 부름 · make_document 먼저}
 *   1) 1차례 — 표의 묻는 것 전부를 한 번에(AI 0번) · '기본 내용을 여쭤볼게요' 뒤 하나만 묻지 않는다 · 예전 문서가 있으면 새로 만든다는 첫 줄
 *   2) 서명 카드가 있는 차례에는 늘 그 문서의 문서 카드(같은 문서 번호)
 *   3) 조건을 준 차례 — 서명할 문서(서명 표의 문서 번호)는 그 조건(이름 · 시급 · 시간 · 날짜)을 모두 담는다 · 예전 빈 문서가 아니다
 *   4) 서명 카드가 있는 차례의 글 — '카드에서 … 눌러 주세요' · '… 만들까요?' 문장이 없다(묻는 것은 카드의 질문 하나)
 *   6) 손님이 약속(4대 보험 · 특약) 이야기를 했으면 코드가 그 약속을 빼고 계약서를 쓰지 않는다 — AI 에게 한 번 돌려보내 읽게 하고, 그래도 넘기지 않으면 적지 않았다고 손님에게 말한다(2026-12-27)
 *   5) 조건 판별 — '기한은 3일로 해 주세요' 같은 서명 설정 말은 조건이 아니다 · 14차 23 2차례 글의 조건
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const T1 = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";
const T2_REAL = "이름은 김민지이고, 시급 11,000원에 월·수·금 오후 2시부터 6시까지 일해요. 12월 15일부터 시작해요.";
// 16차 23: 서명 카드는 법이 적으라고 한 칸을 모두 받은 차례에만(scripts/rule-sign-doc-ready.test.ts) — 조건을 준 차례는 그 칸을 모두 준다 · 대표자 이름은 이름 칸 모양('박사장'은 이름이 아니다)
const T2 = `${T2_REAL} 가게는 가나카페, 대표는 박서연, 주소는 서울 마포구 합정동 1번지예요. 하는 일은 서빙이에요. 월급날은 매달 10일, 계좌이체로 줘요. 쉬는 시간 없음. 주휴일은 일요일. 끝나는 날은 정하지 않았어요.`;
const TERMS = ["김민지", "11000원", "2시", "6시", "12월", "15일"];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const asks = await import("../lib/integrations/document-asks");
  const follow = await import("../lib/integrations/sign-follow");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Spec = import("../lib/artifacts/types").DocSpec;
  const kind = asks.DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
  const CARD_ASK = new RegExp(follow.SIGN_NEEDS.cardAsk);

  /** 부탁 글을 그대로 담는 작성자(가짜 AI) — 손님이 준 조건이 문서에 들어간다. 사업장 칸은 부탁 글에 있으면 채운다 */
  const author = { async miniapp() { return null; }, async document(ask: { title: string; brief: string }): Promise<Spec> {
    const has = (word: string) => ask.brief.includes(word);
    return { title: ask.title, sections: [{ title: "근로 조건", blocks: [{ type: "paragraph", text: ask.brief }, { type: "table", columns: ["항목", "내용"], rows: [["상호", has("가나카페") ? "가나카페" : "확인 필요"], ["대표자 성명", has("박사장") ? "박사장" : "확인 필요"], ["사업장 주소", has("합정동") ? "서울 마포구 합정동 1번지" : "확인 필요"]] }] }] } as Spec;
  } };
  const OLDER: Spec = { title: "아르바이트 근로계약서 (김민지)", sections: [{ title: "근로 조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["근로자", "김민지"], ["시급", "확인 필요"], ["근무", "확인 필요"], ["시작일", "확인 필요"]] }] }] } as Spec;

  type Card = { kind?: string; mode?: string; artifactId?: string; question?: string; ticket?: string };
  type Step = { text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> };
  const step = (calls: Step["calls"] = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });

  async function world(older: boolean) {
    let n = 0;
    const store = new MemoryArtifactStore(() => new Date(Date.UTC(2026, 11, 10, 3, 0, n)), () => `00000000-0000-4000-8000-${String(++n).padStart(12, "0")}`);
    if (older) await store.create("o".repeat(64), { kind: "document", title: OLDER.title, planId: null, format: "docx", content: { kind: "document", format: "docx", spec: OLDER }, note: "예전 대화" });
    const tickets: Array<{ artifactId: string; title: string }> = [];
    const integrations = {
      ownSign: true, canText: false, texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x",
      document: async (ref: string) => { const rows = (await store.list("o".repeat(64))).filter((row) => row.kind === "document"); const row = ref === "latest" ? rows[0] : rows.find((item) => item.id === ref); return row ? { artifactId: row.id, version: row.version, title: row.title } : null; },
      signTicket: async (spec: { artifactId: string; title: string }) => { tickets.push(spec); return `ticket-${tickets.length}`; },
    };
    const turn = async (message: string, history: Array<{ role: "user" | "assistant"; text: string }>, script: Step[]) => {
      const events: Array<{ type: string; text?: string; card?: Card }> = [];
      const said = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
      const context = { ownerHash: "o".repeat(64), planId: null, said, history, store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: never) => events.push(event),
        artifacts: { store, author, image: null }, integrations } as unknown as Ctx;
      let at = 0, calls = 0;
      const model = async (request: { onText: (text: string) => void }) => { calls += 1; const next = script[at++] ?? {}; if (next.text) request.onText(next.text); return step(next.calls); };
      const before = tickets.length;
      await runTalkTurn({ message, history, state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 5 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      const cards = events.filter((event) => event.type === "card").map((event) => event.card!);
      return { final, calls, signCards: cards.filter((card) => card.kind === "outbound" && card.mode === "sign"), docCards: cards.filter((card) => card.kind === "artifact"), tickets: tickets.slice(before) };
    };
    return { store, turn };
  }
  const specOf = async (store: InstanceType<typeof MemoryArtifactStore>, id: string) => { const version = await store.version("o".repeat(64), id); return version?.content.kind === "document" ? version.content.spec : null; };
  /** 2차례 AI 대본 — 14차 23 그대로(바로 request_signature) · 또는 make_document 먼저 */
  const RUSH = "김민지 님 이름과 시급 11,000원, 월·수·금 오후 2시~6시, 12월 15일 시작 내용으로 서명 요청을 준비할게요. 카드에서 서명 링크 만들기를 눌러 주세요.\n\n이대로 서명 링크를 만들까요?";
  const scripts: Record<string, Step[]> = {
    rush: [{ text: RUSH, calls: [{ id: "s1", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }] }, { text: "이대로 서명 링크를 만들까요?" }],
    make: [{ text: "계약서를 만들고 서명 링크를 준비할게요.", calls: [{ id: "m1", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: `근로계약서 — ${T2}` } }] }, { text: "카드에서 서명 링크 만들기를 눌러 주세요." }],
  };

  let cells = 0;
  await rule("1) 1차례 — 표의 묻는 것 전부를 한 번에(AI 0번) · 예전 같은 종류 문서가 있으면 새로 만든다는 첫 줄", async () => {
    for (const older of [true, false]) {
      const { turn } = await world(older);
      const one = await turn(T1, [], [{ text: "알바생 근로계약서를 서명받을 수 있게 준비할게요. 먼저 계약서에 넣을 기본 내용을 여쭤볼게요.\n\n서명하실 알바생의 이름이 필요해요. 이름을 알려 주세요." }]);
      assert.equal(one.calls, 0, `예전 문서 ${older}: AI 를 불렀다`);
      assert.equal(one.final, asks.documentAskText(kind, "link", older ? "renew" : "missing"), one.final);
      for (const [index, ask] of kind.asks.entries()) assert.ok(one.final.includes(`${index + 1}. ${ask}`), `목록 ${ask}`);
      assert.doesNotMatch(one.final, /여쭤볼게요[\s\S]*이름을 알려 주세요/, "기본 내용을 묻겠다고 하고 하나만 묻지 않는다");
      assert.equal(one.signCards.length, 0);
    }
    // 묻는 것은 계약서가 서명할 수 있게 되는 데 필요한 것 모두 — 사업장 칸(상호 · 대표자 · 주소)도 같은 목록에(나중에 빈 칸으로 다시 묻지 않게)
    assert.ok(kind.asks.some((ask) => /가게 이름/.test(ask) && /대표자/.test(ask) && /주소/.test(ask)), JSON.stringify(kind.asks));
    const table = JSON.parse(read("data/talk/document-asks.json")) as { ask?: { missing?: string; renew?: string; next?: Record<string, string> } };
    assert.ok(table.ask?.missing && table.ask.renew && table.ask.next?.link && table.ask.next.service, "고정 목록 글은 표 한 곳(ask)");
  });

  await rule("2 · 3 · 4) {예전 문서 있음 · 없음} × {조건 줌 · 안 줌} × {AI 가 바로 서명 · 문서 먼저} — 서명 카드 곁엔 늘 그 문서 카드 · 조건을 준 차례의 서명 문서는 조건을 담는다 · 묻는 것은 카드 하나", async () => {
    for (const older of [true, false]) for (const terms of [true, false]) for (const way of ["rush", "make"] as const) {
      const label = `예전 ${older ? "있음" : "없음"} × 조건 ${terms ? "줌" : "안 줌"} × ${way}`;
      const { store, turn } = await world(older);
      const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link", older ? "renew" : "missing") }];
      const message = terms ? T2 : "이름은 김민지예요. 나머지는 나중에 정할게요.";
      const two = await turn(message, history, scripts[way]!);
      cells++;
      // 2) 서명 카드 곁엔 늘 그 문서 카드(같은 문서 번호)
      for (const ticket of two.tickets) assert.ok(two.docCards.some((card) => card.artifactId === ticket.artifactId), `${label}: 서명할 문서 ${ticket.title} 의 문서 카드가 같은 차례에 없다 (${JSON.stringify(two.docCards)})`);
      assert.equal(two.signCards.length, two.tickets.length, `${label}: 서명 카드 = 서명 표`);
      // 3) 조건을 준 차례 — 서명 문서는 그 조건을 모두 담는다(예전 빈 문서가 아니다)
      if (terms) {
        assert.equal(two.signCards.length, 1, `${label}: 서명 카드 하나 — ${two.final}`);
        const spec = await specOf(store, two.tickets[0]!.artifactId);
        assert.ok(follow.carriesTerms(spec, TERMS), `${label}: 서명할 문서에 이번 조건이 없다 — ${follow.documentText(spec).slice(0, 120)}`);
        assert.notEqual(spec?.title, OLDER.title, `${label}: 예전 빈 문서에 서명`);
      }
      // 4) 서명 카드가 있는 차례 — 글은 카드를 가리켜 묻지 않는다(묻는 것은 카드의 질문 하나)
      if (two.signCards.length) {
        for (const sentence of two.final.split(/(?<=[.!?])\s+/)) assert.ok(!CARD_ASK.test(sentence), `${label}: 카드와 겹치는 문장 '${sentence}' — ${two.final}`);
        assert.ok(!/눌러 주세요/.test(two.final) && !/만들까요\?/.test(two.final), `${label}: ${two.final}`);
        assert.equal(two.signCards[0]!.question, "이대로 서명 링크를 만들까요?", "묻는 것은 카드의 질문 하나");
      }
    }
    assert.equal(cells, 8);
  });

  await rule("6) 약속(4대 보험 · 특약)을 말한 서명 부탁 — 서명할 문서에 그 약속이 있거나, 적지 않았다고 말한다 · 옛 약속에 서명 카드가 나가지 않는다", async () => {
    const PROMISES = "4대보험은 가입 안 해요. 특약은 식대 지급. 주말만요", message = `${T2} ${PROMISES}`;
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } };
    const fields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "식대 지급(주말만)", said: ["특약은 식대 지급.", "주말만요"] } };
    const make = (more: Record<string, unknown> = {}) => ({ id: "m", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", ...more } });
    const has = async (store: InstanceType<typeof MemoryArtifactStore>, id: string) => follow.documentText(await specOf(store, id)).match(/(?:4대 보험|그 밖의 약속): [^\n]*?(?= (?:그 밖의 약속|서명)|$)/g) ?? [];
    for (const older of [true, false]) {
      // AI 가 문서 없이 서명부터 불렀다 — 한 번 돌려보내고, AI 가 읽어 넘기면 그 약속이 든 문서에 서명
      const a = await world(older), one = await a.turn(message, history, [{ calls: [sign] }, { calls: [make({ fields })] }, {}]);
      assert.equal(one.tickets.length, 1, `예전 ${older}: 서명 카드 하나 — ${one.final}`);
      const text = follow.documentText(await specOf(a.store, one.tickets[0]!.artifactId));
      assert.ok(text.includes("4대 보험: 가입하지 않음") && text.includes("그 밖의 약속: 식대 지급(주말만)"), text);
      assert.ok(one.final.includes("- 4대 보험: 가입하지 않음\n- 그 밖의 약속: 식대 지급(주말만)\n다르면 말해 주세요."), one.final);
      // 돌려보냈는데도 서명만 다시 불렀다 — 맴돌지 않고 문서를 만들되, 적지 않았다고 말한다
      const b = await world(older), two = await b.turn(message, history, [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]);
      assert.equal(two.tickets.length, 1, two.final);
      assert.deepEqual(await has(b.store, two.tickets[0]!.artifactId), []);
      assert.ok(two.final.includes("4대 보험은 아직 적지 않았어요") && two.final.includes("그 밖의 약속은 아직 적지 않았어요"), two.final);
      // 약속을 빼고 make_document 를 불렀다
      const c = await world(older), three = await c.turn(message, history, [{ calls: [make()] }, {}]);
      assert.ok(three.final.includes("4대 보험은 아직 적지 않았어요"), three.final);
    }
    // 이미 만든 계약서의 약속을 바꾸며 다시 서명을 부탁했다 — 옛 약속이 든 문서에 바로 서명 카드를 내지 않는다
    const d = await world(false);
    await d.turn(message, history, [{ calls: [make({ fields })] }, {}]);
    const later: typeof history = [...history, { role: "user", text: message }, { role: "assistant", text: "계약서를 만들었어요." }];
    const id = (await d.store.list("o".repeat(64)))[0]!.id;
    const four = await d.turn("아 4대보험 가입하는 걸로 바꿔서 서명 받아 주세요", later, [{ calls: [sign] }, { calls: [make({ artifact_id: id, fields: { insurance: { value: "가입", said: ["아 4대보험 가입하는 걸로 바꿔서 서명 받아 주세요"] } } })] }, {}]);
    assert.equal(four.tickets.length, 1, four.final);
    const last = follow.documentText(await specOf(d.store, four.tickets[0]!.artifactId));
    assert.ok(/4대 보험: 가입(?!하지)/.test(last) && last.includes("식대 지급(주말만)"), last);
    // 서명 부탁보다 먼저 한 약속 이야기도 새 계약서에서 사라지지 않는다
    const f = await world(false), early: typeof history = [{ role: "user", text: PROMISES }, { role: "assistant", text: "네, 알겠어요." }, ...history];
    const six = await f.turn(T2, early, [{ calls: [sign] }, { calls: [make({ fields })] }, {}]);
    assert.ok(six.final.includes("- 4대 보험: 가입하지 않음"), six.final);
    /*
     * 2026-12-27 독립 대조: 이미 만든 계약서의 약속을 바꾸며 서명을 부탁했는데 AI 가 바로 넘기지 못한 네 길에서, 옛 약속 그대로 서명 카드가 말없이 나갔다('서명할 문서예요.' 한 줄).
     * 규칙: 이번 말이 약속을 말했는데 AI 가 그 뜻을 읽어 그 문서와 맞추지 않았으면 서명 카드를 잡고 지금 적힌 약속을 보여 준다. 앞서 말한 약속이면 카드 곁에 적힌 약속이 함께 보인다
     */
    const CHANGE = "아 4대보험 가입하는 걸로 바꿔서 서명 받아 주세요", again = { ...sign, id: "s2" };
    const wrong = { insurance: { value: "가입", said: ["4대보험 가입으로 넣어 달라고 하셨어요"] } };
    const made = async (first: Record<string, unknown>) => { const w = await world(false); await w.turn(message, history, [{ calls: [make({ fields: first })] }, {}]); return { ...w, id: (await w.store.list("o".repeat(64)))[0]!.id }; };
    const stuck: Array<[string, (id: string) => Step[]]> = [
      ["서명만 다시", () => [{ calls: [sign] }, { calls: [again] }, {}]],
      ["약속 칸 없이 고치기", (at) => [{ calls: [sign] }, { calls: [make({ artifact_id: at })] }, { calls: [again] }, {}]],
      ["근거가 틀린 약속", (at) => [{ calls: [sign] }, { calls: [make({ artifact_id: at, fields: wrong })] }, { calls: [again] }, {}]],
    ];
    for (const [name, script] of stuck) for (const first of [fields, { extra: fields.extra }]) {
      const w = await made(first), out = await w.turn(CHANGE, later, script(w.id)), old = "insurance" in first;
      if (out.tickets.length) { const text = follow.documentText(await specOf(w.store, out.tickets[0]!.artifactId)); assert.ok(!text.includes("가입하지 않음"), `${name}: 옛 약속에 서명 카드 — ${out.final}`); }
      assert.equal(out.docCards.length > 0, true, `${name}: 문서 카드`);
      assert.ok(old ? /4대 보험(?:: 가입하지 않음|은 아직 적지 않았어요)/.test(out.final) : out.final.includes("4대 보험은 아직 적지 않았어요"), `${name}: 지금 적힌 것을 보여 준다 — ${out.final}`);
      assert.equal(out.final.split("4대 보험").length - 1, 1, `${name}: 한 번만 — ${out.final}`);
    }
    // 잡힌 다음 말 '이대로 서명 받아 줘' — 적힌 약속을 보고 한 말이라 서명 카드가 나간다(적힌 약속도 곁에)
    const g = await made(fields), held = await g.turn(CHANGE, later, [{ calls: [sign] }, { calls: [again] }, {}]);
    assert.equal(held.tickets.length, 0); assert.ok(held.final.includes("이대로 서명 받아 줘"), held.final);
    const go = await g.turn("이대로 서명 받아 줘", [...later, { role: "user", text: CHANGE }, { role: "assistant", text: held.final }], [{ calls: [sign] }, {}]);
    assert.equal(go.tickets.length, 1, go.final); assert.ok(go.final.includes("- 4대 보험: 가입하지 않음"), go.final);
    // 앞 차례에 말했는데 AI 가 '네'라고만 했다 — 한 번 돌려보내 읽게 하고, 그래도 서명이면 적힌 약속이 카드 곁에 보인다
    const h = await made(fields), quiet = await h.turn("서명 받아 주세요", [...later, { role: "user", text: "4대보험은 가입하는 걸로 할게요" }, { role: "assistant", text: "네, 알겠어요." }], [{ calls: [sign] }, { calls: [again] }, {}]);
    assert.equal(quiet.calls, 2, "한 번 돌려보낸다"); assert.equal(quiet.tickets.length, 1); assert.ok(quiet.final.includes("- 4대 보험: 가입하지 않음"), quiet.final);
    // 그대로 두라는 말 — AI 가 같은 값으로 넘기면 고친 것이 없어도 맞춘 것이다
    const KEEP = "4대보험은 가입 안 하는 그대로 서명 받아 주세요", k = await made(fields);
    const kept = await k.turn(KEEP, later, [{ calls: [sign] }, { calls: [make({ artifact_id: k.id, fields: { insurance: { value: "가입하지 않음", said: [KEEP] } } })] }, { calls: [again] }, {}]);
    assert.equal(kept.tickets.length, 1, kept.final); assert.ok(kept.final.includes("- 4대 보험: 가입하지 않음"), kept.final);
    // 약속 이야기가 없는 서명 부탁은 전과 같다(돌려보내지 않는다)
    const e = await world(false), five = await e.turn(T2, history, [{ calls: [sign] }, {}]);
    assert.equal(five.tickets.length, 1); assert.ok(!/적지 않았어요|적었어요/.test(five.final), five.final);
  });

  await rule("6-2) 약속이 적힌 계약서는 손님이 어떤 낱말로 말했든 서명 앞에서 그 약속이 보인다 — 보이지 않은 채 서명 카드가 나가지 않는다", async () => {
    /*
     * 2026-12-27 독립 대조: 보여 주기 · 돌려보내기 · 서명 앞 문이 모두 손님 글의 낱말(특약 · 보험)로만 켜져, '교통비 빼고 서명 받아 주세요'에 교통비 약속이 남은 계약서로 서명 카드가 말없이 나갔다.
     * 규칙: 문을 켜는 것은 낱말이 아니라 문서다 — 약속이 적혀 있으면 서명 카드 곁에 늘 보이고, 이번 말에 다른 이야기가 있으면 AI 가 적힌 것과 한 번 견준다
     */
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }, again = { ...sign, id: "s2" };
    const make = (more: Record<string, unknown> = {}) => ({ id: "m", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", ...more } });
    const starts: Array<[string, Record<string, { value: string; said: string[] }>, string, string[]]> = [
      ["교통비도 월 5만원 지원해요.", { extra: { value: "교통비 월 5만원 지원", said: ["교통비도 월 5만원 지원해요."] } }, "- 그 밖의 약속: 교통비 월 5만원 지원", ["교통비 빼고 서명 받아 주세요", "그건 없던 걸로 하고 서명 받아 주세요", "시급은 12,000원으로 바꿔서 서명 받아 주세요"]],
      ["그리고 밥값도 매일 주기로 했어요.", { extra: { value: "밥값 매일 지급", said: ["그리고 밥값도 매일 주기로 했어요."] } }, "- 그 밖의 약속: 밥값 매일 지급", ["아 밥값은 빼고 서명 받아 주세요"]],
      ["고용이랑 산재만 들어 줄 거예요.", { insurance: { value: "고용 · 산재만", said: ["고용이랑 산재만 들어 줄 거예요."] } }, "- 4대 보험: 고용 · 산재만", ["아 그냥 다 들어 주는 걸로 바꿔서 서명 받아 주세요"]],
    ];
    for (const [words, fields, row, asksAgain] of starts) for (const change of asksAgain) {
      const scripts: Array<[string, (id: string) => Step[]]> = [
        ["서명만", () => [{ calls: [sign] }, { calls: [again] }, {}]],
        ["시급만 고침", (at) => [{ calls: [make({ artifact_id: at, fields: { wage: "12,000원" } })] }, { calls: [again] }, {}]],
        ["돌려보낸 뒤 말만", () => [{ calls: [sign] }, { text: "네, 바꿔서 서명 링크를 준비했어요." }]],
        ["돌려보낸 뒤 아무것도 안 함", () => [{ calls: [sign] }, {}]],
      ];
      for (const [name, script] of scripts) {
        const w = await world(false), message = `${T2} ${words}`;
        const first = await w.turn(message, history, [{ calls: [make({ fields })] }, {}]); assert.ok(first.final.includes(row), first.final);
        const id = (await w.store.list("o".repeat(64)))[0]!.id, later: typeof history = [...history, { role: "user", text: message }, { role: "assistant", text: first.final }];
        const out = await w.turn(change, later, script(id)), where = `${change} · ${name} — ${out.final}`;
        assert.ok(out.final.includes(row), `적힌 약속이 보인다: ${where}`);
        assert.equal(out.final.split(row).length - 1, 1, `한 번만: ${where}`);
        assert.ok(!out.final.includes("준비했어요"), `하지 않은 일을 했다고 하지 않는다: ${where}`);
        for (const ticket of out.tickets) assert.ok(follow.documentText(await specOf(w.store, ticket.artifactId)).includes(row.slice(2)), `보인 약속이 서명할 문서의 것이다: ${where}`);
        assert.ok(!(out.tickets.length && /교통비|밥값/.test(change)), `그 약속을 짚어 말했는데 맞추지 않았으면 카드를 잡는다: ${where}`);
        // 그대로 서명받는 길은 늘 열려 있다
        const go = await w.turn("이대로 서명 받아 줘", [...later, { role: "user", text: change }, { role: "assistant", text: out.final }], [{ calls: [sign] }, {}]);
        assert.equal(go.tickets.length, 1, `이대로 서명: ${where}`); assert.ok(go.final.includes(row), go.final);
      }
      // AI 가 읽어 빼면 그대로 된다
      const w = await world(false), message = `${T2} ${words}`; await w.turn(message, history, [{ calls: [make({ fields })] }, {}]);
      const id = (await w.store.list("o".repeat(64)))[0]!.id, field = Object.keys(fields)[0]!;
      const read = await w.turn(change, [...history, { role: "user", text: message }, { role: "assistant", text: row }], [{ calls: [sign] }, { calls: [make({ artifact_id: id, fields: { [field]: { value: "", said: [change] } } })] }, {}]);
      assert.equal(read.tickets.length, 1, read.final); assert.ok(read.final.includes("뺐어요") && !read.final.includes(row), read.final);
    }
    // 가게 이름 · 날짜 · 시급에 든 글자는 약속 이야기가 아니다 — 돌려보내지도, 군말을 붙이지도 않는다
    for (const words of [T2.replace("가나카페", "가나보험카페"), T2.replace("12월 15일부터", "3.31까지 일해요. 12월 15일부터"), T2.replace("하는 일은 서빙", "하는 일은 카드 가입 권유")]) {
      const w = await world(false), out = await w.turn(words, history, [{ calls: [sign] }, {}]);
      assert.equal(out.tickets.length, 1, `${words} — ${out.final}`); assert.ok(!/적지 않았어요/.test(out.final), out.final);
    }
    // 근거를 찾지 못해 비운 약속은 '아직 안 적었다'가 아니라 비웠다고 말한다
    const c = await world(false), message = `${T2} 4대보험은 가입 안 해요.`;
    await c.turn(message, history, [{ calls: [make({ fields: { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] } } })] }, {}]);
    const id = (await c.store.list("o".repeat(64)))[0]!.id;
    const cleared = await c.turn("시급 12,000원으로 고쳐 주세요", [...history, { role: "user", text: message }, { role: "assistant", text: "만들었어요." }], [{ calls: [make({ artifact_id: id, fields: { wage: "12,000원", insurance: { value: "가입", said: ["가입하기로 하셨어요"] } } })] }, {}]);
    assert.ok(/가입하지 않음/.test(cleared.final) && /비웠어요/.test(cleared.final), cleared.final);
  });

  await rule("6-3) 약속이 든 계약서를 AI 가 새 문서로 다시 써도 앞의 약속이 말없이 사라지지 않는다 · 다른 사람 계약서의 약속을 가져오지 않는다", async () => {
    // 2026-12-27 독립 대조: '4대보험 가입하는 걸로 바꿔서'에 AI 가 artifact_id 없이 make_document 를 불러, 밥값 약속이 빠진 새 계약서로 서명 카드가 나갔다(빠졌다는 말 없음)
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }, again = { ...sign, id: "s2" };
    const make = (more: Record<string, unknown> = {}) => ({ id: "m", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", ...more } });
    const said = "4대보험은 가입 안 해요. 밥값은 매일 줘요.", fields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "밥값 매일 지급", said: ["밥값은 매일 줘요."] } };
    const CHANGE = "아 4대보험 가입하는 걸로 바꿔서 서명 받아 주세요", read = { insurance: { value: "가입", said: [CHANGE] } };
    for (const script of [[{ calls: [make({ fields: read })] }, {}], [{ calls: [sign] }, { calls: [make({ fields: read })] }, {}]] as Step[][]) {
      const w = await world(false); await w.turn(`${T2} ${said}`, history, [{ calls: [make({ fields })] }, {}]);
      const out = await w.turn(CHANGE, [...history, { role: "user", text: `${T2} ${said}` }, { role: "assistant", text: "만들었어요." }], script);
      assert.equal(out.tickets.length, 1, out.final);
      const text = follow.documentText(await specOf(w.store, out.tickets[0]!.artifactId));
      assert.ok(/4대 보험: 가입(?!하지)/.test(text) && text.includes("밥값 매일 지급"), text);
      assert.ok(out.final.includes("- 4대 보험: 가입\n- 그 밖의 약속: 밥값 매일 지급"), out.final);
      assert.equal((await w.store.list("o".repeat(64))).length, 1, "같은 사람 계약서는 새 판으로");
    }
    // 다른 사람의 새 계약서 — 앞 사람의 약속은 들어가지도, 그 사람 계약서로 서명 카드가 나가지도 않는다
    const other = T2.replace("김민지", "이수진");
    for (const script of [[{ calls: [sign] }, { calls: [again] }, {}], [{ calls: [sign] }, {}], [{ calls: [make({ title: "이수진 근로계약서" })] }, {}]] as Step[][]) {
      const w = await world(false); await w.turn(`${T2} ${said}`, history, [{ calls: [make({ fields })] }, {}]);
      const minji = (await w.store.list("o".repeat(64)))[0]!.id, past: typeof history = [...history, { role: "user", text: `${T2} ${said}` }, { role: "assistant", text: "만들었어요." }];
      const out = await w.turn(other, past, script);
      assert.ok(!out.final.includes("밥값 매일 지급"), out.final);
      for (const ticket of out.tickets) assert.notEqual(ticket.artifactId, minji, out.final);
      const next = await w.turn("이대로 서명 받아 줘", [...past, { role: "user", text: other }, { role: "assistant", text: out.final }], [{ calls: [sign] }, { calls: [again] }, {}]);
      for (const ticket of next.tickets) assert.notEqual(ticket.artifactId, minji, `앞 사람 계약서로 서명 카드 — ${next.final}`);
      if (!out.tickets.length) assert.equal(next.tickets.length, 1, next.final);
    }
  });
  await rule("6-4) 약속 이야기가 아닌 말은 보통 흐름을 바꾸지 않는다 · 돌려보낸 뒤 AI 가 아무것도 안 해도 다음 말에 서명까지 간다", async () => {
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }, again = { ...sign, id: "s2" };
    const job = (words: string) => T2.replace("하는 일은 서빙", `하는 일은 ${words}`);
    const plain = [job("보험 상담"), job("보험 영업"), job("보험 가입 상담"), job("숙소 청소"), job("숙소 관리"), job("유니폼 판매"), job("신규 가입 접수"), job("회원 가입 안내"), T2.replace("가나카페", "한빛보험")];
    for (const words of plain) {
      const w = await world(false), out = await w.turn(words, history, [{ calls: [sign] }, {}]);
      assert.equal(out.tickets.length, 1, `${words} — ${out.final}`); assert.ok(!/적지 않았어요/.test(out.final), `${words} — ${out.final}`);
    }
    // 앞서 다른 보험을 물은 대화
    const asked: typeof history = [{ role: "user", text: "가게 화재보험은 꼭 가입해야 하나요?" }, { role: "assistant", text: "의무는 업종에 따라 달라요." }, ...history];
    const w = await world(false), out = await w.turn(T2, asked, [{ calls: [sign] }, {}]);
    assert.equal(out.tickets.length, 1, out.final); assert.ok(!/적지 않았어요/.test(out.final), out.final);
    // 진짜 약속 이야기 — 돌려보냈는데 AI 가 아무것도 안 했다: 나가는 길을 알려 주고, 다음 말에는 AI 가 서명만 불러도 계약서와 카드가 나간다
    const x = await world(false), message = `${T2} 4대보험은 가입 안 해요.`, first = await x.turn(message, history, [{ calls: [sign] }, {}]);
    assert.ok(first.final.includes("4대 보험은 아직 적지 않았어요") && first.final.includes("이대로 서명 받아 줘"), first.final);
    for (const next of ["서명 받아 주세요", "이대로 서명 받아 줘"]) {
      const y = await world(false); await y.turn(message, history, [{ calls: [sign] }, {}]);
      const go = await y.turn(next, [...history, { role: "user", text: message }, { role: "assistant", text: first.final }], [{ calls: [sign] }, {}]);
      assert.equal(go.tickets.length, 1, `${next} — ${go.final}`); assert.equal(go.docCards.length > 0, true, go.final);
      // 한 번 알린 '아직 적지 않았어요'를 카드마다 되풀이하지 않는다
      const later = await y.turn("기한은 3일로 해 주세요", [...history, { role: "user", text: message }, { role: "assistant", text: first.final }, { role: "user", text: next }, { role: "assistant", text: go.final }], [{ calls: [{ ...sign, input: { ...sign.input, days: 3 } }] }, {}]);
      assert.equal(later.tickets.length, 1, later.final); assert.ok(!/적지 않았어요/.test(later.final), later.final);
    }
  });
  await rule("6-5) 바뀐 것이 없다는 답을 받은 AI 가 '바꿔서 준비했어요'라고 써도 그 글은 나가지 않는다 · 근거가 틀린 약속이면 서명 카드를 잡는다", async () => {
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } }, again = { ...sign, id: "s2" };
    const make = (more: Record<string, unknown> = {}) => ({ id: "m", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", ...more } });
    const message = `${T2} 4대보험은 가입 안 해요.`, fields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] } }, CHANGE = "4대보험 가입으로 바꾸고 시급도 12,000원으로 올려서 서명 받아 주세요";
    const start = async () => { const w = await world(false); await w.turn(message, history, [{ calls: [make({ fields })] }, {}]); return { ...w, id: (await w.store.list("o".repeat(64)))[0]!.id }; };
    const past: typeof history = [...history, { role: "user", text: message }, { role: "assistant", text: "만들었어요." }];
    const a = await start(), lied = await a.turn("4대보험 가입으로 바꿔서 서명 받아 주세요", past, [{ calls: [sign] }, { calls: [make({ artifact_id: a.id })] }, { text: "네, 가입으로 바꿔서 서명 링크를 준비했어요." }]);
    assert.equal(lied.tickets.length, 0); assert.ok(!lied.final.includes("준비했어요") && lied.final.includes("- 4대 보험: 가입하지 않음") && lied.final.includes("이대로 서명 받아 줘"), lied.final);
    assert.equal(lied.final.split("4대 보험").length - 1, 1, lied.final);
    const b = await start(), wrong = await b.turn(CHANGE, past, [{ calls: [make({ artifact_id: b.id, fields: { wage: "12,000원", insurance: { value: "가입", said: ["가입하기로 하셨어요"] } } })] }, { calls: [again] }, {}]);
    assert.equal(wrong.tickets.length, 0, wrong.final); assert.ok(/비웠어요/.test(wrong.final), wrong.final);
  });

  await rule("5) 조건 판별 — 14차 23 2차례 글의 조건 · 서명 설정 말('기한은 3일로')은 조건이 아니다 · 서명 흐름 밖이면 없음", () => {
    const history = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    assert.deepEqual(follow.signTerms({ said: [T1, T2_REAL], history }), ["김민지", "11000원", "2시", "6시", "12월", "15일"]);
    // 앞 AI 차례가 AI 가 쓴 질문이어도 숫자 조건이 둘 이상이면 조건(운영 14차 23 은 AI 가 이름만 물었다)
    assert.deepEqual(follow.signTerms({ said: [T1, T2_REAL], history: [{ role: "user", text: T1 }, { role: "assistant", text: "서명하실 알바생의 이름이 필요해요. 이름을 알려 주세요." }] }).length, 6);
    assert.deepEqual(follow.signTerms({ said: [T1, T2_REAL, "기한은 3일로 해 주세요"], history: [{ role: "assistant", text: "카드를 확인해 주세요." }] }), [], "서명 설정 말");
    assert.deepEqual(follow.signTerms({ said: ["오늘 매출 120,000원이고 손님 30명이었어요"], history: [] }), [], "서명 흐름 밖");
    assert.equal(follow.carriesTerms(OLDER, ["김민지", "11000원"]), false, "예전 빈 문서는 시급을 담지 않는다");
    assert.equal(follow.carriesTerms({ title: "t", sections: [{ title: "s", blocks: [{ type: "paragraph", text: "시급 11,000원 · 오후 2시~6시 · 2026년 12월 15일" }] }] } as never, ["11000원", "2시", "6시", "12월", "15일"]), true, "쉼표 · 빈칸 · 가운뎃점은 견주지 않는다");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-doc-terms: all rules passed");
}
void main();
