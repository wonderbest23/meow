"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  SHOWCASE_CAMPAIGN_KIND_LABEL, SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_FUND_KINDS, SHOWCASE_FUND_NOTE, SHOWCASE_FUND_SORTS, SHOWCASE_PURPOSES,
  SHOWCASE_SECTION_TEXT, SHOWCASE_SECTION_TITLE, SHOWCASE_STAGES,
  showcaseCategoryLabel, showcaseCostLabel, showcaseDaysLeft, showcaseDaysLeftLabel, showcaseDetailHref, showcaseFundLine, showcaseFundList, showcaseRaisedPct, showcaseRevenueLabel, showcaseStageLabel,
  type ShowcaseBusiness, type ShowcaseCampaign, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseFundSort, type ShowcasePurpose, type ShowcaseSort, type ShowcaseStage,
} from "../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository } from "../../../lib/explore/showcase-store";
import explore from "./explore.module.css";
import styles from "./showcase.module.css";

/*
 * 찾아보기의 '사업 구경' 보기 — '이런 사업은 어때요'(오늘창업이 만든 예시 사업 · 목업). 줄을 누르면 상세(/plan/explore/showcase/<id>).
 *   맨 위     쓰임 두 가지(칩): 아이디어 얻기(모든 사업 — 시작 비용 · 매출로 고르고 상세의 시작 노트대로 따라 한다) · 펀딩 · 투자(열린 모의 모집만)
 *   줄        [대표 그림 표지 40] 사업 이름 · '예시' / 한 줄 소개 / (아이디어) 시작 비용 · 매출  (펀딩) 모은 돈 막대 + % · 방식 · 남은 날 / 흐린 줄
 *   아이디어  칩 두 줄 — 업종(전체 · 저장함 · 업종) / 단계 · 시작 비용 · 최신순
 *   펀딩      칩 한 줄 — 방식(보상형 · 수익배분형 · 지분형) / 마감 임박순 · 많이 모인 순. 머리에 '모의 모집' 한 줄
 *   모든 줄에 '예시' · 머리에 '오늘창업이 예시로 만든 사업이에요'(사업 · 숫자 모두 지어낸 것)
 * 자료는 저장소(lib/explore/showcase-store.ts) · 자료 함수(lib/explore/showcase-data.ts)로 읽는다 — 지금은 목업 + 이 기기 저장.
 * 틀 안 화면이라 틀 부품만 쓴다(칩 = 찾아보기 칩 · 줄 = 찾아보기 목록 줄 · 표지 = 타일 모서리 16 · 막대 = 사용량 막대).
 * 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/ui-rules.mjs '사업 구경' · scripts/ui-rules.d/showcase-frame.mjs
 */
const PAGE = 6;
type Chip = "all" | "saved" | ShowcaseCategoryId;
type Kind = "all" | ShowcaseCampaign["kind"];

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
  const [items, setItems] = useState<Array<{ business: ShowcaseBusiness; cheers: number }> | null>(null);
  const [saved, setSaved] = useState<string[]>([]);
  const [now] = useState(() => new Date());

  useEffect(() => {
    let live = true;
    (async () => {
      const marks = await repo.marks();
      const list = purpose === "fund"
        ? showcaseFundList({ kind, sort: fundSort }, now)
        : (await repo.list({ category: chip === "all" || chip === "saved" ? "all" : chip, stage, cost, sort })).filter((business) => chip !== "saved" || marks.saved.includes(business.id));
      const rows = await Promise.all(list.map(async (business) => ({ business, cheers: await repo.cheers(business) })));
      if (live) { setSaved(marks.saved); setItems(rows); }
    })();
    return () => { live = false; };
  }, [repo, purpose, chip, stage, cost, sort, kind, fundSort, now]);

  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setShown(PAGE); };
  const reset = () => { setChip("all"); setStage("all"); setCost("all"); setKind("all"); setShown(PAGE); };
  const chips: Array<{ id: Chip; label: string }> = [{ id: "all", label: SHOWCASE_SECTION_TEXT.all }, ...(saved.length ? [{ id: "saved" as const, label: SHOWCASE_SECTION_TEXT.saved }] : []), ...SHOWCASE_CATEGORIES];
  const kinds: Array<{ id: Kind; label: string }> = [{ id: "all", label: SHOWCASE_SECTION_TEXT.all }, ...SHOWCASE_FUND_KINDS];

  return <section className={styles.section} id="showcase" data-showcase-section="" aria-labelledby="showcase-title">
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
    </> : <>
      <p className={styles.fundNote} data-showcase-fund-note="">{SHOWCASE_FUND_NOTE}</p>
      <div className={styles.chips} role="group" aria-label={SHOWCASE_SECTION_TEXT.kinds}>
        {kinds.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={kind === item.id} onClick={() => pick(setKind)(item.id)} data-showcase-kind={item.id}>{item.label}</button>)}
        {SHOWCASE_FUND_SORTS.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={fundSort === item.id} onClick={() => pick(setFundSort)(item.id)} data-showcase-fund-sort={item.id}>{item.label}</button>)}
      </div>
    </>}
    {items === null ? null : items.length ? <>
      <ul className={styles.list} data-showcase-list={purpose}>
        {items.slice(0, shown).map(({ business, cheers }) => {
          const campaign = purpose === "fund" ? business.campaign : undefined;
          const days = campaign ? showcaseDaysLeft(campaign, now) : null;
          return <li key={business.id}>
            <Link href={showcaseDetailHref(business.id)} className={styles.card} data-showcase-card={business.id} data-days-left={days ?? undefined}>
              <span className={styles.cover} aria-hidden="true" data-showcase-cover="">{business.emoji}</span>
              <span className={styles.cardBody}>
                <span className={styles.cardTop}><strong className={styles.name}>{business.name}</strong><span className={styles.mark} data-showcase-example-mark="">예시</span></span>
                <span className={styles.line} data-showcase-line="">{business.line}</span>
                {campaign ? <>
                  <span className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, showcaseRaisedPct(campaign))}%` }} /></span>
                  <span className={styles.facts}><span><b>{showcaseRaisedPct(campaign)}%</b> · {SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]} · {showcaseDaysLeftLabel(days ?? 0)}</span><span>{showcaseFundLine(campaign)}</span></span>
                </> : <span className={styles.facts}><span>{SHOWCASE_SECTION_TEXT.start} <b>{showcaseCostLabel(business.costBand)}</b></span><span>{showcaseRevenueLabel(business.revenue)}</span></span>}
                <span className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · {showcaseStageLabel(business.stage)} · 응원 {cheers.toLocaleString("ko-KR")}</span>
              </span>
            </Link>
          </li>;
        })}
      </ul>
      {items.length > shown ? <button type="button" className={`${explore.chip} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-showcase-more="">{SHOWCASE_SECTION_TEXT.more} {items.length - shown}</button> : null}
    </> : <div className={styles.empty}><p>{SHOWCASE_SECTION_TEXT.empty}</p><button type="button" className={explore.chip} onClick={reset} data-showcase-reset="">{SHOWCASE_SECTION_TEXT.reset}</button></div>}
  </section>;
}
