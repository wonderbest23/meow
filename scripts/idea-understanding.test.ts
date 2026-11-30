import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { cleanGuess, cleanUnderstood, FALLBACK_BUSINESSES, fallbackBusiness, GUESS_RULES, guessedAnswers, understandIdea, understoodAnswers } from "../lib/plan-builder/idea-understanding";
import { UNDERSTAND_AI_MIN_MS, UNDERSTAND_SAVE_BY_MS, UNDERSTAND_WAIT_MS, understandAiBudget, understandSaveOnTime, understandStillUseful } from "../lib/plan-builder/intake-timing";
import type { IntakeQuestion } from "../lib/plan-builder/intake-questions";
import { capacityDaysDisplay, coachFieldDisplay } from "../lib/plan-builder/coach-presentation";

const text = "출장 세차 해보려고요. 혼자 하고 차 한 대에 4만원, 하루에 다섯 대, 평일만 할 거예요. 모아둔 돈은 3천만원";
// 원문에 없는 값 · 근거 없는 사람 수는 버린다
const cleaned = cleanUnderstood({ price: "4만원", budget: "3천만원", channel: "인스타그램", offer: null, staff: "solo", staffQuote: "혼자 하고", days: "weekdays", daysQuote: "평일만", countPeriod: "하루", countNumber: 5, countUnit: "대", countQuote: "하루에 다섯 대" }, text);
assert.deepEqual(cleaned, { price: "4만원", budget: "3천만원", staff: "solo", days: "weekdays", count: { period: "하루", number: 5, unit: "대" } });
assert.deepEqual(cleanUnderstood({ staff: "team", staffQuote: "직원 두 명" }, text), {}, "근거 구절이 원문에 없으면 버린다");
assert.deepEqual(cleanUnderstood(null, text), {});

const q = (id: string, fieldKey: string | undefined, kind: IntakeQuestion["kind"] = "text") => ({ id, label: id, prompt: id, kind, fieldKey } as IntakeQuestion);
const questions = [q("price", "price", "number"), q("structure.cost", "cost", "number"), q("budget", undefined, "number"), q("channel", "channel", "multi"), q("capacity", "capacity", "single")];
assert.deepEqual(understoodAnswers(cleaned, questions, "직원·아르바이트 1~2명 / 하루 7대"), [
  { questionId: "price", value: 40_000 }, { questionId: "budget", value: 30_000_000 },
  // 평일만: 하루 5대 → 일주일 25대(월 26일로 곱해지지 않게), 혼자라고 했으니 기준값의 '직원'을 바꾼다
  { questionId: "capacity", value: "대표자 혼자 · 평일만 / 일주일 25대", quote: "대표자 혼자 · 평일만 / 일주일 25대" },
]);
assert.deepEqual(understoodAnswers({ staff: "solo" }, questions, "직원·아르바이트 1~2명 / 하루 50건"), [{ questionId: "capacity", value: "대표자 혼자 / 하루 50건", quote: "대표자 혼자" }], "사람만 말했으면 양은 지금 값을 둔다(보이는 말에는 사람만)");
assert.deepEqual(understoodAnswers({ days: "weekends" }, questions, "대표자 혼자 / 하루 80건"), [{ questionId: "capacity", value: "대표자 혼자 · 주말만 / 일주일 160건", quote: "대표자 혼자 · 주말만" }]);
assert.deepEqual(understoodAnswers({ channel: "스마트스토어", monthlyCost: "150만원" }, questions), [{ questionId: "structure.cost", value: 1_500_000 }, { questionId: "channel", value: ["스마트스토어"] }]);
assert.deepEqual(understoodAnswers({ offer: "네일샵" }, [...questions, q("offer", "offer")]), [], "가게 이름은 상품으로 옮기지 않는다");
assert.deepEqual(understoodAnswers({ offer: "작은 카페" }, [...questions, q("offer", "offer")]), []);
// 상품 · 서비스 구절과 손님의 문제는 적은 말 그대로 옮긴다(2026-11-14 — 첨부를 빼면서 붙여 넣은 글이 같은 일을 하게)
assert.deepEqual(understoodAnswers({ offer: "국 하나를 포함한 반찬 4가지 한 묶음", problem: "반찬을 만들 시간이 없다" }, [...questions, q("offer", "offer"), q("problem", "problem", "multi")]),
  [{ questionId: "offer", value: "국 하나를 포함한 반찬 4가지 한 묶음" }, { questionId: "problem", value: ["반찬을 만들 시간이 없다"] }]);
