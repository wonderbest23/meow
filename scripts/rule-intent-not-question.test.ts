import assert from "node:assert/strict";

/*
 * 규칙: 뜻을 밝힌 첫마디('~려고요' · '~하려고 해요' · '~싶어요' · '~준비 중이에요')는 물음이 아니다 — 가벼운 질문 답의 고정 말(lib/talk/light-questions.ts)이 붙는다.
 *   안에 물음 낱말(어디 · 뭐 · 몇 · 얼마 · 언제 · 누가 · 고민)이 끼어 있어도 마지막 문장이 뜻을 밝히는 끝이면 첫마디다.
 *   물음표 · '~는지 ' · 모르겠 · 궁금 · 알려 주 · 가르쳐 · 알고 싶 · 여쭤 · 물어보고 싶이 있으면 물음이다('얼마인지 알고 싶어요').
 * 2026-12-10 점검 11차 2: '중고 명품 가방을 온라인으로 팔아보려고요'의 답이 한 덩어리였다. 이 말은 물음으로 읽히지 않았다(askCues 어느 것도 맞지 않음) —
 *   까닭은 답 쪽: 번호 질문 '1. '이 되짚기 문장 뒤에 같은 줄로 붙어 질문 줄로 안 보였고, 그 줄의 '1'이 사실 표시(factLead \d)로 읽혀 손대지 않았다(scripts/rule-numbered-items-own-line.test.ts).
 *   그래도 뜻을 밝힌 말에 물음 낱말이 끼면 물음으로 읽히던 구멍(예: '몇 년 모은 돈으로 카페를 열려고 해요' — '몇')은 여기서 닫는다.
 * 칸(실제 AI 0): 첫마디 24개 → isAsking 거짓 · 물음 24개 → isAsking 참 · 첫마디는 실제 답 모양을 받는다(11차 2 글)
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const INTENTS = [
  "중고 명품 가방을 온라인으로 팔아보려고요",
  "동네에 작은 꽃집을 열고 싶어요",
  "네일숍 창업을 준비 중이에요",
  "직접 구운 쿠키를 온라인으로 팔고 싶어요",
  "성인 대상 영어 회화 스터디룸을 하려고 해요",
  "무인 아이스크림 가게를 하려고 합니다",
  "몇 년 모은 돈으로 카페를 열려고 해요",
  "뭐라도 부업을 시작해 보려고요",
  "어디서든 할 수 있는 온라인 강의를 해 보고 싶어요",
  "언제든 주문받는 꽃 배달을 하고 싶어요",
  "누가 봐도 예쁜 케이크 가게를 하고 싶어요",
  "얼마 안 되는 돈으로 무인 매장을 해 보려고 합니다",
  "고민 끝에 공방을 열기로 하고 준비 중이에요",
  "반찬가게 창업 준비하고 있어요",
  "퇴사하고 온라인 쇼핑몰을 시작할 생각이에요",
  "내년 봄에 빵집을 열 계획이에요",
  "강아지 수제 간식을 만들어 팔려고요.",
  "부산에서 게스트하우스를 하고 싶습니다",
  "회사 다니면서 주말에 꽃 수업을 해 보고 싶은데요",
  "필라테스 스튜디오를 열려고 하는데요",
  "유튜브 편집 일을 사업으로 하려고요",
  "캠핑용품 렌탈 사업을 하기로 했어요",
  "왜 진작 안 했나 싶은 북카페를 이제 열려고요",
  "동네 세탁소를 인수하려고 해요",
];
const QUESTIONS = [
  "카페 창업 비용 얼마나 들어요",
  "사업자등록은 어떻게 해요",
  "통신판매업 신고해야 하나요",
  "세무사 꼭 써야 할까요?",
  "간이과세자가 뭐예요",
  "온라인 쇼핑몰 하려면 뭐가 필요해요",
  "카페 하려고 하는데 얼마 드는지 알고 싶어요",
  "유튜브 편집 일을 하는데 사업자를 내야 할지 모르겠어요",
  "부가세 신고는 언제 해요",
  "어디서 대출 받을 수 있어요",
  "상표 등록하려고요. 비용이 얼마예요?",
  "꽃집을 열려고 하는데 어디가 좋을지 궁금해요",
  "카페 하고 싶은데 몇 평이 적당할까요",
  "식당 하려면 위생교육 받아야 하죠",
  "혼자 쇼핑몰 할 수 있나요",
  "프리랜서도 사업자 내야 해요?",
  "배달 앱 수수료 알려 주세요",
  "가게 이름 짓는 법 가르쳐 주세요",
  "왜 간이과세가 유리해요",
  "공유오피스로 사업자등록 되나요",
  "빵집을 열고 싶은데 위생교육은 어디서 받는지 알고 싶어요",
  "반찬가게 준비 중인데 영업신고는 어디서 하는지 여쭤봐도 될까요",
  "세금 계산서 발행 방법이 궁금해요",
  "주말에 볼 만한 영화 추천해 주세요?",
];

async function main() {
  const light = await import("../lib/talk/light-questions");
  rule(`1) 뜻을 밝힌 첫마디 ${INTENTS.length}개는 물음이 아니다`, () => {
    assert.ok(INTENTS.length >= 20);
    for (const message of INTENTS) assert.equal(light.isAsking(message), false, message);
  });
  rule(`2) 물음 ${QUESTIONS.length}개는 물음이다`, () => {
    assert.ok(QUESTIONS.length >= 20);
    for (const message of QUESTIONS) assert.equal(light.isAsking(message), true, message);
  });
  const { customerText } = await import("../lib/talk/customer-words");
  rule("3) 11차 2 실제 답 — 첫마디 차례면 되짚기 + 건너뛰기 한 줄, 질문은 제 줄", () => {
    const answer = "중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요. 1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송) 2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)";
    for (const text of [answer, answer.replace(") 2.", ")\n2.")]) {
      const out = customerText(text, { message: INTENTS[0] });
      assert.equal(out, `중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요. ${light.LIGHT_SKIP}\n\n1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송)\n2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)`, text);
    }
  });
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-intent-not-question: all rules passed");
}
void main();
