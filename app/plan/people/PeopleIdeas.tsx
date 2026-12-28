"use client";

import Link from "next/link";
import { useState } from "react";
import { X } from "lucide-react";
import { TalkSheet } from "../../../components/talk-sheet";
import { IDEAS_MIN_HIDDEN, IDEAS_PER_GROUP, IDEAS_TEXT, IDEA_CATEGORIES, IDEA_NEEDS, IDEA_TAGS, groupFolds, groupShown, ideaActionLabel, ideaClosedNeeds, ideaGroups, ideaTagLine, ideasBy, type IdeaBlock, type IdeaCategoryId, type IdeaTagId, type PeopleIdea } from "../../../lib/people/ideas";
import { ideaDefaults, ideaGoHref, ideaStartHref, type IdeaChoice, type IdeaChoices } from "../../../lib/people/idea-start";
import styles from "./people-ideas.module.css";

/*
 * 직원 연결 아이디어 — 목록 · 글 · 보기 값 · 대화 문장은 lib/people/ideas.ts 한 곳(한 덩어리를 지우면 카드가 사라진다). 이 파일은 그리기만 한다.
 * 스위치(PEOPLE_IDEAS_ENABLED)가 꺼져 있으면 아무것도 그리지 않는다(PeopleIdeasSlot). 이 화면은 서버 · AI · 발송을 직접 부르지 않는다 —
 *   큰 단추는 대화로 가는 링크 하나(lib/people/idea-start.ts ideaStartHref — 번호 · 고른 값의 순번만), 둘째 단추는 이 앱의 연결 · 업무 가르치기 화면(ideaGoHref).
 * 갈래 칩(전체 + IDEA_CATEGORIES · 가로로 밀기)이 먼저, 꼬리표 칩(옅은 칩)이 둘째 줄. 머리 숫자 = 고른 결과 수. '전체' 면 갈래 이름 아래 묶음마다 3장 + [더 보기](숨는 장이 3장 이상일 때만).
 * 줄 = 이름 + 한 줄 + [맡기기]. 바로 되는 일에는 표를 달지 않고, 연결 · 법률 확인이 필요한 일에만 표 한 줄(2026-12-29).
 * 첫 화면(시트): 머리(이름 + 닫기) · 안내 · 연결 필요면 필요한 연결 · 법 확인이면 먼저 확인할 것 · 조각(보기 조각엔 '예시') · 맨 아래에 붙은 단추.
 * 생김새는 사람 탭 · 시트 실측 값 대입(people-ideas.module.css). 시험: scripts/people-ideas.test.ts · scripts/ui-rules.d/people-ideas.mjs
 */
export function PeopleIdeasSlot({ on, learn = false }: { on: boolean; learn?: boolean }) {
  return on ? <PeopleIdeas learn={learn} /> : null;
}

function PeopleIdeas({ learn }: { learn: boolean }) {
  const [category, setCategory] = useState<IdeaCategoryId | null>(null);
  const [tag, setTag] = useState<IdeaTagId | null>(null);
  const [opened, setOpened] = useState<Partial<Record<IdeaCategoryId, boolean>>>({});
  const [open, setOpen] = useState<PeopleIdea | null>(null);
  const picked = ideasBy({ category, tag });
  const groups = ideaGroups({ category, tag });
  const close = () => setOpen(null);
  return <>
    <section className={styles.wrap} data-people-ideas="" data-per-group={IDEAS_PER_GROUP} data-min-hidden={IDEAS_MIN_HIDDEN} aria-label={IDEAS_TEXT.title}>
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
        const folds = category === null && groupFolds(group.ideas);
        const rest = group.ideas.length - groupShown(group.ideas, false).length;
        return <div key={group.category.id} className={styles.groupBox} data-people-idea-group={group.category.id}>
          {category === null && <h3 className={styles.group}>{group.category.label} <span className={styles.count}>{group.ideas.length}</span></h3>}
          {groupShown(group.ideas, all).map((idea) => <IdeaCard key={idea.id} idea={idea} onOpen={setOpen} />)}
          {folds && <button type="button" className={`${styles.chip} ${styles.more}`} aria-expanded={all} onClick={() => setOpened((value) => ({ ...value, [group.category.id]: !all }))} data-people-idea-more={group.category.id}>{all ? IDEAS_TEXT.less : `${IDEAS_TEXT.more} ${rest}`}</button>}
        </div>;
      })}
    </section>
    <TalkSheet name="people-idea" title={open?.name ?? ""} open={Boolean(open)} onClose={close} head={open ? <div className={styles.sheetHead}>
      <h2 className={styles.sheetTitle}>{open.name}</h2>
      <button type="button" className={styles.close} aria-label={IDEAS_TEXT.close} onClick={close} data-people-idea-close=""><X aria-hidden="true" /></button>
    </div> : undefined}>
      {open && <IdeaFirst key={open.id} idea={open} learn={learn} />}
    </TalkSheet>
  </>;
}

