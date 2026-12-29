import { useState, type CSSProperties } from "react";
import type { EasySummary } from "../../../lib/plan-builder/executive-summary";
import { leadLine, type PlanLead } from "../../../lib/plan-builder/plan-lead";
import { useT } from "../../../lib/i18n/client";
import styles from "./MoneyStrip.module.css";

const man = (value: number) => Math.round(Math.abs(value) / 10000).toLocaleString("ko-KR");
const num = (value: number) => value.toLocaleString("ko-KR");

/*
 * 돈 장 머리 — 계산 값으로 말할 수 있는 좋은 점만. 사실이 아닌 줄은 빠지고, 하나도 없으면 그리지 않는다.
 * 남는 돈은 돈 장 표에 있는 띠 경우(easy.headline)로만 말한다 — 예전 '최대로 채우면 한 달 ○만 원'은 표에 없는 판매량의 숫자였다(2026-12-13)
 */
export function GoodPoints({ easy }: { easy: EasySummary }) {
  const head = easy.headline;
  const points = [
    `한 ${easy.unit}마다 ${num(easy.contribution)}원이 남습니다. ${easy.enroll ? "수강료" : "판매가"}의 ${Math.round(easy.contribution / easy.price * 100)}%입니다.`,
    ...(easy.cap && easy.cap > easy.breakEven ? [`본전은 최대의 ${Math.round(easy.breakEven / easy.cap * 100)}%에서 끝납니다. 그 위는 모두 남는 구간입니다.`] : []),
    ...(head && head.net > 0 ? [`${head.label}(한 달 ${num(head.volume)}${easy.unit})에는 한 달 ${man(head.net)}만 원이 남습니다.`] : []),
  ];
  return <aside className={styles.good} aria-label="이 계획의 좋은 점">
    <h3>이 계획의 좋은 점</h3>
    <ul>{points.map(point => <li key={point}>{point}</li>)}</ul>
    <p className={styles.say}>어려워서 못 하는 것이 아닙니다. 하지 않아서 어려운 것입니다.<cite>세네카</cite></p>
  </aside>;
}

/** 계획서를 열면 처음 보이는 카드 — 결론과 오늘 할 일. 글은 '한눈에 보기' 장에서 그대로 온다(plan-lead.ts) */
export function PlanLeadCard({ lead }: { lead: PlanLead }) {
  const t = useT(), line = leadLine(lead);
  return <section className={styles.lead} aria-label={t("plan.lead.label")}>
    <h2>{lead.title}</h2>
    {line && <p>{line}</p>}
    {lead.first && <div className={styles.first}><span>{t("plan.lead.today")}</span><b>{lead.first}</b></div>}
  </section>;
}

/*
 * 계획서 위 숫자 띠(대표 결정 2026-11-30) — 예전 '쉽게 보기' 화면을 없애고 그 안의 막대 하나만 남겼다.
 * 계획서(종이) 바깥 위쪽에 따로 두고 접을 수 있다. 숫자는 문서 돈 장과 같은 계산 값이다(executive-summary.ts easy · 하루 환산은 돈 장과 같은 한 달 영업일).
 * 준비 돈('더 필요한 돈')은 여기서 말하지 않는다 — 계획서 본문과 기준(예산 범위의 아래 · 위)이 달라 두 숫자가 보였다.
 * 처음 자리는 돈 장 표의 띠 경우(easy.headline)다 — 그 자리에서는 경우 이름과 표의 한 달 남는 돈을 그대로 보인다.
 * 예전엔 '본전 + 1'에서 시작해 표에 없는 판매량 · 남는 돈('한 달 31건 팔면 17만 원')이 본문('39건이면 86만 원')과 따로 놀았다(2026-12-13 손님 눈 점검).
 */
export default function MoneyStrip({ easy, folded = false }: { easy: EasySummary; /** 위에 결론 카드가 있으면 접어 둔다 — 첫 화면의 큰 글씨가 결론과 따로 놀지 않게 */ folded?: boolean }) {
  // 하루 환산은 돈 장과 같은 영업일 · 같은 올림(executive-summary dailyBreakEven) — 예전엔 26일 고정 · 반올림이라 '본전 12개'를 팔아도 모자랐다(손님 여정 2026-11-30 2회차 장면 33)
  const days = easy.perDay ? easy.days : 1, per = easy.perDay ? "하루" : "한 달", unit = easy.unit;
  const t = useT(), head = easy.headline;
  const safe = Math.max(1, easy.perDay ? easy.dailyBreakEven : easy.breakEven), most = easy.cap ? Math.floor(easy.cap / days) : null;
  // 띠 경우가 처리량 끝에 걸려 반올림으로 한 칸 넘어도 막대 안에 들게 한다
  const cap = most != null && head ? Math.max(most, head.count) : most;
  const reachable = cap != null && cap > safe;
  // 막대는 돈 장 표에 있는 띠 경우에서 시작한다 — 표에 없는 판매량을 먼저 보이지 않는다
  const [sell, setSell] = useState(head ? head.count : safe);
  if (!reachable) return null;
  // 띠 경우 자리에서는 다시 곱하지 않고 표의 한 달 남는 돈을 그대로 쓴다(하루 반올림으로 몇천 원이 달라지지 않게)
  const named = head && sell === head.count ? head : null;
  const gain = named ? named.net : sell * days * easy.contribution - easy.fixed;
  const at = (count: number) => (count - 1) / Math.max(1, cap - 1);
  // 위에 결론 카드가 있으면 접어 두고 이름만 보인다. 펴면 같은 막대다
  return <details className={styles.strip} data-folded={folded || undefined} open={!folded}>
    <summary aria-label="몇 개 팔면 얼마 남는지 — 누르면 접거나 펴요">
      {folded && <span className={styles.name}>{t("plan.money.fold")}</span>}
      <span className={styles.count}>
        <span className={styles.if}>{named ? `${named.label} · ` : ""}{per} <b>{num(sell)}{unit}</b> {easy.enroll ? "오면" : "팔면"}</span>
        <span className={styles.then} data-neg={gain < 0 || undefined} role="status">{gain >= 0 && gain < 5000
          ? <><em>딱 본전</em>이에요</>
          /* 모자라면 몇천 원이어도 모자란다고 말한다 — 반올림해 '딱 본전'이라 하면 실제로는 손해다 */
          : <>{easy.perDay ? "한 달에 " : ""}<em>{gain < 0 ? Math.max(1, Math.ceil(-gain / 10000)).toLocaleString("ko-KR") : man(gain)}만 원</em> {gain > 0 ? "남아요" : "모자라요"}</>}</span>
      </span>
      <i className={styles.chev} aria-hidden="true" />
    </summary>
    <div className={styles.slide}>
      <input type="range" min={1} max={cap} value={sell} style={{ "--p": `${at(sell) * 100}%` } as CSSProperties} onChange={event => setSell(Number(event.target.value))} aria-label={`${per} ${easy.enroll ? "인원" : "판매량"}`} />
      <span className={styles.even} style={{ "--at": at(safe) } as CSSProperties}>본전 {num(safe)}{unit}</span>
    </div>
  </details>;
}