assert.equal(cleanUnderstood({ problem: "원문에 없는 문제" }, "반찬을 만들 시간이 없다").problem, undefined);
// 값이 둘 이상이면 그 구절을 파는 것에 덧붙인다(2026-11-14). 값이 하나뿐인 구절 · 원문에 없는 구절은 붙이지 않는다
const offerQ = [...questions, q("offer", "offer")], twoPrices = "쿠키는 한 봉지 6천원, 구움과자 세트는 2만원";
assert.deepEqual(understoodAnswers({ offer: "수제 쿠키와 구움과자 세트", prices: twoPrices }, offerQ), [{ questionId: "offer", value: `수제 쿠키와 구움과자 세트 (${twoPrices})` }]);
assert.deepEqual(understoodAnswers({ offer: "네일샵", prices: twoPrices }, offerQ), [{ questionId: "offer", value: twoPrices }], "파는 것이 없으면 값 구절이 파는 것이 된다");
assert.deepEqual(understoodAnswers({ offer: "쿠키", prices: twoPrices }, offerQ), [{ questionId: "offer", value: twoPrices }], "겹치면 한 번만");
assert.deepEqual(understoodAnswers({ offer: "수제 쿠키", prices: "한 봉지 6천원" }, offerQ), [{ questionId: "offer", value: "수제 쿠키" }]);
assert.equal(cleanUnderstood({ prices: "쿠키 6천원, 케이크 3만원" }, "쿠키는 6천원에 팔아요").prices, undefined);
assert.deepEqual(understoodAnswers({}, questions, "대표자 혼자 / 하루 50건"), []);
// 짐작(guess, 2026-11-17): 적히지 않은 칸을 이 사업에 맞게 — 코드는 형식 · 범위 · '한 번 비용 < 값'만 본다
assert.deepEqual(cleanGuess({ guessCustomer: "고양이를 좋아하는 20~30대", guessProblem: "", guessOffer: "길고양이 사진 엽서 1장", guessChannel: "인스타그램", guessPrice: 2500, guessUnitCost: 400, guessMonthlyCost: 50000 }),
  { customer: "고양이를 좋아하는 20~30대", offer: "길고양이 사진 엽서 1장", channel: "인스타그램", price: 2500, unitCost: 400, monthlyCost: 50000 });
