"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { COMPARE_ALL_TEXT, COMPARE_CARD_ITEMS, COMPARE_KEYCAPS, compareHasAll, kindHeadAt, PICK_TEXT, reviewsText, type TalkCompare } from "../lib/talk/compare";
import { restVars } from "../lib/talk/cards-rest-vars";
import { boundText } from "./bound-text";
import { keepLastWords } from "../lib/talk/line-breaks";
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
 * 믿을 수 있는 픽(2026-12-10 사장님) — 첫 줄에 pick 이 있으면 이름 아래 검정 알약 '믿을 수 있는 픽' + 이유 한 줄, 후기 수가 있는 줄은 출처 아래 '후기 N개'(픽 줄은 이유에 이미 있다). 글은 data/providers/trusted-pick.json
 * 종류가 섞인 카드(2026-12-11 점검 21차 13) — 무리 첫 줄 위에 작은 종류 이름 한 줄(kindHeadAt · scripts/rule-price-kind-label.test.ts)
 * 한 업체의 지점을 합친 줄(branches — 2026-12-11 점검 30차 10) — 업체 이름 · 알약 · 값 아래 지점마다 링크 줄(누르면 그 지점 출처). 줄 전체는 링크가 아니다(scripts/rule-pick-names-one-thing.test.ts)
 * 규칙 시험: scripts/talk-compare-card.test.ts · scripts/talk-compare-all.test.ts · scripts/rule-trusted-pick.test.ts · 화면 규칙 ⑲(scripts/ui-rules-compare-card.mjs) · scripts/ui-rules.d/compare-all.mjs · scripts/ui-rules.d/trusted-pick.mjs
 */
export function TalkCompareCard({ compare }: { compare: TalkCompare }) {
  const [all, setAll] = useState(false);
  const count = compare.items.length || compare.rows.length;
  const [left, right] = compare.columns;
  return <section className={styles.card} style={restVars("compare")} aria-label={compare.title} data-talk-compare="">
    <p className={styles.title}>{compare.emoji && <span aria-hidden="true">{compare.emoji} </span>}{compare.title}</p>
    <p className={styles.count}>{count}개 항목</p>
    {compare.line && <p className={styles.line}>{boundText(compare.line)}</p>}
    {compare.rows.length > 0 && <div className={styles.table} role="table" aria-label={compare.title} data-talk-compare-table="">
      <div className={styles.head} role="row"><span role="columnheader">{left}</span><span role="columnheader">{right}</span></div>
      <div className={styles.rows} role="rowgroup">
        {compare.rows.map((row, index) => <div key={index} className={styles.row} role="row" data-best={index === 0 ? "" : undefined} data-talk-compare-row="">
          <span className={styles.key} role="cell">{boundText(row.name)}</span><span className={styles.value} role="cell">{boundText(row.value)}</span>
        </div>)}
      </div>
    </div>}
    {compare.items.length > 0 && <ol className={styles.items} data-talk-compare-items="">
      {compare.items.slice(0, COMPARE_CARD_ITEMS).map((item, index) => {
        const text = <span className={styles.text}>
          <span className={styles.name} data-talk-compare-name="">{COMPARE_KEYCAPS[index]} {boundText(item.name)}</span>
          {item.pick && <span className={styles.pick} data-talk-compare-pick=""><b className={styles.badge}>{PICK_TEXT.badge}</b> {boundText(keepLastWords(item.pick))}</span>}
          {item.sub && <span className={styles.sub} data-talk-compare-price="">{boundText(item.sub)}</span>}
          {item.source && <span className={styles.source} data-talk-compare-source="">{item.source}</span>}
          {item.reviews !== undefined && !item.pick && <span className={styles.source} data-talk-compare-reviews="">{reviewsText(item.reviews)}</span>}
          {/* 한 업체의 지점을 합친 줄(30차 10) — 지점마다 제 출처 링크 줄(링크 안에 링크를 두지 않게 줄 전체는 링크가 아니다) */}
          {item.branches && <span className={styles.branches} data-talk-compare-branches="">{item.branches.map((branch, at) => <a key={at} href={branch.url} target="_blank" rel="noopener noreferrer" className={styles.branch} data-talk-compare-branch="">
            <span className={styles.branchName}>{boundText(branch.name)}</span><ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
          </a>)}</span>}
        </span>;
        return <li key={index}>
          {kindHeadAt(compare.items, index) && <p className={styles.kind} data-talk-compare-kind="">{boundText(item.kind!)}</p>}
          {item.branches ? <div className={styles.item} data-talk-compare-item="" data-branches="">{text}</div>
            : <a href={item.url} target="_blank" rel="noopener noreferrer" className={styles.item} data-talk-compare-item="" data-photo={item.image ? "" : undefined}>
              {item.image && <img src={item.image} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer" className={styles.photo} />}
              {text}
              <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
            </a>}
        </li>;
      })}
    </ol>}
    {compareHasAll(compare) && <button type="button" className={styles.all} onClick={() => setAll(true)} data-talk-compare-all-open="">{COMPARE_ALL_TEXT.open}</button>}
    {all && <TalkCompareAll compare={compare} onClose={() => setAll(false)} />}
  </section>;
}
