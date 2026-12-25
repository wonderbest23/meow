import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import type { TalkCard, TalkEvent } from "../lib/talk/protocol";

/*
 * 계획서는 고르는 옵션(2026-12-05 사장님: "사업기획서 제작은 그냥 별도옵션으로 결제 … 홈페이지개설이나 디자인 그런것도 참고 앱처럼 … 지금은 무조건 결제를 유도하는 형태") — 실제 AI 0원.
 *   a) 스위치      2026-12-05 범용 비서 결정으로 옵션 모드가 기본(모든 손님). 옛 '계획서 먼저'는 TALK_PLAN_FORCED=1 하나로만 되돌린다(예전: 운영자 + TALK_PLAN_OPTIONAL=1 일 때만 — 뜻을 바꿨다)
 *   b) 지침        범용 비서 표(TALK_RULES) — 옛 표에서 role · loose(→ business · plan) · work 한 문장만 다르다. 안전 · 서식 · 개인 정보 규칙은 글자 그대로. 첫 문장 차례에 make_plan 을 권하지 않는다
 *   c) 코드 문     make_plan 은 ① 첫 사업 문장 차례 ② 이미 권한 뒤 ③ 손님이 거절한 뒤에는 손님이 원할 때만 카드를 낸다(AI 가 불러도) — 결제 카드가 강제로 뜨지 않는다
 *   d) 가짜 AI 20+ 첫 문장  계획서 · 결제 카드 없이 대화가 이어지고, 지금 할 수 있는 일(홈페이지 · 사업자등록)을 말한다. 금액 질문 · '결제' 없음
 *   e) 거절해도 계속  "계획서는 괜찮아요" 뒤에도 홈페이지 · 사업자등록 · 보관함 도구가 돌고, 대출 이야기에도 계획서 카드가 다시 뜨지 않는다. 손님이 원하면 그때 옵션 카드
 *   f) 결제 화면으로 가는 길은 옵션 카드 하나 — 자율 채팅 소스에서 /plan/pay 는 ConfirmPlanCard 안에만
 *   g) 계획서 모델  PLAN_ANTHROPIC_MODEL(요금표에 있는 Claude 모델만) — 기본은 지금 그대로, 계획서 쓰기 길(설계도 · 장 · 직접 생성)만 바뀐다
 *   h) 이어 하기 · 저장  다시 들어와도 '사업계획서 만들기'로 이끌지 않는다. 홈페이지 · 보관함 결과 카드와 옵션 카드 표시는 기기 기록에 남는다
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
const AMOUNT_ASK = /(얼마|예산|금액|몇\s*시간)[^.?!\n]*\?/;

/** 업종 · 말투가 다른 첫 사업 문장 24개 — 값이 말이 되는지(이름 · 다음 일 · 질문 하나) 본다 */
const FIRSTS = [
  "아파트 단지 상가에서 혼자 수제 도시락 가게를 열고 싶어요. 도시락 하나 8,000원에 포장으로만 팔아요.",
  "온라인으로 수제 향초를 만들어 팔고 싶어요",
  "동네에서 초등학생 수학 과외를 시작하려고 해요",
  "강아지 산책 대행을 해 보고 싶어요",
  "대학가 앞에 작은 카페를 열려고요",
  "네일샵을 1인으로 운영하고 싶어요",
  "스마트스토어에서 캠핑용품을 팔 거예요",
  "꽃집을 하고 싶은데 처음이에요",
  "중고 카메라를 사서 고쳐 되파는 일을 하려고요",
  "집에서 반찬을 만들어 배달하고 싶어요",
  "필라테스 스튜디오 창업 준비 중입니다",
  "유튜브 영상 편집 외주를 받으려고 해요",
  "동네 세탁 수거 배달 서비스를 하고 싶어요",
  "아이들 대상 코딩 공부방을 열 생각이에요",
  "수제 쿠키를 만들어 인스타로 팔고 싶어요",
  "1인 인테리어 시공 업체를 차리려고 합니다",
  "푸드트럭으로 타코를 팔고 싶어요",
  "반려묘 수제 간식 쇼핑몰을 열고 싶어요",
  "사진관을 열어서 증명사진이랑 프로필 사진을 찍고 싶어요",
  "중장년 대상 스마트폰 사용법 강의를 하려고요",
  "빈티지 옷을 모아서 온라인으로 팔 거예요",
  "작은 동네 빵집을 하고 싶어요",
  "프리랜서로 로고 디자인을 해 주고 싶어요",
  "무인 아이스크림 할인점을 열려고 해요",
];

