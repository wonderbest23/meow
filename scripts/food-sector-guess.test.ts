/*
 * 직접 만든 먹거리를 파는 사업이 '유통 · 온라인 판매'로 잡히지 않는지(2026-12-02 운영 손님 시험: '1인 반찬가게' → 유통 · 온라인 판매).
 * 원인: 업종 짐작 지시문이 반찬 · 김치 · 잼을 retail_commerce 예로 들어, 반찬을 음식 업종으로 보는 업종 자료표(ksic.ts)와 반대로 말했다.
 * 고친 구조: AI는 '직접 만든 먹거리를 파는가'를 사실로 읽고(guessMakesFood), 업종 경계는 코드(cleanGuess)가 정한다.
 * 이 시험은 가짜 AI다 — 아래 'AI가 읽은 값'은 예전 지시문이 만들던 틀린 업종(유통)까지 일부러 넣고, 코드가 말이 되는 업종으로 바로잡는지 본다.
 */
import assert from "node:assert/strict";
import { cleanGuess, GUESS_RULES, guessSchema } from "../lib/plan-builder/idea-understanding";
import { KSIC_SYNONYMS, sectorForKsic } from "../lib/plan-builder/ksic";
import { SECTOR_PROFILES } from "../lib/plan-builder/proposal-blueprint";

type Case = { text: string; ai: { guessSector: string; guessMakesFood: boolean }; want: string };
const CASES: Case[] = [
  // 직접 만든 먹거리 — 예전 지시문대로 AI가 유통을 골라도 음식 업종
  { text: "동네에서 1인 반찬가게를 열고 싶어요. 반찬 6가지를 한 팩 5,000원에 포장 판매해요.", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  { text: "아파트 상가에서 수제 도시락을 포장으로만 팔고 싶어요", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  { text: "집에서 구운 수제 쿠키를 스마트스토어에서 팔고 싶어요", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  { text: "직접 만든 딸기잼을 플리마켓에서 팔래요", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  { text: "엄마 손맛 김치를 담가서 택배로 보내는 사업", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  { text: "동네 떡집을 하고 싶어요", ai: { guessSector: "general", guessMakesFood: true }, want: "food_beverage" },
  { text: "과일청 만들어서 인스타로 주문받기", ai: { guessSector: "general", guessMakesFood: true }, want: "food_beverage" },
  { text: "역 앞 테이크아웃 커피 카페", ai: { guessSector: "food_beverage", guessMakesFood: true }, want: "food_beverage" },
  { text: "1인 분식 포장마차", ai: { guessSector: "food_beverage", guessMakesFood: true }, want: "food_beverage" },
  { text: "밀키트 만들어 동네 배달", ai: { guessSector: "retail_commerce", guessMakesFood: true }, want: "food_beverage" },
  // 먹거리를 직접 만들지 않는 판매 — 유통 그대로
  { text: "강아지 수제 간식 온라인 판매", ai: { guessSector: "retail_commerce", guessMakesFood: false }, want: "retail_commerce" },
  { text: "고향 농산물 직거래 스마트스토어", ai: { guessSector: "retail_commerce", guessMakesFood: false }, want: "retail_commerce" },
  { text: "빈티지 옷 온라인 편집숍", ai: { guessSector: "retail_commerce", guessMakesFood: false }, want: "retail_commerce" },
  { text: "캔들 · 디퓨저 공방 제품 판매", ai: { guessSector: "retail_commerce", guessMakesFood: false }, want: "retail_commerce" },
  // 먹거리를 만들어도 공장 납품(제조) · 사람이 해 주는 일(서비스)은 AI가 고른 대로
  { text: "소스를 만들어 식당에 납품하는 작은 공장", ai: { guessSector: "manufacturing", guessMakesFood: true }, want: "manufacturing" },
  { text: "행사장 출장 뷔페 케이터링", ai: { guessSector: "local_service", guessMakesFood: true }, want: "local_service" },
  // 먹거리와 상관없는 업종은 그대로
  { text: "1인 미용실 창업", ai: { guessSector: "local_service", guessMakesFood: false }, want: "local_service" },
  { text: "집에서 하는 네일샵", ai: { guessSector: "local_service", guessMakesFood: false }, want: "local_service" },
  { text: "초등 영어 공부방", ai: { guessSector: "education", guessMakesFood: false }, want: "education" },
  { text: "원데이 요리 교실", ai: { guessSector: "education", guessMakesFood: false }, want: "education" },
];
assert.equal(CASES.length, 20);
const rows: string[] = [];
for (const c of CASES) {
  const got = cleanGuess({ ...c.ai }).sector;
  rows.push(`${got === c.want ? "OK " : "XX "} ${c.text.slice(0, 26).padEnd(26)} → ${SECTOR_PROFILES[got as keyof typeof SECTOR_PROFILES]?.label ?? got}`);
  assert.equal(got, c.want, `${c.text}: ${got} (want ${c.want})`);
}
// 모름(general)이고 먹거리도 아니면 업종을 넣지 않는다(업종 질문이 남는다)
assert.equal(cleanGuess({ guessSector: "general", guessMakesFood: false }).sector, undefined);
// 업종 자료표와 같은 원칙인지 — 손님이 반찬 · 떡 · 빵 · 도시락을 업종 칩으로 고르면 나오는 업종과 짐작이 같아야 한다
for (const word of ["반찬가게", "떡집", "빵집", "도시락가게", "카페"]) {
  const code = KSIC_SYNONYMS[word]?.[0]; assert.ok(code, word);
  assert.equal(sectorForKsic(code), "food_beverage", `${word}(${code})는 업종 자료표에서 음식 업종`);
}
// 지시문: 반찬 · 김치 · 잼을 더는 유통 예로 들지 않고, 먹거리 질문이 있고, 답 형식이 그 값을 꼭 받는다
const sectorRule = GUESS_RULES.split("\n").find(line => line.startsWith("- guessSector:")) ?? "";
assert.ok(!/\([^)]*반찬[^)]*\)\s*retail_commerce/.test(sectorRule), "반찬을 유통 예로 들지 않는다");
assert.match(sectorRule, /반찬[^)]*\)은 매장 · 포장 · 배달 · 온라인 어디서 팔든 food_beverage/);
assert.ok(GUESS_RULES.includes("- guessMakesFood:"));
assert.ok((guessSchema.required as readonly string[]).includes("guessMakesFood"));
console.log(rows.join("\n"));
console.log("food sector guess: 20 sentences ok");
