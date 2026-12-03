import { AGENT_RECIPES } from "./recipes";
import type { AgentRecipe } from "./types";

/*
 * 손님 말에서 '이 일을 해 달라'는 부탁을 알아듣는다 — 실제 AI 없이 도는 규칙(가짜 AI · 값싼 1차 거름).
 * 실제 AI(도구 호출)를 붙여도 이 규칙이 먼저 본다: 뻔한 부탁에 AI 비용을 쓰지 않는다.
 * 규칙(scripts/agent-recipes.test.ts): 일 이름만 말한 것(설명 · 질문)은 실행 부탁이 아니다. 부탁하는 말이 함께 있어야 한다.
 */
const WORDS: Record<string, RegExp> = {
  "brand-search": /상표|상호.{0,6}(겹|검색|중복)|이름.{0,6}(겹|중복)/,
  "office-search": /(소호|공유|비상주)\s*(오피스|사무실).{0,8}(찾|비교|추천|알아)|가상\s*(오피스|사무실|주소)|(해외|미국|외국)\s*법인.{0,4}주소|사업장\s*주소.{0,6}(찾|구해|알아)/,
  "office-contract": /(소호|공유|비상주)\s*(오피스|사무실).{0,8}계약/,
  "biz-registration": /사업자\s*(등록|신고|내)|사업자\s*등록증/,
  "mail-order": /통신\s*판매(업)?/,
  "license-tax": /등록\s*면허세/,
  "food-permit": /영업\s*신고|위생\s*교육/,
  "corp-setup": /법인.{0,4}(설립|만들|세우)/,
  "bank-account": /사업자\s*(통장|계좌)/,
  "pg-signup": /(결제사|PG|피지|카드\s*결제).{0,8}(가입|신청|붙|연동)/i,
  "domain": /도메인/,
  "smartstore-join": /스마트\s*스토어.{0,8}(입점|가입|열|개설|만들)/,
  "product-listing": /상품.{0,4}(등록|올려)/,
  "local-listing": /(플레이스|카카오\s*채널|당근).{0,8}(등록|만들|개설)/,
  "instagram-post": /인스타.{0,10}(올려|예약|업로드|게시)/,
  "tax-invoice": /세금\s*계산서/,
  "tax-filing": /(부가세|부가가치세|종합\s*소득세|종소세).{0,8}(신고|내)/,
  "insurance": /4대\s*보험/,
  "gov-support": /지원\s*사업|정책\s*자금|정부\s*지원/,
};
/** 띄어쓰기는 뜻을 바꾸지 않는다 — 부탁하는 말은 공백을 모두 뺀 글로 견준다('해줄수있어?' = '해 줄 수 있어?', 2026-12-03 운영) */
export const compactSaid = (text: string) => text.replace(/\s+/g, "");
/** 부탁하는 말(공백 뺀 글 기준) — '해 줘 · 해 주세요 · 해 줄 수 있어? · 해 주나요 · 맡겨도 돼 · 하고 싶어 · 신청할래 · 대신 · 도와줘 · 진행해' */
/* '해 주다'로 시키는 말끝은 낱말을 하나씩 늘어놓지 않고 한 꼴로 — 해줘 · 해줄래 · 해줄수있 · 해주세요 · 해주라 · 해주실래 · 해주실수있 · 해주시겠 · 해주나 · 해주냐 · 해주시나
 * ('해주는 · 해주고 · 해주면' 같은 서술은 아니다). 규칙 시험: scripts/agent-offer.test.ts(모든 일 × 말끝 표 × 띄어쓰기 변형) */
const GIVE = "해(?:줘|줄|주(?:세|라|실|시|나|냐))";
const ASK = new RegExp(`${GIVE}|부탁|맡겨|맡길|하고싶|할래|할게|하자|대신|도와|진행|시작해|신청|준비해|(?:올려|찾아|만들어|알아봐)(?:줘|줄|주(?:세|라|실|시|나|냐))`);
/** 우리에게 시키는 것이 분명한 말 — 묻는 꼴이어도 실행 부탁이다 */
const DIRECT = new RegExp(`${GIVE}|부탁|맡겨|대신|도와`);
/** 묻기만 하는 말 — 실행이 아니라 설명을 원한다 */
const QUESTION_ONLY = /(뭐|무엇|뭔지|어떻게|언제|왜|얼마|꼭|필요).{0,12}(야|예요|인가요|나요|해요|돼요|되나요|죠|\?)\s*$/;

/** 알아듣는 말이 있는 일 — 시험이 모든 일에 있는지 본다 */
export const AGENT_INTENT_IDS = Object.keys(WORDS);

export type AgentIntent = { recipe: AgentRecipe; ask: boolean };

/** 손님 말이 가리키는 일. ask 가 참이면 실행 부탁, 거짓이면 일 이름만 나온 말(설명 · 질문) */
export function detectAgentIntent(text: string): AgentIntent | null {
  const said = text.replace(/\s+/g, " ").trim();
  if (!said || said.length > 200) return null;
  // 더 구체적인 일이 먼저다(소호오피스 계약 > 찾기, 스마트스토어 입점 > 상품 등록)
  const hit = AGENT_RECIPES.filter((recipe) => WORDS[recipe.id]?.test(said));
  if (!hit.length) return null;
  const recipe = hit.find((item) => item.id === "office-contract") ?? hit[0];
  const packed = compactSaid(said);
  const ask = ASK.test(packed) && !(QUESTION_ONLY.test(said) && !DIRECT.test(packed));
  return { recipe, ask };
}

/** 서버에서 대신 진행할 수 있는 일(열린 일 · 화면을 띄우는 방식)의 표시 — 화면이 [서버에서 진행하기]를 달 수 있는 자리. 실제로 열지는 서버가 정한다(/api/agent) */
export type AgentRemoteTarget = { planId: string; recipeId: string; title: string };

/** 채팅에 띄울 한 줄과 버튼 — 준비된 일은 '계획서대로 준비했어요' + 준비 화면으로(핵심 값 세 줄은 화면이 덧붙인다), 준비 중인 일은 무엇을 해 줄지만 */
export function agentReply(intent: AgentIntent, planId: string): { text: string; action: { label: string; href: string } | null; remote: AgentRemoteTarget | null } {
  const { recipe } = intent;
  if (recipe.status !== "ready") return { text: `${recipe.title}: 아직 준비하고 있어요. ${recipe.summary}`, action: { label: "할 수 있는 일 보기", href: `/plan/agent?planId=${encodeURIComponent(planId)}` }, remote: null };
  return { text: `${recipe.title}, ${recipe.page?.reply ?? "계획서대로 준비했어요."}`, action: { label: recipe.page?.label ?? "넣을 내용 보기", href: `/plan/agent/${recipe.page?.path ?? recipe.id}?planId=${encodeURIComponent(planId)}` }, remote: recipe.mode === "screen" ? { planId, recipeId: recipe.id, title: recipe.title } : null };
}
