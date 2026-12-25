"use client";

import Link from "next/link";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_SORTS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_FUND_NOTE, SHOWCASE_FUND_SORTS, SHOWCASE_MINE_TEXT, SHOWCASE_PURPOSES,
  SHOWCASE_SECTION_TEXT, SHOWCASE_STAGES,
  SHOWCASE_FULL_TEXT, showcaseCampaignFull, showcaseCampaignState, showcaseCategoryLabel, showcaseDaysLeft, showcaseDaysLeftLabel, showcaseDetailHref, showcasePhoto, showcaseStartHref, showcaseStartTotal, showcaseManLabel, showcaseFundLine, showcaseFundList, showcaseRaisedPct, showcaseRevenueLabel, showcaseRewardFor,
  type ShowcaseBusiness, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseFundSort, type ShowcasePurpose, type ShowcaseSort, type ShowcaseStage,
} from "../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository, type ShowcasePledge } from "../../../lib/explore/showcase-store";
import { OPEN_TEXT, sampleFrom } from "../../../lib/open/open-config";
import { EXPLORE_MINE_HASH, EXPLORE_PEOPLE_HASH, EXPLORE_VIEW_HASH } from "../../../lib/explore/tasks";
import { fieldTag, orderByTaste, stageTag } from "../../../lib/explore/taste";
import { HUB_TEXT } from "../../../lib/startup-hub/text";
import { SHOWCASE_LIST_STATE_KEY, SHOWCASE_PAGE as PAGE, parseShowcaseListState, showcaseDay, type ShowcaseListState } from "../../../lib/explore/showcase-view";
import OpenList from "./OpenList";
import { keepFrom } from "./use-open";
import type { TasteBox } from "./use-taste";
import styles from "./showcase.module.css";

/*
 * 찾아보기의 '사업 구경' 보기 — 오늘창업이 만든 예시 사업(목업). 누르면 상세(/plan/explore/showcase/<id>). 모양은 나노바나나 3 시안(lib/look/editorial.json).
 *   맨 위     쓰임 세 가지(글자 탭): 아이디어 얻기(모든 사업) · 펀딩(열린 예시 모집만 — 보상형 하나) ·
 *             내 참여 · 저장(이 기기에서 예시로 참여한 사업 — 금액 · 보상 · 상태 · 합계, 저장한 사업. 주소 #showcase/mine)
 *             사람들(사람들이 올린 사업 — OpenList.tsx · 스위치 OPEN_BUSINESSES_ENABLED 가 켜졌을 때만. 주소 #showcase/people)
 *   첫 사업   큰 사진 + 이름 + 한 줄 + 시작 비용 · 매출 + [가져와서 고치기](그 사업 번호로 대화를 연다)
 *   나머지    작은 사진 72 + 이름 / 한 줄 / 시작 비용 · 매출 (펀딩은 모은 돈 막대 + % · 남은 날) / 흐린 줄
 *   고르기    업종 · 단계 · 시작 비용 · 정렬 한 줄(네이티브 select) · 펀딩은 마감 임박순 · 많이 모인 순
 *   순서      인기순일 때 맞춤(lib/explore/taste.ts) — 이 기기에서 본 업종이 먼저, 다섯 번째마다 안 본 업종 하나
 *   모든 줄에 '예시' · 머리에 '오늘창업이 예시로 만든 사업이에요 · 사진은 AI로 그렸어요'(사업 · 숫자 · 사진 모두 지어낸 것)
 * 고른 칸 · 칩 · 펼친 수 · 스크롤 자리는 이 탭(세션 저장소)에 남긴다 — 상세에서 ← 로 돌아오면 보던 그대로(lib/explore/showcase-view.ts)
 * 자료는 저장소(lib/explore/showcase-store.ts) · 자료 함수(lib/explore/showcase-data.ts)로 읽는다 — 지금은 목업 + 이 기기 저장.
 * 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/ui-rules.mjs '사업 구경' · scripts/ui-rules.d/showcase-frame.mjs · showcase-press.mjs
 */
