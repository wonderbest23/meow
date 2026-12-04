import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentChatReply } from "../lib/agent/chat-ask";
import { asksToExplain } from "../lib/agent/ask-words";
import { agentChatOffers } from "../lib/agent/chat-offer";
import { AGENT_RECIPES } from "../lib/agent/recipes";

/*
 * R1(2026-12-03 운영: "사업계획서전에 사업자등록 해줄수있어?" → 대화 AI "대신 신청해 드리지는 않아요") —
 * 할 수 있는 일(작업 설명서의 ready)의 이름이 나온 말에는, 띄어쓰기 · 말투 · 문장 속 위치와 상관없이 실행 제안(한 줄 + 단추)이 따라온다.
 * 1) 시키는 말 · 해 줄 수 있는지 묻는 말('해줄수있어? · 해 주나요 · 맡겨도 돼?')은 바로 답한다(agentChatReply, AI 없이). 모든 일 × 말끝 표 × 앞말 × 띄어쓰기 변형(시험이 자동으로 만든다)이 같은 답
 * 2) 가로채면 안 되는 말(업종 · 조건을 묻는 질문, 안 해도 되냐는 질문, 손님 답)은 띄어쓰기를 바꿔도 가로채지 않는다
 * 3) 가로채지 않은 물음(설명을 원하는 질문)은 AI 답 아래에 제안 한 줄 + 단추 하나(agentChatOffers). 손님 '답' · 준비 중인 일 · 다른 말에는 붙이지 않는다. 잇달아 되풀이하지 않는다
 * 4) 규칙 전체: 열린 일의 이름이 나온 물음 · 부탁은 1) 아니면 3) — 둘 중 하나는 반드시 따라온다
 * 5) 화면: 저장된 대화에서 계산해 그 AI 답 뒤 화면 전용 말로(저장 모양 변경 없음), 공통 버튼 하나, 서버를 부르지 않는다
 */
const PLAN = "plan a/1";
const recipeOf = (id: string) => AGENT_RECIPES.find(item => item.id === id)!;
/** 같은 문장의 띄어쓰기 변형 — 공백 모두 빼기 · 두 칸 · 물음표 · 마침표 앞 띄기 · 앞뒤 공백 · 탭 · 줄바꿈 */
const spacings = (said: string) => [...new Set([said, said.replace(/\s+/g, ""), said.replace(/\s+/g, "  "), said.replace(/([?.!])/g, " $1"), `  ${said}  `, said.replace(/\s+/g, "\t"), said.replace(/\s+/g, "\n")])];
/** 글자마다 한 칸 — AI 답 아래 제안(공백을 모두 뺀 글로 견준다)은 이것도 같은 말로 본다 */
const lettered = (said: string) => [...said.replace(/\s+/g, "")].join(" ");

// 1) 바로 답하는 말
const prod = agentChatReply("사업계획서전에 사업자등록 해줄수있어?", PLAN);
assert.ok(prod, "운영 문장 '사업계획서전에 사업자등록 해줄수있어?' 는 실행 제안으로 답한다(대화 AI 로 보내지 않는다)");
assert.equal(prod.text, `${recipeOf("biz-registration").title}, 해 드릴 수 있어요. 계획서대로 준비했어요.`, "할 수 있는지 물었으면 물음에 먼저 답한다");
assert.equal(prod.action?.href, "/plan/agent/biz-registration?planId=plan%20a%2F1"); assert.ok(prod.remote, "열린 일이면 [시작하기] 자리가 붙는다");

// 모든 일의 이름(띄어 쓴 꼴) — 일이 늘면 여기에 한 줄을 더해야 시험이 통과한다
const NAME: Record<string, string> = { "brand-search": "상표 겹침 찾기", "office-search": "소호 오피스 찾기", "office-contract": "공유 오피스 계약", "biz-registration": "사업자 등록", "mail-order": "통신 판매업 신고",
  "license-tax": "등록 면허세 납부", "food-permit": "영업 신고", "corp-setup": "법인 설립", "bank-account": "사업자 통장 개설", "pg-signup": "결제사 가입 신청", "domain": "도메인 등록", "smartstore-join": "스마트 스토어 입점",
  "product-listing": "상품 등록", "local-listing": "플레이스 등록", "instagram-post": "인스타 글 업로드", "tax-invoice": "세금 계산서 발행", "tax-filing": "부가세 신고", "insurance": "4대 보험 신고", "gov-support": "지원 사업 신청" };