assert.equal(cleanGuess({ guessPrice: 3000, guessUnitCost: 10000 }).unitCost, undefined, "값보다 큰 한 번 비용은 버린다(팔수록 손해인 초안)");
assert.deepEqual(cleanGuess({ guessPrice: 50, guessCustomer: "고양이\n좋아하는 사람", guessOffer: "가".repeat(61) }), {}, "100원 미만 값 · 여러 줄 · 너무 긴 글은 버린다");
assert.deepEqual(cleanGuess({ guessPrice: 0, guessCustomer: "" }), {}, "빈 짐작은 넣지 않는다");
assert.equal(cleanUnderstood({ guessPrice: 2500 } as never, "엽서").guess, undefined, "'말한 것' 읽기는 짐작을 받지 않는다(따로 부른다)");
const guessQ = [q("customer", "customer", "multi"), q("offer", "offer"), q("price", "price", "number"), q("structure.unitCost", "unitCost", "number"), q("structure.cost", "cost", "number"), q("channel", "channel", "multi")];
assert.deepEqual(guessedAnswers({ customer: "고양이를 좋아하는 20~30대", offer: "엽서 1장", price: 2500, unitCost: 400, monthlyCost: 50000, channel: "인스타그램" }, guessQ, new Set(["price"])), [
  { questionId: "customer", value: ["고양이를 좋아하는 20~30대"] }, { questionId: "offer", value: "엽서 1장" }, { questionId: "channel", value: ["인스타그램"] },
  { questionId: "structure.unitCost", value: 400 }, { questionId: "structure.cost", value: 50000 },
], "말한 칸(가격)은 빼고, 여러 개 고르는 질문은 목록으로");
assert.deepEqual(guessedAnswers(undefined, guessQ), []);
// 사업이 아닌 말(2026-11-19): '사업 설명이 아니다'라고 판단했을 때만 잡은 사업 한 줄을 받는다 — 멀쩡한 사업 문장을 AI가 고쳐 쓰지 않게
assert.equal(cleanGuess({ guessShaped: true, guessBusiness: "집사를 위한 고양이 수제 간식 온라인 판매" }).business, "집사를 위한 고양이 수제 간식 온라인 판매");
assert.equal(cleanGuess({ guessShaped: false, guessBusiness: "집사를 위한 고양이 수제 간식 온라인 판매" }).business, undefined, "사업 설명이면 글을 바꾸지 않는다");
assert.equal(cleanGuess({ guessBusiness: "고양이 간식 판매" }).business, undefined, "판단이 없으면 받지 않는다");
// 실마리가 전혀 없는 말의 시작 사업 — 같은 글이면 늘 같고, 글이 다르면 여러 사업으로 나뉜다(한 사업으로 쏠리지 않게). 형식 검사를 통과하는 한 줄이어야 한다
assert.equal(fallbackBusiness("ㅋㅋㅋㅋ"), fallbackBusiness(" ㅋㅋㅋㅋ "));
assert.ok(new Set(["ㅋㅋㅋㅋ", "asdf", "안녕하세요", "아무거나 해줘", "심심해", "뭐하지", "돈 많이 벌고 싶다", "월 500 벌고 싶음", "로또 당첨되고 싶다", "퇴사하고 싶다"].map(fallbackBusiness)).size >= 4, "열 문장이 네 가지 넘는 사업으로 나뉜다");
for (const line of FALLBACK_BUSINESSES) assert.equal(cleanGuess({ guessShaped: true, guessBusiness: line }).business, line);
assert.ok(!FALLBACK_BUSINESSES.some(line => /반찬|도시락|간식|음식|요리|베이킹|카페/.test(line)), "먹는 것을 만들어 파는 일은 기본값에 두지 않는다(영업 신고 · 시설)");
assert.match(GUESS_RULES, /입력의 fallback 에 적힌 사업을 그대로 guessBusiness 에 적습니다/);
assert.equal(cleanGuess({ guessShaped: true, guessBusiness: "" }).business, undefined);
assert.equal(cleanGuess({ guessShaped: true, guessBusiness: "가".repeat(61) }).business, undefined, "너무 긴 줄은 버린다");
assert.equal(cleanGuess({ guessShaped: true, guessBusiness: "고양이 간식\n판매" }).business, undefined, "여러 줄은 버린다");
assert.deepEqual(guessedAnswers({ business: "고양이 수제 간식 온라인 판매", sector: "retail_commerce", offer: "간식 1봉지" }, guessQ)[0], { questionId: "__business", value: "고양이 수제 간식 온라인 판매" }, "잡은 사업은 맨 앞에(다른 짐작이 모두 이 사업에 맞춘 값)");
// 업종 짐작(2026-11-18): 보기 값일 때만 받고 '기타'는 버린다. 답으로 옮길 때는 맨 앞에(업종이 바뀌면 다른 칸의 질문이 바뀐다), 이미 말한 업종이면 건너뛴다
// 월 비용을 단위 없이 말하면 만원(2026-11-18): '월세 350' → 3,500,000원. 단위가 있으면 적힌 대로
{
  const costQ = [{ id: "cost", fieldKey: "cost", label: "월 고정비", prompt: "", kind: "number", unit: "원" }] as never;
  const cost = (text: string) => String(understoodAnswers({ monthlyCost: text }, costQ)[0]?.value);
  assert.match(cost("350"), /^3500000/);
  assert.match(cost("월세 350 정도"), /^3500000/);
  assert.match(cost("150만원"), /^1500000/);
  assert.match(cost("월세 80만원"), /^800000/);
}
assert.equal(cleanGuess({ guessSector: "local_service" }).sector, "local_service");
// 이미 운영 중(2026-11-18): true 일 때만 표시하고, 답 목록에는 신호(__running)로 넣는다
assert.equal(cleanGuess({ guessRunning: true }).running, true);
assert.equal(cleanGuess({ guessRunning: false }).running, undefined);
assert.equal(cleanGuess({ guessRunning: "yes" }).running, undefined);
assert.ok(guessedAnswers({ running: true }, guessQ).some(item => item.questionId === "__running"));
assert.ok(!guessedAnswers({ price: 1000 }, guessQ).some(item => item.questionId === "__running"));
// 운영 범위 짐작(2026-11-18): 기간 · 수 · 세는 말. 수가 0이거나 기간이 보기 밖이면 버리고, 세는 말이 이상하면 '건'. 답으로 옮길 때 '누가'는 지금 값을 둔다
assert.deepEqual(cleanGuess({ guessCountPeriod: "일주일", guessCountNumber: 10, guessCountUnit: "명" }).count, { period: "일주일", number: 10, unit: "명" });
assert.equal(cleanGuess({ guessCountPeriod: "일주일", guessCountNumber: 0, guessCountUnit: "명" }).count, undefined);
assert.equal(cleanGuess({ guessCountPeriod: "매일", guessCountNumber: 5, guessCountUnit: "명" }).count, undefined);
assert.equal(cleanGuess({ guessCountPeriod: "한 달", guessCountNumber: 5, guessCountUnit: "pieces!" }).count?.unit, "건");
{
  const capQ = [...guessQ, { id: "capacity", fieldKey: "capacity", label: "운영 범위", prompt: "", kind: "text" }] as never;
  assert.deepEqual(guessedAnswers({ count: { period: "일주일", number: 10, unit: "명" } }, capQ, new Set(), "대표자 혼자 · 주말만 / 하루 10명").find(item => item.questionId === "capacity"), { questionId: "capacity", value: "대표자 혼자 · 주말만 / 일주일 10명" });
  assert.equal(guessedAnswers({ count: { period: "일주일", number: 10, unit: "명" } }, capQ).find(item => item.questionId === "capacity")?.value, "대표자 혼자 / 일주일 10명");
  assert.ok(!guessedAnswers({ count: { period: "일주일", number: 10, unit: "명" } }, capQ, new Set(["capacity"])).some(item => item.questionId === "capacity"), "말한 운영 범위는 짐작이 덮지 않는다");
}
assert.equal(cleanGuess({ guessSector: "general" }).sector, undefined);
assert.equal(cleanGuess({ guessSector: "필라테스" }).sector, undefined);
assert.deepEqual(guessedAnswers({ sector: "local_service", price: 2500 }, guessQ)[0], { questionId: "industry", value: "local_service" });
assert.ok(!guessedAnswers({ sector: "local_service" }, guessQ, new Set(["industry"])).some(item => item.questionId === "industry"));
const source = readFileSync(new URL("../lib/plan-builder/idea-understanding.ts", import.meta.url), "utf8");
assert.ok(source.includes("guessPrice") && source.includes("이 글에 적힌 바로 그 사업에 맞추세요"), "짐작 칸과 '업종 고정값이 아니라 이 사업' 규칙이 프롬프트에 있다");

