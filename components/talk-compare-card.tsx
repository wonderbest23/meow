"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { COMPARE_ALL_TEXT, COMPARE_CARD_ITEMS, COMPARE_KEYCAPS, PICK_TEXT, compareHasAll, compareTotal, kindHeadAt, reviewsText, type TalkCompare, type TalkCompareItem } from "../lib/talk/compare";
import { restVars } from "../lib/talk/cards-rest-vars";
import { boundText, boundTextWithTag } from "./bound-text";
import { PickName } from "./talk-pick-name";
import { TalkCompareAll } from "./talk-compare-all";
import styles from "./talk-compare-card.module.css";

/*
 * 비교 카드 — 참고 앱 실측(명세 16 §2 · 캡처 16-3, 값은 talk-compare-card.module.css). 자료는 이미 거른 것(lib/talk/compare.ts cleanCompare)만 받는다.
 *   이모지 + 제목 · 설명 · 표(머리 둘 · 줄마다 이름 | 값, 첫 줄 = 1등만 굵게) · 상품 줄(사진 · 번호 이모지 + 이름 / 가격 · 배송 · ›)
 *   상품 줄을 누르면 상품 페이지를 새 창으로(noopener · noreferrer). 상품 그림은 referrer 없이 불러온다.
 *   누를 때 = 0.96배 · 0.15초 · 사진 없는 줄 = 사진 자리 없이 글이 가로 가득(둘 다 구현(앱 코드) 23 C-9 — 값은 lib/talk/cards-rest-values.json compare)
 *   상품 줄은 카드에 COMPARE_CARD_ITEMS(3)개까지, 맨 아래 흰 알약 [모두 보기] → 앱 안 새 화면(큰 표 + 두 칸 격자 — talk-compare-all.tsx). 2026-12-06 실측(측정 폴더 02 · 08-long):
 *   카드에 상품 셋 + [모두 보기], 새 화면에 전부. 알약 값은 talk-compare-card.module.css .all(registry compare-all/pill.*)
 * 사진 없는 줄(가격 비교 — lib/providers/tools.ts)은 이름 · 가격을 자르지 않고 줄을 바꾸고, 출처 사이트는 가격 아래 제 줄(2026-12-09 점검 5차 G — 규칙 시험 scripts/rule-price-rows-readable.test.ts)
 * 믿을 수 있는 픽(2026-12-10 사장님) — 첫 줄에 pick 이 있으면 이름 줄 끝에 작은 검정 알약 '믿을 수 있는 픽'(PickName — 이름 끝 낱말과 한 묶음이라 알약만 홀로 다음 줄에 서지 않는다).
 *   이유 글은 카드 · 모두 보기에 그리지 않는다 — 카드 다음 말풍선(lib/providers/rank.ts pickSentence)이 말한다(2026-12-11 사장님 '믿을수있는픽 이게 옆에 그냥 카테고리 하나로 제목 옆에 표시되고 쓸데없는 문구는 없어졌으면').
 *   후기 수가 있는 줄은 픽 줄도 다른 줄도 같은 자리(출처 아래) '후기 N개' — 2026-12-11 사장님 결정('저렴한 순, 후기 많은 순 · 믿을 수 있는 픽'의 근거를 손님이 줄마다 본다 · 예전에는 픽 줄만 숨겼다). 글은 data/providers/trusted-pick.json
 * 머리는 제목 · 설명(기준 · 곳 수 · '저렴한 순' — 375 폭 한 줄)만 — 'n개 항목' 줄 · '누르면 출처 페이지로 가요'는 없다(같은 사장님 말 · 카드 글 규칙 data/talk/card-text.json · scripts/rule-card-text-plain.test.ts)
 * 종류가 섞인 카드(2026-12-11 점검 21차 13) — 무리 첫 줄 위에 작은 종류 이름 한 줄(kindHeadAt · scripts/rule-price-kind-label.test.ts)
 * 한 업체의 지점을 합친 줄(branches — 2026-12-11 점검 30차 10) — 업체 이름 · 알약 · 값 아래 지점마다 링크 줄(누르면 그 지점 출처). 줄 전체는 링크가 아니다(scripts/rule-pick-names-one-thing.test.ts)
 * 규칙 시험: scripts/rule-card-text-plain.test.ts · scripts/ui-rules.d/card-text-plain.mjs · scripts/talk-compare-card.test.ts · scripts/talk-compare-all.test.ts · scripts/rule-trusted-pick.test.ts · 화면 규칙 ⑲(scripts/ui-rules-compare-card.mjs) · scripts/ui-rules.d/compare-all.mjs · scripts/ui-rules.d/trusted-pick.mjs
 */
