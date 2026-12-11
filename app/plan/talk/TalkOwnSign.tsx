"use client";

import { useEffect, useRef, useState } from "react";
import { SignPad } from "../../../components/sign-pad";
import { TalkSheet } from "../../../components/talk-sheet";
import approval from "../../../components/agent-approval-card.module.css";
import { useT } from "../../../lib/i18n/client";
import type { TalkOutboundCard } from "../../../lib/integrations/card";
import type { Stroke } from "../../../lib/sign-link/domain";
import { boundTextWithTag } from "../../../components/bound-text";
import { TalkBadge } from "../../../components/talk-badge";
import { badgeTone } from "../../../lib/talk/card-text";
import { downloadFile, shareText } from "../../../lib/talk/share";
import { KeyValue } from "../../../components/talk-key-value";
import { keyPairs } from "../../../lib/talk/key-values";
import own from "./outbound-card.module.css";
import styles from "./talk.module.css";
import type { OutboundSave } from "./TalkOutbound";

/*
 * 자체 서명 링크 카드(request_signature · SIGN_LINK_ENABLED — lib/sign-link). 승인 카드 틀 그대로(components/agent-approval-card.module.css).
 *   만들기 전   문서 · 서명할 사람 · 기한 + [내 서명 먼저 넣기](시트: 이름 · 서명 그리기) · [취소] [서명 링크 만들기]
 *   만든 뒤     링크 한 줄 + [링크 복사] [공유] · [요청 취소]. 링크(토큰)는 카드에 저장하지 않는다 — 다시 열면 [새 링크 받기](옛 링크는 끊김)
 *   상태        열 때마다 한 번 읽는다(열람 · 서명 끝 · 거절 · 취소). 제목 옆 작은 표로 보인다(문장 줄 없음 — 서명 끝이면 '서명본을 모음함에 넣었어요.' 한 줄만). 서명 끝이면 [서명본 보기](서명본 PDF) — 결과 한 줄은 AI 말풍선으로 한 번
 * 서버: /api/talk/outbound action sign · sign_status · sign_cancel · sign_relink · sign_pdf(lib/sign-link/outbound.ts). AI 를 부르지 않는다.
 */
