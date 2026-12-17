"use client";

import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { CardTitle } from "../../../components/card-tag";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { EXPLORE_CATEGORIES, EXPLORE_CHIPS, EXPLORE_CHIPS_LABEL, EXPLORE_EMPTY, EXPLORE_TOOLS, EXPLORE_VIEW_LABEL, exploreChipIconUrl, exploreCleanHash, exploreStartHref, exploreViewHash, exploreViewOf, exploreViews, exploreTasksIn, type ExploreTask, type ExploreView } from "../../../lib/explore/tasks";
import { ExploreSheet } from "./ExploreSheet";
import styles from "./explore.module.css";
import { ExploreArt } from "./ExploreArt";
import { EXPLORE_FRAME, ExploreHead } from "./ExploreHead";
import ShowcaseSection from "./ShowcaseSection";
import StartupInfoSection from "./StartupInfoSection";

/** 아직 열리지 않은 일감의 표(예전 '준비 중' 알약과 같은 말) */
const EXPLORE_SOON = "준비 중";

/*
 * 찾아보기(옛 이름 둘러보기) — 참고 앱 실측 구조(저장소 밖 명세 10 의 2-4 · 원본 캡처)에서 배열만 우리 것으로 바꿨다(2026-12-08 사장님 "카피캣 소리 듣고 싶지 않다" — lib/look/own-look.json explore.*):
 *   큰 제목 → 보기 전환(맡길 일 · 사업 구경 — own-look explore.viewSwitch, 모음함의 나눔 단추와 같은 부품) → 고른 보기
 *   맡길 일   칩 줄(사업 단계 순서 — lib/explore/tasks.ts) → 틀 없는 목록(흰 바탕 + 구분선)
 *   사업 구경 '이런 사업은 어때요'(우리에게만 있는 구역 — ShowcaseSection). 주소 #showcase 로 들어오면 바로 이 보기(상세의 ← 도 여기로 돌아온다)
 *   창업 정보 정부 창업 지원사업 공고(StartupInfoSection · 주소 #startup) — 서버가 켜짐이라고 넘길 때만(startupInfo) 탭 줄에 있다. 꺼져 있으면 보기는 둘 그대로(시험: scripts/startup-info.test.ts)
 *   목록 줄   [이모지 40] 제목(2줄까지) / 설명 / 아래 줄: 필요한 도구(참고 앱의 '맡긴 수' 자리 — 집계가 없어 숫자는 넣지 않는다) · 줄 끝 ›
 *   줄 전체   누르면 상세 시트(ExploreSheet) — 참고 앱의 줄 끝 검정 [시작] 알약은 두지 않는다. 일을 맡기는 단추는 시트의 [이 일 맡기기] 하나(주소는 lib/explore/tasks.ts 의 exploreStartHref 하나)
 *   준비 중   아래 줄에 눌리지 않는 '준비 중' 표시 — 시트에서도 맡길 수 없다
 *   묶음 라벨 '전체' 칩에서만 단계마다(다른 칩은 한 묶음). 참고 앱의 인기 묶음('요즘 많이 맡긴 일')은 집계가 없어 만들지 않는다
 * 규칙 시험: scripts/explore-tasks.test.ts · scripts/own-look.test.ts · scripts/ui-rules.mjs('찾아보기' — 치수를 getComputedStyle 로 견준다)
 * 사업 구경(오늘창업이 만든 예시 사업 · 모의 펀딩) — ShowcaseSection · 규칙 시험: scripts/explore-showcase.test.ts
 */
type Chip = (typeof EXPLORE_CHIPS)[number]["id"];

