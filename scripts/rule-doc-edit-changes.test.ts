import assert from "node:assert/strict";

/*
 * 규칙 — '고쳤어요'라고 하면 내용이 실제로 바뀌어 있다(2026-12-27 일감 예시를 손님처럼 맡기다 찾음).
 *   근로계약서에 "근무 장소랑 4대보험도 넣어 줘" → 카드는 '2번째 판으로 고쳤어요.'인데 두 판의 글이 한 자도 다르지 않았다. 틀로 쓰는 문서가 새 값이 하나도 없어도 새 판을 저장했다.
 *   ① 고친 판이 앞 판과 같으면 저장하지 않고 카드도 내지 않는다(틀로 쓰는 문서 · 작성자가 쓰는 문서 · 미니앱). AI 에게는 '바뀐 것이 없다'가 간다
 *   ② 값이 하나라도 바뀌면 새 판이 생기고 그 값이 글에 있다 — 앞에 준 값은 그대로
 *   ③ 형식만 바꾼 것(워드 → PDF)은 고친 것이다 · 날이 바뀌어 체결일만 달라진 것은 고친 것이 아니다
 *   ③-2 손님이 바꿔 달라고 한 체결일 · 제목 · 아이콘은 그것만 바뀌어도 고친 것이다(2026-12-27 독립 대조: 앞 판을 오늘 날짜로 다시 써서 견주는 바람에 '체결일은 12월 29일' 이 버려졌다)
 *   ④ 약속 칸(4대 보험 · 그 밖의 약속)은 손님이 쓴 문장을 근거로 댈 때만 들어간다 · 개인 정보 칸은 도구 입력에 없다
 *   ⑤ 약속의 뜻은 AI 가 읽는다 — 코드는 손님 말에서 값을 읽지 않고 AI 가 넘긴 값을 바꾸지 않는다. 코드가 낱말로 읽던 때 독립 대조 네 번이 모두 뒤집힌 값을 찾았다(2026-12-27)
 *   ⑦ 근거 문장이 손님 글에 없거나 값의 숫자가 손님 글에 없으면 적지 않는다
 *   ⑧ 바뀐 약속 자리에 옛 약속이 남지 않는다 — 새로 읽은 값으로 바꾸거나 비운다. 다른 칸을 고칠 때는 그대로
 *   ⑨ 적은 것 · 뺀 것 · 적지 못한 것을 답 끝에 그대로 보여 준다 — 손님이 서명 전에 바로잡는다. 서명 부탁에서도 코드가 약속을 빼고 문서를 쓰지 않는다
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
    const store = new MemoryArtifactStore(), cards: Array<Record<string, unknown>> = [], tails: string[] = [];
    const state = { said: [] as string[], day: "2026-12-27T03:00:00Z", doc: null as Spec | null, app: "", /** 손님이 답하기 전에 우리가 한 말 */ history: [] as Array<{ role: string; text: string }> };
    const context = () => ({
      turn: { say: [], question: "", cards: 0, tail: tails },
      ownerHash: OWNER, planId: null, said: state.said, history: state.history, now: () => new Date(state.day), emit: (event: { card?: Record<string, unknown> }) => { if (event.card) cards.push(event.card); },
      artifacts: { store, image: null, author: { document: async () => state.doc, miniapp: async () => state.app } },
    }) as unknown as Ctx;
    let call = 0;
    const run = async (name: string, input: Record<string, unknown>) => (tails.length = 0, await tool(name).run!(context(), input, `call-${++call}`)) as Record<string, unknown>;
    const spec = async (id: string) => { const content = (await store.version(OWNER, id))!.content; return JSON.stringify(content.kind === "document" ? content.spec : content.kind === "miniapp" ? content.html : ""); };
    return { store, cards, tails, state, run, spec };
  }
  /** AI 가 읽어 넘긴 약속 — 값과 근거가 된 손님 문장 */
  const read = (value: string, ...said: string[]) => ({ value, said });
  const promisesIn = (text: string) => [...text.matchAll(/"((?:4대 보험|그 밖의 약속): [^"]*)"/g)].map((item) => item[1]);
  const contract = (extra: Record<string, unknown> = {}) => ({ title: "근로계약서", format: "docx", request: "아르바이트 근로계약서", ...extra });

  await rule("① 새 값이 없는 고침 — 새 판 없음 · 카드 없음 · AI 에게 '바뀐 것이 없다'", async () => {
    const me = desk(); me.state.said.push(ALL);
    const first = await me.run("make_document", contract());
    assert.equal(first.status, "made", JSON.stringify(first));
    const id = String(first.artifact_id), before = await me.spec(id);
    for (const ask of ["주휴수당이랑 쉬는 시간 요청했다는 확인도 넣어 줘", "근무 장소도 적어 줘", "더 보기 좋게 고쳐 줘"]) {
      me.state.said.push(ask);
      const again = await me.run("make_document", contract({ artifact_id: id, request: ask, fields: { insurance: read("가입"), extra: read("주휴수당은 따로 준다", "주휴수당은 따로 준다") } }));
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

  await rule("⑤ 약속의 뜻은 AI 가 읽는다 — 코드는 손님 말에서 값을 읽지 않고, AI 가 넘긴 값을 바꾸지 않는다", async () => {
    for (const [lines, id, value, want] of [
      [["4대보험은 가입", "생각해보니 가입 안 할래요"], "insurance", "가입하지 않음", "4대 보험: 가입하지 않음"], [["4대보험은 가입", "죄송해요 3.3%로 할게요"], "insurance", "가입하지 않음", "4대 보험: 가입하지 않음"],
      [["4대보험 안 해요", "죄송한데 가입하는 걸로 바꿔 주세요"], "insurance", "가입", "4대 보험: 가입"], [["4대보험 안 넣으면 안 돼요"], "insurance", "가입", "4대 보험: 가입"],
      [["4대보험은 가입할게요. 직원이 원하면요"], "insurance", "직원이 원하면 가입", "4대 보험: 직원이 원하면 가입"], [["4대보험은 가입", "아 참 가입은 3개월 뒤부터예요"], "insurance", "3개월 뒤부터 가입", "4대 보험: 3개월 뒤부터 가입"],
      [["특약은 식대 지급. 주말만요"], "extra", "식대 지급(주말만)", "그 밖의 약속: 식대 지급(주말만)"], [["교통비 월 5만원 지원해요\n만근한 경우에만요"], "extra", "교통비 월 5만원 지원(만근한 경우에만)", "그 밖의 약속: 교통비 월 5만원 지원(만근한 경우에만)"],
      [["특약은 교통비 월 5만원 지원", "교통비는 3만원으로 바꿔 주세요"], "extra", "교통비 월 3만원 지원", "그 밖의 약속: 교통비 월 3만원 지원"], [["야간수당은 없다고 특약에 써 주세요"], "extra", "야간수당 없음", "그 밖의 약속: 야간수당 없음"],
    ] as Array<[string[], string, string, string]>) {
      const me = desk(); me.state.said.push(ALL, ...lines);
      const text = await me.spec(String((await me.run("make_document", contract({ fields: { [id]: read(value, ...lines) } }))).artifact_id));
      assert.deepEqual(promisesIn(text), [want], JSON.stringify(lines));
    }
    // AI 가 넘기지 않으면 코드가 짐작해 적지 않는다
    for (const line of ["4대보험은 가입이에요", "4대보험 꼭 들어야 해?", "특약은 식대 지급", "홈페이지 회원가입은 어떻게 해요"]) {
      const me = desk(); me.state.said.push(ALL, line);
      assert.deepEqual(promisesIn(await me.spec(String((await me.run("make_document", contract())).artifact_id))), [], line);
    }
    const me = desk(); me.state.said.push(ALL, "시급은 11,000원 말고 11,500원으로 해 줘", "계약일은 1월 4일 말고 1월 5일");
    const text = await me.spec(String((await me.run("make_document", contract())).artifact_id));
    assert.ok(text.includes("11,500원") && !text.includes("11,000원") && text.includes("계약 체결일: 2027년 1월 5일"), "말고 뒤의 값");
  });

  await rule("⑦ 근거가 손님 글에 없으면 적지 않는다 — 지어낸 문장 · 근거 없음 · 손님이 쓰지 않은 숫자 · 어느 글에나 든 짧은 말", async () => {
    for (const [line, fields] of [
      ["4대보험은 나중에요", { insurance: read("가입", "4대보험은 가입할게요") }], ["고마워요", { insurance: read("가입") }], ["고마워요", { insurance: "가입" }], ["고마워요", { extra: { value: "식대 지급", said: 3 } }],
      ["특약은 교통비 지원", { extra: read("교통비 월 5만원 지원", "특약은 교통비 지원") }], ["김가네 반찬이에요", { insurance: read("가입", "네") }], ["특약은 식대 지급", { extra: read("식대\n지급".repeat(40), "특약은 식대 지급") }],
    ] as Array<[string, Record<string, unknown>]>) {
      const me = desk(); me.state.said.push(ALL, line);
      assert.deepEqual(promisesIn(await me.spec(String((await me.run("make_document", contract({ fields }))).artifact_id))), [], `${line} + ${JSON.stringify(fields).slice(0, 80)}`);
      assert.match(me.tails.join("\n"), /아직 적지 않았어요/, `${line} — 적지 않았다고 알린다`);
    }
    const won = desk(); won.state.said.push(ALL, "특약은 교통비 월 50000원");
    assert.deepEqual(promisesIn(await won.spec(String((await won.run("make_document", contract({ fields: { extra: read("교통비 월 50,000원", "특약은 교통비 월 50000원") } }))).artifact_id))), ["그 밖의 약속: 교통비 월 50,000원"], "쉼표만 다른 숫자");
    // 앞서 물은 말에 '네'라고만 답했어도 그 말이 손님 문장 하나면 근거다 · 오래된 말도 근거다 · 띄어쓰기 · 문장부호는 보지 않는다
    for (const lines of [["네"], ["네, 가입이요!"], ["4대보험은  가입할게요.", "가", "나", "다", "라", "마"]]) {
      const me = desk(); me.state.said.push(ALL, ...lines); me.state.history.push({ role: "assistant", text: "4대보험은 가입하실 건가요?" });
      assert.deepEqual(promisesIn(await me.spec(String((await me.run("make_document", contract({ fields: { insurance: read("가입", lines[0]!.replace(/\s+/g, " ")) } }))).artifact_id))), ["4대 보험: 가입"], lines[0]);
    }
  });

  await rule("⑧ 바뀐 약속 자리에 옛 약속이 남지 않는다 — 새 값이거나 비운다 · 다른 칸을 고칠 때는 그대로 · 빼 달라면 뺀다", async () => {
    const start = async () => { const me = desk(); me.state.said.push(ALL, "4대보험은 가입, 특약은 야간수당 없음"); const id = String((await me.run("make_document", contract({ fields: { insurance: read("가입", "4대보험은 가입"), extra: read("야간수당 없음", "특약은 야간수당 없음") } }))).artifact_id); return { me, id, edit: async (line: string, fields: Record<string, unknown>) => { me.state.said.push(line); const out = await me.run("make_document", contract({ artifact_id: id, request: line, fields })); return { out, now: promisesIn(await me.spec(id)) }; } }; };
    const BOTH = ["4대 보험: 가입", "그 밖의 약속: 야간수당 없음"], sorted = (list: Array<string | undefined>) => [...list].sort();
    assert.deepEqual(sorted((await (await start()).edit("시급은 11,500원으로 할게요", {})).now), sorted(BOTH), "다른 칸만 고침");
    assert.deepEqual(sorted((await (await start()).edit("시급은 11,500원으로 할게요", { insurance: read("가입") })).now), sorted(BOTH), "같은 값을 근거 없이 다시 넘긴 것은 그대로");
    assert.deepEqual((await (await start()).edit("생각해보니 가입 안 할래요 시급은 12,000원", { insurance: read("가입하지 않음", "생각해보니 가입 안 할래요 시급은 12,000원") })).now.includes("4대 보험: 가입하지 않음"), true);
    assert.deepEqual((await (await start()).edit("음 보험은 좀 바꿀게요 시급은 12,000원", { insurance: read("가입하지 않음", "보험은 안 들어요") })).now, ["그 밖의 약속: 야간수당 없음"], "근거를 찾지 못한 새 값 — 옛 값을 남기지 않고 비운다");
    const gone = await start(), out = await gone.edit("특약 그거 취소요", { extra: read("", "특약 그거 취소요") });
    assert.equal(out.out.version, 2); assert.deepEqual(out.now, ["4대 보험: 가입"]); assert.match(gone.me.tails.join("\n"), /그 밖의 약속은 뺐어요/);
  });

  await rule("⑦-2 값의 수는 근거로 댄 그 문장에 있는 수 — 대화 다른 곳의 수로는 안 된다 · 글이 아닌 값과 '확인 필요'는 적지 않는다", async () => {
    const { readPromises } = await import("../lib/integrations/document-promises"), { DOCUMENT_ASK_KINDS } = await import("../lib/integrations/document-asks");
    const kind = DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
    const extra = (value: unknown, ...said: string[]) => readPromises(kind, { extra: { value, said } }, ["월급날은 매달 10일이에요. 시급 11,000원", ...said]);
    for (const [value, said] of [["교통비 월 10만원 지원", "특약은 교통비 지원"], ["식대 하루 9만원 지급", "특약은 식대 하루 9천원"], ["상여금 오십만원 지급", "특약은 상여금 지급"], ["교통비 10일마다 지급", "특약은 교통비 지급"], ["교통비 월 ５０００００원", "특약은 교통비 5만원"], ["수습 육개월", "특약은 수습 3개월"], ["교통비 105만원", "특약은 매달 10, 5만원 교통비"], ["식대 35만원", "특약은 주 3 5만원 식대"]] as const) {
      const out = extra(value, said); assert.ok(!("extra" in out.read) && "extra" in out.unsure, `${said} → ${value}`);
    }
    for (const [value, said] of [["식대 하루 9,000원 지급", "특약은 식대 하루 9천원"], ["상여금 500,000원 지급", "특약은 상여금 오십만 원"], ["교통비 월 15,000원", "특약은 교통비 월 1만5천원"], ["식대 하루 9천원", "특약은 식대 하루 9000원 주기로"], ["수습 3개월 90%", "특약은 수습 3개월 동안 90%"]] as const) assert.equal(extra(value, said).read.extra, value, `${said} → ${value}`);
    // 문장 중간에서 잘라 뜻이 뒤집힌 근거 — 손님 글에서 바로 뒤가 '안 · 말고 · 빼고'다. 같은 말을 자르지 않고 쓴 곳이 있으면 근거가 된다
    const cut = (value: string, quote: string, ...said: string[]) => readPromises(kind, { insurance: { value, said: [quote] } }, said).read.insurance;
    assert.deepEqual([cut("가입", "4대보험은 가입", "4대보험은 가입 안 해요"), cut("가입", "4대보험 가입", "4대보험 가입은 빼고 써 주세요"), cut("가입", "4대보험은 가입", "4대보험은 가입 안 해요", "생각해 보니 4대보험은 가입할게요"), cut("가입하지 않음", "4대보험은 가입 안 해요", "4대보험은 가입 안 해요")], [undefined, undefined, "가입", "가입하지 않음"]);
    // 끝이 '안 · 못'이 아니어도 뜻이 뒤집힌 조각이다(2026-12-28 독립 대조) — 정한 말('해야 해요')은 그대로 근거다
    for (const tail of ["은 어려워요", "은 무리예요", "은 절대 안 해요", "은 생각 없어요", "해야 하나요?", "할까 말까 해요"]) assert.equal(cut("가입", "4대보험 가입", `4대보험 가입${tail}`), undefined, tail);
    assert.equal(cut("가입", "4대보험 가입", "4대보험 가입해야 해요"), "가입");
    for (const [whole, quote] of [["4대보험은 가입하면 안 돼요", "4대보험은 가입"], ["보험은 미가입해요", "가입해요"], ["알바생이 4대보험 가입해 달라고 하는데 어떻게 하죠?", "4대보험 가입해"]] as const) assert.equal(cut("가입", quote, whole), undefined, whole);
    // 근거로 댄 문장에 없는 약속은 적지 않는다(지어낸 특약)
    assert.equal(readPromises(kind, { extra: { value: "퇴직금 없음 · 무단결근 시 벌금", said: ["서명 받아 주세요"] } }, ["서명 받아 주세요"]).read.extra, undefined);
    assert.equal(readPromises(kind, { extra: { value: "식대 지급 · 무단결근 시 벌금 지급", said: ["식대 지급해요"] } }, ["식대 지급해요"]).read.extra, undefined);
    // 한 약속 안에 섞어 넣은 벌금 · 뒤집힌 뜻 · 한글로 쓴 다른 수 — 근거 문장에 없으면 적지 않는다(2026-12-28 독립 대조)
    for (const [value, quote, ok] of [
      ["퇴사 시 위약금 이백 지급", "퇴사할 땐 한 달 전에 말해 주기로 했어요", false], ["퇴사 삼십 일 전 통보", "퇴사할 땐 한 달 전에 말해 주기로 했어요", false], ["퇴사 보름 전 통보", "퇴사할 땐 한 달 전에 말해 주기로 했어요", false],
      ["밥값 매일 지급하되 지각 시 벌금 부과", "밥값은 매일 줘요", false], ["주휴일 근무 시 수당 없음", "주휴일은 일요일", false], ["교통비 월급에서 공제", "교통비 월급날 같이 줘요", false],
      ["퇴사 한 달 전 통보", "퇴사할 땐 한 달 전에 말해 주기로 했어요", true], ["퇴사 보름 전 통보", "그만둘 땐 퇴사 15일 전에 말해 줘요", true], ["지각 시 벌금 5천원", "지각하면 벌금 오천원이에요", true], ["식대 미지급", "식대는 안 줘요", true], ["유니폼 비용 공제 없음", "유니폼 비용은 월급에서 공제 안 해요", true],
    ] as const) assert.equal(extra(value, quote).read.extra, ok ? value : undefined, `${value} ← ${quote}`);
    // 가벼운 말로 붙인 조건 · 줄을 바꿔 숨긴 약속 · 바뀐 단위 · 날짜의 수 · 거둔 말의 조각(2026-12-28 독립 대조 11차)
    for (const [value, quote, ok] of [
      ["밥값 매일 지급(지각한 날은 지급 중단)", "밥값은 매일 줘요", false], ["지각하면 밥값 주지 아니함", "밥값은 매일 줘요. 지각하면 어떡하죠?", false], ["수습 3개월 동안 시급 일부만 지급", "수습은 3개월이에요", false],
      ["밥값 매일 지급\n퇴사 시 교육비 청구", "밥값은 매일 줘요", false], ["밥값 매일 지급\n퇴사 시 교육비 납부", "밥값은 매일 줘요", false], ["밥값 매일 지급 퇴사 시 교육비 납부", "밥값은 매일 줘요", false],
      ["교통비 주 5만원 지원", "교통비는 월 5만원 줘요", false], ["교통비 월 5만원 지원", "교통비는 한 달에 5만원 줘요", true], ["교통비 월 5만원 지원", "교통비는 매달 5만원 줘요", true], ["식대 주 2만원 지급", "식대는 일주일에 2만원 줘요", true], ["식대 주 2만원 지급", "식대는 매주 2만원 줘요", true],
      ["교통비 월 10원 지원", "교통비는 매달 10일에 줘요", false], ["명절 상여금 지급", "명절엔 보너스 줘요", true], ["성과급 지급", "성과급은 일부 직원에게 줘요", true],
    ] as const) { const got = extra(value, quote).read.extra; assert.equal(got !== undefined, ok, `${value} ← ${quote} → ${got}`); }
    for (const [value, quote, whole] of [["식대 지급", "식대는 주기로", "식대는 주기로 했다가 취소했어요"], ["식대 지급", "식대는 주려고", "식대는 주려고 했는데 고민이에요"]] as const) assert.equal(readPromises(kind, { extra: { value, said: [quote] } }, [whole]).read.extra, undefined, whole);
    assert.equal(cut("가입", "4대보험 가입하려고", "4대보험 가입하려고 했는데 그만뒀어요"), undefined); assert.equal(readPromises(kind, { extra: { value: "밥값 매일 지급", said: ["밥값은 매일 주기로 했고"] } }, ["밥값은 매일 주기로 했고 교통비는 주려다 취소했어요"]).read.extra, "밥값 매일 지급", "다른 약속을 거둔 말");
    // 약속 칸이면 어느 칸이든 같은 확인을 받는다 — 4대 보험 칸으로 벌금 · 지어낸 말이 들어갔다(2026-12-28 독립 대조 12차)
    const NO = "4대보험은 가입 안 해요.", ins = (value: string, quotes: string[], said = quotes) => readPromises(kind, { insurance: { value, said: quotes } }, said).read.insurance;
    for (const value of ["가입하지 않음 · 무단결근 시 벌금 부과", "가입하지 않음(프리랜서 계약으로 처리)", "가입하지 않음 · 퇴직금은 지급하지 않음", "가입하지 않음\n급여에서 손해액 공제", "가입하지 않음, 위약금 200만원"]) assert.equal(ins(value, [NO]), undefined, value);
    for (const [quote, said] of [["쉬는 시간 없음.", ["쉬는 시간 없음."]], ["쉬는 시간 없음.", ["4대보험은 어떻게 해야 해요?", "쉬는 시간 없음."]], ["월급날은 매달 10일이에요", ["월급날은 매달 10일이에요"]], ["화재보험은 들었어요", ["화재보험은 들었어요"]], ["화재보험은 가입했어요", ["4대보험은 나중에요", "화재보험은 가입했어요"]], ["가게 이름은 한빛보험이에요", ["가게 이름은 한빛보험이에요"]], ["서명 받아 주세요", ["서명 받아 주세요"]]] as const) assert.equal(ins("가입하지 않음", [quote], [...said]), undefined, `보험 이야기가 아닌 문장: ${quote} / ${said.join(" ")}`);
    for (const [value, quotes, said] of [["가입하지 않음", [NO]], ["가입", ["4대보험은 가입할게요"]], ["가입하지 않음", ["죄송해요 3.3%로 할게요"]], ["가입하지 않음(3.3% 공제)", ["보험 말고 3.3%로 할게요"]], ["고용 · 산재만", ["고용이랑 산재만 들어 줄 거예요."]], ["고용보험만 가입", ["고용보험만 들어 줘요"]], ["가입", ["보험 다 넣어 줄게요"]], ["가입", ["가입으로 바꿔 주세요"]], ["가입", ["화재보험은 있고 4대보험도 가입해요"]], ["직원이 원하면 가입", ["4대보험은 가입할게요. 직원이 원하면요"]], ["수습 3개월 뒤부터 가입", ["보험은 수습 석 달 지나고 뒤부터 들게요"]], ["국민연금 제외하고 가입", ["보험은 국민연금만 빼고 들어 줄게요"]], ["가입", ["아 그냥 다 들어 주는 걸로 바꿔 주세요"], ["보험은 고용이랑 산재만 들어 줄 거예요", "아 그냥 다 들어 주는 걸로 바꿔 주세요"]]] as Array<[string, string[], string[]?]>) assert.equal(ins(value, quotes, said ?? quotes), value, `${value} ← ${quotes.join(" ")}`);
    // 조각 뒤가 그 말을 뒤집는다 — 표에 적은 꼴이 아니어도 같은 마디에 '않 · 못 · 없'이 있으면. 뒤 마디의 다른 이야기는 아니다
    for (const whole of ["4대보험 가입시키지 않아요", "4대보험 가입은 좀 그래요", "4대보험 가입은 하고 싶은데 안 될 것 같아요", "4대보험 가입까지는 못 해 줘요"]) assert.equal(cut("가입", "4대보험 가입", whole), undefined, whole);
    for (const [quote, whole] of [["밥값은 매일 줘요", "밥값은 매일 줘요 교통비는 없어요"], ["밥값은 매일 주", "밥값은 매일 주고 교통비는 안 줘요"], ["밥값은 매일", "밥값은 매일 드리는데 교통비는 없어요"]] as const) assert.equal(readPromises(kind, { extra: { value: "밥값 매일 지급", said: [quote] } }, [whole]).read.extra, "밥값 매일 지급", whole);
    for (const [value, quote] of [["지각 시 임금 감액", "지각하면 안 돼요"], ["교통비 매일 5만원 지원", "교통비는 월 5만원 줘요"], ["식대 하루 5천원 지급", "식대는 한 달에 5천원 줘요"]] as const) assert.equal(extra(value, quote).read.extra, undefined, `${value} ← ${quote}`);
    assert.equal(extra("식대 매일 5천원 지급", "식대는 하루에 5천원 줘요").read.extra, "식대 매일 5천원 지급"); assert.equal(extra("식대 매일 5천원 지급", "일하는 날마다 식대 5천원 줘요").read.extra, "식대 매일 5천원 지급");
    for (const [value, quote] of [["밥값 본인 부담", "밥값은 매일 줘요"], ["밥값은 급여에 포함", "밥값은 매일 줘요"], ["밥값 지급은 근로자 책임", "밥값은 매일 줘요"], ["밥값 첫 달만 지급", "밥값은 매일 줘요"]] as const) assert.equal(extra(value, quote).read.extra, undefined, `${value} ← ${quote}`);
    for (const [value, quote] of [["식대는 시급에 포함", "식대는 시급에 포함이에요"], ["식대 시급에 포함", "식대까지 다 해서 시급이에요"], ["유니폼 세탁비 직원 부담", "유니폼 세탁비는 직원 부담이에요"], ["밥값 첫 달만 지급", "밥값은 처음 한 달만 줘요"]] as const) assert.equal(extra(value, quote).read.extra, value, `${value} ← ${quote}`);
    // '네'는 그 약속을 물었을 때만 근거다 — 우리가 묻지도, 손님이 꺼내지도 않은 보험이 '네' 한마디로 적혔다
    const yes = (ours: string[]) => readPromises(kind, { insurance: { value: "가입", said: ["네"] } }, ["시급 11,000원", "네"], new Set(), ours).read.insurance;
    assert.equal(yes(["서명 링크를 만들까요?"]), undefined); assert.equal(yes(["4대보험은 가입하실 건가요?"]), "가입");
    // 한글로 쓴 수도 같은 수로 견준다
    for (const [value, quote] of [["식대 월 5만원 지급", "식대는 월 오만 줄게요"], ["수습 3개월", "수습은 석 달이에요"], ["휴일 근무 2배 지급", "휴일 근무는 두 배로 줘요"]] as const) assert.equal(extra(value, quote).read.extra, value, quote);
    for (const [value, quote] of [["식대 월 오만 지급", "식대는 월 3만원 줄게요"], ["수습 두 달", "수습은 석 달이에요"], ["휴일 근무 세 배 지급", "휴일 근무는 두 배로 줘요"], ["식대 하루 팔천 지급", "식대는 하루 구천원 줘요"], ["식사 두 끼 제공", "식사는 한 끼 제공해요"], ["휴가 사흘 지급", "휴가는 이틀 지급해요"], ["교육 스무 시간 지급", "교육은 열 시간 지급해요"]] as const) assert.equal(extra(value, quote).read.extra, undefined, quote);
    for (const odd of ["확인 필요", { a: 1 }, ["식대"], true]) { const out = extra(odd, "특약은 식대 지급"); assert.deepEqual([out.read, out.unsure], [{}, { extra: "" }], JSON.stringify(odd)); }
  });
  await rule("⑨ 적은 것 · 적지 못한 것을 답 끝에 그대로 보여 준다 · 바뀐 것이 없으면 말하지 않는다", async () => {
    const me = desk(); me.state.said.push(ALL, "4대보험은 가입 안 해요. 특약은 식대 지급. 주말만요");
    const id = String((await me.run("make_document", contract({ fields: { insurance: read("가입하지 않음", "4대보험은 가입 안 해요"), extra: read("식대 지급(주말만)", "특약은 식대 지급", "주말만요") } }))).artifact_id);
    assert.equal(me.tails.join("\n"), "계약서에 이렇게 적었어요.\n- 4대 보험: 가입하지 않음\n- 그 밖의 약속: 식대 지급(주말만)\n다르면 말해 주세요.");
    const same = { insurance: read("가입하지 않음", "4대보험은 가입 안 해요"), extra: read("식대 지급(주말만)", "특약은 식대 지급", "주말만요") };
    me.state.said.push("시급은 11,500원으로 할게요"); await me.run("make_document", contract({ artifact_id: id, fields: same }));
    // AI 가 넘기지 않아 코드가 손님 말에서 읽어 바꾼 칸은 무엇을 적었는지 보인다(2026-12-28 독립 대조 14차 — 코드가 잘못 읽은 '3일'이 말없이 적혔다)
    assert.equal(me.tails.join("\n"), "계약서에 이렇게 적었어요.\n- 시급: 11,500원\n다르면 말해 주세요.", "다른 칸만 고침 — 약속은 그대로 읽었다");
    // 손님이 보험 이야기를 했는데 AI 가 넘기지 않았다(그 말 바로 뒤 · 한 차례 지난 뒤) — 지금 적힌 값을 보여 준다(옛 값이 말없이 남지 않게)
    me.state.said.push("아 가입하는 걸로요. 시급도 올릴게요", "11,700원이요, 시급은 11,700원"); await me.run("make_document", contract({ artifact_id: id }));
    assert.match(me.tails.join(""), /4대 보험: 가입하지 않음/);
    const you = desk(); you.state.said.push(ALL, "4대보험은 가입이에요"); await you.run("make_document", contract());
    assert.equal(you.tails.join(""), "4대 보험은 아직 적지 않았어요. ‘4대보험은 가입’처럼 한 문장으로 써 주시면 넣을게요.");
    const none = desk(); none.state.said.push(ALL, "특약은 없어요"); await none.run("make_document", contract({ fields: { extra: read("", "특약은 없어요") } }));
    assert.equal(none.tails.join(""), "", "없다고 한 약속은 묻지 않는다");
    const plain = desk(); plain.state.said.push(ALL); await plain.run("make_document", contract());
    assert.equal(plain.tails.join(""), "", "약속 이야기가 없으면 아무 말도 붙지 않는다");
  });

  await rule("⑩ 되풀이 글 · 긴 빈칸에도 칸 읽기가 멈추지 않는다", async () => {
    const { documentFieldValues } = await import("../lib/integrations/document-fields"), { readPromises } = await import("../lib/integrations/document-promises");
    const { DOCUMENT_ASK_KINDS } = await import("../lib/integrations/document-asks");
    const kind = DOCUMENT_ASK_KINDS.find((item) => item.id === "labor-contract")!;
    for (const unit of ["1", "1000", "1,", "일이삼", "500원 더 올려 ", "화재보험 ", " ", "\t", "\n", "\r\n", " \n", "가\n", "시급\n", "가입 ", "네 ", "말고 ", "4대보험 ", "특약 ", "안 ", "월급 ", "원하면 ", "만 ", "4대보험 가입, ", "특약은 식대 지급, ", "월·", "토요일도 ", "7시까지 ", "3일 당겨 ", "요즘 ", "가게가 "]) for (const head of ["4대보험 ", "특약은 "]) {
      const text = head + unit.repeat(Math.ceil(12_000 / unit.length)), from = performance.now();
      documentFieldValues(kind, [text, text]);
      readPromises(kind, { insurance: read("가입", text), extra: read(text, text) }, [text, text]);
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
    const id = String((await me.run("make_document", contract({ fields: { insurance: read("가입하지 않음", "4대보험은 가입하지 않아요") } }))).artifact_id);
    for (const line of ["시급은 11,500원으로 할게요", "주휴일은 토요일", "하는 일은 조리예요", "주소는 서울 마포구 공덕동 999-8", "시작일은 1월 20일로 바꿔 줘"]) { me.state.said.push(line); assert.equal(typeof (await me.run("make_document", contract({ artifact_id: id, request: line }))).version, "number", line); }
    const text = await me.spec(id);
    assert.ok(text.includes('"4대 보험: 가입하지 않음"'), String(text.match(/"4대 보험:[^"]*"/)));
    assert.ok(text.includes("2027년 1월 20일") && !/바꿔|해 줘|할게/.test(text), text);
  });

  await rule("② 값이 바뀌면 새 판에 그 값이 있고 앞에 준 값도 그대로 — 칸마다", async () => {
    for (const [line, want, fields] of [
      ["4대보험 가입으로 넣어 줘", "4대 보험: 가입", { insurance: read("가입", "4대보험 가입으로 넣어 줘") }], ["주휴수당은 시급과 따로 준다고 적어 줘", "주휴수당은 시급과 따로 준다", { extra: read("주휴수당은 시급과 따로 준다", "주휴수당은 시급과 따로 준다고 적어 줘") }],
      ["시급은 11,500원으로 할게요", "11,500원", {}], ["주소는 서울 마포구 공덕동 999-8", "공덕동 999-8", {}], ["주휴일은 토요일", "매주 토요일", {}],
    ] as Array<[string, string, Record<string, unknown>]>) {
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
    const text = await me.spec(String((await me.run("make_document", contract({ fields: { insurance: read("가입", "4대보험은 가입"), extra: read("수습 3개월은 시급의 90%", "수습 3개월은 시급의 90%") } }))).artifact_id));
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
