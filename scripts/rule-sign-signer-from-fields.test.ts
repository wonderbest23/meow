import assert from "node:assert/strict";

/*
 * 규칙 — 서명 카드의 '서명할 사람'은 서명할 문서의 칸 표 값(근로계약서: 근로자 성명 worker_name)에서만 온다. 제목 · AI 가 넘긴 이름 · 손님 글에서 짐작한 이름이 아니다.
 *   칸 표가 있는 문서 종류는 제목도 코드가 그 표에서 쓴다('근로계약서 (김민지)'). 그 칸 값이 없으면 서명 카드 없이 누가 서명하는지 묻는다.
 * 2026-12-10 손님 대화 점검 17차 23(운영 rev 9e117f06): 한 말에 여섯 가지를 모두 주었더니 문서는 맞게(근로자 성명 김민지) 만들어졌는데
 *   제목이 '민지네커피 근로계약서'(AI 가 지은 제목)였고 서명 카드의 서명할 사람이 '민지네커'였다.
 *   까닭: lib/integrations/sign-follow.ts signerName 이 제목의 한글 2~4자 낱말 가운데 손님이 말한 것을 서명할 사람으로 골랐다('민지네커피' → '민지네커').
 *         자체 서명 · 업체 서명 도구도 AI 가 넘긴 signer_name 을 손님이 말한 이름이기만 하면 그대로 썼다(대표자 '박서연'도 통과).
 * 칸(실제 AI 0 · 진짜 엔진 runTalkTurn + 가짜 AI 가 실제 도구를 부름 + 진짜 결과물 저장소):
 *   {말 차례: 근로자 먼저 · 가게 먼저 · 가게 이름에 근로자 이름(민지네커피 + 김민지) · 이름 같은 말로 끝나는 가게(카페하늘 + 이하늘) · 2자 · 4자 이름 · '씨' · '님'}
 *   × {AI: 틀린 제목(가게 이름) + fields · 틀린 제목(대표자) · 이름 없는 제목 + fields 없음 · request_signature 에 대표자 이름 · request_signature 에 이름 없음}
 *   → 서명 카드 하나 · 서명할 사람 = 표 · 서명 표(ticket) 이름 = 근로자 성명 = 문서의 근로자 성명 · 제목 = '근로계약서 (이름)' · 제목 · 카드에 가게 이름 · 대표자 없음
 *   + 업체 서명(모두싸인 길)도 같다 · 근로자 이름이 없으면 서명 카드 없음 + 이름을 묻는다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const T1 = "알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요";
const REST = "음료 만들기와 계산을 맡아요. 시급 11,000원이고 월급날은 매달 10일, 계좌이체로 줘요. 월·수·금 오후 2시부터 6시까지 일하고 쉬는 시간은 30분이에요. 주휴일은 일요일이에요. 12월 15일부터 시작하고 끝나는 날은 정하지 않았어요.";
const shop = (name: string, owner = "박서연") => `가게 이름은 ${name}, 대표자는 ${owner}, 가게 주소는 서울 마포구 월드컵로 10이에요.`;
type Variant = { label: string; message: string; worker: string; shop: string; owner: string };
const VARIANTS: Variant[] = [
  { label: "운영 17차 23 말(근로자 먼저 · 가게 이름에 근로자 이름)", message: "알바생 이름은 김민지이고 음료 만들기와 계산을 맡아요. 시급 11,000원이고 월급날은 매달 10일, 계좌이체로 줘요. 월·수·금 오후 2시부터 6시까지 일하고 쉬는 시간은 30분이에요. 주휴일은 일요일이에요. 12월 15일부터 시작하고 끝나는 날은 정하지 않았어요. 가게 이름은 민지네커피, 대표자는 박서연, 가게 주소는 서울 마포구 월드컵로 10이에요.", worker: "김민지", shop: "민지네커피", owner: "박서연" },
  { label: "가게 먼저", message: `${shop("민지네커피")} 알바생 이름은 김민지이고 ${REST}`, worker: "김민지", shop: "민지네커피", owner: "박서연" },
  { label: "이름 같은 말로 끝나는 가게", message: `${shop("카페하늘")} 알바생 이름은 이하늘이고 ${REST}`, worker: "이하늘", shop: "카페하늘", owner: "박서연" },
  { label: "2자 이름", message: `알바생 이름은 이솔이고 ${REST} ${shop("솔커피")}`, worker: "이솔", shop: "솔커피", owner: "박서연" },
  { label: "4자 이름", message: `알바생 이름은 남궁민수이고 ${REST} ${shop("민수상회", "최하나")}`, worker: "남궁민수", shop: "민수상회", owner: "최하나" },
  { label: "'씨'", message: `알바생 이름은 김민지 씨예요. ${REST} ${shop("민지네커피")}`, worker: "김민지", shop: "민지네커피", owner: "박서연" },
  { label: "'님'", message: `일할 분은 정다은 님이에요. ${REST} ${shop("다은베이커리")}`, worker: "정다은", shop: "다은베이커리", owner: "박서연" },
];
type Call = { id: string; name: string; input: Record<string, unknown> };
type Step = { text?: string; calls?: Call[] };
const FIELDS = (v: Variant) => ({ worker_name: v.worker, job: "음료 만들기와 계산", wage: "11,000원", pay_day: "매달 10일", pay_method: "계좌이체", work_days: "월·수·금 오후 2시부터 6시까지", break_time: "30분", weekly_holiday: "일요일", start_date: "12월 15일", end_date: "정하지 않았어요", shop_name: v.shop, owner_name: v.owner, shop_address: "서울 마포구 월드컵로 10" });
const WAYS: Record<string, (v: Variant) => Step[]> = {
  "틀린 제목(가게 이름) + fields": (v) => [{ text: "계약서를 만들게요.", calls: [{ id: "m1", name: "make_document", input: { title: `${v.shop} 근로계약서`, format: "docx", request: "근로계약서", fields: FIELDS(v) } }] }, { text: "" }],
  "틀린 제목(대표자) + fields": (v) => [{ text: "", calls: [{ id: "m2", name: "make_document", input: { title: `${v.owner} 근로계약서`, format: "docx", request: "근로계약서", fields: FIELDS(v) } }] }, { text: "" }],
  "이름 없는 제목 · fields 없음": () => [{ text: "", calls: [{ id: "m3", name: "make_document", input: { title: "근로계약서", format: "docx", request: "알바 근로계약서" } }] }, { text: "" }],
  "request_signature 에 대표자 이름": (v) => [{ text: "", calls: [{ id: "s1", name: "request_signature", input: { document: "latest", signer_name: v.owner } }] }, { text: "" }],
  "request_signature 에 가게 이름 조각": (v) => [{ text: "", calls: [{ id: "s2", name: "request_signature", input: { document: "latest", signer_name: v.shop.slice(0, 4) } }] }, { text: "" }],
  "request_signature 에 이름 없음": () => [{ text: "", calls: [{ id: "s3", name: "request_signature", input: { document: "latest" } }] }, { text: "" }],
};

async function main() {
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  const asks = await import("../lib/integrations/document-asks");
  const fields = await import("../lib/integrations/document-fields");
  const follow = await import("../lib/integrations/sign-follow");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Spec = import("../lib/artifacts/types").DocSpec;
  const kind = asks.DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
  const NOW = new Date("2026-12-10T03:00:00Z");
  const OWNER = "o".repeat(64);
  type Card = { kind?: string; mode?: string; artifactId?: string; title?: string; line?: string; rows?: Array<{ name: string; value: string }> };
  const step = (calls: Call[] = []) => ({ ok: true, content: [], text: "", calls, stopReason: calls.length ? "tool_use" : "end_turn", usage: null });
  const author = { async miniapp() { return null; }, async document(ask: { title: string }): Promise<Spec> { return { title: ask.title, sections: [{ title: "본문", blocks: [{ type: "paragraph", text: "확인 필요" }] }] } as Spec; } };

  async function world(vendor = false) {
    let n = 0;
    const store = new MemoryArtifactStore(() => new Date(Date.UTC(2026, 11, 10, 3, 0, n)), () => `doc${++n}`.padEnd(12, "0"));
    const tickets: Array<{ artifactId: string; title: string; signer: { name: string } }> = [];
    const integrations = {
      ownSign: !vendor, canText: false, texting: async () => null, templates: async () => [], textTicket: async () => "x",
      signing: async () => (vendor ? { entry: { id: "modusign", name: "모두싸인" } } : null),
      document: async (ref: string) => { const rows = (await store.list(OWNER)).filter((row) => row.kind === "document"); const row = ref === "latest" ? rows[0] : rows.find((item) => item.id === ref); return row ? { artifactId: row.id, version: row.version, title: row.title } : null; },
      signTicket: async (spec: { artifactId: string; title: string; signer: { name: string } }) => { tickets.push(spec); return `ticket-${tickets.length}`; },
    };
    const history: Array<{ role: "user" | "assistant"; text: string }> = [];
    const turn = async (message: string, script: Step[]) => {
      const events: Array<{ type: string; text?: string; card?: Card }> = [];
      const lines = [...history.filter((item) => item.role === "user").map((item) => item.text), message];
      const context = { ownerHash: OWNER, planId: null, said: lines, history: [...history], store: { loadPlan: async () => null, save: async () => { throw new Error("no"); } }, remoteAvailable: false, now: () => NOW, emit: (event: never) => events.push(event),
        artifacts: { store, author, image: null }, integrations } as unknown as Ctx;
      let at = 0;
      const model = async (request: { onText: (text: string) => void }) => { const next = script[at++] ?? {}; if (next.text) request.onText(next.text); return step(next.calls); };
      const before = tickets.length;
      await runTalkTurn({ message, history: [...history], state: "[상태]" }, { model: model as never, system: "s", tools: [...TALK_TOOLS, ...ARTIFACT_TOOLS] as never, context, maxSteps: 5 });
      const final = [...events].reverse().find((event) => event.type === "assistant")?.text ?? "";
      history.push({ role: "user", text: message }, { role: "assistant", text: final });
      const cards = events.filter((event) => event.type === "card").map((event) => event.card!);
      return { final, signCards: cards.filter((card) => card.kind === "outbound" && card.mode === "sign"), docCards: cards.filter((card) => card.kind === "artifact"), tickets: tickets.slice(before) };
    };
    return { store, turn };
  }
  const specOf = async (store: InstanceType<typeof MemoryArtifactStore>, id: string | undefined) => { if (!id) return null; const version = await store.version(OWNER, id); return version?.content.kind === "document" ? version.content.spec : null; };
  const rowOf = (card: Card, name: string) => card.rows?.find((row) => row.name === name)?.value ?? "";

  async function check(label: string, v: Variant, store: InstanceType<typeof MemoryArtifactStore>, got: Awaited<ReturnType<Awaited<ReturnType<typeof world>>["turn"]>>) {
    assert.equal(got.signCards.length, 1, `${label}: 서명 카드 ${got.signCards.length} — '${got.final}'`);
    const card = got.signCards[0]!, ticket = got.tickets[0]!;
    const spec = await specOf(store, ticket.artifactId);
    const inDoc = fields.readFields(kind, spec).worker_name;
    assert.equal(inDoc, v.worker, `${label}: 문서의 근로자 성명 '${inDoc}'`);
    assert.equal(rowOf(card, "서명할 사람"), v.worker, `${label}: 카드 서명할 사람 '${rowOf(card, "서명할 사람")}'`);
    assert.equal(ticket.signer.name, v.worker, `${label}: 서명 표 이름 '${ticket.signer.name}'`);
    const title = rowOf(card, "문서");
    assert.equal(title, `${kind.title} (${v.worker})`, `${label}: 제목 '${title}'`);
    assert.equal(ticket.title, title, `${label}: 서명 표 제목`);
    assert.equal(spec?.title, title, `${label}: 문서 머리 제목 '${spec?.title}'`);
    for (const wrong of [v.shop, v.owner, v.shop.slice(0, 4)]) {
      assert.ok(!title.includes(wrong), `${label}: 제목에 '${wrong}'`);
      assert.ok(!JSON.stringify(card).includes(`"${wrong}"`) && !(card.line ?? "").includes(wrong), `${label}: 카드에 '${wrong}'`);
    }
    for (const doc of got.docCards) assert.ok(!doc.title?.includes(v.shop) && !doc.title?.includes(v.owner), `${label}: 문서 카드 제목 '${doc.title}'`);
  }

  await rule("1) 매트릭스 — {말 차례 7} × {AI 길 6}: 서명할 사람 = 문서의 근로자 성명 · 제목 = '근로계약서 (이름)' · 가게 이름 · 대표자는 어디에도 없음", async () => {
    let cells = 0;
    for (const v of VARIANTS) for (const [way, script] of Object.entries(WAYS)) {
      const { store, turn } = await world();
      await turn(T1, []);
      await check(`${v.label} × ${way}`, v, store, await turn(v.message, script(v)));
      cells++;
    }
    assert.equal(cells, VARIANTS.length * Object.keys(WAYS).length);
  });

  await rule("2) 업체 서명(모두싸인 길) — AI 가 대표자 이름을 넘겨도 서명할 사람 = 문서의 근로자 성명", async () => {
    for (const v of VARIANTS.slice(0, 3)) {
      const { store, turn } = await world(true);
      await turn(T1, []);
      const message = `${v.message} ${v.worker} 씨 휴대폰은 010-1234-5678이에요.`;
      const got = await turn(message, [
        { text: "", calls: [{ id: "m9", name: "make_document", input: { title: `${v.shop} 근로계약서`, format: "docx", request: "근로계약서", fields: FIELDS(v) } }] },
        { text: "", calls: [{ id: "s9", name: "request_signature", input: { document: "latest", signer_name: v.owner, signer_contact: "010-1234-5678" } }] },
        { text: "" },
      ]);
      await check(`업체 · ${v.label}`, v, store, got);
    }
  });

  await rule("3) 근로자 이름이 없으면 — 서명 카드 없음 · 누가 서명하는지(일할 분 이름) 묻는다 · AI 가 넘긴 대표자 이름을 쓰지 않는다", async () => {
    const message = `${REST} ${shop("민지네커피")}`;
    for (const way of ["틀린 제목(가게 이름) + fields", "request_signature 에 대표자 이름"]) {
      const { turn } = await world();
      await turn(T1, []);
      const v = { ...VARIANTS[0]!, worker: "" };
      const script = WAYS[way]!(v).map((item) => ({ ...item, calls: item.calls?.map((call) => ({ ...call, input: { ...call.input, ...(call.input.fields ? { fields: { ...(call.input.fields as object), worker_name: undefined } } : {}) } })) }));
      const got = await turn(message, script);
      assert.equal(got.signCards.length, 0, `${way}: 서명 카드 — '${got.final}'`);
      const need = fields.kindFields(kind).find((field) => field.id === "worker_name")!.need!;
      assert.ok(got.final.includes(need) || got.final.includes(kind.asks[0]!) || got.final.includes(follow.SIGN_NEEDS.name), `${way}: 이름을 묻지 않는다 — '${got.final}'`);
      for (const doc of got.docCards) assert.ok(!doc.title?.includes("박서연") && !doc.title?.includes("민지네"), `${way}: 문서 제목 '${doc.title}'`);
    }
  });

  await rule("4) 표 — 칸 표가 있는 문서 종류는 서명할 사람 칸(signer)이 표의 꼭 필요한 칸 · 제목은 코드가 그 칸 값으로", () => {
    const signer = (kind as unknown as { signer?: string }).signer;
    assert.ok(signer, "표(data/talk/document-asks.json)에 signer 칸이 없다");
    assert.ok(fields.kindFields(kind).some((field) => field.id === signer && field.required), `signer '${signer}' 는 꼭 필요한 칸이어야 한다`);
    assert.equal(fields.kindTitle(kind, { worker_name: "김민지", shop_name: "민지네커피" }), "근로계약서 (김민지)");
    assert.equal(fields.kindTitle(kind, { shop_name: "민지네커피", owner_name: "박서연" }), "근로계약서");
  });

  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-sign-signer-from-fields: all rules passed");
}
void main();
