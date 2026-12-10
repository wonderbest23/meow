import assert from "node:assert/strict";

/*
 * 규칙 — 서명할 문서의 칸은 표 한 곳(data/talk/document-asks.json kinds[].fields): 묻는 목록 · 빈 칸 검사 · 대화 → 문서 칸 옮기기가 같은 표를 읽는다.
 *   1) 빈 칸 검사가 물을 수 있는 칸은 모두 묻는 목록에 있다 · 서명에 꼭 필요하지 않은 칸(연락처 …)은 막지 않는다
 *   2) 손님이 이 대화에서 준 값은 모두 문서에 들어가고 다시 묻지 않는다 — AI 가 make_document fields 로 넘기고(손님이 말한 값만), 비면 코드가 손님 말에서 찾아 넣는다
 *   3) 문서를 만들거나 고친 차례에는 늘 그 문서 카드 — 빈 칸을 묻는 차례에도. 묻는 칸은 정말 빈 칸만
 *   4) 목록 네 가지를 다 받은 차례는 문서 카드('서명할 문서예요.') + 서명 카드로 끝나고, 더 묻지 않는다
 * 2026-12-10 손님 대화 점검 15차 23(운영 rev fd40c344 — #857 의 가짜 AI 시험은 통과했는데 운영에서 실패):
 *   1차례 "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요" → 코드가 쓴 4가지 목록(괜찮음)
 *   2차례 이름 · 시급 · 요일 · 시간 · 시작일 · 가게 이름 · 대표자 · 가게 주소를 모두 줌 →
 *     "서명 링크를 만들려면 근로계약서의 비어 있는 칸(상호, 대표자 성명, 사업장 주소, 연락처)을 채워야 해요. 알려 주시겠어요?" 한 문장 · 문서 카드 없음 · 서명 카드 없음
 *   까닭: 모음함 맨 위에 13 · 14차 점검이 같은 이름 · 시급 · 시간으로 만든 계약서(사업장 칸 · 연락처 '확인 필요')가 있었다. 서명할 문서를 고를 때(freshSignDocument)
 *     이번 말의 조건을 숫자와 '이름은 ○○'로만 보았으니 그 예전 문서가 '조건을 다 담았다'가 되어 다시 쓰였고, 빈 칸 검사는 그 문서의 '확인 필요' 칸을 모두(묻지 않은 연락처까지) 물었고,
 *     예전 문서라서 문서 카드도 내지 않았다. #857 시험의 예전 문서는 시급 · 시간이 비어 있어서(OLDER) 늘 새로 만드는 길만 돌았다 — 이 시험의 예전 문서는 운영 그대로 조건을 담고 사업장만 빈 문서다.
 * 칸(실제 AI 0 · 진짜 엔진 runTalkTurn + 가짜 AI 가 실제 도구 부름을 다시 함 + 진짜 결과물 저장소 · 자체 서명 링크):
 *   {운영 2차례 글 · 다른 말 순서 · 말씨 7가지 · 두 말에 나눠 줌} × {AI 가 바로 request_signature · make_document(부탁 글에 사업장 빠짐 · fields 없음) · make_document(fields 넘김)}
 *   × {작성자가 칸을 모두 '확인 필요'로 · 부탁 글을 문단에 옮김} · 사업장을 안 준 차례(빈 칸 질문 + 문서 카드)
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T1 = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";
const T2_PROD = "알바생 이름은 김민지이고, 시급 11,000원에 월·수·금 오후 2시부터 6시까지 일해요. 12월 15일부터 시작해요. 가게 이름은 민지네커피, 대표자는 박서연, 가게 주소는 서울 마포구 월드컵로 10이에요.";
/** 16차 23: 서명 카드는 법이 적으라고 한 칸(근로기준법 제17조 · 기간제법 제17조 …)을 모두 받은 차례에만 — 이 시험의 말씨는 끝에 나머지 칸(REST)을 같이 준다(scripts/rule-sign-doc-ready.test.ts) */
const REST = "하는 일은 서빙이에요. 월급날은 매달 10일, 계좌이체로 줘요. 쉬는 시간 없음. 주휴일은 일요일. 끝나는 날은 정하지 않았어요.";
const T2_NO_SHOP = `이름은 김민지이고, 시급 11,000원에 월·수·금 오후 2시부터 6시까지 일해요. 12월 15일부터 시작해요. ${REST}`;
const SHOP_ONLY = "가게는 민지네커피예요. 대표자 박서연, 주소 서울 마포구 월드컵로 10";
/** 받은 값 — 견줄 때는 빈칸 · 쉼표 · 가운뎃점을 뺀다 */
const WANT = { worker_name: "김민지", wage: "11000원", start_date: "12월15일", shop_name: "민지네커피", owner_name: "박서연", shop_address: "서울마포구월드컵로10" };
/** 운영 2차례 글 + 말 순서 · 말씨가 다른 여섯 이상 + 두 말에 나눠 준 것 */
const SAYINGS: Array<{ name: string; lines: string[] }> = [
  { name: "운영 15차 23 그대로", lines: [`${T2_PROD} ${REST}`] },
  { name: "상호는 … 사장은 … 주소: …", lines: ["상호는 민지네커피고 사장은 박서연이에요. 주소: 서울 마포구 월드컵로 10. 일할 분은 김민지, 시급은 11,000원이고 월수금 14시~18시 근무, 시작일은 12월 15일이에요."] },
  { name: "'/'로 가른 쪽글", lines: ["주소: 서울 마포구 월드컵로 10 / 상호: 민지네커피 / 대표: 박서연 / 근로자 김민지 / 시급 11000원 / 매주 월, 수, 금 오후 2시~6시 / 12월 15일 첫 출근"] },
  { name: "합니다체 · 사업장 먼저", lines: ["사업장 주소는 서울 마포구 월드컵로 10, 대표자 성명은 박서연, 상호명은 민지네커피입니다. 김민지 씨가 12월 15일부터 월·수·금 오후 2시부터 6시까지 시급 11,000원으로 일해요."] },
  { name: "가게 정보 먼저 · 두 말", lines: ["가게 이름: 민지네커피, 사장님 이름: 박서연, 가게 주소: 서울 마포구 월드컵로 10", "김민지가 일해요. 시급 11,000원, 월·수·금 2시~6시, 12월 15일부터예요."] },
  { name: "조건 · 가게를 두 말에 나눠", lines: [T2_NO_SHOP, SHOP_ONLY] },
  { name: "'…라는 가게' · '제 이름은'", lines: ["민지네커피라는 가게를 하고 있고 제 이름은 박서연이에요. 가게 주소는 서울 마포구 월드컵로 10이고요. 알바생은 김민지, 시급 11,000원, 월수금 오후 2시~6시, 12월 15일부터 일해요."] },
  { name: "대표자 · 주소를 앞에, 이름은 뒤에", lines: ["대표는 박서연이고 가게는 민지네커피, 위치는 서울 마포구 월드컵로 10이에요. 12월 15일부터 일할 사람은 김민지예요. 시간당 11,000원, 월·수·금 오후 2시~6시."] },
];

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const asks = await import("../lib/integrations/document-asks");
  const follow = await import("../lib/integrations/sign-follow");
  const fields = await import("../lib/integrations/document-fields");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Spec = import("../lib/artifacts/types").DocSpec;
  const kind = asks.DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
  const table = fields.kindFields(kind);
  const flat = (text: string) => text.replace(/[\s,·]/g, "");

  /** 운영 13 · 14차 점검이 만든 계약서 그대로의 모양 — 근로 조건은 담았고 사업장 칸 · 연락처는 '확인 필요' */
  const OLDER_PROD: Spec = { title: "김민지 근로계약서", sections: [
    { title: "근로 조건", blocks: [{ type: "paragraph", text: "근로계약서 — 이름은 김민지이고, 시급 11,000원에 월·수·금 오후 2시부터 6시까지 일해요. 12월 15일부터 시작해요." }, { type: "table", columns: ["항목", "내용"], rows: [["근로자 성명", "김민지"], ["시급", "11,000원"], ["근무 요일 · 시간", "월·수·금 오후 2시~6시"], ["근로 시작일", "12월 15일"]] }] },
    { title: "사업주", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["상호", "확인 필요"], ["대표자 성명", "확인 필요"], ["사업장 주소", "확인 필요"], ["연락처", "확인 필요"]] }] },
  ] } as Spec;
  /** 작성자(가짜 AI) 둘 — 칸을 모두 '확인 필요'로 두는 작성자(가장 나쁜 경우) · 부탁 글을 문단에 옮기고 칸은 '확인 필요'로 두는 작성자. 둘 다 연락처 칸이 있다 */
  const ROWS = ["근로자 성명", "시급", "근무 요일 · 시간", "근로 시작일", "상호", "대표자 성명", "사업장 주소", "연락처"];
  const authors = {
    blank: { async miniapp() { return null; }, async document(ask: { title: string }): Promise<Spec> { return { title: ask.title, sections: [{ title: "근로 조건", blocks: [{ type: "table", columns: ["항목", "내용"], rows: ROWS.map((row) => [row, "확인 필요"]) }] }] } as Spec; } },
    copy: { async miniapp() { return null; }, async document(ask: { title: string; brief: string }): Promise<Spec> { return { title: ask.title, sections: [{ title: "근로 조건", blocks: [{ type: "paragraph", text: ask.brief.split("\n[칸]")[0]! }, { type: "table", columns: ["항목", "내용"], rows: ROWS.map((row) => [row, "확인 필요"]) }] }] } as Spec; } },
  };

  type Card = { kind?: string; mode?: string; artifactId?: string; question?: string; line?: string };
  type Step = { text?: string; calls?: Array<{ id: string; name: string; input: Record<string, unknown> }> };
  const step = (calls: Step["calls"] = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
  const OWNER = "o".repeat(64);
  async function world(author: keyof typeof authors, older: Spec | null) {
    let n = 0;
    const store = new MemoryArtifactStore(() => new Date(Date.UTC(2026, 11, 10, 3, 0, n)), () => `doc${++n}`.padEnd(12, "0"));
    if (older) await store.create(OWNER, { kind: "document", title: older.title, planId: null, format: "docx", content: { kind: "document", format: "docx", spec: older }, note: "앞 점검" });
    const tickets: Array<{ artifactId: string; title: string }> = [];
    const integrations = {
      ownSign: true, canText: false, texting: async () => null, templates: async () => [], signing: async () => null, textTicket: async () => "x",
      document: async (ref: string) => { const rows = (await store.list(OWNER)).filter((row) => row.kind === "document"); const row = ref === "latest" ? rows[0] : rows.find((item) => item.id === ref); return row ? { artifactId: row.id, version: row.version, title: row.title } : null; },
      signTicket: async (spec: { artifactId: string; title: string }) => { tickets.push(spec); return `ticket-${tickets.length}`; },
    };
    const history: Array<{ role: "user" | "assistant"; text: string }> = [];
    const turn = async (message: string, script: Step[]) => {
      const events: Array<{ type: string; text?: string; card?: Card }> = [];
      const said = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
      const context = { ownerHash: OWNER, planId: null, said, history: [...history], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => new Date("2026-12-10T03:00:00Z"), emit: (event: never) => events.push(event),
        artifacts: { store, author: authors[author], image: null }, integrations } as unknown as Ctx;
      let at = 0, calls = 0;
      const model = async (request: { onText: (text: string) => void }) => { calls += 1; const next = script[at++] ?? {}; if (next.text) request.onText(next.text); return step(next.calls); };
      const before = tickets.length;
      await runTalkTurn({ message, history: [...history], state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 5 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      history.push({ role: "user", text: message }, { role: "assistant", text: final });
      const cards = events.filter((event) => event.type === "card").map((event) => event.card!);
      return { final, calls, signCards: cards.filter((card) => card.kind === "outbound" && card.mode === "sign"), docCards: cards.filter((card) => card.kind === "artifact"), tickets: tickets.slice(before) };
    };
    return { store, turn };
  }
  const specOf = async (store: InstanceType<typeof MemoryArtifactStore>, id: string) => { const version = await store.version(OWNER, id); return version?.content.kind === "document" ? version.content.spec : null; };
  /** 2차례(마지막 말) AI 대본 — 운영처럼 바로 request_signature · make_document(부탁 글을 줄여 사업장이 빠짐 · fields 없음) · make_document(fields 넘김) */
  const scripts = (signer: string): Record<string, Step[]> => ({
    rush: [{ text: `${signer} 님 조건으로 서명 요청을 준비할게요.`, calls: [{ id: "s1", name: "request_signature", input: { document: "latest", signer_name: signer } }] }, { text: "이대로 서명 링크를 만들까요?" }],
    make: [{ text: "계약서를 만들고 서명 링크를 준비할게요.", calls: [{ id: "m1", name: "make_document", input: { title: `${signer} 근로계약서`, format: "docx", request: `${signer} 알바 근로계약서. 시급과 근무 시간은 손님이 말한 대로.` } }] }, { text: "카드에서 서명 링크 만들기를 눌러 주세요." }],
    fields: [{ text: "계약서를 만들게요.", calls: [{ id: "m2", name: "make_document", input: { title: `${signer} 근로계약서`, format: "docx", request: "근로계약서", fields: { worker_name: "김민지", wage: "11,000원", shop_name: "민지네커피", owner_name: "김사장", shop_address: "서울 마포구 월드컵로 10" } } }] }, { text: "" }],
  });
  // 16차 23: 빈 칸 질문은 번호 목록 — 사업장 세 칸이 모두 비면 묻는 목록의 그 줄 그대로
  const BLANKS_SHOP = follow.SIGN_NEEDS.blanks.replace("{n}", "1").replace("{list}", `1. ${kind.asks.find((ask) => /가게 이름/.test(ask))}`);

  await rule("1) 한 표 — 빈 칸 검사가 물을 수 있는 칸은 모두 묻는 목록에 · 서명에 꼭 필요하지 않은 칸(연락처 · 생년월일 …)은 막지 않는다", () => {
    assert.ok(table.length >= kind.asks.length, "칸 표가 있다");
    for (const field of table) {
      if (field.required) assert.ok(Number.isInteger(field.ask) && field.ask! >= 1 && field.ask! <= kind.asks.length, `${field.label}: 묻는 목록 번호 ${field.ask}`);
      else assert.equal(field.ask, null, `${field.label}: 꼭 필요하지 않은 칸은 묻는 목록에 없다`);
    }
    for (let index = 1; index <= kind.asks.length; index++) assert.ok(table.some((field) => field.required && field.ask === index), `목록 ${index}. ${kind.asks[index - 1]} 에 칸이 없다`);
    // 빈 칸 검사가 내는 이름은 모두 required 칸 이름(= 묻는 목록에 있는 칸)
    // 16차 23: 꼭 필요한 칸은 법이 적으라고 한 칸 모두(업무 · 지급일 · 지급 방법 · 휴게 · 주휴일 · 종료일이 늘었다) — 문서에 그 칸 줄을 모두 '확인 필요'로 둔다
    const everyBlank: Spec = { title: "근로계약서", sections: [{ title: "s", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [...new Set([...ROWS, ...table.filter((field) => field.required).map((field) => field.label)]), "생년월일", "근로자 주소", "휴대폰 번호", "사업주 연락처"].map((row) => [row, "확인 필요"]) }, { type: "paragraph", text: "근로자 연락처: 확인 필요" }] }] } as Spec;
    const required = table.filter((field) => field.required).map((field) => field.label);
    assert.deepEqual(follow.blankFields(everyBlank, kind), required, "물을 수 있는 칸 = required 칸");
    assert.deepEqual(follow.blankFields(OLDER_PROD, kind), ["상호", "대표자 성명", "사업장 주소"], "운영 예전 문서 — 연락처는 막지 않는다");
    assert.deepEqual(follow.blankFields({ title: "t", sections: [{ title: "s", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["연락처", "확인 필요"], ["생년월일", "확인 필요"]] }] }] } as Spec, kind), [], "꼭 필요하지 않은 칸만 빈 문서는 막지 않는다");
    // 열 이름이 칸 주인인 표('구분 | 사업주 | 근로자')
    assert.deepEqual(follow.blankFields({ title: "t", sections: [{ title: "s", blocks: [{ type: "table", columns: ["구분", "사업주", "근로자"], rows: [["성명", "확인 필요", "김민지"], ["주소", "서울 마포구 월드컵로 10", "확인 필요"]] }] }] } as Spec, kind), ["대표자 성명"], "근로자 주소는 막지 않고 사업주 성명은 막는다");
  });

  await rule("2-a) 손님 말 → 칸 값 — 운영 2차례 글 + 말 순서 · 말씨가 다른 일곱 + 두 말에 나눔: 일곱 칸 모두 손님 글 그대로", () => {
    for (const { name, lines } of SAYINGS) {
      const got = fields.givenFields(kind, lines);
      for (const [id, want] of Object.entries(WANT)) assert.equal(flat(got[id] ?? ""), want, `${name}: ${id} = '${got[id] ?? ""}' — ${JSON.stringify(got)}`);
      assert.match(got.work_days ?? "", /\d{1,2}\s*시/, `${name}: 근무 시간 '${got.work_days}'`);
      assert.match(got.work_days ?? "", /월/, `${name}: 근무 요일 '${got.work_days}'`);
    }
    // 지어내지 않는다 — 값이 아닌 말 · 모른다는 말 · 서명 설정 말
    assert.deepEqual(fields.givenFields(kind, [T1]), {}, "서명 부탁 말에는 값이 없다");
    assert.deepEqual(fields.givenFields(kind, ["이름은 김민지예요. 나머지는 나중에 정할게요."]), { worker_name: "김민지" });
    assert.deepEqual(fields.givenFields(kind, ["가게 이름은 아직 못 정했어요. 대표자는 저예요."]), {}, "모른다는 말 · '저'는 값이 아니다");
    assert.deepEqual(fields.givenFields(kind, ["기한은 3일로 해 주세요"]), {});
    // 같은 칸을 두 번 말하면 나중 말
    assert.equal(fields.givenFields(kind, ["시급 10,320원이에요", "아 시급은 11,000원으로 할게요"]).wage, "11,000원");
  });

  await rule("2-b) AI 가 넘긴 값은 손님이 말한 것만 · 빈 칸은 손님 말에서 · 칸에 넣기(표 · 글 속 '상호: 확인 필요' · 줄이 없으면 맨 앞 표에 더함 · 이미 쓴 값은 그대로)", () => {
    const values = fields.documentFieldValues(kind, [T1, T2_PROD], { owner_name: "김사장", shop_name: "민지네커피", wage: "" });
    assert.equal(values.owner_name, "박서연", "손님이 말하지 않은 대표자 이름(AI 가 지어냄)은 버리고 손님 말의 값");
    assert.equal(values.shop_name, "민지네커피");
    for (const id of Object.keys(WANT)) assert.ok(values[id], `${id} 비었다`);
    const filled = fields.applyFields(OLDER_PROD, kind, values);
    assert.deepEqual(follow.blankFields(filled, kind), [], "다 받은 값이면 빈 칸이 없다");
    const text = flat(JSON.stringify(filled));
    for (const want of Object.values(WANT)) assert.ok(text.includes(want), `문서에 ${want} 없음`);
    assert.ok(JSON.stringify(filled).includes("\"연락처\",\"확인 필요\""), "말하지 않은 연락처는 그대로(지어내지 않는다)");
    assert.deepEqual(fields.applyFields(filled, kind, values), filled, "다시 넣어도 같다");
    const inline = fields.applyFields({ title: "근로계약서", sections: [{ title: "s", blocks: [{ type: "paragraph", text: "상호: 확인 필요 · 대표자: 확인 필요" }, { type: "table", columns: ["항목", "내용"], rows: [["상호", "가나카페"]] }] }] } as Spec, kind, values);
    assert.match(JSON.stringify(inline), /대표자: 박서연/, "글 속 빈 칸");
    assert.match(JSON.stringify(inline), /\["상호","가나카페"\]/, "이미 쓴 값은 그대로");
    const bare = fields.applyFields({ title: "근로계약서", sections: [{ title: "근로 조건", blocks: [{ type: "paragraph", text: "근로 조건을 정한다." }] }] } as Spec, kind, values);
    assert.equal(bare.sections[0]!.title, fields.ADDED_SECTION, "칸 줄이 없으면 맨 앞 표에 더한다");
    for (const want of Object.values(WANT)) assert.ok(flat(JSON.stringify(bare)).includes(want), `더한 표에 ${want} 없음`);
  });

  await rule("2-c) make_document 입력 모양 — fields 가 서명에 꼭 필요한 칸을 모두 이름으로 가진다 · 설명이 fields 를 말한다", () => {
    const make = ARTIFACT_TOOLS.find((tool) => tool.name === "make_document")!;
    const props = (make.input_schema as { properties: Record<string, { properties?: Record<string, unknown> }> }).properties;
    for (const field of table.filter((item) => item.required)) assert.ok(props.fields?.properties?.[field.id], `fields.${field.id} 없음`);
    assert.match(make.description, /fields/);
    for (const field of table.filter((item) => item.required)) assert.ok(make.description.includes(field.id), `설명에 ${field.id} 없음`);
  });

  let cells = 0;
  await rule("2 · 3 · 4) 진짜 엔진 — 운영 예전 문서(조건은 담고 사업장만 빈) × 말씨 여덟 × AI 길 셋 × 작성자 둘: 문서 카드('서명할 문서예요.') + 서명 카드로 끝 · 묻지 않음 · 서명 문서에 받은 값 모두", async () => {
    for (const author of ["blank", "copy"] as const) for (const way of ["rush", "make", "fields"] as const) for (const { name, lines: said } of SAYINGS) {
      const lines = said.at(-1)!.includes(REST) || said.some((line) => line === T2_NO_SHOP) ? said : [...said.slice(0, -1), `${said.at(-1)} ${REST}`];
      const label = `${name} × ${way} × 작성자 ${author}`;
      const { store, turn } = await world(author, OLDER_PROD);
      const one = await turn(T1, []);
      assert.equal(one.calls, 0, `${label}: 1차례 AI 0번`);
      assert.equal(one.final, asks.documentAskText(kind, "link", "renew"), `${label}: 1차례 ${one.final}`);
      // 앞 말(두 말에 나눠 준 경우) — 조건만 준 차례는 아래 3) 칸이 본다. 여기서는 그 차례를 AI 가 문서를 만드는 대본으로 지나고 마지막 말을 본다
      for (const line of lines.slice(0, -1)) await turn(line, scripts("김민지").rush!);
      const last = await turn(lines.at(-1)!, scripts("김민지")[way]!);
      cells++;
      assert.equal(last.signCards.length, 1, `${label}: 서명 카드 하나 — '${last.final}'`);
      assert.equal(last.tickets.length, 1, label);
      const signed = last.tickets[0]!.artifactId;
      assert.ok(last.docCards.some((card) => card.artifactId === signed && card.line === follow.SIGN_NEEDS.doc), `${label}: 서명할 문서 카드('${follow.SIGN_NEEDS.doc}')가 같은 차례에 없다 — ${JSON.stringify(last.docCards)}`);
      assert.equal(last.final, follow.SIGN_NEEDS.doc, `${label}: 글은 '${follow.SIGN_NEEDS.doc}' 하나(묻는 것은 카드의 질문) — '${last.final}'`);
      assert.doesNotMatch(last.final, /비어 있는 칸|알려 주시겠어요|\?/, `${label}: 더 묻지 않는다`);
      const spec = await specOf(store, signed);
      assert.notEqual(spec?.title === OLDER_PROD.title && JSON.stringify(spec) === JSON.stringify(OLDER_PROD), true, `${label}: 예전 문서에 서명`);
      assert.deepEqual(follow.blankFields(spec, kind), [], `${label}: 서명 문서에 빈 칸 ${follow.blankFields(spec, kind)}`);
      const text = flat(JSON.stringify(spec));
      for (const want of Object.values(WANT)) assert.ok(text.includes(want), `${label}: 서명 문서에 '${want}' 없음`);
      assert.ok(!text.includes("김사장"), `${label}: 손님이 말하지 않은 값`);
    }
    assert.equal(cells, 2 * 3 * SAYINGS.length);
  });

  await rule("3) 사업장을 아직 안 준 차례 — 빈 칸 질문은 정말 빈 칸만(연락처 없음) + 그 문서 카드 · 다음 말로 채우면 문서 카드 + 서명 카드", async () => {
    for (const author of ["blank", "copy"] as const) for (const way of ["rush", "make"] as const) for (const older of [OLDER_PROD, null]) {
      const label = `${way} × 작성자 ${author} × 예전 문서 ${older ? "있음" : "없음"}`;
      const { store, turn } = await world(author, older);
      await turn(T1, []);
      const two = await turn(T2_NO_SHOP, scripts("김민지")[way]!);
      assert.equal(two.signCards.length, 0, `${label}: 빈 칸이 있으면 서명 카드 없음`);
      assert.ok(two.final.endsWith(BLANKS_SHOP), `${label}: 빈 칸 질문 '${two.final}'`);
      assert.doesNotMatch(two.final, /연락처/, `${label}: 묻지 않은 연락처`);
      assert.equal(two.docCards.length, 1, `${label}: 빈 칸을 묻는 그 문서 카드 — ${JSON.stringify(two.docCards)}`);
      assert.equal(two.docCards[0]!.line, follow.SIGN_NEEDS.doc, label);
      assert.equal(two.final, `${follow.SIGN_NEEDS.doc}\n\n${BLANKS_SHOP}`, `${label}: '${two.final}'`);
      const three = await turn(SHOP_ONLY, scripts("김민지")[way]!);
      assert.equal(three.signCards.length, 1, `${label}: 채운 뒤 서명 카드 — '${three.final}'`);
      assert.ok(three.docCards.some((card) => card.artifactId === three.tickets[0]!.artifactId), `${label}: 서명 문서 카드`);
      assert.equal(three.final, follow.SIGN_NEEDS.doc, `${label}: '${three.final}'`);
      const text = flat(JSON.stringify(await specOf(store, three.tickets[0]!.artifactId)));
      for (const want of Object.values(WANT)) assert.ok(text.includes(want), `${label}: 서명 문서에 '${want}' 없음`);
    }
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-doc-fields: all rules passed");
}
void main();
