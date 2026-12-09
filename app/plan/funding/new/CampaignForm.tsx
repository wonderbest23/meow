"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { campaignProblems, SELLER_FIELDS, won, type Problem, type Seller } from "../../../../lib/funding/domain";
import { SubScreen } from "../../my/SubScreen";
import { FUNDING_COPY } from "../../../../lib/funding/copy";
import styles from "../funding.module.css";

export type RewardValue = { name: string; price: number; quantity: number; shipMonth: string; delayPromise: string };
export type AccountValue = { bank: string; number: string; holder: string };
export type FormValue = {
  id: string | null; title: string; summary: string; goalAmount: number; deadline: string; withdrawalNote: string; seller: Seller; rewards: RewardValue[]; reviewNote: string;
  /** 공급 약정 동의 칸 · 정산 계좌가 저장돼 있는지(계좌 자체는 서버가 다시 보내지 않는다) */
  supplyAgreed: boolean; hasPayoutAccount: boolean;
};
export type FormLimits = { maxGoal: number; firstPercent: number; direct: boolean };

const EMPTY_REWARD: RewardValue = { name: "", price: 0, quantity: 0, shipMonth: "", delayPromise: "" };
const EMPTY: FormValue = { id: null, title: "", summary: "", goalAmount: 0, deadline: "", withdrawalNote: "", seller: { tradeName: "", representative: "", bizNo: "", address: "", contact: "" }, rewards: [EMPTY_REWARD], reviewNote: "", supplyAgreed: false, hasPayoutAccount: false };
const EMPTY_ACCOUNT: AccountValue = { bank: "", number: "", holder: "" };
const ACCOUNT_FIELDS = ["bank", "number", "holder"] as const;
const T = FUNDING_COPY.form;
const digits = (text: string) => { const value = Number(text.replace(/[^0-9]/g, "").slice(0, 10)); return Number.isSafeInteger(value) ? value : 0; };

/*
 * 모집 만들기 — 칸을 채우면 그 자리에서 빠진 칸 · 금지 문구(수익 · 원금 · 이자 · 배당 · 지분 …)를 알려 준다(검사는 서버와 같은 함수 campaignProblems).
 * [저장]은 초안으로, [확인 요청]은 저장 뒤 오늘창업 확인으로 보낸다(문제가 있으면 서버도 거절).
 */
