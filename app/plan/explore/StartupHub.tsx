"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { HUB_CASES } from "../../../lib/startup-hub/cases";
import { HUB_INVESTORS, HUB_INVESTORS_SOURCE, HUB_INVEST_NOW, HUB_INVEST_PLACES, HUB_INVEST_SECTORS, HUB_INVEST_STATS, HUB_INVEST_STEPS, HUB_INVEST_YEARS, hubInvestorRegions } from "../../../lib/startup-hub/invest";
import { HUB_CLASSES, HUB_NUMBERS, HUB_PAPERS } from "../../../lib/startup-hub/learn";
import type { HubLessonView } from "../../../lib/startup-hub/lessons";
import { HUB_CASE_KINDS, HUB_TEXT as TEXT, hubFresh, hubSourceLine, hubTabOf, hubTabs, type HubTab } from "../../../lib/startup-hub/text";
import type { HubCase, HubSource, HubStat } from "../../../lib/startup-hub/types";
import { kstToday } from "../../../lib/startup-info/domain";
import { EXPLORE_STARTUP_HASH } from "../../../lib/explore/tasks";
import { fieldTag, orderByTaste, stageTag, topicTag } from "../../../lib/explore/taste";
import ExploreBar, { ExploreOthers, type BarProps } from "./ExploreBar";
import StartupInfoSection from "./StartupInfoSection";
import type { TasteBox } from "./use-taste";
import styles from "./hub.module.css";

/*
 * 찾아보기의 세 번째 보기 '창업 정보' — 네 칸(2026-12-25 사장님 "최신사업정보부터 … 최근성공한 스타트업사례 … 기초교육공부 … 철저하게 검증적으로").
 *   지원사업   정부 공고(StartupInfoSection — 서버가 켜짐이라고 할 때만) · 나머지 셋은 확인된 자료 표(lib/startup-hub)만 그린다. 지어낸 줄 없음
 *   모든 사실에 출처 한 줄(이름 · 자료 날짜 · 우리가 확인한 날)과 원문 링크가 붙는다. 실제 회사의 사진은 쓰지 않는다 — 큰 글자가 표지다
 *   순서는 맞춤(use-taste.ts) — 배운 것이 없으면 표의 순서 그대로
 * 글은 모두 lib/startup-hub/text.ts. 규칙 시험: scripts/startup-hub.test.ts · 모양 lib/look/editorial.json
 */
type Props = { support: boolean; lessons: readonly HubLessonView[]; taste: TasteBox; /** 내 조건에서 고른 말 */ fit: string; onFit(): void; onTask(id: string): void };

const Source = ({ source }: { source: HubSource }) => <p className={styles.source} data-hub-source="">
  <span>{hubSourceLine(source)}</span><a href={source.url} target="_blank" rel="noopener noreferrer">{TEXT.original}</a>
</p>;
const Stats = ({ items }: { items: readonly HubStat[] }) => <ul className={styles.stats}>{items.map((item) => <li key={item.id} data-hub-stat={item.id}>
  <b>{item.value}</b><span>{item.label}</span>{item.note ? <small>{item.note}</small> : null}<Source source={item.source} />
</li>)}</ul>;
const Section = ({ title, line, children }: { title: string; line?: string; children: ReactNode }) => <section className={styles.block}><h2>{title}</h2>{line ? <p className={styles.sub}>{line}</p> : null}{children}</section>;

export default function StartupHub({ support, lessons, taste, fit, onFit, onTask }: Props) {
  const [tab, setTab] = useState<HubTab>(support ? "support" : "cases");
  useEffect(() => {
    const sync = () => setTab(hubTabOf(window.location.hash, support));
    sync(); window.addEventListener("hashchange", sync);
    return () => window.removeEventListener("hashchange", sync);
  }, [support]);
  const pick = (next: HubTab) => {
    setTab(next);
    const { pathname, search } = window.location;
    window.history.replaceState(window.history.state, "", `${pathname}${search}${EXPLORE_STARTUP_HASH}/${next}`);
  };
  const bar: BarProps = { name: TEXT.tabs, parts: hubTabs(support).map((item) => ({ ...item, mark: { "data-hub-tab": item.id } })), part: tab, onPart: (id) => pick(id as HubTab), fit, onFit };
  return <div className={styles.hub} data-startup-hub={tab}>
    {tab === "invest" || tab === "learn" ? <ExploreBar {...bar} /> : null}
    {tab === "support" ? <StartupInfoSection profile={taste.profile} bar={bar} /> : tab === "cases" ? <Cases taste={taste} bar={bar} onTask={onTask} /> : tab === "invest" ? <Invest today={kstToday(taste.now)} /> : <Learn lessons={lessons} taste={taste} onTask={onTask} />}
    <ExploreOthers parts={bar.parts} part={tab} onPart={bar.onPart} />
  </div>;
}

