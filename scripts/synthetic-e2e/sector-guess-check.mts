// 업종 짐작 실제 AI 점검(#530) — 20문장 × intake-guess 1번(2026-12-02 사장님 허락, 약 600원 · 상한 1,000원).
// 운영 사이트는 건드리지 않는다. 사이트가 쓰는 지시문(GUESS_RULES) · 형식(guessSchema) · 정리(cleanGuess)를 서버와 같은 설정으로 바로 부른다.
//   LLM_TEXT_PROVIDER=anthropic LLM_MAX_KRW=1000 LLM_USAGE_LOG=<새 파일> \
//   NODE_OPTIONS="--import ./scripts/synthetic-e2e/llm-usage-logger.mjs" node --env-file=.env.eval.local --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/synthetic-e2e/sector-guess-check.mts
const root = process.cwd();
const { GUESS_RULES, guessSchema, cleanGuess, fallbackBusiness } = await import(root + "/lib/plan-builder/idea-understanding.ts");
const { completeJson } = await import(root + "/lib/llm/complete.ts");
const { resolveTextLLMConfig } = await import(root + "/lib/llm/config.ts");
const { SECTOR_PROFILES } = await import(root + "/lib/plan-builder/proposal-blueprint.ts");
const config = resolveTextLLMConfig("sector-check");
if (!config) throw new Error("no AI config");
const CASES: Array<[string, boolean, string]> = [
  ["동네에서 1인 반찬가게를 열고 싶어요. 매일 반찬 6가지를 만들어 한 팩 5,000원에 포장 판매할 생각이에요.", true, "food_beverage"],
  ["아파트 상가에서 수제 도시락을 포장으로만 팔고 싶어요", true, "food_beverage"],
  ["집에서 구운 수제 쿠키를 스마트스토어에서 팔고 싶어요", true, "food_beverage"],
  ["직접 만든 딸기잼을 플리마켓에서 팔래요", true, "food_beverage"],
  ["엄마 손맛 김치를 담가서 택배로 보내는 사업", true, "food_beverage"],
  ["동네 떡집을 하고 싶어요", true, "food_beverage"],
  ["과일청 만들어서 인스타로 주문받기", true, "food_beverage"],
  ["역 앞 테이크아웃 커피 카페", true, "food_beverage"],
  ["1인 분식 포장마차", true, "food_beverage"],
  ["밀키트 만들어 동네 배달", true, "food_beverage"],
  ["강아지 수제 간식 온라인 판매", false, "retail_commerce"],
  ["고향 농산물 직거래 스마트스토어", false, "retail_commerce"],
  ["빈티지 옷 온라인 편집숍", false, "retail_commerce"],
  ["캔들 · 디퓨저 공방 제품 판매", false, "retail_commerce"],
  ["소스를 만들어 식당에 납품하는 작은 공장", true, "manufacturing"],
  ["행사장 출장 뷔페 케이터링", true, "local_service|food_beverage"],
  ["1인 미용실 창업", false, "local_service"],
  ["집에서 하는 네일샵", false, "local_service"],
  ["초등 영어 공부방", false, "education"],
  ["원데이 요리 교실", false, "education"],
];
const label = (s?: string) => (s && (SECTOR_PROFILES as Record<string, { label: string }>)[s]?.label) || s || "(비움)";
const rows = await Promise.all(CASES.map(async ([text, food, want]) => {
  const raw = await completeJson(config, { kind: "intake-guess", system: GUESS_RULES, user: JSON.stringify({ text, fallback: fallbackBusiness(text) }), jsonSchema: { name: "guessed_idea", schema: guessSchema }, anthropicJsonSchema: true, effort: "low", maxOutputTokens: 480, timeoutMs: 30_000, allowFallback: false }).catch(() => null);
  const final = cleanGuess(raw).sector;
  return { text, aiSector: raw?.guessSector, aiFood: raw?.guessMakesFood, final, foodOk: raw?.guessMakesFood === food, ok: new RegExp(`^(${want})$`).test(final ?? "") };
}));
for (const r of rows) console.log(`${r.ok && r.foodOk ? "OK" : "XX"} | ${r.text.slice(0, 30)} | AI 업종 ${label(r.aiSector as string)} | 먹거리 ${r.aiFood} | 최종 ${label(r.final)}`);
console.log(`최종 업종 맞음 ${rows.filter(r => r.ok).length}/20 · 먹거리 판단 맞음 ${rows.filter(r => r.foodOk).length}/20 · 코드가 바로잡은 수 ${rows.filter(r => r.aiSector !== r.final).length}`);
