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

/** 옛 값과 새 값을 함께 말한 글 · 코드가 읽어야 할 칸과 값(칸이 비면 읽지 못해도 된다 — 적힌 값을 바꾸라는 말인 것만 안다) */
const SWAPS: Array<[string, string, string]> = [
  ["시급 11,000원에서 12,000원으로 올려요.", "wage", "12,000원"], ["시급을 11,000원 말고 12,000원으로 해 주세요.", "wage", "12,000원"], ["시급은 12,000원으로 해 주세요. 지금은 11,000원이잖아요.", "wage", "12,000원"], ["시급 11000원이 아니라 12000원이에요.", "wage", "12000원"],
  ["주휴일이 일요일이 아니라 토요일이에요.", "weekly_holiday", "토요일"], ["월급날은 매달 10일 말고 25일로 해 주세요.", "pay_day", "매달 25일"], ["월급날을 10일에서 25일로 바꿔 주세요.", "pay_day", "25일"], ["하는 일은 서빙 말고 주방 보조예요.", "job", "주방 보조"], ["쉬는 시간은 없음 말고 30분으로 해 주세요.", "break_time", "30분"],
  ["가게 이름은 가나카페가 아니라 다라카페예요.", "shop_name", "다라카페"], ["대표자는 박서연이 아니라 박서현이에요.", "owner_name", "박서현"], ["시작일은 12월 15일이 아니라 12월 20일이에요.", "start_date", "12월 20일"],
  ["월·수·금 말고 화·목으로 바꿔 주세요.", "", ""], ["일하는 요일은 월·수·금이 아니라 화·목이에요.", "", ""], ["오후 6시 말고 7시까지로 바꿔 주세요.", "", ""], ["12월 15일 말고 20일부터 시작해요.", "", ""],
];

