"use client";

import { HandCoins } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import AdminNav from "../AdminNav";
import AdminLogin from "../AdminLogin";
import { FUNDING_COPY, bizNoLabel } from "../../../lib/funding/copy";
import { kstDate } from "../../../lib/funding/config";
import { won, type PayoutStage } from "../../../lib/funding/domain";
import type { AdminCampaignRow } from "../../../lib/funding/service";
import styles from "../../plan/funding/funding.module.css";

const T = FUNDING_COPY.admin;
type SessionState = { authenticated: boolean; configured: boolean };
type Listing = { campaigns: AdminCampaignRow[]; feeBps: number | null; mode: "immediate" | "reserve"; model: "direct" | "broker"; maxGoal: number };

/*
 * 운영자 펀딩 화면 — 확인 · 공개 / 되돌리기 / 마감 처리(다시 누르면 '확인 필요'를 이어서) / 1차 · 2차 지급.
 * 직접 판매는 [보낼 금액 계산](결제 확인 → 정산) → 은행에서 직접 이체 → [이체했어요](이체한 날 · 금액을 다시 적어 맞아야 기록).
 * 정산 계좌는 이 화면(관리자 세션)에서만 보인다. 글은 lib/funding/copy.ts FUNDING_COPY.admin.
 */
export default function AdminFundingPage() {
  const [session, setSession] = useState<SessionState | null>(null);
  const [data, setData] = useState<Listing | null>(null);
  const [off, setOff] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [entry, setEntry] = useState<Record<string, { on: string; amount: string }>>({});

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/funding", { cache: "no-store" });
    if (response.status === 404) { setOff(true); return; }
    if (response.ok) setData(await response.json());
  }, []);

  useEffect(() => {
    void fetch("/api/admin/support/session", { cache: "no-store" }).then((r) => r.json()).then((state: SessionState) => { setSession(state); if (state.authenticated) void load(); }).catch(() => setSession({ authenticated: false, configured: true }));
  }, [load]);

  async function act(id: string, body: Record<string, unknown>) {
    if (busy) return;
    setBusy(true); setMessage("");
    const response = await fetch(`/api/admin/funding/${encodeURIComponent(id)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
    const result = response ? await response.json().catch(() => ({})) : {};
    setMessage(response?.ok ? T.done : typeof result.message === "string" ? result.message : T.failed);
    await load(); setBusy(false);
  }

  if (!session) return <main className="admin-support-loading">{T.loading}</main>;
  if (!session.authenticated) return <AdminLogin title={T.title} description={T.loginNote} Icon={HandCoins} configured={session.configured} onLoggedIn={() => { setSession({ authenticated: true, configured: true }); void load(); }} />;

  return <>
    <AdminNav title={T.title} />
    <main className={styles.screen} data-admin-funding="">
      {off ? <p className={styles.status}>{T.off}</p> : null}
      {data ? <p className={styles.meta} data-admin-funding-settings="">{T.settings(data.feeBps === null ? T.feeUnset : `${data.feeBps / 100}%`, T.modeLabel[data.mode], T.modelLabel[data.model], won(data.maxGoal))}</p> : null}
      <p className={styles.status} role="status">{message}</p>
      {data && !data.campaigns.length ? <div className={styles.empty}><p>{T.empty}</p></div> : null}
      {data?.campaigns.map((row) => <section key={row.id} className={styles.layer} data-admin-funding-campaign={row.id} data-admin-funding-status={row.status}>
        <span className={styles.rowTop}><b>{row.title}</b><span className={styles.tag}>{T.status[row.status] ?? row.status}</span></span>
        <p className={styles.small}>{T.totals(won(row.total), won(row.goalAmount), row.paidCount, row.refunded ? won(row.refunded) : "")}</p>
        <p className={styles.small}>{row.seller.tradeName} · {row.seller.representative} · {bizNoLabel(row.seller.bizNo)} · {FUNDING_COPY.campaign.deadline(row.deadline)}</p>
        <p className={styles.meta} data-admin-funding-supply="">{row.supplyAgreedAt ? `${T.supply(kstDate(new Date(row.supplyAgreedAt)))} · ${row.supplyTermsVersion}` : T.supplyMissing}</p>
        {row.blockers.map((problem) => <p key={problem.field + problem.message} className={styles.problem}>{problem.message}</p>)}

        {row.status === "review" ? <div className={styles.actions}>
          <button type="button" className={styles.chip} disabled={busy || row.blockers.length > 0} onClick={() => act(row.id, { action: "approve" })} data-admin-funding-approve="">{T.approve}</button>
          <input className={styles.field} placeholder={T.rejectNote} value={notes[row.id] ?? ""} onChange={(e) => setNotes({ ...notes, [row.id]: e.target.value })} />
          <button type="button" className={styles.chip} data-tone="danger" disabled={busy} onClick={() => act(row.id, { action: "reject", note: notes[row.id] ?? "" })}>{T.reject}</button>
        </div> : null}

        {(row.status === "public" && row.deadlinePassed) || ((row.status === "succeeded" || row.status === "failed") && !row.settledAt) ? <div className={styles.actions}>
          {row.pending ? <p className={styles.problem}>{T.unsettled(row.pending)}</p> : null}
          <button type="button" className={styles.chip} disabled={busy} onClick={() => act(row.id, { action: "close" })} data-admin-funding-close="">{row.status === "public" ? T.close : T.closeAgain}</button>
        </div> : null}
        {(row.status === "succeeded" || row.status === "failed") && row.settledAt ? <p className={styles.meta} data-admin-funding-settled="">{T.settled}</p> : null}

        {row.status === "succeeded" && row.settledAt ? <>
          <p className={styles.meta} data-admin-funding-shipped="">{row.shippedAt ? T.shipped(kstDate(new Date(row.shippedAt)), row.secondFrom) : T.notShipped}</p>
          {([1, 2] as PayoutStage[]).map((stage) => {
            const payout = row.payouts.find((item) => item.stage === stage);
            const key = `${row.id}:${stage}`;
            const value = entry[key] ?? { on: "", amount: "" };
            if (stage === 2 && !row.payouts.some((item) => item.stage === 1 && item.status === "sent")) return null;
            return <div key={stage} className={styles.form} data-admin-funding-payout={stage}>
              <h3 className={styles.subhead}>{T.payoutHead(stage)}</h3>
              {payout ? <>
                <p className={styles.small}>{T.payoutLine(won(payout.gross), won(payout.fee), won(payout.net))}</p>
                <dl className={styles.rows}>
                  <div><dt>{T.sendAmount}</dt><dd data-admin-funding-amount="">{won(payout.amount)}</dd></div>
                  {payout.status !== "sent" ? <div><dt>{T.toAccount}</dt><dd data-admin-funding-account="">{row.account ? `${row.account.bank} ${row.account.number} · ${row.account.holder}` : T.noAccount}</dd></div> : null}
                </dl>
              </> : null}
              {payout?.status === "sent" ? <p className={styles.meta} data-admin-funding-sent="">{T.sent(payout.transferredOn, won(payout.transferredAmount ?? 0))}</p> : <>
                <button type="button" className={styles.chip} disabled={busy} onClick={() => act(row.id, { action: "payout", stage })} data-admin-funding-prepare={stage}>{T.prepare(stage)}</button>
                {payout?.status === "ready" ? <div className={styles.pair}>
                  <label className={styles.label}>{T.transferredOn}<input className={styles.field} type="date" value={value.on} onChange={(e) => setEntry({ ...entry, [key]: { ...value, on: e.target.value } })} data-admin-funding-on={stage} /></label>
                  <label className={styles.label}>{T.transferredAmount}<input className={styles.field} inputMode="numeric" value={value.amount} onChange={(e) => setEntry({ ...entry, [key]: { ...value, amount: e.target.value.replace(/[^0-9]/g, "") } })} data-admin-funding-typed={stage} /></label>
                </div> : null}
                {payout?.status === "ready" ? <button type="button" className={styles.press} disabled={busy || !value.on || !value.amount} onClick={() => act(row.id, { action: "transfer", stage, transferredOn: value.on, amount: Number(value.amount) })} data-admin-funding-transferred={stage}>{T.transferred}</button> : null}
              </>}
            </div>;
          })}
        </> : null}
      </section>)}
      <button type="button" className={styles.quiet} onClick={() => void load()}>{T.refresh}</button>
    </main>
  </>;
}
