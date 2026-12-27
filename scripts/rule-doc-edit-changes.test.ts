import assert from "node:assert/strict";

/*
 * 규칙 — '고쳤어요'라고 하면 내용이 실제로 바뀌어 있다(2026-12-27 일감 예시를 손님처럼 맡기다 찾음).
 *   근로계약서에 "근무 장소랑 4대보험도 넣어 줘" → 카드는 '2번째 판으로 고쳤어요.'인데 두 판의 글이 한 자도 다르지 않았다. 틀로 쓰는 문서가 새 값이 하나도 없어도 새 판을 저장했다.
 *   ① 고친 판이 앞 판과 같으면 저장하지 않고 카드도 내지 않는다(틀로 쓰는 문서 · 작성자가 쓰는 문서 · 미니앱). AI 에게는 '바뀐 것이 없다'가 간다
 *   ② 값이 하나라도 바뀌면 새 판이 생기고 그 값이 글에 있다 — 앞에 준 값은 그대로
 *   ③ 형식만 바꾼 것(워드 → PDF)은 고친 것이다 · 날이 바뀌어 체결일만 달라진 것은 고친 것이 아니다
 *   ④ 4대 보험 · 그 밖의 약속은 AI 가 넘겨도 손님이 쓴 글일 때만 들어간다 · 개인 정보 칸은 도구 입력에 없다
 * 실제 AI 0 — 진짜 도구(make_document · make_miniapp) + 메모리 저장소
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ALL = "일할 분은 박다라, 하는 일은 포장이랑 계산이에요.\n시급 11,000원, 월급날은 매달 10일, 계좌이체\n평일 17시부터 21시까지, 쉬는 시간은 없음\n주휴일은 일요일\n시작일은 1월 18일, 끝나는 날은 4월 17일\n가게 이름은 퇴근길반찬, 대표자는 김가나, 주소는 서울 마포구 공덕동 999-9";

async function main() {
  const { ARTIFACT_TOOLS } = await import("../lib/artifacts/talk");
  const { MemoryArtifactStore } = await import("../lib/artifacts/store");
  type Ctx = import("../lib/talk/tools").TalkToolContext;
  type Spec = import("../lib/artifacts/types").DocSpec;
  const tool = (name: string) => ARTIFACT_TOOLS.find((item) => item.name === name)!;
  const OWNER = "a".repeat(64);
  /** 손님 한 사람의 자리 — said: 손님 말 · day: 오늘 · doc/app: 작성자가 돌려줄 것 */
  function desk() {
    const store = new MemoryArtifactStore(), cards: Array<Record<string, unknown>> = [];
    const state = { said: [] as string[], day: "2026-12-27T03:00:00Z", doc: null as Spec | null, app: "" };
    const context = () => ({
      ownerHash: OWNER, planId: null, said: state.said, now: () => new Date(state.day), emit: (event: { card?: Record<string, unknown> }) => { if (event.card) cards.push(event.card); },
      artifacts: { store, image: null, author: { document: async () => state.doc, miniapp: async () => state.app } },
    }) as unknown as Ctx;
    let call = 0;
    const run = async (name: string, input: Record<string, unknown>) => await tool(name).run!(context(), input, `call-${++call}`) as Record<string, unknown>;
    const spec = async (id: string) => { const content = (await store.version(OWNER, id))!.content; return JSON.stringify(content.kind === "document" ? content.spec : content.kind === "miniapp" ? content.html : ""); };
    return { store, cards, state, run, spec };
  }
  const contract = (extra: Record<string, unknown> = {}) => ({ title: "근로계약서", format: "docx", request: "아르바이트 근로계약서", ...extra });

  await rule("① 새 값이 없는 고침 — 새 판 없음 · 카드 없음 · AI 에게 '바뀐 것이 없다'", async () => {
    const me = desk(); me.state.said.push(ALL);
    const first = await me.run("make_document", contract());
    assert.equal(first.status, "made", JSON.stringify(first));
    const id = String(first.artifact_id), before = await me.spec(id);
    for (const ask of ["주휴수당이랑 쉬는 시간 요청했다는 확인도 넣어 줘", "근무 장소도 적어 줘", "더 보기 좋게 고쳐 줘"]) {
      me.state.said.push(ask);
      const again = await me.run("make_document", contract({ artifact_id: id, request: ask, fields: { insurance: "가입", extra: "주휴수당은 따로 준다" } }));
      assert.ok(typeof again.error === "string" && /nothing in it changed/.test(again.error), `'${ask}' → ${JSON.stringify(again)}`);
    }
    assert.equal(me.cards.length, 1, "카드는 처음 만든 것 하나");
    assert.equal((await me.store.read(OWNER, id))!.summary.version, 1, "판도 하나");
    assert.equal(await me.spec(id), before);
  });

  await rule("③ 날이 바뀌어도(체결일 = 오늘) 새 값이 없으면 고친 것이 아니다 · 형식을 바꾸면 고친 것이다", async () => {
    const me = desk(); me.state.said.push(ALL);
    const id = String((await me.run("make_document", contract())).artifact_id);
    me.state.day = "2026-12-29T03:00:00Z"; me.state.said.push("고쳐 줘");
    assert.match(String((await me.run("make_document", contract({ artifact_id: id }))).error), /nothing in it changed/);
    assert.equal((await me.run("make_document", contract({ artifact_id: id, format: "pdf" }))).version, 2, "워드 → PDF");
  });

  await rule("② 값이 바뀌면 새 판에 그 값이 있고 앞에 준 값도 그대로 — 칸마다", async () => {
    for (const [line, want, fields] of [
      ["4대보험은 가입이에요", "4대 보험: 가입", {}], ["4대보험 가입으로 넣어 줘", "4대 보험: 가입", { insurance: "가입" }],
      ["특약은 쉬는 시간 없이 일하는 것은 직원의 요청이다", "직원의 요청이다", {}], ["주휴수당은 시급과 따로 준다고 적어 줘", "주휴수당은 시급과 따로 준다", { extra: "주휴수당은 시급과 따로 준다" }],
      ["시급은 11,500원으로 할게요", "11,500원", {}], ["주소는 서울 마포구 공덕동 999-8", "공덕동 999-8", {}], ["주휴일은 토요일", "매주 토요일", {}],
    ] as Array<[string, string, Record<string, string>]>) {
      const me = desk(); me.state.said.push(ALL);
      const id = String((await me.run("make_document", contract())).artifact_id);
      me.state.said.push(line);
      const next = await me.run("make_document", contract({ artifact_id: id, request: line, fields }));
      assert.equal(next.version, 2, `'${line}' → ${JSON.stringify(next)}`);
      const text = await me.spec(id);
      assert.ok(text.includes(want), `'${line}' → 문서에 '${want}' 없음`);
      for (const kept of ["박다라", "김가나", "퇴근길반찬", "포장이랑 계산"]) assert.ok(text.includes(kept), `'${line}' 뒤 '${kept}' 사라짐`);
    }
  });

  await rule("④ 손님이 쓰지 않은 약속은 들어가지 않는다 · 도구 입력에 개인 정보 칸 없음", async () => {
    const me = desk(); me.state.said.push(ALL);
    const text = await me.spec(String((await me.run("make_document", contract({ fields: { insurance: "가입", extra: "수습 3개월은 시급의 90%" } }))).artifact_id));
    assert.ok(!text.includes("수습") && !text.includes("4대 보험"), text);
    const fields = (tool("make_document").input_schema as unknown as { properties: { fields: { properties: Record<string, unknown> } } }).properties.fields.properties;
    assert.ok(fields.insurance && fields.extra);
    for (const id of ["phone", "worker_address", "worker_birth"]) assert.ok(!(id in fields), `${id} 가 도구 입력에 있다`);
  });

  await rule("① 작성자가 쓰는 문서 · 미니앱도 같다", async () => {
    const me = desk(); me.state.said.push("메뉴판 만들어 줘");
    const spec = (price: string): Spec => ({ title: "메뉴판", sections: [{ title: "묶음", blocks: [{ type: "table", columns: ["메뉴", "값"], rows: [["반찬 네 가지 묶음", price]] }] }] });
    me.state.doc = spec("15,000원");
    const id = String((await me.run("make_document", { title: "메뉴판", format: "pdf", request: "메뉴판" })).artifact_id);
    const again = await me.run("make_document", { title: "메뉴판", format: "pdf", request: "고쳐 줘", artifact_id: id });
    assert.match(String(again.error), /nothing in it changed/, JSON.stringify(again));
    me.state.doc = spec("16,000원");
    assert.equal((await me.run("make_document", { title: "메뉴판", format: "pdf", request: "16,000원으로", artifact_id: id })).version, 2);
    const page = (word: string) => `<!doctype html><html><head><meta charset="utf-8"><title>장부</title></head><body><h1>${word}</h1><button>더하기</button></body></html>`;
    me.state.app = page("매출 장부");
    const app = await me.run("make_miniapp", { title: "매출 장부", emoji: "📒", request: "매출 장부" });
    assert.equal(app.status, "made", JSON.stringify(app));
    const same = await me.run("make_miniapp", { title: "매출 장부", emoji: "📒", request: "고쳐 줘", artifact_id: app.artifact_id });
    assert.match(String(same.error), /nothing in it changed/, JSON.stringify(same));
    me.state.app = page("하루 매출 장부");
    assert.equal((await me.run("make_miniapp", { title: "매출 장부", emoji: "📒", request: "제목 바꿔 줘", artifact_id: app.artifact_id })).version, 2);
  });

  if (failed) { console.log(`\n${failed}개 규칙 실패`); process.exitCode = 1; } else console.log("\n고침 규칙 모두 통과");
}
void main();
