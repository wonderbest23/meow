import { readCoach } from "../plan-builder/coach";
import { displayValue, keyFields, prepareFields, VAULT_LABEL } from "./fill";
import type { AgentRecipe, PreparedField } from "./types";
import type { AutoVault } from "./vault";

/*
 * 일 하나에 넣을 값 — 대화의 작업 카드(값 요약)와 [넣을 내용 보기] 준비 화면(app/plan/agent/AgentTask.tsx)이 같이 읽는 한 곳.
 * 2026-12-07 손님 계정 누르기: 사업자등록 카드의 상호는 '동네반찬가게', 같은 카드의 [넣을 내용 보기] 시트는 '단골 고객 기준의 합성'(계획서 제목)이었다.
 *   카드는 만들 때 서버가 계산한 값을 기록에 굳혀 두고, 시트는 지금 사업으로 다시 계산했다(그 사이 사업 방향 정리가 이름을 바꿈).
 *   '짐작' 표시도 카드만 '손님이 정하지 않은 이름'을 짐작으로 봤다.
 * 그래서: 값 = autoVault(+ 손님이 고친 값) → taskFields(이름 짐작 규칙 포함) 한 길. 카드 줄 = taskRows(taskFields(...)), 시트 칸 = taskFields(...).
 *   카드는 화면에서 지금 사업으로 같은 함수를 다시 불러 그린다(기록에 굳힌 줄은 사업을 읽기 전 · 못 읽을 때만).
 * 규칙 시험: scripts/rule-card-sheet-same-values.test.ts
 */

type PlanAnswers = { answers?: Record<string, Record<string, unknown>> | null };

/** 손님이 정하지 않은 이름(첫 말에서 서비스가 지은 이름)은 상호 · 상표 칸이 짐작 — 손님이 이름을 말하거나 고치면(nameConfirmed · typed) 짐작이 아니다 */
function nameGuessed(plan: PlanAnswers): boolean {
  return readCoach(plan.answers ?? {})?.business.nameConfirmed !== true;
}

/** 준비 화면의 칸 전부 — prepareFields 순서 그대로, 이름 짐작 규칙을 얹는다 */
export function taskFields(recipe: AgentRecipe, plan: PlanAnswers, filled: AutoVault): PreparedField[] {
  const guessName = nameGuessed(plan);
  return prepareFields(recipe, filled.vault, filled).map((field) => (
    guessName && field.state === "filled" && field.basis !== "typed" && (field.vaultKey === "bizName" || field.vaultKey === "brandName") ? { ...field, basis: "guess" } : field
  ));
}

/** 대화 기록의 카드 줄(lib/talk/protocol.ts TalkRow)과 같은 모양 — 기록에 둔 줄을 못 읽을 때의 대신 값으로 그대로 쓴다 */
export type TaskRow = { label: string; value: string; guess?: boolean };
/** 카드에 보일 핵심 줄(상호 · 업종 · 개업일 순 세 줄) — 시트의 같은 칸과 글 · 짐작 표시가 같다 */
export function taskRows(fields: PreparedField[]): TaskRow[] {
  return keyFields(fields).map((field) => ({ label: field.vaultKey ? VAULT_LABEL[field.vaultKey] : field.label, value: displayValue(field), ...(field.basis === "guess" ? { guess: true as const } : {}) }));
}
