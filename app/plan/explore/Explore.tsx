"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { useT } from "../../../lib/i18n/client";
import { EXPLORE_ALL_VIEWS, EXPLORE_CATEGORIES, EXPLORE_CHIPS, EXPLORE_CHIPS_LABEL, EXPLORE_EMPTY, EXPLORE_TASKS, EXPLORE_VIEW_LABEL, exploreCleanHash, exploreStartHref, exploreViewHash, exploreViewOf, exploreTasksIn, type ExploreTask, type ExploreView } from "../../../lib/explore/tasks";
import { orderByTaste, topField, topicTag } from "../../../lib/explore/taste";
import { showcaseCategoryLabel, type ShowcaseCategoryId } from "../../../lib/explore/showcase-data";
import type { HubLessonView } from "../../../lib/startup-hub/lessons";
import { HUB_TEXT } from "../../../lib/startup-hub/text";
import { ExploreSheet } from "./ExploreSheet";
import styles from "./explore.module.css";
import { EXPLORE_FRAME, ExploreHead } from "./ExploreHead";
import FitSheet from "./FitSheet";
import ShowcaseSection from "./ShowcaseSection";
import StartupHub from "./StartupHub";
import OpenForAi from "./OpenForAi";
import { useTaste } from "./use-taste";

/** 아직 열리지 않은 일감의 표(예전 '준비 중' 알약과 같은 말) */
const EXPLORE_SOON = "준비 중";

/*
 * 찾아보기 — 세 보기를 한 화면에서(2026-12-25 사장님 "이 세가지 커뮤니티에 모든핵심이있어 이게 제일중요해"). 모양은 나노바나나 3 시안(lib/look/editorial.json): 흰 종이 · 검정 글 · 가는 줄 · 큰 글자.
 *   제목 줄   '찾아보기' + 오른쪽 '내게 맞추기'(FitSheet — 세 보기가 같이 쓰는 조건 하나. 고르면 고른 말로 바뀐다)
 *   보기 전환 맡길 일 · 사업 구경 · 창업 정보(밑줄 탭). 주소 #showcase · #startup(안쪽 칸은 #startup/learn 처럼)
 *   맡길 일   분류는 글자 탭 한 줄 → 가는 줄로 나눈 목록(제목 + 한 줄). 맨 위 '최근에 본 일' 하나는 크게. 줄을 누르면 상세 시트(ExploreSheet) — 맡기는 단추는 시트의 [이 일 맡기기] 하나
 *   준비 중   제목 옆 '준비 중' — 시트에서도 맡길 수 없다
 *   순서      맞춤(use-taste.ts · lib/explore/taste.ts) — 이 기기에서만 배운다. 배운 것이 없으면 표의 순서 그대로
 *   창업 정보 성공 사례 · 투자 · 배우기는 늘 있고, 지원사업 칸은 서버가 켜짐이라고 넘길 때만(startupInfo)
 * 규칙 시험: scripts/explore-tasks.test.ts · scripts/rule-editorial-look.test.ts · scripts/startup-hub.test.ts · scripts/ui-rules.mjs('찾아보기')
 */
type Chip = (typeof EXPLORE_CHIPS)[number]["id"];