/** 성공 사례 — 맨 앞 하나는 크게(숫자가 표지), 나머지는 줄 */
function Cases({ taste, bar, onTask }: { taste: TasteBox; bar: BarProps; onTask(id: string): void }) {
  const [kind, setKind] = useState<HubCase["kind"] | "all">("all");
  const [open, setOpen] = useState<string | null>(null);
  const items = useMemo(() => orderByTaste(hubFresh(HUB_CASES, kstToday(taste.now)).filter((item) => kind === "all" || item.kind === kind), (item) => [fieldTag(item.field)], taste.settled, taste.profile, taste.now), [kind, taste.settled, taste.profile, taste.now]);
  const [lead, ...rest] = items;
  const pickKind = (next: HubCase["kind"] | "all") => { setKind(next); setOpen(null); };
  const kindName = (item: HubCase) => [HUB_CASE_KINDS.find((row) => row.id === item.kind)?.label, item.place].filter(Boolean).join(" · ");
  const facts = (item: HubCase) => <>
    {item.facts.length ? <ul className={styles.facts}>{item.facts.map((line) => <li key={line}>{line}</li>)}</ul> : null}
    {item.caution || item.kind === "listed" ? <p className={styles.caution}>{item.caution ?? TEXT.listedNote}</p> : null}
    <Source source={item.source} />
    {item.todo ? <button type="button" className={styles.action} onClick={() => onTask(item.todo!)} data-hub-todo={item.todo}>{TEXT.askThis}</button> : null}
  </>;
  return <div role="group" aria-label={TEXT.caseList} data-hub-cases="">
    <ExploreBar {...bar} count={items.length} onReset={() => pickKind("all")} picks={[{ id: "kind", label: TEXT.kind, value: kind, any: true, mark: { "data-hub-kinds": "" }, options: HUB_CASE_KINDS, set: (value) => pickKind(value as HubCase["kind"] | "all") }]} />
    {lead ? <article className={styles.lead} data-hub-case={lead.id}>
      <p className={styles.kicker}>{kindName(lead)}</p>
      <p className={styles.figure}><b>{lead.figure.value}</b><span>{lead.figure.label}</span></p>
      <h2>{lead.name}</h2>
      <p className={styles.line}>{lead.line}</p>
      {facts(lead)}
    </article> : null}
    <ul className={styles.rows}>{rest.map((item) => <li key={item.id} data-hub-case={item.id}>
      <details open={open === item.id} onToggle={(event) => { const now = event.currentTarget.open; if (now) { setOpen(item.id); taste.learn([fieldTag(item.field)]); taste.read(`case-${item.id}`); } else setOpen((old) => (old === item.id ? null : old)); }}>
        <summary><span className={styles.rowMain}><strong>{item.name}</strong><span>{item.line}</span></span><span className={styles.rowSide}><b>{item.figure.value}</b><span>{item.figure.label}</span></span></summary>
        <div className={styles.inside}>{facts(item)}</div>
      </details>
    </li>)}</ul>
  </div>;
}

/** 돈이 간 곳 — 숫자 하나가 먼저, 막대는 여섯 해, 표는 다섯 업종. 권하거나 이어 주는 단추는 없다 */
function Invest({ today }: { today: string }) {
  const [region, setRegion] = useState("");
  const [all, setAll] = useState(false);
  const top = Math.max(...HUB_INVEST_YEARS.map((item) => item.value));
  const regions = useMemo(() => hubInvestorRegions(), []);
  const now = hubFresh([HUB_INVEST_NOW], today)[0], stats = hubFresh(HUB_INVEST_STATS, today), investors = hubFresh([{ source: HUB_INVESTORS_SOURCE }], today).length > 0, places = hubFresh(HUB_INVEST_PLACES, today);
  const list = HUB_INVESTORS.filter((item) => !region || item.region === region);
  const shown = all ? list : list.slice(0, 8);
  return <div role="group" aria-label={hubTabs(true)[2].label} data-hub-invest="">
    {now ? <><header className={styles.big}><p>{now.label}</p><b>{now.value}</b><span>{now.change}</span></header>
    <Section title={TEXT.yearTitle}>
      <ol className={styles.bars} aria-label={`${TEXT.yearTitle}(${TEXT.yearUnit})`}>{HUB_INVEST_YEARS.map((item) => <li key={item.year}>
        <span className={styles.barValue}>{item.value}</span><i style={{ height: `${Math.round((item.value / top) * 96)}px` }} aria-hidden="true" /><span>{item.year}</span>{item.partial ? <small>{item.partial}</small> : null}
      </li>)}</ol>
      <p className={styles.unit}>{TEXT.yearUnit}</p>
      <Source source={now.source} />
    </Section>
    <Section title={TEXT.sectorTitle} line={TEXT.sectorNote}>
      <table className={styles.table}><tbody>{HUB_INVEST_SECTORS.map((item) => <tr key={item.name}><th scope="row">{item.name}<small>{item.say}</small></th><td><b>{(item.value / 10_000).toFixed(1)}조 원</b><small>{item.share}</small></td></tr>)}</tbody></table>
      <Source source={now.source} />
    </Section></> : null}
    {stats.length ? <Section title={TEXT.statTitle}><Stats items={stats} /></Section> : null}
    <Section title={TEXT.stepTitle}><ol className={styles.steps}>{HUB_INVEST_STEPS.map((item) => <li key={item.id}><strong>{item.title}</strong><span>{item.line}</span></li>)}</ol></Section>
    {investors ? <Section title={TEXT.whoTitle} line={TEXT.whoLine(HUB_INVESTORS.length)}>
      <label className={styles.select}><span>{TEXT.region}</span><select value={region} onChange={(event) => { setRegion(event.target.value); setAll(false); }} data-hub-region=""><option value="">{TEXT.all}</option>{regions.map((item) => <option key={item.region} value={item.region}>{`${item.region} ${item.count}`}</option>)}</select></label>
      <ul className={styles.names} data-hub-investors={list.length}>{shown.map((item) => <li key={item.name}><strong>{item.name}</strong><span>{[item.kind, item.region, ...item.fields].join(" · ")}</span></li>)}</ul>
      {list.length > 8 ? <button type="button" className={styles.action} onClick={() => setAll(!all)} data-hub-more="">{all ? TEXT.fold : `${TEXT.more} ${list.length - 8}`}</button> : null}
      <Source source={HUB_INVESTORS_SOURCE} />
      {places.map((item) => <a key={item.id} className={styles.place} href={item.url} target="_blank" rel="noopener noreferrer"><strong>{item.name}</strong><span>{item.line}</span></a>)}
    </Section> : null}
    <p className={styles.note} data-hub-invest-note="">{TEXT.investNote}</p>
  </div>;
}

