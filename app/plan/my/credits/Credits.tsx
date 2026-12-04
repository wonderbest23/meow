"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { TalkSheet } from "../../../../components/talk-sheet";
import { phoneFrameHost } from "../../../../lib/client/phone-frame";
import type { CreditHeads } from "../../../../lib/credits/heads";
import { PERIOD_WORD } from "../../../../lib/credits/copy";
import type { CreditPeriod } from "../../../../lib/credits/config";
import { loadNicepaySdk } from "../../../../lib/payments/nicepay-sdk";
import my from "../my.module.css";
import styles from "./credits.module.css";

/*
 * 사용량(대화 크레딧) — 참고 앱 구조(앱 코드 사실 credits · plans · consumables · 시스템 동작 credit_settings · credit_ticket_auto_use · credit_ticket_use · credit_balance_use):
 *   ① 초기화 쿠폰 줄(수량 + [쓰기]) ② 충전 크레딧 줄(수량 + [쓰기 시작]) ③ 자동 사용 스위치 둘(기본 꺼짐 — 돈 · 쿠폰이 저절로 나가는 설정을 기본으로 켜지 않는다) ④ [요금제 · 충전] → 요금제 시트.
 * 모양 출처는 credits.module.css 머리말(실측 · 대입). 원가(원 · 토큰)는 보이지 않는다 — 크레딧 수와 값(원)만(R-USE-1).
 * 결제: 기존 나이스페이 결제 길(POST /api/payments/plan/prepare, product "talk-credits") → 결제창 → 기존 결과 화면.
 */
export const CREDITS_TITLE = "사용량";
const AGREE_KEYS = ["service", "privacy", "aiLimitations", "refund", "digitalSupply", "personalizedDigitalNoRefund"] as const;
const key = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

type Option = { id: string; title: string; line: string; price: number; current: boolean };

