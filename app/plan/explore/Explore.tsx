"use client";

import { useState } from "react";
import { StatusBadge } from "../../../components/status-badge";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { EXPLORE_CATEGORIES, EXPLORE_CHIPS, EXPLORE_TASK_EMOJI, EXPLORE_TOOLS, exploreStartHref, exploreTasksIn, type ExploreTask } from "../../../lib/explore/tasks";
import { ExploreSheet } from "./ExploreSheet";
import styles from "./explore.module.css";
import ShowcaseSection from "./ShowcaseSection";

/*
 * 둘러보기 — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-4 · 원본 캡처): 큰 제목 → 칩 줄(가로로 밀기) → 틀 없는 목록(흰 바탕 + 구분선).
 *   목록 줄   [이모지 40] 제목(2줄까지) / 설명 / 아래 줄: 필요한 도구(참고 앱의 '맡긴 수' 자리 — 집계가 없어 숫자는 넣지 않는다) + 검정 [시작] 알약
 *   [시작]    지금 되는 일만 — 자율 채팅이 그 일을 입력창 초안으로 연다(주소는 lib/explore/tasks.ts 의 exploreStartHref 하나에서 나온다)
 *   준비 중   [시작] 자리에 눌리지 않는 '준비 중'
 *   몸통      누르면 상세 시트(ExploreSheet) — 다른 화면으로 가지 않는다
 *   묶음 라벨 '전체' 칩에서만 분류마다(다른 칩은 한 묶음). 참고 앱의 인기 묶음('요즘 많이 맡긴 일')은 집계가 없어 만들지 않는다
 * 규칙 시험: scripts/explore-tasks.test.ts · scripts/ui-rules.mjs('둘러보기' — 실측 치수를 getComputedStyle 로 견준다)
 * 맨 아래 '이런 사업은 어때요'(다른 창업자 사업 구경 · 목업, 모두 예시 표시)는 우리에게만 있는 구역이라 그대로 둔다 — ShowcaseSection · 규칙 시험: scripts/explore-showcase.test.ts
 */
export const EXPLORE_TITLE = "둘러보기";
type Chip = (typeof EXPLORE_CHIPS)[number]["id"];

export default function Explore({ selfSteps = {} }: { selfSteps?: Readonly<Record<string, readonly string[]>> }) {
  const [chip, setChip] = useState<Chip>("featured");
  const [open, setOpen] = useState<ExploreTask | null>(null);
  const tasks = exploreTasksIn(chip);
  const groups = chip === "all"
    ? EXPLORE_CATEGORIES.map((category) => ({ id: category.id, label: category.label as string | null, tasks: tasks.filter((task) => task.category === category.id) })).filter((group) => group.tasks.length)
    : [{ id: chip, label: null, tasks }];
  return <TalkSideScreen title={EXPLORE_TITLE} current="explore">
    <div className={styles.screen} data-explore-screen="">
      <h1 className={styles.bigTitle}>{EXPLORE_TITLE}</h1>
      <div className={styles.chips} role="group" aria-label="분류">
        {EXPLORE_CHIPS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={chip === item.id} onClick={() => setChip(item.id)} data-explore-chip={item.id}>
          <span className={styles.chipEmoji} aria-hidden="true">{item.emoji}</span>{item.label}
        </button>)}
      </div>
      {tasks.length ? <div className={styles.groups} data-explore-list={chip}>{groups.map((group) => <section key={group.id} className={styles.group} aria-label={group.label ?? undefined}>
        {group.label && <h2 className={styles.groupLabel} data-explore-group={group.id}>{group.label}</h2>}
        <ul className={styles.list}>{group.tasks.map((task) => {
          const href = exploreStartHref(task);
          return <li key={task.id} className={styles.row} data-explore-task={task.id} data-state={href ? "ready" : "soon"}>
            <button type="button" className={styles.open} onClick={() => setOpen(task)} aria-label={`${task.title} 자세히 보기`} data-explore-open={task.id} />
            <span className={styles.icon} aria-hidden="true" data-explore-icon="">{EXPLORE_TASK_EMOJI[task.id]}</span>
            <div className={styles.body}>
              <strong className={styles.title} data-explore-title="">{task.title}</strong>
              <p className={styles.line} data-explore-line="">{task.line}</p>
              <div className={styles.meta}>
                <small className={styles.tools} data-explore-tools="">{task.tools.map((tool) => EXPLORE_TOOLS[tool].label).join(" · ")}</small>
                {href ? <a href={href} className={styles.start} aria-label={`${task.title} 시작`} data-explore-start="">시작</a> : <StatusBadge tone="neutral">준비 중</StatusBadge>}
              </div>
            </div>
          </li>;
        })}</ul>
      </section>)}</div> : <p className={styles.empty}>이 분류에는 아직 일감이 없어요.</p>}
      <ShowcaseSection />
    </div>
    {open && <ExploreSheet task={open} steps={selfSteps[open.id] ?? []} onClose={() => setOpen(null)} />}
  </TalkSideScreen>;
}
