"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { TalkOwnSign } from "./TalkOwnSign";
import { useT } from "../../../lib/i18n/client";
import type { OutboundPatch, TalkOutboundCard } from "../../../lib/integrations/card";
import approval from "../../../components/agent-approval-card.module.css";
import { cardFactLine } from "../../../lib/talk/card-text";
import { KeyValue } from "../../../components/talk-key-value";
import { keyPairs } from "../../../lib/talk/key-values";
import own from "./outbound-card.module.css";
import settings from "./settings-card.module.css";
import styles from "./talk.module.css";

/*
 * 바깥 연동 카드(kind "outbound") — 도구 send_text · request_signature 가 낸 카드(lib/integrations/tools.ts).
 *   text · sign  승인 카드 한 장(승인 카드 실측 틀 components/agent-approval-card.module.css 그대로). 값은 잘라 내지 않는다 — 글 전문 · 받는 사람 번호를 손님이 다 보고 누른다
 *                [보내기] · [서명 요청 보내기] → /api/talk/outbound(서명한 표만 보낸다). 받으면 답한 카드(회색 + ✓) + 결과 한 줄은 AI 말풍선
 *                못 받으면 카드가 되돌아오고 까닭 한 줄
 *   sign 뒤      다시 열 때마다 상태를 한 번 읽는다(sign_status) — 끝났거나 거절됐으면 결과 한 줄을 남기고 더 읽지 않는다
 *   need         연결이 없을 때 — 연결 화면을 여는 카드(설정 여는 카드와 같은 틀)
 *   sign · link  자체 서명 링크 카드(card.via "link") — ./TalkOwnSign.tsx 가 그린다(같은 승인 카드 틀)
 */
export type OutboundSave = (cardId: string, patch: OutboundPatch, say?: string) => void;
type Reply = { ok?: boolean; line?: string; live?: string; state?: string; accepted?: number; error?: { code?: string; message?: string } };
const post = (action: "text" | "sign" | "sign_status", ticket: string): Promise<Reply> => fetch("/api/talk/outbound", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, ticket }) })
  .then(async (res) => ((await res.json().catch(() => ({}))) as Reply)).catch(() => ({ error: { code: "network" } }));

export function TalkOutbound({ card, onSave }: { card: TalkOutboundCard; onSave?: OutboundSave }) {
  const [busy, setBusy] = useState<"approve" | "decline" | null>(null);
  const [why, setWhy] = useState("");
  const pressed = useRef(false);
  const tr = useT();

  // 서명 요청을 보낸 뒤 — 열 때 한 번 상태를 읽는다(자체 서명 링크는 TalkOwnSign 이 읽는다)
  useEffect(() => {
    if (card.mode !== "sign" || card.via === "link" || card.chosen !== "approve" || !card.live || card.ended || !onSave) return;
    let alive = true;
    void post("sign_status", card.live).then((reply) => {
      if (!alive || !reply.ok) return;
      if (reply.state === "done" || reply.state === "declined") onSave(card.id, { ended: true, result: reply.line ?? "" }, reply.line);
    });
    return () => { alive = false; };
  }, [card.id, card.mode, card.via, card.chosen, card.live, card.ended, onSave]);

  if (card.mode === "sign" && card.via === "link") return <TalkOwnSign card={card} {...(onSave ? { onSave } : {})} />;

  if (card.mode === "need") {
    return <div className={settings.card} data-talk-card="outbound" data-outbound-mode="need">
      <p className={settings.title}>{card.title}</p>
      {cardFactLine(card.line) ? <p className={settings.line}>{card.line}</p> : null}
      {card.href ? <Link className={settings.open} href={card.href} data-outbound-open="">{tr("integ.goConnect")}</Link> : null}
    </div>;
  }

  const chosen = card.chosen ?? busy;
  const answer = async (choice: "approve" | "decline") => {
    if (pressed.current || card.chosen || !onSave) return;
    pressed.current = true;
    setBusy(choice);
    setWhy("");
    if (choice === "decline") { onSave(card.id, { chosen: "decline" }, tr(card.mode === "sign" ? "integ.declinedSign" : "integ.declinedText")); return; }
    const reply = await post(card.mode === "sign" ? "sign" : "text", card.ticket ?? "");
    if (!reply.ok) {
      pressed.current = false;
      setBusy(null);
      setWhy(reply.error?.message || tr("integ.sendFailed"));
      return;
    }
    if (card.mode === "sign") onSave(card.id, { chosen: "approve", ...(reply.live ? { live: reply.live } : {}), result: tr("integ.signSent") }, tr("integ.signSentSay"));
    else onSave(card.id, { chosen: "approve", result: reply.line ?? tr("integ.sent") }, reply.line ?? tr("integ.sent"));
  };

  return <div className={styles.run} data-talk-card="outbound" data-outbound-mode={card.mode}>
    <p className={styles.ai}>{card.question}</p>
    <div className={approval.card} {...(chosen ? { "data-answered": "" } : {})}>
      <div className={approval.head}><span className={approval.emoji} aria-hidden="true">{card.emoji}</span><span className={approval.title}>{card.title}</span></div>
      {card.site ? <p className={approval.site}>{card.site}</p> : null}
      <div className={approval.body}>
        <dl className={approval.pairs}>
          {card.rows.map((row) => <div key={row.name}><dt>{row.name}</dt><dd className={own.full}><KeyValue kind="outbound" role="pair" on={keyPairs("outbound", card.rows.map((one) => one.name)).has(row.name)}>{row.value}</KeyValue></dd></div>)}
        </dl>
      </div>
      <div className={approval.buttons}>
        <button type="button" className={approval.no} disabled={Boolean(chosen)} {...(chosen === "decline" ? { "data-chosen": "" } : {})} onClick={() => void answer("decline")}>{tr(chosen === "decline" ? "integ.cancelMark" : "integ.cancel")}</button>
        <button type="button" className={approval.yes} disabled={Boolean(chosen)} {...(chosen === "approve" ? { "data-chosen": "" } : {})} onClick={() => void answer("approve")}>{chosen === "approve" ? tr(card.chosen ? "integ.sentMark" : "integ.sending") : card.verb}</button>
      </div>
      {why ? <p className={approval.why} role="alert">{why}</p> : null}
    </div>
  </div>;
}
