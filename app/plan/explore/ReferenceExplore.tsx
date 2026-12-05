"use client";

import { useState } from "react";
import { StatusBadge } from "../../../components/status-badge";
import { TalkSideScreen } from "../../../components/talk-side-screen";
import { REFERENCE_CHIPS, WELCOME_SUGGESTIONS, referenceStartHref, referenceTasksIn, welcomeStartHref, type ReferenceChip } from "../../../lib/explore/reference-board";
import { EXPLORE_TOOLS } from "../../../lib/explore/tasks";
import { EXPLORE_TITLE } from "./Explore";
import { BUILTIN_TILES } from "../../../lib/explore/builtin-tiles";
import tiles from "./builtin-tiles.module.css";
import styles from "./explore.module.css";

/*
 * 참고 앱 둘러보기 판(칩 9 · 일감 22) — 줄 · 칩 모양은 지금 둘러보기(explore.module.css, 10 문서 2-4 실측 · 23 문서 칩 31~32)와 같은 부품.
 * 맨 위 '처음이면'은 첫 화면 제안 4종(welcome-suggestion-*) — 같은 칩 모양으로(대입: 참고 앱은 가입 첫 대화에 그림 87×96 으로 둔다).
 * 맨 아래 '쓸 수 있는 도구'는 내장 도구 타일 10종(05-L123 — 파스텔 바탕 + 검은 기호, 우리가 그림).
 * [시작]은 지금 되는 일만, 아니면 '준비 중'. 이 화면은 EXPLORE_REFERENCE_BOARD 가 켜졌을 때만 page.tsx 가 고른다.
 */
export default function ReferenceExplore() {
  const [chip, setChip] = useState<ReferenceChip>("recommended");
  const tasks = referenceTasksIn(chip);
  return <TalkSideScreen title={EXPLORE_TITLE} current="explore">
    <div className={styles.screen} data-explore-screen="" data-explore-board="reference">
      <h1 className={styles.bigTitle}>{EXPLORE_TITLE}</h1>
      <div className={styles.chips} role="group" aria-label="처음이면" data-explore-welcome="">
        {WELCOME_SUGGESTIONS.map((item) => <a key={item.id} href={welcomeStartHref(item.id)} className={styles.chip} data-explore-welcome-item={item.id}><span className={styles.chipEmoji} aria-hidden="true">{item.emoji}</span>{item.label}</a>)}
      </div>
      <div className={styles.chips} role="group" aria-label="분류">
        {REFERENCE_CHIPS.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={chip === item.id} onClick={() => setChip(item.id)} data-explore-chip={item.id}>
          <span className={styles.chipEmoji} aria-hidden="true">{item.emoji}</span>{item.label}
        </button>)}
      </div>
      {tasks.length ? <ul className={styles.list} data-explore-list={chip}>{tasks.map((task) => {
        const href = referenceStartHref(task);
        return <li key={task.id} className={styles.row} data-explore-task={task.id} data-state={href ? "ready" : "soon"}>
          <span className={styles.icon} aria-hidden="true" data-explore-icon="">{task.emoji}</span>
          <div className={styles.body}>
            <strong className={styles.title} data-explore-title="">{task.title}</strong>
            <p className={styles.line} data-explore-line="">{task.line}</p>
            <div className={styles.meta} style={{ pointerEvents: "auto" }}>
              <small className={styles.tools} data-explore-tools="">{task.tools.map((tool) => EXPLORE_TOOLS[tool].label).join(" · ")}</small>
              {href ? <a href={href} className={styles.start} aria-label={`${task.title} 시작`} data-explore-start="">시작</a> : <StatusBadge tone="neutral">준비 중</StatusBadge>}
            </div>
          </div>
        </li>;
      })}</ul> : <p className={styles.empty}>이 분류에는 지금 바로 되는 일이 없어요. 다른 칩을 눌러 보세요.</p>}
      <section className={tiles.wrap} aria-label="쓸 수 있는 도구" data-explore-builtins="">
        <h2 className={tiles.title}>쓸 수 있는 도구</h2>
        <ul className={tiles.row}>{BUILTIN_TILES.map((tile) => <li key={tile.ref} className={tiles.item} data-builtin-tile={tile.ref}>
          <span className={tiles.tile} style={{ background: tile.bg }} aria-hidden="true">{tile.glyph}</span>
          <span className={tiles.label}>{tile.label}</span>
        </li>)}</ul>
      </section>
    </div>
  </TalkSideScreen>;
}
