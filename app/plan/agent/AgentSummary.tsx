"use client";

import { StatusBadge } from "../../../components/status-badge";
import { displayValue, keyFields, prepareFields, VAULT_LABEL } from "../../../lib/agent/fill";
import { findRecipe } from "../../../lib/agent/recipes";
import styles from "./agent.module.css";
import { useAgentPlan } from "./use-agent-plan";

/*
 * 채팅 답에 붙는 핵심 값 세 줄(상호 · 업종 · 개업일) — 준비 화면과 같은 값(계획서 · 대화에서 알아서 채운 값 + 손님이 고친 값).
 * 짐작한 값에는 '짐작' 표시. 사업을 아직 못 읽었거나 채워진 값이 없으면 아무것도 그리지 않는다. 이 기기 저장본을 서버로 올리지 않는다(읽기만).
 */
export function AgentSummary({ planId, recipeId }: { planId: string; recipeId: string }) {
  const { plan, vault, meta } = useAgentPlan(planId, { readOnly: true });
  const recipe = findRecipe(recipeId);
  const rows = plan && recipe ? keyFields(prepareFields(recipe, vault, meta)) : [];
  if (!rows.length) return null;
  return <dl className={styles.summary} data-agent-summary>
    {rows.map((field) => <div key={field.label}>
      <dt>{VAULT_LABEL[field.vaultKey!]}</dt>
      <dd><span>{displayValue(field)}</span>{field.basis === "guess" && <StatusBadge tone="neutral">짐작</StatusBadge>}</dd>
    </div>)}
  </dl>;
}
