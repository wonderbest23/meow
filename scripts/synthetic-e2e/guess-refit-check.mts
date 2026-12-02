// 사업 방향 직전 다시 짐작 실제 AI 점검 — 20문장 × 1번(2026-12-02 사장님 허락, 약 600원 · 상한 1,000원).
// 운영 사이트 · 운영 DB는 건드리지 않는다(메모리 저장). 손님이 시간 · 예산을 답한 상태를 만들고, 서버와 같은 조건(refitFounder)으로 refitGuess 를 부른다.
//   PERSISTENCE_MODE=demo-memory LLM_TEXT_PROVIDER=anthropic LLM_MAX_KRW=1000 LLM_USAGE_LOG=<새 파일> \
//   NODE_OPTIONS="--import ./scripts/synthetic-e2e/llm-usage-logger.mjs" node --env-file=.env.eval.local --require ./scripts/ledger-test-runtime.cjs --import tsx scripts/synthetic-e2e/guess-refit-check.mts
import { randomUUID } from "node:crypto";
const root = process.cwd();
const { saveIntakeCommand } = await import(root + "/lib/plan-builder/intake-service.ts");
const { readIntake, refitFounder } = await import(root + "/lib/plan-builder/intake-core.ts");
const { readCoach } = await import(root + "/lib/plan-builder/coach.ts");
const { REFIT_FIELDS, refitGuess } = await import(root + "/lib/plan-builder/idea-understanding.ts");
const { resolveTextLLMConfig } = await import(root + "/lib/llm/config.ts");
const config = resolveTextLLMConfig("refit-check");
if (!config) throw new Error("no AI config");
const CASES: Array<[string, string, string]> = [
  ["동네에서 1인 반찬가게를 열고 싶어요. 매일 반찬 6가지를 만들어 한 팩 5,000원에 포장 판매할 생각이에요.", "100만원~300만원", "10시간"],
  ["아파트 상가에서 수제 도시락을 포장으로만 팔고 싶어요", "300만원~1,000만원", "20시간"],
  ["동네 떡집을 하고 싶어요", "100만원~300만원", "10시간"],
  ["역 앞 테이크아웃 커피 카페", "1,000만원~3,000만원", "60시간 이상"],
  ["1인 분식집", "300만원~1,000만원", "40시간"],
  ["집에서 구운 수제 쿠키를 스마트스토어에서 팔고 싶어요", "100만원~300만원", "10시간"],
  ["1인 미용실 창업", "1,000만원~3,000만원", "40시간"],
  ["집에서 하는 네일샵", "100만원~300만원", "20시간"],
  ["속눈썹 연장 1인샵", "300만원~1,000만원", "30시간"],
  ["초등 영어 공부방", "100만원~300만원", "20시간"],
  ["중등 수학 학원", "3,000만원~1억원", "60시간 이상"],
  ["필라테스 1:1 레슨", "300만원~1,000만원", "20시간"],
  ["빈티지 옷 온라인 편집숍", "100만원~300만원", "10시간"],
  ["캔들 · 디퓨저 공방 제품 판매", "100만원~300만원", "10시간"],
  ["강아지 수제 간식 온라인 판매", "100만원~300만원", "20시간"],
  ["반려견 산책 대행", "0원", "10시간"],
  ["출장 세차", "300만원~1,000만원", "30시간"],
  ["동네 가게 인스타 게시물 제작 대행", "0원", "10시간"],
  ["제주 소형 펜션", "3,000만원~1억원", "60시간 이상"],
  ["동네 사진관", "1,000만원~3,000만원", "40시간"],
];
const won = (n?: number) => n === undefined ? "(비움)" : n >= 10_000 ? `${Math.round(n / 10_000).toLocaleString("ko-KR")}만 원` : `${n.toLocaleString("ko-KR")}원`;
const rows = await Promise.all(CASES.map(async ([text, budget, hours]) => {
  const owner = `refit-check-${randomUUID()}`;
  let result = await saveIntakeCommand(owner, { action: "start", mode: "startup", revision: 0, requestId: randomUUID() });
  const send = (input: Record<string, unknown>) => saveIntakeCommand(owner, { ...input, planId: result.plan.id, revision: result.snapshot.coach.revision, requestId: randomUUID() } as never);
  result = await send({ action: "answer", questionId: "business", value: text });
  result = await send({ action: "answer", questionId: "budget", value: budget });
  result = await send({ action: "answer", questionId: "hoursPerWeek", value: hours });
  const founder = refitFounder(readCoach(result.plan.answers)!, readIntake(result.plan.answers)!, REFIT_FIELDS);
  const guess = founder ? await refitGuess(config, text, founder, 30_000) : null;
  return { text, budget, hours, founder, guess };
}));
console.log("| 사업 | 주 시간 · 예산 | 매달 나가는 비용 | 한 건당 비용 | 운영 범위 |");
console.log("|---|---|---|---|---|");
for (const r of rows) console.log(`| ${r.text.slice(0, 24)} | ${r.hours} · ${r.budget} | ${won(r.guess?.monthlyCost)} | ${won(r.guess?.unitCost)} | ${r.guess?.count ? `${r.guess.count.period} ${r.guess.count.number}${r.guess.count.unit}` : "(비움)"} |`);
console.log(`조건이 들어간 수 ${rows.filter(r => r.founder).length}/20 · 답을 받은 수 ${rows.filter(r => r.guess).length}/20`);
console.log("조건 예:", JSON.stringify(rows[0].founder));