assert.deepEqual(Object.keys(NAME).sort(), AGENT_RECIPES.map(item => item.id).sort(), "모든 일에 이름 예시가 있다");
// 말끝 표 — 반말 · 해요체 · 합쇼체 · 물음표 유무 · 'ㅎㅎ'
const DO_TAILS = ["해 줘", "해 줘요", "해줘 ㅎㅎ", "해 주세요", "해 주세요.", "해 주세요!", "해 줄래?", "해 줄래요", "해 주실래요?", "해 주시겠어요?", "대신 해 줘", "좀 해 줘", "부탁해", "부탁해요", "부탁드려요", "부탁드립니다", "도와줘", "도와주세요", "진행해 주세요", "준비해 줘"];
const CAN_TAILS = ["해 줄 수 있어?", "해 줄 수 있어", "해 줄 수 있어요?", "해 줄 수 있어요", "해 줄 수 있나요?", "해 줄 수 있나요", "해 줄 수 있니?", "해 줄 수 있을까요?", "해 주실 수 있나요?", "해 주실 수 있을까요?", "해 줄 수 있어? ㅎㅎ", "대신 해 줄 수 있어?",
  "대신 해 주나요?", "대신 해 주시나요?", "맡겨도 돼?", "맡겨도 돼요?", "맡겨도 되나요?", "맡겨도 될까요"];
/** 우리에게 시키는지 손님 자신의 일을 묻는지 말만으로는 가를 수 없는 가능 질문('간이과세로 사업자등록 가능해요?'와 같은 꼴) — 바로 가로채지 않아도 되지만 AI 답 아래 제안은 반드시 따라온다(4) */
const SOFT_TAILS = ["가능해?", "가능해요?", "가능한가요?", "가능할까요?", "가능합니까?", "돼?", "돼요?", "되나요?", "되나요", "됩니까?", "할 수 있어?", "할 수 있어요?", "할 수 있나요?", "해줄수있습니까?"];
const PREFIXES = ["", "사업계획서 전에 ", "혹시 ", "그럼 "];
let tried = 0;
const holes: string[] = [];
for (const recipe of AGENT_RECIPES) for (const tail of [...DO_TAILS, ...CAN_TAILS]) for (const prefix of PREFIXES) {
  const said = `${prefix}${NAME[recipe.id]} ${tail}`;
  const base = agentChatReply(said, PLAN);
  if (!base) { holes.push(said); continue; }
  if (recipe.status === "ready") { assert.ok(base.text.startsWith(`${recipe.title}, `) && base.text.endsWith(recipe.page?.reply ?? "계획서대로 준비했어요."), `${said}: ${base.text}`); assert.equal(base.text.includes("해 드릴 수 있어요."), CAN_TAILS.includes(tail), `${said}: 할 수 있는지 물었을 때만 물음에 먼저 답한다 — ${base.text}`); assert.equal(base.action?.href, `/plan/agent/${recipe.page?.path ?? recipe.id}?planId=plan%20a%2F1`, said); }
  else { assert.ok(base.text.includes(`${recipe.title}: 아직 준비하고 있어요.`), `${said}: 준비 중인 일은 준비 중이라고 답한다 — ${base.text}`); assert.ok(!base.action?.href.includes(recipe.id) && !base.remote, `${said}: 실행 화면으로 보내지 않는다`); }
  for (const variant of spacings(said)) { tried += 1; if (JSON.stringify(agentChatReply(variant, PLAN)) !== JSON.stringify(base)) holes.push(`${JSON.stringify(variant)} (띄어쓰기만 다른데 답이 다르다)`); }
}
assert.deepEqual(holes.slice(0, 30), [], `실행 제안이 따라와야 하는데 가로채지 못한 말 ${holes.length}개`);
assert.ok(tried > 15000, `띄어쓰기 변형 ${tried}개`);

