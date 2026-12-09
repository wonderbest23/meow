"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  SHOWCASE_CAMPAIGN_KIND_LABEL, SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_FUND_KINDS, SHOWCASE_FUND_NOTE, SHOWCASE_FUND_SORTS, SHOWCASE_MINE_TEXT, SHOWCASE_PURPOSES,
  SHOWCASE_SECTION_TEXT, SHOWCASE_SECTION_TITLE, SHOWCASE_STAGES,
  SHOWCASE_FULL_TEXT, showcaseVerb, showcaseCampaignFull, showcaseCampaignState, showcaseCategoryLabel, showcaseCostLabel, showcaseDaysLeft, showcaseDaysLeftLabel, showcaseDetailHref, showcaseFundLine, showcaseFundList, showcasePayback, showcaseRaisedPct, showcaseRevenueLabel, showcaseStageLabel,
  type ShowcaseBusiness, type ShowcaseCampaign, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseFundSort, type ShowcasePurpose, type ShowcaseSort, type ShowcaseStage,
} from "../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository, type ShowcasePledge } from "../../../lib/explore/showcase-store";
import { EXPLORE_MINE_HASH, EXPLORE_VIEW_HASH } from "../../../lib/explore/tasks";
import { SHOWCASE_LIST_STATE_KEY, SHOWCASE_PAGE as PAGE, parseShowcaseListState, showcaseDay, type ShowcaseListState } from "../../../lib/explore/showcase-view";
import explore from "./explore.module.css";
import styles from "./showcase.module.css";
import FundingRealStrip from "../funding/FundingRealStrip";

/*
 * 찾아보기의 '사업 구경' 보기 — '이런 사업은 어때요'(오늘창업이 만든 예시 사업 · 목업). 줄을 누르면 상세(/plan/explore/showcase/<id>).
 *   맨 위     쓰임 세 가지(칩): 아이디어 얻기(모든 사업 — 시작 비용 · 매출로 고르고 상세의 시작 노트대로 따라 한다) · 펀딩 · 투자(열린 모의 모집만) ·
 *             내 참여 · 저장(이 기기에서 모의 투자 · 참여한 사업 — 금액 · 상태 · 합계, 저장한 사업. 주소 #showcase/mine)
 *   줄        [대표 그림 표지 40] 사업 이름 · '예시' / 한 줄 소개 / (아이디어) 시작 비용 · 매출  (펀딩) 모은 돈 막대 + % · 방식 · 남은 날 / 흐린 줄
 *   아이디어  칩 두 줄 — 업종(전체 · 저장함 · 업종) / 단계 · 시작 비용 · 최신순
 *   펀딩      칩 한 줄 — 방식(보상형 · 수익배분형 · 지분형) / 마감 임박순 · 많이 모인 순. 머리에 '모의 모집' 한 줄
 *   모든 줄에 '예시' · 머리에 '오늘창업이 예시로 만든 사업이에요'(사업 · 숫자 모두 지어낸 것)
 * 고른 칸 · 칩 · 펼친 수 · 스크롤 자리는 이 탭(세션 저장소)에 남긴다 — 상세에서 ← 로 돌아오면 보던 그대로(lib/explore/showcase-view.ts)
 * 자료는 저장소(lib/explore/showcase-store.ts) · 자료 함수(lib/explore/showcase-data.ts)로 읽는다 — 지금은 목업 + 이 기기 저장.
 * 틀 안 화면이라 틀 부품만 쓴다(칩 = 찾아보기 칩 · 줄 = 찾아보기 목록 줄 · 표지 = 타일 모서리 16 · 막대 = 사용량 막대).
 * 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/ui-rules.mjs '사업 구경' · scripts/ui-rules.d/showcase-frame.mjs · showcase-press.mjs
 */
type Chip = "all" | "saved" | ShowcaseCategoryId;
type Kind = "all" | ShowcaseCampaign["kind"];
type Row = { business: ShowcaseBusiness; cheers: number };
const won = (value: number) => `${Math.round(value).toLocaleString("ko-KR")}원`;

function readListState(): ShowcaseListState | null {
  try { return parseShowcaseListState(window.sessionStorage.getItem(SHOWCASE_LIST_STATE_KEY)); } catch { return null; }
}
function writeListState(state: ShowcaseListState) {
  try { window.sessionStorage.setItem(SHOWCASE_LIST_STATE_KEY, JSON.stringify(state)); } catch { /* 저장 칸이 막힌 브라우저 — 돌아오면 처음 모양 */ }
}

