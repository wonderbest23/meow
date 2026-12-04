import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { CreditCardView } from "../../../lib/credits/view";
import styles from "./my.module.css";

/*
 * 사용량 카드 — 대화 크레딧이 켜졌을 때(lib/credits/view.ts). 실측 2-7-1: 제목 + 'n% 사용' / 안내 / 막대 / 구분선 / 아래 줄 파란 글 링크 + 수량 + ›.
 * 꺼져 있으면 My.tsx 의 지금 카드 그대로.
 */
export function CreditUsage({ credits }: { credits: CreditCardView }) {
  const row = credits.row;
  return <section className={`${styles.card} ${styles.usage}`} aria-labelledby="my-usage" data-my-section="usage" data-my-credits="">
    <div className={styles.usageHead}>
      <h2 id="my-usage">사용량</h2>
      <span className={styles.usagePct} data-my-usage-pct="">{credits.percent}% 사용</span>
    </div>
    <p className={styles.usageNote} data-my-usage-note="">{credits.note}</p>
    <div className={styles.meter} role="progressbar" aria-label="사용량" aria-valuemin={0} aria-valuemax={100} aria-valuenow={credits.percent} data-my-meter=""><i style={{ width: `${credits.percent}%` }} /></div>
    <Link className={styles.usageRow} href={row.href} data-my-usage-row="">
      <span className={styles.usageLink}>{row.label}</span>
      <span className={styles.usageCount}>{row.count}</span>
      <ChevronRight className={styles.chev} size={20} aria-hidden="true" data-my-chev="" />
    </Link>
  </section>;
}
