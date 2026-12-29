"use client";

import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { recipeProgress } from "../../../lib/agent/fill";
import { agentConnectionsHref, agentTaskHref } from "../../../lib/agent/links";
import { AGENT_RECIPES, recipeName } from "../../../lib/agent/recipes";
import { planDisplayName } from "../../../lib/plan-builder/business-name";
import { launchHref } from "../../../lib/plan-builder/journey";
import { AgentFrame, AgentLoading, AgentMissing, BOARD_TITLE } from "./AgentFrame";
import styles from "./agent.module.css";
import { useAgentPlan } from "./use-agent-plan";

/*
 * 실행판 — 지금 되는 일(ready)만 이름 · 상태 한 줄로 보인다. 준비 중인 일은 손님이 할 수 있는 것이 없으니 목록에 싣지 않는다(주소로 오면 그 일의 안내 화면은 있다).
 * 설명 · 방식 문구도 목록에 적지 않는다 — 누가 누르는지는 그 일의 화면이 한 줄로 말한다.
 */
export default function AgentBoard() {
  const { plan, loaded, vault } = useAgentPlan();
  if (!loaded) return <AgentLoading />;
  if (!plan) return <AgentFrame title={BOARD_TITLE}><AgentMissing title="사업을 찾지 못했어요" href="/plan?view=all" label="내 사업으로" /></AgentFrame>;
  const ready = AGENT_RECIPES.filter((recipe) => recipe.status === "ready");
  return <AgentFrame title={BOARD_TITLE} subtitle={planDisplayName(plan)} backHref={launchHref(plan.id)}>
    <div className={styles.scroll}><div className={styles.content}>
      <Link className={`${styles.row} ${styles.entry}`} href={agentConnectionsHref(plan.id)} data-agent-connections-entry>
        <span className={styles.rowText}><b>앱 · 서비스 연결</b></span><span className={styles.rowSide}><ChevronRight size={18} aria-hidden="true" /></span>
      </Link>
      <ul className={styles.rows}>{ready.map((recipe) => {
        const progress = recipe.page ? null : recipeProgress(recipe, vault);
        return <li key={recipe.id}><Link className={styles.row} href={agentTaskHref(recipe.id, plan.id)} data-agent-task={recipe.id}>
          <span className={styles.rowText}><b>{recipeName(recipe)}</b></span>
          <span className={styles.rowSide}>{progress && <span className={styles.progress}>입력 완료 {progress.ready}/{progress.total}</span>}<ChevronRight size={18} aria-hidden="true" /></span>
        </Link></li>;
      })}</ul>
    </div></div>
  </AgentFrame>;
}
