import assert from "node:assert/strict";
import { getIntakeQuestion } from "../lib/plan-builder/intake-questions";
import { routeComposerInput } from "../app/plan/chat/intake-ui/model";
import type { IntakeSnapshot } from "../lib/plan-builder/intake-types";

/*
 * 보기 질문에 적은 문장 속 보기 낱말로 답을 고른다(AI 0회). 2026-11-30 운영: '플랫폼창업'을 적었더니 메모로만 남고 같은 질문을 다시 물었다.
 */
const snap = { candidateIdeas: [], intake: { answers: {}, mode: "exploring" }, structure: null } as unknown as IntakeSnapshot;
const interest = getIntakeQuestion("exploring", "general", "interest")!;
const labels = (value: unknown) => [value].flat().map(item => interest.options!.find(option => option.value === item)?.label);
const pick = (text: string) => { const route = routeComposerInput(snap, interest, text); return route.kind === "answer" ? { labels: labels(route.value), said: !!route.said } : null; };

const cases: Array<[string, string[] | null]> = [
  ["플랫폼창업", ["소프트웨어 · 플랫폼"]],
  ["카페 하고 싶어요", ["카페 · 음식점"]],
  ["교육 쪽", ["교육 · 코칭"]],
  ["온라인 판매랑 콘텐츠", ["유통 · 온라인 판매", "콘텐츠 · 미디어"]],
  ["숙박업", ["공간 · 숙박"]],
  ["배송 대행", ["물류 · 배송"]],
  ["유튜브 같은 미디어", ["콘텐츠 · 미디어"]],
  ["제품 만들어 팔기", ["제조 · 제품"]],
  ["기업 서비스요", ["기업 서비스"]],
  ["공간 대여", ["공간 · 숙박"]],
  ["물류 회사", ["물류 · 배송"]],
  // 고르지 않는다는 말 · 보기 낱말이 없는 말은 읽지 않는다(다시 묻는 흐름)
  ["음식점 말고 교육", null],
  ["카페는 싫어요", null],
  ["돈 많이 버는 거", null],
  ["앱 만들고 싶어요", null],
];
for (const [text, want] of cases) assert.deepEqual(pick(text)?.labels ?? null, want, text);
assert.equal(pick("플랫폼창업")?.said, true, "문장으로 고른 답은 적은 말도 함께 보낸다");
// 보기 이름과 똑같이 적으면 예전처럼(적은 말 없이)
assert.equal(pick("코칭")?.said, false);
// 한 개만 고르는 질문에서 두 보기가 맞으면 고르지 않는다
const industry = getIntakeQuestion("startup", "general", "industry")!;
assert.notEqual(routeComposerInput(snap, industry, "교육이랑 카페").kind, "answer");
console.log(`said-choice: ${cases.length + 3} checks passed`);
