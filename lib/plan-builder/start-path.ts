import type { Plan } from "./plan-store";
import { businessProfile, launchStatus, launchSteps, readLaunch } from "./business-launch";
import { readCoach } from "./coach";
import { homepageHref, launchHref, type HomepageStatus } from "./journey";
import { agentTaskHref, launchStepRecipe } from "../agent/links";
import { EXPLORE_TASKS, exploreStartHref } from "../explore/tasks";

/*
 * 계획서 맨 끝 '이제 시작해요' — 계획서를 다 읽은 자리에서 실제 시작으로 이어지는 길(2026-12-26 사장님:
 * "실제로 사업을 시작해야 우리는 소호오피스 임대 · 마케팅 · 세무 · 유지보수로 돈을 받는다. 계획서는 미끼 상품").
 * 그 전에는 계획서가 끝나면 갈 곳이 [홈페이지 만들기] 하나였고, 사업자등록은 두 번 더 들어가야 나왔고, 주소와 세무사는 어디에도 없었다.
 *
 * 새 기능을 만들지 않는다. 이미 되는 화면과 대화로만 보내고, 이 사업에 필요 없는 줄은 두지 않는다.
 * 끝난 일은 시작 준비 기록(business-launch)과 홈페이지 상태에서 읽는다. 규칙 시험: scripts/rule-start-path.test.ts
 */
export type StartStep = { id: "license" | "office" | "registration" | "homepage" | "tax" | "marketing"; title: string; line: string; href: string; done: boolean };

/*
 * 가게 자리 없이 주소만 있으면 되는 업종 — 여기 있는 업종에만 사무실 주소를 권한다.
 * 조리 · 제조 · 시술처럼 영업신고나 시설이 있어야 하는 업종이 비상주 주소로 등록하면 신고를 못 하고 돈만 쓴다(반찬 배송 · 네일샵).
 */
export const ADDRESS_ONLY = new Set(["online-store", "brokerage", "it-service", "free-b2b-service", "free-wholesale"]);

const chat = (taskId: string, planId: string) => {
  const task = EXPLORE_TASKS.find(item => item.id === taskId), href = task && exploreStartHref(task);
  return href ? `${href}&planId=${encodeURIComponent(planId)}` : null;
};

export function startPath(plan: Plan, homepage: HomepageStatus): StartStep[] {
  if (readCoach(plan.answers)?.stage === "operating") return [];
  const state = readLaunch(plan), steps = launchSteps(plan, state, { homepage }), { playbook, typeId } = businessProfile(plan);
  // 업종 가이드를 못 찾았으면 앱 · 연결 서비스처럼 자리가 필요 없는 것이 분명할 때만
  const addressOnly = playbook ? ADDRESS_ONLY.has(playbook.id) : typeId === "app" || typeId === "platform";
  const find = (id: string) => steps.find(step => step.id === id), done = (id: string) => { const step = find(id); return !!step && launchStatus(state, step) === "done"; };
  const step = (id: string) => `${launchHref(plan.id)}&step=${id}`;
  const office = chat("office-compare", plan.id), tax = chat("tax-accountant", plan.id), registration = launchStepRecipe("registration");
  const rows: Array<StartStep | false | null | undefined> = [
    find("license") && { id: "license", title: "신고와 허가", line: playbook ? `${playbook.name} 준비 순서` : "필요한지부터 확인", href: step("license"), done: done("license") },
    !!office && addressOnly && state.workplace !== "shop" && { id: "office", title: "사업자 주소", line: "집 주소가 어려우면 사무실 주소 비교", href: office, done: done("workplace") },
    { id: "registration", title: "사업자등록", line: registration ? "신청서에 넣을 내용 준비 · 무료" : "준비할 서류 확인", href: registration ? agentTaskHref(registration.id, plan.id) : step("registration"), done: state.registered === "yes" || done("registration") },
    { id: "homepage", title: "홈페이지", line: "이 계획서로 초안 만들기 · 무료", href: homepageHref(plan.id), done: homepage === "published" },
    !!tax && { id: "tax", title: "세무사", line: "가격을 공개한 곳만 비교", href: tax, done: done("tax") },
    find("marketing") && { id: "marketing", title: "첫 홍보", line: "처음 올릴 글 준비", href: step("marketing"), done: done("marketing") },
  ];
  return rows.filter((row): row is StartStep => !!row);
}
