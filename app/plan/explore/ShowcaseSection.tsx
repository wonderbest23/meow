"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import {
  SHOWCASE_CAMPAIGN_KIND_LABEL, SHOWCASE_CATEGORIES, SHOWCASE_COST_BANDS, SHOWCASE_EXAMPLE_LABEL, SHOWCASE_SECTION_TITLE, SHOWCASE_STAGES,
  showcaseCategoryLabel, showcaseDetailHref, showcaseStageLabel,
  type ShowcaseBusiness, type ShowcaseCategoryId, type ShowcaseCostBand, type ShowcaseSort, type ShowcaseStage,
} from "../../../lib/explore/showcase-data";
import { browserShowcaseStorage, createMockShowcaseRepository } from "../../../lib/explore/showcase-store";
import explore from "./explore.module.css";
import styles from "./showcase.module.css";

/*
 * 둘러보기 아래 '이런 사업은 어때요' — 다른 창업자들의 사업 구경(목업). 줄을 누르면 상세(/plan/explore/showcase/<id>).
 *   줄        [얼굴 원 40(하는 사람 이름 첫 글자)] 사업 이름 · '예시' / 한 줄 소개 / 모은 돈 막대(모집 중일 때) / 흐린 줄
 *   칩 두 줄  업종(전체 · 저장함 · 업종) / 단계 · 시작 비용 · 최신순 — 고르기 상자 없이 칩으로만
 *   모든 줄에 '예시' · 머리에 '예시로 만든 사업이에요'(사업 · 숫자 모두 지어낸 것)
 * 자료는 저장소(lib/explore/showcase-store.ts) 하나로 읽는다 — 지금은 목업 + 이 기기 저장, 나중에 실제 DB.
 * 틀 안 화면이라 틀 부품만 쓴다(칩 = 둘러보기 칩 · 줄 = 둘러보기 목록 줄 · 얼굴 = 사람 탭 얼굴 · 막대 = 사용량 막대).
 * 규칙 시험: scripts/frame-vocabulary.test.ts · scripts/explore-showcase.test.ts · scripts/measured-values-5.test.ts · scripts/ui-rules.mjs '사업 구경' · scripts/ui-rules.d/showcase-frame.mjs
 */
const PAGE = 6;
type Chip = "all" | "saved" | ShowcaseCategoryId;
/*
 * 고른 칩 · 더 보기 수는 이 탭의 메모리에 둔다 — 상세에서 ← · 뒤로 가기로 돌아오면 같은 목록 길이라야 보던 자리로 돌아간다(components/side-scroll-keeper.tsx · 2026-12-07 사이트 점검 B-23 · B-24).
 * 저장 칸에는 남기지 않는다(손님 자료가 아니다 — 새로 열면 처음 목록).
 */
const kept: { chip: Chip; stage: ShowcaseStage | "all"; cost: ShowcaseCostBand | "all"; sort: ShowcaseSort; shown: number } = { chip: "all", stage: "all", cost: "all", sort: "popular", shown: PAGE };

export default function ShowcaseSection() {
  const repo = useMemo(() => createMockShowcaseRepository(browserShowcaseStorage()), []);
  const [chip, setChip] = useState<Chip>(kept.chip);
  const [stage, setStage] = useState<ShowcaseStage | "all">(kept.stage);
  const [cost, setCost] = useState<ShowcaseCostBand | "all">(kept.cost);
  const [sort, setSort] = useState<ShowcaseSort>(kept.sort);
  const [shown, setShown] = useState(kept.shown);
  useEffect(() => { Object.assign(kept, { chip, stage, cost, sort, shown }); }, [chip, stage, cost, sort, shown]);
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
    <div className={styles.head}><h2 id="showcase-title">{SHOWCASE_SECTION_TITLE}</h2><p className={styles.example} data-showcase-example="">{SHOWCASE_EXAMPLE_LABEL}</p></div>
    <div className={styles.chips} role="group" aria-label="업종">
      {chips.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={chip === item.id} onClick={() => pick(setChip)(item.id)} data-showcase-chip={item.id}>{item.label}</button>)}
    </div>
    <div className={styles.chips} role="group" aria-label="단계 · 시작 비용 · 정렬">
      {SHOWCASE_STAGES.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={stage === item.id} onClick={() => pick(setStage)(stage === item.id ? "all" : item.id)} data-showcase-filter="stage" data-value={item.id}>{item.label}</button>)}
      {SHOWCASE_COST_BANDS.map((item) => <button key={item.id} type="button" className={explore.chip} aria-pressed={cost === item.id} onClick={() => pick(setCost)(cost === item.id ? "all" : item.id)} data-showcase-filter="cost" data-value={item.id}>{item.label}</button>)}
      <button type="button" className={explore.chip} aria-pressed={sort === "latest"} onClick={() => pick(setSort)(sort === "latest" ? "popular" : "latest")} data-showcase-filter="sort">최신순</button>
    </div>
    {items === null ? null : items.length ? <>
      <ul className={styles.list} data-showcase-list="">
        {items.slice(0, shown).map(({ business, cheers }) => {
          const campaign = business.campaign;
          return <li key={business.id}>
            <Link href={showcaseDetailHref(business.id)} className={styles.card} data-showcase-card={business.id}>
              <span className={styles.face} aria-hidden="true" data-showcase-face="">{business.owner.slice(0, 1)}</span>
              <span className={styles.cardBody}>
                <span className={styles.cardTop}><strong className={styles.name}>{business.name}</strong><span className={styles.mark} data-showcase-example-mark="">예시</span></span>
                <span className={styles.line} data-showcase-line="">{business.line}</span>
                {campaign ? <span className={styles.bar} aria-hidden="true" data-showcase-bar=""><span style={{ width: `${Math.min(100, (campaign.raised / campaign.goal) * 100)}%` }} /></span> : null}
                {campaign ? <span className={styles.facts}><span><b>{Math.floor((campaign.raised / campaign.goal) * 100)}%</b> · {SHOWCASE_CAMPAIGN_KIND_LABEL[campaign.kind]} · {campaign.backers.toLocaleString("ko-KR")}명</span></span> : null}
                <span className={styles.meta}>{showcaseCategoryLabel(business.category)} · {business.region} · {showcaseStageLabel(business.stage)} · 응원 {cheers.toLocaleString("ko-KR")}</span>
              </span>
            </Link>
          </li>;
        })}
      </ul>
      {items.length > shown ? <button type="button" className={`${explore.chip} ${styles.more}`} onClick={() => setShown(shown + PAGE)} data-showcase-more="">더 보기 {items.length - shown}</button> : null}
    </> : <div className={styles.empty}><p>맞는 사업이 없어요</p><button type="button" className={explore.chip} onClick={reset} data-showcase-reset="">조건 지우기</button></div>}
  </section>;
}
