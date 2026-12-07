"use client";

import { StatusBadge } from "../../../components/status-badge";
import styles from "./agent.module.css";
import { useTaskRows } from "./use-task-rows";

/*
 * 채팅 답에 붙는 핵심 값 세 줄(상호 · 업종 · 개업일) — 준비 화면과 같은 값 · 같은 함수(useTaskRows → lib/agent/task-fields.ts).
 * 짐작한 값에는 '짐작' 표시. 사업을 아직 못 읽었거나 채워진 값이 없으면 아무것도 그리지 않는다. 이 기기 저장본을 서버로 올리지 않는다(읽기만).
 */
export function AgentSummary({ planId, recipeId }: { planId: string; recipeId: string }) {
  const rows = useTaskRows(planId, recipeId);
  if (!rows.length) return null;
  return <dl className={styles.summary} data-agent-summary>
    {rows.map((row) => <div key={row.label}>
      <dt>{row.label}</dt>
      <dd><span>{row.value}</span>{row.guess && <StatusBadge tone="neutral">짐작</StatusBadge>}</dd>
    </div>)}
  </dl>;
}