/** 배우기 — 확인된 답 일곱 · 공식 숫자 · 논문 · 무료 강의 */
function Learn({ lessons, taste, onTask }: { lessons: readonly HubLessonView[]; taste: TasteBox; onTask(id: string): void }) {
  const [open, setOpen] = useState<string | null>(null);
  const today = kstToday(taste.now), numbers = hubFresh(HUB_NUMBERS, today), classes = hubFresh(HUB_CLASSES, today);
  const papers = useMemo(() => orderByTaste(hubFresh(HUB_PAPERS, today), (item) => [stageTag(item.stage)], taste.settled, taste.profile, taste.now), [taste.settled, taste.profile, taste.now]);
  const [all, setAll] = useState(false);
  const isRead = (id: string) => taste.taste.r.includes(id);
  return <div role="group" aria-label={hubTabs(true)[3].label} data-hub-learn="">
    {lessons.length ? <Section title={TEXT.lessonTitle}>
      <ol className={styles.lessons}>{lessons.map((item, index) => <li key={item.id} data-hub-lesson={item.id} data-read={isRead(`lesson-${item.id}`) ? "" : undefined}>
        <details open={open === item.id} onToggle={(event) => { const now = event.currentTarget.open; if (now) { setOpen(item.id); taste.read(`lesson-${item.id}`); taste.learn([topicTag("learn"), stageTag(item.stage)]); } else setOpen((old) => (old === item.id ? null : old)); }}>
          <summary><span className={styles.no} aria-hidden="true">{index + 1}</span><strong>{item.title}</strong><span className={styles.min}>{isRead(`lesson-${item.id}`) ? TEXT.read : TEXT.minutes(item.minutes)}</span></summary>
          <div className={styles.inside}>
            <p className={styles.answer}>{item.answer}</p>
            <p className={styles.source} data-hub-source=""><span>{`${item.source.title} · ${TEXT.checked(item.checkedAt.replaceAll("-", "."))}`}</span><a href={item.source.url} target="_blank" rel="noopener noreferrer">{TEXT.original}</a></p>
            {item.todo ? <button type="button" className={styles.action} onClick={() => onTask(item.todo!)} data-hub-todo={item.todo}>{TEXT.askThis}</button> : null}
          </div>
        </details>
      </li>)}</ol>
    </Section> : null}
    {numbers.length ? <Section title={TEXT.numberTitle}><Stats items={numbers} /></Section> : null}
    {papers.length ? <Section title={TEXT.paperTitle}>
      <ul className={styles.papers}>{(all ? papers : papers.slice(0, 4)).map((item) => <li key={item.id} data-hub-paper={item.id}>
        <h3>{item.title}</h3>
        <p className={styles.line}>{item.line}</p>
        {item.caution ? <p className={styles.caution}>{item.caution}</p> : null}
        <p className={styles.source} data-hub-source=""><span>{item.cite}</span><a href={item.source.url} target="_blank" rel="noopener noreferrer" onClick={() => taste.read(`paper-${item.id}`)}>{TEXT.original}</a></p>
      </li>)}</ul>
      {papers.length > 4 ? <button type="button" className={styles.action} onClick={() => setAll(!all)} data-hub-more="">{all ? TEXT.fold : `${TEXT.more} ${papers.length - 4}`}</button> : null}
    </Section> : null}
    {classes.length ? <Section title={TEXT.classTitle}>{classes.map((item) => <a key={item.id} className={styles.place} href={item.url} target="_blank" rel="noopener noreferrer"><strong>{item.name}</strong><span>{item.line}</span></a>)}</Section> : null}
  </div>;
}
