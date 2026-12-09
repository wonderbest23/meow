"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { COMPARE_ALL_TEXT, COMPARE_CARD_ITEMS, COMPARE_KEYCAPS, compareHasAll, type TalkCompare } from "../lib/talk/compare";
import { restVars } from "../lib/talk/cards-rest-vars";
import { bindLineBreaks } from "../lib/talk/line-breaks";
import { TalkCompareAll } from "./talk-compare-all";
import styles from "./talk-compare-card.module.css";

/*
 * 비교 카드 — 참고 앱 실측(명세 16 §2 · 캡처 16-3, 값은 talk-compare-card.module.css). 자료는 이미 거른 것(lib/talk/compare.ts cleanCompare)만 받는다.
 *   이모지 + 제목 · 'n개 항목' · 설명 · 표(머리 둘 · 줄마다 이름 | 값, 첫 줄 = 1등만 굵게) · 상품 줄(사진 · 번호 이모지 + 이름 / 가격 · 배송 · ›)
 *   상품 줄을 누르면 상품 페이지를 새 창으로(noopener · noreferrer). 상품 그림은 referrer 없이 불러온다.
 *   누를 때 = 0.96배 · 0.15초 · 사진 없는 줄 = 사진 자리 없이 글이 가로 가득(둘 다 구현(앱 코드) 23 C-9 — 값은 lib/talk/cards-rest-values.json compare)
 *   상품 줄은 카드에 COMPARE_CARD_ITEMS(3)개까지, 맨 아래 흰 알약 [모두 보기] → 앱 안 새 화면(큰 표 + 두 칸 격자 — talk-compare-all.tsx). 2026-12-06 실측(측정 폴더 02 · 08-long):
 *   카드에 상품 셋 + [모두 보기], 새 화면에 전부. 알약 값은 talk-compare-card.module.css .all(registry compare-all/pill.*)
 * 사진 없는 줄(가격 비교 — lib/providers/tools.ts)은 이름 · 가격을 자르지 않고 줄을 바꾸고, 출처 사이트는 가격 아래 제 줄(2026-12-09 점검 5차 G — 규칙 시험 scripts/rule-price-rows-readable.test.ts)
 * 규칙 시험: scripts/talk-compare-card.test.ts · scripts/talk-compare-all.test.ts · 화면 규칙 ⑲(scripts/ui-rules-compare-card.mjs) · scripts/ui-rules.d/compare-all.mjs
 */
export function TalkCompareCard({ compare }: { compare: TalkCompare }) {
  const [all, setAll] = useState(false);
  const count = compare.items.length || compare.rows.length;
  const [left, right] = compare.columns;
  return <section className={styles.card} style={restVars("compare")} aria-label={compare.title} data-talk-compare="">
    <p className={styles.title}>{compare.emoji && <span aria-hidden="true">{compare.emoji} </span>}{compare.title}</p>
    <p className={styles.count}>{count}개 항목</p>
    {compare.line && <p className={styles.line}>{bindLineBreaks(compare.line)}</p>}
    {compare.rows.length > 0 && <div className={styles.table} role="table" aria-label={compare.title} data-talk-compare-table="">
      <div className={styles.head} role="row"><span role="columnheader">{left}</span><span role="columnheader">{right}</span></div>
      <div className={styles.rows} role="rowgroup">
        {compare.rows.map((row, index) => <div key={index} className={styles.row} role="row" data-best={index === 0 ? "" : undefined} data-talk-compare-row="">
          <span className={styles.key} role="cell">{bindLineBreaks(row.name)}</span><span className={styles.value} role="cell">{bindLineBreaks(row.value)}</span>
        </div>)}
      </div>
    </div>}
    {compare.items.length > 0 && <ol className={styles.items} data-talk-compare-items="">
      {compare.items.slice(0, COMPARE_CARD_ITEMS).map((item, index) => <li key={index}>
        <a href={item.url} target="_blank" rel="noopener noreferrer" className={styles.item} data-talk-compare-item="" data-photo={item.image ? "" : undefined}>
          {item.image && <img src={item.image} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer" className={styles.photo} />}
          <span className={styles.text}>
            <span className={styles.name}>{COMPARE_KEYCAPS[index]} {bindLineBreaks(item.name)}</span>
            {item.sub && <span className={styles.sub} data-talk-compare-price="">{bindLineBreaks(item.sub)}</span>}
            {item.source && <span className={styles.source} data-talk-compare-source="">{item.source}</span>}
          </span>
          <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
        </a>
      </li>)}
    </ol>}
    {compareHasAll(compare) && <button type="button" className={styles.all} onClick={() => setAll(true)} data-talk-compare-all-open="">{COMPARE_ALL_TEXT.open}</button>}
    {all && <TalkCompareAll compare={compare} onClose={() => setAll(false)} />}
  </section>;
}