export default function ShowcaseSection() {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const [purpose, setPurpose] = useState<ShowcasePurpose>("idea");
  const [chip, setChip] = useState<Chip>("all");
  const [stage, setStage] = useState<ShowcaseStage | "all">("all");
  const [cost, setCost] = useState<ShowcaseCostBand | "all">("all");
  const [sort, setSort] = useState<ShowcaseSort>("popular");
  const [kind, setKind] = useState<Kind>("all");
  const [fundSort, setFundSort] = useState<ShowcaseFundSort>("closing");
  const [shown, setShown] = useState(PAGE);
  const [items, setItems] = useState<Row[] | null>(null);
  const [mine, setMine] = useState<Array<{ business: ShowcaseBusiness; pledge: ShowcasePledge }>>([]);
  const [saved, setSaved] = useState<string[]>([]);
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
      setPurpose(state.purpose); setChip(state.chip as Chip); setStage(state.stage); setCost(state.cost); setSort(state.sort); setKind(state.kind); setFundSort(state.fundSort); setShown(state.shown);
      pendingScroll.current = state.scroll;
    }
    if (window.location.hash.startsWith(EXPLORE_MINE_HASH)) { setPurpose("mine"); pendingScroll.current = null; }
    setRestored(true);
  }, []);
  const snapshot = useCallback((scroll: number | null): ShowcaseListState => ({ purpose, chip, stage, cost, sort, kind, fundSort, shown, scroll }), [purpose, chip, stage, cost, sort, kind, fundSort, shown]);
  useEffect(() => { if (restored) writeListState(snapshot(null)); }, [restored, snapshot]);
  // '내 참여 · 저장'에서 다른 칸으로 옮기면 주소도 #showcase 로(새로 고침해도 고른 칸 그대로)
  useEffect(() => {
    if (!restored) return;
    const { pathname, search, hash } = window.location;
    const want = purpose === "mine" ? EXPLORE_MINE_HASH : EXPLORE_VIEW_HASH;
    if (hash.startsWith("#showcase") && hash !== want) window.history.replaceState(window.history.state, "", `${pathname}${search}${want}`);
  }, [restored, purpose]);

  useEffect(() => {
    if (!restored) return;
    let live = true;
    (async () => {
      try {
        const marks = await repo.marks();
        const pledges = await repo.pledges();
        const list = purpose === "fund"
          ? showcaseFundList({ kind, sort: fundSort }, now)
          : purpose === "mine"
            ? (await repo.list({})).filter((business) => marks.saved.includes(business.id))
            : (await repo.list({ category: chip === "all" || chip === "saved" ? "all" : chip, stage, cost, sort })).filter((business) => chip !== "saved" || marks.saved.includes(business.id));
        const rows = await Promise.all(list.map(async (business) => ({ business, cheers: await repo.cheers(business) })));
        if (live) { setSaved(marks.saved); setMine(pledges); setItems(rows); setFailed(false); }
      } catch {
        if (live) { setFailed(true); setItems([]); }
      }
    })();
    return () => { live = false; };
  }, [repo, restored, purpose, chip, stage, cost, sort, kind, fundSort, now, tries]);

  // 상세에서 돌아온 뒤 — 목록이 그려지면 보던 스크롤 자리로 한 번
  useEffect(() => {
    if (items === null || pendingScroll.current === null) return;
    const scroller = root.current?.closest("[data-side-screen]");
    if (scroller) scroller.scrollTop = pendingScroll.current;
    pendingScroll.current = null;
  }, [items]);
  // 상세로 갈 때 — 지금 스크롤 자리까지 남긴다
  const leave = () => writeListState(snapshot(root.current?.closest("[data-side-screen]")?.scrollTop ?? 0));
  // 저장함 칩을 고른 채 저장을 모두 빼고 돌아오면 칩이 사라진다 — 전체로
  useEffect(() => { if (items !== null && chip === "saved" && !saved.length) setChip("all"); }, [items, chip, saved.length]);

  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setShown(PAGE); };
  const reset = () => { setChip("all"); setStage("all"); setCost("all"); setKind("all"); setShown(PAGE); };
  const chips: Array<{ id: Chip; label: string }> = [{ id: "all", label: SHOWCASE_SECTION_TEXT.all }, ...(saved.length ? [{ id: "saved" as const, label: SHOWCASE_SECTION_TEXT.saved }] : []), ...SHOWCASE_CATEGORIES];
  const kinds: Array<{ id: Kind; label: string }> = [{ id: "all", label: SHOWCASE_SECTION_TEXT.all }, ...SHOWCASE_FUND_KINDS];
  const pledgeOf = (id: string) => mine.find((item) => item.business.id === id)?.pledge ?? null;

  const card = ({ business, cheers }: Row, fund: boolean) => {
    const campaign = fund ? business.campaign : undefined;
    const days = campaign ? showcaseDaysLeft(campaign, now) : null;
    const pledge = fund ? pledgeOf(business.id) : null;
    return <li key={business.id}>
      <Link href={showcaseDetailHref(business.id)} onClick={leave} className={styles.card} data-showcase-card={business.id} data-days-left={days ?? undefined}>
        <span className={styles.cover} aria-hidden="true" data-showcase-cover="">{business.emoji}</span>
        <span className={styles.cardBody}>
          <span className={styles.cardTop}><strong className={styles.name}>{business.name}</strong><span className={styles.mark} data-showcase-example-mark="">예시</span></span>
          <span className={styles.line} data-showcase-line="">{business.line}</span>
          {campaign ? <>
            <span className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, showcaseRaisedPct(campaign))}%` }} /></span>
            <span className={styles.facts}><span><b>{showcaseRaisedPct(campaign)}%</b> · {SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]} · {showcaseCampaignFull(campaign) ? SHOWCASE_FULL_TEXT.state : showcaseDaysLeftLabel(days ?? 0)}</span><span>{showcaseFundLine(campaign)}</span></span>
            {pledge ? <span className={styles.facts} data-showcase-card-pledge=""><b>{SHOWCASE_MINE_TEXT.mine(showcaseVerb(campaign), won(pledge.amount))}</b></span> : null}
          </> : <span className={styles.facts}><span>{SHOWCASE_SECTION_TEXT.start} <b>{showcaseCostLabel(business.costBand)}</b></span><span>{showcaseRevenueLabel(business.revenue)}</span></span>}
          <span className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · {showcaseStageLabel(business.stage)} · 응원 {cheers.toLocaleString("ko-KR")}</span>
        </span>
      </Link>
    </li>;
  };

  const total = mine.reduce((sum, item) => sum + item.pledge.amount, 0);
  const openCount = mine.filter((item) => item.business.campaign && showcaseCampaignState(item.business.campaign, now).open).length;

  return <section ref={root} className={styles.section} id="showcase" data-showcase-section="" aria-labelledby="showcase-title">
    <div className={styles.head}><h2 id="showcase-title">{SHOWCASE_SECTION_TITLE}</h2><p className={styles.example} data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL}</p></div>
    <div className={styles.chips} role="group" aria-label={SHOWCASE_SECTION_TEXT.purpose}>
      {SHOWCASE_PURPOSES.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={purpose === item.id} onClick={() => pick(setPurpose)(item.id)} data-showcase-purpose={item.id}>{item.label}</button>)}
    </div>
    {purpose === "idea" ? <>
      <div className={styles.chips} role="group" aria-label={SHOWCASE_SECTION_TEXT.categories}>
        {chips.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={chip === item.id} onClick={() => pick(setChip)(item.id)} data-showcase-chip={item.id}>{item.label}</button>)}
      </div>
      <div className={styles.chips} role="group" aria-label={SHOWCASE_SECTION_TEXT.filters}>
        {SHOWCASE_STAGES.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={stage === item.id} onClick={() => pick(setStage)(stage === item.id ? "all" : item.id)} data-showcase-filter="stage" data-value={item.id}>{item.label}</button>)}
        {SHOWCASE_COST_BANDS.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={cost === item.id} onClick={() => pick(setCost)(cost === item.id ? "all" : item.id)} data-showcase-filter="cost" data-value={item.id}>{item.label}</button>)}
        <button type="button" className={explore.chip} aria-pressed={sort === "latest"} onClick={() => pick(setSort)(sort === "latest" ? "popular" : "latest")} data-showcase-filter="sort">{SHOWCASE_SECTION_TEXT.latest}</button>
      </div>
    </> : purpose === "fund" ? <>
      <p className={styles.fundNote} data-showcase-fund-note="">{SHOWCASE_FUND_NOTE}</p>
      <FundingRealStrip />
      <div className={styles.chips} role="group" aria-label={SHOWCASE_SECTION_TEXT.kinds}>
        {kinds.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={kind === item.id} onClick={() => pick(setKind)(item.id)} data-showcase-kind={item.id}>{item.label}</button>)}
        {SHOWCASE_FUND_SORTS.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={fundSort === item.id} onClick={() => pick(setFundSort)(item.id)} data-showcase-fund-sort={item.id}>{item.label}</button>)}
      </div>
    </> : <p className={styles.fundNote} data-showcase-mine-note="">{SHOWCASE_MINE_TEXT.local}</p>}

    {failed ? <div className={styles.empty} data-showcase-failed=""><p>{SHOWCASE_MINE_TEXT.failed}</p><button type="button" className={explore.chip} onClick={() => setTries(tries + 1)} data-showcase-retry="">{SHOWCASE_MINE_TEXT.retry}</button></div>
      : items === null ? null
      : purpose === "mine" ? <div className={styles.mine} data-showcase-mine="">
        <h3 className={styles.mineHead}>{SHOWCASE_MINE_TEXT.pledges}</h3>
        {mine.length ? <>
          <p className={styles.mineSum} data-showcase-mine-sum=""><b>{SHOWCASE_MINE_TEXT.sum(mine.length, won(total))}</b><span>{SHOWCASE_MINE_TEXT.split(openCount, mine.length - openCount)}</span></p>
          <ul className={styles.list} data-showcase-mine-list="pledges">{mine.map(({ business, pledge }) => {
            const campaign = business.campaign!;
            const state = showcaseCampaignState(campaign, now);
            return <li key={business.id}>
              <Link href={showcaseDetailHref(business.id)} onClick={leave} className={styles.card} data-showcase-card={business.id} data-showcase-pledge-row={pledge.amount}>
                <span className={styles.cover} aria-hidden="true" data-showcase-cover="">{business.emoji}</span>
                <span className={styles.cardBody}>
                  <span className={styles.cardTop}><strong className={styles.name}>{business.name}</strong><span className={styles.mark} data-showcase-example-mark="">예시</span></span>
                  <span className={styles.facts}><span>{SHOWCASE_MINE_TEXT.row(showcaseVerb(campaign))} <b>{won(pledge.amount)}</b></span><span>{SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]}</span></span>
                  <span className={styles.meta} data-showcase-pledge-state={state.open ? "open" : "closed"}>{state.label} · {SHOWCASE_MINE_TEXT.at(showcaseDay(pledge.at))}</span>
                </span>
              </Link>
            </li>;
          })}</ul>
        </> : <div className={styles.empty} data-showcase-mine-empty="pledges"><p>{SHOWCASE_MINE_TEXT.noPledges}</p><button type="button" className={explore.chip} onClick={() => pick(setPurpose)("fund")} data-showcase-go="fund">{SHOWCASE_MINE_TEXT.toFund}</button></div>}
        <h3 className={styles.mineHead}>{SHOWCASE_MINE_TEXT.saved}</h3>
        {items.length ? <ul className={styles.list} data-showcase-mine-list="saved">{items.map((row) => card(row, false))}</ul>
          : <div className={styles.empty} data-showcase-mine-empty="saved"><p>{SHOWCASE_MINE_TEXT.noSaved}</p><button type="button" className={explore.chip} onClick={() => pick(setPurpose)("idea")} data-showcase-go="idea">{SHOWCASE_MINE_TEXT.toIdea}</button></div>}
      </div>
      : items.length ? <>
        <ul className={styles.list} data-showcase-list={purpose}>{items.slice(0, shown).map((row) => card(row, purpose === "fund"))}</ul>
        {items.length > shown ? <button type="button" className={`${explore.chip} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-showcase-more="">{SHOWCASE_SECTION_TEXT.more} {items.length - shown}</button> : null}
      </> : purpose === "fund" && kind === "all"
        // 거른 게 없는데 비었다 = 지금 열린 모집이 하나도 없다 → '조건 지우기'는 아무 일도 안 하니 아이디어 얻기로
        ? <div className={styles.empty} data-showcase-fund-none=""><p>{SHOWCASE_SECTION_TEXT.noFund}</p><button type="button" className={explore.chip} onClick={() => pick(setPurpose)("idea")} data-showcase-go="idea">{SHOWCASE_MINE_TEXT.toIdea}</button></div>
        : <div className={styles.empty}><p>{SHOWCASE_SECTION_TEXT.empty}</p><button type="button" className={explore.chip} onClick={reset} data-showcase-reset="">{SHOWCASE_SECTION_TEXT.reset}</button></div>}
  </section>;
}
