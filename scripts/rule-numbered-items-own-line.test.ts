import assert from "node:assert/strict";

/*
 * 규칙: 모든 답에서 번호 목록 줄('1. ' · '2. ' …)이 다른 글 뒤에 같은 줄로 붙어 있으면 코드가 제 줄로 옮긴다(손님 글이 되는 한 곳 customerText — lib/talk/list-items.ts).
 *   옮기는 것: 문장 끝(. ? ! : 또는 닫는 괄호 — 그 앞 글자가 숫자가 아님) 뒤 빈칸 다음의 '1. ', 그리고 1부터 이어지는 번호(1 → 2 → 3)가 둘 이상인 목록만.
 *   옮기지 않는 것: 문장 안의 '제1. ' · 소수(3.5배) · 날짜(2026. 12. 10.) · '제36조 제1항' · 번호가 하나뿐인 글 · 1로 시작하지 않는 번호 · 이미 제 줄인 목록(같은 글을 다시 넣어도 같다).
 * 2026-12-10 점검 11차 2: "…하시는군요. 1. 어디에서 팔 생각이세요? (…) 2. 가방은 …" — 첫 질문이 되짚기 문장 뒤에 붙어 한 덩어리 말풍선이 됐고, 가벼운 질문 모양도 안 잡혔다.
 * 칸(실제 AI 0): 11차 2 글 그대로 · 붙은 자리(문장 끝 . ? ! : ) × 번호 수(2 · 3) · 부정 칸
 */
let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}

const ROUND11 = "중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요. 1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송) 2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)";
const ROUND11_OUT = "중고 명품 가방을 온라인에서 파는 사업을 시작하려고 하시는군요.\n1. 어디에서 팔 생각이세요? (번개장터 같은 중고 장터 · 내 인터넷 쇼핑몰 · 인스타그램이나 라이브 방송)\n2. 가방은 어떻게 구하실 건가요? (내가 가진 가방 · 개인에게 매입 · 도매나 경매에서 구입)";
const NEGATIVE = [
  "법 제1. 조항을 보면 알 수 있어요.",
  "매출이 3.5배 늘었어요. 2. 5배가 아니라요.",
  "기준일은 2026. 12. 10. 이에요. 1. 일 단위로 셉니다.",
  "부가가치세법 제36조 제1항에 따라 발급해요.",
  "먼저 이것만 하세요. 1. 사업자등록부터 해요.",
  "총 세 곳이에요. 2. 다음 곳은 없어요. 3. 끝이에요.",
  "가격은 1. 5만 원이 아니라 15만 원이에요.",
  "순서는 이래요.\n1. 사업자등록\n2. 통장 개설",
  "",
];

async function main() {
  const mod = await import("../lib/talk/list-items").catch(() => null);
  const move = mod?.numberedItemsOnOwnLines ?? ((text: string) => text);
  rule("1) 11차 2 글 — 번호 질문은 제 줄로", () => {
    assert.ok(mod, "lib/talk/list-items.ts");
    assert.equal(move(ROUND11), ROUND11_OUT);
    assert.equal(move(ROUND11.replace(") 2.", ")\n2.")), ROUND11_OUT, "둘째만 이미 제 줄");
    assert.equal(move(ROUND11_OUT), ROUND11_OUT, "다시 넣어도 같다");
  });
  rule("2) 붙은 자리(. ? ! : )) × 번호 수 — 모두 제 줄", () => {
    for (const end of ["요.", "요?", "요!", "가지만요:", "(보기)"]) for (const count of [2, 3]) {
      const items = Array.from({ length: count }, (_, k) => `${k + 1}. 항목 ${["가", "나", "다"][k]}를 해요.`);
      const input = `앞 글이에${end} ${items.join(" ")}`;
      assert.equal(move(input), `앞 글이에${end}\n${items.join("\n")}`, input);
    }
  });
  rule("3) 문장 안 번호 · 소수 · 날짜 · 조항 · 하나뿐 · 1로 시작하지 않는 번호 · 이미 제 줄 — 그대로", () => {
    for (const text of NEGATIVE) assert.equal(move(text), text, text);
  });
  const { customerText } = await import("../lib/talk/customer-words");
  rule("4) 손님 글이 되는 한 곳(customerText)이 옮긴다 — 손님 말이 없어도(화면의 말풍선 다시 거르기)", () => {
    assert.ok(customerText(ROUND11).includes("\n1. 어디에서") && customerText(ROUND11).includes("\n2. 가방은"), customerText(ROUND11));
    for (const text of NEGATIVE.filter(Boolean)) assert.ok(!/\S\n\d\. /.test(customerText(text)) || text.includes("\n"), `부정 칸이 바뀜: ${text}`);
  });
  if (failed) { console.log(`\n${failed} rule(s) failed`); process.exit(1); }
  console.log("\nrule-numbered-items-own-line: all rules passed");
}
void main();