export function Credits({ initial, openPlans }: { initial: CreditHeads | null; openPlans: boolean }) {
  const [heads, setHeads] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; failed?: boolean } | null>(null);
  const [sheet, setSheet] = useState(openPlans);
  const [pick, setPick] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const paying = useRef(false);

  useEffect(() => { if (window.location.hash === "#auto-use") document.getElementById("auto-use")?.scrollIntoView(); }, []);

  const options = useMemo<Option[]>(() => {
    if (!heads) return [];
    const period = PERIOD_WORD[heads.credits.period as CreditPeriod] ?? "오늘";
    const span = period === "오늘" ? "하루" : period === "이번 주" ? "한 주" : "한 달";
    const prices = new Map(heads.storekit.catalog.map((item) => [item.product_id, item]));
    const plans = heads.plans.items.flatMap((plan): Option[] => {
      const product = plan.product_ids[0] ? prices.get(plan.product_ids[0]) : undefined;
      return product ? [{ id: product.product_id, title: `${plan.label} · ${product.period_value}일`, line: `${span} ${plan.credits_text} 크레딧`, price: product.price, current: heads.plans.current === plan.id }] : [];
    });
    const extras = heads.consumables.items.flatMap((item): Option[] => {
      const product = item.product_ids[0] ? prices.get(item.product_ids[0]) : undefined;
      return product ? [{ id: product.product_id, title: item.label, line: item.kind === "reset_ticket" ? `${span} 한도를 한 번 다시 채워요` : `한도를 다 쓴 뒤 쓰는 크레딧`, price: product.price, current: false }] : [];
    });
    return [...plans, ...extras];
  }, [heads]);

  const act = async (body: Record<string, unknown>, done: string) => {
    if (busy) return;
    setBusy(true); setNote(null);
    const res = await fetch("/api/talk/credits", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const data = res ? await res.json().catch(() => null) as (CreditHeads & { notice?: string; error?: { message?: string } }) | null : null;
    if (res?.ok && data && "credits" in data) { setHeads(data); setNote({ text: data.notice ?? done }); }
    else setNote({ text: data?.error?.message ?? "지금은 바꾸지 못했어요. 잠시 후 다시 눌러 주세요.", failed: true });
    setBusy(false);
  };

  const pay = async () => {
    if (!pick || !agreed || paying.current) return;
    paying.current = true; setNote(null);
    try {
      const res = await fetch("/api/payments/plan/prepare", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ product: "talk-credits", creditProduct: pick, terms: Object.fromEntries(AGREE_KEYS.map((name) => [name, true])) }) });
      const data = await res.json() as { clientId?: string; sdkUrl?: string; orderId?: string; amount?: number; goodsName?: string; buyerEmail?: string | null; message?: string };
      if (!res.ok || !data.clientId || !data.orderId) { setNote({ text: data.message ?? "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요.", failed: true }); paying.current = false; return; }
      await loadNicepaySdk(data.sdkUrl);
      const host = phoneFrameHost() as { AUTHNICE?: { requestPay(options: Record<string, unknown>): void } };
      if (!host.AUTHNICE) throw new Error("SDK_LOAD_FAILED");
      host.AUTHNICE.requestPay({ clientId: data.clientId, method: "card", orderId: data.orderId, amount: data.amount, goodsName: data.goodsName, buyerEmail: data.buyerEmail ?? undefined, returnUrl: `${window.location.origin}/api/payments/plan/return`,
        fnError: (result: { errorMsg?: string; resultMsg?: string }) => { setNote({ text: result?.errorMsg ?? result?.resultMsg ?? "결제가 취소됐어요.", failed: true }); paying.current = false; } });
    } catch { setNote({ text: "결제창을 여는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.", failed: true }); paying.current = false; }
  };

  if (!heads) return <p className={styles.note} data-failed="" role="status">지금은 크레딧을 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>;
  const credits = heads.credits;
  const period = PERIOD_WORD[credits.period as CreditPeriod] ?? "오늘";
  const chosen = options.find((option) => option.id === pick) ?? null;

  return <div data-credits-screen="" aria-busy={busy || undefined}>
    <div className={styles.group}>
      <div className={my.pillItem}>
        <div className={my.pill} data-credits-row="tickets">
          <span className={my.pillLabel}>{credits.ticket_label}</span>
          <span className={styles.count}>{credits.tickets}장</span>
          <button type="button" className={styles.act} disabled={busy || credits.tickets <= 0} onClick={() => void act({ action: "credit_ticket_use", key: key() }, "")} data-credits-act="ticket">쓰기</button>
        </div>
        <p className={my.pillNote}>{`쓰면 ${period} 한도를 한 번 다시 채워요.`}</p>
      </div>
      <div className={my.pillItem}>
        <div className={my.pill} data-credits-row="balance">
          <span className={my.pillLabel}>충전 크레딧</span>
          <span className={styles.count}>{credits.balance_text}</span>
          <button type="button" className={styles.act} disabled={busy || credits.balance <= 0 || credits.credit_spending} onClick={() => void act({ action: "credit_balance_use" }, "충전 크레딧을 쓰기 시작했어요.")} data-credits-act="balance">{credits.credit_spending ? "쓰는 중" : "쓰기 시작"}</button>
        </div>
        <p className={my.pillNote}>{`${period} 한도를 다 쓴 뒤에 써요.`}</p>
      </div>
    </div>

    <section className={styles.group} id="auto-use" aria-labelledby="credits-auto" data-credits-auto="">
      <h2 id="credits-auto" className={styles.label}>자동 사용</h2>
      {([["ticket_auto_use", "쿠폰 자동 사용", credits.ticket_auto_use, "한도에 닿으면 쿠폰 1장을 저절로 써요."], ["credit_auto_use", "충전 크레딧 자동 사용", credits.credit_auto_use, "한도에 닿으면 충전 크레딧을 저절로 써요."]] as const).map(([id, label, on, line]) => <div key={id} className={my.pillItem}>
        <label className={my.pill} data-credits-switch={id}>
          <span className={my.pillLabel}>{label}</span>
          <input type="checkbox" role="switch" className={my.switch} checked={on} disabled={busy} aria-describedby={`credits-${id}`} onChange={(event) => void act({ action: "credit_settings", [id]: event.target.checked }, "저장했어요")} />
        </label>
        <p id={`credits-${id}`} className={my.pillNote}>{line}</p>
      </div>)}
    </section>

    <div className={styles.group}>
      <button type="button" className={`${my.pill} ${styles.openRow}`} onClick={() => setSheet(true)} data-credits-open="plans"><span className={my.pillLabel}>요금제 · 충전</span><span className={styles.count}>{heads.plans.items.find((plan) => plan.id === heads.plans.current)?.label ?? ""}</span></button>
    </div>
    <p className={styles.note} role="status" data-failed={note?.failed ? "" : undefined}>{note?.text ?? ""}</p>

    <TalkSheet name="credit-plans" title="요금제" open={sheet} onClose={() => setSheet(false)}>
      {options.length ? <ul className={styles.options} role="radiogroup" aria-label="요금제 · 충전">
        {options.map((option) => <li key={option.id}>
          <button type="button" role="radio" aria-checked={pick === option.id} className={styles.option} disabled={option.current} onClick={() => setPick(option.id)} data-credits-option={option.id}>
            <span className={styles.optionText}><b>{option.title}{option.current ? " · 지금 요금제" : ""}</b><span>{option.line}</span></span>
            <span className={styles.price}>{option.price.toLocaleString("ko-KR")}원</span>
          </button>
        </li>)}
      </ul> : <p className={styles.note}>아직 파는 요금제가 없어요.</p>}
      <label className={styles.agree}><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} data-credits-agree="" /><span>결제 전 필수 확인에 모두 동의해요(<a href="/terms" target="_blank" rel="noreferrer">이용약관</a> · <a href="/privacy" target="_blank" rel="noreferrer">개인정보</a> · <a href="/ai-notice" target="_blank" rel="noreferrer">AI 안내</a> · 환불 기준 · 제공 시점 · 청약철회 제한)</span></label>
      <button type="button" className={styles.pay} disabled={!chosen || !agreed} onClick={() => void pay()} data-credits-pay="">{chosen ? `${chosen.price.toLocaleString("ko-KR")}원 결제하기` : "고르면 결제할 수 있어요"}</button>
    </TalkSheet>
  </div>;
}