export default function Explore({ selfSteps = {}, startupInfo = false, people = false, lessons = [] }: { /** 사업 구경의 사람들 칸 */ people?: boolean; selfSteps?: Readonly<Record<string, readonly string[]>>; startupInfo?: boolean; lessons?: readonly HubLessonView[] }) {
  const t = useT();
  const taste = useTaste();
  const [chip, setChip] = useState<Chip>("featured");
  const [open, setOpen] = useState<ExploreTask | null>(null);
  const [fitting, setFitting] = useState(false);
  const [view, setView] = useState<ExploreView>("tasks");
  // 주소 #showcase = 사업 구경 보기(상세의 ← · 바깥 링크). 보기를 바꾸면 주소도 바꿔 둔다(새로 고침 · 뒤로 와도 같은 보기)
  useEffect(() => {
    // #showcase 뒤에 무엇이 붙어도(#showcase/mine · 앱 안 이동이 겹쳐 붙인 #showcase#showcase) 사업 구경 보기 — 겹친 주소는 한 번만 남긴다
    const sync = () => {
      const { hash, pathname, search } = window.location;
      setView(exploreViewOf(hash));
      const clean = exploreCleanHash(hash);
      if (clean !== hash) window.history.replaceState(window.history.state, "", `${pathname}${search}${clean}`);
    };
    sync();
    window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, []);
  const pickView = (next: ExploreView) => {
    setView(next);
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search}${exploreViewHash(next)}`);
  };
  const show = (task: ExploreTask) => { setOpen(task); taste.learn([topicTag(task.category)]); taste.read(`task-${task.id}`); };
  const showId = (id: string) => { const task = EXPLORE_TASKS.find((item) => item.id === id); if (task) show(task); };
  const tasks = useMemo(() => {
    const list = exploreTasksIn(chip);
    return chip === "featured" ? orderByTaste(list, (task) => [topicTag(task.category)], taste.settled, taste.profile, taste.now) : list;
  }, [chip, taste.settled, taste.profile, taste.now]);
  const groups = chip === "all"
    ? EXPLORE_CATEGORIES.map((category) => ({ id: category.id as Chip, label: category.label as string | null, tasks: tasks.filter((task) => task.category === category.id) })).filter((group) => group.tasks.length)
    : [{ id: chip, label: null, tasks }];
  const recentId = taste.settled.r.filter((id) => id.startsWith("task-")).at(-1)?.slice(5);
  const recent = chip === "featured" ? EXPLORE_TASKS.find((task) => task.id === recentId && exploreStartHref(task)) : undefined;
  const { stage, industry, region } = taste.profile;
  const fit = [industry ? t(`explore.startup.match.industry.${industry}`) : "", region ?? "", !industry && !region && stage ? t(`explore.startup.match.stage.${stage}`) : ""].filter(Boolean).join(" · ");
  const learned = taste.ready && !industry && view === "showcase" ? topField(taste.settled, taste.now) : null;

  return <TalkSideScreen {...EXPLORE_FRAME}>
    <div className={styles.screen} data-explore-screen="">
      <div className={styles.headRow}><ExploreHead />
        <button type="button" className={styles.fit} aria-haspopup="dialog" aria-expanded={fitting} onClick={() => setFitting(true)} data-startup-match-open="" data-on={fit ? "" : undefined}>{fit || HUB_TEXT.fit}</button>
      </div>
      <div className={styles.views} role="tablist" aria-label={EXPLORE_VIEW_LABEL} data-explore-view="">
        {EXPLORE_ALL_VIEWS.map((item) => <button key={item.id} type="button" role="tab" aria-selected={view === item.id} onClick={() => pickView(item.id)} data-explore-view-tab={item.id}>{item.label}</button>)}
      </div>
      {learned ? <p className={styles.learned} data-explore-learned="">{HUB_TEXT.because(showcaseCategoryLabel(learned as ShowcaseCategoryId))}</p> : null}
      {view === "showcase" ? <ShowcaseSection taste={taste} people={people} /> : view === "startup" ? <StartupHub support={startupInfo} lessons={lessons} taste={taste} onFit={() => setFitting(true)} onTask={showId} /> : <>
        <div className={styles.chips} role="group" aria-label={EXPLORE_CHIPS_LABEL}>
          {EXPLORE_CHIPS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={chip === item.id} onClick={() => setChip(item.id)} data-explore-chip={item.id}>{item.label}</button>)}
        </div>
        {recent ? <button type="button" className={styles.recent} onClick={() => show(recent)} data-explore-recent={recent.id}>
          <small>{HUB_TEXT.recent}</small><strong>{recent.title}</strong><span>{recent.line}</span>
        </button> : null}
        {tasks.length ? <div className={styles.groups} data-explore-list={chip}>{groups.map((group) => <section key={group.id} className={styles.group} aria-label={group.label ?? undefined}>
          {group.label && <h2 className={styles.groupLabel} data-explore-group={group.id}>{group.label}</h2>}
          <ul className={styles.list}>{group.tasks.map((task) => {
            const href = exploreStartHref(task);
            return <li key={task.id} className={styles.row} data-explore-task={task.id} data-state={href ? "ready" : "soon"}>
              <button type="button" className={styles.open} onClick={() => show(task)} aria-label={`${task.title} 자세히 보기`} aria-haspopup="dialog" data-explore-open={task.id} />
              <div className={styles.body}>
                <strong className={styles.title} data-explore-title="">{task.title}</strong>
                <p className={styles.line} data-explore-line="">{task.line}</p>
              </div>
              {href ? <ChevronRight className={styles.chevron} aria-hidden="true" data-explore-chevron="" /> : <span className={styles.soon} data-explore-soon="">{EXPLORE_SOON}</span>}
            </li>;
          })}</ul>
        </section>)}</div> : <p className={styles.empty}>{EXPLORE_EMPTY}</p>}
      </>}
      {view === "tasks" ? null : <OpenForAi />}
    </div>
    {open && <ExploreSheet key={open.id} task={open} steps={selfSteps[open.id] ?? []} onStart={(task) => taste.learn([topicTag(task.category)], "start")} onClose={() => setOpen(null)} onPick={show} />}
    {fitting ? <FitSheet taste={taste} onClose={() => setFitting(false)} /> : null}
  </TalkSideScreen>;
}
