import type { CoachState } from "./coach";
import type { ServerPlan } from "./plan-server-store";
import { INTAKE_KEY, type IntakeState } from "./intake-types";
import { guessedAnswer, intakeQuestions, replaceGuess } from "./intake-core";
import { intakeCashflow, paysPeople, sizeForBudget, teamAt } from "./plan-cashflow";

/*
 * 우리가 짐작한 월 고정비를 손님이 말한 예산에 맞춘다(2026-12-26).
 *
 * 왜: 질문 네 개만 답한 반찬가게 손님(예산 2,000만 원)에게 AI 가 월 고정비를 350만 원으로 짐작해 넣고, 그 짐작 때문에 계획서가
 *     '준비 예산이 모두 6,000만 원은 있어야 합니다'로 끝났다. 손님이 말한 적 없는 값으로 손님을 돌려보낸 것이다.
 * 무엇을: 짐작이 예산에서 되면 그대로 둔다. 예산 때문에 안 되면 되는 값 가운데 가장 큰 것으로 줄인다. 처음 짐작을 남겨 두어 사업 정보가 바뀌면 거기서 다시 센다.
 *     줄였으면 사람을 쓰는 짐작도 '대표자 혼자'로, 할 수 있는 양도 같은 만큼 줄인다 — 월 고정비에는 사람 값이 들어 있어, 줄인 값으로 직원까지 두고 같은 양을 판다고 하면 거짓이 된다.
 * 하지 않는 것: 직원을 쓴다고 손님이 말했으면 줄이지 않는다. 처음 짐작의 절반 아래로 줄이지 않는다. 절반으로도 안 되거나 가격 · 양 때문에 안 되면 짐작을 그대로 두고 결론이 까닭과 필요한 돈을 말한다 —
 *     예산 300만 원 펜션도 월 고정비만 작게 적으면 '해 볼 만합니다'가 됐다(독립 대조). 손님이 답한 월 고정비 · 예산을 답하지 않은 사업 · 이미 글을 쓴 계획서 · 영업 중인 사업은 건드리지 않는다.
 * 규칙 시험: scripts/rule-guess-fits-budget.test.ts
 */
export function fitGuessedCost(plan: Pick<ServerPlan, "planType" | "answers" | "sections">, coach: CoachState, intake: IntakeState): boolean {
  const questions = intakeQuestions(intake, coach), find = (key: string) => { const question = questions.find(item => item.fieldKey === key); return question && guessedAnswer(intake.answers[question.id]) ? question : undefined; };
  const cost = find("cost"), people = find("capacity"), both = [cost, people].filter(question => question != null);
  const first = (question: (typeof both)[number]) => intake.answers[question.id].fittedFrom ?? intake.answers[question.id].value;
  const seen = () => JSON.stringify(both.map(question => { const { value, fittedFrom, forCost } = intake.answers[question.id]; return [value, fittedFrom, forCost]; })), before = seen();
  const guess = cost ? first(cost) : null, team = people ? String(first(people)) : "";
  const restore = () => { for (const question of both) replaceGuess(coach, intake, question, first(question)); };
  if (intake.mode === "operating" || intake.running || Object.keys(plan.sections).length) return false;
  restore();
  const valueOf = (key: string) => { const question = questions.find(item => item.fieldKey === key); return question ? intake.answers[question.id]?.value : undefined; };
  if (!cost || typeof guess !== "number") {
    // 손님이 월 고정비를 말했으면 예산에 맞춰 줄이지 않는다. 짐작한 사람과 양은 그 돈에 맞춘다 — 우리가 맞춘 200만 원을 그대로 확인했더니 뺐던 직원이 되살아났다(독립 대조 3차)
    const said = valueOf("cost"), base = people && intake.answers[people.id].forCost;
    if (people && base && typeof said === "number") replaceGuess(coach, intake, people, teamAt(team, said / base));
    return seen() !== before;
  }
  if (people) intake.answers[people.id] = { ...intake.answers[people.id], forCost: guess };
  // 사람을 쓴다고 손님이 말했으면 줄이지 않는다 — 월 고정비를 사람 값도 안 되게 적어 놓고 된다고 하게 된다
  const stated = people ? null : valueOf("capacity");
  if (typeof stated === "string" && paysPeople(stated)) return seen() !== before;
  const cash = intakeCashflow({ planType: plan.planType, answers: { ...plan.answers, [INTAKE_KEY]: { state: intake } } }, coach);
  if (cash) {
    const size = sizeForBudget(guess, people ? team : null, cash.withTeam);
    replaceGuess(coach, intake, cost, size.cost);
    if (people && size.team != null) replaceGuess(coach, intake, people, size.team);
  }
  return seen() !== before;
}

/** 저장하기 전에 — 이 표시가 없던 때 만든 계획서도, 손님이 월 고정비를 말하는 순간 짐작한 사람과 양이 어느 월 고정비에 딸린 것이었는지 알 수 있게 적어 둔다 */
export function tieTeamToCost(coach: CoachState, intake: IntakeState): void {
  const answer = (key: string) => { const id = intakeQuestions(intake, coach).find(item => item.fieldKey === key)?.id; return id && guessedAnswer(intake.answers[id]) ? { id, ...intake.answers[id] } : null; };
  const cost = answer("cost"), people = answer("capacity"), guess = cost?.fittedFrom ?? cost?.value;
  if (people && people.forCost == null && typeof guess === "number") intake.answers[people.id] = { ...intake.answers[people.id], forCost: guess };
}
