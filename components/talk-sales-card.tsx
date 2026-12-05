import { miniappHref } from "../lib/artifacts/archive-actions";
import type { TalkSalesCard as Card } from "../lib/sales/view";
import { TalkPill } from "./talk-pill";
import styles from "./talk-sales-card.module.css";

/*
 * 매출 장부 카드(운영 개선) — 글 · 숫자는 모두 카드 자료 그대로(저장된 줄에서 코드가 만든 것 — lib/sales/view.ts). 여기서 계산하지 않는다.
 *   📒 제목('11월 매출') · 한 줄(앞 기록과 견준 매출) · 표(매출 · 비용 · 남은 돈 · 남는 비율, 오른쪽 끝 바뀐 폭) · 할 일 2~3개(번호) · [장부 열기]
 * 생김새: 참고 앱에 같은 카드가 없다(실측 없음) — 비교 카드(components/talk-compare-card.module.css)의 묶음 · 표 값을 빌리고, 단추는 대화 카드 단추(TalkPill)만.
 * 규칙 시험: scripts/sales-ledger.test.ts
 */
export function TalkSalesCard({ card }: { card: Card }) {
  return <section className={styles.card} aria-label={card.title} data-talk-sales="">
    <p className={styles.title}><span aria-hidden="true">📒 </span>{card.title}</p>
    <p className={styles.line}>{card.line}</p>
    <div className={styles.table} role="table" aria-label={card.title}>
      {card.rows.map((row) => <div key={row.label} className={styles.row} role="row" data-talk-sales-row="">
        <span className={styles.key} role="cell">{row.label}</span>
        <span className={styles.value} role="cell">{row.value}{row.change && <small className={styles.change}>{row.change}</small>}</span>
      </div>)}
    </div>
    {card.advice.length > 0 && <ol className={styles.advice} aria-label="할 일" data-talk-sales-advice="">
      {card.advice.map((text, index) => <li key={index}>{text}</li>)}
    </ol>}
    <TalkPill href={miniappHref(card.artifactId)} className={styles.open}>장부 열기</TalkPill>
  </section>;
}
