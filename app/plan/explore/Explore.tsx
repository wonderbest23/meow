"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { StatusBadge } from "../../../components/status-badge";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { EXPLORE_CATEGORIES, EXPLORE_CHIPS, EXPLORE_TASK_EMOJI, EXPLORE_TOOLS, exploreStartHref, exploreTasksIn, type ExploreTask } from "../../../lib/explore/tasks";
import { ExploreSheet } from "./ExploreSheet";
import styles from "./explore.module.css";
import { EXPLORE_FRAME, ExploreHead } from "./ExploreHead";
import ShowcaseSection from "./ShowcaseSection";

/*
 * 찾아보기(옛 이름 둘러보기) — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-4 · 원본 캡처)에서 배열만 우리 것으로 바꿨다(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json explore.*):
 *   큰 제목 → 칩 줄(가로로 밀기) → '이런 사업은 어때요'(우리에게만 있는 구역 — 참고 앱에 없다) → 틀 없는 목록(흰 바탕 + 구분선).
 *   목록 줄   [이모지 40] 제목(2줄까지) / 설명 / 아래 줄: 필요한 도구(참고 앱의 '맡긴 수' 자리 — 집계가 없어 숫자는 넣지 않는다) · 줄 끝 ›
 *   줄 전체   누르면 상세 시트(ExploreSheet) — 참고 앱의 줄 끝 검정 [시작] 알약은 두지 않는다. 일을 맡기는 단추는 시트의 [이 일 맡기기] 하나(주소는 lib/explore/tasks.ts 의 exploreStartHref 하나)
 *   준비 중   아래 줄에 눌리지 않는 '준비 중' 표시 — 시트에서도 맡길 수 없다
 *   묶음 라벨 '전체' 칩에서만 분류마다(다른 칩은 한 묶음). 참고 앱의 인기 묶음('요즘 많이 맡긴 일')은 집계가 없어 만들지 않는다
 * 규칙 시험: scripts/explore-tasks.test.ts · scripts/own-look.test.ts · scripts/ui-rules.mjs('찾아보기' — 치수를 getComputedStyle 로 견준다)
 * '이런 사업은 어때요'(다른 창업자 사업 구경 · 목업, 모두 예시 표시) — ShowcaseSection · 규칙 시험: scripts/explore-showcase.test.ts
 */
type Chip = (typeof EXPLORE_CHIPS)[number]["id"];

export default function Explore({ selfSteps = {} }: { selfSteps?: Readonly<Record<string, readonly string[]>> }) {
  const [chip, setChip] = useState<Chip>("featured");
  const [open, setOpen] = useState<ExploreTask | null>(null);
  const tasks = exploreTasksIn(chip);
  const groups = chip === "all"
    ? EXPLORE_CATEGORIES.map((category) => ({ id: category.id, label: category.label as string | null, tasks: tasks.filter((task) => task.category === category.id) })).filter((group) => group.tasks.length)
    : [{ id: chip, label: null, tasks }];
  return <TalkSideScreen {...EXPLORE_FRAME}>
    <div className={styles.screen} data-explore-screen="">
      <ExploreHead />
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
            <button type="button" className={styles.open} onClick={() => setOpen(task)} aria-label={`${task.title} 자세히 보기`} aria-haspopup="dialog" data-explore-open={task.id} />
            <span className={styles.icon} aria-hidden="true" data-explore-icon="">{EXPLORE_TASK_EMOJI[task.id]}</span>
            <div className={styles.body}>
              <strong className={styles.title} data-explore-title="">{task.title}</strong>
              <p className={styles.line} data-explore-line="">{task.line}</p>
              <div className={styles.meta}>
                <small className={styles.tools} data-explore-tools="">{task.tools.map((tool) => EXPLORE_TOOLS[tool].label).join(" · ")}</small>
                {href ? null : <StatusBadge tone="neutral">준비 중</StatusBadge>}
              </div>
            </div>
            <ChevronRight className={styles.chevron} aria-hidden="true" data-explore-chevron="" />
          </li>;
        })}</ul>
      </section>)}</div> : <p className={styles.empty}>이 분류에는 아직 일감이 없어요.</p>}
      {/* 우리에게만 있는 사업 구경 — 일감 목록 아래(칩이 거르는 목록이 칩 바로 아래에 보이게) */}
      <ShowcaseSection />
    </div>
    {open && <ExploreSheet task={open} steps={selfSteps[open.id] ?? []} onClose={() => setOpen(null)} />}
  </TalkSideScreen>;
}