export default function CampaignForm({ initial, limits }: { initial: FormValue | null; limits: FormLimits }) {
  const router = useRouter();
  const [value, setValue] = useState<FormValue>(initial ?? EMPTY);
  const [touched, setTouched] = useState<Set<string>>(new Set(initial ? ["*"] : []));
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState("");
  const [account, setAccount] = useState<AccountValue>(EMPTY_ACCOUNT);
  const accountFilled = ACCOUNT_FIELDS.every((key) => account[key].trim()) ? true : false;
  const problems = useMemo(() => campaignProblems({
    ...value, supplyAgreedAt: value.supplyAgreed ? "agreed" : null, hasPayoutAccount: limits.direct ? value.hasPayoutAccount || accountFilled : undefined,
  }, new Date(), { maxGoal: limits.maxGoal }), [value, accountFilled, limits]);
  const shown = (field: string): Problem[] => problems.filter((problem) => problem.field === field && (touched.has("*") || touched.has(field) || problem.message.includes(T.forbiddenMark)));
  const touch = (field: string) => setTouched((prev) => new Set(prev).add(field));
  const set = (patch: Partial<FormValue>) => setValue({ ...value, ...patch });
  const setSeller = (key: keyof Seller, text: string) => set({ seller: { ...value.seller, [key]: text } });
  const setReward = (index: number, patch: Partial<RewardValue>) => set({ rewards: value.rewards.map((reward, i) => (i === index ? { ...reward, ...patch } : reward)) });

  const Problems = ({ field }: { field: string }) => <>{shown(field).map((problem) => <p key={problem.message} className={styles.problem} data-funding-problem={field}>{problem.message}</p>)}</>;
  const invalid = (field: string) => (shown(field).length ? true : undefined);

  async function save(review: boolean) {
    if (busy) return;
    setBusy(true); setStatus(""); setTouched(new Set(["*"]));
    try {
      const response = await fetch(value.id ? `/api/funding/campaigns/${encodeURIComponent(value.id)}` : "/api/funding/campaigns", {
        method: value.id ? "PATCH" : "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...value, ...(accountFilled ? { payoutAccount: account } : {}) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) { setStatus(typeof data.message === "string" ? data.message : T.saveFailed); return; }
      const id = typeof data.id === "string" ? data.id : value.id;
      setValue((prev) => ({ ...prev, id, hasPayoutAccount: prev.hasPayoutAccount || accountFilled }));
      if (accountFilled) setAccount(EMPTY_ACCOUNT);
      if (!review) { setStatus(T.saved); return; }
      const sent = await fetch(`/api/funding/campaigns/${encodeURIComponent(id ?? "")}/review`, { method: "POST" });
      const result = await sent.json().catch(() => ({}));
      if (!sent.ok) { setStatus(typeof result.message === "string" ? T.fixRed(result.message) : T.reviewFailed); return; }
      router.push("/plan/funding/manage");
    } catch { setStatus(T.saveRetry); }
    finally { setBusy(false); }
  }

  return <SubScreen id="funding-new" title={value.id ? FUNDING_COPY.editTitle : FUNDING_COPY.newTitle} tone="gray" back={{ href: "/plan/funding/manage", label: T.back }}>
    <div className={styles.screen} data-funding-screen="new">
      {value.reviewNote ? <p className={styles.problem} data-funding-review-note="">{FUNDING_COPY.manage.reviewNote(value.reviewNote)}</p> : null}
      <section className={styles.notice} role="note"><p className={styles.small}>{T.intro}</p><p className={styles.small} data-funding-limits="">{T.limits(won(limits.maxGoal))}</p></section>

      <section className={`${styles.layer} ${styles.form}`} data-funding-form="what">
        <h2>{T.what}</h2>
        <label className={styles.label}>{T.title}<input className={styles.field} value={value.title} maxLength={60} onChange={(e) => set({ title: e.target.value })} onBlur={() => touch("title")} aria-invalid={invalid("title")} data-funding-field="title" /></label>
        <Problems field="title" />
        <label className={styles.label}>{T.summary}<textarea className={styles.field} value={value.summary} maxLength={3000} onChange={(e) => set({ summary: e.target.value })} onBlur={() => touch("summary")} aria-invalid={invalid("summary")} data-funding-field="summary" /></label>
        <Problems field="summary" />
        <div className={styles.pair}>
          <label className={styles.label}>{T.goal}<input className={styles.field} inputMode="numeric" value={value.goalAmount ? value.goalAmount.toLocaleString("ko-KR") : ""} onChange={(e) => set({ goalAmount: digits(e.target.value) })} onBlur={() => touch("goalAmount")} aria-invalid={invalid("goalAmount")} data-funding-field="goalAmount" /></label>
          <label className={styles.label}>{T.deadline}<input className={styles.field} type="date" value={value.deadline} onChange={(e) => set({ deadline: e.target.value })} onBlur={() => touch("deadline")} aria-invalid={invalid("deadline")} data-funding-field="deadline" /></label>
        </div>
        <Problems field="goalAmount" /><Problems field="deadline" />
      </section>

      <section className={styles.layer} data-funding-form="rewards">
        <h2>{T.rewards}</h2>
        {value.rewards.map((reward, index) => <div key={index} className={`${styles.rewardEdit} ${styles.form}`}>
          <label className={styles.label}>{T.rewardName}<input className={styles.field} value={reward.name} maxLength={60} onChange={(e) => setReward(index, { name: e.target.value })} onBlur={() => touch(`rewards.${index}.name`)} aria-invalid={invalid(`rewards.${index}.name`)} data-funding-field={`rewards.${index}.name`} /></label>
          <Problems field={`rewards.${index}.name`} />
          <div className={styles.pair}>
            <label className={styles.label}>{T.price}<input className={styles.field} inputMode="numeric" value={reward.price ? reward.price.toLocaleString("ko-KR") : ""} onChange={(e) => setReward(index, { price: digits(e.target.value) })} onBlur={() => touch(`rewards.${index}.price`)} aria-invalid={invalid(`rewards.${index}.price`)} /></label>
            <label className={styles.label}>{T.quantity}<input className={styles.field} inputMode="numeric" value={reward.quantity || ""} onChange={(e) => setReward(index, { quantity: digits(e.target.value) })} onBlur={() => touch(`rewards.${index}.quantity`)} aria-invalid={invalid(`rewards.${index}.quantity`)} /></label>
          </div>
          <Problems field={`rewards.${index}.price`} /><Problems field={`rewards.${index}.quantity`} />
          <label className={styles.label}>{T.shipMonth}<input className={styles.field} type="month" value={reward.shipMonth} onChange={(e) => setReward(index, { shipMonth: e.target.value })} onBlur={() => touch(`rewards.${index}.shipMonth`)} aria-invalid={invalid(`rewards.${index}.shipMonth`)} /></label>
          <Problems field={`rewards.${index}.shipMonth`} />
          <label className={styles.label}>{T.delayPromise}<input className={styles.field} value={reward.delayPromise} maxLength={300} placeholder={T.delayExample} onChange={(e) => setReward(index, { delayPromise: e.target.value })} onBlur={() => touch(`rewards.${index}.delayPromise`)} aria-invalid={invalid(`rewards.${index}.delayPromise`)} /></label>
          <Problems field={`rewards.${index}.delayPromise`} />
          {value.rewards.length > 1 ? <button type="button" className={styles.chip} onClick={() => set({ rewards: value.rewards.filter((_, i) => i !== index) })}>{T.removeReward}</button> : null}
        </div>)}
        {value.rewards.length < 5 ? <button type="button" className={styles.chip} onClick={() => set({ rewards: [...value.rewards, EMPTY_REWARD] })} data-funding-add-reward="">{T.addReward}</button> : null}
        <Problems field="rewards" />
      </section>

      <section className={`${styles.layer} ${styles.form}`} data-funding-form="seller">
        <h2>{T.seller}</h2>
        <p className={styles.small}>{T.sellerNote}</p>
        {SELLER_FIELDS.map(({ key, label }) => <div key={key} className={styles.form}>
          <label className={styles.label}>{label}<input className={styles.field} value={value.seller[key]} inputMode={key === "bizNo" ? "numeric" : undefined} onChange={(e) => setSeller(key, e.target.value)} onBlur={() => touch(`seller.${key}`)} aria-invalid={invalid(`seller.${key}`)} data-funding-field={`seller.${key}`} /></label>
          <Problems field={`seller.${key}`} />
        </div>)}
        <label className={styles.label}>{T.withdrawal}<input className={styles.field} value={value.withdrawalNote} maxLength={600} placeholder={T.withdrawalExample} onChange={(e) => set({ withdrawalNote: e.target.value })} data-funding-field="withdrawalNote" /></label>
        <Problems field="withdrawalNote" />
      </section>

      {limits.direct ? <section className={`${styles.layer} ${styles.form}`} data-funding-form="account">
        <h2>{T.account}</h2>
        <p className={styles.small}>{value.hasPayoutAccount ? T.accountSaved : T.accountNote}</p>
        {ACCOUNT_FIELDS.map((key) => <label key={key} className={styles.label}>{key === "bank" ? T.bank : key === "number" ? T.accountNumber : T.holder}
          <input className={styles.field} value={account[key]} maxLength={30} autoComplete="off" inputMode={key === "number" ? "numeric" : undefined} onChange={(e) => setAccount({ ...account, [key]: e.target.value })} onBlur={() => touch("payoutAccount")} data-funding-field={`account.${key}`} />
        </label>)}
        <Problems field="payoutAccount" />
      </section> : null}

      <section className={`${styles.layer} ${styles.form}`} data-funding-form="supply">
        <h2>{FUNDING_COPY.supply.title}</h2>
        <ul className={styles.bullets}>{FUNDING_COPY.supply.lines(limits.firstPercent).map((line) => <li key={line}>{line}</li>)}</ul>
        <label className={styles.agree}>
          <input type="checkbox" checked={value.supplyAgreed} onChange={(e) => { set({ supplyAgreed: e.target.checked }); touch("supply"); }} data-funding-supply-agree="" />
          <span>{FUNDING_COPY.supply.agree}</span>
        </label>
        <Problems field="supply" />
      </section>

      <p className={styles.status} role="status" data-funding-form-status="">{status}</p>
      <div className={styles.dock}>
        <div className={styles.sheetActions}>
          <button type="button" className={styles.press} disabled={busy} onClick={() => save(true)} data-funding-review="">{T.review(problems.length)}</button>
          <button type="button" className={styles.quiet} disabled={busy} onClick={() => save(false)} data-funding-save="">{T.saveDraft}</button>
        </div>
      </div>
    </div>
  </SubScreen>;
}