// 보일 때는 사용자가 적은 말에 가깝게 — 저장값(일주일 N)은 계산용
assert.equal(capacityDaysDisplay("대표자 혼자 · 평일만 / 일주일 400건"), "대표자 혼자 / 하루 80건 · 평일만");
assert.equal(capacityDaysDisplay("대표자 혼자 · 주말만 / 일주일 160건"), "대표자 혼자 / 하루 80건 · 주말만");
assert.equal(capacityDaysDisplay("대표자 혼자 · 평일만 / 일주일 7건"), "대표자 혼자 · 평일만 / 일주일 7건", "나누어떨어지지 않으면 그대로");
assert.equal(capacityDaysDisplay("대표자 혼자 / 하루 50건"), "대표자 혼자 / 하루 50건");
assert.equal(coachFieldDisplay("2800000원"), "2,800,000원");
console.log("idea understanding: passed");
// 판매 경로를 두 개 말하면 둘 다 담는다(같은 것을 두 번 읽으면 한 번만)
assert.deepEqual(understoodAnswers({ channel: "스마트스토어", channel2: "인스타" }, questions), [{ questionId: "channel", value: ["스마트스토어", "인스타"] }]);
assert.deepEqual(understoodAnswers({ channel: "인스타", channel2: "인스타" }, questions), [{ questionId: "channel", value: ["인스타"] }]);
assert.equal(cleanUnderstood({ channel: "스마트스토어", channel2: "당근" }, "스마트스토어랑 인스타에서 팔아요").channel2, undefined, "원문에 없는 두 번째 경로는 버린다");
assert.deepEqual(understoodAnswers({ channel: "인스타", channel2: "플리마켓", channel3: "아이디어스" }, questions), [{ questionId: "channel", value: ["인스타", "플리마켓", "아이디어스"] }]);
// ux-firstmsg(2026-11-16): AI가 읽은 예산이 단위 없는 작은 수('300')면 300원이 아니라 300만원
assert.deepEqual(understoodAnswers({ budget: "300" }, questions), [{ questionId: "budget", value: 3_000_000 }]);
assert.deepEqual(understoodAnswers({ budget: "3천만원" }, questions), [{ questionId: "budget", value: 30_000_000 }]);

