"use client";

import { useState } from "react";
import { WorkChecklistCard } from "../../../components/work-checklist-card";
import { documentsAction } from "../../../lib/talk/documents";
import type { TalkCard } from "../../../lib/talk/protocol";
import { downloadFile, SHARE_LINE, shareFile, type ShareOutcome } from "../../../lib/talk/share";
import styles from "./talk.module.css";

/*
 * 서류 카드 — 세무사 글에서 뽑은 준비할 서류 목록(도구 prepare_documents · bundle_documents). 그리는 것은 components/work-checklist-card.tsx 그대로.
 * 단추는 많아야 하나: 준비된 서류가 있을 때만 [보내기 · 저장](lib/talk/documents.ts documentsAction) — 묶음(zip, 안내 글 포함)을 받아
 * 휴대폰 공유 시트로 넘긴다(안 되면 내려받기 · lib/talk/share.ts). 안내 글(세무사에게 보낼 글)은 접힌 글로 보이고, 길게 눌러 복사할 수 있다.
 * 지난 서류 카드는 TalkCards 가 접힌 한 줄로 그린다. 규칙 시험: scripts/talk-work-tool.test.ts · scripts/talk-send.test.ts
 */
export function TalkDocumentsCard({ card }: { card: Extract<TalkCard, { kind: "documents" }> }) {
  const bundle = documentsAction(card.card);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState("");
  const done = (outcome: ShareOutcome) => setLine(SHARE_LINE[outcome]);
  const sendBundle = async () => {
    if (!bundle || busy) return;
    setBusy(true); setLine("");
    try {
      const res = await fetch(bundle.href, { cache: "no-store" });
      if (!res.ok) { const body = await res.json().catch(() => null) as { error?: { message?: string } } | null; setLine(body?.error?.message ?? SHARE_LINE.failed); return; }
      done(await shareFile(new File([await res.blob()], bundle.download, { type: "application/zip" }), navigator, downloadFile));
    } catch { done("failed"); } finally { setBusy(false); }
  };
  return <WorkChecklistCard card={card.card} busy={busy} action={bundle ? { label: bundle.label, onClick: () => void sendBundle() } : null}>
    {card.note && <details className={styles.docNote} data-work-note>
      <summary>세무사에게 보낼 글</summary>
      <p>{card.note}</p>
    </details>}
    {line && <p className={styles.shareLine} role="status" data-talk-share-line>{line}</p>}
  </WorkChecklistCard>;
}