export default function Explore({ selfSteps = {}, startupInfo = false }: { selfSteps?: Readonly<Record<string, readonly string[]>>; startupInfo?: boolean }) {
  const [chip, setChip] = useState<Chip>("featured");
  const [open, setOpen] = useState<ExploreTask | null>(null);
  const [view, setView] = useState<ExploreView>("tasks");
  // 주소 #showcase = 사업 구경 보기(상세의 ← · 바깥 링크). 보기를 바꾸면 주소도 바꿔 둔다(새로 고침 · 뒤로 와도 같은 보기)
  useEffect(() => {
    // #showcase 뒤에 무엇이 붙어도(#showcase/mine · 앱 안 이동이 겹쳐 붙인 #showcase#showcase) 사업 구경 보기 — 겹친 주소는 한 번만 남긴다
    const sync = () => {
      const { hash, pathname, search } = window.location;
      setView(exploreViewOf(hash, startupInfo));
      const clean = exploreCleanHash(hash, startupInfo);
      if (clean !== hash) window.history.replaceState(window.history.state, "", `${pathname}${search}${clean}`);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [startupInfo]);
  const pickView = (next: ExploreView) => {
    setView(next);
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search}${exploreViewHash(next)}`);
  };
  const tasks = exploreTasksIn(chip);
  const groups = chip === "all"
    ? EXPLORE_CATEGORIES.map((category) => ({ id: category.id, label: category.label as string | null, tasks: tasks.filter((task) => task.category === category.id) })).filter((group) => group.tasks.length)
    : [{ id: chip, label: null, tasks }];
  return <TalkSideScreen {...EXPLORE_FRAME}>
    <div className={styles.screen} data-explore-screen="">
      <ExploreHead />
      <div className={styles.views} role="tablist" aria-label={EXPLORE_VIEW_LABEL} data-explore-view="">
        {exploreViews(startupInfo).map((item) => <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => pickView(item.id)} data-explore-view-tab={item.id}>{item.label}</button>)}
      </div>
      {view === "showcase" ? <ShowcaseSection /> : view === "startup" ? <StartupInfoSection /> : <>
        <div className={styles.chips} role="group" aria-label={EXPLORE_CHIPS_LABEL}>
          {EXPLORE_CHIPS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={chip === item.id} onClick={() => setChip(item.id)} data-explore-chip={item.id}>
            <i className={styles.chipArt} aria-hidden="true" style={{ backgroundImage: `url(${exploreChipIconUrl(item.id)})` }} />{item.label}
          </button>)}
        </div>
        {tasks.length ? <div className={styles.groups} data-explore-list={chip}>{groups.map((group) => <section key={group.id} className={styles.group} aria-label={group.label ?? undefined}>
          {group.label && <h2 className={styles.groupLabel} data-explore-group={group.id}>{group.label}</h2>}
          <ul className={styles.list}>{group.tasks.map((task) => {
            const href = exploreStartHref(task);
            return <li key={task.id} className={styles.row} data-explore-task={task.id} data-state={href ? "ready" : "soon"}>
              <button type="button" className={styles.open} onClick={() => setOpen(task)} aria-label={`${task.title} 자세히 보기`} aria-haspopup="dialog" data-explore-open={task.id} />
              <span className={styles.icon} aria-hidden="true" data-explore-icon=""><ExploreArt id={task.id} /></span>
              <div className={styles.body}>
                {/* 종류(문서 · 브라우저) · '준비 중'은 제목 옆 작은 표(2026-12-11 사장님 '상태 · 종류는 제목 옆 작은 표' — 예전에는 설명 아래 따로 한 줄) */}
                <strong className={styles.title} data-explore-title="" data-card-title=""><CardTitle title={task.title} tag={href ? task.tools.map((tool) => EXPLORE_TOOLS[tool].label).join(" · ") : EXPLORE_SOON} state={href ? "tools" : "soon"} /></strong>
                <p className={styles.line} data-explore-line="">{task.line}</p>
              </div>
              <ChevronRight className={styles.chevron} aria-hidden="true" data-explore-chevron="" />
            </li>;
          })}</ul>
        </section>)}</div> : <p className={styles.empty}>{EXPLORE_EMPTY}</p>}
      </>}
    </div>
    {open && <ExploreSheet key={open.id} task={open} steps={selfSteps[open.id] ?? []} onClose={() => setOpen(null)} onPick={setOpen} />}
  </TalkSideScreen>;
}
