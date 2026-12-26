import type { CoachState } from "./coach";
import type { ServerPlan } from "./plan-server-store";
import { INTAKE_KEY, type IntakeState } from "./intake-types";
import { guessedAnswer, intakeQuestions, replaceGuess } from "./intake-core";
import { CAPACITY_PEOPLE } from "./intake-options";
import { intakeCashflow } from "./plan-cashflow";
import { fitsBudget, sizeThatFits } from "./plan-money";

/*
 * 우리가 짐작한 월 고정비를 손님이 말한 예산에 맞춘다(2026-12-26).
 *
 * 왜: 질문 네 개만 답한 반찬가게 손님(예산 2,000만 원)에게 AI 가 월 고정비를 350만 원으로 짐작해 넣고, 그 짐작 때문에 계획서가
 *     '준비 예산이 모두 6,000만 원은 있어야 합니다'로 끝났다. 손님이 말한 적 없는 값으로 손님을 돌려보낸 것이다.
 * 무엇을: 짐작이 예산에서 되면 그대로 둔다. 예산 때문에 안 되면 되는 값 가운데 가장 큰 것으로 줄인다. 처음 짐작을 남겨 두어 사업 정보가 바뀌면 거기서 다시 센다.
 *     줄였으면 사람을 쓰는 짐작도 '대표자 혼자'로, 할 수 있는 양도 같은 만큼 줄인다 — 월 고정비에는 사람 값이 들어 있어, 줄인 값으로 직원까지 두고 같은 양을 판다고 하면 거짓이 된다.
 * 하지 않는 것: 처음 짐작의 절반 아래로 줄이지 않는다. 절반으로도 안 되거나 가격 · 양 때문에 안 되면 짐작을 그대로 두고 결론이 까닭과 필요한 돈을 말한다 —
 *     예산 300만 원 펜션도 월 고정비만 작게 적으면 '해 볼 만합니다'가 됐다(독립 대조). 손님이 답한 월 고정비 · 예산을 답하지 않은 사업 · 이미 글을 쓴 계획서 · 영업 중인 사업은 건드리지 않는다.
 * 규칙 시험: scripts/rule-guess-fits-budget.test.ts
 */
/** 사람 값이 나가는 운영 방식 — 혼자 · 동업자나 가족은 아니다 */
const HIRED = CAPACITY_PEOPLE.slice(2);
export function fitGuessedCost(plan: Pick<ServerPlan, "planType" | "answers" | "sections">, coach: CoachState, intake: IntakeState): boolean {
  if (intake.mode === "operating" || intake.running || Object.keys(plan.sections).length) return false;
  const questions = intakeQuestions(intake, coach), at = (key: string) => questions.find(question => question.fieldKey === key), cost = at("cost"), people = at("capacity");
  if (!cost || !guessedAnswer(intake.answers[cost.id]) || typeof intake.answers[cost.id].value !== "number") return false;
  const spare = people && guessedAnswer(intake.answers[people.id]) ? people : undefined, seen = () => JSON.stringify([cost, spare].map(question => question && [intake.answers[question.id].value, intake.answers[question.id].fittedFrom]));
  const before = seen(), first = (question: typeof cost) => intake.answers[question.id].fittedFrom ?? intake.answers[question.id].value;
  const guess = first(cost) as number, team = spare ? String(first(spare)) : "";
  const restore = () => { replaceGuess(coach, intake, cost, guess); if (spare) replaceGuess(coach, intake, spare, team); };
  const cash = () => intakeCashflow({ planType: plan.planType, answers: { ...plan.answers, [INTAKE_KEY]: { state: intake } } }, coach);
  restore();
  const full = cash(), size = full && sizeThatFits(guess, full.rebuild);
  if (size && size.monthlyFixedCost < guess) {
    replaceGuess(coach, intake, cost, size.monthlyFixedCost);
    const hired = HIRED.find(text => team.startsWith(text));
    if (spare && hired) replaceGuess(coach, intake, spare, `${CAPACITY_PEOPLE[0]}${team.slice(hired.length).replace(/\d[\d,]*/, count => String(Math.max(1, Math.floor(Number(count.replace(/,/g, "")) * size.monthlyFixedCost / guess))))}`);
    const small = cash();
    if (!small || !fitsBudget(small.flow)) restore();
  }
  return seen() !== before;
}