// 2) 가로채면 안 되는 말 — 띄어쓰기를 바꿔도 같다
const NOT_DIRECT = ["사업자등록이 뭔지 설명해 주세요", "사업자등록 절차 설명해줄 수 있어?", "사업자등록 방법 알려 줘", "사업자등록이 가능한 업종인가요?", "사업자등록 없이도 돼요?", "사업자등록 안 해도 돼요?", "사업자등록이 뭐야?", "사업자등록 언제 해야 해?", "사업자등록은 언제 해야 하나요?", "사업자등록은 이미 했어요", "사업자등록은 이미 했고 다음 달에 시작해요", "사업자등록 하려고요",
  "스마트스토어에 입점하고 싶어요", "지원사업 신청해서 초기 비용을 줄이려고요", "상표 등록 진행 중이에요", "상품 등록을 대신 해 주는 서비스예요", "정부 지원사업 신청을 도와주는 컨설팅", "인스타에 올려서 홍보할래요", "통신판매업 신고는 꼭 필요한가요?"];
for (const said of NOT_DIRECT) for (const variant of spacings(said)) assert.equal(agentChatReply(variant, PLAN), null, `가로채면 안 되는 말: ${JSON.stringify(variant)}`);

// 3) AI 답 아래 제안
const talk = (...said: string[]) => said.flatMap((text, index) => [{ id: `u${index}`, role: "user", text }, { id: `a${index}`, role: "assistant", text: "답(가짜)" }]);
const title = recipeOf("biz-registration").title;
for (const said of ["사업자등록이 뭐야?", "사업자등록 언제 해야 해?", "사업자등록은 언제 해야 하나요?", "사업자등록 꼭 해야 돼요?", "사업자등록이 가능한 업종인가요?", "사업자등록 없이도 돼요?", "간이과세로 사업자등록 가능해요?", "사업자등록 방법 알려 줘", "사업자등록이 뭔지 설명해 주세요", "사업자등록 절차 설명해줄 수 있어", "해줄 수 있어? 사업자등록", "사업자등록 어떻게 하는지 모르겠어요", "사업자등록 비용이 궁금해요",
  /* 바로 답하는 길을 못 탄 부탁(고칠 대상을 정해 둔 입력 · 예전 대화)이 AI 로 갔어도 답 아래에 붙는다 */ "사업계획서전에 사업자등록 해줄수있어?", "사업자등록 해 줘"]) for (const variant of [...spacings(said), lettered(said)]) {
  const got = agentChatOffers(talk(variant), PLAN);
  assert.equal(got.length, 1, `열린 일의 이름이 나온 물음 · 부탁에는 AI 답 아래 제안이 붙는다: ${JSON.stringify(variant)}`);
  assert.deepEqual({ after: got[0].after, recipeId: got[0].recipeId, text: got[0].text, href: got[0].action?.href, label: got[0].action?.label }, { after: "a0", recipeId: "biz-registration", text: `원하시면 ${title}, 대신 준비해 드릴게요.`, href: "/plan/agent/biz-registration?planId=plan%20a%2F1", label: "넣을 내용 보기" }, variant);
  assert.deepEqual(got[0].remote, { planId: PLAN, recipeId: "biz-registration", title }, "열린 일이면 [시작하기] 자리가 붙는다");
  assert.ok(!got[0].text.includes("\n") && got[0].text.length <= 60, "한 줄");
}
for (const said of ["사업자등록은 이미 했어요", "사업자등록은 이미 했고 다음 달에 시작해요", "사업자등록 하려고요", "사업자등록 하고 통장도 만들 거예요", "스마트스토어에 입점하고 싶어요", "지원사업 신청해서 초기 비용을 줄이려고요", "상표 등록 진행 중이에요", "상품 등록을 대신 해 주는 서비스예요",
  /* 준비 중인 일 */ "통신판매업 신고는 꼭 필요한가요?", "부가세 신고가 뭐야?", "도메인 등록 해 줘", /* 다른 말 */ "동네에서 반찬가게를 열고 싶어요", "가격은 얼마가 좋을까요?", "안녕하세요", ""]) for (const variant of [...spacings(said), lettered(said)]) assert.deepEqual(agentChatOffers(talk(variant), PLAN), [], `제안을 붙이면 안 되는 말(손님 답 · 준비 중인 일 · 다른 말): ${JSON.stringify(variant)}`);