/** 토스식 가격 줄(사진 없는 줄) — 큰 굵은 값 한 줄 + 둘레 말(괄호 · '·' 뒤)은 그 아래 줄에 작고 옅게. 줄이 나뉘니 가름 '·'는 뺀다(줄 첫머리 '·' 없음 — scripts/ui-rules.d/line-break-binding.mjs) */
function splitPrice(sub: string): [string, string] {
  const at = [sub.indexOf("("), sub.indexOf(" · ")].filter((index) => index > 0);
  if (!at.length) return [sub, ""];
  const cut = Math.min(...at);
  return [sub.slice(0, cut).trim(), sub.slice(cut).trim()];
}

/*
 * 토스식 2차 줄(사진 없는 가격 줄 · 2026-12-12 사장님 승인) — 이름 · 픽 표(오른쪽) / 큰 굵은 가격(집중 값) · 둘레 말 작게 | 오른쪽 옅은 두 줄(후기 수 · 출처 주소).
 * 출처는 없애지 않고 후기 수 아래 한 줄로 조용히(scripts/rule-toss-look.test.ts · scripts/ui-rules.d/toss-look.mjs)
 */
function PlainRow({ item }: { item: TalkCompareItem }) {
  const [price, rest] = item.sub ? splitPrice(item.sub) : ["", ""];
  const meta = item.reviews !== undefined || item.source;
  return <span className={styles.text} data-plain-row="">
    <span className={styles.top}><span className={styles.name} data-talk-compare-name="">{item.pick ? boundTextWithTag(item.name, <b className={styles.badge} data-talk-compare-pick="">{PICK_TEXT.badge}</b>) : boundText(item.name)}</span></span>
    {(item.sub || meta) && <span className={styles.priceRow}>
      {item.sub ? <span className={styles.price} data-talk-compare-price="">{boundText(price, undefined, { kind: "compare", role: "price" })}{rest && <small>{boundText(rest.replace(/^·\s*/, ""))}</small>}</span> : <span />}
      {meta && <span className={styles.meta}>
        {item.reviews !== undefined && <span className={styles.reviews} data-talk-compare-reviews="">{reviewsText(item.reviews)}</span>}
        {item.source && <span className={styles.metaSource} data-talk-compare-source="">{item.source}</span>}
      </span>}
    </span>}
  </span>;
}

export function TalkCompareCard({ compare }: { compare: TalkCompare }) {
  const [all, setAll] = useState(false);
  const [left, right] = compare.columns;
  return <section className={styles.card} style={restVars("compare")} aria-label={compare.title} data-talk-compare="" data-talk-compare-total={compareTotal(compare)}>
    <p className={styles.title}>{compare.emoji && <span aria-hidden="true">{compare.emoji} </span>}{compare.title}</p>
    {compare.line && <p className={styles.line} data-talk-compare-line="">{boundText(compare.line)}</p>}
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
          <span className={styles.name} data-talk-compare-name="" data-pick-clip={item.image && item.pick ? "" : undefined}><PickName lead={COMPARE_KEYCAPS[index]} name={item.name} pick={Boolean(item.pick)} badge={styles.badge} {...(item.image ? { clip: styles.nameClip } : {})} /></span>
          {item.sub && <span className={styles.sub} data-talk-compare-price="">{boundText(item.sub, undefined, { kind: "compare", role: "price" })}</span>}
          {item.source && <span className={styles.source} data-talk-compare-source="">{item.source}</span>}
          {item.reviews !== undefined && <span className={styles.source} data-talk-compare-reviews="">{reviewsText(item.reviews)}</span>}
          {/* 한 업체의 지점을 합친 줄(30차 10) — 지점마다 제 출처 링크 줄(링크 안에 링크를 두지 않게 줄 전체는 링크가 아니다) */}
          {item.branches && <span className={styles.branches} data-talk-compare-branches="">{item.branches.map((branch, at) => <a key={at} href={branch.url} target="_blank" rel="noopener noreferrer" className={styles.branch} data-talk-compare-branch="">
            <span className={styles.branchName}>{boundText(branch.name)}</span><ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
          </a>)}</span>}
        </span>;
        const plain = !item.image && !item.branches;
        return <li key={index}>
          {kindHeadAt(compare.items, index) && <p className={styles.kind} data-talk-compare-kind="">{boundText(item.kind!)}</p>}
          {item.branches ? <div className={styles.item} data-talk-compare-item="" data-branches="">{text}</div>
            : <a href={item.url} target="_blank" rel="noopener noreferrer" className={styles.item} data-talk-compare-item="" data-plain={plain ? "" : undefined} data-photo={item.image ? "" : undefined}>
              {plain ? <PlainRow item={item} /> : <>
                {item.image && <img src={item.image} alt="" width={64} height={64} loading="lazy" referrerPolicy="no-referrer" className={styles.photo} />}
                {text}
                <ChevronRight className={styles.chevron} strokeWidth={2} aria-hidden="true" />
              </>}
            </a>}
        </li>;
      })}
    </ol>}
    {compareHasAll(compare) && <button type="button" className={styles.all} onClick={() => setAll(true)} data-talk-compare-all-open="">{COMPARE_ALL_TEXT.open}</button>}
    {all && <TalkCompareAll compare={compare} onClose={() => setAll(false)} />}
  </section>;
}
