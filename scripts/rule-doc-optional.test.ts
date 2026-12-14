import assert from "node:assert/strict";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

/*
 * 서류 카드의 '해당할 때만' 서류(사장님 2026-12-15, iOS 사업자등록 카드 캡처 — 동업계약서 · 자금출처 명세서 · 신분증(대리인)까지 모두 '아직', '준비 0/6'):
 *   "노베이스 상태면 선택사항으로 보이게 해야 하는 거 아니야? 초보자가 보면 저걸 다 해야 하는 줄 알고 헷갈릴 거 아니야.
 *    과거 대화에서부터 메모리 추론이 되면 저런 게 안 뜨게 해도 되는 방식도 구현해야지. 그리고 바로 등록할까요? 해서 속도 높이고"
 *  O1  조건이 붙은 서류(표의 condition)는 손님 사정을 모르면 '해당할 때만' 묶음 — 꼭 필요한 서류 다음, 묶음 머리 한 번, 상태 '해당 시', 수(제목 N · 표 n/N · 부제)에 넣지 않고 부제가 '해당할 때만 k개'로 따로 센다
 *  O2  손님 말(이 대화 · 저장된 사업의 손님이 말한 사실)로 해당 없다고 정해진 서류는 목록에서 빼고 카드 아래 한 줄 '해당 없어서 뺐어요: …' — 어떤 것을 뺐는지는 늘 보인다
 *  O3  해당한다고 정해진 서류는 꼭 필요한 서류로(수에 넣고 '아직')
 *  O4  정하기(fit)는 근거가 손님 말에 있을 때만 — 근거 구절이 손님 말 · 저장된 사실(값)에 없거나, 한 글자 · 대답 한마디거나, 그 일의 서류가 아니거나, 조건이 없는 서류(늘 필요)면 받지 않는다
 *  O5  '해당할 때만' 서류에 손님이 '있어요' · 파일을 올리면 그 서류는 챙길 서류로 센다(손님이 가진 것)
 *  O6  도구: AI 가 fit 을 넘기면 판에 남고(다시 열어도 같다), 결과에 뺀 것 · 받지 않은 것 · 남은 '해당할 때만'이 있다. 끝에 바로 다음 걸음을 묻는다(속도)
 *  O7  저장한 대화의 카드도 '해당할 때만' 표시와 뺀 서류 줄이 남는다
 * 실제 AI 0원.
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const seen = (text: string) => text.replace(/⁠/g, "").replace(/ /g, " ").replace(/&amp;/g, "&").replace(/&#x27;/g, "'").replace(/&quot;/g, "\"");

async function main() {
  (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
  const req = Module.createRequire(import.meta.url);
  const { WorkChecklistCard } = req("../components/work-checklist-card") as typeof import("../components/work-checklist-card");
  const { requirementsCard, REQUIREMENT_LABEL, OPTIONAL_HEAD, skippedLine } = await import("../lib/documents/card");
  const { findRequirement, requirementBoard } = await import("../lib/documents/requirements");
  const { settleFit, withFit } = await import("../lib/documents/fit");
  const { documentChecklistTool } = await import("../lib/documents/tool");
  const { documentsTag } = await import("../lib/talk/card-text");
  const { talkDocuments } = await import("../lib/talk/documents");
  const { cleanTalkCard } = await import("../lib/talk/storage");
  const { memoryWorkStore } = await import("../lib/work/checklist");
  const { demoAi } = await import("../lib/work/demo");
  type TalkEvent = import("../lib/talk/protocol").TalkEvent;
  type TalkToolContext = import("../lib/talk/tools").TalkToolContext;
  const NOW = new Date("2026-12-15T03:00:00Z");
  const reg = findRequirement("registration.individual")!;
  assert.ok(reg, "사업자등록(개인)이 서류 표에 있다");
  const conditional = reg.documents.filter((doc) => doc.condition).map((doc) => doc.id);
  const always = reg.documents.filter((doc) => !doc.condition).map((doc) => doc.id);
  assert.deepEqual(always, ["form"], "사업자등록(개인)에서 늘 필요한 서류는 신청서 하나");
  const fresh = () => requirementBoard(reg, "b-reg", NOW);
  const draw = (card: ReturnType<typeof requirementsCard>) => seen(renderToStaticMarkup(createElement(WorkChecklistCard, { card })));

  await rule("O1 손님 사정을 모르면 조건 붙은 서류는 '해당할 때만' 묶음 — 수에 넣지 않고 따로 센다", () => {
    const card = requirementsCard(fresh(), reg);
    assert.deepEqual(card.rows.map((row) => row.id), [...always, ...conditional], "꼭 필요한 서류 먼저, 그다음 '해당할 때만'");
    for (const row of card.rows) assert.equal(Boolean(row.optional), conditional.includes(row.id), `${row.name}: 해당할 때만 표시`);
    for (const row of card.rows.filter((entry) => entry.optional)) assert.equal(row.statusLabel, REQUIREMENT_LABEL.optional, `${row.name}: 상태 '${REQUIREMENT_LABEL.optional}'`);
    assert.equal(card.title, "사업자등록(개인) 서류 1개", "제목 N 은 꼭 필요한 서류만");
    assert.equal(documentsTag(card), "준비 0/1");
    assert.match(card.line, /있어요 0개 · 아직 1개 · 해당할 때만 5개$/);
    const html = draw(card);
    assert.equal(html.split(OPTIONAL_HEAD).length - 1, 1, "묶음 머리는 한 번");
    assert.ok(html.indexOf(OPTIONAL_HEAD) > html.indexOf("사업자등록신청서") && html.indexOf(OPTIONAL_HEAD) < html.indexOf("임대차계약서 사본"), "묶음 머리는 꼭 필요한 서류 뒤 · 첫 '해당할 때만' 서류 앞");
    // 조건이 없는 일(모두 꼭 필요)은 묶음 머리가 없다
    const plain = findRequirement("lease.fixed-date");
    if (plain && plain.documents.every((doc) => !doc.condition)) assert.ok(!draw(requirementsCard(requirementBoard(plain, "b-plain", NOW), plain)).includes(OPTIONAL_HEAD));
  });

  await rule("O2 해당 없다고 정해진 서류는 목록에서 빼고 아래 한 줄로 이름을 남긴다", () => {
    const board = withFit(fresh(), { partners: "no", funds: "no" });
    const card = requirementsCard(board, reg);
    assert.ok(!card.rows.some((row) => row.id === "partners" || row.id === "funds"), "뺀 서류는 줄이 없다");
    assert.deepEqual(card.skipped, ["동업계약서", "자금출처 명세서"]);
    assert.match(card.line, /해당할 때만 3개$/);
    assert.ok(draw(card).includes(skippedLine(["동업계약서", "자금출처 명세서"])), "카드 아래 '해당 없어서 뺐어요' 줄");
    assert.equal(skippedLine(["동업계약서"]), "해당 없어서 뺐어요: 동업계약서");
  });

  await rule("O3 해당한다고 정해진 서류는 꼭 필요한 서류로 센다", () => {
    const card = requirementsCard(withFit(fresh(), { lease: "yes" }), reg);
    const lease = card.rows.find((row) => row.id === "lease")!;
    assert.ok(!lease.optional && lease.statusLabel === REQUIREMENT_LABEL.todo);
    assert.deepEqual(card.rows.slice(0, 2).map((row) => row.id), ["form", "lease"], "꼭 필요한 묶음으로 올라온다");
    assert.equal(card.title, "사업자등록(개인) 서류 2개");
    assert.equal(documentsTag(card), "준비 0/2");
  });

  await rule("O4 정하기는 근거가 손님 말에 있을 때만", () => {
    const said = ["혼자 집에서 온라인으로 옷 팔려고요", "가게는 아직 없어요"];
    const out = settleFit(reg, [
      { id: "partners", applies: false, quote: "혼자" },
      { id: "lease", applies: false, quote: "가게는 아직 없어요" },
      { id: "permit", applies: false, quote: "인허가 없는 업종이에요" }, // 손님이 하지 않은 말
      { id: "form", applies: false, quote: "혼자" }, // 늘 필요한 서류
      { id: "shareholders", applies: false, quote: "혼자" }, // 이 일의 서류가 아님
      { id: "funds", applies: false, quote: "" },
      { id: "id-card", applies: false, quote: "온라인 의류 판매" }, // 저장된 사업의 손님이 말한 사실(값)
    ], [...said, "온라인 의류 판매"]);
    assert.deepEqual(out.fit, { partners: "no", lease: "no", "id-card": "no" });
    assert.deepEqual(out.rejected.map((item) => item.id).sort(), ["form", "funds", "permit", "shareholders"]);
    assert.deepEqual(settleFit(reg, "아무거나", said), { fit: {}, rejected: [] }, "모양이 틀리면 아무것도 정하지 않는다");
    // 대답 한마디 · 한 글자는 근거가 아니다(어느 서류에나 맞는다)
    const bare = settleFit(reg, [{ id: "partners", applies: false, quote: "네" }, { id: "lease", applies: false, quote: "집" }, { id: "permit", applies: false, quote: "아니요" }], ["네", "집에서 해요", "아니요"]);
    assert.deepEqual(bare.fit, {}, "대답 한마디 · 한 글자 근거로 서류를 빼지 않는다");
    // withFit 은 조건 없는 서류 · 없는 서류를 건드리지 않는다
    const board = withFit(fresh(), { form: "no", nope: "yes" } as Record<string, "yes" | "no">);
    assert.ok(board.rows.every((row) => row.fit === undefined));
  });

  await rule("O5 '해당할 때만' 서류에 있어요 · 올림이면 챙길 서류로 센다", () => {
    const board = fresh();
    const had = { ...board, rows: board.rows.map((row) => (row.item.id === "partners" ? { ...row, has: true as const } : row)) };
    const card = requirementsCard(had, reg);
    const partners = card.rows.find((row) => row.id === "partners")!;
    assert.ok(!partners.optional && partners.statusLabel === REQUIREMENT_LABEL.has);
    assert.equal(documentsTag(card), "준비 1/2");
    // 해당 없다고 정했어도 손님이 '있어요'라면 줄을 남긴다
    const both = requirementsCard({ ...withFit(had, { partners: "no" }) }, reg);
    assert.ok(both.rows.some((row) => row.id === "partners") && !(both.skipped ?? []).includes("동업계약서"));
  });

  await rule("O6 도구 — fit 이 판에 남고, 결과에 뺀 것 · 받지 않은 것 · 다음 걸음", async () => {
    const events: TalkEvent[] = [], say: string[] = [];
    const store = memoryWorkStore();
    let ids = 0;
    const documents = talkDocuments({ operator: true, deps: { ai: demoAi(), store, now: () => NOW, today: () => "2026-12-15", newId: () => `dfit${++ids}` }, message: "사업자등록 하려면 뭐 필요해?", business: async () => [] });
    const ctx: TalkToolContext = {
      ownerHash: "owner-fit", planId: null, said: ["혼자 온라인으로 해요", "사업자등록 하려면 뭐 필요해?"], store: { loadPlan: async () => null, save: async () => { throw new Error("저장하지 않는다"); } },
      remoteAvailable: false, now: () => NOW, emit: (event) => events.push(event), turn: { say, question: "", cards: 0 }, documents,
    };
    const out = await documentChecklistTool.run!(ctx, { task: "registration.individual", fit: [{ id: "partners", applies: false, quote: "혼자" }, { id: "lease", applies: false, quote: "사무실 없어요" }] }, "call-fit") as Record<string, unknown>;
    assert.deepEqual(out.skipped, ["동업계약서"]);
    assert.deepEqual((out.not_settled as Array<{ id: string }>).map((item) => item.id), ["lease"]);
    assert.deepEqual(out.only_if_unknown, ["임대차계약서 사본", "허가·등록·신고증 사본", "자금출처 명세서", "신분증"]);
    assert.match(String(out.next), /right away/, "결과가 바로 다음 걸음을 묻게 한다");
    const card = events.flatMap((event) => (event.type === "card" && event.card.kind === "documents" ? [event.card.card] : []))[0]!;
    assert.deepEqual(card.skipped, ["동업계약서"]);
    const saved = await store.loadBoard("owner-fit", String(out.board));
    assert.equal(saved?.rows.find((row) => row.item.id === "partners")?.fit, "no", "판에 남는다(다시 열어도 같다)");
    const schema = JSON.stringify(documentChecklistTool.input_schema);
    assert.match(schema, /"fit"/);
    assert.match(documentChecklistTool.description, /quote/);
    assert.match(documentChecklistTool.description, /earlier/i, "앞선 대화 · 저장된 사업 · 기억 메모의 손님 말도 쓴다");
  });

  await rule("O7 저장한 대화의 카드도 '해당할 때만' · 뺀 서류 줄이 남는다", () => {
    const card = requirementsCard(withFit(fresh(), { partners: "no" }), reg);
    const back = cleanTalkCard({ kind: "documents", id: "c1", title: card.title, line: card.line, card });
    assert.ok(back && back.kind === "documents");
    const kept = (back as { card: typeof card }).card;
    assert.deepEqual(kept.rows.filter((row) => row.optional).map((row) => row.id), ["lease", "permit", "funds", "id-card"]);
    assert.deepEqual(kept.skipped, ["동업계약서"]);
  });

  if (failed) { console.log(`\nrule-doc-optional: ${failed}개 실패`); process.exit(1); }
  console.log("\nrule-doc-optional: ok");
}
void main();
