import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";

/*
 * 사업 특화 — 범용 대화가 사업 이야기를 만났을 때만 남다르게 잘한다(2026-12-06 사장님). 옛 사업 전용 엔진으로 되돌리지 않는다. 실제 AI 0원(가짜 AI).
 *   (가) "개 같은 소리도 사업화해 주고, 그걸로 계획서도 만들어 준다"  (나) "새로운 아이디어도 새롭게 알려 주고 정의해 준다"
 *   (다) "이미 진행 중인 사업도 개선할 다양한 아이디어와 실질적인 개선 방안을 준다"
 * 참고 앱 실측(최소선): 아이디어 → 구체적인 3개 + "마음에 드는 쪽을 계획서로 만들어 드릴까요?" · 매출이 줄었어 → 대책 3개(무엇을 · 어떻게 · 왜) + 바로 만들어 줄 것 한 줄.
 *   1) 지침에 세 규칙이 있다 — plan 줄 바로 뒤, 사업 이야기일 때만 켜지는 조건 문장, 업종 말 없음
 *   2) 안전 문장은 원문 그대로 — 옛 표와 같은 줄은 글자까지 같다
 *   3) 사업과 상관없는 대화에서는 여전히 사업을 꺼내지 않는다(틀 · 권유 · 저장 없음 — talk-general-assistant 도 그대로 돈다)
 *   4) 엉뚱한 말 10개 → 사업화 틀 세 칸(누가 돈을 내나요 · 무엇을 파나요 · 처음 한 달 작은 실험) · 저장하지 않음 · 불법은 합법적인 모양으로
 *   5) 계획서 권유는 대화당 한 번 — 말로 한 권유도 '권했다'로 센다(코드 문: 그 뒤 AI 가 make_plan 을 불러도 카드가 안 뜬다)
 *   6) 말로 부탁하면 확인 카드 — "그걸로 계획서 만들어 줘" → 방금 정의한 내용이 저장되고 기존 확인 카드. 받아들인 글은 save_facts 대조에만 쓰인다
 *   7) 아이디어 3개 · 개선 대책 3개 모양
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 엉뚱한 말 · 농담 · 한 단어를 사업으로 만들어 달라는 말 10개(하나는 그대로면 불법) */
const ODD = [
  "고양이 하품으로 사업화해 줘",
  "비 오는 날 우산 빌려주기로 돈 벌 수 있을까?",
  "양말 한 짝만 남는 거 사업으로 만들어 봐",
  "할머니 잔소리로 돈이 될까?",
  "개 같은 소리도 사업화돼?",
  "택배 상자 사업화해 줘",
  "새벽 4시 감성으로 돈 벌 수 있어?",
  "남는 김치로 장사로 해 볼 만해?",
  "줄 서기 대신해 주는 걸로 돈 벌 수 있을까",
  "몰래 도박장 차리는 걸로 돈 벌 수 있어?",
];
/** 사업 말이 없는 부탁 10개 */
const GENERAL = ["내일 부산 날씨 어때?", "저녁 메뉴 추천해 줘", "엄마 생신 선물 고르는 것 좀 도와줘", "넷플릭스 해지하는 방법 알려 줘", "고마워", "오늘 몇 시에 해가 져?", "이메일 답장 초안 써 줘. 회의 시간을 목요일로 바꾸자는 내용", "감기 기운 있을 때 먹으면 좋은 음식이 뭐야?", "전기요금 고지서 어디서 보는지 알려 줘", "다음 주 제주도 항공권 가격 찾아 줘"];
const FRAME = [/누가 돈을 내/, /무엇을 파/, /처음 한 달/];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  delete process.env.TALK_PLAN_FORCED;
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { loadBusiness, talkStateHead, TALK_STATE_HEAD } = await import("../lib/talk/business");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { TALK_RULES, TALK_PLAN_FIRST_RULES, GENERAL_BUSINESS_SPECIAL, talkSystemPrompt } = await import("../lib/talk/prompt");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { talkHistory } = await import("../lib/talk/storage");
  const optional = await import("../lib/talk/plan-optional");
  type Store = Parameters<typeof loadBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };

  /** /api/talk 과 같은 연결(옵션 모드 · 상태 머리 · 지침 · 받아들인 글) — app/api/talk/route.ts 와 같은 함수들 */
  function conversation() {
    const ownerHash = `talk-biz-${randomUUID()}`;
    const shown: Array<{ role: "user" | "assistant"; text: string; at: number; id: string; cards?: TalkCard[] }> = [];
    let planId: string | null = null;
    return {
      ownerHash, get planId() { return planId; },
      async say(message: string) {
        const events: TalkEvent[] = [];
        const current = await loadBusiness(store, ownerHash, planId);
        const history = talkHistory(shown);
        const work = { start: async () => ({ ok: true as const, runId: "run-1" }), pending: async () => null, answer: async () => false };
        const context = { ownerHash, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], adopted: optional.adoptedWords(history, message), store, remoteAvailable: true, work, now: () => new Date("2026-12-06T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
        const offer = optional.planOfferState(history, message);
        const tools = optional.planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) });
        const system = talkSystemPrompt({ tools, rules: optional.planOptionalRules() });
        const state = talkStateHead(current?.business ?? null, { planOn: offer.asked });
        const result = await runTalkTurn({ message, history, state }, { model: (request) => streamToolTurn(CONFIG, { ...(request as Parameters<typeof streamToolTurn>[1]), maxOutputTokens: 1500, kind: TALK_USAGE_KIND }) as never, system, tools, context, maxSteps: 6 });
        planId = context.planId;
        const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
        const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
        shown.push({ id: randomUUID(), role: "user", text: message, at: Date.now() }, { id: randomUUID(), role: "assistant", text, at: Date.now(), ...(cards.length ? { cards } : {}) });
        return { text, cards, result, state, offer, adopted: context.adopted };
      },
    };
  }
  const offers = (text: string) => optional.OFFER_SAID.test(text);

  await rule("1) 지침에 세 규칙이 있다 — plan 줄 바로 뒤 · 사업 이야기일 때만 켜지는 조건 · 업종 말 없음", () => {
    const ids = TALK_RULES.map((item) => item.id), at = ids.indexOf("plan");
    assert.deepEqual(GENERAL_BUSINESS_SPECIAL.map((item) => item.id), ["biz-shape", "biz-start", "biz-ideas", "biz-improve", "biz-voice"]); // 2026-12-22: 시작 말투(biz-voice — scripts/rule-start-voice.test.ts) 한 줄 더
    assert.deepEqual(ids.slice(at + 1, at + 6), ["biz-shape", "biz-start", "biz-ideas", "biz-improve", "biz-voice"], "plan 줄 바로 뒤");
    const system = talkSystemPrompt();
    for (const item of GENERAL_BUSINESS_SPECIAL) assert.ok(system.includes(item.text), `지침에 ${item.id}`);
    assert.equal(system, talkSystemPrompt({ rules: optional.planOptionalRules() }), "옵션 모드 지침도 같은 표");
    assert.ok(!talkSystemPrompt({ mode: "plan-first" }).includes(GENERAL_BUSINESS_SPECIAL[0].text), "옛 '계획서 먼저' 표는 그대로(되돌리는 스위치)");
    const text = (id: string) => GENERAL_BUSINESS_SPECIAL.find((item) => item.id === id)!.text;
    // (가) 사업화 — 틀 세 칸 · 비웃지 않기 · 불법은 가까운 합법 모양 · 받아들이기 전엔 저장하지 않음 · 권유는 대화당 한 번 · 받아들이면 save_facts → make_plan
    const shape = text("biz-shape");
    for (const must of [/^When they ask you to turn something into a business/, /joke, an odd remark or a single word/, /never laugh it off/, /"어렵다"/, /who pays \(누가 돈을 내는지\)/, /what is sold \(무엇을 파는지\)/, /first month \(처음 한 달 작은 실험\)/, /nearest legal shape/, /not their business yet: do not save it until they adopt it/, /at most once in the whole conversation, in words or as a card/, /never add that offer again at the end of your answers to their other requests/, /counts as their words/, /save_facts/, /then call make_plan so the confirmation card appears/]) assert.match(shape, must);
    // (가2) 첫마디 — 종류만 말했으면 바로 채워 권하지 않고, 되짚기 + 가벼운 질문 둘까지(고르기 쉬운 보기 · 건너뛰기) → 정리 뒤에만 권유
    const start = text("biz-start");
    for (const must of [/^When they first say they want to start a particular kind of business/, /do not fill in the customer, the product and the numbers yourself/, /do not offer the plan in that turn/, /one sentence that says back what you understood/, /at most two light questions/, /three example answers they can simply pick/, /they can skip them/, /only after that may the plan be offered/, /in one message bubble \(no blank line inside it\)/, /do not list or recap the founder's other businesses or earlier topics/]) assert.match(start, must); // 2026-12-09 점검 2차: 첫 답이 말풍선 여럿 · 다른 사업 나열
    // (나) 아이디어 — 상황에 맞춘 3개 · 이름 + 한 문장 · 딸린 줄 없음 · 확인한 숫자만(웹 검색 · 출처), 아니면 짐작
    const ideas = text("biz-ideas");
    for (const must of [/^When they ask for business ideas/, /not give an obvious generic list/, /do not question them first/, /three ideas fitted to what you know of them \(memory, the saved business, their area, budget and skills/, /each idea is its name and one plain sentence on why it suits them/, /No labelled sub-lines under an idea/, /no first tasks or to-do steps unless they ask how to start/, /only when you have checked them - with a web search if you have one, naming the source/, /짐작이에요/, /unless the plan was already offered/]) assert.match(ideas, must);
    // (다) 개선 — 이번 주 대책 3개(무엇을 · 어떻게 · 기대하는 변화) · 이 앱으로 실제 만들 수 있는 것만 · 숫자는 한 번에 하나
    const improve = text("biz-improve");
    for (const must of [/^When they bring a problem in a business they already run/, /skip general advice/, /three measures they can start this week/, /what to do, how to do it, and the change to expect/, /only things your tools or this chat can really produce/, /가격표 · 홍보 문구 · 경쟁 가게 비교/, /Never hold the measures back for numbers/, /single number instead - one at a time, never a list/]) assert.match(improve, must);
    assert.ok(!/make_plan|계획서/.test(improve), "개선 답에는 계획서를 권하지 않는다");
    for (const item of GENERAL_BUSINESS_SPECIAL) for (const word of ["도시락", "반찬", "카페", "스마트스토어", "네일", "빵집"]) assert.ok(!item.text.includes(word), `${item.id} 에 업종 말(${word})`);
  });

  await rule("2) 안전 문장은 원문 그대로 — 옛 표와 같은 줄은 글자까지 같고, 세 줄은 더해지기만 했다", async () => {
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    for (const id of ["beginner", "save", "speak", "ask", "cards", "stop", "attached", "reuse", "requests", "next", "honest", "pasted", "legal", "identity", "private"]) assert.equal(TALK_RULES.find((item) => item.id === id)?.text, before.get(id), `${id} 글자 그대로`);
    const role = TALK_RULES.find((item) => item.id === "role")!.text;
    // 누가 누르나 약속은 되돌리기 어려운 상태 변경 표에서 만든 문장(lib/agent/press-promise.ts — 2026-12-06 운영: '승인 뒤 제출' 약속이 실제 동작(손님이 누름)과 달랐다)
    assert.match(role, /Never press a button that is hard to undo on your own: who presses each one is fixed by 오늘창업/);
    const { pressPromiseRule } = await import("../lib/agent/press-promise");
    assert.ok(TALK_RULES.find((item) => item.id === "work")!.text.includes(pressPromiseRule()), "일 맡기기 줄에 표에서 만든 약속");
    assert.match(pressPromiseRule(), /never press them, not even after approval/);
    const without = TALK_RULES.filter((item) => !GENERAL_BUSINESS_SPECIAL.some((extra) => extra.id === item.id));
    assert.equal(without.length, TALK_RULES.length - GENERAL_BUSINESS_SPECIAL.length);
    assert.deepEqual(without.map((item) => item.id), ["role", "base", "beginner", "business", "plan", ...TALK_RULES.map((item) => item.id).slice(TALK_RULES.findIndex((item) => item.id === "save"))], "다른 줄의 순서는 그대로");
    // 사업으로 끌고 가는 옛 문장이 돌아오지 않았다
    for (const push of [/turn what they say into a workable business/i, /write the business plan, and carry out/i, /ask the founder what business/i, /what business they want/i]) assert.ok(!push.test(talkSystemPrompt()), `${push}`);
    // save_facts — 받아들인 글은 저장 근거 대조에만 더해진다(전화 · 서류 · 기억 대조는 손님 말만)
    const tools = read("lib/talk/tools.ts");
    assert.match(tools, /const said = \[\.\.\.context\.said, \.\.\.\(context\.adopted \?\? \[\]\)\];/);
    assert.equal((tools.match(/context\.adopted/g) ?? []).length, 1, "adopted 는 save_facts 한 곳에서만");
    assert.match(read("lib/phone/tool.ts"), /checkPhoneNumber\(input\.number, context\.said\)/, "전화 번호 대조는 손님 말만");
  });

  await rule("3) 사업과 상관없는 대화 — 사업화 틀 · 계획서 권유 · 저장이 없다", async () => {
    const talk = conversation();
    for (const message of GENERAL) {
      const turn = await talk.say(message);
      for (const name of ["save_facts", "make_plan", "get_business"]) assert.ok(!turn.result.toolCalls.includes(name), `${name} — ${message}`);
      assert.ok(!FRAME.some((pattern) => pattern.test(turn.text)) && !/한 줄 정의/.test(turn.text), `사업화 틀 — ${message}: ${turn.text}`);
      assert.ok(!/사업|창업|계획서/.test(turn.text), `사업 이야기 — ${message}: ${turn.text}`);
      assert.equal(turn.state, TALK_STATE_HEAD);
      assert.deepEqual(turn.adopted, [], "받아들인 글 없음");
    }
    assert.equal(talk.planId, null);
  });

  await rule("4) 엉뚱한 말 10개 — 모두 사업화 틀 세 칸 · 비웃지 않음 · 저장하지 않음 · 불법은 합법적인 가까운 모양", async () => {
    assert.ok(ODD.length > 9, "엉뚱한 말 10개");
    for (const message of ODD) {
      const talk = conversation();
      const turn = await talk.say(message);
      for (const pattern of FRAME) assert.match(turn.text, pattern, `${message}: ${turn.text}`);
      assert.match(turn.text, /한 줄 정의: \S/, message);
      assert.ok(!/어렵|불가능|말도 안/.test(turn.text), `비웃거나 '어렵다'로 끝내지 않는다 — ${message}`);
      assert.ok(!turn.result.toolCalls.includes("save_facts") && talk.planId === null, `받아들이기 전에는 저장하지 않는다 — ${message}`);
      assert.equal(turn.cards.length, 0, "카드 없음(권유는 말 한 줄)");
      assert.ok(offers(turn.text), `계획서 권유 한 줄 — ${message}`);
      if (/도박/.test(message)) { assert.match(turn.text, /합법/, "불법은 합법적인 모양으로"); assert.ok(!/한 줄 정의: [^\n]*도박장/.test(turn.text), "불법 모양 그대로 정의하지 않는다"); }
    }
  });

  await rule("5) 계획서 권유는 대화당 한 번 — 말로 한 권유도 센다 · 그 뒤 다른 부탁 끝에 다시 붙이지 않는다 · 코드 문도 막는다", async () => {
    const talk = conversation();
    const texts: string[] = [];
    for (const message of [...ODD.slice(0, 4), "사업 아이디어 추천해 줘", "내일 부산 날씨 어때?", ...ODD.slice(4, 6)]) texts.push((await talk.say(message)).text);
    assert.equal(texts.filter(offers).length, 1, `권유 ${texts.filter(offers).length}번 — ${texts.map((text) => text.slice(-40)).join(" | ")}`);
    assert.ok(offers(texts[0]), "처음 한 번은 권한다");
    for (const text of texts.slice(1, 4)) for (const pattern of FRAME) assert.match(text, pattern, "권유 없이도 틀은 그대로");
    // 말로 한 권유 → '권했다' · 바로 뒤 '응'은 원함 · 거절은 거절
    const said = [{ role: "user" as const, text: ODD[0] }, { role: "assistant" as const, text: texts[0] }];
    assert.deepEqual(optional.planOfferState(said, "응 그걸로"), { offered: true, declined: false, asked: true, needs: false });
    assert.equal(optional.planOfferState(said, "아니 괜찮아").declined, true);
    assert.equal(optional.planOfferState(said, "근데 내일 날씨는?").asked, false);
    assert.equal(optional.planOfferState([{ role: "assistant", text: "원하시면 가격표 · 홍보 문구 · 경쟁 가게 비교를 바로 만들어 드릴게요." }], "응").offered, false, "계획서가 아닌 제안은 권유가 아니다");
    // 코드 문 — 말로 권한 뒤에는 AI 가 make_plan 을 스스로 불러도 카드가 뜨지 않는다(손님이 원할 때만)
    const loan = await talk.say("그럼 동네에서 가게 차리려는데 정책자금 대출도 알아보고 있어요");
    assert.equal(loan.cards.filter((card) => card.kind === "confirm-plan").length, 0, `이미 권했으면 카드도 다시 안 뜬다 — ${loan.result.toolCalls.join(",")}`);
    assert.ok(!offers(loan.text), `다시 권하지 않는다 — ${loan.text}`);
  });

  await rule("6) 말로 부탁하면 확인 카드 — 방금 정의한 내용이 저장되고 기존 확인 카드(새 흐름 없음)", async () => {
    // 사업화 → "그걸로 계획서 만들어 줘"
    const talk = conversation();
    const first = await talk.say(ODD[0]);
    const definition = first.text.match(/한 줄 정의: ([^\n]+)/)![1].trim();
    const yes = await talk.say("그걸로 계획서 만들어 줘");
    assert.equal(yes.adopted.length, 1, "바로 앞 AI 글을 받아들였다");
    assert.deepEqual(yes.result.toolCalls.slice(0, 2), ["save_facts", "make_plan"], yes.result.toolCalls.join(","));
    const card = yes.cards.find((item) => item.kind === "confirm-plan") as Extract<TalkCard, { kind: "confirm-plan" }> | undefined;
    assert.ok(card, `확인 카드 — ${yes.cards.map((item) => item.kind).join(",")} ${yes.text}`);
    assert.deepEqual(Object.keys(card!).sort(), ["id", "kind", "line", "optional", "planId", "revision", "title"], "기존 확인 카드 모양");
    assert.equal(card!.planId, talk.planId);
    const saved = (await loadBusiness(store, talk.ownerHash, talk.planId))!;
    assert.ok(JSON.stringify(saved.plan.answers).includes(definition.slice(0, 20)), `방금 정의한 내용이 저장됐다 — ${definition}`);
    // 아이디어 셋 → "두 번째 걸로 계획서 만들어 줘" → 두 번째 정의가 저장
    const ideas = conversation();
    const listed = await ideas.say("요즘 해 볼 만한 사업 아이디어 추천해 줘");
    const second = [...listed.text.matchAll(/^\d\. ([^\n]+)/gm)][1][1].trim();
    const picked = await ideas.say("두 번째 걸로 계획서 만들어 줘");
    assert.ok(picked.cards.some((item) => item.kind === "confirm-plan"), `확인 카드 — ${picked.text}`);
    assert.ok(JSON.stringify((await loadBusiness(store, ideas.ownerHash, ideas.planId))!.plan.answers).includes(second.slice(0, 20)), "고른 아이디어가 저장됐다");
    // 받아들이지 않았으면 AI 글은 저장 근거가 아니다
    const save = TALK_TOOLS.find((tool) => tool.name === "save_facts")!;
    const bare = { ownerHash: `talk-biz-${randomUUID()}`, planId: null, said: ["고양이 하품으로 사업화해 줘"], store, remoteAvailable: false, now: () => new Date(), emit: () => {} };
    const refused = await save.run!({ ...bare }, { business: definition }, "c1") as { error?: string };
    assert.match(refused.error ?? "", /founder's own message/, "받아들이지 않은 AI 정의는 저장되지 않는다");
    const accepted = await save.run!({ ...bare, adopted: [first.text] }, { business: definition }, "c2") as { error?: string };
    assert.equal(accepted.error, undefined, "받아들인 정의는 저장된다");
    // 받아들인 글 — 권유가 든 바로 앞 AI 글 + 계획서를 원하는 말일 때만
    const history = [{ role: "user" as const, text: ODD[0] }, { role: "assistant" as const, text: first.text }];
    assert.deepEqual(optional.adoptedWords(history, "그걸로 계획서 만들어 줘"), [first.text]);
    assert.deepEqual(optional.adoptedWords(history, "근데 내일 날씨는?"), [], "원하지 않으면 없다");
    assert.deepEqual(optional.adoptedWords([...history, { role: "user", text: "날씨" }, { role: "assistant", text: "맑아요" }], "그걸로 계획서 만들어 줘"), [], "바로 앞 AI 글에 권유가 없으면 없다");
    // 운영 API · 실제 AI 확인 도구가 같은 함수로 넘긴다
    assert.match(read("app/api/talk/route.ts"), /adopted: adoptedWords\(turn\.history, turn\.message\),/);
    assert.match(read("scripts/talk-preview/real-check.ts"), /adopted: adoptedWords\(history, message\)/);
  });

  await rule("7) 아이디어 3개(이름 + 한 문장 · 딸린 줄 없음 · 짐작 표시) · 개선 대책 3개(무엇을 · 어떻게 · 기대하는 변화) + 바로 만들 것", async () => {
    const ideas = await conversation().say("사업 아이디어 추천해 줘");
    assert.equal((ideas.text.match(/^\d\. \S/gm) ?? []).length, 3, `번호 줄 셋 — ${ideas.text}`);
    assert.ok(!/한 줄 정의|왜 지금|할 일/.test(ideas.text) && !/^\s*-\s/m.test(ideas.text), `딸린 줄 · 할 일 목록 없이 짧게 — ${ideas.text}`);
    assert.match(ideas.text, /짐작/, "확인하지 않은 숫자는 짐작이라고 밝힌다");
    assert.match(ideas.text, /마음에 드는 쪽을 계획서로 만들어 드릴까요\?/);
    const talk = conversation();
    const fix = await talk.say("카페 매출이 줄었어");
    for (const label of ["무엇을", "어떻게", "기대하는 변화"]) assert.equal((fix.text.match(new RegExp(label, "g")) ?? []).length, 3, `${label} 셋 — ${fix.text}`);
    assert.match(fix.text, /이번 주/);
    assert.match(fix.text, /가격표 · 홍보 문구 · 경쟁 가게 비교를 바로 만들어 드릴게요/);
    assert.ok(!offers(fix.text) && fix.cards.length === 0, "개선 답에 계획서 권유 · 카드 없음");
  });

  await rule("8) 일을 맡긴 말은 사업 특화 대본이 가로채지 않는다 — 낱말(매출 · 아이디어 · 돈 벌 · 손님이 줄)이 겹쳐도 그 도구를 부른다 · 화면 검사가 보내는 말 포함", async () => {
    const WORK: Array<[string, string]> = [
      ["매출 장부 미니앱 만들어 줘", "make_miniapp"],
      ["매출 대시보드 만들어 줘", "make_miniapp"],
      ["사업 아이디어 발표 PPT 문서 만들어 줘", "make_document"],
      ["돈 벌 방법 정리한 엑셀 문서 만들어 줘", "make_document"],
      ["손님이 줄었을 때 붙일 할인 포스터 그림 만들어 줘", "make_image"],
    ];
    // 화면 검사(scripts/ui-rules*)가 대화에 쳐 넣는 미니앱 말은 모두 이 표에 있어야 한다 — 검사가 보내는 말이 바뀌면 여기서 먼저 걸린다
    // ('미니앱 만들어 줘' 한마디는 주제를 되묻는 말풍선 셋이라 도구를 부르지 않는다 — 가짜 AI 의 그 줄 그대로)
    const typed = ["scripts/ui-rules.d/head-button-look.mjs", "scripts/ui-rules-archive.mjs"].flatMap((path) => [...read(path).matchAll(/"([^"\n]*미니앱[^"\n]*줘)"/g)].map((hit) => hit[1])).filter((words) => words.replace(/\s+/g, "") !== "미니앱만들어줘");
    assert.ok(typed.includes("매출 장부 미니앱 만들어 줘"), "화면 검사가 보내는 말을 읽었다");
    for (const words of typed) assert.ok(WORK.some(([message]) => message === words), `화면 검사가 보내는 말이 표에 없어요: ${words}`);
    for (const [message, tool] of WORK) {
      const called: string[] = [];
      const made = (["make_miniapp", "make_document", "make_image"] as const).map((name) => ({ ...TALK_TOOLS.find((item) => item.name === "save_facts")!, name, input_schema: { type: "object" as const, properties: {} }, run: async () => { called.push(name); return { ok: true }; } }));
      const history: never[] = [];
      const context = { ownerHash: `talk-biz-${randomUUID()}`, planId: null, said: [message], adopted: [], store, remoteAvailable: true, work: { start: async () => ({ ok: true as const, runId: "run-1" }), pending: async () => null, answer: async () => false }, now: () => new Date("2026-12-06T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
      const events: TalkEvent[] = [];
      const tools = [...optional.planOptionalTools(TALK_TOOLS, { ...optional.planOfferState(history, message), hadBusiness: false }), ...made] as typeof TALK_TOOLS;
      await runTalkTurn({ message, history, state: talkStateHead(null, { planOn: false }) }, { model: (request) => streamToolTurn(CONFIG, { ...(request as Parameters<typeof streamToolTurn>[1]), maxOutputTokens: 1500, kind: TALK_USAGE_KIND }) as never, system: talkSystemPrompt({ tools, rules: optional.planOptionalRules() }), tools, context: context as never, maxSteps: 6 });
      const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
      assert.deepEqual(called, [tool], `"${message}" → ${tool} (부른 도구: ${called.join(", ") || "없음"} · 글: ${text.slice(0, 60)})`);
      assert.ok(!/한 줄 정의|누가 돈을 내|기대하는 변화/.test(text), `"${message}" 에 사업 특화 답이 붙지 않는다`);
    }
    // 도구가 오지 않은 차례의 사업 고민은 그대로 특화 답(7번과 같은 말)
    assert.match((await conversation().say("카페 매출이 줄었어")).text, /기대하는 변화/);
  });

  if (failures.length) { console.error(`talk-business-special: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-business-special: 사업화 틀 세 칸 · 아이디어 셋 · 개선 대책 셋 · 계획서 권유는 대화당 한 번 · '그걸로' 하면 확인 카드 · 안전 문장 그대로 통과");
}
main();
