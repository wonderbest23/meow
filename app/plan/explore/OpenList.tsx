"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { ChevronDown } from "lucide-react";
import { SHOWCASE_CATEGORIES, showcaseCategoryLabel, showcaseCostLabel, showcaseStageLabel } from "../../../lib/explore/showcase-data";
import { fieldTag, orderByTaste, stageTag } from "../../../lib/explore/taste";
import { OPEN_API, OPEN_NEW_HREF, OPEN_REGIONS, OPEN_TEXT as TEXT, openDetailHref, openLoginHref, type OpenBusinessView } from "../../../lib/open/open-config";
import { useOpenHidden } from "./use-open";
import type { TasteBox } from "./use-taste";
import styles from "./showcase.module.css";

/*
 * 사업 구경 › 사람들 — 사람들이 올린 사업(lib/open). 새로 올리거나 고친 것이 위, 맞춤(lib/explore/taste.ts)이 있으면 그 순서.
 *   맨 위 [내 사업 올리기](로그인 전이면 로그인하고 올리기) · 고르기 둘(업종 · 지역) · 줄은 글만(지어낸 사진을 붙이지 않는다)
 *   이 기기에서 숨긴 사업은 빠진다. 신고 · 숨기기는 상세에 있다.
 * 규칙 시험: scripts/open-businesses.test.ts · scripts/ui-rules.d/open-businesses.mjs
 */
const PAGE = 10;
const tagsOf = (item: OpenBusinessView) => [fieldTag(item.category), stageTag(item.stage)];

export default function OpenList({ taste }: { taste: TasteBox }) {
  const { hidden } = useOpenHidden();
  const [items, setItems] = useState<OpenBusinessView[] | null>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [failed, setFailed] = useState(false);
  const [tries, setTries] = useState(0);
  const [category, setCategory] = useState("all");
  const [region, setRegion] = useState("all");
  const [shown, setShown] = useState(PAGE);
  useEffect(() => {
    let live = true;
    setFailed(false);
    fetch(OPEN_API, { cache: "no-store" }).then(async (response) => {
      if (!response.ok) throw new Error(String(response.status));
      const body = await response.json() as { businesses: OpenBusinessView[]; signedIn: boolean };
      if (live) { setItems(body.businesses); setSignedIn(body.signedIn); }
    }).catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [tries]);
  const list = useMemo(() => {
    const kept = (items ?? []).filter((item) => (item.mine || !hidden.has(`b:${item.id}`)) && (category === "all" || item.category === category) && (region === "all" || item.region === region));
    return orderByTaste(kept, tagsOf, taste.settled, taste.profile, taste.now);
  }, [items, hidden, category, region, taste.settled, taste.profile, taste.now]);
  const picks = [
    { id: "category", label: TEXT.form.category, value: category, options: SHOWCASE_CATEGORIES.map(({ id, label }) => ({ id: id as string, label })), set: setCategory },
    { id: "region", label: TEXT.form.region, value: region, options: OPEN_REGIONS.map((id) => ({ id: id as string, label: id as string })), set: setRegion },
  ];

  return <>
    {items?.length ? <div className={styles.picks} role="group" aria-label={TEXT.filters}>
      {picks.map((item) => { const now = item.options.find((option) => option.id === item.value); return <label key={item.id} className={styles.pick} data-on={now ? "" : undefined} data-open-filter={item.id}>
        <span aria-hidden="true">{now?.label ?? item.label}</span><ChevronDown aria-hidden="true" />
        <select aria-label={item.label} value={item.value} onChange={(event) => { item.set(event.target.value); setShown(PAGE); }}><option value="all">{`${item.label} ${TEXT.all}`}</option>{item.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
      </label>; })}
    </div> : null}
    {items?.length ? <p className={styles.fundNote}>{TEXT.note}</p> : null}
    {items ? <Link href={signedIn ? OPEN_NEW_HREF : openLoginHref(OPEN_NEW_HREF)} className={styles.take} data-open-share="">{signedIn ? TEXT.share : TEXT.loginShare}</Link> : null}
    {failed ? <div className={styles.empty} data-open-failed=""><p>{TEXT.failed}</p><button type="button" className={styles.plain} onClick={() => setTries(tries + 1)}>{TEXT.retry}</button></div>
      : items === null ? null
        : !items.length ? <div className={styles.empty} data-open-empty=""><p>{TEXT.empty}</p></div>
          : !list.length ? <div className={styles.empty}><p>{TEXT.none}</p><button type="button" className={styles.plain} onClick={() => { setCategory("all"); setRegion("all"); }}>{TEXT.reset}</button></div>
            : <>
              <ul className={styles.list} data-open-list="">{list.slice(0, shown).map((item) => <li key={item.id}>
                <Link href={openDetailHref(item.id)} onClick={() => taste.learn(tagsOf(item))} className={`${styles.card} ${styles.textCard}`} data-open-card={item.id}>
                  <span className={styles.cardBody}>
                    <strong className={styles.name}>{item.name}</strong>
                    <span className={styles.line}>{item.line}</span>
                    <span className={styles.facts}>{item.costBand ? <span>{TEXT.cost} <b>{showcaseCostLabel(item.costBand)}</b></span> : null}{item.used ? <span>{TEXT.used(item.used)}</span> : null}{item.started ? <span>{TEXT.started(item.started)}</span> : null}</span>
                    <span className={styles.meta}>{item.held ? <b data-open-held="">{TEXT.heldTag} · </b> : null}{showcaseCategoryLabel(item.category)} · {item.region} · {showcaseStageLabel(item.stage)}</span>
                  </span>
                </Link>
              </li>)}</ul>
              {list.length > shown ? <button type="button" className={`${styles.plain} ${styles.more}`} onClick={() => setShown(shown + PAGE)}>{TEXT.more} {list.length - shown}</button> : null}
            </>}
  </>;
}