async function main() {
  const asks_fields = await import("../lib/integrations/document-fields");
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
    if (!/근로|아르바이트/.test(ask.title)) return { title: ask.title, sections: [{ title: "내용", blocks: [{ type: "paragraph", text: ask.brief }] }] };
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
    const turn = async (message: string, history: Array<{ role: "user" | "assistant"; text: string }>, script: Step[], today = "2026-12-10T03:00:00Z") => {
      const events: Array<{ type: string; text?: string; card?: Card }> = [];
      const said = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
      const context = { ownerHash: "o".repeat(64), planId: null, said, history, store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date(today), emit: (event: never) => events.push(event),
        artifacts: { store, author, image: null }, integrations } as unknown as Ctx;
      let at = 0, calls = 0;
      const seen: string[] = [];
      const model = async (request: { onText: (text: string) => void; messages?: unknown[] }) => { calls += 1; seen.push(JSON.stringify(request.messages?.at(-1) ?? "")); const next = script[at++] ?? {}; if (next.text) request.onText(next.text); return step(next.calls); };
      const before = tickets.length;
      await runTalkTurn({ message, history, state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 5 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      const cards = events.filter((event) => event.type === "card").map((event) => event.card!);
      return { final, calls, seen: seen.slice(1).join("\n"), signCards: cards.filter((card) => card.kind === "outbound" && card.mode === "sign"), docCards: cards.filter((card) => card.kind === "artifact"), tickets: tickets.slice(before) };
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
      // 돌려보냈는데도 서명만 다시 불렀다 — 맴돌지 않고 문서를 만들되, 적지 않았다고 먼저 보여 준다. 말한 약속이 빠진 계약서로 서명 카드가 같은 차례에 나가지 않는다(2026-12-28)
      const b = await world(older), two = await b.turn(message, history, [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]);
      assert.equal(two.tickets.length, 0, two.final); assert.ok(two.final.includes("이대로 서명 받아 줘"), two.final);
      const past: typeof history = [...history, { role: "user", text: message }, { role: "assistant", text: two.final }], go = await b.turn("이대로 서명 받아 줘", past, [{ calls: [sign] }, {}]);
      assert.equal(go.tickets.length, 1, go.final); assert.ok(!go.final.includes("적지 않았어요"), go.final);
      assert.deepEqual(await has(b.store, go.tickets[0]!.artifactId), []);
      assert.ok(two.final.includes("4대 보험은 아직 적지 않았어요") && two.final.includes("그 밖의 약속은 아직 적지 않았어요"), two.final);
      // 약속을 빼고 make_document 를 불렀다
      const c = await world(older), three = await c.turn(message, history, [{ calls: [make()] }, {}]);
      assert.ok(three.final.includes("4대 보험은 아직 적지 않았어요"), three.final); assert.equal(three.tickets.length, 0, three.final);
      // 값에 손님이 하지 않은 말을 붙여 넘겼다(코드가 받지 않는다) — 약속이 빠진 채 카드가 나가지 않는다. 앞 차례에 한 말이어도 같다
      for (const [words, before] of [[message, history], [T2, [...history.slice(0, 0), { role: "user" as const, text: `${T1} ${PROMISES}` }, history[1]!]]] as const) {
        const f = await world(older), bad = { insurance: { value: "가입하지 않음(프리랜서 계약으로 처리)", said: ["4대보험은 가입 안 해요."] }, extra: fields.extra }, out = await f.turn(words, [...before], [{ calls: [make({ fields: bad })] }, {}]);
        assert.equal(out.tickets.length, 0, out.final); assert.ok(out.final.includes("4대 보험은 아직 적지 않았어요") && out.final.includes("- 그 밖의 약속: 식대 지급(주말만)") && out.final.includes("이대로 서명 받아 줘"), out.final);
      }
      // 손님이 꺼내지 않은 약속을 AI 가 지어냈다 — 적지 않고, 보통 손님의 카드는 그대로 나간다
      const g = await world(older), plain = await g.turn(T2, history, [{ calls: [make({ fields: { insurance: { value: "가입하지 않음", said: ["쉬는 시간 없음."] } } })] }, {}]);
      assert.equal(plain.tickets.length, 1, plain.final); assert.deepEqual(await has(g.store, plain.tickets[0]!.artifactId), []);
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

  await rule("6-6) 두 사람의 계약서 — 약속은 누구 것인지와 함께 보이고, 고치는 것 · 서명하는 것은 손님이 말한 사람의 계약서뿐이다", async () => {
    // 2026-12-28 독립 대조: ① 한 차례에 둘을 만들면 앞 사람 약속이 안 보인 채 서명 카드 ② '김민지 계약서는 … 바꿔서'에 맨 위(이수진) 문서 번호를 알려 줌 ③ 제목이 김민지인데 이수진 계약서의 약속을 덮어씀
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const S2 = T2.replace("김민지", "이수진").replace("11,000원", "10,900원"), KIM = "4대보험은 가입 안 해요. 밥값은 매일 줘요.", LEE = "교통비 월 3만원 줘요.";
    const call = (name: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title: `${name} 근로계약서`, format: "docx", request: "근로계약서", ...more } });
    const sign = (name: string, id = "s", document = "latest") => ({ id, name: "request_signature", input: { document, signer_name: name } });
    const kimFields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "밥값 매일 지급", said: ["밥값은 매일 줘요."] } }, leeFields = { extra: { value: "교통비 월 3만원 지급", said: [LEE] } };
    const two = async (lee = true) => {
      const w = await world(false), kimSaid = `${T2} ${KIM}`, leeSaid = lee ? `${S2} ${LEE}` : S2;
      const one = await w.turn(kimSaid, history, [{ calls: [call("김민지", { fields: kimFields })] }, {}]);
      const h1: typeof history = [...history, { role: "user", text: kimSaid }, { role: "assistant", text: one.final }];
      const next = await w.turn(leeSaid, h1, [{ calls: [call("이수진", lee ? { fields: leeFields } : {})] }, {}]);
      const rows = await w.store.list("o".repeat(64)), at = (name: string) => rows.find((row) => row.title.includes(name))!.id;
      assert.equal(rows.length, 2, JSON.stringify(rows.map((row) => row.title)));
      const text = async (name: string) => follow.documentText(await specOf(w.store, at(name)));
      return { ...w, kim: at("김민지"), lee: at("이수진"), text, past: [...h1, { role: "user", text: leeSaid }, { role: "assistant", text: next.final }] as typeof history };
    };
    // ① 한 차례에 둘
    const w = await world(false), both = `김민지는 4대보험 가입하고 교통비 월 5만원 줘요. 이수진은 4대보험 가입 안 해요. 두 사람 다 ${T2.replace("이름은 김민지이고, ", "")}`;
    const full = { wage: "11,000원", job: "서빙" };
    const pair = await w.turn(both, history, [{ calls: [
      call("김민지", { fields: { ...full, worker_name: "김민지", insurance: { value: "가입", said: ["김민지는 4대보험 가입하고 교통비 월 5만원 줘요."] }, extra: { value: "교통비 월 5만원 지급", said: ["김민지는 4대보험 가입하고 교통비 월 5만원 줘요."] } } }, "m1"),
      call("이수진", { fields: { ...full, worker_name: "이수진", insurance: { value: "가입하지 않음", said: ["이수진은 4대보험 가입 안 해요."] } } }, "m2")] }, {}]);
    assert.equal(pair.tickets.length, 2, pair.final);
    const [kimPart, leePart] = [pair.final.slice(pair.final.indexOf("(김민지)"), pair.final.indexOf("(이수진)")), pair.final.slice(pair.final.indexOf("(이수진)"))];
    assert.ok(kimPart.includes("- 4대 보험: 가입\n") && kimPart.includes("- 그 밖의 약속: 교통비 월 5만원 지급"), pair.final);
    assert.ok(leePart.includes("- 4대 보험: 가입하지 않음") && !leePart.includes("교통비 월"), pair.final);
    // ② 이름을 댄 말은 그 사람 계약서로 — AI 가 맨 위 문서 · 다른 이름을 넘겨도
    for (const words of ["김민지 계약서는 4대보험 가입으로 바꿔서 서명 받아 주세요", "민지 계약서 보험 가입으로 고쳐서 서명 받아 줘", "김민지 씨 계약서 4대보험 가입으로 바꿔서 서명 받아 주세요"]) for (const signer of ["김민지", "이수진"]) {
      const d = await two(false), lee = await d.text("이수진");
      const out = await d.turn(words, d.past, [{ calls: [sign(signer)] }, { calls: [call("김민지", { artifact_id: d.kim, fields: { insurance: { value: "가입", said: [words] } } })] }, {}]);
      assert.ok(out.seen.includes(d.kim) && !out.seen.includes(d.lee), `${words} · ${signer}: AI 에게 알려 준 번호 — ${out.seen.slice(0, 600)}`);
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [d.kim], out.final);
      const text = await d.text("김민지");
      assert.ok(/4대 보험: 가입(?!하지)/.test(text) && text.includes("밥값 매일 지급") && text.includes("11,000원") && !text.includes("10,900원"), text);
      assert.equal(await d.text("이수진"), lee, "말하지 않은 사람의 계약서는 그대로");
    }
    // ③ 번호 없이 이름만 붙여 다시 쓴 것 · 서명 말 없는 고침
    for (const [words, extra, has, gone] of [["김민지 밥값은 빼 주세요", "", "", "밥값"], ["김민지 교통비도 월 5만원 주기로 했어요. 넣어 주세요", "밥값 매일 지급 · 교통비 월 5만원 지급", "교통비 월 5만원 지급", ""]] as const) {
      const d = await two(), lee = await d.text("이수진");
      const out = await d.turn(words, d.past, [{ calls: [call("김민지", { fields: { extra: { value: extra, said: extra ? ["밥값은 매일 줘요.", words] : [words] } } })] }, {}]);
      const text = await d.text("김민지");
      assert.ok((!has || text.includes(has)) && (!gone || !text.includes(gone)) && text.includes("4대 보험: 가입하지 않음") && text.includes("11,000원"), `${words} — ${text}`);
      assert.equal(await d.text("이수진"), lee, "말하지 않은 사람의 계약서는 그대로");
      for (const ticket of out.tickets) assert.equal(ticket.artifactId, d.kim, out.final);
    }
    // 이름 없이 이어 하는 말은 방금 이야기한 사람의 것
    const e = await two(), out = await e.turn("서명 받아 주세요", e.past, [{ calls: [sign("이수진")] }, {}]);
    assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [e.lee], out.final); assert.ok(out.final.includes("교통비 월 3만원 지급") && !out.final.includes("밥값"), out.final);
    // 서명 부탁을 처음 한 말이 멀어진 뒤에도(서명 흐름의 말은 최근 넷까지) 이름을 댄 사람의 것
    const far = await two(false), talk = ["고마워요", "내일 날씨 어때요?", "네"].flatMap((line) => [{ role: "user" as const, text: line }, { role: "assistant" as const, text: "네." }]);
    for (const words of ["김민지 계약서 이대로 서명 받아 줘", "김민지 씨도 이대로 서명 받아 줘"]) { const late = await far.turn(words, [...far.past, ...talk], [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(late.tickets.map((ticket) => ticket.artifactId), [far.kim], `${words} — ${late.final}`); }
    const lateWage = await far.turn("이수진 시급은 12,000원으로 바꿔서 서명 받아 줘", [...far.past, ...talk], [{ calls: [sign("이수진")] }, {}]); assert.equal(lateWage.tickets.length, 0, lateWage.final); assert.ok(lateWage.final.includes("- 시급: 10,900원"), lateWage.final);
    const nobody = await far.turn("박지훈 씨 계약서 서명 받아 줘", [...far.past, ...talk], [{ calls: [sign("박지훈")] }, {}]); assert.equal(nobody.tickets.length, 0, `계약서가 없는 사람 — ${nobody.final}`);
    // 한 말에 두 사람의 조건 — 코드는 누구 값인지 고르지 않는다. AI 가 서명만 부르면 둘 다 읽게 하고, 고친 사람의 값만 바뀐다
    const mixed = "김민지는 시급 11,500원, 이수진은 시급 11,000원으로 바꿔서 둘 다 서명 받아 주세요", wage = (d: { kim: string; lee: string }, name: "kim" | "lee", value: string) => call(name === "kim" ? "김민지" : "이수진", { artifact_id: d[name], fields: { wage: value } }, name);
    for (const lee of [true, false]) {
      const only = await two(lee), stop = await only.turn(mixed, only.past, [{ calls: [sign("김민지", "a"), sign("이수진", "b")] }, {}]);
      assert.equal(stop.tickets.length, 0, stop.final); assert.ok(stop.final.includes("- 시급: 11,000원") && stop.final.includes("- 시급: 10,900원") && stop.final.includes("‘김민지 계약서 이대로") && stop.final.includes("‘이수진 계약서 이대로"), stop.final);
      assert.ok(stop.final.includes("\n\n근로계약서 (이수진)\n"), `두 계약서 글은 문단으로 나뉜다 — ${stop.final}`);
      assert.equal((await only.store.list("o".repeat(64))).length, 2, "코드가 새 계약서를 쓰지 않는다");
      const d = await two(lee), done = await d.turn(mixed, d.past, [{ calls: [sign("김민지", "a"), sign("이수진", "b")] }, { calls: [wage(d, "kim", "11,500원"), wage(d, "lee", "11,000원")] }, {}]);
      assert.deepEqual(done.tickets.map((ticket) => ticket.artifactId).sort(), [d.kim, d.lee].sort(), done.final);
      assert.ok((await d.text("김민지")).includes("11,500원") && (await d.text("이수진")).includes("11,000원") && !(await d.text("이수진")).includes("11,500원"));
    }
    // 새 사람까지 한 말에 — AI 가 서명만 부르면 남의 시급으로 계약서를 쓰지 않는다
    const n = await two(false), joined = await n.turn("이수진은 시급 11,000원, 박지훈 씨는 시급 12,000원으로 계약서 서명 받아 주세요", n.past, [{ calls: [sign("박지훈", "a")] }, { calls: [sign("박지훈", "b")] }, {}]);
    assert.equal(joined.tickets.length, 0, joined.final); assert.ok(joined.seen.includes("박지훈") && !joined.seen.includes(n.lee), joined.seen.slice(0, 700));
    for (const row of await n.store.list("o".repeat(64))) if (row.title.includes("박지훈")) { const text = follow.documentText(await specOf(n.store, row.id)); assert.ok(!text.includes("11,000원") && !text.includes("10,900원"), text); }
    const m = await two(), partly = await m.turn("김민지는 시급 11,500원, 이수진은 월급날을 매달 25일로 바꿔 주세요", m.past, [{ calls: [wage(m, "kim", "11,500원")] }, {}]);
    assert.ok((await m.text("김민지")).includes("매달 10일") && !(await m.text("김민지")).includes("25일"), `이수진의 월급날이 김민지 계약서에 — ${partly.final}`);
    // 이름이 아닌 앞말('평일에는 근무' · '조카가 일해요')로 사람이 바뀌거나 이름 칸이 바뀌지 않는다
    for (const words of ["평일에는 근무 안 해요. 서명 받아 주세요", "토요일이 근무일이에요. 서명 받아 주세요", "조카가 일하는 거예요. 서명 받아 주세요"]) {
      const d = await two(), out = await d.turn(words, d.past, [{ calls: [sign("이수진")] }, { calls: [sign("이수진", "s2")] }, {}]);
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [d.lee], `${words} — ${out.final}`); assert.ok((await d.text("이수진")).includes("근로계약서 (이수진)"), words);
    }
    // 이름을 바로잡는 말은 다른 사람 이야기가 아니다
    const f = await world(false); await f.turn(`${T2} ${KIM}`, history, [{ calls: [call("김민지", { fields: kimFields })] }, {}]);
    const only = (await f.store.list("o".repeat(64)))[0]!.id;
    await f.turn("이름은 김민주예요. 고쳐 주세요", [...history, { role: "user", text: `${T2} ${KIM}` }, { role: "assistant", text: "만들었어요." }], [{ calls: [call("김민주", { artifact_id: only, fields: { worker_name: "김민주" } })] }, {}]);
    const fixed = follow.documentText(await specOf(f.store, only)); assert.ok(fixed.includes("김민주") && !fixed.includes("김민지") && fixed.includes("밥값 매일 지급"), fixed);
  });

  await rule("6-7) 고쳐 달라는 말과 서명 부탁을 함께 하면 옛 조건으로 서명 카드가 나가지 않는다 · 고쳐 달라는 말은 값에 섞이지 않는다", async () => {
    const { givenFields } = await import("../lib/integrations/document-fields");
    for (const [line, id, value] of [["대표 이름은 박서준으로 바꿔서 서명 받아 주세요", "owner_name", "박서준"], ["주휴일을 월요일로 바꿔 주세요", "weekly_holiday", "월요일"], ["가게 이름을 나라카페로 바꿔 줘", "shop_name", "나라카페"], ["하는 일은 주방 보조로 바꿔 줘", "job", "주방 보조"], ["주소가 서울 마포구 합정동 2번지로 바뀌었어요", "shop_address", "서울 마포구 합정동 2번지"], ["시급 12,000원으로 올려서 서명 받아 주세요", "wage", "12,000원"], ["김민지 시급을 12,000원으로 올려 주세요", "wage", "12,000원"], ["하는 일은 자전거 수리예요", "job", "자전거 수리"], ["가게는 민지네커피 맞아요", "shop_name", "민지네커피"]] as const) assert.equal(givenFields(kind, [line])[id], value, line);
    const history: Array<{ role: "user" | "assistant"; text: string }> = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const make = (more: Record<string, unknown> = {}) => ({ id: "m", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", ...more } }), sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } };
    for (const [words, was, now, field] of [["시급은 12,000원으로 바꿔서 서명 받아 주세요", "11,000원", "12,000원", "wage"], ["대표 이름은 박서준으로 바꿔서 서명 받아 주세요", "박서연", "박서준", "owner_name"]] as const) {
      const w = await world(false); await w.turn(T2, history, [{ calls: [make()] }, {}]);
      const past: typeof history = [...history, { role: "user", text: T2 }, { role: "assistant", text: "서명할 문서예요." }], id = (await w.store.list("o".repeat(64)))[0]!.id;
      // AI 가 돌려받고도 도구 없이 끝내면 — 카드 없이 지금 적힌 값
      const idle = await w.turn(words, past, [{ calls: [sign] }, { text: "바꿔서 서명 링크를 준비했어요." }]);
      assert.equal(idle.tickets.length, 0, idle.final); assert.ok(idle.final.includes(was) && !idle.final.includes("준비했어요"), idle.final);
      // 돌려받고 고치면 그 값으로
      const fixed = await w.turn(words, past, [{ calls: [sign] }, { calls: [make({ artifact_id: id, fields: { [field]: now } })] }, {}]);
      assert.equal(fixed.tickets.length, 1, fixed.final); const text = follow.documentText(await specOf(w.store, fixed.tickets[0]!.artifactId)); assert.ok(text.includes(now) && !text.includes(was), text);
    }
    // 읽고도 서명을 다시 부르면 — 카드 곁에 지금 적힌 값이 보인다
    const w = await world(false); await w.turn(T2, history, [{ calls: [make()] }, {}]);
    const again = await w.turn("시급은 12,000원으로 바꿔서 서명 받아 주세요", [...history, { role: "user", text: T2 }, { role: "assistant", text: "서명할 문서예요." }], [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]);
    assert.ok(again.final.includes("- 시급: 11,000원"), again.final);
  });

  await rule("6-8) 계약서에 지금 적힌 이름 · 값이 기준이다 — 이름을 바로잡은 뒤 옛 이름으로, 다른 문서를 서명받을 때 근로계약서로, 고친 값이 옛 값으로 돌아가지 않는다", async () => {
    // 2026-12-28 독립 대조: 직원이 한 명뿐인데 '김민지가 아니라 김민주예요'로 고친 다음 '서명 받아 주세요'에 옛 이름 계약서가 새로 생겨 그것으로 서명 카드가 나갔다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const history: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }], owner = "o".repeat(64);
    const KIM = "4대보험은 가입 안 해요. 밥값은 매일 줘요.", kimFields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "밥값 매일 지급", said: ["밥값은 매일 줘요."] } };
    const call = (title: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title, ...more } });
    const sign = (name?: string, id = "s", document = "latest") => ({ id, name: "request_signature", input: { document, ...(name ? { signer_name: name } : {}) } });
    /** 여러 차례를 잇는다 — 앞 차례의 말과 답이 다음 차례의 기록이 된다 */
    const talk = async (start: Past = history) => { const w = await world(false); let past = start; return { ...w, async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async text(id: string) { return follow.documentText(await specOf(w.store, id)); } }; };
    const one = async (promise: boolean, start?: Past) => { const w = await talk(start); await w.say(promise ? `${T2} ${KIM}` : T2, [{ calls: [call("김민지 근로계약서", promise ? { fields: kimFields } : {})] }, {}]); return { ...w, id: (await w.rows())[0]!.id }; };
    // ① 이름을 바로잡거나 사람을 바꾼 뒤 — 옛 이름은 그 계약서의 옛 이름일 뿐이다
    for (const promise of [false, true]) for (const [words, name] of [["이름이 틀렸어요. 김민지가 아니라 김민주예요", "김민주"], ["김민지 아니고 김민주예요. 이름 고쳐 주세요", "김민주"], ["알바생 이름은 김민주예요. 김민지는 오타였어요", "김민주"], ["김민지 말고 이수진으로 바꿔 주세요", "이수진"]] as const)
      for (const [ask, signer] of [["서명 받아 주세요", name], ["이대로 서명 받아 줘", name], ["서명 받아 주세요", undefined], ["서명 받아 주세요", "김민지"]] as const) for (const start of [history, [{ role: "user", text: "근로계약서 만들어 주세요" }, { role: "assistant", text: "조건을 알려 주세요." }] as Past]) {
        const w = await one(promise, start), at = `${words} → ${ask}(${signer})${promise ? " · 약속" : ""}`;
        await w.say(words, [{ calls: [call(`${name} 근로계약서`, { artifact_id: w.id, fields: { worker_name: name } })] }, {}]);
        const out = await w.say(ask, [{ calls: [sign(signer)] }, { calls: [sign(signer, "s2")] }, {}]);
        assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [w.id], `${at} — ${out.final}`);
        assert.equal((await w.rows()).length, 1, `${at}: 계약서가 하나 더 생겼다`);
        const text = await w.text(w.id); assert.ok(text.includes(name) && !text.includes("김민지") && text.includes("11,000원"), `${at} — ${text}`);
        assert.ok(promise ? out.final.includes("밥값 매일 지급") : !out.final.includes("적지 않았어요"), `${at} — ${out.final}`);
      }
    // ② 근로계약서가 아닌 문서의 서명 부탁은 그 문서로
    for (const promise of [false, true]) for (const [title, ask, make] of [["인테리어 견적서", "방금 만든 견적서 서명 받아 주세요. 받는 분은 최영수예요", "인테리어 견적서 하나 만들어 주세요. 총 300만원이에요"], ["상가 임대차 계약서", "이 계약서 최영수 씨한테 서명 받아 주세요", "임대차 계약서도 하나 만들어 주세요. 보증금 1000만원 월세 80만원이에요"]] as const) {
      const w = await one(promise); await w.say(make, [{ calls: [call(title)] }, {}]);
      const out = await w.say(ask, [{ calls: [sign("최영수")] }, { calls: [sign("최영수", "s2")] }, {}]);
      assert.deepEqual(out.tickets.map((ticket) => ticket.title), [title], out.final); assert.equal((await w.rows()).length, 2);
    }
    // ③ AI 가 읽어 고친 값은 코드가 앞말에서 읽은 값으로 돌아가지 않는다
    for (const [words, field, value, kept] of [["아 시급 잘못 말했어요. 12,000원이에요", "wage", "12,000원", "12,000원"], ["시급도 12,000원으로 해 주세요", "wage", "12,000원", "12,000원"], ["시급을 만이천원으로 할게요", "wage", "12,000원", "12,000원"], ["월급날도 15일로 해 주세요", "pay_day", "매달 15일", "매월 15일"]] as const) {
      const w = await one(false); await w.say(words, [{ calls: [call("김민지 근로계약서", { artifact_id: w.id, fields: { [field]: value } })] }, {}]);
      assert.ok((await w.text(w.id)).includes(kept), `${words} — ${await w.text(w.id)}`);
      await w.say("주휴일은 토요일로 바꿔 주세요", [{ calls: [call("김민지 근로계약서", { artifact_id: w.id, fields: { weekly_holiday: "토요일" } })] }, {}]);
      const text = await w.text(w.id); assert.ok(text.includes(kept) && text.includes("토요일"), `${words} 뒤 다른 칸을 고치니 옛 값 — ${text}`);
      const out = await w.say("서명 받아 주세요", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [w.id], out.final); assert.ok((await w.text(w.id)).includes(kept), "서명 부탁에 옛 값으로 다시 썼다");
    }
    // ④ 이름을 아직 모르는 새 사람 — 앞 사람의 계약서를 덮지 않는다. 이름이 오면 그 계약서에 적는다
    for (const nameless of [true, false]) {
      const w = await one(true), kim = await w.text(w.id), HIRE = "한 명 더 뽑았어요. 시급 10,500원에 화·목 오전 9시부터 12시까지 일해요. 1월 4일부터예요. 근로계약서 만들어 주세요", fields = { wage: "10,500원" };
      const out = await w.say(HIRE, [{ calls: [call("근로계약서", { fields })] }, ...(nameless ? [{ calls: [call("근로계약서", { fields, artifact_id: "new" }, "m2")] }] : []), {}]);
      assert.equal(await w.text(w.id), kim, `앞 사람의 계약서가 바뀌었다 — ${out.final}`);
      for (const ticket of out.tickets) assert.notEqual(ticket.artifactId, w.id, out.final);
      if (!nameless) continue;
      const added = (await w.rows()).find((row) => row.id !== w.id)!; assert.ok(added && (await w.text(added.id)).includes("10,500원") && !(await w.text(added.id)).includes("김민지"), await w.text(added.id));
      await w.say("이름은 박지훈이에요", [{ calls: [sign("박지훈")] }, {}]);
      const park = (await w.rows()).find((row) => row.title.includes("박지훈")); assert.ok(park, JSON.stringify((await w.rows()).map((row) => row.title)));
      const text = await w.text(park!.id); assert.ok(text.includes("10,500원") && !text.includes("11,000원"), text); assert.equal(await w.text(w.id), kim);
    }
    // ⑤ 둘 다 — 어떤 말로 해도 두 장, 약속 글은 저마다 제목과 함께
    for (const words of ["둘 다 서명 받아 주세요", "두 사람 다 서명 받아 주세요", "두 명 모두 서명 받아 줘", "전부 서명 받아 주세요", "민지랑 수진이 서명 받아 주세요", "민지하고 수진이 둘 다 서명 받아 주세요"]) {
      const w = await one(true); await w.say(T2.replace("김민지", "이수진").replace("11,000원", "10,900원"), [{ calls: [call("이수진 근로계약서")] }, {}]);
      const lee = (await w.rows()).find((row) => row.title.includes("이수진"))!.id;
      const out = await w.say(words, [{ calls: [sign("김민지", "a", w.id), sign("이수진", "b", lee)] }, {}]);
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId).sort(), [w.id, lee].sort(), `${words} — ${out.final}`);
      assert.ok(out.final.includes("근로계약서 (김민지)\n계약서에 이렇게 적혀 있어요.\n- 4대 보험: 가입하지 않음\n- 그 밖의 약속: 밥값 매일 지급"), `${words} — ${out.final}`);
    }
    { // 둘 다 약속이 있으면 — 사람마다 제목과 줄, 되풀이되는 말은 한 번
      const w = await one(true), LEE = "교통비 월 3만원 줘요."; await w.say(`${T2.replace("김민지", "이수진")} ${LEE}`, [{ calls: [call("이수진 근로계약서", { fields: { extra: { value: "교통비 월 3만원 지급", said: [LEE] } } })] }, {}]);
      const lee = (await w.rows()).find((row) => row.title.includes("이수진"))!.id, out = await w.say("둘 다 서명 받아 주세요", [{ calls: [sign("김민지", "a", w.id), sign("이수진", "b", lee)] }, {}]);
      assert.equal(out.tickets.length, 2, out.final); assert.ok(out.final.endsWith("근로계약서 (김민지)\n- 4대 보험: 가입하지 않음\n- 그 밖의 약속: 밥값 매일 지급\n\n근로계약서 (이수진)\n- 그 밖의 약속: 교통비 월 3만원 지급\n\n다르면 말해 주세요."), out.final);
    }
    // ⑦ 성을 빼고 불러도, 이름 뒤에 어떤 말이 붙어도 그 사람이다 — '민지한테만 서명 받아 주세요'가 맨 위의 이수진 계약서로 갔다
    for (const [words, signers] of [["민지한테만 서명 받아 주세요", ["김민지", undefined]], ["민지부터 서명 받을게요", ["김민지", undefined]], ["민지계약서 서명 받아 주세요", ["김민지", undefined]], ["민지 먼저 서명 받아 주세요", ["김민지", "민지"]], ["민지거만 서명 받아 줘", ["김민지", undefined]], ["수진이 말고 민지한테만 서명 받아 주세요", ["김민지"]], ["이수진은 나중에요. 민지만 서명 받아 주세요", ["김민지"]], ["민지님께 서명 링크 보내 주세요", ["김민지", undefined]]] as const) for (const signer of signers) {
      const w = await one(true); await w.say(T2.replace("김민지", "이수진").replace("11,000원", "10,900원"), [{ calls: [call("이수진 근로계약서")] }, {}]);
      const out = await w.say(words, [{ calls: [sign(signer)] }, { calls: [sign(signer, "s2")] }, {}]);
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [w.id], `${words}(${signer}) — ${JSON.stringify(out.tickets.map((ticket) => ticket.title))} ${out.final}`);
      assert.equal((await w.rows()).length, 2, words);
    }
    for (const promise of [false, true]) for (const said of [{ worker_name: "민지" }, {}]) for (const byId of [true, false]) {
      const w = await one(promise); await w.say("민지 씨 시급은 11,500원으로 올려 주세요", [{ calls: [call("민지 근로계약서", { ...(byId ? { artifact_id: w.id } : {}), fields: { ...said, wage: "11,500원" } })] }, {}]);
      const rows = await w.rows(), top = await w.text(rows[0]!.id), at = `${JSON.stringify(said)} 번호 ${byId} 약속 ${promise}`;
      assert.ok(rows.every((row) => row.title === "근로계약서 (김민지)"), `${at}: 성이 사라졌다 — ${JSON.stringify(rows.map((row) => row.title))}`); assert.ok(top.includes("근로자 성명 김민지") || /근로자 성명\s*김민지/.test(top), `${at} — ${top}`); assert.ok(top.includes("11,500원"), `${at} — ${top}`);
    }
    { // 일하는 말로도 쓰는 이름('수정')은 '씨 · 님'이 붙었을 때만 사람이다
      const w = await talk(); await w.say(T2.replace("김민지", "이수정"), [{ calls: [call("이수정 근로계약서")] }, {}]); await w.say(T2, [{ calls: [call("김민지 근로계약서")] }, {}]);
      const kim = (await w.rows()).find((row) => row.title.includes("김민지"))!.id, out = await w.say("수정할 건 없어요. 이대로 서명 받아 주세요", [{ calls: [sign()] }, {}]);
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [kim], out.final);
    }
    // ⑥ AI 가 다른 사람의 번호를 짚었으면 — 누구 계약서인지 답에 보인다
    const w = await one(false); await w.say(T2.replace("김민지", "이수진"), [{ calls: [call("이수진 근로계약서")] }, {}]);
    const lee = (await w.rows()).find((row) => row.title.includes("이수진"))!.id, SAY = "4대보험은 가입으로 해 주세요";
    const out = await w.say(SAY, [{ calls: [call("근로계약서", { artifact_id: lee, fields: { insurance: { value: "가입", said: [SAY] } } })] }, {}]);
    assert.ok(out.final.includes("근로계약서 (이수진)\n") && out.final.includes("- 4대 보험: 가입"), out.final);
  });

  await rule("6-9) 어느 계약서인지 확실하지 않으면 AI 에게 한 번 묻고, 그래도 모르면 아무것도 쓰지 않고 손님께 묻는다", async () => {
    // 2026-12-28 독립 대조: 이름을 바로잡는 말에 AI 가 문서 번호를 빠뜨리자 약속이 빠진 새 계약서가 생기고 같은 차례에 서명 카드가 나갔다 · 새 직원의 조건이 앞 직원 계약서를 덮었다 · 다른 사람 문장이 약속의 근거로 통과했다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const history: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }], owner = "o".repeat(64);
    const KIM = "4대보험은 가입 안 해요. 밥값은 매일 줘요.", kimFields = { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "밥값 매일 지급", said: ["밥값은 매일 줘요."] } };
    const call = (title: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title, ...more } });
    const sign = (name?: string, id = "s", document = "latest") => ({ id, name: "request_signature", input: { document, ...(name ? { signer_name: name } : {}) } });
    const one = async (promise: boolean) => { const w = await world(false); let past = history; const t = { ...w, async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async text(id: string) { return follow.documentText(await specOf(w.store, id)); }, id: "" };
      await t.say(promise ? `${T2} ${KIM}` : T2, [{ calls: [call("김민지 근로계약서", promise ? { fields: kimFields } : {})] }, {}]); t.id = (await t.rows())[0]!.id; return t; };
    // ① 이름 바로잡기 — 번호를 빠뜨리면 돌려보낸다. 그래도 모르면 쓰지 않고 묻고, 그 답대로 한다
    const renamed = (more: Record<string, unknown> = {}, id = "m") => call("김민주 근로계약서", { fields: { worker_name: "김민주" }, ...more }, id);
    for (const promise of [true, false]) for (const [words, first, second] of [
      ["아 이름이 김민지가 아니라 김민주예요", renamed(), renamed({}, "m2")], ["아 이름이 김민지가 아니라 김민주예요", call("김민지 근로계약서", { fields: { worker_name: "김민주" } }), renamed({}, "m2")], ["이름 잘못 썼어요. 김민주예요", renamed(), renamed({}, "m2")],
      ["이름을 김민주로 고쳐서 서명 받아 주세요", sign("김민주"), sign("김민주", "s2")], ["이름을 김민주로, 시급은 12,000원으로 고쳐서 서명 받아 주세요", sign("김민주"), sign("김민주", "s2")], ["이름을 김민주로 고쳐서 서명 받아 주세요", renamed(), sign("김민주", "s2")],
    ] as const) for (const [reply, keeps] of [["이름만 바꿔 주세요", true], ["새로 만들어 주세요", false]] as const) {
      const w = await one(promise), was = await w.text(w.id), at = `${words} · ${first.name} → ${second.name} · 약속 ${promise} · ${reply}`;
      const out = await w.say(words, [{ calls: [first] }, { calls: [second] }, {}]);
      assert.equal(out.tickets.length, 0, `${at} — 서명 카드가 나갔다: ${out.final}`); assert.equal((await w.rows()).length, 1, `${at} — 새 계약서가 생겼다`); assert.equal(await w.text(w.id), was, at);
      assert.ok(out.seen.includes(w.id) && /artifact_id \\+"new\\+"/.test(out.seen), `${at} — AI 에게 번호와 새로 쓰는 길을 알려 준다: ${out.seen.slice(0, 500)}`);
      assert.ok(out.final.includes("김민지 님 계약서에서 이름만 바꿀까요, 김민주 님 계약서를 새로 만들까요?"), `${at} — ${out.final}`);
      // 답을 들은 뒤 — AI 가 또 번호를 빠뜨려도 손님이 고른 대로
      if (!keeps) { // 답을 안 하고 서명만 부탁하면 — 바로잡지 않은 이름으로 서명 카드를 내지 않고 다시 묻는다
        const skip = await w.say("서명 받아 주세요", [{ calls: [sign("김민주")] }, { calls: [sign("김민주", "s2")] }, {}]); assert.equal(skip.tickets.length, 0, `${at} — ${skip.final}`); assert.ok(skip.final.includes("이름만 바꿀까요"), `${at} — ${skip.final}`); }
      const then = await w.say(reply, [{ calls: [renamed()] }, {}]), rows = await w.rows();
      assert.equal(rows.length, keeps ? 1 : 2, `${at} — ${then.final}`);
      if (keeps) { const text = await w.text(w.id); assert.ok(text.includes("김민주") && !text.includes("김민지") && text.includes("11,000원") && (!promise || text.includes("밥값 매일 지급")), `${at} — ${text}`); }
      else assert.equal(await w.text(w.id), was, `${at} — 앞 계약서가 바뀌었다`);
    }
    // 돌려받은 AI 가 번호를 넘기면 그 계약서의 새 판 · 약속 그대로
    for (const [words, first] of [["아 이름이 김민지가 아니라 김민주예요", renamed()], ["이름을 김민주로 고쳐서 서명 받아 주세요", sign("김민주")]] as const) {
      const w = await one(true), out = await w.say(words, [{ calls: [first] }, { calls: [renamed({ artifact_id: w.id }, "m2")] }, {}]), text = await w.text(w.id);
      assert.equal((await w.rows()).length, 1); assert.ok(text.includes("김민주") && text.includes("밥값 매일 지급") && text.includes("가입하지 않음"), `${words} — ${text}`); assert.ok(!out.final.includes("바꿀까요"), out.final);
      for (const ticket of out.tickets) assert.equal(ticket.artifactId, w.id);
    }
    // ② 이름 없이 말한 새 직원 — 누구의 이름을 넘기든 앞 직원 계약서의 적힌 값을 코드가 바꾸지 않는다
    const HIRE = "한 명 더 뽑았어요. 시급 10,500원에 화·목 오전 9시부터 1시까지 일해요. 서명 받아 주세요";
    for (const promise of [true, false]) for (const [label, script] of [["서명 · 이름 없이", [sign(undefined), sign(undefined, "s2")]], ["서명 · 앞 사람 이름", [sign("김민지"), sign("김민지", "s2")]], ["서명 · 번호까지", [sign("김민지", "s", "ID"), sign("김민지", "s2", "ID")]], ["문서 · 이름 없이", [call("근로계약서"), call("근로계약서", {}, "m2")]]] as const) {
      const w = await one(promise), was = await w.text(w.id), at = `${label} · 약속 ${promise}`, fill = (item: Step["calls"] extends Array<infer C> | undefined ? C : never) => ({ ...item, input: { ...item.input, ...(item.input.document === "ID" ? { document: w.id } : {}) } });
      const out = await w.say(HIRE, [...script.map((item) => ({ calls: [fill(item as never)] })), {}]);
      assert.equal(await w.text(w.id), was, `${at} — 앞 직원 계약서가 바뀌었다: ${out.final}`);
      if (out.tickets.length) { assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [w.id], out.final); assert.ok(out.final.includes("- 시급: 11,000원"), `${at} — 지금 적힌 시급이 안 보인다: ${out.final}`); }
      else if (label === "서명 · 앞 사람 이름" || label === "서명 · 번호까지") assert.ok(out.final.includes("- 시급: 11,000원") && out.final.includes("이대로 서명"), `${at} — ${out.final}`);
      else assert.ok(out.final.startsWith("김민지 님 계약서를 고칠까요, 새로 만들까요?"), `${at} — ${out.final}`);
      if (label === "문서 · 이름 없이") { assert.equal(out.tickets.length, 0, out.final); await w.say("새로 만들어 주세요", [{ calls: [call("근로계약서", { fields: { wage: "10,500원" } })] }, {}]); assert.equal((await w.rows()).length, 2, at); assert.equal(await w.text(w.id), was, at); }
    }
    // 답에 이름까지 말하면 — 앞말의 조건은 그 새 사람의 것이다. '새 사람이에요'도 답이다
    for (const reply of ["새로 만들어 주세요. 이름은 이수진이에요", "새 사람이에요. 이름은 이수진이에요"]) { const w = await one(true), was = await w.text(w.id); await w.say(HIRE, [{ calls: [call("근로계약서")] }, { calls: [call("근로계약서", {}, "m2")] }, {}]);
      await w.say(reply, [{ calls: [call("이수진 근로계약서", { fields: { worker_name: "이수진" } })] }, {}]); const lee = (await w.rows()).find((row) => row.title.includes("이수진")); assert.ok(lee, reply); const text = await w.text(lee!.id);
      assert.ok(text.includes("10,500원") && text.includes("화·목") && !text.includes("11,000원") && !text.includes("밥값"), `${reply} — ${text}`); assert.equal(await w.text(w.id), was); }
    // 같은 사람의 계약서를 번호 없이 이어 쓰면 그 문서의 새 판 — 같은 이름의 계약서가 둘이 되면 옛것에 서명받을 수 있다
    for (const promise of [true, false]) { const w = await one(promise), out = await w.say("김민지 시급은 11,500원으로 해 주세요", [{ calls: [call("김민지 근로계약서", { fields: { wage: "11,500원" } })] }, {}]), text = await w.text(w.id); assert.equal((await w.rows()).length, 1, out.final); assert.ok(text.includes("11,500원") && (!promise || text.includes("밥값 매일 지급")), text); }
    // ③ '시급'이라는 낱말 없이 말한 두 사람의 값 — 옛 값의 새 계약서를 쓰지 않는다. 지금 적힌 시급이 보인다
    const LEE_TERMS = T2.replace("김민지", "이수진").replace("11,000원", "10,900원");
    for (const promise of [true, false]) for (const twice of [true, false]) {
      const w = await one(promise); await w.say(LEE_TERMS, [{ calls: [call("이수진 근로계약서")] }, {}]); assert.equal((await w.rows()).length, 2, "조건을 다 준 새 직원은 묻지 않고 만든다");
      const lee = (await w.rows()).find((row) => row.title.includes("이수진"))!.id, was = [await w.text(w.id), await w.text(lee)], both = (tag: string) => ({ calls: [sign("김민지", `a${tag}`), sign("이수진", `b${tag}`)] });
      const out = await w.say("김민지는 11,500원, 이수진은 11,200원으로 바꿔서 둘 다 서명 받아 주세요", [both("1"), ...(twice ? [both("2")] : []), {}]);
      assert.equal((await w.rows()).length, 2, `옛 값의 계약서가 하나 더 생겼다 — ${out.final}`); assert.deepEqual([await w.text(w.id), await w.text(lee)], was);
      assert.ok(out.final.includes("- 시급: 11,000원") && out.final.includes("- 시급: 10,900원"), out.final); if (!twice) assert.equal(out.tickets.length, 0, out.final);
    }
    // ④ 다른 사람만 말한 문장은 이 사람 약속의 근거가 아니다 — 같은 조건이라고 말했으면 근거다
    { const w = await one(true); await w.say(LEE_TERMS, [{ calls: [call("이수진 근로계약서")] }, {}]); const lee = (await w.rows()).find((row) => row.title.includes("이수진"))!.id;
      const out = await w.say("이수진 계약서 서명 받아 주세요", [{ calls: [call("이수진 근로계약서", { artifact_id: lee, fields: kimFields })] }, {}]);
      assert.ok(!(await w.text(lee)).includes("밥값") && !(await w.text(lee)).includes("가입하지 않음"), `${await w.text(lee)} — ${out.final}`); }
    { const w = await one(true), SAME = "이수진 씨도 뽑았어요. 조건은 다 똑같아요. 계약서 만들어 주세요", fields = { worker_name: "이수진", wage: "11,000원", ...kimFields };
      await w.say(SAME, [{ calls: [call("이수진 근로계약서", { fields })] }, { calls: [call("이수진 근로계약서", { fields, artifact_id: "new" }, "m2")] }, {}]);
      const lee = (await w.rows()).find((row) => row.title.includes("이수진")); assert.ok(lee, JSON.stringify((await w.rows()).map((row) => row.title))); const text = await w.text(lee!.id);
      assert.ok(text.includes("11,000원") && text.includes("밥값 매일 지급") && !text.includes("김민지"), text); assert.ok((await w.text(w.id)).includes("김민지")); }
    // 새 사람의 조건을 앞 사람 말에서 말없이 가져오지 않는다 — 말하지 않은 것은 손님에게 묻는다
    { const w = await one(false), out = await w.say("박지훈 씨 근로계약서도 만들어 주세요", [{ calls: [call("박지훈 근로계약서", { fields: { worker_name: "박지훈" } })] }, { calls: [call("박지훈 근로계약서", { fields: { worker_name: "박지훈" }, artifact_id: "new" }, "m2")] }, {}]);
      const park = (await w.rows()).find((row) => row.title.includes("박지훈")); assert.ok(park, out.final); const text = await w.text(park!.id); assert.ok(!text.includes("11,000원") && text.includes("가나카페"), text); assert.equal(out.tickets.length, 0, out.final); assert.ok(out.final.includes("시급"), out.final); }
    // 손님이 말한 금액이 계약서와 다르면 서명 카드를 잡는다 — 그대로가 맞으면 '이대로'
    for (const [words, script] of [["시급 12,500원으로 올려서 서명 받아 주세요", [sign("김민지"), sign("김민지", "s2")]], ["12,500원으로 올려서 서명 받아 주세요", [sign("김민지"), sign("김민지", "s2")]]] as const) for (const promise of [true, false]) {
      const w = await one(promise), was = await w.text(w.id), out = await w.say(words, [...script.map((item) => ({ calls: [item] })), {}]);
      assert.equal(out.tickets.length, 0, `${words} — ${out.final}`); assert.ok(out.final.includes("- 시급: 11,000원") && out.final.includes("이대로 서명 받아 줘"), out.final); assert.equal(await w.text(w.id), was); assert.equal((await w.rows()).length, 1);
      const go = await w.say("이대로 서명 받아 줘", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(go.tickets.map((ticket) => ticket.artifactId), [w.id], go.final);
      const late = await w.say("서명은 3일 안에 받아 주세요", [{ calls: [sign("김민지")] }, { calls: [sign("김민지", "s2")] }, {}]); assert.deepEqual(late.tickets.map((ticket) => ticket.artifactId), [w.id], `기한 말은 조건이 아니다 — ${late.final}`);
    }
    // ⑤ 뺀 뒤 · 비운 뒤의 서명 부탁은 헛돌지 않는다 — 이미 알린 '뺐어요 · 비웠어요'를 다시 말하지 않고 바로 카드
    for (const said of [["네 밥값 빼 주세요"], ["밥값은 이제 안 줘요"]]) for (const ask of ["서명 받아 주세요", "이대로 서명 받아 줘"]) {
      const w = await one(true); const cut = await w.say("네 밥값 빼 주세요", [{ calls: [call("김민지 근로계약서", { artifact_id: w.id, fields: { extra: { value: "", said } } })] }, {}]); assert.ok(/뺐어요|비웠어요/.test(cut.final), cut.final);
      const out = await w.say(ask, [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [w.id], `${said} → ${ask} — ${out.final}`); assert.ok(!out.final.includes("적지 않았어요") && out.final.includes("- 4대 보험: 가입하지 않음"), out.final);
    }
    // ⑥ 새 약속을 적으며 앞의 약속이 빠졌으면 빠졌다고 말한다
    { const w = await one(true), MORE = "교통비도 월 5만원 주기로 했어요"; const edit = (value: string, said: string[]) => [{ calls: [call("김민지 근로계약서", { artifact_id: w.id, fields: { extra: { value, said } } })] }, {}];
      const lost = await w.say(MORE, edit("교통비 월 5만원 지급", [MORE])); assert.ok(lost.final.includes("- 뺀 약속: 밥값 매일 지급"), lost.final);
      const both = await w.say("아니요 밥값은 매일 주고 교통비도 월 5만원 줘요", edit("밥값 매일 지급 · 교통비 월 5만원 지급", ["아니요 밥값은 매일 주고 교통비도 월 5만원 줘요"])); assert.ok(!both.final.includes("뺀 약속") && both.final.includes("밥값 매일 지급 · 교통비 월 5만원 지급"), both.final); }
  });

  await rule("6-10) 서명할 문서는 손님이 말한 그 문서다 — 이 대화에서 만든 계약서를 없다고 하거나 조건을 다시 묻지 않고, 다른 종류의 문서에 카드를 내지 않는다", async () => {
    // 2026-12-28: 계약서를 만든 바로 뒤 '근로계약서 서명 받아 주세요'에 조건 여섯 가지를 다시 물었다. 견적서를 하나 더 만들면 '모음함에 근로계약서가 아직 없어서'라고 하거나 견적서에 서명 카드가 나갔다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const owner = "o".repeat(64), start: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const doc = (title: string, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title } }), sign = (name: string) => ({ id: "s", name: "request_signature", input: { document: "latest", ...(name ? { signer_name: name } : {}) } });
    const talk = async () => { const w = await world(false); let past = start; const t = { async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), forget() { past = []; } };
      await t.say(T2, [{ calls: [doc("김민지 근로계약서")] }, {}]); return t; };
    const pick = async (t: Awaited<ReturnType<typeof talk>>, word: string) => (await t.rows()).find((row) => row.title.includes(word))!.id;
    for (const quote of [false, true]) for (const signed of [false, true]) for (const words of ["근로계약서 서명 받아 주세요", "근로계약서 이대로 서명 받아 주세요", "김민지 근로계약서 서명 받아 주세요", "민지 계약서 서명 받아 주세요", "계약서 서명 받아 주세요", "아까 그 계약서 서명 링크 주세요"]) {
      if (signed && !quote) continue;
      const t = await talk(); if (quote) await t.say("아메리카노 30잔 단체 주문 견적서도 만들어 주세요", [{ calls: [doc("단체 주문 견적서")] }, { text: "만들었어요." }]);
      if (signed) { const out = await t.say("이 견적서에 박진우 님 서명 받아 주세요", [{ calls: [sign("박진우")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [await pick(t, "견적서")], out.final); }
      const out = await t.say(words, [{ calls: [sign("김민지")] }, {}]), at = `${words} · 견적서 ${quote} · 견적서 서명 ${signed}`;
      assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [await pick(t, "근로계약서")], `${at} — ${out.final.slice(0, 200)}`); assert.ok(!/아직 없어서|알려 주세요/.test(out.final), `${at} — ${out.final.slice(0, 200)}`);
    }
    // 견적서를 말했거나 아무 문서도 말하지 않았으면 방금 만든 견적서
    for (const words of ["견적서 서명 받아 주세요", "서명 받아 주세요"]) { const t = await talk(); await t.say("아메리카노 30잔 단체 주문 견적서도 만들어 주세요", [{ calls: [doc("단체 주문 견적서")] }, { text: "만들었어요." }]);
      const out = await t.say(words, [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [await pick(t, "견적서")], `${words} — ${out.final}`); }
    // 이 대화에서 만든 것이 있어도 새로 쓰겠다는 말이면 이번 것의 조건을 묻고, 이미 만든 것을 말하면 그 계약서다
    for (const words of ["다른 알바생이랑도 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요", "알바 한 명 더 뽑았어요. 근로계약서 서명 받아 주세요", "새 직원 근로계약서 만들어서 서명 받아 주세요"]) { const t = await talk(), out = await t.say(words, [{ calls: [sign("")] }, {}]); assert.equal(out.tickets.length, 0, `${words} — ${out.final}`); assert.ok(out.final.includes("1. 일할 분 이름"), `${words} — ${out.final}`); }
    for (const words of ["만들어 준 근로계약서 서명 받아 주세요", "작성한 근로계약서에 서명 받아 주세요"]) { const t = await talk(), out = await t.say(words, [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [await pick(t, "김민지")], `${words} — ${out.final}`); }
    // 다른 대화에서 만든 계약서뿐이면 — 이름을 짚은 것은 그 계약서, 아니면 이번 계약의 조건을 묻는다(14차 23)
    { const t = await talk(); t.forget(); const out = await t.say("근로계약서 서명 받아 주세요", [{ calls: [sign("")] }, {}]); assert.equal(out.tickets.length, 0, out.final); assert.ok(out.final.includes("알려 주세요"), out.final); }
    { const t = await talk(); t.forget(); const out = await t.say("김민지 근로계약서 서명 받아 주세요", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [await pick(t, "김민지")], out.final); }
  });

  await rule("6-11) 한 사람의 계약서는 이 대화에서 하나다 — AI 가 새것이라고 해도 약속이 말없이 사라지지 않고, 새 직원의 조건이 앞 직원 계약서를 덮지 않고, 옛 이름 · 날짜의 수가 계약서로 들어가지 않는다", async () => {
    // 2026-12-28 독립 대조(11차): '김민지 계약서 새로 뽑아 주세요. 교통비 월 5만원 추가요'에 AI 가 artifact_id "new" 로 부르자 4대 보험 · 밥값이 빠진 계약서가 하나 더 생기고 서명 카드가 나갔다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const owner = "o".repeat(64), start: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }], FARE = { extra: { value: "교통비 월 5만원 지원", said: ["교통비 월 5만원"] } };
    const make = (title: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title, ...more } }), sign = (name: string, id = "s", document = "latest") => ({ id, name: "request_signature", input: { document, signer_name: name } });
    const talk = async () => { const w = await world(false); let past = start; const t = { id: "", async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async text(id: string) { return follow.documentText(await specOf(w.store, id)); } };
      await t.say(`${T2} 4대보험은 가입 안 해요. 밥값은 매일 줘요.`, [{ calls: [make("김민지 근로계약서", { fields: { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] }, extra: { value: "밥값 매일 지급", said: ["밥값은 매일 줘요."] } } })] }, {}]); t.id = (await t.rows())[0]!.id; return t; };
    // ① 같은 사람을 새것으로 — 그 계약서의 새 판 · 앞 약속은 남거나, 뺐다고 말한다
    for (const [words, script] of [
      ["김민지 계약서 새로 뽑아 주세요. 교통비 월 5만원 추가요", [make("김민지 근로계약서", { artifact_id: "new", fields: { worker_name: "김민지", ...FARE } })]],
      ["김민지 계약서 새로 뽑아 주세요. 교통비 월 5만원 추가요", [make("근로계약서", { artifact_id: "new", fields: { worker_name: "김민지", ...FARE } })]],
      ["민지 계약서 새로 만들어 주세요. 교통비 월 5만원 넣어서요", [make("민지 근로계약서", { artifact_id: "new", fields: FARE })]],
      ["교통비 월 5만원도 넣어서 서명 받아 주세요", [sign("김민지"), make("김민지 근로계약서", { artifact_id: "new", fields: { worker_name: "김민지", ...FARE } })]],
    ] as const) {
      const t = await talk(), out = await t.say(words, [...script.map((call) => ({ calls: [call] })), {}]), text = await t.text(t.id), at = `${words} · ${script.map((call) => call.name).join(" → ")}`;
      assert.equal((await t.rows()).length, 1, `${at} — 같은 사람의 계약서가 둘이 되었다: ${out.final}`); assert.ok(text.includes("교통비 월 5만원") && text.includes("가입하지 않음") && text.includes("11,000원"), `${at} — ${text}`);
      assert.ok(text.includes("밥값") || out.final.includes("뺀 약속: 밥값"), `${at} — 밥값이 말없이 빠졌다: ${out.final}`); for (const ticket of out.tickets) assert.equal(ticket.artifactId, t.id, at);
    }
    // 우리 물음에 손님이 '새로'라고 답했으면 AI 가 앞 계약서의 번호를 넘겨도 새 계약서다 · '고쳐 주세요'면 "new" 를 넘겨도 그 계약서다
    for (const [reply, input, count] of [["새로 만들어 주세요", "id", 2], ["새로 만들어 주세요", "new", 2], ["이름만 바꿔 주세요", "new", 1]] as const) {
      const t = await talk(), renamed = (more: Record<string, unknown> = {}, id = "m") => make("김민주 근로계약서", { fields: { worker_name: "김민주" }, ...more }, id), was = await t.text(t.id);
      await t.say("아 이름이 김민지가 아니라 김민주예요", [{ calls: [renamed()] }, { calls: [renamed({}, "m2")] }, {}]);
      const out = await t.say(reply, [{ calls: [renamed({ artifact_id: input === "id" ? t.id : "new" })] }, {}]); assert.equal((await t.rows()).length, count, `${reply} · ${input} — ${out.final}`);
      if (count === 2) assert.equal(await t.text(t.id), was, `${reply} · ${input} — 앞 계약서가 바뀌었다`); else assert.ok((await t.text(t.id)).includes("김민주") && (await t.text(t.id)).includes("밥값 매일 지급"), reply);
    }
    // ② 새 직원을 말했는데 AI 가 앞 직원의 번호로 고친다 — 쓰지 않고 묻는다. 이름을 말했어도 앞 직원의 이름을 바꾸지 않는다
    for (const [words, fields] of [["한 명 더 뽑았어요. 시급 10,500원에 화·목 오전 9시부터 1시까지 일해요. 서명 받아 주세요", { wage: "10,500원" }], ["알바 한 분 더 구했어요. 시급 10,500원에 화·목 오전 9시부터 1시까지예요", { wage: "10,500원" }], ["한 명 더 뽑았어요. 이름은 이수진이고 시급 10,500원이에요", { worker_name: "이수진", wage: "10,500원" }]] as const) {
      const t = await talk(), was = await t.text(t.id), out = await t.say(words, [{ calls: [make("근로계약서", { artifact_id: t.id, fields })] }, { calls: [make("근로계약서", { artifact_id: t.id, fields }, "m2")] }, {}]);
      assert.equal(await t.text(t.id), was, `${words} — 앞 직원 계약서가 바뀌었다: ${out.final}`); assert.equal(out.tickets.length, 0, `${words} — ${out.final}`); assert.ok(/새로 만들까요\?/.test(out.final), `${words} — ${out.final}`);
    }
    { const t = await talk(), out = await t.say("한 명 더 뽑았어요. 그리고 김민지는 시급 11,500원으로 올려 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); assert.ok((await t.text(t.id)).includes("11,500원"), `이름을 짚은 것은 그대로 고친다: ${out.final}`); }
    // ③ 시급은 손님이 말한 금액에서만 — '20일 · 10일'의 수가 시급이 되지 않는다. '원' 없이 말한 시급은 된다
    { const t = await talk(); await t.say("시작일을 12월 20일로 바꿔 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "20원", start_date: "12월 20일" } })] }, {}]); const text = await t.text(t.id); assert.ok(text.includes("11,000원") && !/(?<![\d,])20원/.test(text), text); }
    { const t = await talk(); await t.say("시급 11500으로 올려 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); assert.ok((await t.text(t.id)).includes("11,500원")); }
    //   '500원 올려 주세요'는 시급 500원이 아니다 — 적힌 시급에서 셈한 값만 받는다. 뒤에 다른 칸을 고쳐도 올린 시급 그대로다
    for (const [words, wage, want] of [["시급 500원 올려 주세요", "11,500원", "11,500원"], ["시급 500원 올려 주세요", "500원", "11,000원"], ["시급 500원 올려 주세요", "12,000원", "11,000원"], ["시급 500원만 더 올려 주세요", "", "11,000원"], ["시급 1000원 더 줄게요", "", "11,000원"], ["시급 1000원 더 줄게요", "12,000원", "12,000원"], ["시급 500원 더 얹어 주세요", "11,500원", "11,500원"], ["시급을 천원 올려 줄래요", "12,000원", "12,000원"], ["시급 500원 내려 주세요", "10,500원", "10,500원"], ["시급 500원 내려 주세요", "11,500원", "11,000원"], ["시급 10% 인상해 주세요", "12,100원", "12,100원"], ["시급 12,000원으로 올려 주세요", "12,000원", "12,000원"], ["시급 12,000원 올려 주세요", "12,000원", "12,000원"]] as const) {
      const t = await talk(); await t.say(words, [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: wage ? { wage } : {} })] }, {}]); let text = await t.text(t.id); assert.ok(text.includes(want), `${words} · AI ${wage} — ${text}`); assert.ok(!/(?<![\d,])500원/.test(text), `${words} · AI ${wage} — ${text}`);
      if (want === "11,000원") continue;
      const out = await t.say("주휴일은 월요일로 바꿔 주세요", [{ calls: [make("김민지 근로계약서", { fields: { weekly_holiday: "월요일" } })] }, {}]); text = await t.text(t.id); assert.ok(text.includes(want) && (await t.rows()).length === 1, `${words} 뒤 다른 칸 — ${out.final} ${text}`);
    }
    { const t = await talk(), out = await t.say("시급 500원 올려서 서명 받아 주세요", [{ calls: [sign("김민지")] }, { calls: [sign("김민지", "s2")] }, {}]); assert.equal(out.tickets.length, 0, out.final); assert.ok(out.final.includes("- 시급: 11,000원"), out.final); }
    //   폭만 넘긴 AI 에게는 셈한 값을 알려 준다 · 두 번 넘겨도 두 번 오르지 않는다 · 첫 계약서를 쓰는 말 안에서 올린 것도 같다
    { const t = await talk(), UP = "시급 500원 올려서 서명 받아 주세요", wage = (value: string, callId: string) => ({ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: value } }, callId)] });
      const out = await t.say(UP, [wage("500원", "m1"), wage("11,500원", "m2"), wage("11,500원", "m3"), { calls: [sign("김민지")] }, {}]); assert.ok(out.seen.includes("becomes 11,500원"), out.seen.slice(0, 900)); assert.ok((await t.text(t.id)).includes("11,500원"), await t.text(t.id)); assert.equal(out.tickets.length, 1, out.final); }
    for (const [value, want] of [["11,500원", "11,500원"], ["12,500원", "11,000원"], ["500원", "11,000원"]] as const) { const w = await world(false); await w.turn(`${T2} 아 시급은 500원 더 올려 주세요`, start, [{ calls: [make("김민지 근로계약서", { fields: { wage: value } })] }, {}]); const [row] = await w.store.list(owner), text = follow.documentText(await specOf(w.store, row!.id)); assert.ok(text.includes(want), `${value} — ${text}`); }
    // ④ 이름을 바로잡은 뒤 AI 가 옛 이름을 넘겨도 지금 이름 그대로. 손님이 다시 그 이름을 말하면 그 이름
    { const t = await talk(); await t.say("아 이름이 김민지가 아니라 김민주예요", [{ calls: [make("김민주 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민주" } })] }, {}]);
      await t.say("시급 11,500원으로 올려 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민지", wage: "11,500원" } })] }, {}]); let text = await t.text(t.id); assert.ok(text.includes("김민주") && !text.includes("김민지") && text.includes("11,500원"), text);
      await t.say("아까 김민지라고 잘못 말했던 그 계약서 시급을 12,000원으로 해 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민지", wage: "12,000원" } })] }, {}]); text = await t.text(t.id); assert.ok(text.includes("김민주") && !text.includes("김민지") && text.includes("12,000원"), text);
      await t.say("아니다 이름은 김민지가 맞아요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민지" } })] }, {}]); text = await t.text(t.id); assert.ok(text.includes("김민지") && !text.includes("김민주"), text); }
    // ⑤ 이름이 틀렸다는 말에 서명만 부른다(옛 이름으로) — 틀린 이름의 계약서에 서명 카드를 내지 않는다
    for (const words of ["아 이름이 김민지가 아니라 김민주예요", "이름은 김민주예요. 서명 받아 주세요", "이름 잘못 썼어요. 김민주예요", "민지가 아니고 민주예요. 서명 받아 주세요"]) { const t = await talk(), out = await t.say(words, [{ calls: [sign("김민지")] }, { calls: [sign("김민지", "s2")] }, {}]); assert.equal(out.tickets.length, 0, `${words} — ${out.final}`); if (out.final.includes("김민지 님 계약서에서 이름만 바꿀까요, 김민주 님 계약서를 새로 만들까요?")) continue;
      assert.ok(out.final.includes("- 근로자 성명: 김민지") && out.final.includes("이대로 서명 받아 줘"), `${words} — ${out.final}`); assert.ok(out.seen.includes(t.id), "AI 에게 번호를 알려 준다");
      const then = await t.say("이대로 서명 받아 줘", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(then.tickets.map((ticket) => ticket.artifactId), [t.id], `${words} — ${then.final}`); }
    // 다른 이름(대표 · 가게)을 바꾸는 말 · 이름이 맞다는 말은 근로자 이름 이야기가 아니다
    for (const words of ["이름 확인했어요. 서명 받아 주세요", "이름 맞아요. 서명 받아 주세요", "이름 봤어요. 이대로 서명 받아 주세요"]) { const t = await talk(), out = await t.say(words, [{ calls: [sign("김민지")] }, { calls: [sign("김민지", "s2")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.artifactId), [t.id], `${words} — ${out.final}`); }
    { const t = await talk(), out = await t.say("대표 이름은 박서준으로 바꿔서 서명 받아 주세요", [{ calls: [sign("김민지")] }, { calls: [sign("김민지", "s2")] }, {}]); assert.ok(out.final.includes("- 대표자 성명: 박서연") && !out.final.includes("근로자 성명"), out.final); }
    // '계약서 새로 뽑아 주세요'의 뽑다는 사람을 뽑는 말이 아니다
    { const t = await talk(), out = await t.say("계약서 새로 뽑아 주세요. 시급 11,500원으로 바꿔서요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); assert.ok((await t.text(t.id)).includes("11,500원"), out.final); }
    // ⑥ 한 차례에 같은 문서의 서명 카드는 하나 · '둘 다'면 한 사람에 한 장씩
    { const t = await talk(); await t.say(`한 명 더 뽑았어요. ${T2.replace("김민지", "이수진")}`, [{ calls: [make("이수진 근로계약서", { artifact_id: "new", fields: { worker_name: "이수진" } })] }, {}]); assert.equal((await t.rows()).length, 2);
      for (const names of [["이수진", "김민지"], ["김민지", "이수진"]] as const) { const out = await t.say("둘 다 서명 받아 주세요", [{ calls: names.map((name, index) => sign(name, `s${index}`)) }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.title).sort(), ["근로계약서 (김민지)", "근로계약서 (이수진)"], names.join(" · ")); } }
    { const t = await talk(), out = await t.say("서명 받아 주세요", [{ calls: [sign("김민지"), sign("김민지", "s2")] }, {}]); assert.equal(out.tickets.length, 1, "서명을 두 번 불렀다"); }
    { const t = await talk(), out = await t.say("시급 11,500원으로 바꿔서 서명 받아 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } }), sign("김민지")] }, {}]); assert.equal(out.tickets.length, 1, "만들며 서명까지 불렀다"); }
  });

  await rule("6-12) 우리가 물은 두 갈래의 답이 분명하지 않으면, 물음을 부른 말(틀린 이름 · 새 조건)이 적히지 않은 계약서로 서명 카드가 나가지 않는다", async () => {
    // 2026-12-28 독립 대조 13차: '이름이 틀렸어요 김민주예요' → '… 이름만 바꿀까요, … 새로 만들까요?' → '김민지 계약서요'에 AI 가 서명만 부르자 김민지로 서명 카드가 나갔다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const owner = "o".repeat(64), start: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const make = (title: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title, ...more } }), sign = (name: string, id = "s") => ({ id, name: "request_signature", input: { document: "latest", signer_name: name } });
    const talk = async (promise: boolean) => { const w = await world(false); let past = start; const t = { id: "", async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async text(id: string) { return follow.documentText(await specOf(w.store, id)); } };
      await t.say(promise ? `${T2} 4대보험은 가입 안 해요.` : T2, [{ calls: [make("김민지 근로계약서", { fields: promise ? { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] } } : {} })] }, {}]); t.id = (await t.rows())[0]!.id; return t; };
    const only = (name: string): Step[] => [{ calls: [sign(name)] }, { calls: [sign(name, "s2")] }, {}];
    // ① 틀렸다고 한 이름 — 옛 이름으로 나가지 않는다: 바로잡아 나가거나, 지금 적힌 이름을 보여 주고 확인받는다. 물음을 한 번 더 들은 뒤여도 같다
    for (const promise of [false, true]) for (const first of ["이름이 틀렸어요 김민주예요. 서명 받아 주세요", "이름이 김민지가 아니라 김민주예요. 서명 받아 주세요"]) for (const answer of ["김민지 계약서요", "김민지 님 계약서에서요", "김민지 거요", "김민지는 없는 사람이에요", "김민지 계약서 서명 받아 주세요"]) for (const ai of ["김민주", "김민지"]) for (const again of [false, true]) {
      const t = await talk(promise), at = `약속 ${promise} · ${first} → ${answer} · AI ${ai} · ${again}`, asked = await t.say(first, only("김민주")); assert.ok(asked.tickets.length === 0 && asked.final.includes("이름만 바꿀까요"), `${at} — ${asked.final}`);
      if (again) assert.ok((await t.say("서명 받아 주세요", only(ai))).final.includes("이름만 바꿀까요"), at);
      const out = await t.say(answer, only(ai)); assert.ok(!out.tickets.some((ticket) => ticket.title.includes("김민지")), `${at} — ${out.final}`);
      if (out.tickets.length) { assert.equal(out.tickets[0]!.title, "근로계약서 (김민주)", at); continue; }
      assert.ok(out.final.includes("성명: 김민지") && out.final.includes("이대로 서명 받아 줘"), `${at} — ${out.final}`);
      const go = await t.say("이대로 서명 받아 줘", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(go.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], `${at} — ${go.final}`);
    }
    { const t = await talk(true); await t.say("이름이 틀렸어요 김민주예요. 서명 받아 주세요", only("김민주")); const out = await t.say("김민지 계약서요", [{ calls: [sign("김민주")] }, { calls: [make("김민주 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민주" } })] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민주)"], out.final); assert.ok((await t.rows()).length === 1 && (await t.text(t.id)).includes("4대 보험: 가입하지 않음")); }
    // ② 새 조건 — 고칠지 새로 만들지 물은 뒤 '김민지 계약서요 · 고쳐 주세요'에 서명만 부르면 옛 조건으로 나가지 않고, 같은 물음을 되풀이하지도 않는다
    for (const promise of [false, true]) for (const answer of ["김민지 계약서요", "김민지 거예요", "고쳐 주세요"]) {
      const t = await talk(promise), at = `약속 ${promise} · ${answer}`, asked = await t.say("한 명 더 뽑았어요. 시급 10,500원에 화·목 오전 10시부터 2시까지 일해요. 서명 받아 주세요", only("")); assert.ok(asked.tickets.length === 0 && asked.final.includes("고칠까요, 새로 만들까요?"), `${at} — ${asked.final}`);
      const out = await t.say(answer, only("김민지")); assert.equal(out.tickets.length, 0, `${at} — ${out.final}`); assert.ok(out.final.includes("- 시급: 11,000원") && out.final.includes("이대로 서명 받아 줘") && !out.final.includes("새로 만들까요"), `${at} — ${out.final}`); assert.ok((await t.text(t.id)).includes("11,000원"), at);
    }
    // ③ 둘 가운데 하나를 짚은 말은 답이다 — 다시 묻지 않는다
    for (const answer of ["첫 번째요", "앞에 거요", "같은 사람이에요", "이름만요"]) { const t = await talk(true); await t.say("이름이 틀렸어요 김민주예요. 서명 받아 주세요", only("김민주")); const out = await t.say(answer, only("김민주")); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민주)"], `${answer} — ${out.final}`); assert.equal((await t.rows()).length, 1, answer); }
    for (const answer of ["두 번째요", "뒤에 거요", "같은 사람 아니에요"]) { const t = await talk(true); await t.say("이름이 틀렸어요 김민주예요. 서명 받아 주세요", only("김민주")); const out = await t.say(answer, [{ calls: [make("김민주 근로계약서", { fields: { worker_name: "김민주" } })] }, {}]); assert.ok((await t.text(t.id)).includes("김민지") && !out.final.includes("이름만 바꿀까요"), `${answer} — ${out.final}`); }
    // ④ 이름이 틀렸다는 말이 아니었으면 그대로 — 계약서가 없는 사람을 말했다가 있는 사람의 계약서로 서명
    { const t = await talk(false); assert.equal((await t.say("김민주 서명 받아 주세요", only("김민주"))).tickets.length, 0); const out = await t.say("김민지 계약서로 서명 받아 주세요", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], out.final); }
    { const t = await talk(false); await t.say("한 명 더 뽑았어요. 시급은 10,000원이에요. 서명 받아 주세요", only("")); const out = await t.say("아니요 됐어요. 김민지 서명만 받아 주세요", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], out.final); }
    //    누구 것인지 말하지 않은 '그대로'면 같은 물음을 되풀이하지 않고 지금 적힌 것을 한 번 보인 뒤 나간다
    { const t = await talk(false); await t.say("이름이 틀렸어요 김민주예요. 서명 받아 주세요", only("김민주")); const out = await t.say("그냥 그대로 서명 받아 주세요", only("김민지")); assert.ok(out.tickets.length === 0 && out.final.includes("성명: 김민지") && out.final.includes("이대로 서명 받아 줘"), out.final);
      const go = await t.say("이대로 서명 받아 줘", [{ calls: [sign("김민지")] }, {}]); assert.deepEqual(go.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], go.final); }
    // ⑥ 이번 말이 다른 직원만 짚었는데 AI 가 앞 직원의 번호와 제목을 함께 넘기면 — 그대로 쓰지 않고 한 번 다시 보게 한다. 다시 넘기면 그 계약서가 맞다
    { const hire = async () => { const t = await talk(true); await t.say(`한 명 더 뽑았어요. ${T2.replace("김민지", "이수진")}`, [{ calls: [make("이수진 근로계약서", { artifact_id: "new", fields: { worker_name: "이수진" } })] }, {}]); assert.equal((await t.rows()).length, 2); return { t, lee: (await t.rows()).find((row) => row.title.includes("이수진"))!.id }; };
      const words = "이수진은 4대보험 가입해요", fields = { insurance: { value: "가입", said: [words] } }, wrong = (t: { id: string }, id = "m") => ({ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields }, id)] });
      { const { t, lee } = await hire(); const out = await t.say(words, [wrong(t), { calls: [make("이수진 근로계약서", { artifact_id: lee, fields }, "m2")] }, {}]); assert.ok((await t.text(t.id)).includes("4대 보험: 가입하지 않음"), out.final); assert.ok((await t.text(lee)).includes("4대 보험: 가입") && !out.final.includes("어느 것을 고칠까요"), out.final); }
      { const { t } = await hire(); const out = await t.say(words, [wrong(t), { text: "바꿔 두었어요." }]); assert.equal(out.final, "이수진 님 계약서와 김민지 님 계약서 가운데 어느 것을 고칠까요?"); assert.ok((await t.text(t.id)).includes("4대 보험: 가입하지 않음")); }
      { const { t } = await hire(); const same = (id: string) => ({ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "10,900원" } }, id)] }); await t.say("김민지 시급도 10,900원으로 해 주세요", [{ text: "이수진 님과 똑같이 할까요?" }]); const out = await t.say("네, 이수진이랑 똑같이 맞춰 주세요", [same("m"), same("m2"), {}]); assert.ok((await t.text(t.id)).includes("10,900원"), out.final); } }
    // ⑤ '한 명 더 뽑았어요 · 이름은 이수진'은 새 사람이 분명하다 — 이름만 바꿀지 묻지 않는다
    for (const more of ["조건은 똑같아요", "시급은 10,900원이고 나머지는 같은 조건이에요"]) { const t = await talk(true), out = await t.say(`한 명 더 뽑았어요. 이름은 이수진이고 ${more}`, [{ calls: [make("이수진 근로계약서", { fields: { worker_name: "이수진" } })] }, {}]); assert.ok(!out.final.includes("이름만 바꿀까요"), out.final); assert.equal((await t.rows()).length, 2, out.final); assert.ok((await t.text(t.id)).includes("김민지")); }
    //    앞 직원의 약속은 저절로 옮기지 않는다 — 적지 않았다고 먼저 보이고, 그대로 받겠다고 하면 서명 카드가 나간다
    { const t = await talk(true), out = await t.say("한 명 더 뽑았어요. 이름은 이수진이고 조건은 똑같아요. 서명 받아 주세요", only("이수진")); assert.ok(out.tickets.length === 0 && out.final.includes("4대 보험은 아직 적지 않았어요") && out.final.includes("이대로 서명 받아 줘"), out.final);
      const go = await t.say("이수진 계약서 이대로 서명 받아 줘", only("이수진")); assert.deepEqual(go.tickets.map((ticket) => ticket.title), ["근로계약서 (이수진)"], go.final); assert.equal((await t.rows()).length, 2); }
  });

  await rule("6-13) 바로 앞 말만이 아니다 — 손님이 앞서 말한 값이 계약서 어느 판에도 적힌 적이 없으면 서명 카드가 나가지 않는다(만들고 난 뒤의 카드도 같은 문)", async () => {
    // 2026-12-28 스스로 훑은 장면 5,670개: ① AI 가 아무것도 안 한 차례의 '시급 500원 올려서'가 잊히고 다음 차례에 옛 시급으로 카드가 나갔다 ② '이름은 김민주고 시급은 12,000원이에요' → '이름만 바꿔 주세요'에 시급이 빠졌다 ③ 새 직원 계약서를 채우는 중의 '서명 받아 주세요'가 앞 직원의 카드가 됐다 ④ 이미 계약서가 있는 사람 이름으로 남의 계약서가 바뀌었다
    type Past = Array<{ role: "user" | "assistant"; text: string }>;
    const owner = "o".repeat(64), start: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
    const make = (title: string, more: Record<string, unknown> = {}, id = "m") => ({ id, name: "make_document", input: { title, format: "docx", request: title, ...more } }), sign = (name: string, id = "s") => ({ id, name: "request_signature", input: { document: "latest", signer_name: name } });
    const talk = async (promise: boolean) => { const w = await world(false); let past = start; const t = { id: "", async say(words: string, script: Step[]) { const out = await w.turn(words, past, script); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async text(id: string) { return follow.documentText(await specOf(w.store, id)); } };
      await t.say(promise ? `${T2} 4대보험은 가입 안 해요.` : T2, [{ calls: [make("김민지 근로계약서", { fields: promise ? { insurance: { value: "가입하지 않음", said: ["4대보험은 가입 안 해요."] } } : {} })] }, {}]); t.id = (await t.rows())[0]!.id; return t; };
    const only = (name: string): Step[] => [{ calls: [sign(name)] }, { calls: [sign(name, "s2")] }, {}], idle: Step[] = [{ text: "준비했어요." }];
    // ① AI 가 글로만 답하고 지나간 말 — 다음 차례에 옛 값으로 카드가 나가지 않고, 지금 적힌 값을 보여 주고 확인받는다. 확인하면 나간다
    for (const promise of [false, true]) for (const [words, old] of [["이름이 틀렸어요 김민주예요. 서명 받아 주세요", "성명: 김민지"], ["시급은 12,000원으로 바꿔서 서명 받아 주세요", "시급: 11,000원"], ["시급 500원 올려서 서명 받아 주세요", "시급: 11,000원"], ["월급날은 매달 15일로 바꿔 주세요", "임금 지급일: 매달 10일"]] as const) for (const reply of ["네", "서명 받아 주세요", "이대로 서명 받아 줘", "고쳐 주세요"]) for (const ai of ["김민지", ""]) {
      const t = await talk(promise), at = `약속 ${promise} · ${words} → ${reply} · AI '${ai}'`; await t.say(words, idle);
      const out = await t.say(reply, only(ai)); assert.ok(out.tickets.length === 0 && out.final.includes(old) && out.final.includes("이대로 서명 받아 줘"), `${at} — ${out.final}`);
      const go = await t.say("이대로 서명 받아 줘", only("김민지")); assert.deepEqual(go.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], `${at} — ${go.final}`);
    }
    // ② 이름과 시급을 한 말에 — 이름만 묻고 답을 받아도 시급까지 적힌다. AI 가 이름만 넘겨도 같다
    for (const promise of [false, true]) for (const reply of ["이름만 바꿔 주세요", "고쳐 주세요", "첫 번째요"]) for (const ai of ["sign", "make"]) {
      const t = await talk(promise), at = `약속 ${promise} · ${reply} · ${ai}`, asked = await t.say("이름은 김민주고 시급은 12,000원이에요. 고쳐서 서명 받아 주세요", only("김민주")); assert.ok(asked.tickets.length === 0, asked.final);
      const out = await t.say(reply, ai === "sign" ? only("김민주") : [{ calls: [make("김민주 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민주" } })] }, {}]); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민주)"], `${at} — ${out.final}`);
      const text = await t.text(t.id); assert.ok(text.includes("12,000원") && !text.includes("11,000원"), `${at} — ${text}`); if (promise) assert.ok(text.includes("4대 보험: 가입하지 않음"), at);
    }
    //    올리는 폭은 코드가 쓰지 않는다 — 만든 뒤의 카드도 잡고 지금 적힌 시급을 보인다
    { const t = await talk(true); await t.say("이름은 김민주고 시급은 500원 올려 주세요. 서명 받아 주세요", only("김민주")); const out = await t.say("이름만 바꿔 주세요", [{ calls: [make("김민주 근로계약서", { artifact_id: t.id, fields: { worker_name: "김민주" } })] }, {}]); assert.ok(out.tickets.length === 0 && out.final.includes("시급: 11,000원"), out.final); }
    // ③ 새 직원 계약서를 채우는 중이다 — 아무도 짚지 않은 말의 서명은 그 계약서의 빈 칸을 묻는다. 앞 직원을 짚으면 앞 직원
    for (const reply of ["네", "서명 받아 주세요", "고쳐 주세요", "이대로 서명 받아 줘"]) for (const ai of ["김민지", ""]) {
      const t = await talk(true); await t.say("한 명 더 뽑았어요. 시급 10,500원이에요. 서명 받아 주세요", [{ calls: [make("근로계약서", { artifact_id: "new", fields: { wage: "10,500원" } })] }, {}]); assert.equal((await t.rows()).length, 2);
      const out = await t.say(reply, only(ai)); assert.ok(out.tickets.length === 0 && out.final.includes("더 알려 주세요"), `${reply} · AI '${ai}' — ${out.final}`);
      const kim = await t.say("김민지 계약서 서명 받아 주세요", only("김민지")); assert.deepEqual(kim.tickets.map((ticket) => ticket.title), ["근로계약서 (김민지)"], `${reply} — ${kim.final}`);
    }
    // ④ 이미 계약서가 있는 사람의 이름을 다른 사람 계약서에 쓰지 않는다(손님이 그 이름을 이번 말에 했을 때만)
    { const t = await talk(true); await t.say(`한 명 더 뽑았어요. ${T2.replace("김민지", "박지훈")}`, [{ calls: [make("박지훈 근로계약서", { artifact_id: "new", fields: { worker_name: "박지훈" } })] }, {}]); assert.equal((await t.rows()).length, 2);
      const again = (id: string) => ({ calls: [make("박지훈 근로계약서", { artifact_id: t.id, fields: { worker_name: "박지훈" } }, id)] }), loose = (id: string) => ({ calls: [make("박지훈 근로계약서", { fields: { worker_name: "박지훈" } }, id)] });
      for (const call of [again, loose]) { const out = await t.say("김민지 계약서요", [call("m"), call("m2"), {}]); assert.ok((await t.text(t.id)).includes("김민지"), out.final); assert.equal((await t.rows()).filter((row) => row.title.includes("박지훈")).length, 1, out.final); assert.ok(out.final.trim(), "답 없는 차례"); } }
    { const t = await talk(true); await t.say("한 명 더 뽑았어요. 이름은 박지훈이고 시급 10,500원이에요. 서명 받아 주세요", idle); const loose = (id: string) => ({ calls: [make("박지훈 근로계약서", { fields: { worker_name: "박지훈", wage: "10,500원" } }, id)] }), out = await t.say("김민지 계약서요", [loose("m"), loose("m2"), {}]); assert.ok((await t.text(t.id)).includes("김민지") && (await t.text(t.id)).includes("11,000원"), out.final); assert.equal(out.tickets.length, 0, out.final); }
    //    두 직원을 두고 이름 없이 한 말은 '김민지 계약서요'라고 답한 그 사람 이야기다
    for (const [words, old] of [["시급 500원 올려서 서명 받아 주세요", "시급: 11,000원"], ["이름이 틀렸어요 김민주예요. 서명 받아 주세요", "성명: 김민지"]] as const) for (const ai of ["김민지", ""]) { const t = await talk(true); await t.say(`한 명 더 뽑았어요. ${T2.replace("김민지", "박지훈").replace("11,000원", "10,700원")}`, [{ calls: [make("박지훈 근로계약서", { artifact_id: "new", fields: { worker_name: "박지훈" } })] }, {}]); await t.say(words, only("")); const out = await t.say("김민지 계약서요", only(ai)); assert.ok(out.tickets.length === 0 && out.final.includes(old) && out.final.includes("‘김민지 계약서 이대로 서명 받아 줘’"), `${words} · AI '${ai}' — ${out.final}`); }
    //    바꾸지 말라는 답 · 묻지도 않은 '이름만'에 시급을 적지 않는다
    for (const reply of ["바꾸지 말고 서명만 받아 주세요", "이름만 바꿔 주세요"]) { const t = await talk(true); await t.say("한 명 더 뽑았어요. 시급 10,500원에 화·목 오전 10시부터 2시까지 일해요. 서명 받아 주세요", only("")); const out = await t.say(reply, only("김민지")); assert.ok((await t.text(t.id)).includes("11,000원"), `${reply} — ${out.final}`); assert.ok(out.tickets.length === 0 && out.final.includes("시급: 11,000원"), `${reply} — ${out.final}`); }
    { const t = await talk(true); await t.say("500원 올려 ".repeat(2000), idle); const from = performance.now(), out = await t.say("서명 받아 주세요", only("김민지")); assert.ok(out.tickets.length === 0 && performance.now() - from < 1500, `느리다 ${Math.round(performance.now() - from)}ms`); }
    //    옛 값을 함께 말해도('A 에서 B 로 · A 말고 B · A 가 아니라 B') 옛 값을 새 값으로 읽거나 들은 것으로 세지 않는다 — 바로 그 말에서도, 다음 차례에도
    for (const [words, field, value] of SWAPS) {
      const now = field ? asks_fields.givenFields(kind, [words])[field] : undefined; if (field) assert.equal(now, value, words);
      { const t = await talk(true); await t.say(words, [{ text: "바꿨어요." }]); const out = await t.say("서명 받아 주세요", only("김민지")); assert.ok(out.tickets.length === 0 && out.final.includes("이대로 서명 받아 줘"), `다음 차례 — ${words} — ${out.final}`); }
      { const t = await talk(true), out = await t.say(`${words} 서명 받아 주세요`, only("김민지")); assert.ok(out.tickets.length === 0 && out.final.includes("이대로 서명 받아 줘"), `바로 — ${words} — ${out.final}`); }
    }
    // ⑤ 괜히 붙잡지 않는다 — 적혔다가 다시 바뀐 값 · 한 말에서 고쳐 말한 값 · 다른 직원 이야기 · 이미 보여 준 값
    { const t = await talk(true); await t.say("시급 11,500원으로 바꿔 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); await t.say("아 만이천원이요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "12,000원" } })] }, {}]); const out = await t.say("서명 받아 주세요", only("김민지")); assert.equal(out.tickets.length, 1, out.final); }
    { const t = await talk(true); await t.say("시급 11,300원 아니 11,500원으로 바꿔 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); const out = await t.say("서명 받아 주세요", only("김민지")); assert.equal(out.tickets.length, 1, out.final); }
    { const t = await talk(true); await t.say("시급 500원 올려 주세요", [{ calls: [make("김민지 근로계약서", { artifact_id: t.id, fields: { wage: "11,500원" } })] }, {}]); const out = await t.say("서명 받아 주세요", only("김민지")); assert.equal(out.tickets.length, 1, out.final); }
    { const t = await talk(true); await t.say("시급 12,000원으로 바꿔 주세요", [{ text: "시급을 올리는 이유가 있을까요?" }]); assert.equal((await t.say("아니에요 됐어요. 김민지 서명만 받아 주세요", only("김민지"))).tickets.length, 1); const out = await t.say("서명 받아 주세요", only("김민지")); assert.equal(out.tickets.length, 1, out.final); }
    for (const [words, fields] of [["월급날은 25일로 바꿔 주세요", { pay_day: "매달 25일" }], ["쉬는 시간 30분 넣어 주세요", { break_time: "30분" }], ["토요일도 일하기로 했어요", { work_days: "월·수·금·토 오후 2시부터 6시까지" }], ["12월 20일부터 시작해요", { start_date: "12월 20일" }], ["가게 이름은 다라카페예요", { shop_name: "다라카페" }], ["서빙이랑 설거지도 해요", { job: "서빙, 설거지" }], ["시급 만이천원으로 올려줘", { wage: "12,000원" }], ["시급 11000원에서 12000원으로 올려요", { wage: "12,000원" }], ["시급 5% 올려 주세요", { wage: "11,550원" }], ["이름이 틀렸어요 김민주예요", { worker_name: "김민주" }],
      ["이번 달 매출이 500만원이었어요", null], ["요즘 최저시급이 얼마예요?", null], ["12월 20일에 가게 쉬어요", null], ["재료비가 300,000원 나왔어요", null]] as Array<[string, Record<string, string> | null]>) {
      const t = await talk(true), name = fields?.worker_name ?? "김민지"; await t.say(words, fields ? [{ calls: [make(`${name} 근로계약서`, { artifact_id: t.id, fields })] }, {}] : [{ text: "네, 알겠어요." }]); const out = await t.say("서명 받아 주세요", only(name)); assert.equal(out.tickets.length, 1, `${words} — ${out.final}`); }
    { const t = await talk(true); await t.say("이름이 틀렸어요 김민주예요. 서명 받아 주세요", only("김민주")); const out = await t.say("새로 만들지 말고 이름만 바꿔 주세요", only("김민주")); assert.deepEqual(out.tickets.map((ticket) => ticket.title), ["근로계약서 (김민주)"], out.final); }
    { const t = await talk(true); await t.say(`한 명 더 뽑았어요. ${T2.replace("김민지", "박지훈").replace("11,000원", "10,700원")}`, [{ calls: [make("박지훈 근로계약서", { artifact_id: "new", fields: { worker_name: "박지훈" } })] }, {}]); for (const name of ["김민지", "박지훈"]) { const out = await t.say(`${name} 계약서 서명 받아 주세요`, only(name)); assert.deepEqual(out.tickets.map((ticket) => ticket.title), [`근로계약서 (${name})`], out.final); } }
  });

  // 2026-12-28 스스로 잰 것: '6시 말고 7시까지예요 · 토요일도 일하기로 했어요'에 AI 가 바르게 고쳐 넘겨도 "그 글자가 손님 말에 그대로 없다"며 42가지 말 가운데 21가지를 말없이 버렸다 — 계약서에는 옛 시간이 남았다
  type Past = Array<{ role: "user" | "assistant"; text: string }>;
  const owner = "o".repeat(64), start: Past = [{ role: "user", text: T1 }, { role: "assistant", text: asks.documentAskText(kind, "link") }];
  const make = (fields: Record<string, string>, id: string, call = "m") => ({ id: call, name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서", artifact_id: id, fields } }), sign = { id: "s", name: "request_signature", input: { document: "latest", signer_name: "김민지" } };
  const talk = async () => { const w = await world(false); let past = start; const t = { id: "", async say(words: string, script: Step[], today?: string) { const out = await w.turn(words, past, script, today); past = [...past, { role: "user", text: words }, { role: "assistant", text: out.final || "네." }]; return out; }, rows: () => w.store.list(owner), async now(id: string) { return asks_fields.readFields(kind, await specOf(w.store, id)); } };
    await t.say(T2, [{ calls: [{ id: "f", name: "make_document", input: { title: "김민지 근로계약서", format: "docx", request: "근로계약서" } }] }, {}]); t.id = (await t.rows())[0]!.id; return t; };
  await rule("6-14) AI 가 읽어 고친 칸 값 — 조각(요일 · 시각 · 날 · 길이 · 하는 일)이 손님 말이나 지금 적힌 값에 있으면 적고 무엇을 적었는지 보인다 · 근거가 없으면 적지 않고 손님께 알린다(카드도 잡는다) · 지어낸 값은 적지 않는다", async () => {
    const put: Array<[string, Record<string, string>]> = [["6시 말고 7시까지예요", { work_days: "월·수·금 오후 2시부터 7시까지" }], ["토요일도 일하기로 했어요", { work_days: "월·수·금·토 오후 2시부터 6시까지" }], ["금요일은 빼 주세요", { work_days: "월·수 오후 2시부터 6시까지" }], ["평일 매일 나와요", { work_days: "월·화·수·목·금 오후 2시부터 6시까지" }], ["주말만 일해요", { work_days: "토·일 오후 2시부터 6시까지" }], ["저녁 8시까지로 늘려 주세요", { work_days: "월·수·금 오후 2시부터 8시까지" }], ["월요일부터 목요일까지 나와요", { work_days: "월·화·수·목 오후 2시부터 6시까지" }],
      ["20일부터 시작해요", { start_date: "12월 20일" }], ["6월 30일까지만 일해요", { end_date: "2027년 6월 30일" }], ["휴식은 한 시간이에요", { break_time: "1시간" }], ["쉬는 시간 반 시간 줄게요", { break_time: "30분" }], ["오후 3시부터 3시 30분까지 쉬어요", { break_time: "오후 3시부터 3시 30분까지" }], ["다음 달 5일부터 나와요", { start_date: "2027년 1월 5일" }], ["다음 달 말까지만 일해요", { end_date: "2027년 1월 31일" }], ["이번 달 22일부터 시작해요", { start_date: "12월 22일" }], ["모레부터 나와요", { start_date: "12월 12일" }], ["내일부터 나와요", { start_date: "2026년 12월 11일" }], ["내년 6월 말까지예요", { end_date: "2027년 6월 30일" }], ["계약은 2월 말까지로 해 주세요", { end_date: "2027년 2월 28일" }], ["월급은 말일에 줄게요", { pay_day: "매달 말일" }], ["월급은 매달 마지막 날 줄게요", { pay_day: "매달 말일" }], ["서빙이랑 설거지도 해요", { job: "서빙, 설거지" }]];
    for (const [words, fields] of put) {
      const [[id, value]] = Object.entries(fields) as [[string, string]], label = asks_fields.kindFields(kind).find((field) => field.id === id)!.label, same = (now: Record<string, string>) => (now[id] ?? "").replace(/[\s,·]/g, "").includes(value.replace(/[\s,·]/g, ""));
      const t = await talk(), out = await t.say(words, [{ calls: [make(fields, t.id)] }, {}]); assert.ok(same(await t.now(t.id)), `${words} → ${(await t.now(t.id))[id]}`);
      if (!words.replace(/[\s,·]/g, "").includes(value.replace(/[\s,·]/g, ""))) assert.ok(out.final.includes(`- ${label}: `), `무엇을 적었는지 보인다 — ${words} — ${out.final}`);
      // 다른 칸을 고칠 때 옛 값으로 돌아가지 않는다 · 서명 카드는 새 값으로 한 번에
      await t.say("시급 12,000원으로 올려 주세요", [{ calls: [make({ wage: "12,000원" }, t.id)] }, {}]); assert.ok(same(await t.now(t.id)), `다음에 고칠 때 되돌아감 — ${words} → ${(await t.now(t.id))[id]}`);
      const signed = await t.say("서명 받아 주세요", [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]); assert.equal(signed.tickets.length, 1, `${words} — ${signed.final}`); assert.ok(same(await t.now(t.id)), `서명할 때 되돌아감 — ${words}`);
    }
    // 근거를 찾지 못한 값 — 적지 않고, 고치지 못했다고 AI 가 읽은 값을 본보기로 알린다. '네'라고 하면 그 값을 적는다. 같은 말로 서명까지 부탁했으면 카드를 잡는다
    for (const [words, fields] of [["한 시간 늦게 시작해요", { work_days: "월·수·금 오후 3시부터 6시까지" }], ["새해 되면 5일부터 나와요", { start_date: "2027년 1월 5일" }], ["홀에서 주문도 받아요", { job: "서빙, 주문 받기" }], ["시급은 최저시급에 맞춰 주세요", { wage: "10,320원" }]] as Array<[string, Record<string, string>]>) {
      const [[id, value]] = Object.entries(fields) as [[string, string]], label = asks_fields.kindFields(kind).find((field) => field.id === id)!.label;
      const t = await talk(), old = (await t.now(t.id))[id], out = await t.say(words, [{ calls: [make(fields, t.id)] }, { text: "고쳤어요." }]); assert.equal((await t.now(t.id))[id], old, words);
      assert.ok(out.final.includes(`${label}은 아직 고치지 않았어요`) && out.final.includes(`‘${label}은 ${value}’`) && !out.final.includes("고쳤어요"), `${words} — ${out.final}`);
      const yes = await t.say("네 그렇게 해 주세요", [{ calls: [make(fields, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(value.replace(/^2027년 /, "")), `'네' — ${words} — ${(await t.now(t.id))[id]} — ${yes.final}`);
      await t.say("가게 이름은 다라카페예요", [{ calls: [make({ shop_name: "다라카페" }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(value.replace(/^2027년 /, "")), `되돌아감 — ${words}`);
      const u = await talk(), both = await u.say(`${words}. 주휴일은 월요일로 바꾸고 서명 받아 주세요`, [{ calls: [make({ ...fields, weekly_holiday: "월요일" }, u.id)] }, { calls: [sign] }, {}]); assert.ok(both.tickets.length === 0 && both.final.includes(`${label}은 아직 고치지 않았어요`), `같은 말에 서명 — ${words} — ${both.final}`);
      const v = await talk(); await v.say(words, [{ calls: [make(fields, v.id)] }, {}]); await v.say("네 그렇게 해 주세요", [{ text: "네, 고칠게요." }]); const idle = await v.say("서명 받아 주세요", [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]); assert.equal(idle.tickets.length, 0, `'네' 뒤에 AI 가 고치지 않았다 — ${words} — ${idle.final}`);
    }
    // '네'로 시작한다고 모두 그러라는 말이 아니다 — 아니라는 답 · 되묻는 답 · 다른 값을 말한 답에 우리가 물은 값을 적지 않는다
    for (const reply of ["네? 아니요", "네 아니에요", "아니요", "그래도 그냥 두세요", "네 그건 됐어요", "예전 그대로요", "예약도 받아요", "좋지 않아요", "좋은데 날짜가 틀려요", "맞나요?", "그렇게 말고요", "네 그런데 나중에요", "예 안 바꿔도 돼요", "네 근데 1월 6일로요", "네, 1월 6일로 해 주세요", "맞벌이라서요", "네 생각해 볼게요", "네 잠깐만요"]) {
      const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make({ start_date: "2027년 1월 5일" }, t.id)] }, {}]); const out = await t.say(reply, [{ calls: [make({ start_date: "2027년 1월 5일" }, t.id)] }, {}]), now = (await t.now(t.id)).start_date ?? ""; assert.ok(!now.includes("1월 5일"), `${reply} → ${now} — ${out.final}`);
      if (reply.includes("6일")) { await t.say("6일이요", [{ calls: [make({ start_date: "2027년 1월 6일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("1월 6일"), `${reply} → ${(await t.now(t.id)).start_date}`); }
    }
    for (const reply of ["네", "넵!", "네네", "예", "응 그렇게 해줘", "맞아요", "좋아요", "그렇게 해 주세요", "네, 1월 5일이요", "네 맞아요. 서명 받아 주세요", "ㅇㅇ", "네 고쳐 주세요"]) {
      const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make({ start_date: "2027년 1월 5일" }, t.id)] }, {}]); await t.say(reply, [{ calls: [make({ start_date: "2027년 1월 5일" }, t.id)] }, {}]); const now = (await t.now(t.id)).start_date ?? ""; assert.ok(now.includes("1월 5일"), `${reply} → ${now}`); }
    // 물었는데 답하지 않고 서명만 부탁하면 — 옛 값으로 카드를 내지 않고 한 번 더 묻는다. 그대로라고 했거나, 그 뒤에 정했거나, 지금 값을 보고도 다시 부탁하면 카드
    const late = { start_date: "2027년 1월 5일" }, signs = [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}];
    for (const [between, cards] of [[[], 0], [["요즘 날씨 춥죠"], 0], [["네 생각해 볼게요"], 0], [["네? 아니요"], 1], [["그대로 둘게요"], 1], [["아니요 됐어요"], 1]] as Array<[string[], number]>) {
      const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make(late, t.id)] }, {}]); for (const words of between) await t.say(words, [{ text: "네, 알겠어요." }]); const out = await t.say("서명 받아 주세요", signs); assert.equal(out.tickets.length, cards, `${between.join()} — ${out.final}`);
      if (!cards) { assert.ok(out.final.includes("- 근로 시작일: 2026년 12월 15일") && out.final.includes("‘근로 시작일은 2027년 1월 5일’로 고칠까요?"), out.final); const yes = await t.say("네", [{ calls: [make(late, t.id)] }, { calls: [sign] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("1월 5일") && (yes.tickets.length === 1 || (await t.say("서명 받아 주세요", signs)).tickets.length === 1), `다시 물은 뒤 '네' — ${yes.final}`); } }
    { const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make(late, t.id)] }, {}]); await t.say("서명 받아 주세요", signs); const again = await t.say("서명 받아 주세요", signs); assert.equal(again.tickets.length, 1, `지금 값을 보고도 다시 부탁 — ${again.final}`); }
    { const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make(late, t.id)] }, {}]); const now = await t.say("이대로 서명 받아 줘", signs); assert.equal(now.tickets.length, 1, now.final); }
    { const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make(late, t.id)] }, {}]); const both = await t.say("6일이요. 서명 받아 주세요", [{ calls: [make({ start_date: "2027년 1월 6일" }, t.id)] }, { calls: [sign] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("1월 6일") && both.tickets.length === 1, `그 차례에 정했다 — ${both.final}`); }
    { const t = await talk(); await t.say("새해 되면 5일부터 나와요", [{ calls: [make(late, t.id)] }, {}]); await t.say("시작일은 1월 7일로 해 주세요", [{ calls: [make({ start_date: "1월 7일" }, t.id)] }, {}]); const after = await t.say("서명 받아 주세요", signs); assert.equal(after.tickets.length, 1, `그 뒤에 정했다 — ${after.final}`); }
    // '내일'을 셈한 날짜는 날이 바뀐 뒤에도 그대로다 — 우리가 적었다고 보여 준 날짜는 이 대화의 값이다 · AI 가 하루 틀리게 셈하면 적지 않고 묻는다
    { const t = await talk(); await t.say("내일부터 나와요", [{ calls: [make({ start_date: "2026년 12월 11일" }, t.id)] }, {}]); await t.say("시급 12,000원으로 올려 주세요", [{ calls: [make({ wage: "12,000원" }, t.id)] }, {}], "2026-12-13T03:00:00Z"); assert.ok(((await t.now(t.id)).start_date ?? "").includes("12월 11일"), `사흘 뒤 되돌아감 — ${(await t.now(t.id)).start_date}`); }
    { const t = await talk(), out = await t.say("내일부터 나와요", [{ calls: [make({ start_date: "2026년 12월 12일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("12월 15일") && out.final.includes("로 고칠까요?"), out.final); }
    // '11월 5일'은 '1월 5일'의 근거가 아니다
    { const t = await talk(), out = await t.say("11월 5일까지만 일해요", [{ calls: [make({ end_date: "2027년 1월 5일" }, t.id)] }, {}]); assert.ok(!((await t.now(t.id)).end_date ?? "").includes("년 1월 5일"), `${(await t.now(t.id)).end_date} — ${out.final}`); }
    // 해는 손님이 말했거나 다가오는 날이어야 한다 — AI 가 붙인 엉뚱한 해를 적지 않는다
    for (const [words, value, year] of [["시작일은 1월 5일로 바꿔 주세요", "2028년 1월 5일", "2028"], ["20일부터 시작해요", "2025년 12월 20일", "2025"], ["6월 30일까지만 일해요", "2030년 6월 30일", "2030"]] as const) {
      const t = await talk(), field = words.includes("까지") ? "end_date" : "start_date"; await t.say(words, [{ calls: [make({ [field]: value }, t.id)] }, {}]); assert.ok(!((await t.now(t.id))[field] ?? "").includes(year), `${words} → ${(await t.now(t.id))[field]}`); }
    { const t = await talk(); await t.say("내년 12월 20일까지만 일해요", [{ calls: [make({ end_date: "2027년 12월 20일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).end_date ?? "").includes("2027년 12월 20일"), (await t.now(t.id)).end_date); }
    // 물어보는 말에 AI 가 지어낸 값을 권하지 않는다
    for (const [words, fields] of [["주소 좀 알려 주세요", { shop_address: "서울 강남구 역삼동 5번지" }], ["가게 이름이 뭐였죠?", { shop_name: "라라카페" }], ["시급이 얼마로 돼 있어요?", { wage: "12,000원" }]] as Array<[string, Record<string, string>]>) { const t = await talk(), out = await t.say(words, [{ calls: [make(fields, t.id)] }, { text: "네, 알려 드릴게요." }]); assert.ok(!out.final.includes(Object.values(fields)[0]!), `${words} — ${out.final}`); }
    // 글로 된 칸도 같다(주소 · 가게 이름 · 하는 일) · AI 가 바뀐 조각만 넘겼으면 적힌 값의 나머지를 붙인다
    for (const [words, fields, want] of [["주소가 합정동 2번지로 바뀌었어요", { shop_address: "서울 마포구 합정동 2번지" }, "서울 마포구 합정동 2번지"], ["가게 이름 뒤에 합정점을 붙여 주세요", { shop_name: "가나카페 합정점" }, "가나카페 합정점"], ["하는 일은 음료 만들고 계산하는 거예요", { job: "음료 만들기 · 계산" }, "음료 만들기 · 계산"], ["토요일도 나와요", { work_days: "월·수·금·토" }, "월·수·금·토 오후 2시부터 6시까지"], ["화·목으로 바꿔 주세요", { work_days: "화·목" }, "화·목 오후 2시부터 6시까지"], ["7시까지로 해 주세요", { work_days: "오후 2시부터 7시까지" }, "월·수·금 오후 2시부터 7시까지"], ["7시까지로 해 주세요", { work_days: "7시까지" }, "월·수·금 오후 2시부터 7시까지"], ["3시부터로 해 주세요", { work_days: "3시부터" }, "월·수·금 오후 3시부터 6시까지"], ["주휴일은 주말로 해 주세요", { weekly_holiday: "토요일, 일요일" }, "토요일, 일요일"]] as Array<[string, Record<string, string>, string]>) {
      const t = await talk(), [id] = Object.keys(fields) as [string], label = asks_fields.kindFields(kind).find((field) => field.id === id)!.label, out = await t.say(words, [{ calls: [make(fields, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(want), `${words} → ${(await t.now(t.id))[id]}`); assert.ok(out.final.includes(`- ${label}: `), `${words} — ${out.final}`);
      await t.say("시급 12,000원으로 올려 주세요", [{ calls: [make({ wage: "12,000원" }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(want), `되돌아감 — ${words} → ${(await t.now(t.id))[id]}`); const signed = await t.say("서명 받아 주세요", [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]); assert.equal(signed.tickets.length, 1, `${words} — ${signed.final}`); }
    for (const [words, fields, ask] of [["하는 일은 음료 만들고 계산하는 거예요", { job: "음료 제조, 계산" }, "‘업무 내용은 음료 제조, 계산’"], ["주소가 옆 건물로 바뀌었어요", { shop_address: "서울 마포구 합정동 3번지" }, ""], ["가게 이름을 영어로 바꿔 주세요", { shop_name: "GANA CAFE" }, ""]] as Array<[string, Record<string, string>, string]>) {
      const t = await talk(), [[id, value]] = Object.entries(fields) as [[string, string]], old = (await t.now(t.id))[id], out = await t.say(words, [{ calls: [make(fields, t.id)] }, { text: "고쳤어요." }]); assert.equal((await t.now(t.id))[id], old, `근거 없는 값을 적지 않는다 — ${words}`); assert.ok(!out.final.includes("고쳤어요") && out.final.includes(ask || value), `${words} — ${out.final}`); }
    // 지어낸 값 · 한 조각만 넘긴 값('7시까지')으로 적힌 값을 덮지 않는다
    for (const [words, fields] of [["고마워요", { work_days: "화·목 오전 9시부터 1시까지" }], ["고마워요", { work_days: "월·수 오후 2시부터 6시까지" }], ["고마워요", { start_date: "2027년 1월 3일" }], ["고마워요", { job: "청소" }], ["6시 말고 7시까지예요", { work_days: "월·수·금 오후 2시부터 9시까지" }], ["6시 말고 7시까지예요", { work_days: "월·수·금 오전 7시부터 6시까지" }], ["토요일도 일하기로 했어요", { work_days: "월·수·금·토·일 오후 2시부터 6시까지" }], ["월급은 25일에 줄게요", { pay_day: "매달 5일" }], ["6시 말고 7시까지예요", { work_days: "7시까지" }], ["화·목 2시부터 7시까지로 바꿔 주세요", { work_days: "7시까지" }]] as Array<[string, Record<string, string>]>) {
      const t = await talk(), [[id, value]] = Object.entries(fields) as [[string, string]]; await t.say(words, [{ calls: [make(fields, t.id)] }, {}]); assert.ok(!((await t.now(t.id))[id] ?? "").replace(/[\s,·]/g, "").startsWith(value.replace(/[\s,·]/g, "")) , `${words} → ${(await t.now(t.id))[id]}`); }
    // 손님이 말하지 않은 칸의 지어낸 값은 적지도, 권하지도 않는다 — 다른 칸은 그대로 고치고 카드도 그대로
    for (const [words, fields, bad] of [["시작일을 12월 20일로 바꿔 주세요", { start_date: "12월 20일", wage: "15,000원" }, "15,000"], ["주휴일은 토요일로 바꿔 주세요", { weekly_holiday: "토요일", wage: "9,000원", work_days: "월·수·금·토 오후 2시부터 6시까지" }, "월·수·금·토"], ["시급은 12,000원으로 해 주세요", { wage: "12,000원", start_date: "2027년 1월 7일" }, "1월 7일"], ["월급은 25일에 줄게요", { pay_day: "매달 25일", start_date: "12월 25일" }, "12월 25일"]] as Array<[string, Record<string, string>, string]>) {
      const t = await talk(), out = await t.say(words, [{ calls: [make(fields, t.id)] }, {}]), now = await t.now(t.id); assert.ok(!Object.values(now).some((value) => value.includes(bad)) && !out.final.includes("고치지 않았어요"), `${words} — ${JSON.stringify(now)} — ${out.final}`); assert.notDeepEqual(now, {}); const signed = await t.say("서명 받아 주세요", [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}]); assert.equal(signed.tickets.length, 1, `${words} — ${signed.final}`); }
    { const t = await talk(), out = await t.say("고마워요", [{ calls: [make({ job: "서빙 업무", start_date: "2026년 12월 15일", work_days: "월·수·금 14시~18시", pay_day: "10일" }, t.id)] }, { text: "네, 언제든 말씀해 주세요." }]); assert.ok(!out.final.includes("고치지 않았어요"), `같은 뜻의 값에 괜히 알리지 않는다 — ${out.final}`); }
  });

  await rule("6-15) 적힌 값이 먼저다 — 바뀌는 폭('3일 당겨')은 값이 아니라 셈할 거리다 · '가게가 요즘 바빠서 …'는 가게 이름이 아니다 · 적힌 값을 바꾸는 근거는 그 값을 적은 뒤에 한 말이다 · 코드가 읽어 바꾼 값은 보인다 · 지나가는 이야기로 서명을 붙잡지 않는다", async () => {
    const label = (id: string) => asks_fields.kindFields(kind).find((field) => field.id === id)!.label, two = [{ calls: [sign] }, { calls: [{ ...sign, id: "s2" }] }, {}];
    // 폭 — AI 가 셈해 넘긴 값이 코드가 셈한 값과 같으면 적고 보인다 · 폭을 값으로 넘기거나 틀리게 셈하면 적지 않는다 · AI 가 칸을 넘기지 않아도 폭이 값으로 적히지 않는다
    for (const [first, words, id, right, wrong, old] of [["", "월급날을 3일 당겨 주세요", "pay_day", "매달 7일", ["3일", "매달 3일", "13일"], "10일"], ["", "월급날 이틀 늦춰 주세요", "pay_day", "12일", ["2일", "8일"], "10일"], ["", "시작일을 5일 늦춰 주세요", "start_date", "2026년 12월 20일", ["12월 5일", "2026년 12월 5일", "12월 10일"], "12월 15일"], ["", "시작일을 일주일 미뤄 주세요", "start_date", "12월 22일", ["12월 7일", "12월 8일"], "12월 15일"], ["쉬는 시간은 30분이에요", "쉬는 시간을 10분 늘려 주세요", "break_time", "40분", ["10분", "20분"], "30분"], ["쉬는 시간은 30분이에요", "쉬는 시간 10분만 줄여 주세요", "break_time", "20분", ["10분", "40분"], "30분"], ["쉬는 시간은 30분이에요", "휴게시간 10분 더 줄게요", "break_time", "40분", ["10분"], "30분"]] as Array<[string, string, string, string, string[], string]>) {
      const open = async () => { const t = await talk(); if (first) await t.say(first, [{ calls: [make({ [id]: old }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(old), `${first} → ${(await t.now(t.id))[id]}`); return t; };
      const t = await open(), out = await t.say(words, [{ calls: [make({ [id]: right }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(right.replace(/^매달 /, "")) && out.final.includes(`- ${label(id)}: `), `${words} · ${right} → ${(await t.now(t.id))[id]} — ${out.final}`);
      await t.say("주휴일은 월요일로 바꿔 주세요", [{ calls: [make({ weekly_holiday: "월요일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(right.replace(/^매달 /, "")), `되돌아감 — ${words} → ${(await t.now(t.id))[id]}`); const signed = await t.say("서명 받아 주세요", two); assert.equal(signed.tickets.length, 1, `${words} — ${signed.final}`);
      for (const value of [...wrong, ""]) { const u = await open(), said = await u.say(words, [{ calls: [make(value ? { [id]: value } : {}, u.id)] }, {}]); assert.ok(((await u.now(u.id))[id] ?? "").includes(old), `${words} · ${value || "넘기지 않음"} → ${(await u.now(u.id))[id]} — ${said.final}`); }
      // AI 가 고치지 않고 서명만 부르면 옛 값으로 카드를 내지 않는다
      { const u = await open(), only = await u.say(`${words}. 서명 받아 주세요`, two); assert.ok(only.tickets.length === 0 && only.final.includes(`${label(id)}: `), `${words} · 서명만 — ${only.final}`); }
    }
    { const t = await talk(); await t.say("월급날을 3일로 당겨 주세요", [{ calls: [make({ pay_day: "매달 3일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).pay_day ?? "").includes(" 3일"), `'3일로'는 새 값 — ${(await t.now(t.id)).pay_day}`); }
    // 가게 이야기 — 가게 이름이 그대로이고, AI 가 바르게 읽은 다른 칸은 적힌다
    for (const [words, fields] of [["가게가 요즘 바빠서 토요일도 나오기로 했어요", { work_days: "월·수·금·토 오후 2시부터 6시까지" }], ["가게가 서교동 5번지로 이사했어요", { shop_address: "서울 마포구 서교동 5번지" }], ["가게는 그대로고 대표만 김철수로 바뀌었어요", { owner_name: "김철수" }], ["가게가 일요일에 쉬어서 주휴일은 그대로 일요일이에요", {}], ["가게가 넓어요", {}], ["우리 가게는 10시에 열어요", {}], ["매장이 바빠졌어요. 시급은 12,000원으로 올려 주세요", { wage: "12,000원" }]] as Array<[string, Record<string, string>]>) {
      const t = await talk(), out = await t.say(words, [{ calls: [make(fields, t.id)] }, { text: "네." }]), now = await t.now(t.id); assert.ok((now.shop_name ?? "").startsWith("가나카페"), `${words} → 상호 ${now.shop_name}`); for (const [id, value] of Object.entries(fields)) assert.ok((now[id] ?? "").includes(value), `${words} → ${id} ${now[id]} — ${out.final}`);
      const signed = await t.say("서명 받아 주세요", two); assert.equal(signed.tickets.length, 1, `${words} — ${signed.final}`); assert.ok(((await t.now(t.id)).shop_name ?? "").startsWith("가나카페"), `서명할 때 — ${words} → ${(await t.now(t.id)).shop_name}`); }
    // 바꾼 뒤에 AI 가 옛 값을 다시 넘겨도 되돌아가지 않는다 · 손님이 되돌려 달라고 하면 되돌리거나 묻는다
    for (const [words, id, value, back, again] of [["시급 12,000원으로 올려 주세요", "wage", "12,000원", "11,000원", "시급은 다시 11,000원으로 해 주세요"], ["시급 1,000원 올려 주세요", "wage", "12,000원", "11,000원", "시급은 다시 11,000원으로 해 주세요"], ["20일부터 시작해요", "start_date", "12월 20일", "12월 15일", "시작일은 다시 12월 15일로 해 주세요"], ["6시 말고 7시까지예요", "work_days", "월·수·금 오후 2시부터 7시까지", "월·수·금 오후 2시부터 6시까지", "다시 6시까지로 해 주세요"], ["금요일은 빼 주세요", "work_days", "월·수 오후 2시부터 6시까지", "월·수·금 오후 2시부터 6시까지", "금요일도 다시 넣어 주세요"], ["가게 이름은 다라카페예요", "shop_name", "다라카페", "가나카페", "가게 이름은 다시 가나카페로 해 주세요"]] as Array<[string, string, string, string, string]>) {
      const t = await talk(); await t.say(words, [{ calls: [make({ [id]: value }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(value), `${words} → ${(await t.now(t.id))[id]}`); await t.say("주휴일은 월요일로 바꿔 주세요", [{ calls: [make({ weekly_holiday: "월요일", [id]: back }, t.id)] }, {}]);
      assert.ok(((await t.now(t.id))[id] ?? "").includes(value), `옛 값으로 돌아감 — ${words} → ${(await t.now(t.id))[id]}`); await t.say(again, [{ calls: [make({ [id]: back }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(back), `되돌려 달라고 했다 — ${again} → ${(await t.now(t.id))[id]}`); }
    // 두 직원 — 누구 것인지 말하지 않은 말('시급 12,000원으로 바꿔 주세요')도 '김민지 거요'라고 답하면 그 사람 계약서의 근거다
    { const t = await talk(); await t.say(T2.replace("김민지", "이수진").replace("11,000원", "10,900원"), [{ calls: [{ id: "lee", name: "make_document", input: { title: "이수진 근로계약서", format: "docx", request: "근로계약서 만들기", artifact_id: "new", fields: { worker_name: "이수진", wage: "10,900원" } } }] }, {}]);
      await t.say("시급 12,000원으로 바꿔 주세요", [{ text: "누구 계약서를 고칠까요?" }]); const out = await t.say("김민지 거요", [{ calls: [make({ wage: "12,000원" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).wage ?? "").includes("12,000원"), out.final); }
    // 새 직원의 조건('한 명 더 뽑았어요. 시급 10,500원이에요')은 앞 직원 계약서의 근거가 아니다 — '김민지 계약서요'라고 답해도
    { const t = await talk(); await t.say("한 명 더 뽑았어요. 시급 10,500원이에요", [{ text: "김민지 님 계약서를 고칠까요, 새로 만들까요?" }]); const out = await t.say("김민지 계약서요", [{ calls: [make({ wage: "10,500원" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).wage ?? "").includes("11,000원"), `${(await t.now(t.id)).wage} — ${out.final}`); }
    // 옛 값을 다시 넘긴 것뿐이면 손님께 묻지도 않는다 · '원래대로 · 그 칸 이름'이면 묻거나 적는다
    { const t = await talk(); await t.say("시작일은 12월 20일로 미뤄 주세요", [{ calls: [make({ start_date: "12월 20일" }, t.id)] }, {}]); const out = await t.say("하는 일에 설거지도 넣어 주세요", [{ calls: [make({ job: "서빙, 설거지", start_date: "12월 15일" }, t.id)] }, {}]); assert.ok(!out.final.includes("고칠까요?") && ((await t.now(t.id)).start_date ?? "").includes("12월 20일") && ((await t.now(t.id)).job ?? "").includes("설거지"), out.final);
      const back = await t.say("시작일은 원래대로 해 주세요", [{ calls: [make({ start_date: "12월 15일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("12월 15일") || back.final.includes("12월 15일’로 고칠까요?"), back.final); }
    // 우리가 물은 값에 '네' — AI 가 다르게 넘겨도 물은 값이 답이다 · '아니요 · 그냥 두세요'면 다시 묻지 않고 적힌 값 그대로 서명으로
    for (const [answer, want, cards] of [["네", "7시까지", 1], ["네 그렇게 해 주세요", "7시까지", 1], ["그냥 두세요", "6시까지", 1], ["아니요 그대로요", "6시까지", 1]] as Array<[string, string, number]>) for (const ai of ["월·수·금 오후 2시부터 8시까지", "월·수·금 오후 2시부터 7시까지"]) {
      if (want === "6시까지" && ai.includes("8시")) continue;
      const t = await talk(), asked = await t.say("한 시간 늦게 끝나요", [{ calls: [make({ work_days: "월·수·금 오후 2시부터 7시까지" }, t.id)] }, {}]); assert.ok(asked.final.includes("7시까지’로 고칠까요?"), asked.final); const out = await t.say(answer, [{ calls: [make({ work_days: ai }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).work_days ?? "").includes(want) && !out.final.includes("고칠까요?"), `${answer} · ${ai} → ${(await t.now(t.id)).work_days} — ${out.final}`); assert.equal((await t.say("서명 받아 주세요", two)).tickets.length, cards, `${answer} · ${ai} 뒤 서명`); }
    // 코드가 읽은 시각만으로 요일이 사라지지 않는다 · 낮 열두 시를 넘는 '10시부터 2시까지'는 오전 · 오후가 정해져 있다
    for (const value of ["", "월·수·금 오전 10시부터 오후 2시까지"]) { const t = await talk(); await t.say("가게는 10시에 열어서 민지는 10시부터 2시까지 일해요", [{ calls: [make(value ? { work_days: value } : {}, t.id)] }, {}]); const now = (await t.now(t.id)).work_days ?? ""; assert.ok(now.includes("월·수·금") && now.includes("10시부터") && (!value || now === value), now); }
    // 앞서 말했는데 AI 가 놓친 값은 나중에 넘겨도 적힌다
    { const t = await talk(); await t.say("시급은 12,000원으로 해야겠네요", [{ text: "네." }]); await t.say("고쳐 주세요", [{ calls: [make({ wage: "12,000원" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).wage ?? "").includes("12,000원"), (await t.now(t.id)).wage); }
    // 날짜 — 달이 다른 날은 근거가 아니다 · AI 가 틀리게 셈했으면 코드가 셈한 날로 묻는다 · 지난달에 한 '다음 달'을 다시 셈하지 않는다
    for (const [words, value, ask] of [["시작일은 다음 달 5일로 미뤄 주세요", "2026년 12월 5일", "2027년 1월 5일"], ["내일부터 나와요", "2026년 12월 12일", "2026년 12월 11일"], ["시작일은 1월 20일로 해 주세요", "2026년 12월 20일", ""]] as const) { const t = await talk(), out = await t.say(words, [{ calls: [make({ start_date: value }, t.id)] }, {}]), now = (await t.now(t.id)).start_date ?? ""; assert.ok(!now.includes(value), `${words} → ${now}`); if (ask) assert.ok(now.includes("12월 15일") && out.final.includes(`‘근로 시작일은 ${ask}’로 고칠까요?`), `${words} — ${out.final}`); }
    { const t = await talk(), out = await t.say("일 년만 할게요", [{ calls: [make({ end_date: "2027년 12월 14일" }, t.id)] }, {}]); assert.ok(out.final.includes("‘근로 종료일은 2027년 12월 14일’로 고칠까요?"), `일 년만 — ${out.final}`); await t.say("네", [{ calls: [make({ end_date: "2027년 12월 14일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).end_date ?? "").includes("2027년 12월 14일"), (await t.now(t.id)).end_date); }
    { const t = await talk(); await t.say("다음 달 5일부터 나와요", [{ calls: [make({ start_date: "2027년 1월 5일" }, t.id)] }, {}]); await t.say("월급날은 15일로요", [{ calls: [make({ pay_day: "매달 15일", start_date: "2027년 2월 5일" }, t.id)] }, {}], "2027-01-03T03:00:00Z"); assert.ok(((await t.now(t.id)).start_date ?? "").includes("1월 5일"), `지난달의 '다음 달' → ${(await t.now(t.id)).start_date}`); }
    { const t = await talk(); await t.say("민지가 내일배움카드 있대요", [{ calls: [make({ start_date: "12월 11일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).start_date ?? "").includes("12월 15일"), (await t.now(t.id)).start_date); }
    // 칸 이름 없이 말한 요일 · 시각('토요일도 나와요. 서명 받아 주세요') — AI 가 서명만 부르면 한 번 더 읽게 한다. 고치면 고친 계약서로, 읽고도 서명을 부르면 지금 적힌 값을 카드 곁에 보인다
    for (const [words, id, value] of [["토요일도 나와요", "work_days", "월·수·금·토 오후 2시부터 6시까지"], ["7시까지 일해요", "work_days", "월·수·금 오후 2시부터 7시까지"], ["근무는 화목이에요", "work_days", "화·목 오후 2시부터 6시까지"], ["시작일을 20일로 할 수 있어요?", "start_date", "12월 20일"]] as const) {
      { const t = await talk(), out = await t.say(`${words}. 서명 받아 주세요`, [{ calls: [sign] }, { calls: [make({ [id]: value }, t.id)] }, {}]); assert.ok(((await t.now(t.id))[id] ?? "").includes(value) && out.tickets.length === 1, `${words} → ${(await t.now(t.id))[id]} — ${out.final}`); }
      { const t = await talk(), out = await t.say(`${words}. 서명 받아 주세요`, two); assert.ok(out.tickets.length === 1 && out.final.includes(`- ${label(id)}: `), `${words} · 읽고도 서명 — ${out.final}`); }
      { const t = await talk(), out = await t.say(`${words}. 서명 받아 주세요`, [{ calls: [sign] }, {}]); assert.ok(out.tickets.length === 0 && out.final.includes(`- ${label(id)}: `) && out.final.includes("이대로 서명 받아 줘"), `${words} · 답이 없음 — ${out.final}`); }
    }
    // 앞 차례에 한 말도 같다 — AI 가 '네'라고만 하고 고치지 않았다. 한 번 보인 뒤에는 다시 보이지 않는다
    { const t = await talk(); await t.say("토요일도 나와요", [{ text: "네, 알겠어요." }]); const out = await t.say("서명 받아 주세요", two); assert.ok(out.tickets.length === 1 && out.final.includes("- 근무 요일 · 시간: "), `앞 차례 — ${out.final}`); const next = await t.say("서명 받아 주세요", [{ calls: [sign] }, {}]); assert.ok(next.tickets.length === 1 && !next.final.includes("근무 요일"), `되풀이 — ${next.final}`); }
    { const t = await talk(); await t.say("토요일도 나와요", [{ text: "네, 알겠어요." }]); const out = await t.say("서명 받아 주세요", [{ calls: [sign] }, { calls: [make({ work_days: "월·수·금·토 오후 2시부터 6시까지" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).work_days ?? "").includes("월·수·금·토") && out.tickets.length === 1, `앞 차례 · 고침 — ${out.final}`); }
    // 말한 대로 적혔으면 다시 보이지 않는다(그 앞에 한 옛 값 때문에도)
    for (const [words, id, value] of [["월급날은 25일로 바꿔 주세요", "pay_day", ""], ["시작일은 12월 20일로 해 주세요", "start_date", "2026년 12월 20일"], ["금요일은 빼 주세요", "work_days", "월·수 오후 2시부터 6시까지"]] as const) { const t = await talk(); await t.say(words, [{ calls: [make(value ? { [id]: value } : {}, t.id)] }, {}]); const out = await t.say("서명 받아 주세요", [{ calls: [sign] }, {}]); assert.ok(out.tickets.length === 1 && !out.final.includes(label(id)), `${words} — ${out.final}`); }
    //   약속 이야기에 든 요일('밥값은 주말에만')은 근무 요일이 아니다
    { const t = await talk(), said = "밥값은 주말에만 주기로 했어요"; await t.say(said, [{ calls: [make({ extra: { value: "밥값 주말에만 지급", said: [said] } } as never, t.id)] }, {}]); const out = await t.say("서명 받아 주세요", two); assert.ok(out.tickets.length === 1 && out.final.includes("밥값 주말에만") && !out.final.includes("근무 요일"), out.final); }
    //   고친 차례에 서명 카드가 저절로 따라 나올 때도 같다
    { const t = await talk(); await t.say("서명 받아 주세요", [{ text: "월급날은 언제예요?" }]); const out = await t.say("월급날은 25일로 바꿔 주세요", [{ calls: [make({ pay_day: "매달 25일" }, t.id)] }, {}]); assert.ok(((await t.now(t.id)).pay_day ?? "").includes("25일") && !out.final.includes("적혀 있어요"), `고친 차례 — ${out.final}`); }
    for (const words of ["서명 받아 주세요", "월수금 2시부터 6시까지 맞아요. 서명 받아 주세요", "가게에서 만나서 할게요. 서명 받아 주세요"]) { const t = await talk(), out = await t.say(words, [{ calls: [sign] }, {}]); assert.ok(out.tickets.length === 1 && !out.final.includes("근무 요일"), `${words} — ${out.final}`); }
    // 지나가는 이야기 — 서명 카드를 붙잡지 않는다. 부탁이면 붙잡는다
    for (const [words, cards] of [["요즘 최저시급이 10,030원이라던데 맞나요?", 1], ["전에 일하던 데서는 시급 10,000원 받았대요", 1], ["시급을 12,000원으로 올릴까 고민 중이에요", 1], ["시급은 12,000원으로 올려 주세요", 0], ["최저시급이 올랐다던데 시급은 12,000원으로 해 주세요", 0],
      ["옆 가게는 시급 13,000원 준대요", 1], ["월급날이 25일인 가게도 많대요", 1], ["작년에는 시급 9,860원이었어요", 1],
      // 이야기 투로 말해도 이 계약의 값을 정한 말이면 붙잡는다
      ["고민하다가 시급 12,000원으로 정했어요", 0], ["월급날은 25일이라고 전해 들었어요 그걸로요", 0], ["시작일은 12월 20일이래요", 0], ["시작일을 이틀 미뤄야 한대요", 0], ["쉬는 시간은 30분이어야 한대요", 0], ["최저시급이 올랐다던데 시급은 12,000원이에요", 0]] as Array<[string, number]>) { const t = await talk(); await t.say(words, [{ text: "네." }]); const out = await t.say("서명 받아 주세요", two); assert.equal(out.tickets.length, cards, `${words} — ${out.final}`); }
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
