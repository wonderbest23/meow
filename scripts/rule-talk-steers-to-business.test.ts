import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 규칙: 벗어난 대화는 거절하지 않고, 짧게 답한 뒤 한 줄로 손님의 사업에 잇는다 · 대화는 무료(하루 한도)라고만 말한다.
 * 2026-12-07 사장님: "대화 요금은 무료로 풀자. 사업계획서 만들기, 홈페이지 만들기, 사업자등록 때 사무실 계약 수수료에서 본전을 뽑는다.
 *   자율 채팅인데 사업에서 조금 벗어나면 대화를 (사업 쪽으로) 돌린다."
 * 땜질이 아니라 지침 한 곳(lib/talk/prompt.ts GENERAL_STEER · GENERAL_FREE)의 일반 규칙이다. 실제 AI 0원 — 지침 · 도구 설명 · 화면 글을 본다.
 *   ① 한 곳 — 돌리는 규칙은 규칙 표에 한 줄, 지침에 한 번. 옛 '사업으로 끌지 마' 문장은 지침 · 도구 설명 어디에도 없다. 운영 길(/api/talk 옵션 모드)도 같은 표
 *   ② 거절 없음 — 돌리는 줄은 '거절하지 않는다 · 먼저 답한다'를 밝히고, 지침 · 도구 설명 어디에도 '사업 말고는 안 돼요' 류 거절 문장이 없다
 *   ③ 원칙 — 한 줄 · 저장된 사업이면 그 사업, 없으면 아이디어 · 계획서 · 홈페이지 · 사업자등록 · 말로만(도구 · 카드 없음) · 계획서 권유는 대화당 한 번 그대로 ·
 *            무슨 사업이냐 묻지 않기 · 벗어남이 이어지는 동안 한 번 · 싫다면 그만 · 인사와 맡긴 일(예약 · 조회 · 대행)은 벗어남이 아니다 · 이번 말에 묶인다
 *   ④ 일반 규칙 — 업종 · 사례 낱말 · 일 이름이 없다
 *   ⑤ 안전 문장 글자 그대로 — 옛 표와 같은 줄은 한 글자도 다르지 않고, 누가 누르나 약속은 표에서 만든 문장 그대로
 *   ⑥ 대화 무료 — 지침이 '무료 · 하루 한도'를 말하고 대화 값 · 크레딧 · 요금제를 말하지 않는다. 지침에 값(원)을 적지 않는다(값은 카드 · 화면 한 곳).
 *      손님이 읽는 대화 한도 글 · 상담 근거도 '무료 · 다시 채워져요'이고 결제 · 충전을 권하지 않는다
 *   ⑦ 값이 보이는 자리 — 표 한 곳(data/talk/paid-offers.json) × 플랫폼(웹 · iOS · Android): 카드 줄의 값 ⇔ 표 · 결제 화면 칸 ⇔ 그 플랫폼에서 파는 상품(2026-12-20 손님 대화 점검)
 *   ⑧ AI 글(지침 · 도구 설명 · 소스의 도구 결과 메모)의 값 자리 말은 표에서 만든 문장(모든 플랫폼 공통 자리)뿐
 *   ⑨ 무료인 일(홈페이지)의 도구 글에 결제 · 유료 말이 없다
 */
let failed = 0;
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const count = (text: string, part: string) => text.split(part).length - 1;

