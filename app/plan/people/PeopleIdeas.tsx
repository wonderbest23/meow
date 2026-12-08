"use client";

import { useState } from "react";
import { TalkSheet } from "../../../components/talk-sheet";
import { IDEAS_TEXT, IDEA_CATEGORIES, IDEA_TAGS, groupShown, ideaGroups, ideaTagLine, ideasBy, moveSplitItem, type IdeaBlock, type IdeaCategoryId, type IdeaTagId, type PeopleIdea } from "../../../lib/people/ideas";
import styles from "./people-ideas.module.css";

/*
 * 직원 연결 아이디어 시안 — 목록 · 글 · 예시 값은 lib/people/ideas.ts 한 곳(한 덩어리를 지우면 카드가 사라진다). 이 파일은 그리기만 한다.
 * 스위치(PEOPLE_IDEAS_ENABLED)가 꺼져 있으면 아무것도 그리지 않는다(PeopleIdeasSlot). 서버 · 저장 · 실제 AI · 발송 없음 — 누른 것은 이 화면 안에서만 바뀐다.
 * 갈래 칩(전체 + IDEA_CATEGORIES · 가로로 밀기)이 먼저, 꼬리표 칩(옅은 칩)이 둘째 줄. 머리 숫자 = 고른 결과 수. '전체' 면 갈래 이름 아래 묶음마다 3장 + [더 보기].
 * 생김새는 사람 탭 · 시트 실측 값 대입(people-ideas.module.css). 시험: scripts/people-ideas.test.ts · scripts/ui-rules.d/people-ideas.mjs
 */
export function PeopleIdeasSlot({ on }: { on: boolean }) {
  return on ? <PeopleIdeas /> : null;
}

function PeopleIdeas() {
  const [category, setCategory] = useState<IdeaCategoryId | null>(null);
  const [tag, setTag] = useState<IdeaTagId | null>(null);
  const [opened, setOpened] = useState<Partial<Record<IdeaCategoryId, boolean>>>({});
  const [open, setOpen] = useState<PeopleIdea | null>(null);
  const picked = ideasBy({ category, tag });
  const groups = ideaGroups({ category, tag });
  return <>
    <section className={styles.wrap} data-people-ideas="" aria-label={IDEAS_TEXT.title}>
      <h2 className={styles.head}><span>{IDEAS_TEXT.title}</span><span className={styles.count} data-people-ideas-count="">{picked.length}</span></h2>
      <div className={`${styles.chips} ${styles.scroll}`} role="group" aria-label={IDEAS_TEXT.category} data-people-idea-cats="">
        <button type="button" className={styles.chip} aria-pressed={category === null} onClick={() => setCategory(null)} data-people-idea-cat="all">{IDEAS_TEXT.all}</button>
        {IDEA_CATEGORIES.map((item) => <button key={item.id} type="button" className={styles.chip} aria-pressed={category === item.id} onClick={() => setCategory(item.id)} data-people-idea-cat={item.id}>{item.label}</button>)}
      </div>
      <div className={styles.chips} role="group" aria-label={IDEAS_TEXT.filter}>
        <button type="button" className={`${styles.chip} ${styles.soft}`} aria-pressed={tag === null} onClick={() => setTag(null)} data-people-idea-filter="all">{IDEAS_TEXT.all}</button>
        {IDEA_TAGS.map((item) => <button key={item.id} type="button" className={`${styles.chip} ${styles.soft}`} aria-pressed={tag === item.id} onClick={() => setTag(item.id)} data-people-idea-filter={item.id}>{item.short}</button>)}
      </div>
      {picked.length === 0 && <p className={styles.none} data-people-ideas-none="">{IDEAS_TEXT.none}</p>}
      {groups.map((group) => {
        const all = category !== null || Boolean(opened[group.category.id]);
        const rest = group.ideas.length - groupShown(group.ideas, false).length;
        return <div key={group.category.id} className={styles.groupBox} data-people-idea-group={group.category.id}>
          {category === null && <h3 className={styles.group}>{group.category.label} <span className={styles.count}>{group.ideas.length}</span></h3>}
          {groupShown(group.ideas, all).map((idea) => <IdeaCard key={idea.id} idea={idea} onOpen={setOpen} />)}
          {category === null && rest > 0 && <button type="button" className={`${styles.chip} ${styles.more}`} aria-expanded={all} onClick={() => setOpened((value) => ({ ...value, [group.category.id]: !all }))} data-people-idea-more={group.category.id}>{all ? IDEAS_TEXT.less : `${IDEAS_TEXT.more} ${rest}`}</button>}
        </div>;
      })}
    </section>
    <TalkSheet name="people-idea" title={open?.name ?? ""} open={Boolean(open)} onClose={() => setOpen(null)}>
      {open && <IdeaFirst key={open.id} idea={open} />}
    </TalkSheet>
  </>;
}

