"use client";

import { useEffect, useState } from "react";
import { REPLY_UI } from "../lib/cs-reply/copy";
import { replyFailureLine } from "../lib/cs-reply/failure";
import styles from "./inquiry-reply.module.css";

/*
 * 홈페이지 편집기 '문의 알림 · 손님 문의'의 AI 답 초안 켜기 줄(lib/cs-reply). 스위치가 꺼지면 길이 404 라 아무것도 그리지 않는다.
 * 켜기 = 재위탁 동의 — 켜기 전에 무엇을 어디로 보내는지 한 줄(REPLY_UI.ownerNotice)을 늘 보인다. 한 번 누르면 바로 저장(따로 저장 단추 없음).
 * 켜기는 AI 국외 이전 동의 문을 지난다(동의 전이면 동의 창이 먼저 — lib/consent/ai-routes.ts).
 */
export function InquiryReplySwitch({ projectId }: { projectId: string | null }) {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const base = projectId ? `/api/projects/${projectId}/landing/replies` : null;

  useEffect(() => {
    if (!base) return;
    let alive = true;
    void fetch(base).then(async (response) => {
      if (!alive || !response.ok) return;
      const data = await response.json().catch(() => null) as { site?: { enabled?: boolean } } | null;
      if (alive && typeof data?.site?.enabled === "boolean") setEnabled(data.site.enabled);
    }).catch(() => undefined);
    return () => { alive = false; };
  }, [base]);

  async function toggle(next: boolean) {
    if (!base || busy) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch(base, { method: next ? "PUT" : "DELETE" });
      const data = await response.json().catch(() => null) as { site?: { enabled?: boolean }; error?: { code?: string } } | null;
      if (!response.ok) { setMessage(replyFailureLine(response.status, data)); return; }
      setEnabled(data?.site?.enabled === true);
      setMessage(data?.site?.enabled ? REPLY_UI.switchOn : REPLY_UI.switchOff);
    } catch { setMessage(REPLY_UI.tryLater); } finally { setBusy(false); }
  }

  if (enabled === null) return null;
  return <div className={styles.switchBox} data-inquiry-reply-switch="">
    <label className={styles.switchRow}>
      <input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => void toggle(event.target.checked)} />
      <span><strong>{REPLY_UI.switchTitle}</strong><small>{REPLY_UI.switchLine}</small><small>{REPLY_UI.ownerNotice}</small></span>
    </label>
    {message ? <p className={styles.switchMsg} role="status">{message}</p> : null}
  </div>;
}
