import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DECISION_OWNER, removeUndecidedOwned } from "../lib/plan-builder/owned-decisions";

/*
 * 판매 방식 장이 정하는 일(결제 수단 · 영업시간 · 마감 시각 · 남은 상품 처리)을 다른 장이 '아직 정하지 않았다'고 쓰면 그 문장을 뺀다(AI 0회).
 * 2026-11-29 실제 결제 샘플 두 편 모두에서 가격 장이 그렇게 썼다 — 판매 방식 장은 '마감 뒤 남은 도시락은 버립니다'로 정했는데도.
 */
const present = new Set(["overview/summary", "strategy/distribution", "strategy/price", "summary/roadmap"]);
const price = (text: string) => removeUndecidedOwned(text, "strategy/price", present);

// 실제 샘플의 문장 — 그 문장만 빠지고 앞뒤 문장은 남는다
const first = price("손님은 기다릴 이유가 생기고, 가게는 1개에 남는 돈을 지킵니다. 마감 무렵 남은 도시락을 어떻게 처리할지는 아직 정하지 않았습니다(확인 필요). 가격표는 보기 쉬운 곳에 둡니다.");
assert.equal(first.markdown, "손님은 기다릴 이유가 생기고, 가게는 1개에 남는 돈을 지킵니다. 가격표는 보기 쉬운 곳에 둡니다.");
assert.deepEqual(first.removed, ["마감 무렵 남은 도시락을 어떻게 처리할지는 아직 정하지 않았습니다(확인 필요)."]);
const second = price("가게는 1개에 남는 돈을 지킵니다. 팔지 못한 도시락을 어떻게 처리할지는 아직 정하지 않았습니다(확인 필요).");
assert.equal(second.markdown, "가게는 1개에 남는 돈을 지킵니다.");

// 같은 뜻의 다른 말
for (const sentence of [
  "남은 빵을 할인해 팔지 버릴지는 대표님이 정합니다.",
  "결제 수단은 아직 정하지 않았습니다.",
  "영업시간은 10주차에 정합니다.",
  "마감 시각은 나중에 정해도 됩니다.",
  "안 팔린 반찬 처리는 미정입니다.",
]) assert.equal(price(`앞 문장입니다. ${sentence} 뒤 문장입니다.`).markdown, "앞 문장입니다. 뒤 문장입니다.", sentence);

// 목록 항목이 그 문장뿐이면 항목을 통째로 뺀다. 다른 문장이 있으면 그 문장은 남는다
assert.equal(price("- 가격은 8,000원 하나입니다.\n- 남은 도시락 처리는 아직 정하지 않았습니다.\n- 할인은 하지 않습니다.").markdown, "- 가격은 8,000원 하나입니다.\n- 할인은 하지 않습니다.");
assert.equal(price("ㅇ 값을 깎지 않습니다. 남은 도시락 처리는 아직 정하지 않았습니다.").markdown, "ㅇ 값을 깎지 않습니다.");

// 빼면 안 되는 것: 정한 내용을 말하는 문장, 맡은 일과 상관없는 '정하지 않았다', 표의 줄, 제목
for (const keep of [
  "마감 뒤 남은 도시락은 팔지 않고 버립니다.",
  "남은 도시락 처리는 판매 방식 장에서 정한 대로 따릅니다.",
  "용기 값은 아직 정하지 않았습니다(확인 필요).",
  "월세는 견적을 받은 뒤 정합니다.",
  "폐기는 개업 뒤 만든 개수와 버린 개수로 잽니다.",
  "| 10주 | 남은 도시락 처리 규칙을 아직 정하지 않았다면 정함 | 약 1시간 |",
  "### 남은 도시락은 아직 정하지 않았습니다",
]) { const out = price(keep); assert.equal(out.markdown, keep, keep); assert.equal(out.removed.length, 0, keep); }

// 판매 방식 장 자신과, 그 장이 없는 계획서는 그대로 둔다
const undecided = "남은 도시락 처리는 아직 정하지 않았습니다.";
assert.equal(removeUndecidedOwned(undecided, DECISION_OWNER, present).markdown, undecided);
assert.equal(removeUndecidedOwned(undecided, "strategy/price", new Set(["strategy/price"])).markdown, undecided);

// 쓰는 길 두 곳(한 번에 쓰기 · 흘려 쓰기) 모두 이 검사를 거친다 — 두 길이 같은 마무리 함수(finishSection)를 지나고, 그 안에 이 검사가 있다
const generator = readFileSync(new URL("../lib/plan-builder/section-generator.ts", import.meta.url), "utf8");
// 넘치면 줄이기(shrinkToBudget, rule-plan-length-budget)를 지난 글도 같은 마무리 함수를 지난다
assert.equal(generator.match(/markdown: finishSection\(await shrinkToBudget\(config, input, passed\), input\)/g)?.length, 2);
assert.match(generator, /export function finishSection\(markdown: string, input: SectionGenInput\): string \{\n  return appendFinancials\(plainStyle\(guardQuotes\(guardOwnedDecisions\(guardBreakEvenWording\(markdown, input\), input\), input\)\), input\);/);

console.log("owned-decisions: undecided sentences about decisions the sales-method chapter owns are removed; decided, unrelated, table and heading lines stay");