type Chip = "all" | ShowcaseCategoryId;
type Row = { business: ShowcaseBusiness; cheers: number };
const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;

function readListState(): ShowcaseListState | null {
  try { return parseShowcaseListState(window.sessionStorage.getItem(SHOWCASE_LIST_STATE_KEY)); } catch { return null; }
}
function writeListState(state: ShowcaseListState) {
  try { window.sessionStorage.setItem(SHOWCASE_LIST_STATE_KEY, JSON.stringify(state)); } catch { /* 저장 칸이 막힌 브라우저 — 돌아오면 처음 모양 */ }
}

export default function ShowcaseSection({ taste, people = false }: { taste: TasteBox; /** 사람들 칸이 있는가(서버가 넘긴다) */ people?: boolean }) {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const [purpose, setPurpose] = useState<ShowcasePurpose>("idea");
  const [onPeople, setOnPeople] = useState(false);
  const [chip, setChip] = useState<Chip>("all");
  const [stage, setStage] = useState<ShowcaseStage | "all">("all");
  const [cost, setCost] = useState<ShowcaseCostBand | "all">("all");
  const [sort, setSort] = useState<ShowcaseSort>("popular");
  const [fundSort, setFundSort] = useState<ShowcaseFundSort>("closing");
  const [shown, setShown] = useState(PAGE);
  const [items, setItems] = useState<Row[] | null>(null);
  const [mine, setMine] = useState<Array<{ business: ShowcaseBusiness; pledge: ShowcasePledge }>>([]);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [restored, setRestored] = useState(false);
  const [now] = useState(() => new Date());
  const root = useRef<HTMLElement | null>(null);
  const pendingScroll = useRef<number | null>(null);

  // 돌아왔을 때 — 이 탭에 남긴 모양을 되살린다. 주소가 #showcase/mine 이면 '내 참여 · 저장' 칸으로
  useEffect(() => {
    const state = readListState();
    if (state) {
      setPurpose(state.purpose); setChip(state.chip === "saved" ? "all" : state.chip as Chip); setStage(state.stage); setCost(state.cost); setSort(state.sort); setFundSort(state.fundSort); setShown(state.shown);
      pendingScroll.current = state.scroll;
    }
    if (window.location.hash.startsWith(EXPLORE_MINE_HASH)) { setPurpose("mine"); pendingScroll.current = null; }
    if (people && window.location.hash.startsWith(EXPLORE_PEOPLE_HASH)) { setOnPeople(true); pendingScroll.current = null; }
    setRestored(true);
  }, [people]);
  const snapshot = useCallback((scroll: number | null): ShowcaseListState => ({ purpose, chip, stage, cost, sort, fundSort, shown, scroll }), [purpose, chip, stage, cost, sort, fundSort, shown]);
  useEffect(() => { if (restored) writeListState(snapshot(null)); }, [restored, snapshot]);
  // '내 참여 · 저장'에서 다른 칸으로 옮기면 주소도 #showcase 로(새로 고침해도 고른 칸 그대로)
  useEffect(() => {
    if (!restored) return;
    const { pathname, search, hash } = window.location;
    const want = onPeople ? EXPLORE_PEOPLE_HASH : purpose === "mine" ? EXPLORE_MINE_HASH : EXPLORE_VIEW_HASH;
    if (hash.startsWith("#showcase") && hash !== want) window.history.replaceState(window.history.state, "", `${pathname}${search}${want}`);
  }, [restored, purpose, onPeople]);

  useEffect(() => {
    if (!restored) return;
    let live = true;
    (async () => {
      try {
        const marks = await repo.marks();
        const pledges = await repo.pledges();
        const list = purpose === "fund"
          ? showcaseFundList({ sort: fundSort }, now)
          : purpose === "mine"
            ? (await repo.list({})).filter((business) => marks.saved.includes(business.id))
            : await repo.list({ category: chip, stage, cost, sort });
        const rows = await Promise.all(list.map(async (business) => ({ business, cheers: await repo.cheers(business) })));
        if (live) { setMine(pledges); setItems(rows); setFailed(false); }
      } catch {
        if (live) { setFailed(true); setItems([]); }
      }
    })();
    return () => { live = false; };
  }, [repo, restored, purpose, chip, stage, cost, sort, fundSort, now, tries]);

  // 상세에서 돌아온 뒤 — 목록이 그려지면 보던 스크롤 자리로 한 번
  useEffect(() => {
    if (items === null || pendingScroll.current === null) return;
    const scroller = root.current?.closest("[data-side-screen]");
    if (scroller) scroller.scrollTop = pendingScroll.current;
    pendingScroll.current = null;
  }, [items]);
  // 상세로 갈 때 — 지금 스크롤 자리까지 남긴다
  const leave = () => writeListState(snapshot(root.current?.closest("[data-side-screen]")?.scrollTop ?? 0));
  const tagsOf = (business: ShowcaseBusiness) => [fieldTag(business.category), stageTag(business.stage)];
  const ordered = useMemo(() => (items && purpose === "idea" && sort === "popular" ? orderByTaste(items, (row) => tagsOf(row.business), taste.settled, taste.profile, taste.now) : items), [items, purpose, sort, taste.settled, taste.profile, taste.now]);

  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setShown(PAGE); };
  const reset = () => { setChip("all"); setStage("all"); setCost("all"); setShown(PAGE); };
  const picks = [
    { id: "category", label: SHOWCASE_SECTION_TEXT.categories, value: chip, any: true, options: SHOWCASE_CATEGORIES, set: (value: string) => pick(setChip)(value as Chip) },
    { id: "stage", label: SHOWCASE_SECTION_TEXT.stage, value: stage, any: true, options: SHOWCASE_STAGES, set: (value: string) => pick(setStage)(value as ShowcaseStage | "all") },
    { id: "cost", label: SHOWCASE_SECTION_TEXT.cost, value: cost, any: true, options: SHOWCASE_COST_BANDS, set: (value: string) => pick(setCost)(value as ShowcaseCostBand | "all") },
    { id: "sort", label: SHOWCASE_SECTION_TEXT.sort, value: sort, any: false, options: SHOWCASE_SORTS, set: (value: string) => pick(setSort)(value as ShowcaseSort) },
  ];
  const pledgeOf = (id: string) => mine.find((item) => item.business.id === id)?.pledge ?? null;

  const photo = (business: ShowcaseBusiness, lead = false) => <img className={lead ? styles.leadPhoto : styles.photo} src={showcasePhoto(business.id)} alt="" width={lead ? 716 : 72} height={lead ? 537 : 72} loading={lead ? "eager" : "lazy"} decoding="async" data-showcase-cover="" />;
  const money = (business: ShowcaseBusiness) => <span className={styles.facts}><span>{SHOWCASE_SECTION_TEXT.start} <b>{showcaseManLabel(showcaseStartTotal(business.note))}</b></span><span>{showcaseRevenueLabel(business.revenue)}</span></span>;
  const go = (business: ShowcaseBusiness) => { leave(); taste.learn(tagsOf(business)); };

  const card = ({ business, cheers }: Row, fund: boolean, lead = false) => {
    const campaign = fund ? business.campaign : undefined;
    const days = campaign ? showcaseDaysLeft(campaign, now) : null;
    const pledge = fund ? pledgeOf(business.id) : null;
    const start = lead ? showcaseStartHref(business.id) : null;
    return <li key={business.id} className={lead ? styles.leadItem : undefined}>
      <Link href={showcaseDetailHref(business.id)} onClick={() => go(business)} className={lead ? styles.lead : styles.card} data-showcase-card={business.id} data-stage={business.stage} data-days-left={days ?? undefined}>
        {photo(business, lead)}
        <span className={styles.cardBody}>
          <strong className={styles.name}>{business.name}</strong>
          <span className={styles.line} data-showcase-line="">{business.line}</span>
          {campaign ? <>
            <span className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, showcaseRaisedPct(campaign))}%` }} /></span>
            <span className={styles.facts}><span><b>{showcaseRaisedPct(campaign)}%</b> · {showcaseCampaignFull(campaign) ? SHOWCASE_FULL_TEXT.state : showcaseDaysLeftLabel(days ?? 0)}</span><span>{showcaseFundLine(campaign)}</span></span>
            {pledge ? <span className={styles.facts} data-showcase-card-pledge=""><b>{SHOWCASE_MINE_TEXT.mine(won(pledge.amount))}</b></span> : null}
          </> : money(business)}
          <span className={styles.meta}><span data-showcase-example-mark="">예시</span> · {showcaseCategoryLabel(business.category)} · {business.region} · 응원 {cheers.toLocaleString("ko-KR")}</span>
        </span>
      </Link>
      {start ? <Link href={start} className={styles.take} onClick={() => { leave(); taste.learn(tagsOf(business), "start"); keepFrom({ id: sampleFrom(business.id), name: business.name }); }} data-showcase-take={business.id}>{HUB_TEXT.take}</Link> : null}
    </li>;
  };

  const total = mine.reduce((sum, item) => sum + item.pledge.amount, 0);
  const openCount = mine.filter((item) => item.business.campaign && showcaseCampaignState(item.business.campaign, now).open).length;

  return <section ref={root} className={styles.section} id="showcase" data-showcase-section="" aria-label={SHOWCASE_SECTION_TEXT.purpose}>
    <div className={styles.tabs} role="group" aria-label={SHOWCASE_SECTION_TEXT.purpose} data-showcase-purposes="">
      {SHOWCASE_PURPOSES.map((item, index) => <Fragment key={item.id}>
        <button type="button" aria-pressed={!onPeople && purpose === item.id} onClick={() => { setOnPeople(false); pick(setPurpose)(item.id); }} data-showcase-purpose={item.id}>{item.label}</button>
        {people && index === 0 ? <button type="button" aria-pressed={onPeople} onClick={() => setOnPeople(true)} data-showcase-people="">{OPEN_TEXT.tab}</button> : null}
      </Fragment>)}
    </div>
    {onPeople ? <OpenList taste={taste} /> : <>
    {purpose === "idea" ? <div className={styles.picks} role="group" aria-label={SHOWCASE_SECTION_TEXT.filters}>
      {picks.map((item) => { const now = item.options.find((option) => option.id === item.value); return <label key={item.id} className={styles.pick} data-on={item.any && now ? "" : undefined} data-showcase-filter={item.id}>
        <span aria-hidden="true">{now?.label ?? item.label}</span><ChevronDown aria-hidden="true" />
        <select aria-label={item.label} value={item.value} onChange={(event) => item.set(event.target.value)}>{item.any ? <option value="all">{`${item.label} ${SHOWCASE_SECTION_TEXT.all}`}</option> : null}{item.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
      </label>; })}
    </div> : purpose === "fund" ? <div className={styles.picks} role="group" aria-label={SHOWCASE_SECTION_TEXT.fundSorts}>
      {SHOWCASE_FUND_SORTS.map((item) => <button key={item.id} type="button" className={styles.sortText} aria-pressed={fundSort === item.id} onClick={() => pick(setFundSort)(item.id)} data-showcase-fund-sort={item.id}>{item.label}</button>)}
    </div> : null}
    {purpose === "fund" ? <p className={styles.fundNote} data-showcase-fund-note="">{SHOWCASE_FUND_NOTE}</p>
      : purpose === "mine" ? <p className={styles.fundNote} data-showcase-mine-note="">{SHOWCASE_MINE_TEXT.local}</p>
        : <p className={styles.fundNote} data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL} · {HUB_TEXT.photoNote}</p>}

    {failed ? <div className={styles.empty} data-showcase-failed=""><p>{SHOWCASE_MINE_TEXT.failed}</p><button type="button" className={styles.plain} onClick={() => setTries(tries + 1)} data-showcase-retry="">{SHOWCASE_MINE_TEXT.retry}</button></div>
      : ordered === null || items === null ? null
      : purpose === "mine" ? <div className={styles.mine} data-showcase-mine="">
        <h3 className={styles.mineHead}>{SHOWCASE_MINE_TEXT.pledges}</h3>
        {mine.length ? <>
          <p className={styles.mineSum} data-showcase-mine-sum=""><b>{SHOWCASE_MINE_TEXT.sum(mine.length, won(total))}</b><span>{SHOWCASE_MINE_TEXT.split(openCount, mine.length - openCount)}</span></p>
          <ul className={styles.list} data-showcase-mine-list="pledges">{mine.map(({ business, pledge }) => {
            const campaign = business.campaign!;
            const state = showcaseCampaignState(campaign, now);
            return <li key={business.id}>
              <Link href={showcaseDetailHref(business.id)} onClick={leave} className={styles.card} data-showcase-card={business.id} data-showcase-pledge-row={pledge.amount}>
                {photo(business)}
                <span className={styles.cardBody}>
                  <strong className={styles.name}>{business.name}</strong>
                  <span className={styles.facts}><span>{SHOWCASE_MINE_TEXT.row} <b>{won(pledge.amount)}</b></span><span>{showcaseRewardFor(campaign, pledge.amount)?.title}</span></span>
                  <span className={styles.meta} data-showcase-pledge-state={state.open ? "open" : "closed"}><span data-showcase-example-mark="">예시</span> · {state.label} · {SHOWCASE_MINE_TEXT.at(showcaseDay(pledge.at))}</span>
                </span>
              </Link>
            </li>;
          })}</ul>
        </> : <div className={styles.empty} data-showcase-mine-empty="pledges"><p>{SHOWCASE_MINE_TEXT.noPledges}</p><button type="button" className={styles.plain} onClick={() => pick(setPurpose)("fund")} data-showcase-go="fund">{SHOWCASE_MINE_TEXT.toFund}</button></div>}
        <h3 className={styles.mineHead}>{SHOWCASE_MINE_TEXT.saved}</h3>
        {items.length ? <ul className={styles.list} data-showcase-mine-list="saved">{items.map((row) => card(row, false))}</ul>
          : <div className={styles.empty} data-showcase-mine-empty="saved"><p>{SHOWCASE_MINE_TEXT.noSaved}</p><button type="button" className={styles.plain} onClick={() => pick(setPurpose)("idea")} data-showcase-go="idea">{SHOWCASE_MINE_TEXT.toIdea}</button></div>}
      </div>
      : ordered.length ? <>
        <ul className={styles.list} data-showcase-list={purpose}>{ordered.slice(0, shown).map((row, index) => card(row, purpose === "fund", index === 0))}</ul>
        {ordered.length > shown ? <button type="button" className={`${styles.plain} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-showcase-more="">{SHOWCASE_SECTION_TEXT.more} {ordered.length - shown}</button> : null}
      </> : purpose === "fund"
        // 거른 게 없는데 비었다 = 지금 열린 모집이 하나도 없다 → '조건 지우기'는 아무 일도 안 하니 아이디어 얻기로
        ? <div className={styles.empty} data-showcase-fund-none=""><p>{SHOWCASE_SECTION_TEXT.noFund}</p><button type="button" className={styles.plain} onClick={() => pick(setPurpose)("idea")} data-showcase-go="idea">{SHOWCASE_MINE_TEXT.toIdea}</button></div>
        : <div className={styles.empty}><p>{SHOWCASE_SECTION_TEXT.empty}</p><button type="button" className={styles.plain} onClick={reset} data-showcase-reset="">{SHOWCASE_SECTION_TEXT.reset}</button></div>}
    </>}
  </section>;
}
