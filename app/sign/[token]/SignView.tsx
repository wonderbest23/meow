"use client";

import { useEffect, useState } from "react";
import { SignPad } from "../../../components/sign-pad";
import { TalkSheet } from "../../../components/talk-sheet";
import { useT } from "../../../lib/i18n/client";
import type { MessageKey } from "../../../lib/i18n";
import { DECLINE_REASONS, type DeclineReason } from "../../../lib/sign-link/config";
import { koreaTime, type Stroke } from "../../../lib/sign-link/domain";
import type { PublicView } from "../../../lib/sign-link/service";
import { downloadFile } from "../../../lib/talk/share";
import styles from "./sign.module.css";

/*
 * 받은 사람 화면(휴대폰 폭 하나) — 누가 보낸 무슨 문서 · [문서 보기] · 일반 전자서명 안내 · 동의 · 이름 · 서명 그리기 · [서명하기] / [서명하지 않기](까닭 시트).
 * 서명 뒤: 서명했어요 · [서명본 내려받기]. 거절 뒤 · 없는 링크: 한 줄. 토큰은 API 주소가 아니라 몸으로 보낸다(/api/sign). 글은 i18n(sign.*).
 */
type Reply = { ok?: boolean; view?: PublicView; error?: { code?: string } };
const call = (body: Record<string, unknown>) => fetch("/api/sign", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), referrerPolicy: "no-referrer", cache: "no-store" });
const ERR: Record<string, MessageKey> = { name_mismatch: "sign.err.name_mismatch", no_consent: "sign.err.no_consent", bad_strokes: "sign.err.bad_strokes", doc_changed: "sign.err.doc_changed", already: "sign.err.already", bad_reason: "sign.err.bad_reason", busy: "sign.err.busy" };
const REASON: Record<DeclineReason, MessageKey> = { content: "sign.reason.content", not_me: "sign.reason.not_me", later: "sign.reason.later", other: "sign.reason.other" };