type Reply = { ok?: boolean; live?: string; link?: string; state?: TalkOutboundCard["state"]; opened?: boolean; ended?: boolean; line?: string; artifactId?: string; error?: { message?: string } };
const call = (body: Record<string, unknown>) => fetch("/api/talk/outbound", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const json = (body: Record<string, unknown>): Promise<Reply> => call(body).then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch(() => ({ error: {} }));

export function TalkOwnSign({ card, onSave }: { card: TalkOutboundCard; onSave?: OutboundSave }) {
  const tr = useT();
  const [busy, setBusy] = useState<"approve" | "decline" | "work" | null>(null);
  const [why, setWhy] = useState("");
  const [link, setLink] = useState("");
  const [note, setNote] = useState("");
  const [sheet, setSheet] = useState(false);
  const [ownName, setOwnName] = useState("");
  const [ownStrokes, setOwnStrokes] = useState<Stroke[]>([]);
  const [mark, setMark] = useState<{ name: string; strokes: Stroke[] } | null>(null);
  const pressed = useRef(false);
  const made = card.chosen === "approve" && Boolean(card.live);
  const state = card.state ?? (made ? "waiting" : undefined);

  // 만든 뒤 — 열 때 한 번 상태를 읽는다. 끝났으면 결과 한 줄을 남기고 더 읽지 않는다
  useEffect(() => {
    if (!made || card.ended || !onSave || !card.live) return;
    let alive = true;
    void json({ action: "sign_status", ticket: card.live }).then((reply) => {
      if (!alive || !reply.ok) return;
      if (reply.ended) onSave(card.id, { ended: true, state: reply.state, opened: true, result: reply.line ?? "", ...(reply.artifactId ? { signedArtifactId: reply.artifactId } : {}) }, reply.line);
      else if (reply.opened && !card.opened) onSave(card.id, { opened: true });
    });
    return () => { alive = false; };
  }, [made, card.id, card.live, card.ended, card.opened, onSave]);

  const full = link ? `${window.location.origin}${link}` : "";
  const answer = async (choice: "approve" | "decline") => {
    if (pressed.current || card.chosen || !onSave) return;
    pressed.current = true; setBusy(choice); setWhy("");
    if (choice === "decline") { onSave(card.id, { chosen: "decline" }, tr("integ.linkDeclined")); return; }
    const reply = await json({ action: "sign", ticket: card.ticket ?? "", ...(mark ? { owner_mark: mark } : {}) });
    if (!reply.ok || !reply.live || !reply.link) { pressed.current = false; setBusy(null); setWhy(reply.error?.message || tr("integ.linkFailed")); return; }
    setLink(reply.link); setBusy(null);
    onSave(card.id, { chosen: "approve", live: reply.live, state: "waiting", result: tr("integ.linkMade") }, tr("integ.linkMadeSay"));
  };
  const work = async (action: "sign_cancel" | "sign_relink") => {
    if (busy || !card.live || !onSave) return;
    setBusy("work"); setWhy(""); setNote("");
    const reply = await json({ action, ticket: card.live });
    setBusy(null);
    if (!reply.ok) { setWhy(reply.error?.message || tr("integ.linkFailed")); return; }
    if (action === "sign_relink" && reply.link) setLink(reply.link);
    if (action === "sign_cancel") { setLink(""); onSave(card.id, { ended: true, state: "canceled", result: tr("integ.linkCanceled") }, tr("integ.linkCanceled")); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(full); setNote(tr("integ.linkCopied")); } catch { setWhy(tr("integ.linkFailed")); } };
  const share = async () => { const out = await shareText(`${tr("integ.linkShareText")} ${full}`, navigator, tr("integ.linkShareText")); if (out === "copied") setNote(tr("integ.linkCopied")); else if (out === "failed") setWhy(tr("integ.linkFailed")); };
  const viewSigned = async () => {
    if (!card.live) return;
    setWhy("");
    const res = await call({ action: "sign_pdf", ticket: card.live }).catch(() => null);
    if (!res?.ok) { setWhy(tr("integ.linkFailed")); return; }
    const title = card.rows[0]?.value ?? "signed";
    downloadFile(new File([await res.blob()], `${title.replace(/[\\/:*?"<>|]/g, "")}-signed.pdf`, { type: "application/pdf" }));
  };
  const chosen = card.chosen ?? (busy === "approve" || busy === "decline" ? busy : null);
  // 상태는 제목 옆 작은 표(종류 표 — 카드 글 규칙 data/talk/card-text.json). 문장 줄은 표가 말하지 않는 사실(서명본을 모음함에 넣음)만 — 2026-12-11
  const tag = state === "signed" ? tr("integ.linkSigned") : state === "declined" ? tr("integ.linkDeclinedLine") : state === "canceled" ? tr("integ.linkCanceledTag") : card.opened ? tr("integ.linkOpened") : made ? tr("integ.linkWaiting") : "";
  const status = state === "signed" ? tr("integ.linkSignedLine") : "";

  return <div className={styles.run} data-talk-card="outbound" data-outbound-mode="sign" data-outbound-via="link" data-sign-state={state ?? "ask"}>
    <p className={styles.ai}>{card.question}</p>
    <div className={approval.card} {...(chosen ? { "data-answered": "" } : {})}>
      <div className={approval.head}><span className={approval.emoji} aria-hidden="true">{card.emoji}</span><span className={approval.title}>{tag ? boundTextWithTag(card.title, <TalkBadge tone={badgeTone("sign", state === "signed" || state === "declined" || state === "canceled" ? state : card.opened ? "opened" : "waiting")} data-sign-tag={state ?? ""}>{tag}</TalkBadge>) : card.title}</span></div>
      <div className={approval.body}>
        <dl className={approval.pairs}>
          {card.rows.map((row) => <div key={row.name}><dt>{row.name}</dt><dd className={own.full}><KeyValue kind="outbound" role="pair" on={keyPairs("outbound", card.rows.map((one) => one.name)).has(row.name)}>{row.value}</KeyValue></dd></div>)}
        </dl>
      </div>
      {!chosen ? <button type="button" className={own.ownFirst} onClick={() => { setOwnName(mark?.name ?? ""); setOwnStrokes(mark?.strokes ?? []); setSheet(true); }} data-sign-own-first="">{mark ? tr("integ.linkOwnDone") : tr("integ.linkOwnFirst")}</button> : null}
      {made && !card.ended ? <div className={own.linkBox} data-sign-link-box="">
        {full ? <p className={own.linkText} data-sign-link="">{full}</p> : <p className={own.linkNote}>{tr("integ.linkRelinkLine")}</p>}
        <div className={own.linkButtons}>
          {full ? <><button type="button" onClick={() => void copy()} data-sign-copy="">{tr("integ.linkCopy")}</button><button type="button" onClick={() => void share()} data-sign-share="">{tr("integ.linkShare")}</button></>
            : <button type="button" disabled={busy === "work"} onClick={() => void work("sign_relink")} data-sign-relink="">{tr("integ.linkRelink")}</button>}
          <button type="button" className={own.linkCancel} disabled={busy === "work"} onClick={() => void work("sign_cancel")} data-sign-cancel="">{tr("integ.linkCancel")}</button>
        </div>
      </div> : null}
      {status ? <p className={own.linkStatus} data-sign-status="">{status}</p> : null}
      {state === "signed" ? <div className={own.linkButtons}><button type="button" className={own.linkPrimary} onClick={() => void viewSigned()} data-sign-view-signed="">{tr("integ.linkSignedView")}</button></div> : null}
      {!made ? <div className={approval.buttons}>
        <button type="button" className={approval.no} disabled={Boolean(chosen)} {...(chosen === "decline" ? { "data-chosen": "" } : {})} onClick={() => void answer("decline")}>{tr(chosen === "decline" ? "integ.cancelMark" : "integ.cancel")}</button>
        <button type="button" className={approval.yes} disabled={Boolean(chosen)} {...(chosen === "approve" ? { "data-chosen": "" } : {})} onClick={() => void answer("approve")} data-sign-make="">{chosen === "approve" ? tr(card.chosen ? "integ.linkMade" : "integ.linkMaking") : card.verb}</button>
      </div> : null}
      {note ? <p className={own.linkNote} role="status">{note}</p> : null}
      {why ? <p className={approval.why} role="alert">{why}</p> : null}
    </div>
    <TalkSheet name="sign-own" title={tr("integ.linkOwnTitle")} open={sheet} onClose={() => setSheet(false)}>
      <div className={own.ownSheet}>
        <label className={own.ownField}><span>{tr("integ.linkOwnName")}</span><input value={ownName} maxLength={30} autoComplete="name" onChange={(event) => setOwnName(event.target.value)} data-sign-own-name="" /></label>
        <SignPad strokes={ownStrokes} onChange={setOwnStrokes} label={tr("sign.padLabel")} clear={tr("sign.clear")} />
      </div>
      <div className={own.ownActions}><button type="button" className={own.linkPrimary} disabled={!ownName.trim() || !ownStrokes.length} onClick={() => { setMark({ name: ownName.trim(), strokes: ownStrokes }); setSheet(false); }} data-sign-own-save="">{tr("integ.linkOwnSave")}</button></div>
    </TalkSheet>
  </div>;
}
