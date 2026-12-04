"use client";

import { useState } from "react";
import { AppButton } from "../../../components/app-button";
import { StatusBadge } from "../../../components/status-badge";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { EXPLORE_CHIPS, EXPLORE_TOOLS, exploreStartHref, exploreTasksIn } from "../../../lib/explore/tasks";
import styles from "./explore.module.css";
import ShowcaseSection from "./ShowcaseSection";

/*
 * 둘러보기 — 분류 칩 + 일감 카드(제목 한 줄 · 설명 한 줄 · [시작]).
 *   지금 되는 일   [시작] → 자율 채팅이 그 일로 열린다(주소는 lib/explore/tasks.ts 의 exploreStartHref 하나에서 나온다)
 *   준비 중        [시작] 대신 눌리지 않는 '준비 중'
 * 집계가 없으므로 사람 수 · 순위 같은 숫자는 보이지 않는다. 규칙 시험: scripts/explore-tasks.test.ts
 * 맨 아래 '이런 사업은 어때요'(다른 창업자 사업 구경 · 목업, 모두 예시 표시)는 ShowcaseSection — 규칙 시험: scripts/explore-showcase.test.ts
 */
export const EXPLORE_TITLE = "둘러보기";
type Chip = (typeof EXPLORE_CHIPS)[number]["id"];

export default function Explore() {
  const [chip, setChip] = useState<Chip>("featured");
  const tasks = exploreTasksIn(chip);
  return <TalkSideScreen title={EXPLORE_TITLE} current="explore">
    <h1 className={styles.lead}>무엇을 맡겨 볼까요?</h1>
    <div className={styles.chips} role="group" aria-label="분류">
      {EXPLORE_CHIPS.map((item) => <AppButton key={item.id} variant={chip === item.id ? "primary" : "secondary"} size="small" className={styles.chip} aria-pressed={chip === item.id} onClick={() => setChip(item.id)} data-explore-chip={item.id}>{item.label}</AppButton>)}
    </div>
    {tasks.length ? <ul className={styles.list} data-explore-list={chip}>{tasks.map((task) => {
      const href = exploreStartHref(task);
      return <li key={task.id} className={styles.card} data-explore-task={task.id} data-state={href ? "ready" : "soon"}>
        <strong className={styles.title}>{task.title}</strong>
        <span className={styles.side}>{href ? <AppButton as="a" href={href} variant="primary" size="small" aria-label={`${task.title} 시작`} data-explore-start="">시작 →</AppButton> : <StatusBadge tone="neutral">준비 중</StatusBadge>}</span>
        <p className={styles.line}>{task.line}</p>
        <small className={styles.tools}>{task.tools.map((tool) => EXPLORE_TOOLS[tool].label).join(" · ")}</small>
      </li>;
    })}</ul> : <p className={styles.empty}>이 분류에는 아직 일감이 없어요.</p>}
    <ShowcaseSection />
  </TalkSideScreen>;
}
