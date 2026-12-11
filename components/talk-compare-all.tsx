"use client";

import { createPortal } from "react-dom";
import { ChevronLeft } from "lucide-react";
import { COMPARE_ALL_TEXT, COMPARE_KEYCAPS, kindHeadAt, PICK_TEXT, reviewsText, type TalkCompare } from "../lib/talk/compare";
import { ScreenBackdrop } from "./screen-backdrop";
import { boundText } from "./bound-text";
import { keepLastWords } from "../lib/talk/line-breaks";
import { useDialogFocus } from "./use-dialog-focus";
import styles from "./talk-compare-all.module.css";
import theme from "./workspace-theme.module.css";

/*
 * 표 카드 [모두 보기] → 앱 안 새 화면 — 참고 앱 실측(2026-12-06 측정 폴더 08-long · 02 가격 비교 일, 값은 talk-compare-all.module.css · lib/measured/registry.json compare-all/*):
 *   위: ‹ 뒤로 원 + 가운데 이모지 · 제목(굵게) / 'n개 항목'. 아래: 설명 한 줄(옅은 회색) · 같은 표를 더 큰 글씨로 · 상품은 두 칸 격자(큰 그림 · 번호 이모지 + 이름 굵게 · 값 · 종류 회색).
 *   상품을 누르면 그 상품 쪽을 앱 밖 브라우저로(대화 카드의 상품 줄과 같다). ‹ · 기기 뒤로 단추 · Esc 는 대화로(뒤로 가기 표 — lib/client/back-stack.ts, useDialogFocus 가 올린다).
 * 상태 표시줄 · 홈 막대 자리도 흰 바탕(ScreenBackdrop — 맨 나중에 연 화면이 이긴다).
 * 몸(body)에 바로 붙인다 — 대화 줄 안(움직임 · 가둠이 걸린 조상)에 두면 전체 화면이 그 상자에 갇힌다(그림 보기 화면과 같은 까닭).
 * 종류가 섞인 카드는 무리 첫 줄 위에 종류 이름 한 줄(카드와 같은 kindHeadAt — 21차 13).
 * 자료는 카드와 같은 것(이미 거른 cleanCompare 결과)만 받는다. 믿을 수 있는 픽 · 후기 수도 카드와 같게(글 목록 줄). 규칙 시험: scripts/talk-compare-all.test.ts · 화면 규칙 scripts/ui-rules.d/compare-all.mjs
 */
export function TalkCompareAll({ compare, onClose }: { compare: TalkCompare; onClose(): void }) {
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  if (typeof document === "undefined") return null;
  const count = compare.items.length || compare.rows.length;
  const [left, right] = compare.columns;
  return createPortal(<div className={`${theme.tokens} plan-ui`}><div ref={ref} className={styles.all} role="dialog" aria-modal="true" aria-label={compare.title} data-screen-bg="white" data-talk-compare-all="">
    <ScreenBackdrop />
    <header className={styles.head}>
      <button type="button" className={styles.back} aria-label={COMPARE_ALL_TEXT.back} onClick={onClose} data-talk-compare-all-back=""><ChevronLeft aria-hidden="true" strokeWidth={2} /></button>
      <div className={styles.heading}>
        <h2 className={styles.title} data-talk-compare-all-title="">{compare.emoji && <span aria-hidden="true">{compare.emoji} </span>}{compare.title}</h2>
        <p className={styles.count} data-talk-compare-all-count="">{COMPARE_ALL_TEXT.count(count)}</p>
      </div>
    </header>
    <div className={styles.body}>
      {compare.line && <p className={styles.line} data-talk-compare-all-line="">{boundText(compare.line)}</p>}
      {compare.rows.length > 0 && <div className={styles.table} role="table" aria-label={compare.title} data-talk-compare-all-table="">
        <div className={styles.head2} role="row"><span role="columnheader">{left}</span><span role="columnheader">{right}</span></div>
        {compare.rows.map((row, index) => <div key={index} className={styles.row} role="row" data-talk-compare-all-row="">
          <span className={styles.key} role="cell">{boundText(row.name)}</span><span className={styles.value} role="cell">{boundText(row.value)}</span>
        </div>)}
      </div>}
      {/* 사진이 하나도 없는 상품 줄(가격 비교)은 빈 회색 그림 칸 격자 대신 글 목록 — 이름 · 가격을 자르지 않고, 출처 사이트는 제 줄(2026-12-09 점검 5차 G · scripts/rule-price-rows-readable.test.ts) */}
      {compare.items.length > 0 && !compare.items.some((item) => item.image) && <ol className={styles.list} data-talk-compare-all-list="">
        {compare.items.map((item, index) => {
          const body = <>
            <span className={styles.listName}>{COMPARE_KEYCAPS[index]} {boundText(item.name)}</span>
            {item.pick && <span className={styles.listPick} data-talk-compare-pick=""><b className={styles.badge}>{PICK_TEXT.badge}</b> {boundText(keepLastWords(item.pick))}</span>}
            {item.sub && <span className={styles.listSub} data-talk-compare-price="">{boundText(item.sub)}</span>}
            {item.source && <span className={styles.listSource} data-talk-compare-source="">{item.source}</span>}
            {item.reviews !== undefined && !item.pick && <span className={styles.listSource} data-talk-compare-reviews="">{reviewsText(item.reviews)}</span>}
            {/* 한 업체의 지점을 합친 줄(30차 10) — 지점마다 제 출처 링크 줄(카드와 같다) */}
            {item.branches && <span className={styles.branches} data-talk-compare-branches="">{item.branches.map((branch, at) => <a key={at} href={branch.url} target="_blank" rel="noopener noreferrer" className={styles.branch} data-talk-compare-branch="">{boundText(branch.name)}</a>)}</span>}
          </>;
          return <li key={index}>
            {kindHeadAt(compare.items, index) && <p className={styles.kind} data-talk-compare-kind="">{boundText(item.kind!)}</p>}
            {item.branches ? <div className={styles.listItem} data-talk-compare-all-item="" data-branches="">{body}</div>
              : <a href={item.url} target="_blank" rel="noopener noreferrer" className={styles.listItem} data-talk-compare-all-item="">{body}</a>}
          </li>;
        })}
      </ol>}
      {compare.items.some((item) => item.image) && <ol className={styles.grid} data-talk-compare-all-grid="">
        {compare.items.map((item, index) => <li key={index}>
          {kindHeadAt(compare.items, index) && <p className={styles.kind} data-talk-compare-kind="">{boundText(item.kind!)}</p>}
          <a href={item.url} target="_blank" rel="noopener noreferrer" className={styles.item} data-talk-compare-all-item="">
            {item.image ? <img src={item.image} alt="" loading="lazy" referrerPolicy="no-referrer" className={styles.photo} /> : <span className={styles.photo} aria-hidden="true" data-empty="" />}
            <span className={styles.name}>{COMPARE_KEYCAPS[index]} {boundText(item.name)}</span>
            {item.sub && <span className={styles.sub}>{boundText(item.sub)}</span>}
          </a>
        </li>)}
      </ol>}
    </div>
  </div></div>, document.body);
}