export default function SignView({ token }: { token: string }) {
  const tr = useT();
  const [view, setView] = useState<PublicView | null>(null);
  const [gone, setGone] = useState(false);
  const [consent, setConsent] = useState(false);
  const [name, setName] = useState("");
  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [failed, setFailed] = useState<"busy" | "network" | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState<DeclineReason | null>(null);

  // 열 때 한 번만 읽는다(열람 기록) — useT 는 그릴 때마다 새 함수라 의존 목록에 넣지 않는다(넣으면 되풀이 호출)
  useEffect(() => {
    let alive = true;
    void call({ action: "view", token }).then(async (res) => {
      const reply = (await res.json().catch(() => ({}))) as Reply;
      if (!alive) return;
      if (reply.ok && reply.view) setView(reply.view);
      else if (res.status === 404) setGone(true);
      else setFailed(res.status === 429 ? "busy" : "network");
    }).catch(() => { if (alive) setFailed("network"); });
    return () => { alive = false; };
  }, [token]);

  const openPdf = async (action: "document" | "signed") => {
    setWhy("");
    const res = await call({ action, token }).catch(() => null);
    if (!res?.ok) { setWhy(tr(res?.status === 404 ? "sign.goneTitle" : "sign.err.network")); return; }
    const blob = await res.blob();
    downloadFile(new File([blob], `${(view?.title ?? "document").replace(/[\\/:*?"<>|]/g, "")}${action === "signed" ? "-signed" : ""}.pdf`, { type: "application/pdf" }));
  };
  const submit = async (action: "sign" | "decline") => {
    if (busy) return;
    setBusy(true); setWhy("");
    const res = await call(action === "sign" ? { action, token, name, consent, strokes } : { action, token, reason }).catch(() => null);
    const reply = (res ? await res.json().catch(() => ({})) : { error: { code: "network" } }) as Reply;
    setBusy(false);
    if (reply.ok && reply.view) { setView(reply.view); setDeclining(false); return; }
    if (res?.status === 404) { setGone(true); return; }
    setWhy(tr(ERR[reply.error?.code ?? ""] ?? "sign.err.network"));
  };

  if (gone) return <main className={styles.page} data-sign-screen="gone"><section className={styles.result}><h1 className={styles.resultTitle}>{tr("sign.goneTitle")}</h1><p className={styles.muted}>{tr("sign.goneLine")}</p></section></main>;
  if (!view) return <main className={styles.page} data-sign-screen="loading"><p className={styles.muted} role="status">{failed ? tr(failed === "busy" ? "sign.err.busy" : "sign.err.network") : why || tr("sign.loading")}</p></main>;
  if (view.look === "signed") return <main className={styles.page} data-sign-screen="signed">
    <section className={styles.result}>
      <h1 className={styles.resultTitle}>{tr("sign.doneTitle")}</h1>
      <p className={styles.docName}>{view.title}</p>
      <p className={styles.muted}>{koreaTime(view.signedAt)}</p>
      <p className={styles.muted}>{tr("sign.doneLine")}</p>
      <button type="button" className={styles.primary} onClick={() => void openPdf("signed")} data-sign-download="">{tr("sign.download")}</button>
      {why ? <p className={styles.why} role="alert">{why}</p> : null}
    </section>
  </main>;
  if (view.look === "declined") return <main className={styles.page} data-sign-screen="declined"><section className={styles.result}><h1 className={styles.resultTitle}>{tr("sign.declinedTitle")}</h1><p className={styles.docName}>{view.title}</p><p className={styles.muted}>{tr("sign.declinedLine")}</p></section></main>;

  return <main className={styles.page} data-sign-screen="open">
    <header className={styles.head}>
      <p className={styles.eyebrow}>{tr("sign.title")}</p>
      <h1 className={styles.title}>{tr("sign.from", { sender: view.sender })}</h1>
    </header>
    <section className={styles.card}>
      <dl className={styles.pairs}>
        <div><dt>{tr("sign.doc")}</dt><dd>{view.title} · {tr("sign.pages", { n: view.pages })}</dd></div>
        <div><dt>{tr("sign.signer")}</dt><dd>{view.signer}</dd></div>
        <div><dt>{tr("sign.due")}</dt><dd>{koreaTime(view.expiresAt).slice(0, 16)}</dd></div>
      </dl>
      <button type="button" className={styles.secondary} onClick={() => void openPdf("document")} data-sign-view-doc="">{tr("sign.view")}</button>
      {view.ownerSigned ? <p className={styles.muted}>{tr("sign.ownerSigned")}</p> : null}
    </section>
    <section className={styles.notice}>
      <p>{tr("sign.kind")}</p>
      <p>{tr("sign.law")}</p>
      <p>{tr("sign.keep")}</p>
    </section>
    <label className={styles.check}><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} data-sign-consent="" /><span>{tr("sign.consent")}</span></label>
    <label className={styles.field}><span>{tr("sign.nameLabel")}</span>
      <input value={name} onChange={(event) => { setName(event.target.value); setWhy(""); }} placeholder={tr("sign.nameHint")} autoComplete="name" maxLength={30} data-sign-name="" />
    </label>
    <SignPad strokes={strokes} onChange={setStrokes} label={tr("sign.padLabel")} clear={tr("sign.clear")} disabled={busy} />
    {why ? <p className={styles.why} role="alert">{why}</p> : null}
    <div className={styles.actions}>
      <button type="button" className={styles.primary} disabled={busy || !consent || !name.trim() || !strokes.length} onClick={() => void submit("sign")} data-sign-submit="">{tr(busy ? "sign.submitting" : "sign.submit")}</button>
      <button type="button" className={styles.quiet} disabled={busy} onClick={() => { setWhy(""); setDeclining(true); }} data-sign-decline="">{tr("sign.decline")}</button>
    </div>
    <TalkSheet name="sign-decline" title={tr("sign.declineTitle")} open={declining} onClose={() => setDeclining(false)}>
      <div className={styles.reasons} role="radiogroup" aria-label={tr("sign.declineTitle")}>
        {DECLINE_REASONS.map((item) => <button key={item} type="button" role="radio" aria-checked={reason === item} className={styles.reason} data-chosen={reason === item ? "" : undefined} onClick={() => setReason(item)} data-sign-reason={item}>{tr(REASON[item])}</button>)}
      </div>
      {why && declining ? <p className={styles.why} role="alert">{why}</p> : null}
      <div className={styles.sheetActions}><button type="button" className={styles.primary} disabled={!reason || busy} onClick={() => void submit("decline")} data-sign-decline-submit="">{tr("sign.decline")}</button></div>
    </TalkSheet>
  </main>;
}
