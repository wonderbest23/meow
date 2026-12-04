"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { AppButton } from "../../../components/app-button";
import { Select } from "../../../components/app-field";
import { StatusBadge } from "../../../components/status-badge";
import {
  SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_SECTION_TITLE, SHOWCASE_SORTS, SHOWCASE_STAGES,
  showcaseCategoryLabel, showcaseCostLabel, showcaseDetailHref, showcaseRevenueLabel, showcaseStageLabel,
  type ShowcaseBusiness, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseSort, type ShowcaseStage,
} from "../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository } from "../../../lib/explore/showcase-store";
import explore from "./explore.module.css";
import styles from "./showcase.module.css";

/*
 * 둘러보기 아래 '이런 사업은 어때요' — 다른 창업자들의 사업 구경(목업). 카드를 누르면 상세(/plan/explore/showcase/<id>).
 *   업종 칩(전체 · 저장함 · 업종) + 단계 · 시작 비용 · 정렬(인기순 · 최신순)
 *   모든 카드에 '예시' 표시 · 머리에 '예시로 만든 사업이에요'(사업 · 숫자 모두 지어낸 것)
 * 자료는 저장소(lib/explore/showcase-store.ts) 하나로 읽는다 — 지금은 목업 + 이 기기 저장, 나중에 실제 DB.
 * 값: 업종 칩 = 둘러보기 칩(explore .chip) · 사업 줄 = 둘러보기 목록 줄(틀 없음) — 참고 앱 같은 종류 부품 실측(lib/talk/measured-values-5.json). 고르기 상자 · '예시' 배지 · [더 보기]는 실측 대기.
 * 규칙 시험: scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/ui-rules.mjs '사업 구경'
 */
const PAGE = 6;
type Chip = "all" | "saved" | ShowcaseCategoryId;

export default function ShowcaseSection() {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const [chip, setChip] = useState<Chip>("all");
  const [stage, setStage] = useState<ShowcaseStage | "all">("all");
  const [cost, setCost] = useState<ShowcaseCostBand | "all">("all");
  const [sort, setSort] = useState<ShowcaseSort>("popular");
  const [shown, setShown] = useState(PAGE);
  const [items, setItems] = useState<Array<{ business: ShowcaseBusiness; cheers: number }> | null>(null);
  const [saved, setSaved] = useState<string[]>([]);

  useEffect(() => {
    let live = true;
    (async () => {
      const marks = await repo.marks();
      const list = await repo.list({ category: chip === "all" || chip === "saved" ? "all" : chip, stage, cost, sort });
      const rows = await Promise.all(list.filter((business) => chip !== "saved" || marks.saved.includes(business.id)).map(async (business) => ({ business, cheers: await repo.cheers(business) })));
      if (live) { setSaved(marks.saved); setItems(rows); }
    })();
    return () => { live = false; };
  }, [repo, chip, stage, cost, sort]);

  const pick = <T,>(set: (value: T) => void) => (value: T) => { set(value); setShown(PAGE); };
  const reset = () => { setChip("all"); setStage("all"); setCost("all"); setShown(PAGE); };
  const chips: Array<{ id: Chip; label: string }> = [{ id: "all", label: "전체" }, ...(saved.length ? [{ id: "saved" as const, label: `저장함` }] : []), ...SHOWCASE_CATEGORIES];

  return <section className={styles.section} id="showcase" data-showcase-section="" aria-labelledby="showcase-title">
    <div className={styles.head}><h2 id="showcase-title">{SHOWCASE_SECTION_TITLE}</h2><StatusBadge tone="info">예시</StatusBadge></div>
    <p className={styles.example} data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL} · 이름과 숫자는 지어낸 것이에요</p>
    <div className={styles.chips} role="group" aria-label="업종">
      {chips.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={chip === item.id} onClick={() => pick(setChip)(item.id)} data-showcase-chip={item.id}>{item.label}</button>)}
    </div>
    <div className={styles.filters}>
      <Select aria-label="단계" value={stage} onChange={(event) => pick(setStage)(event.target.value as ShowcaseStage | "all")} data-showcase-filter="stage">
        <option value="all">모든 단계</option>{SHOWCASE_STAGES.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </Select>
      <Select aria-label="시작 비용" value={cost} onChange={(event) => pick(setCost)(event.target.value as ShowcaseCostBand | "all")} data-showcase-filter="cost">
        <option value="all">모든 비용</option>{SHOWCASE_COST_BANDS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </Select>
      <Select aria-label="정렬" value={sort} onChange={(event) => pick(setSort)(event.target.value as ShowcaseSort)} data-showcase-filter="sort">
        {SHOWCASE_SORTS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
      </Select>
    </div>
    {items === null ? null : items.length ? <>
      <ul className={styles.list} data-showcase-list="">
        {items.slice(0, shown).map(({ business, cheers }) => <li key={business.id}>
          <Link href={showcaseDetailHref(business.id)} className={styles.card} data-showcase-card={business.id}>
            <span className={styles.cardTop}><strong className={styles.name}>{business.name}</strong><StatusBadge tone="neutral">예시</StatusBadge></span>
            <p className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · {showcaseStageLabel(business.stage)}</p>
            <p className={styles.line}>{business.line}</p>
            <p className={styles.facts}>
              <span>시작 <b>{showcaseCostLabel(business.costBand)}</b></span>
              <span><b>{showcaseRevenueLabel(business.revenue)}</b></span>
              <span>응원 <b>{cheers.toLocaleString("ko-KR")}</b></span>
              {business.campaign ? <span><b>모의 조각투자</b></span> : null}
            </p>
          </Link>
        </li>)}
      </ul>
      {items.length > shown ? <AppButton variant="secondary" size="small" className={styles.more} onClick={() => setShown(shown + PAGE)} data-showcase-more="">더 보기 ({items.length - shown})</AppButton> : null}
    </> : <div className={styles.empty}><p>맞는 사업이 없어요</p><AppButton variant="secondary" size="small" onClick={reset} data-showcase-reset="">조건 지우기</AppButton></div>}
  </section>;
}
