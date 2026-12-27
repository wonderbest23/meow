import assert from "node:assert/strict";

/*
 * 규칙 — '고쳤어요'라고 하면 내용이 실제로 바뀌어 있다(2026-12-27 일감 예시를 손님처럼 맡기다 찾음).
 *   근로계약서에 "근무 장소랑 4대보험도 넣어 줘" → 카드는 '2번째 판으로 고쳤어요.'인데 두 판의 글이 한 자도 다르지 않았다. 틀로 쓰는 문서가 새 값이 하나도 없어도 새 판을 저장했다.
 *   ① 고친 판이 앞 판과 같으면 저장하지 않고 카드도 내지 않는다(틀로 쓰는 문서 · 작성자가 쓰는 문서 · 미니앱). AI 에게는 '바뀐 것이 없다'가 간다
 *   ② 값이 하나라도 바뀌면 새 판이 생기고 그 값이 글에 있다 — 앞에 준 값은 그대로
 *   ③ 형식만 바꾼 것(워드 → PDF)은 고친 것이다 · 날이 바뀌어 체결일만 달라진 것은 고친 것이 아니다
 *   ③-2 손님이 바꿔 달라고 한 체결일 · 제목 · 아이콘은 그것만 바뀌어도 고친 것이다(2026-12-27 독립 대조: 앞 판을 오늘 날짜로 다시 써서 견주는 바람에 '체결일은 12월 29일' 이 버려졌다)
 *   ④ 4대 보험 · 그 밖의 약속은 AI 가 넘겨도 손님이 쓴 글일 때만 들어간다 · 개인 정보 칸은 도구 입력에 없다
 *   ⑤ AI 가 반대로 넘겨도 계약서에는 손님 말대로 — '가입 안 해요'에 AI 가 '가입'을 넘기면 가입하지 않음. 다른 이야기에 든 낱말 · 묻는 말은 값이 아니다
 *   ⑦ 알아들은 꼴이 아니면 손님이 쓴 문장 그대로이거나 비운다 — '적용 안 됨 · 고용보험만 · 식대 지급 안 함'이 잘려 반대로 적히지 않는다(2026-12-27 독립 대조 2차)
 *   ⑧ 뜻이 분명한 꼴만 정해진 말로 — '안 넣으면 안 돼요 · 가입하고 싶지만 못 해요 · 단 주말만'처럼 섞인 말은 비우거나 문장 그대로, 알아듣지 못한 나중 말이 앞말을 되살리지 않는다(2026-12-27 독립 대조 3차)
 *   ⑨ 비워 둔 약속 칸은 결과(left_out)가 알린다 — AI 가 '넣었다'고 말하지 않는다
 *   ⑩ 되풀이 글 · 긴 빈칸에도 멈추지 않는다
 *   ⑥ 고친 것이 있는지는 저장된 글과 견준다(체결일만 빼고) — 예전 틀로 쓴 계약서도 새 칸을 넣을 수 있다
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

  await rule("③-2 체결일 — 손님이 바꿔 달라면 그날로 새 판, 같은 말을 되풀이하면 그대로", async () => {
    for (const [line, want] of [["계약 체결일은 12월 29일이에요", "2026년 12월 29일"], ["계약 체결일을 오늘 날짜로 바꿔 줘", "2026년 12월 29일"], ["계약일은 1월 4일로 해 줘", "2027년 1월 4일"], ["체결일을 12월 30일로 바꿔 줘", "2026년 12월 30일"]] as const) {
      const me = desk(); me.state.said.push(ALL);
      const id = String((await me.run("make_document", contract())).artifact_id);
      assert.ok((await me.spec(id)).includes("계약 체결일: 2026년 12월 27일"));
      me.state.day = "2026-12-29T03:00:00Z"; me.state.said.push(line);
      const next = await me.run("make_document", contract({ artifact_id: id, request: line }));
      assert.equal(next.version, 2, `'${line}' → ${JSON.stringify(next)}`);
      assert.ok((await me.spec(id)).includes(`"계약 체결일: ${want}"`), `'${line}' → ${await me.spec(id)}`);
      assert.match(String((await me.run("make_document", contract({ artifact_id: id, request: line }))).error), /nothing in it changed/, `'${line}' 되풀이`);
    }
  });

  await rule("③-2 제목만 · 아이콘만 바꾼 것도 고친 것이다", async () => {
    const me = desk(); me.state.said.push("메뉴판 만들어 줘");
    me.state.doc = { title: "메뉴판", sections: [{ title: "묶음", blocks: [{ type: "paragraph", text: "반찬 네 가지 묶음" }] }] };
    const id = String((await me.run("make_document", { title: "메뉴판", format: "pdf", request: "메뉴판" })).artifact_id);
    assert.equal((await me.run("make_document", { title: "봄 메뉴판", format: "pdf", request: "이름을 봄 메뉴판으로", artifact_id: id })).version, 2);
    assert.equal((await me.store.read(OWNER, id))!.summary.title, "봄 메뉴판");
    me.state.app = `<!doctype html><html><head><meta charset="utf-8"><title>장부</title></head><body><h1>장부</h1><button>더하기</button></body></html>`;
    const app = String((await me.run("make_miniapp", { title: "매출 장부", emoji: "📒", request: "매출 장부" })).artifact_id);
    assert.equal((await me.run("make_miniapp", { title: "매출 장부", emoji: "🍱", request: "아이콘을 도시락으로", artifact_id: app })).version, 2);
    assert.equal((await me.store.read(OWNER, app))!.summary.icon, "🍱");
    assert.match(String((await me.run("make_miniapp", { title: "매출 장부", request: "고쳐 줘", artifact_id: app })).error), /nothing in it changed/, "아이콘을 넘기지 않으면 앞 아이콘 그대로");
  });

  await rule("① 저장소가 칸 차례를 바꿔 돌려줘도(jsonb) 같은 글이면 같은 판", async () => {
    const me = desk(); me.state.said.push("메뉴판 만들어 줘");
    const spec: Spec = { title: "메뉴판", sections: [{ title: "묶음", blocks: [{ type: "table", columns: ["메뉴", "값"], rows: [["묶음", "15,000원"]] }] }] };
    me.state.doc = spec;
    const id = String((await me.run("make_document", { title: "메뉴판", format: "pdf", request: "메뉴판" })).artifact_id);
    const turned = (value: unknown): unknown => (Array.isArray(value) ? value.map(turned) : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).reverse().map(([key, item]) => [key, turned(item)])) : value);
    const version = me.store.version.bind(me.store);
    me.store.version = async (...args: Parameters<typeof version>) => turned(await version(...args)) as Awaited<ReturnType<typeof version>>;
    assert.match(String((await me.run("make_document", { title: "메뉴판", format: "pdf", request: "고쳐 줘", artifact_id: id })).error), /nothing in it changed/);
  });

  await rule("⑤ AI 가 반대로 넘겨도 손님 말대로 · 다른 이야기에 든 낱말과 묻는 말은 값이 아니다", async () => {
    for (const [line, fields, want] of [
      ["4대보험은 가입 안 해요", { insurance: "가입" }, "4대 보험: 가입하지 않음"], ["4대 보험은 안 들어요", { insurance: "들어" }, "4대 보험: 가입하지 않음"], ["4대보험은 가입하지 않아요", { insurance: "가입" }, "4대 보험: 가입하지 않음"],
      ["4대보험은 가입이에요", { insurance: "가입 안" }, "4대 보험: 가입"], ["네 가입이요", { insurance: "가입" }, "4대 보험: 가입"], ["아니요 안 들어요", { insurance: "들어" }, "4대 보험: 가입하지 않음"],
      ["홈페이지 회원가입은 어떻게 해요", { insurance: "가입" }, null], ["쉬는 시간은 없음", { insurance: "없음" }, null], ["4대보험은 가입해야 하나요?", { insurance: "가입" }, null], ["4대보험은 가입해야 하나요?", {}, null],
      ["경업금지는 넣지 마세요", { extra: "경업금지" }, null], ["식대는 주지 않아요", { extra: "식대는 주" }, null], ["식대는 주지 않는다고 적어 줘", { extra: "식대는 주지 않는다" }, "그 밖의 약속: 식대는 주지 않는다"],
    ] as Array<[string, Record<string, string>, string | null]>) {
      const me = desk(); me.state.said.push(ALL, line);
      const text = await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id));
      if (want) assert.ok(text.includes(`"${want}"`), `'${line}' + AI ${JSON.stringify(fields)} → '${want}' 아님: ${text.match(/"(?:4대 보험|그 밖의 약속):[^"]*"/g)}`);
      else assert.doesNotMatch(text, /4대 보험:|그 밖의 약속:/, `'${line}' + AI ${JSON.stringify(fields)}`);
    }
  });

  await rule("⑤ 약속 칸은 뜻대로 — 하지 않겠다는 말 · 정하지 못한 말 · 묻는 말 · '빼지 말고' · 나중 말이 먼저", async () => {
    const YES = "4대 보험: 가입", NO = "4대 보험: 가입하지 않음";
    for (const [lines, want] of [
      [["4대보험 가입은 안 할게요"], NO], [["4대보험은 가입 못 해요"], NO], [["4대보험 가입 대상이 아니에요"], NO], [["4대보험은 빼 주세요"], NO], [["4대보험은 필요 없어요"], NO],
      [["4대보험 가입할지 아직 못 정했어요"], null], [["4대보험은 나중에 정할게요"], null], [["4대보험 꼭 들어야 해?"], null], [["4대보험 들어야 하는지 알려줘"], null], [["4대보험 가입 여부 칸 넣어 줘"], null], [["4대보험이 뭐야? 시급은 그대로예요"], null],
      [["4대보험은 가입이에요", "4대보험 빼지 말고 넣어 줘"], YES], [["4대보험은 가입이에요", "4대보험 빼지 말고 그대로 둬"], YES], [["4대보험은 가입이에요", "아니 4대보험은 안 할게요"], NO], [["4대보험은 가입이에요", "4대보험은 아직 못 정했어요"], null],
      [["4대보험은 안 들어요", "4대보험 가입 여부 칸 넣어 줘"], NO], [["4대보험은 가입 안 해요", "4대보험 가입해야 해?"], NO], [["4대보험은 가입 안 해요", "아니다 4대보험 가입할게요"], YES],
    ] as Array<[string[], string | null]>) for (const fields of [{}, { insurance: "가입" }, { insurance: "가입하지 않음" }]) {
      const me = desk(); me.state.said.push(ALL, ...lines);
      const text = await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id));
      assert.equal(text.match(/4대 보험:[^"]*/)?.[0] ?? null, want, `${JSON.stringify(lines)} + AI ${JSON.stringify(fields)}`);
    }
    for (const [line, fields, want] of [
      ["알바가 들어줘서 고마워요", { insurance: "가입" }, null], ["식대 지급하고 야간 수당은 없어요", { extra: "식대 지급" }, "그 밖의 약속: 식대 지급"], ["식대 제공, 다른 수당은 없음", { extra: "식대 제공" }, "그 밖의 약속: 식대 제공"], ["식대 지급은 안 해요", { extra: "식대 지급" }, null],
      ["계약일은 1월 4일 말고 1월 5일", {}, "계약 체결일: 2027년 1월 5일"],
    ] as Array<[string, Record<string, string>, string | null]>) {
      const me = desk(); me.state.said.push(ALL, line);
      const text = await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id));
      if (want) assert.ok(text.includes(`"${want}"`), `'${line}' → '${want}' 아님`); else assert.doesNotMatch(text, /4대 보험:|그 밖의 약속:/, `'${line}'`);
    }
    const me = desk(); me.state.said.push(ALL, "시급은 11,000원 말고 11,500원으로 해 줘");
    const text = await me.spec(String((await me.run("make_document", contract())).artifact_id));
    assert.ok(text.includes("11,500원") && !text.includes("11,000원"), "말고 뒤의 값");
  });

  await rule("⑦ 계약서에는 손님 말의 뜻만 — 알아들은 꼴이 아니면 손님이 쓴 문장 그대로이거나 비운다(잘라서 뒤집지 않는다)", async () => {
    const YES = "4대 보험: 가입", NO = "4대 보험: 가입하지 않음", own = (text: string) => `4대 보험: ${text}`, more = (text: string) => `그 밖의 약속: ${text}`;
    for (const [line, want] of [
      ["4대보험 적용 안 됨", NO], ["4대보험 적용 안 함", NO], ["4대보험 적용 안 돼요", NO], ["4대보험 가입하면 안 돼요", NO], ["4대보험 가입은 직원이 원하지 않아요", NO], ["4대보험 대신 3.3% 떼요", NO], ["4대보험 없이 3.3% 공제", NO], ["4대보험 가입 예정 없음", NO], ["4대보험 가입은 어려워요", NO], ["4대보험은 안 들고 월급은 그대로예요", NO],
      ["4대보험 적용 제외 아님", YES], ["4대보험 적용해요", YES], ["4대보험 다 들어줄 거예요", YES], ["4대보험은 가입이고 식대는 없어요", YES], ["4대보험 가입하고 월급날은 10일", YES],
      ["4대보험 중 고용보험만 가입", own("고용보험만 가입")], ["4대보험은 고용보험이랑 산재보험만 가입이에요", own("고용보험이랑 산재보험만 가입")], ["4대보험 아니고 고용보험만 가입", own("고용보험만 가입")], ["4대보험은 고용보험만 빼고 가입", own("고용보험만 빼고 가입")],
      ["4대보험은 첫 달은 빼고 다음 달부터 가입", own("첫 달은 빼고 다음 달부터 가입")], ["4대보험은 안 들고 3개월 뒤부터 가입", own("안 들고 3개월 뒤부터 가입")],
      ["4대보험은 글쎄요", null], ["4대보험은 알아서 해 줘", null], ["4대보험은 생략", null], ["4대보험 항목 추가해 줘", null],
    ] as Array<[string, string | null]>) for (const fields of [{}, { insurance: "가입" }, { insurance: "가입하지 않음" }]) {
      const me = desk(); me.state.said.push(ALL, line);
      const text = await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id));
      assert.equal(text.match(/4대 보험:[^"]*/)?.[0] ?? null, want, `'${line}' + AI ${JSON.stringify(fields)}`);
    }
    for (const [line, ai, want] of [
      ["특약은 식대 지급 안 함", "식대 지급", more("식대 지급 안 함")], ["특약은 상여금 지급 안 됨", "상여금 지급", more("상여금 지급 안 됨")], ["특약은 야간 근무 불가", "야간 근무", more("야간 근무 불가")], ["특약은 주말 근무는 하지 않기로", "주말 근무", more("주말 근무는 하지 않기로")], ["특약은 상여금 없음", "상여금", more("상여금 없음")],
      ["특약은 식대 지급은 어렵고 교통비만 줘요", "식대 지급", more("식대 지급은 어렵고 교통비만 줘")], ["특약은 3.3% 공제", "", more("3.3% 공제")], ["특약은 식대 하루 8천원 넣어 줘", "", more("식대 하루 8천원")], ["특약은 식대는 주지 않는다고 적어 줘", "", more("식대는 주지 않는다")],
      ["식대 지급은 어렵고 교통비만 줘요", "식대 지급", null], ["식대 지급은 곤란해요", "식대 지급", null], ["식대 지급은 생략", "식대 지급", more("식대 지급은 생략")], ["식대 지급해야 하나요?", "식대 지급", null], ["식대 지급하고 싶은데 안 돼요", "식대 지급", null], ["야근 수당 없이 일하기로 했어요", "야근 수당", null], ["식대는 하루 8천원 지급하기로 했어요", "식대는 하루 8천원 지급", more("식대는 하루 8천원 지급")],
      ["특약은 경업금지 넣지 마세요", "경업금지", null], ["특약은 경업금지 빼 줘", "경업금지", null], ["특약 사항 추가해 줘", "", null], ["특약도 넣어 줘", "", null], ["특약은 따로 없이 해 줘", "", null], ["특약 없어요", "", null], ["특약은 아직 못 정했어요", "", null], ["특약은 뭐 넣어야 해요?", "", null],
    ] as Array<[string, string, string | null]>) {
      const me = desk(); me.state.said.push(ALL, line);
      const text = await me.spec(String((await me.run("make_document", contract({ fields: ai ? { extra: ai } : {} }))).artifact_id));
      assert.equal(text.match(/그 밖의 약속:[^"]*/)?.[0] ?? null, want, `'${line}' + AI '${ai}'`);
    }
    const me = desk(); me.state.said.push(ALL, "특약은 식대 하루 8천원", "특약은 경업금지는 넣지 마세요");
    assert.ok((await me.spec(String((await me.run("make_document", contract())).artifact_id))).includes(more("식대 하루 8천원")), "다른 것을 넣지 말라는 말은 앞에 정한 약속을 지우지 않는다");
    const you = desk(); you.state.said.push(ALL, "특약은 식대 하루 8천원", "특약은 빼 줘");
    assert.doesNotMatch(await you.spec(String((await you.run("make_document", contract())).artifact_id)), /그 밖의 약속:/, "특약을 빼 달라면 비운다");
  });

  await rule("⑧ 뜻이 분명한 꼴만 정해진 말로 — 섞인 말 · 건 조건 · 뒤에 바꾼 말은 비우거나 손님 문장 그대로(반대로도, 넓혀서도 적지 않는다)", async () => {
    const YES = "가입", NO = "가입하지 않음";
    const read = async (label: string, lines: string[], fields: Record<string, string>) => {
      const me = desk(); me.state.said.push(ALL, ...lines);
      const text = await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id));
      return text.match(new RegExp(`${label}: ([^"]*)`))?.[1] ?? null;
    };
    // 4대 보험 — 어느 AI 값이 와도 같은 답
    for (const [said, want] of [
      // 겹친 부정 · 하고 싶지만 못 함 · 남의 말 · 뒤집은 말: 비운다
      ["4대보험 안 넣으면 안 돼요", null], ["4대보험 안 들어주면 안 돼요", null], ["4대보험 안 해 주면 안 되죠", null], ["4대보험 가입 안 시키면 안 돼요", null], ["4대보험 미가입은 안 돼요", null], ["4대보험 안 하면 벌금이래요 가입해 주세요", null],
      ["4대보험 가입하고 싶지만 저희는 못 해요", null], ["4대보험 가입해 주고 싶은데 형편이 안 돼요", null], ["4대보험 가입은 하고 싶은데 지금은 안 돼요", null], ["4대보험 가입하라고 하는데 저는 안 할 거예요", null], ["4대보험 가입해야 하지만 직원이 원치 않아요", null],
      ["4대보험 가입. 아니 안 할게요", null], ["4대보험 가입, 아니 취소", null], ["4대보험 대신 3.3% 떼면 안 돼요", null], ["4대보험 가입 안 하는 건 아니에요", null], ["4대보험 가입했다가 해지했어요", null], ["4대보험 가입하려다 말았어요", null],
      // 조건은 문장 그대로이거나 비운다
      ["4대보험 원하면 가입", "원하면 가입"], ["직원이 원하면 4대보험 가입", null], ["3개월 지나면 4대보험 가입해요", null], ["직원이 원하면, 4대보험 가입", null], ["4대보험 가입, 단 3개월 뒤부터", null], ["4대보험은 가입이요, 국민연금은 빼고요", null], ["4대보험 안 해요. 아 아니에요 할게요", null], ["4대보험 가입. 수습 기간은 제외", null],
      // 분명한 말
      ["4대보험 가입할 건데 식대는 없어요", YES], ["4대보험 가입해 주세요 상여 없이", YES], ["4대보험 가입하고 식대는 안 줘요", YES], ["시급은 11,000원이고 4대보험 가입", YES], ["4대보험 가입, 월급날은 10일", YES], ["4대보험 가입할게요", YES], ["4대보험 가입시켜 줄 거예요", YES], ["4대 보험은 다 들어줘요", YES],
      ["4대보험 가입 안 해요", NO], ["4대보험은 안 들어요", NO], ["4대보험 미가입", NO], ["4대보험은 가입하지 않기로 했어요", NO], ["4대보험 없어요", NO], ["4대보험 말고 3.3% 뗄게요", NO],
    ] as Array<[string, string | null]>) for (const fields of [{}, { insurance: YES }, { insurance: NO }] as Array<Record<string, string>>) assert.equal(await read("4대 보험", [said], fields), want, `'${said}' + AI ${JSON.stringify(fields)}`);
    // 나중 말이 앞말을 바꾼다 — 알아듣지 못한 나중 말도 앞말을 되살리지 않는다. 칸 이야기 · 묻는 말은 앞말을 지우지 않는다
    for (const [first, then, want] of [
      ["4대보험 가입", "아 4대보험 말고 그냥 3.3% 뗄게요", NO], ["4대보험 가입", "4대보험은 형편 봐서요", null], ["4대보험 가입", "아니 가입 안 할래요", NO], ["4대보험 가입", "가입은 다시 생각해 볼게요", null], ["4대보험 가입", "그냥 3.3%로 할게요", null], ["4대보험 가입 안 해요", "4대보험도 가입할게요", YES], ["4대보험 가입 안 해요", "4대보험 가입으로 바꿔 줘", YES],
      ["4대보험 가입", "4대보험 항목 추가해 줘", YES], ["4대보험 가입", "4대보험 꼭 들어야 하나요?", YES], ["4대보험 가입", "시급은 12,000원으로 해 줘", YES],
    ] as Array<[string, string, string | null]>) for (const fields of [{}, { insurance: YES }] as Array<Record<string, string>>) assert.equal(await read("4대 보험", [first, then], fields), want, `'${first}' → '${then}' + AI ${JSON.stringify(fields)}`);
    // 그 밖의 약속 — 조건이 사라지지 않고, 약속이 아닌 말 · 취소한 약속이 남지 않는다
    for (const [lines, ai, want] of [
      [["특약은 식대 지급, 단 주말만"], "", "식대 지급, 단 주말만"], [["특약은 식대 지급. 주말은 제외"], "", "식대 지급, 주말은 제외"], [["특약은 식대 지급, 단 주말만"], "식대 지급", "식대 지급, 단 주말만"],
      [["주말에만 식대 지급해요"], "식대 지급", "주말에만 식대 지급해"], [["석 달 지나면 식대 지급해요"], "식대 지급", "석 달 지나면 식대 지급해"], [["식대 지급해요. 주말은 제외"], "식대 지급", "식대 지급, 주말은 제외"],
      [["특약은 식대 지급", "아 특약은 취소할게요"], "", null], [["특약은 식대 지급", "특약 바꿔 줘. 교통비 지급"], "", null], [["특약은 식대 지급", "식대 지급은 취소해 주세요"], "식대 지급", null], [["특약은 식대 지급", "식대는 빼 줘"], "", null],
      [["특약 내용은 나중에 알려 줄게"], "", null], [["특약이 꼭 필요해"], "", null], [["특약은 어떤 걸 넣는 게 좋아"], "", null], [["야간 근무 가능한 사람이면 좋겠어요"], "야간 근무", null],
      [["특약은 식대 지급", "특약은 교통비 지급으로 바꿔 줘"], "", "교통비 지급"], [["특약은 식대 지급", "시급은 12,000원으로 해 줘"], "식대 지급", "식대 지급"],
    ] as Array<[string[], string, string | null]>) assert.equal(await read("그 밖의 약속", lines, ai ? { extra: ai } : {}), want, `${JSON.stringify(lines)} + AI '${ai}'`);
  });

  await rule("⑨ 뜻이 분명하지 않아 비운 약속 칸은 결과가 알린다 — AI 가 '넣었다'고 말하지 않게", async () => {
    const make = async (line: string, fields: Record<string, string>) => { const me = desk(); me.state.said.push(ALL, line); return me.run("make_document", contract({ fields })); };
    const unclear = await make("4대보험 가입하고 싶지만 저희는 못 해요", { insurance: "가입" });
    assert.equal(unclear.status, "made"); assert.deepEqual(unclear.left_out, ["4대 보험"]); assert.match(String(unclear.left_out_note), /NOT in the document/);
    assert.deepEqual((await make("상여금 지급하는 가게도 있대요", { extra: "상여금 지급" })).left_out, ["그 밖의 약속"]);
    assert.equal((await make("4대보험 가입, 특약은 식대 지급", { insurance: "가입", extra: "식대 지급" })).left_out, undefined, "들어간 칸은 알리지 않는다");
    assert.equal((await make("고마워요", {})).left_out, undefined);
  });

  await rule("⑩ 되풀이 글 · 긴 빈칸에도 칸 읽기가 멈추지 않는다", async () => {
    const { documentFieldValues } = await import("../lib/integrations/document-fields");
    const { DOCUMENT_ASK_KINDS } = await import("../lib/integrations/document-asks");
    const kind = DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
    for (const unit of [" ", "\t", "가입 ", "네 ", "말고 ", "4대보험 ", "특약 ", "안 ", "월급 ", "원하면 ", "만 ", "4대보험 가입, ", "특약은 식대 지급, "]) for (const head of ["4대보험 ", "특약은 "]) {
      const text = head + unit.repeat(Math.ceil(4000 / unit.length)), from = performance.now();
      documentFieldValues(kind, [text, text], { insurance: "가입", extra: "식대 지급" });
      assert.ok(performance.now() - from < 2_000, `${JSON.stringify(head + unit)} 되풀이 ${Math.round(performance.now() - from)}ms`);
    }
  });

  await rule("⑥ 저장된 글과 견준다 — 예전 틀 · 작성자가 쓴 예전 계약서도 새 틀의 칸이 들어가면 고친 것이다", async () => {
    const me = desk(); me.state.said.push(ALL);
    const id = String((await me.run("make_document", contract())).artifact_id);
    const version = me.store.version.bind(me.store), stored = (await version(OWNER, id))!;
    assert.ok(stored.content.kind === "document");
    const full = (stored.content as { spec: Spec }).spec;
    const noRow: Spec = { ...full, sections: full.sections.map((section) => ({ ...section, blocks: section.blocks.map((block) => (block.type === "table" ? { ...block, rows: block.rows.filter((row) => row[0] !== "주휴수당") } : block)) })) };
    assert.notDeepEqual(noRow, full, "틀에 주휴수당 줄이 있다");
    const byAi: Spec = { title: full.title, sections: [{ title: "임금", blocks: [{ type: "table", columns: ["항목", "내용"], rows: [["시급", "11,000원"]] }, { type: "paragraph", text: "4대 보험: 확인 필요" }] }] };
    for (const old of [noRow, byAi]) {
      const you = desk(); you.state.said.push(ALL);
      const mine = String((await you.run("make_document", contract())).artifact_id), read = you.store.version.bind(you.store);
      you.store.version = async (...args: Parameters<typeof read>) => { const found = await read(...args); return found && found.content.kind === "document" && found.version === 1 ? { ...found, content: { ...found.content, spec: old } } : found; };
      you.state.said.push("주휴수당도 넣어 줘");
      const next = await you.run("make_document", contract({ artifact_id: mine, request: "주휴수당도 넣어 줘" }));
      assert.equal(next.version, 2, JSON.stringify(next));
      assert.ok((await you.spec(mine)).includes("주휴수당"));
      assert.match(String((await you.run("make_document", contract({ artifact_id: mine, request: "고쳐 줘" }))).error), /nothing in it changed/, "이제 같은 글");
    }
  });

  await rule("⑤ 앞 판의 '가입하지 않음'은 다른 칸을 고쳐도 그대로 · 날짜 칸에 부탁하는 말이 남지 않는다", async () => {
    const me = desk(); me.state.said.push(ALL, "4대보험은 가입하지 않아요");
    const id = String((await me.run("make_document", contract())).artifact_id);
    for (const line of ["시급은 11,500원으로 할게요", "주휴일은 토요일", "하는 일은 조리예요", "주소는 서울 마포구 공덕동 999-8", "시작일은 1월 20일로 바꿔 줘"]) { me.state.said.push(line); assert.equal(typeof (await me.run("make_document", contract({ artifact_id: id, request: line }))).version, "number", line); }
    const text = await me.spec(id);
    assert.ok(text.includes('"4대 보험: 가입하지 않음"'), String(text.match(/"4대 보험:[^"]*"/)));
    assert.ok(text.includes("2027년 1월 20일") && !/바꿔|해 줘|할게/.test(text), text);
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
