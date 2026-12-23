"use client";

import { useRef, useState } from "react";
import { zoneTag, type RegionBenefit } from "../lib/facts/zones";
import { REGION_CARD_TITLE, REGION_TREE, REGION_WHOLE, regionPickSaid } from "../lib/providers/region-card";
import { TalkSheet } from "./talk-sheet";
import styles from "./talk-region-card.module.css";

/*
 * 지역 고르기 카드 — 지역을 묻는 말풍선 바로 아래(lib/providers/region-card.ts · 2026-12-22 사장님 "지역을 고르게 해 줘야 하는 거 아니야?" · 바나나3 시안 B).
 *   카드   시도 칩 17개(한 줄 5개) — 제목 · 도움 문장 없음(물음은 바로 위 말풍선이 한다)
 *   시트   칩을 누르면 그 시도 이름이 제목인 아래 시트: 맨 위 '○○ 전체'(굵게) → 시 · 군 · 구 한 단 목록. 저장 단추 없음 — 줄을 누르면 곧바로 손님 말로 간다
 *          시군구가 없는 시도(세종)는 칩을 누르면 곧바로 간다
 *   보내는 글은 regionPickSaid 한 곳 — 화면에 보이는 줄과 같은 지역으로 읽히는지 시험이 모든 줄을 본다(scripts/rule-region-pick.test.ts 2)
 *   혜택   사업장 주소를 고르는 일이면(card.benefit — 서버가 세금 표에서 계산해 싣는다 · lib/facts/benefits.ts regionBenefit) 주소지별 창업 세금 감면율을 함께 보인다:
 *          카드 아래 옅은 한 줄(시도 묶음별 값) · 시트 맨 위 옅은 한 줄(숫자가 무엇이고 어떤 조건인지) · 줄 오른쪽 꼬리표(그 시 · 군 · 구의 값 — 구역 표로 화면이 판정 · lib/facts/zones.ts zoneTag)
 *          꼬리표는 보이기만 한다 — 보내는 글(data-region-pick)은 그대로다. 2026-12-22 사장님: "사업자를 어디에 내야에 따라 … 디테일하게 우리가 알려줘야"
 * 고른 뒤에는 손님 말이 생겨 이 카드는 더 그려지지 않는다(app/plan/talk/TalkCards.tsx — live). 화면 규칙: scripts/ui-rules.d/region-pick.mjs
 */
export function TalkRegionCard({ onSay, benefit }: { onSay(text: string): void; benefit?: RegionBenefit }) {
  const [open, setOpen] = useState<string | null>(null);
  // 두 번 누름 막기 — 잠깐만(보내기가 조용히 안 됐을 때 다시 누를 수 있게 영영 잠그지 않는다)
  const lock = useRef(0);
  const pick = (sido: string, unit?: string) => {
    const now = Date.now();
    if (now - lock.current < 1500) return;
    lock.current = now;
    setOpen(null);
    onSay(regionPickSaid(sido, unit));
  };
  const units = REGION_TREE.find((item) => item.sido === open)?.units ?? [];
  const tag = (sido: string, unit?: string) => { const text = benefit ? zoneTag(benefit.main, sido, unit) : ""; return text ? <span className={styles.tag} data-region-tag="">{text}</span> : null; };
  return <section className={styles.card} data-region-card="" aria-label={REGION_CARD_TITLE}>
    <ul className={styles.chips}>
      {REGION_TREE.map((item) => <li key={item.sido}>
        <button type="button" data-region-sido={item.sido} aria-haspopup={item.units.length ? "dialog" : undefined} onClick={() => (item.units.length ? setOpen(item.sido) : pick(item.sido))}>{item.sido}</button>
      </li>)}
    </ul>
    {benefit && <p className={styles.note} data-region-benefit={benefit.id}>{benefit.summary}</p>}
    <TalkSheet name="region" title={open ?? REGION_CARD_TITLE} open={open !== null} onClose={() => setOpen(null)}>
      {open !== null && benefit && <p className={styles.legend} data-region-legend="">{benefit.legend}</p>}
      {open !== null && <ul className={styles.rows}>
        <li><button type="button" data-region-pick={regionPickSaid(open)} data-region-whole="" onClick={() => pick(open)}><span data-region-name="">{open} {REGION_WHOLE}</span>{tag(open)}</button></li>
        {units.map((unit) => <li key={unit}><button type="button" data-region-pick={regionPickSaid(open, unit)} onClick={() => pick(open, unit)}><span data-region-name="">{unit}</span>{tag(open, unit)}</button></li>)}
      </ul>}
    </TalkSheet>
  </section>;
}
