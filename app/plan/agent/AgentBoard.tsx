"use client";

import Link from "next/link";
import { ChevronDown, ChevronRight } from "lucide-react";
import { StatusBadge } from "../../../components/status-badge";
import { recipeProgress } from "../../../lib/agent/fill";
import { agentConnectionsHref, agentTaskHref } from "../../../lib/agent/links";
import { pressBoardLineKo } from "../../../lib/agent/press-promise";
import { AGENT_RECIPES, AGENT_STAGES, MODE_LABEL } from "../../../lib/agent/recipes";
import type { AgentRecipe } from "../../../lib/agent/types";
import { planDisplayName } from "../../../lib/plan-builder/business-name";
import { launchHref } from "../../../lib/plan-builder/journey";
import { AgentFrame, AgentLoading, AgentMissing, BOARD_TITLE } from "./AgentFrame";
import styles from "./agent.module.css";
import { useAgentPlan } from "./use-agent-plan";

/*
 * 실행판 — 사업에 필요한 일을 단계별로. 열린 일(ready)은 준비 화면으로, 준비 중(soon)인 일은 눌러도 안내만(사이트를 여는 단추가 없다).
 * 방식 표시는 MODE_LABEL. 다만 열린 '화면 띄우기' 일은 아직 값 준비 + 복사까지라, 하지 않는 일을 말하지 않게 지금 하는 일로 적는다.
 */
const READY_NOW_LABEL = "준비한 값을 복사해 넣어요";
export function modeText(recipe: AgentRecipe) { return recipe.status === "ready" && recipe.mode === "screen" ? READY_NOW_LABEL : MODE_LABEL[recipe.mode]; }

/** 준비 중인 일을 눌렀을 때 — 손님이 직접 누를 것과 끝나면 받는 것만 */
export function TaskOutline({ recipe }: { recipe: AgentRecipe }) {
  return <dl className={styles.outline}>
    <div><dt>직접 누르실 것</dt><dd>{recipe.customerActions.length ? recipe.customerActions.join(" · ") : "없어요"}</dd></div>
    <div><dt>끝나면</dt><dd>{recipe.done}</dd></div>
  </dl>;
}

export default function AgentBoard() {
  const { plan, loaded, vault } = useAgentPlan();
  if (!loaded) return <AgentLoading />;
  if (!plan) return <AgentFrame title={BOARD_TITLE}><AgentMissing title="사업을 찾지 못했어요" href="/plan?view=all" label="내 사업으로" /></AgentFrame>;
  return <AgentFrame title={BOARD_TITLE} subtitle={planDisplayName(plan)} backHref={launchHref(plan.id)}>
    <div className={styles.scroll}><div className={styles.content}>
      <Link className={`${styles.row} ${styles.entry}`} href={agentConnectionsHref(plan.id)} data-agent-connections-entry>
        <span className={styles.rowText}><b>앱 · 서비스 연결</b><span>한 번만 로그인해 두면 다음부터 로그인 없이 해요.</span></span><span className={styles.rowSide}><ChevronRight size={18} aria-hidden="true" /></span>
      </Link>
      <p className={styles.lead}>{pressBoardLineKo()}</p>
      {AGENT_STAGES.map((stage) => {
        const recipes = AGENT_RECIPES.filter((recipe) => recipe.stage === stage);
        if (!recipes.length) return null;
        return <section key={stage} className={styles.stage} aria-labelledby={`agent-stage-${stage}`}>
          <h2 id={`agent-stage-${stage}`}>{stage}</h2>
          <ul className={styles.rows}>{recipes.map((recipe) => {
            const text = <span className={styles.rowText}><b>{recipe.title}</b><span>{recipe.summary}</span><small>{modeText(recipe)}</small></span>;
            if (recipe.status === "ready") {
              const progress = recipeProgress(recipe, vault);
              return <li key={recipe.id}><Link className={styles.row} href={agentTaskHref(recipe.id, plan.id)} data-agent-task={recipe.id}>
                {text}<span className={styles.rowSide}>{!recipe.page && <span className={styles.progress}>준비된 값 {progress.ready}/{progress.total}</span>}<ChevronRight size={18} aria-hidden="true" /></span>
              </Link></li>;
            }
            return <li key={recipe.id}><details className={styles.soon} data-agent-task={recipe.id}>
              <summary className={styles.row}>{text}<span className={styles.rowSide}><StatusBadge tone="neutral">준비 중</StatusBadge><ChevronDown className={styles.fold} size={18} aria-hidden="true" /></span></summary>
              <TaskOutline recipe={recipe} />
            </details></li>;
          })}</ul>
        </section>;
      })}
    </div></div>
  </AgentFrame>;
}