function IdeaCard({ idea, onOpen }: { idea: PeopleIdea; onOpen: (idea: PeopleIdea) => void }) {
  return <article className={styles.idea} data-people-idea={idea.id} data-people-idea-category={idea.category} data-people-idea-tag={idea.tag}>
    <div className={styles.text}>
      <h3 className={styles.name} data-people-idea-name="">{idea.name}</h3>
      {idea.tag !== "now" && <span className={styles.tag} data-people-idea-need="">{ideaTagLine(idea)}</span>}
    </div>
    <button type="button" className={styles.open} onClick={() => onOpen(idea)} data-people-idea-open={idea.id}>{IDEAS_TEXT.open}</button>
  </article>;
}

/** 아이디어의 첫 화면 — 조각을 차례로 그리고, 고른 값은 큰 단추의 주소(순번)에만 실린다. 맨 아래 단추는 시트 바닥에 붙는다 */
function IdeaFirst({ idea, learn }: { idea: PeopleIdea; learn: boolean }) {
  const [choices, setChoices] = useState<IdeaChoices>(() => ideaDefaults(idea));
  const choose = (index: number) => (value: IdeaChoice) => setChoices((current) => current.map((item, at) => (at === index ? value : item)));
  const go = ideaGoHref(idea.go, { learn });
  const href = ideaStartHref(idea, choices);
  return <div className={styles.first} data-people-idea-first={idea.id}>
    <p className={styles.line}>{idea.line}</p>
    <p className={styles.note}>{idea.first.note}</p>
    {idea.needs?.length ? <Needs idea={idea} /> : null}
    {idea.tag === "law" && idea.checks?.length ? <div className={styles.block} data-idea-checks="">
      <p className={styles.blockTitle}>{IDEAS_TEXT.checksTitle}</p>
      <ol className={styles.rows}>{idea.checks.map((check, index) => <li key={check} className={`${styles.row} ${styles.step}`}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span className={styles.rowLabel}>{check}</span></li>)}</ol>
    </div> : null}
    {idea.first.blocks.map((block, index) => <Block key={index} block={block} value={choices[index]} onChange={choose(index)} />)}
    <div className={styles.dock} data-people-idea-dock="">
      {go && <Link href={go.href} className={styles.second} data-people-idea-go="">{go.label}</Link>}
      <Link href={href} className={styles.action} data-people-idea-action="">{ideaActionLabel(idea)}</Link>
    </div>
  </div>;
}

function Needs({ idea }: { idea: PeopleIdea }) {
  const closed = ideaClosedNeeds(idea);
  return <div className={styles.block} data-idea-needs="">
    <p className={styles.blockTitle}>{IDEAS_TEXT.needsTitle}</p>
    <ul className={styles.rows}>{(idea.needs ?? []).map((id) => <li key={id} className={styles.row} data-idea-need={IDEA_NEEDS[id].open ? "open" : "closed"}>
      <span className={styles.rowLabel}>{IDEA_NEEDS[id].what}</span><span className={styles.rowValue}>{IDEA_NEEDS[id].open ? IDEAS_TEXT.needOpen : IDEAS_TEXT.needClosed}</span>
    </li>)}</ul>
    {closed.length ? <p className={styles.hint}>{IDEAS_TEXT.needNote}</p> : null}
  </div>;
}

