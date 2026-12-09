"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FUNDING_COPY } from "../../../lib/funding/copy";
import type { PublicCampaignRow } from "../../../lib/funding/service";
import styles from "./funding.module.css";

const T = FUNDING_COPY.strip;

/** 띠 모양 — 모집이 없으면(스위치 꺼짐 · 0건) 아무것도 그리지 않는다(사업 구경 화면이 글자 하나까지 그대로) */
export function FundingStripView({ rows }: { rows: PublicCampaignRow[] | null }) {
  if (!rows?.length) return null;
  return <section className={styles.strip} data-funding-strip="">
    <h3 className={styles.subhead}>{T.title}</h3>
    <p className={styles.small}>{T.note}</p>
    <ul className={styles.list}>{rows.map((row) => <li key={row.id} data-funding-strip-row={row.id}>
      <span className={styles.rowTop}><Link href={`/plan/funding/${encodeURIComponent(row.id)}`}>{row.title}</Link><b>{T.row(row.percent, row.daysLeft)}</b></span>
      <p className={styles.meta}>{row.maker}</p>
    </li>)}</ul>
  </section>;
}

/*
 * 찾아보기 › 사업 구경 › 펀딩 · 투자에 붙는 실제 모집 띠 — 사업 구경 화면(ShowcaseSection)에는 이 부품 한 줄만 들어간다.
 * 펀딩 보기를 열었을 때만 한 번 묻는다(/api/funding/public). 스위치가 꺼져 있으면 그 길이 404 라 띠가 없다.
 */
export default function FundingRealStrip() {
  const [rows, setRows] = useState<PublicCampaignRow[] | null>(null);
  useEffect(() => {
    let alive = true;
    void fetch("/api/funding/public", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { campaigns?: PublicCampaignRow[] } | null) => { if (alive) setRows(Array.isArray(data?.campaigns) ? data.campaigns : null); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, []);
  return <FundingStripView rows={rows} />;
}