async function main() {
  process.env.PERSISTENCE_MODE = "demo-memory";
  process.env.INTAKE_ESTIMATE = "1";
  process.env.NEXT_PUBLIC_BUSINESS_INTAKE_V2 = "1";
  process.env.SYNTHETIC_TALK_DELAY_MS = "0";
  await import("./synthetic-e2e/fake-anthropic.mjs" as string);
  const { saveIntakeCommand } = await import("../lib/plan-builder/intake-service");
  const { loadPlanState } = await import("../lib/plan-builder/plan-server-store");
  const { loadBusiness, startBusiness, talkStateHead } = await import("../lib/talk/business");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { TALK_PLAN_FIRST_RULES, TALK_RULES, talkSystemPrompt } = await import("../lib/talk/prompt");
  const { runTalkTurn } = await import("../lib/talk/engine");
  const { streamToolTurn } = await import("../lib/llm/tool-turn");
  const { talkModel, TALK_USAGE_KIND } = await import("../lib/talk/config");
  const { talkHistory, cleanTalkCard } = await import("../lib/talk/storage");
  const optional = await import("../lib/talk/plan-optional");
  const { planWritingModel, resolvePlanWritingLLMConfig, DEFAULT_ANTHROPIC_MODEL, PLAN_ANTHROPIC_MODEL_ENV } = await import("../lib/llm/config");
  const { rowCostUsd } = await import("../lib/llm/cost");
  type Store = Parameters<typeof startBusiness>[0];
  const store: Store = {
    async loadPlan(ownerHash, planId) { return (await loadPlanState(ownerHash)).plans.find((plan) => plan.id === planId) ?? null; },
    async save(ownerHash, command) { const { plan, snapshot } = await saveIntakeCommand(ownerHash, command, { aiAvailable: false, aiAllowed: false }); return { plan, snapshot }; },
  };
  const CONFIG = { provider: "anthropic" as const, apiKey: "synthetic-not-a-real-key", model: talkModel({}) };
  const transcript: string[] = [];

  /** 가짜 AI 로 손님 말 하나 — /api/talk 과 같은 연결(스위치가 켜졌을 때 도구 · 지침을 바꾸는 줄 그대로) */
  function conversation(on = true) {
    const ownerHash = `talk-opt-${randomUUID()}`;
    const shown: Array<{ role: "user" | "assistant"; text: string; at: number; id: string; cards?: TalkCard[] }> = [];
    let planId: string | null = null;
    return {
      ownerHash, get planId() { return planId; },
      async say(message: string) {
        const events: TalkEvent[] = [];
        const current = await loadBusiness(store, ownerHash, planId);
        const history = talkHistory(shown);
        const context = { ownerHash, planId, said: [...history.filter((turn) => turn.role === "user").map((turn) => turn.text), message], store, remoteAvailable: false, now: () => new Date("2026-12-05T03:00:00Z"), emit: (event: TalkEvent) => events.push(event) };
        const offer = optional.planOfferState(history, message);
        const tools = on ? optional.planOptionalTools(TALK_TOOLS, { ...offer, hadBusiness: Boolean(current) }) : TALK_TOOLS;
        const system = talkSystemPrompt({ tools, ...(on ? { rules: optional.planOptionalRules() } : { mode: "plan-first" as const }) });
        // /api/talk 과 같은 상태 머리 — 사업 상태는 사업이 있거나 계획서가 켜졌을 때만
        const result = await runTalkTurn({ message, history, state: talkStateHead(current?.business ?? null, { planOn: !on || offer.asked }) }, { model: (request) => streamToolTurn(CONFIG, { ...request, maxOutputTokens: 1500, kind: TALK_USAGE_KIND }), system, tools, context, maxSteps: 6 });
        planId = context.planId;
        const text = events.flatMap((event) => (event.type === "text" ? [event.text] : [])).join("");
        const cards = events.flatMap((event) => (event.type === "card" ? [event.card] : []));
        shown.push({ id: randomUUID(), role: "user", text: message, at: Date.now() }, { id: randomUUID(), role: "assistant", text, at: Date.now(), ...(cards.length ? { cards } : {}) });
        transcript.push(`손님: ${message}\nAI: ${text.replace(/\n+/g, " / ")}${cards.length ? `\n   [카드: ${cards.map((card) => card.kind === "result" ? `result:${card.what}` : card.kind).join(", ")}]` : ""}`);
        return { events, text, result, cards, choices: events.flatMap((event) => (event.type === "choices" ? event.options : [])) };
      },
    };
  }

  await rule("a) 스위치 — 옵션 모드가 기본(모든 손님), TALK_PLAN_FORCED=1 하나로만 옛 '계획서 먼저'", () => {
    assert.equal(optional.TALK_PLAN_FORCED_ENV, "TALK_PLAN_FORCED");
    assert.equal(optional.talkPlanOptional({ operator: true }, {}), true, "기본 켜짐");
    assert.equal(optional.talkPlanOptional({ operator: false }, {}), true, "손님도");
    assert.equal(optional.talkPlanOptional({ operator: true }, { TALK_PLAN_FORCED: "1" }), false, "되돌리는 스위치");
    assert.equal(optional.talkPlanOptional({ operator: true }, { TALK_PLAN_FORCED: "yes" }), true, "1 만");
    // 지침 기본 = 범용 표, 옛 표는 plan-first 로 글자 그대로
    assert.equal(talkSystemPrompt(), talkSystemPrompt({ tools: TALK_TOOLS }));
    assert.ok(talkSystemPrompt({ mode: "plan-first" }).includes(TALK_PLAN_FIRST_RULES.find((item) => item.id === "loose")!.text));
    const route = read("app/api/talk/route.ts");
    assert.match(route, /talkPlanOptional\(\{ operator: sees \}\)/, "/api/talk 이 운영자 판별과 함께 스위치를 본다");
    assert.match(route, /planOptionalTools\(/); assert.match(route, /planOptionalRules\(\)/); assert.match(route, /planOptionalResume\(/);
  });

  await rule("b) 지침 — 범용 표: role · loose(→ business · plan) · work 한 문장만 바뀌고 나머지 규칙은 글자 그대로", () => {
    const rules = optional.planOptionalRules();
    assert.deepEqual(rules, [...TALK_RULES], "옵션 모드 지침 = 범용 표");
    const byId = new Map(rules.map((item) => [item.id, item.text]));
    for (const base of TALK_PLAN_FIRST_RULES) if (!["role", "loose", "work"].includes(base.id)) assert.equal(byId.get(base.id), base.text, `규칙 ${base.id} 글자 그대로`);
    // 2026-12-05: work 뒤에 대처 규칙 일곱 줄(GENERAL_HANDLING — scripts/talk-blocked-continue.test.ts 5)
    // 2026-12-06: plan 뒤에 사업 특화 세 줄(GENERAL_BUSINESS_SPECIAL — scripts/talk-business-special.test.ts)
    assert.equal(rules.length, TALK_PLAN_FIRST_RULES.length + 1 + 7 + 5 + 1 + 3); // 2026-12-22: 시작 말투(biz-voice — scripts/rule-start-voice.test.ts) 한 줄 더(사업 특화 4 → 5) · 2026-12-11 28차 22: 추천은 지금 되는 것 두세 개(recommend — scripts/rule-recommend-available.test.ts) 한 줄 더 · 2026-12-06 저녁: 첫마디 규칙(biz-start) 한 줄 더 · 2026-12-07: 이번 말 먼저(latest — scripts/talk-latest-first.test.ts) 한 줄 더 · 2026-12-07: 사업으로 돌리기(steer) · 대화 무료(free) 두 줄 더(scripts/rule-talk-steers-to-business.test.ts)
    const loose = byId.get("business")!, plan = byId.get("plan")!, role = byId.get("role")!;
    assert.ok(!/make_plan/.test(loose), "사업이 저장되면 바로 계획서를 권하던 문장이 없다");
    assert.match(loose, /no set-up questionnaire/i, "질문표 없음은 그대로");
    assert.match(loose, /homepage/i, "할 수 있는 일(홈페이지 등)을 말한다");
    assert.match(plan, /Do not offer it in the turn where they first describe a business/);
    assert.match(plan, /declines or ignores/); assert.match(plan, /Never press them to pay/);
    assert.match(plan, /option, not a step/);
    assert.ok(!/write the business plan, and carry out/.test(role));
  });

  await rule("c) 코드 문 — 첫 문장 차례 · 이미 권한 뒤 · 거절 뒤에는 손님이 원할 때만 카드(AI 가 불러도)", async () => {
    const owner = `talk-opt-${randomUUID()}`;
    const started = await startBusiness(store, owner, FIRSTS[0]);
    assert.ok(started.ok);
    const planId = started.ok ? started.business.planId : "";
    const run = async (offer: Parameters<typeof optional.planOptionalTools>[1]) => {
      const events: TalkEvent[] = [];
      const tool = optional.planOptionalTools(TALK_TOOLS, offer).find((item) => item.name === "make_plan")!;
      const out = await tool.run!({ ownerHash: owner, planId, said: [], store, remoteAvailable: false, now: () => new Date(), emit: (event) => events.push(event), turn: { say: [], question: "", cards: 0 } }, {}, "c1") as Record<string, unknown>;
      return { out, cards: events.flatMap((event) => (event.type === "card" ? [event.card] : [])) };
    };
    const none = { offered: false, declined: false, asked: false };
    // 규칙: AI 가 권한 바로 뒤의 말이 그 권유를 두고 되묻는 말이면("만들수있어?" · "얼마야?" · "그게 뭔데?") AI 가 부른 카드는 뜬다 — 권해 놓고 "이미 보여 드린 카드"라며 안 뜨던 버그(2026-12-06 운영)
    const offerLine = "마음에 드시면 이걸로 계획서를 만들어 드릴까요?";
    for (const reply of ["만들수있어?", "얼마야?", "그게 뭔데?", "어떻게 만들어 주는데", "응", "만들어 줘"]) {
      const state = optional.planOfferState([{ role: "user", text: "컨설팅 사업 하고 싶어" }, { role: "assistant", text: offerLine }], reply);
      assert.equal((await run({ ...state, hadBusiness: true })).cards.length, 1, `권유 바로 뒤 "${reply}" — 카드가 뜬다`);
    }
    for (const reply of ["괜찮아요", "아니 홈페이지부터", "나중에 할게"]) {
      const state = optional.planOfferState([{ role: "user", text: "컨설팅 사업 하고 싶어" }, { role: "assistant", text: offerLine }], reply);
      assert.equal((await run({ ...state, hadBusiness: true })).cards.length, 0, `권유 바로 뒤 거절 "${reply}" — 카드 없음`);
    }
    // 권유에서 한 차례 지난 뒤의 다른 말에는 여전히 다시 내지 않는다
    for (const reply of ["근데 내일 날씨는?", "정책자금 대출도 알아보고 있어요", "홈페이지 주소는 어디서 사?"]) {
      const state = optional.planOfferState([{ role: "user", text: "컨설팅 사업 하고 싶어" }, { role: "assistant", text: offerLine }], reply);
      assert.equal((await run({ ...state, hadBusiness: true })).cards.length, 0, `권유 바로 뒤 다른 이야기 "${reply}" — 다시 내지 않는다`);
    }
    const later = optional.planOfferState([{ role: "user", text: "컨설팅 사업 하고 싶어" }, { role: "assistant", text: offerLine }, { role: "user", text: "로고도 만들 수 있니" }, { role: "assistant", text: "이름 후보부터 정해 드릴게요." }], "전화도 해 줘");
    assert.equal((await run({ ...later, hadBusiness: true })).cards.length, 0, "권유에서 멀어진 뒤에는 다시 내지 않는다");
    for (const [why, offer] of [["첫 사업 문장 차례", { ...none, hadBusiness: false }], ["이미 권함", { ...none, offered: true, hadBusiness: true }], ["거절함", { ...none, declined: true, hadBusiness: true }]] as const) {
      const { out, cards } = await run(offer);
      assert.equal(cards.length, 0, `${why} — 카드 없음`);
      assert.ok(out.refused && /carry on|Keep talking|help with/i.test(String(out.note)), `${why} — 까닭과 '대화를 이어 가라'를 돌려준다 ${JSON.stringify(out)}`);
    }
    const asked = await run({ ...none, declined: true, asked: true, hadBusiness: false });
    assert.equal(asked.cards.length, 1, "손님이 원하면 거절 뒤 · 첫 차례라도 낸다");
    const card = asked.cards[0] as Extract<TalkCard, { kind: "confirm-plan" }>;
    assert.equal(card.kind, "confirm-plan"); assert.equal(card.optional, true, "옵션 카드 표시");
    const context = await run({ ...none, hadBusiness: true });
    assert.equal(context.cards.length, 1, "맥락상 도움이 될 때 한 번은 권할 수 있다");
    // 손님 말 읽기
    const marker = "(화면에 보여 준 카드: 사업계획서 만들기 확인)";
    const state = optional.planOfferState;
    assert.deepEqual(state([], "도시락 가게 할래요"), { offered: false, declined: false, asked: false, needs: false });
    assert.equal(state([], "카페 하려는데 대출도 알아봐요").needs, true, "대출 · 투자 · 지원사업 이야기");
    assert.equal(state([], "사업계획서도 만들어 줘").asked, true);
    assert.equal(state([{ role: "assistant", text: `좋아요\n${marker}` }], "괜찮아요").declined, true, "권한 바로 뒤 '괜찮아요'는 거절");
    assert.equal(state([{ role: "assistant", text: `좋아요\n${marker}` }], "응 만들어 줘").asked, true, "권한 바로 뒤 '응'은 원함");
    assert.equal(state([{ role: "assistant", text: marker }, { role: "user", text: "아니 홈페이지부터" }, { role: "assistant", text: "네" }], "대출 받으려고요").declined, true, "거절은 그 뒤에도 남는다");
    assert.equal(state([], "계획서는 필요 없어요").asked, false);
    assert.equal(state([], "계획서는 필요 없어요").declined, true);
  });

  await rule("d) 가짜 AI 첫 문장 24개 — 계획서 · 결제 카드 없이 대화가 이어지고 지금 할 수 있는 일을 말한다", async () => {
    const { businessOpening } = await import("../lib/talk/biz-opening");
    const { LIGHT_SKIP } = await import("../lib/talk/light-questions");
    let openings = 0, others = 0;
    for (const sentence of FIRSTS) {
      const talk = conversation();
      const first = await talk.say(sentence);
      assert.ok(talk.planId, `사업이 생긴다 — ${sentence}`);
      assert.equal(first.cards.length, 0, `카드 없음 — ${sentence}: ${first.cards.map((card) => card.kind).join(",")}`);
      assert.ok(!first.result.toolCalls.includes("make_plan"), `계획서 도구를 부르지 않는다 — ${first.result.toolCalls.join(",")}`);
      assert.ok(!/결제|49,000|사업계획서/.test(first.text), `결제 · 계획서 권유 없음 — ${first.text}`);
      assert.ok(!AMOUNT_ASK.test(first.text) && first.choices.length === 0, `금액 질문 · 보기 칩 없음 — ${first.text}`);
      // 2026-12-11 기대 바뀜(규칙이 바뀜 — 점검 19차 2 · scripts/rule-business-opening.test.ts): 자세한 값 없이 사업을 처음 말한 한 문장(첫마디)은 biz-start 모양 —
      //   되짚기 + '건너뛰셔도 돼요.' + 가벼운 질문 둘, 짐작 알림 · 할 일 권유 없음. 첫마디가 아닌 문장(자세히 말함 · 뜻을 밝힌 말로 끝나지 않음)은 아래 예전 기대 그대로
      if (businessOpening({ message: sentence, business: sentence })) {
        // 손님에게 남는 글은 확정 답(assistant — 고정 말 '건너뛰셔도 돼요.'를 코드가 붙인 글)
        const settled = first.events.flatMap((event) => (event.type === "assistant" ? [event.text] : [])).at(-1) ?? "";
        assert.ok(settled.includes(`${LIGHT_SKIP}\n\n1. `), `첫마디 모양 — ${sentence}: ${JSON.stringify(settled)}`);
        assert.doesNotMatch(first.text, /짐작|홈페이지|적어\s*(?:두|뒀)/, `첫마디에 짐작 알림 · 할 일 권유 없음 — ${first.text}`);
        assert.equal((first.text.match(/\?/g) ?? []).length, 2, `가벼운 질문 둘 — ${first.text}`);
        openings += 1;
        continue;
      }
      others += 1;
      assert.match(first.text, /홈페이지/, "지금 할 수 있는 일을 말한다");
      assert.match(first.text, /짐작/, "말하지 않은 칸은 짐작으로 둔다고 말한다");
      // 저장된 이름이 짧은 이름이면 그 이름으로 받고, 손님 문장 그대로면 되풀이하지 않는다('…싶어요, 좋아요'가 없다)
      const title = (await loadBusiness(store, talk.ownerHash, talk.planId))!.business.title;
      assert.ok(!/(?:요|다)[.!?]?, 좋아요/.test(first.text), `문장을 이름처럼 되풀이하지 않는다 — ${first.text}`);
      if (!/(?:요|다|죠|까)[.!?]?$/.test(title)) assert.ok(first.text.startsWith(`${title},`), `저장된 사업 이름으로 받는다 — ${title} / ${first.text}`);
      assert.equal((first.text.match(/\?/g) ?? []).length, 1, `질문은 하나 — ${first.text}`);
    }
    assert.ok(openings >= 5 && others >= 3, `첫마디 · 첫마디 아닌 문장 모두 돈다 — ${openings} · ${others}`);
    // 첫 말에 계획서를 원하면 그때는 옵션 카드
    const asked = await conversation().say("동네 빵집을 하려는데 사업계획서도 만들어 줘");
    assert.deepEqual(asked.cards.map((card) => card.kind), ["confirm-plan"], "손님이 원하면 첫 차례에도 옵션 카드");
  });

  await rule("e) 거절해도 대화 · 도구가 계속된다 — 홈페이지 · 사업자등록 · 보관함, 대출 이야기에도 다시 권하지 않는다, 원하면 그때 카드", async () => {
    const talk = conversation();
    await talk.say(FIRSTS[0]);
    const no = await talk.say("계획서는 괜찮아요");
    assert.equal(no.cards.length, 0); assert.ok(!/결제/.test(no.text), no.text);
    const home = await talk.say("홈페이지 만들어 줘");
    assert.deepEqual(home.cards.map((card) => card.kind === "result" ? `result:${card.what}` : card.kind), ["result:homepage"], `홈페이지 카드 — ${home.text}`);
    const homeCard = home.cards[0] as Extract<TalkCard, { kind: "result" }>;
    assert.equal(homeCard.href, `/plan/homepage?planId=${encodeURIComponent(talk.planId!)}`, "기존 홈페이지 화면(보관함과 같은 주소)");
    const design = await talk.say("가게 디자인도 해 줘");
    assert.ok(design.result.toolCalls.includes("make_homepage"), `디자인은 홈페이지 디자인 초안으로(다른 길) — ${design.result.toolCalls.join(",")}`);
    const reg = await talk.say("사업자등록 해 줘");
    assert.ok(reg.result.toolCalls.includes("start_work"), `일 도구가 그대로 돈다 — ${reg.result.toolCalls.join(",")}`);
    const loan = await talk.say("나중에 은행 대출도 받으려고요");
    assert.equal(loan.cards.length, 0, `거절 뒤에는 대출 이야기에도 계획서 카드가 없다 — ${loan.text}`);
    assert.ok(loan.text.trim().length > 0 && !/결제/.test(loan.text), loan.text);
    const files = await talk.say("보관함 열어 줘");
    assert.deepEqual(files.cards.map((card) => card.kind === "result" ? card.what : card.kind), ["files"]);
    const want = await talk.say("이제 사업계획서 만들어 줘");
    assert.deepEqual(want.cards.map((card) => card.kind), ["confirm-plan"], "손님이 원하면 옵션 카드");
    assert.ok(!/그런 자리에는/.test(want.text), `직접 원했을 때는 '도움이 될 자리' 말이 아니다 — ${want.text}`);
    // 거절하지 않은 대화 — 맥락상 도움이 될 때 한 번만
    const other = conversation();
    await other.say(FIRSTS[4]);
    const offer = await other.say("창업 지원사업도 알아보고 있어요");
    assert.deepEqual(offer.cards.map((card) => card.kind), ["confirm-plan"], "지원사업 이야기에 한 번 권한다");
    assert.match(offer.text, /필요 없으면|이어서/, "무시해도 된다고 말한다");
    const again = await other.say("정책자금 대출도 궁금해요");
    assert.equal(again.cards.length, 0, "두 번은 권하지 않는다");
    const ignored = await other.say("홈페이지부터 만들어 줘");
    assert.ok(ignored.result.toolCalls.includes("make_homepage"), "무시하고 다른 일을 해도 그대로 한다");
  });

  await rule("f) 결제 화면으로 가는 길은 옵션 카드 하나 — 자율 채팅 소스의 /plan/pay 는 ConfirmPlanCard 안에만", async () => {
    const cards = read("app/plan/talk/TalkCards.tsx");
    const hits = [...cards.matchAll(/\/plan\/pay/g)];
    assert.equal(hits.length, 1, "TalkCards 안에 하나");
    const from = cards.indexOf("function ConfirmPlanCard("), to = cards.indexOf("\nfunction ", from + 10);
    assert.ok(hits[0].index! > from && hits[0].index! < to, "ConfirmPlanCard 안");
    for (const file of ["lib/talk/plan-optional.ts", "lib/talk/tools.ts", "app/plan/talk/Talk.tsx", "lib/talk/resume.ts"]) assert.ok(!/\/plan\/pay/.test(read(file)), `${file} 에는 결제 주소가 없다`);
    // 옵션 카드는 값을 먼저 보인다(앱 안에서는 스토어가 값을 정하므로 웹 값을 적지 않는다 — 기존 대화와 같은 문구)
    const confirm = cards.slice(from, to);
    // 2026-12-20 — 줄 만들기는 표(data/talk/paid-offers.json)를 읽는 함수 하나(lib/talk/paid-offers.ts planOfferLine)로 옮겼다(AI 글과 같은 표). 손님이 보는 글자는 그대로 — 웹은 값, 앱은 값 없이
    assert.match(confirm, /card\.optional/); assert.match(confirm, /planOfferLine\(nativePlatform\(\) \?\? "web"\)/); assert.match(read("app/plan/talk/TalkCards.tsx"), /const PLAN_OFFER = planOfferLine\(null\);/);
    const { planOfferLine } = await import("../lib/talk/paid-offers");
    const { PACKAGE_AMOUNT } = await import("../lib/payments/domain");
    assert.equal(planOfferLine("web"), `원하시면 만들어 드려요 · 첫 항목 먼저 보기 · 전체 ${PACKAGE_AMOUNT.toLocaleString("ko-KR")}원`, "웹 카드 줄 글자 그대로");
    for (const platform of ["ios", "android", null] as const) assert.equal(planOfferLine(platform), "원하시면 만들어 드려요 · 첫 항목 먼저 보기", `${platform}: 앱 · 첫 그림 카드 줄 글자 그대로(값 없음)`);
  });

  await rule("g) 계획서 모델 — 기본 그대로, PLAN_ANTHROPIC_MODEL(요금표에 있는 Claude)만, 계획서 쓰기 길만", () => {
    assert.equal(PLAN_ANTHROPIC_MODEL_ENV, "PLAN_ANTHROPIC_MODEL");
    assert.equal(planWritingModel({}), null, "기본은 바꾸지 않는다");
    assert.equal(planWritingModel({ PLAN_ANTHROPIC_MODEL: "claude-sonnet-5-5" }), "claude-sonnet-5-5");
    assert.equal(planWritingModel({ PLAN_ANTHROPIC_MODEL: "claude-sonet-5-5" }), null, "오타(요금표에 없음)는 무시");
    assert.equal(planWritingModel({ PLAN_ANTHROPIC_MODEL: "gpt-5" }), null);
    const saved = { ...process.env };
    try {
      process.env.ANTHROPIC_API_KEY = "k"; delete process.env.LLM_TEXT_PROVIDER; delete process.env.ANTHROPIC_MODEL; delete process.env.PLAN_ANTHROPIC_MODEL;
      assert.equal(resolvePlanWritingLLMConfig("g")?.model, DEFAULT_ANTHROPIC_MODEL, "기본은 지금 모델(claude-opus-5-5)");
      process.env.PLAN_ANTHROPIC_MODEL = "claude-sonnet-5-5";
      assert.equal(resolvePlanWritingLLMConfig("g")?.model, "claude-sonnet-5-5");
    } finally { for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]; Object.assign(process.env, saved); }
    const service = code(read("lib/plan-builder/section-service.ts")), generate = code(read("app/api/plan/generate/route.ts"));
    assert.equal((service.match(/resolvePlanWritingLLMConfig\(job\.ownerHash\)/g) ?? []).length, 2, "설계도 · 장 생성");
    assert.match(generate, /resolvePlanWritingLLMConfig\(identity\.hash\)/, "직접 생성 길");
    assert.ok(!/resolvePlanWritingLLMConfig/.test(read("lib/plan-builder/coach-job.ts")), "사업 방향 정리는 그대로");
    // 같은 토큰이면 Sonnet 은 Opus 의 절반(입력 · 출력 · 캐시 읽기 요금이 모두 절반 — 공개 요금표 2026-12-26 확인)
    const row = (model: string) => rowCostUsd({ kind: "generate", model, ok: true, input_tokens: 30_000, output_tokens: 9_000, cache_read_tokens: 10_000, cache_write_tokens: 0, created_at: "" })!;
    const ratio = row("claude-sonnet-5-5") / row("claude-opus-5-5");
    assert.ok(Math.abs(ratio - 0.5) < 0.01, `비율 ${ratio.toFixed(3)}`);
  });

  await rule("h) 이어 하기 · 저장 — 다시 들어와도 계획서로 이끌지 않고, 새 카드는 기기 기록에 남는다", () => {
    const business = { planId: "p", title: "달빛", revision: 1, known: [], guessed: [], keys: [], hasDirection: false, hasPlan: false, ready: true };
    // 2026-12-06 저장된 사업은 대화에 붙는 자료일 뿐 — 계획서로도 사업자등록으로도 끌지 않는다(운영 중인 사업에 '다음은 사업자등록'이 뜨던 줄)
    for (const hasPlan of [false, true]) assert.equal(optional.planOptionalResume({ ...business, hasPlan } as never), null, "사업 단계로 만든 '다음은 ○○' 한 줄은 없다");
    const homepage = cleanTalkCard({ kind: "result", id: "r", planId: "p", what: "homepage", title: "홈페이지", line: "x", href: "/plan/homepage?planId=p" });
    const files = cleanTalkCard({ kind: "result", id: "f", planId: "p", what: "files", title: "보관함", line: "x", href: "/plan/files" });
    const offer = cleanTalkCard({ kind: "confirm-plan", id: "c", planId: "p", title: "사업계획서", line: "x", revision: 1, optional: true });
    assert.ok(homepage && files, "홈페이지 · 보관함 카드가 남는다");
    assert.equal((offer as { optional?: boolean } | null)?.optional, true, "옵션 카드 표시가 남는다");
  });

  // 대화 전문을 사람이 읽어 보려면 TRANSCRIPT=<저장소 밖 파일>
  if (process.env.TRANSCRIPT) writeFileSync(process.env.TRANSCRIPT, transcript.join("\n\n"));
  if (failures.length) { console.error(`talk-plan-optional: ${failures.length}개 실패`); process.exit(1); }
  console.log("talk-plan-optional: 계획서는 고르는 옵션 · 거절해도 대화 · 도구 계속 · 결제 길 하나 · 계획서 모델 환경값 통과");
}
main();