function Title({ text, sample }: { text?: string; sample?: boolean }) {
  if (!text) return null;
  return <p className={styles.blockTitle}>{text}{sample && <span className={styles.sample} data-idea-sample="">{IDEAS_TEXT.sample}</span>}</p>;
}

function Block({ block, value, onChange }: { block: IdeaBlock; value: IdeaChoice | null; onChange: (value: IdeaChoice) => void }) {
  if (block.kind === "list") return <div className={styles.block} data-idea-block="list"><Title text={block.title} sample={block.sample} />
    <ul className={styles.rows}>{block.rows.map((row) => <li key={row.label} className={styles.row}><span className={styles.rowLabel}>{row.label}</span>{row.value && <span className={styles.rowValue}>{row.value}</span>}</li>)}</ul>
  </div>;
  if (block.kind === "steps") return <div className={styles.block} data-idea-block="steps"><Title text={block.title} sample={block.sample} />
    <ol className={styles.rows}>{block.steps.map((step, index) => <li key={step} className={`${styles.row} ${styles.step}`}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span className={styles.rowLabel}>{step}</span></li>)}</ol>
  </div>;
  if (block.kind === "message") return <div className={styles.block} data-idea-block="message"><Title text={block.title} sample={block.sample} /><p className={styles.message}>{block.text}</p></div>;
  if (block.kind === "picks") {
    const on = typeof value === "number" ? value : block.on;
    return <div className={styles.block} data-idea-block="picks">
      <Title text={block.title} />
      <div className={styles.chips} role="group" aria-label={block.title}>
        {block.options.map((option, index) => <button key={option} type="button" className={styles.chip} aria-pressed={on === index} onClick={() => onChange(index)}>{option}</button>)}
      </div>
    </div>;
  }
  if (block.kind === "toggles") {
    const on = Array.isArray(value) ? value : block.rows.map((row) => row.on);
    return <div className={styles.block} data-idea-block="toggles">
      <Title text={block.title} />
      <div className={styles.rows}>
        {block.rows.map((row, index) => <button key={row.label} type="button" className={styles.row} aria-pressed={on[index]} onClick={() => onChange(on.map((item, at) => (at === index ? !item : item)))}>
          <span className={styles.rowLabel}>{row.label}</span><span className={styles.rowValue}>{on[index] ? IDEAS_TEXT.on : IDEAS_TEXT.off}</span>
        </button>)}
      </div>
    </div>;
  }
  // 맡기기 판 — 옮기는 판이면 줄을 누를 때마다 반대쪽으로(처음 줄 순서는 그대로 · 고른 값 = 줄마다 오른쪽인가)
  const items = [...block.left.items, ...block.right.items];
  const right = Array.isArray(value) && value.length === items.length ? value : items.map((_, at) => at >= block.left.items.length);
  const column = (title: string, side: "left" | "right") => {
    const mine = items.map((item, at) => ({ item, at })).filter(({ at }) => right[at] === (side === "right"));
    return <div className={styles.side} data-idea-side={side}>
      <p className={styles.blockTitle}>{title} {mine.length}</p>
      {mine.map(({ item, at }) => block.move
        ? <button key={item} type="button" className={styles.row} onClick={() => onChange(right.map((on, index) => (index === at ? !on : on)))} data-idea-move="">{item}</button>
        : <div key={item} className={styles.row}>{item}</div>)}
    </div>;
  };
  return <div className={styles.split} data-idea-block="split">{column(block.left.title, "left")}{column(block.right.title, "right")}</div>;
}