assert.deepEqual(agentChatOffers([{ id: "u0", role: "user", text: "사업자등록이 뭐야?" }], PLAN), [], "AI 답이 아직 없으면 붙일 자리가 없다");
assert.deepEqual(agentChatOffers([{ id: "u0", role: "user", text: "사업자등록이 뭐야?" }, { id: "u1", role: "user", text: "네" }, { id: "a1", role: "assistant", text: "답" }], PLAN), [], "그 말의 답이 아닌 AI 말에는 붙이지 않는다");
assert.deepEqual(agentChatOffers([{ id: "a0", role: "assistant", text: "사업자등록이 뭐야?" }, { id: "a1", role: "assistant", text: "답" }], PLAN), [], "AI 가 한 말은 보지 않는다");
assert.deepEqual(agentChatOffers(talk("사업자등록이 뭐야?", "사업자등록 언제 해야 해?", "사업자등록 꼭 해야 돼요?"), PLAN).map(item => item.after), ["a0"], "같은 일의 제안을 잇달아 되풀이해 붙이지 않는다");
assert.deepEqual(agentChatOffers(talk("사업자등록이 뭐야?", "가격은 얼마가 좋을까요?", "사업자등록 언제 해야 해?"), PLAN).map(item => item.after), ["a0", "a2"], "다른 이야기를 한 뒤 다시 물으면 다시 붙는다");
for (const [said, asks] of [["사업자등록이 뭐야", true], ["언제 해야 해", true], ["그게 되나요", true], ["알려 주세요", true], ["이미 했어요", false], ["다음 달에 시작해요", false], ["줄이려고요", false]] as const) for (const variant of spacings(said)) assert.equal(asksToExplain(variant), asks, `묻는 말인가: ${JSON.stringify(variant)}`);

// 4) 규칙 전체 — 열린 일의 이름이 나온 물음 · 부탁에는 어느 길로든 실행 제안이 따라온다
for (const recipe of AGENT_RECIPES.filter(item => item.status === "ready")) for (const tail of [...DO_TAILS, ...CAN_TAILS, ...SOFT_TAILS, "이 뭐야?", "은 언제 해야 해?", "없이도 돼요?", "어떻게 해요?", "비용이 얼마야?", "안 해주나요?"]) for (const prefix of PREFIXES) for (const variant of spacings(`${prefix}${NAME[recipe.id]} ${tail}`)) {
  assert.ok(agentChatReply(variant, PLAN) || agentChatOffers(talk(variant), PLAN).length === 1, `실행 제안이 어느 길로도 따라오지 않는 말: ${JSON.stringify(variant)}`);
}

// 5) 화면
const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
const intake = read("../app/plan/chat/BusinessIntake.tsx"), offer = read("../app/plan/chat/intake-ui/AgentOffer.tsx"), rule = read("../lib/agent/chat-offer.ts") + read("../lib/agent/ask-words.ts");
assert.equal(intake.match(/\.\.\.agentOfferEntries\(plan\.coach\.messages, plan\.planId\),/g)?.length, 1, "한 목록(timeline)에 넣는다 — 저장된 대화에서 그때그때 계산");
assert.ok(!/agentChatOffers|asksToExplain/.test(intake), "대화 칸은 판단을 직접 하지 않는다");
assert.match(offer, /agentChatOffers\(messages, planId\)/); assert.match(offer, /place: \{ kind: "local" as const, after: offer\.after, rank: -1 \}/, "그 AI 답 바로 뒤");
assert.equal(offer.match(/<AppButton /g)?.length, 1, "단추는 하나"); assert.equal(offer.match(/<p>/g)?.length, 1, "한 줄");
assert.match(offer, /<AgentRemoteSlot target=\{offer\.remote \?\? null\}>/, "서버에서 진행할 수 있으면 [시작하기] — 실행 부탁의 답과 같은 부품");
assert.ok(!/fetch\(|"use server"|\/api\/|detectAgentIntent|<button|<a |<Link|useState|localStorage/.test(offer), "제안 부품은 서버를 부르지 않고, 판단 · 저장도 하지 않는다");
assert.ok(!/fetch\(|\/api\/|llm|anthropic|openai/i.test(rule), "제안 규칙은 서버 · AI 를 부르지 않는다");
for (const recipe of AGENT_RECIPES) for (const word of recipe.title.split(/[\s·()]+/).filter(part => part.length >= 3)) assert.ok(!rule.replace(/\/\*[\s\S]*?\*\//g, "").includes(word), `chat-offer.ts · ask-words.ts 에 일 이름 '${word}' 규칙을 따로 두지 않는다`);

console.log(`agent-offer ok: 일 이름이 나온 말에는 실행 제안이 따라온다(띄어쓰기 변형 ${tried}개)`);