// 읽기 시간은 요청을 받은 때부터 잰다(2026-11-17 운영, 로그인 안 한 손님) — 화면은 정해진 시간(UNDERSTAND_WAIT_MS)에 요청을 끊고 질문을 보이지만 서버는 멈추지 않는다.
// 예전엔 AI 시간(7초)만 재서, AI 앞의 일(손님 AI 한도 세기 등)이 1초 넘게 걸리면 화면이 끊은 뒤에 저장해 판(revision)이 화면 몰래 올랐다.
{
  assert.ok(UNDERSTAND_SAVE_BY_MS + 1_000 <= UNDERSTAND_WAIT_MS, "저장 시한은 화면이 기다리는 시간보다 넉넉히(저장 · 응답 몫) 앞선다");
  assert.equal(understandAiBudget(0, 0), UNDERSTAND_SAVE_BY_MS);
  // AI 시간은 요청을 받은 때부터 잰 남은 시간으로 준다 — AI 앞의 일이 길어져도 저장은 시한 안에 끝난다
  const beforeAi = 1_200;
  // 2026-11-19 운영: AI 앞의 일이 3.9초 걸린 요청 — 예전 시한(6.5초)에서는 AI에 2.6초만 남아 읽기가 통째로 빠졌다. 이제는 AI가 6초 넘게 받는다
  assert.ok(understandAiBudget(0, 3_900) >= 6_000, "AI 앞의 일이 3.9초 걸려도 AI가 읽을 시간이 남는다");
  assert.ok(understandAiBudget(0, 3_500) >= 7_000, "AI 앞의 일이 3.5초까지는 AI가 제 시간(7초)을 다 받는다");
  const budget = understandAiBudget(0, beforeAi);
  assert.equal(budget, UNDERSTAND_SAVE_BY_MS - beforeAi, "AI 앞에 쓴 시간만큼 AI 시간이 준다");
  assert.ok(beforeAi + budget <= UNDERSTAND_SAVE_BY_MS);
  assert.equal(understandAiBudget(0, UNDERSTAND_SAVE_BY_MS - UNDERSTAND_AI_MIN_MS), UNDERSTAND_AI_MIN_MS);
  assert.equal(understandAiBudget(0, UNDERSTAND_SAVE_BY_MS - UNDERSTAND_AI_MIN_MS + 1), 0, "남은 시간이 모자라면 AI를 부르지 않는다(손님 한도도 쓰지 않는다)");
  // 늦게 도착한 읽기(가짜 AI 지연)는 저장하지 않는다 — 시한 안이면 저장
  assert.equal(understandSaveOnTime(0, beforeAi + 4_000), true);
  assert.equal(understandSaveOnTime(0, UNDERSTAND_SAVE_BY_MS), true);
  // 화면을 다시 열어도 대화가 진행됐으면 읽기를 다시 하지 않는다(2026-11-18 운영: 준비 자금 · 주당 시간까지 답한 뒤 다시 열자 AI가 또 돌아 409)
  const start = { business: { messageId: "m1" }, industry: { messageId: "m1:estimate" }, price: { messageId: "m1:estimate" }, channel: { messageId: "m1:guess:estimate" } };
  assert.equal(understandStillUseful(start, false), true, "사업 문장과 기준값만 있으면 읽는다");
  assert.equal(understandStillUseful({ ...start, industry: { messageId: "m2" } }, false), true, "업종을 직접 골라도 읽는다");
  assert.equal(understandStillUseful({ ...start, budget: { messageId: "m3" } }, false), false, "다음 질문에 답했으면 읽지 않는다");
  assert.equal(understandStillUseful({ ...start, hoursPerWeek: { messageId: "m4:read" } }, false), false, "적은 글을 읽어 넣은 답이 있어도 읽지 않는다");
  assert.equal(understandStillUseful({ ...start, price: { messageId: "m5:said" } }, false), true, "읽기가 넣은 값은 손님 답이 아니다");
  assert.equal(understandStillUseful(start, true), false, "사업 방향이 나왔으면 읽지 않는다");
  assert.equal(understandSaveOnTime(0, UNDERSTAND_SAVE_BY_MS + 1), false, "시한을 넘긴 결과는 버린다");
  assert.equal(understandSaveOnTime(0, UNDERSTAND_WAIT_MS), false, "화면이 끊었을 시각의 결과는 버린다");
  assert.equal(understandSaveOnTime(0, UNDERSTAND_WAIT_MS + 17_000), false);

  // 경로 배선 — 받은 때부터 재고, 한도 세기 전에 남은 시간을 보고, 다시 읽은 상태가 이미 읽었으면 · 늦었으면 저장하지 않는다
  const route = readFileSync(new URL("../app/api/plan/chat/understand/route.ts", import.meta.url), "utf8");
  assert.match(route, /export async function POST\(request: Request\) \{\n  const startedAt = Date\.now\(\);\n/, "요청을 받자마자 시각을 잰다");
  assert.match(route, /if \(!understandAiBudget\(startedAt, Date\.now\(\)\)\) return nothing\(\);\n.*\n  if \(!\(await chargeGuestAi\(identity, GUEST_AI_UNITS\.assist, "understand"\)\)\) return nothing\(\);\n  const result = await understandIdea\(config, business, request\.signal, understandAiBudget\(startedAt, Date\.now\(\)\)\);/);
  // 2026-11-30: 손님이 읽는 동안 답했어도 읽기를 버리지 않는다(화면이 기다리지 않는다) — 답한 칸 · 지금 보이는 질문은 저장 쪽이 지킨다(business-intake-service 시험)
  assert.match(route, /if \(!now \|\| now\.intake\.understood \|\| now\.coach\.design \|\| Object\.keys\(now\.plan\.sections\)\.length\) return nothing\(\);/, "다른 요청이 먼저 저장했으면 판을 또 올리지 않는다");
  assert.match(route, /Object\.keys\(first\.plan\.sections\)\.length \|\| !understandStillUseful\(first\.intake\.answers, !!first\.coach\.design\)\) return nothing\(\);/, "대화가 진행된 뒤 다시 연 화면에서는 AI를 부르지 않는다");
  assert.match(route, /const late = !understandSaveOnTime\(startedAt, Date\.now\(\)\);[\s\S]*if \(result\.failure \|\| late\) return nothing\(\);\n  try \{\n    await saveIntakeCommand\(/, "늦은 읽기는 저장 앞에서 버린다");
}

void (async () => {
  // 남은 시간이 모자라면 AI(네트워크)를 아예 부르지 않고 시간 초과로 끝난다
  const original = globalThis.fetch;
  let called = 0;
  globalThis.fetch = (async () => { called++; throw new Error("AI must not be called"); }) as typeof fetch;
  try {
    const short = await understandIdea({ provider: "anthropic", apiKey: "fixture-not-a-key", model: "fixture" }, text, undefined, UNDERSTAND_AI_MIN_MS - 1);
    assert.deepEqual(short, { understood: {}, model: "fixture", totalMs: 0, failure: "timeout" });
    const none = await understandIdea({ provider: "anthropic", apiKey: "fixture-not-a-key", model: "fixture" }, text, undefined, 0);
    assert.equal(none.failure, "timeout");
    assert.equal(called, 0, "AI를 부르지 않는다");
  } finally { globalThis.fetch = original; }
  console.log("idea understanding timing: passed");
})().catch(error => { console.error(error); process.exitCode = 1; });