function IdeaCard({ idea, onOpen }: { idea: PeopleIdea; onOpen: (idea: PeopleIdea) => void }) {
  return <article className={styles.idea} data-people-idea={idea.id} data-people-idea-category={idea.category}>
    <h3 className={styles.name} data-people-idea-name="">{idea.name}</h3>
    <p className={styles.line}>{idea.line}</p>
    <p className={styles.when}>{IDEAS_TEXT.whenLabel} · {idea.when}</p>
    <div className={styles.foot}>
      <span className={styles.tag} data-people-idea-tag={idea.tag}>{ideaTagLine(idea)}</span>
      <button type="button" className={styles.open} onClick={() => onOpen(idea)} data-people-idea-open={idea.id}>{IDEAS_TEXT.open}</button>
    </div>
  </article>;
}

/** 아이디어의 첫 화면 — 조각(IdeaBlock)을 차례로 그리고 맨 아래 큰 단추 하나. 단추는 시안 안내 한 줄만 보인다 */
function IdeaFirst({ idea }: { idea: PeopleIdea }) {
  const [pressed, setPressed] = useState(false);
  return <div className={styles.first} data-people-idea-first={idea.id}>
    <p className={styles.note}>{idea.first.note}</p>
    {idea.first.blocks.map((block, index) => <Block key={index} block={block} />)}
    <button type="button" className={styles.action} onClick={() => setPressed(true)} data-people-idea-action="">{idea.first.action}</button>
    <p className={styles.draft} role="status" data-people-idea-draft="">{pressed ? IDEAS_TEXT.draft : ""}</p>
  </div>;
}

function Block({ block }: { block: IdeaBlock }) {
  const title = "title" in block && block.title ? <p className={styles.blockTitle}>{block.title}</p> : null;
  if (block.kind === "list") return <div className={styles.block} data-idea-block="list">{title}
    <ul className={styles.rows}>{block.rows.map((row) => <li key={row.label} className={styles.row}><span className={styles.rowLabel}>{row.label}</span>{row.value && <span className={styles.rowValue}>{row.value}</span>}</li>)}</ul>
  </div>;
  if (block.kind === "steps") return <div className={styles.block} data-idea-block="steps">{title}
    <ol className={styles.rows}>{block.steps.map((step, index) => <li key={step} className={`${styles.row} ${styles.step}`}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span className={styles.rowLabel}>{step}</span></li>)}</ol>
  </div>;
  if (block.kind === "message") return <div className={styles.block} data-idea-block="message">{title}<p className={styles.message}>{block.text}</p></div>;
  if (block.kind === "picks") return <Picks block={block} />;
  if (block.kind === "toggles") return <Toggles block={block} />;
  return <Split block={block} />;
}

function Picks({ block }: { block: Extract<IdeaBlock, { kind: "picks" }> }) {
  const [on, setOn] = useState(block.on);
  return <div className={styles.block} data-idea-block="picks">
    <p className={styles.blockTitle}>{block.title}</p>
    <div className={styles.chips} role="group" aria-label={block.title}>
      {block.options.map((option, index) => <button key={option} type="button" className={styles.chip} aria-pressed={on === index} onClick={() => setOn(index)}>{option}</button>)}
    </div>
  </div>;
}

function Toggles({ block }: { block: Extract<IdeaBlock, { kind: "toggles" }> }) {
  const [rows, setRows] = useState(block.rows);
  return <div className={styles.block} data-idea-block="toggles">
    {block.title && <p className={styles.blockTitle}>{block.title}</p>}
    <div className={styles.rows}>
      {rows.map((row, index) => <button key={row.label} type="button" className={styles.row} aria-pressed={row.on} onClick={() => setRows((value) => value.map((item, at) => (at === index ? { ...item, on: !item.on } : item)))}>
        <span className={styles.rowLabel}>{row.label}</span><span className={styles.rowValue}>{row.on ? IDEAS_TEXT.on : IDEAS_TEXT.off}</span>
      </button>)}
    </div>
  </div>;
}

function Split({ block }: { block: Extract<IdeaBlock, { kind: "split" }> }) {
  const [sides, setSides] = useState({ left: block.left.items, right: block.right.items });
  const column = (title: string, items: string[], side: "left" | "right") => <div className={styles.side} data-idea-side={side}>
    <p className={styles.blockTitle}>{title} {items.length}</p>
    {items.map((item) => block.move
      ? <button key={item} type="button" className={styles.row} onClick={() => setSides((value) => moveSplitItem(value, item))} data-idea-move="">{item}</button>
      : <div key={item} className={styles.row}>{item}</div>)}
  </div>;
  return <div className={styles.split} data-idea-block="split">{column(block.left.title, sides.left, "left")}{column(block.right.title, sides.right, "right")}</div>;
}
