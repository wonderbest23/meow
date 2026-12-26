import type { CoachState } from "./coach";
import type { ServerPlan } from "./plan-server-store";
import { INTAKE_KEY, type IntakeState } from "./intake-types";
import { guessedAnswer, intakeQuestions, replaceGuess } from "./intake-core";
import { CAPACITY_PEOPLE } from "./intake-options";
import { intakeCashflow } from "./plan-cashflow";
import { costStepDown, fitsBudget, smallestCost } from "./plan-money";

/*
 * 우리가 짐작한 월 고정비를 손님이 말한 예산에 맞춘다(2026-12-26).
 *
 * 왜: 질문 네 개만 답한 반찬가게 손님(예산 2,000만 원)에게 AI 가 월 고정비를 350만 원으로 짐작해 넣고, 그 짐작 때문에 계획서가
 *     '준비 예산이 모두 6,000만 원은 있어야 합니다'로 끝났다. 손님이 말한 적 없는 값으로 손님을 돌려보낸 것이다. 예산 2,000만 원까지는 업종 대부분이 그랬다.
 * 무엇을: 짐작이 예산에서 되면 그대로 둔다. 안 되면 되는 값 가운데 가장 큰 것으로 줄인다(짐작보다 올리지 않는다). 처음 짐작을 남겨 두어 예산을 다시 답하면 거기서 다시 센다.
 *     줄였으면 사람을 쓰는 짐작도 '대표자 혼자'로 — 월 고정비에는 사람 값이 들어 있어, 줄인 값으로 직원까지 둘 수 있다고 하면 거짓이 된다.
 * 하지 않는 것: 손님이 답한 월 고정비 · 이미 글을 쓴 계획서 · 영업 중인 사업은 건드리지 않는다. 되는지 보는 선은 계획서의 결론(plan-money.ts planVerdict)과 같은 함수다.
 * 규칙 시험: scripts/rule-guess-fits-budget.test.ts
 */
/** 사람 값이 나가는 운영 방식 — 혼자 · 동업자나 가족은 아니다 */
const HIRED = CAPACITY_PEOPLE.slice(2);
export function fitGuessedCost(plan: Pick<ServerPlan, "planType" | "answers" | "sections">, coach: CoachState, intake: IntakeState): boolean {
  if (intake.mode === "operating" || intake.running || Object.keys(plan.sections).length) return false;
  const questions = intakeQuestions(intake, coach), cost = questions.find(question => question.fieldKey === "cost"), answer = cost && intake.answers[cost.id];
  if (!cost || !answer || !guessedAnswer(answer) || typeof answer.value !== "number") return false;
  const guess = typeof answer.fittedFrom === "number" ? answer.fittedFrom : answer.value;
  const cash = guess > 0 ? intakeCashflow({ planType: plan.planType, answers: { ...plan.answers, [INTAKE_KEY]: { state: intake } } }, coach) : null;
  if (!cash) return false;
  const least = Math.min(guess, smallestCost(cash.flow)), works = (value: number) => { const flow = cash.rebuild({ monthlyFixedCost: value }); return !!flow && fitsBudget(flow); };
  let value = guess;
  while (value > least && !works(value)) value = Math.max(least, costStepDown(value));
  const changed = replaceGuess(coach, intake, cost, value);
  const people = questions.find(question => question.fieldKey === "capacity"), now = people && intake.answers[people.id];
  if (!people || !now || !guessedAnswer(now)) return changed;
  const first = String(now.fittedFrom ?? now.value), hired = value < guess ? HIRED.find(text => first.startsWith(text)) : undefined;
  return replaceGuess(coach, intake, people, hired ? first.replace(hired, CAPACITY_PEOPLE[0]) : first) || changed;
}