/** '사업 말고는 못 한다' 류 — 지침 · 도구 설명 어디에도 있으면 안 된다 */
const REFUSALS = [
  /only (?:help|talk|answer)[^.]{0,40}business/i,
  /(?:refuse|decline)[^.]{0,30}(?:not|un)related/i,
  /(?:not|un)related[^.]{0,40}(?:refuse|decline|cannot|can't|do not answer)/i,
  /outside (?:of )?(?:your|our|오늘창업'?s?) (?:scope|role|service)/i,
  /(?:cannot|can't) help with (?:that|anything) (?:outside|beyond)/i,
  /사업\s*(?:이야기|관련|얘기)[^.\n]{0,20}(?:만|밖에)\s*(?:도와|답|할 수)/,
  /(?:답|도와)\s*(?:드릴|줄)\s*수\s*없/,
];
/** 옛 '사업으로 끌지 마' 문장(2026-12-05 범용 비서) — 사장님 결정(2026-12-07)으로 뒤집혔다 */
const OLD_NO_STEER = /never steer the conversation toward a business/i;
/** 대화에 값이 있다고 말하는 꼴 */
const CHAT_PRICED = /(?:chat|talk|message|turn)s?\b[^.]{0,40}\b(?:costs?|charged?|paid|credits?)\b|\b(?:credits?|top[- ]?up|subscription)\b[^.]{0,40}\b(?:chat|talk|message|turn)/i;

async function main() {
  const { TALK_RULES, TALK_PLAN_FIRST_RULES, GENERAL_STEER, GENERAL_FREE, talkSystemPrompt, talkToolBrief } = await import("../lib/talk/prompt") as typeof import("../lib/talk/prompt") & { GENERAL_STEER?: string; GENERAL_FREE?: string };
  const optional = await import("../lib/talk/plan-optional");
  const { TALK_TOOLS } = await import("../lib/talk/tools");
  const { AGENT_RECIPES } = await import("../lib/agent/recipes");
  const { pressPromiseRule, promiseConflicts } = await import("../lib/agent/press-promise");
  const ids = TALK_RULES.map((item) => item.id);
  const system = talkSystemPrompt();
  const steer = GENERAL_STEER ?? "", free = GENERAL_FREE ?? "";
  /** 도구 설명 전부 — 옵션 모드 도구 표(사업 없음 · 있음)까지 */
  const toolText = [false, true].flatMap((hadBusiness) => optional.planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness }))
    .map((tool) => `${tool.name} ${tool.when} ${tool.description}`).join("\n") + talkToolBrief();

  await rule("① 돌리는 규칙은 지침 한 곳 — 규칙 표에 한 줄 · 지침에 한 번 · 옛 '사업으로 끌지 마' 문장 없음 · 운영 길도 같은 표", () => {
    assert.ok(steer.length > 0, "GENERAL_STEER 가 있다");
    assert.equal(ids.filter((id) => id === "steer").length, 1, "규칙 표에 steer 줄 하나");
    assert.equal(TALK_RULES.find((item) => item.id === "steer")!.text, steer);
    assert.equal(count(system, steer), 1, "지침에 한 번");
    assert.equal(ids[ids.indexOf("latest") + 1], "steer", "이번 말 먼저 바로 뒤");
    // 다른 줄 · 도구 설명이 따로 사업으로 돌리라고 하지 않는다
    const STEERS = /ties? back to (?:their|the) business|drifts? away|bring (?:the talk|them|it) back to (?:the |their )?business/i;
    for (const item of TALK_RULES) if (item.id !== "steer") assert.ok(!STEERS.test(item.text), `${item.id} 에 돌리는 말`);
    assert.ok(!STEERS.test(toolText), "도구 설명에 돌리는 말");
    assert.ok(!OLD_NO_STEER.test(system) && !OLD_NO_STEER.test(toolText), "옛 '사업으로 끌지 마' 문장이 없다");
    assert.match(TALK_RULES.find((item) => item.id === "business")!.text, /the rule on drifting messages decides when one line goes back to business/, "business 줄은 돌리는 일을 steer 줄에 맡긴다");
    // 운영 /api/talk 은 옵션 모드 표(planOptionalRules)를 쓴다 — 그 지침도 같다
    assert.equal(talkSystemPrompt({ rules: optional.planOptionalRules() }), system, "옵션 모드 지침 = 기본 지침");
    assert.match(read("app/api/talk/route.ts"), /rules: planOptionalRules\(\)/, "/api/talk 이 같은 표");
    assert.ok(!talkSystemPrompt({ mode: "plan-first" }).includes(steer), "옛 '계획서 먼저' 표(되돌리는 스위치)는 그대로");
  });

  await rule("② 거절 없음 — 먼저 짧게 답하고, 지침 · 도구 설명에 '사업 말고는 안 돼요' 류 문장이 없다", () => {
    assert.match(steer, /never refuse it and never say it is outside what you do/);
    assert.match(steer, /first answer it briefly, as well as you can, then add one natural line/);
    for (const refusal of REFUSALS) {
      assert.ok(!refusal.test(system), `지침에 거절 문장 ${refusal}`);
      assert.ok(!refusal.test(toolText), `도구 설명에 거절 문장 ${refusal}`);
    }
  });

  await rule("③ 원칙 — 한 줄 · 저장된 사업 또는 아이디어 · 계획서 · 홈페이지 · 사업자등록 · 말로만 · 한 번씩 · 싫으면 그만 · 인사와 맡긴 일은 벗어남이 아니다", () => {
    for (const must of [
      /When their latest message drifts away from it/, // 이번 말에 묶인다
      /one natural line that ties back to their business/,
      // 2026-12-10 점검 12차 22 — 잇는 한 줄은 코드가 표에서 만든 한 문장(상태 덩어리)을 글자 그대로. 예전 '해 줄 일 하나를 말하라'(→ 묻지 않은 만들 것 목록)와
      //   '계획서를 말하면 대화당 한 번인 권유'(그 줄은 이제 계획서를 말하지 않는다)는 그 문장이 대신한다 — 문장 규칙은 scripts/rule-off-topic-tail.test.ts
      /That line is the sentence the state block gives after \[line back to their business\], copied word for word as its own last paragraph/,
      /never offer a specific thing to make/,
      /never name any other business - not one mentioned earlier in the conversation but not saved/,
      /words only: it calls no tool and shows no card/,
      /never a question about what business they run/,
      /takes the place of the suggested next step/,
      /at most once in a run of drifting messages, not in every answer/,
      /do not add it again until the talk has come back to business and drifted away again/,
      /If they say they do not want it or would rather just chat, stop adding it for the rest of the conversation/,
      /Not a drift: a greeting, thanks or small talk \(reply in kind and nothing more\)/,
      /any job they hand you - booking, looking something up, applying or handling a site for them, about the business or not - which you simply do, with no such line/,
    ]) assert.match(steer, must);
    // 이번 말 먼저(latest) · 계획서 옵션(plan) 줄과 부딪치지 않는다 — 그 줄들은 글자 그대로 남아 있다
    assert.match(TALK_RULES.find((item) => item.id === "latest")!.text, /a greeting or small talk gets a short reply in kind and nothing more/);
    assert.match(TALK_RULES.find((item) => item.id === "plan")!.text, /Never press them to pay/);
    // 손님 말을 코드가 가르지 않는다 — 벗어났는지는 AI 가 판단(낱말 표 · 정규식으로 손님 말을 거르는 코드가 없다)
    assert.ok(!/drift|steer/i.test(read("lib/talk/engine.ts")) && !/drift|steer/i.test(read("app/api/talk/route.ts")), "엔진 · 라우트에 돌리기 땜질이 없다");
  });

  await rule("④ 일반 규칙 — 업종 · 운영 사례 낱말 · 일 이름이 없다", () => {
    for (const word of ["도시락", "반찬", "카페", "빵집", "스마트스토어", "네일", "날씨", "로고", "메뉴판", "서점", "장바구니", "넷플릭스"]) assert.ok(!steer.includes(word) && !free.includes(word), `업종 · 사례 낱말(${word})`);
    for (const recipe of AGENT_RECIPES) assert.ok(!steer.includes(recipe.title) && !free.includes(recipe.title), `일 이름(${recipe.title})`);
    assert.ok(!/[가-힣]/.test(steer.replace("오늘창업", "")), "돌리는 줄에 손님에게 그대로 옮길 한국어 문장을 박지 않는다(AI 가 손님 말투로 짓는다)");
  });

  await rule("⑤ 안전 문장 글자 그대로 — 옛 표와 같은 줄은 한 글자도 같고, 누가 누르나 약속은 표에서 만든 문장", () => {
    const before = new Map(TALK_PLAN_FIRST_RULES.map((item) => [item.id, item.text]));
    for (const id of ["beginner", "save", "speak", "format", "style", "reply", "ask", "cards", "stop", "attached", "reuse", "requests", "next", "honest", "pasted", "legal", "identity", "private"]) {
      assert.equal(TALK_RULES.find((item) => item.id === id)?.text, before.get(id), `${id} 글자 그대로`);
    }
    assert.ok(TALK_RULES.find((item) => item.id === "work")!.text.includes(pressPromiseRule()), "일 맡기기 줄에 표에서 만든 약속");
    assert.match(TALK_RULES.find((item) => item.id === "role")!.text, /Never press a button that is hard to undo on your own: who presses each one is fixed by 오늘창업/);
    for (const text of [steer, free]) assert.deepEqual(promiseConflicts(text), [], "새 줄이 누가 누르나 약속과 어긋나지 않는다");
  });

  await rule("⑥ 대화는 무료 — 지침은 '무료 · 하루 한도'만, 대화 값 · 크레딧 · 요금제 · 값(원) 없음 · 손님이 읽는 한도 글과 상담 근거도 같은 말", async () => {
    assert.ok(free.length > 0, "GENERAL_FREE 가 있다");
    assert.equal(ids.filter((id) => id === "free").length, 1);
    assert.equal(count(system, free), 1, "지침에 한 번");
    for (const must of [/this chat is free, within a daily limit that refills every day/, /Never say this chat costs money, uses up credits or needs a paid plan/, /never ask them to pay, top up or subscribe to keep talking/, /Making the homepage is free too/, ]) assert.match(free, must);
    // 값 자리 문장은 ⑦ — 표(data/talk/paid-offers.json)에서 만든 문장(옛 'their own card or screen'은 앱에서 틀렸다 · 2026-12-20)
    const others = TALK_RULES.filter((item) => item.id !== "free").map((item) => item.text).join("\n");
    assert.ok(!CHAT_PRICED.test(others) && !CHAT_PRICED.test(toolText), "다른 줄 · 도구 설명이 대화에 값이 있다고 말하지 않는다");
    assert.ok(!/크레딧|요금제|이용권|충전/.test(system), "지침에 크레딧 · 요금제 · 이용권 · 충전 낱말이 없다");
    assert.ok(!/\d[\d,]*\s*원/.test(system), "지침에 값(원)을 적지 않는다 — 값은 카드 · 화면 한 곳");
    // 손님이 읽는 대화 한도 글 — 다시 채워진다는 말뿐, 결제 · 충전 · 요금제 없음
    const { TALK_MESSAGES } = await import("../lib/talk/protocol");
    const { ko } = await import("../lib/i18n/messages/ko");
    const limitTexts = [ko["usage.exhausted.at"], ko["usage.exhausted.next"], TALK_MESSAGES.dailyLimit];
    for (const text of limitTexts) { assert.match(text, /다시 채워/, `한도 글: ${text}`); assert.ok(!/결제|충전|요금|구독|유료|크레딧/.test(text), `한도 글에 값 이야기: ${text}`); }
    const { DAILY_LIMIT_LINK } = await import("../lib/talk/daily-limit");
    assert.equal(DAILY_LIMIT_LINK.label, "사용량 보기", "다 썼을 때 단추는 사용량(요금제 · 결제가 아니다)");
    assert.ok(!/pay|price|billing|checkout/i.test(DAILY_LIMIT_LINK.href), "단추가 결제 화면으로 가지 않는다");
    // 상담 도우미 근거 — 대화는 무료 · 하루 한도
    const { supportPlatformFacts } = await import("../lib/support-chat/faq");
    const freeFact = supportPlatformFacts.find((fact) => fact.startsWith("무료 범위:"));
    assert.ok(freeFact && /대화\(하루에 쓸 수 있는 양만 정해져 있고 매일 다시 채워져요\)/.test(freeFact), `상담 근거: ${freeFact}`);
  });

  await rule("⑦ 값이 보이는 자리 — 표 한 곳(data/talk/paid-offers.json) × 플랫폼(웹 · iOS · Android): 무료인 일에는 값 자리가 없고 · 결제 화면 칸 ⇔ 그 플랫폼에서 파는 상품", async () => {
    // 2026-12-20 손님 대화 점검: AI 가 앱에서도 '값은 카드에 보여요' — 앱 카드에는 값이 없다(결제 화면에서야). 홈페이지 도구는 '수정 · 공개는 그 화면에서 결제'라 했지만 홈페이지는 무료다
    const paid = await import("../lib/talk/paid-offers");
    const { SELLABLE_PRODUCTS } = await import("../lib/payments/plan-orders");
    // (1) 표 ⇔ 파는 상품 — 돈이 드는 줄은 지금 파는 상품이고, 무료인 줄(사업계획서 · 홈페이지 · 대화)은 상품 · 값 자리가 없고 카드 줄이 값을 말하지 않는다
    for (const offer of paid.PAID_OFFERS) {
      if (offer.paid) { assert.ok((SELLABLE_PRODUCTS as readonly string[]).includes(offer.product ?? ""), `${offer.id}: 지금 파는 상품(SELLABLE_PRODUCTS)이 아니다`); continue; }
      assert.ok(!offer.product && !offer.shown, `${offer.id}: 무료인 일에 상품 · 값 자리가 있다`);
      assert.ok(!(SELLABLE_PRODUCTS as readonly string[]).includes(offer.id), `${offer.id}: 무료라고 적혔는데 팔고 있다`);
      assert.ok(!/\d[\d,]*\s*원|결제|유료/.test(offer.cardLine ?? ""), `${offer.id}: 카드 줄 '${offer.cardLine}'`);
    }
    assert.match(paid.planOfferLine(), /무료/, "사업계획서 카드 줄은 무료라고 말한다");
    const cards = read("app/plan/talk/TalkCards.tsx");
    assert.match(cards, /const PLAN_OFFER = planOfferLine\(\);/, "사업계획서 카드 줄은 표를 읽는 함수(planOfferLine)로");
    assert.ok(!/PACKAGE_AMOUNT/.test(cards), "카드 줄의 값을 TalkCards 에서 따로 만들지 않는다");
    // (2) 표 × 플랫폼 — 결제 화면에 값이 보이는 플랫폼은 그 상품을 그 플랫폼에서 판다. 앱에서 파는 상품은 없으므로 앱 칸은 늘 비었다
    for (const offer of paid.PAID_OFFERS.filter((item) => item.paid)) {
      assert.ok(offer.product && offer.shown, `${offer.id}: 돈이 드는 줄은 상품 · 값 자리가 있다`);
      for (const platform of ["ios", "android"] as const) assert.deepEqual(offer.shown![platform], [], `${offer.id} · ${platform}: 앱에서 팔지 않는 상품은 앱에 값 자리가 없다`);
      assert.ok(offer.shown!.web.includes("pay-screen"), `${offer.id}: 웹은 결제 화면에 값`);
    }
    for (const offer of paid.PAID_OFFERS) for (const place of Object.values(offer.shown ?? {}).flat()) assert.ok(place in paid.PRICE_PLACES, `${offer.id}: 표 밖 자리 '${place}'`);
  });

  await rule("⑧ AI 글의 값 자리 말은 표에서 만든 문장뿐 — 지침 · 도구 설명 · 소스의 글(도구 결과 메모 포함)", async () => {
    const paid = await import("../lib/talk/paid-offers");
    // AI 글 전수 — 지침 · 도구 설명 · 소스의 글(도구 결과 메모 포함)에서 '값이 어디에 보인다' · '거기서 결제' 말은 표에서 만든 문장(priceWhere)뿐
    const WHERE = [/prices?\b[^.]{0,40}\b(?:shown|visible|appears?|listed)\b[^.]{0,40}\b(?:card|screen|page)\b/i, /\b(?:paid|charged)\s+(?:there|inside|in that screen)\b|\(and paid\)/i, /카드에\s*(?:값|가격|비용)/];
    const made = paid.PAID_OFFERS.filter((offer) => offer.paid).map((offer) => paid.priceWhere(offer.id));
    const strip = (text: string) => made.reduce((out, sentence) => out.split(sentence).join(""), text);
    const allTools = [...TALK_TOOLS, ...[false, true].flatMap((hadBusiness) => optional.planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness }))];
    const rendered = [system, talkSystemPrompt({ mode: "plan-first" }), ...TALK_RULES.map((item) => item.text), ...allTools.map((tool) => `${tool.when ?? ""}\n${tool.description ?? ""}`)];
    for (const text of rendered) for (const pattern of WHERE) { const hit = strip(text).match(pattern); assert.ok(!hit, `AI 글의 값 자리 말이 표 문장이 아니에요: '…${hit?.[0]}…'`); }
    const { readdirSync } = await import("node:fs");
    for (const dir of ["lib/talk", "lib/providers", "lib/apply"]) for (const name of readdirSync(new URL(`../${dir}`, import.meta.url)).filter((file) => file.endsWith(".ts"))) {
      const source = read(`${dir}/${name}`).replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "");
      for (const pattern of WHERE) { const hit = source.match(pattern); assert.ok(!hit, `${dir}/${name}: 값 자리를 글로 적었어요(표 문장 priceWhere 를 쓴다): '…${hit?.[0]}…'`); }
    }
    // 지침의 값 문장은 표에서 만든 한 문장 그대로
    assert.ok(free.includes(paid.paidOffersLine()), "GENERAL_FREE 의 값 문장 = 표에서 만든 문장(paidOffersLine)");
    // 안전 약속 문장은 글자 그대로 — 표 문장(paidOffersLine)과 함께 바뀌어도 지침에서 빠지지 않게(2026-12-20 PR #961 대조)
    assert.match(free, /(?:^|\s)Never quote a price from memory\.(?:\s|$)/, "GENERAL_FREE 에 'Never quote a price from memory.'가 그대로 있다");
  });

  await rule("⑨ 무료인 일(표 paid:false) × 그 도구 — 설명 · 언제 · 결과 메모에 결제 · 유료 말이 없다", async () => {
    const paid = await import("../lib/talk/paid-offers");
    const allTools = [...TALK_TOOLS, ...[false, true].flatMap((hadBusiness) => optional.planOptionalTools(TALK_TOOLS, { offered: false, declined: false, asked: false, hadBusiness }))];
    // 무료인 일 × 그 도구 — 설명 · 언제 · 결과 메모(소스의 도구 덩어리)에 결제 · 유료 말이 없다
    const PAID_WORDS = /\bpaid\b|\bcharged?\b|\bcosts? money\b|결제|유료/i;
    for (const offer of paid.PAID_OFFERS.filter((item) => !item.paid)) for (const name of offer.tools) {
      const tool = allTools.find((item) => item.name === name);
      assert.ok(tool, `${offer.id}: 도구 '${name}'이 대화 도구 표에 없어요`);
      assert.ok(!PAID_WORDS.test(`${tool!.when}\n${tool!.description}`), `${name}: 무료인 일(${offer.id})의 도구 설명에 결제 말 — '${`${tool!.when} ${tool!.description}`.match(PAID_WORDS)?.[0]}'`);
      // 도구는 따로 선 상수(\n};)거나 표 안의 한 칸(\n  },)이다 — 둘 다 찾는다. make_plan 은 고르는 카드로 감싼 함수도 함께 본다
      const block = ["lib/talk/plan-optional.ts", "lib/talk/tools.ts"].map(read).flatMap((source) => [source.match(new RegExp(`\\n    name: "${name}"[\\s\\S]*?\\n  \\},`))?.[0] ?? source.match(new RegExp(`name: "${name}"[\\s\\S]*?\\n\\};`))?.[0] ?? "", name === "make_plan" ? source.match(/function optionalMakePlan\([\s\S]*?\n\}\n/)?.[0] ?? "" : ""]).filter(Boolean).join("\n");
      assert.ok(block, `${name}: 도구 소스 덩어리를 찾지 못했어요`);
      const said = [...block.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, "").matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((match) => match[1]!).join("\n");
      assert.ok(!PAID_WORDS.test(said), `${name}: 무료인 일(${offer.id})의 도구 결과 메모에 결제 말 — '${said.match(PAID_WORDS)?.[0]}'`);
    }
  });

  if (failed) { console.log(`\n${failed}개 규칙이 지켜지지 않아요`); process.exitCode = 1; }
  else console.log("\nrule-talk-steers-to-business: 벗어난 대화는 거절 없이 짧게 답하고 한 줄로 사업에 잇는다(지침 한 곳) · 대화는 무료(하루 한도)");
}

void main();
