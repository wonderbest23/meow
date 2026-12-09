"use client";

import { useEffect, useState } from "react";
import { WorkChecklistCard } from "../../../components/work-checklist-card";
import { documentsAction } from "../../../lib/talk/documents";
import type { TalkCard } from "../../../lib/talk/protocol";
import { ATTACH_REFUSED, TALK_ATTACH, TALK_FILE_ACCEPT, TALK_IMAGE_ACCEPT } from "../../../lib/talk/attach";
import type { WorkCard, WorkCardRow } from "../../../lib/work/checklist";
import { downloadFile, SHARE_LINE, shareFile, type ShareOutcome } from "../../../lib/talk/share";
import styles from "./talk.module.css";

/*
 * 서류 카드 — 세무사 글에서 뽑은 준비할 서류 목록(도구 prepare_documents · bundle_documents). 그리는 것은 components/work-checklist-card.tsx 그대로.
 * 단추는 많아야 하나: 준비된 서류가 있을 때만 [보내기 · 저장](lib/talk/documents.ts documentsAction) — 묶음(zip, 안내 글 포함)을 받아
 * 휴대폰 공유 시트로 넘긴다(안 되면 내려받기 · lib/talk/share.ts). 안내 글(세무사에게 보낼 글)은 접힌 글로 보이고, 길게 눌러 복사할 수 있다.
 * 지난 서류 카드는 TalkCards 가 접힌 한 줄로 그린다. 규칙 시험: scripts/talk-work-tool.test.ts · scripts/talk-send.test.ts
 * 서류 표 체크리스트(card.card.task — 도구 document_checklist)면 [있어요] · [파일 올리기]가 /api/talk/documents 로 가고(AI 없음) 돌아온 카드 내용으로 바로 바꿔 그린다.
 *   다시 열면 저장소의 지금 모양을 한 번 읽어 온다(없으면 처음 카드 그대로). 규칙 시험: scripts/documents-requirements.test.ts
 */
const FILE_ACCEPT = `${TALK_IMAGE_ACCEPT},${TALK_FILE_ACCEPT}`;
const readBase64 = (file: File) => new Promise<string>((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result).split(",")[1] ?? ""); reader.onerror = () => reject(reader.error); reader.readAsDataURL(file); });

export function TalkDocumentsCard({ card: talkCard }: { card: Extract<TalkCard, { kind: "documents" }> }) {
  const [live, setLive] = useState<WorkCard>(talkCard.card);
  const card = { ...talkCard, card: live };
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const boardId = talkCard.card.boardId, task = talkCard.card.task;
  useEffect(() => {
    if (!task) return;
    let gone = false;
    void fetch(`/api/talk/documents?board=${encodeURIComponent(boardId)}&view=card`, { cache: "no-store" }).then((res) => (res.ok ? res.json() : null)).then((body: { card?: WorkCard } | null) => { if (!gone && body?.card) setLive(body.card); }).catch(() => undefined);
    return () => { gone = true; };
  }, [boardId, task]);
  const act = async (row: WorkCardRow, body: Record<string, unknown>) => {
    if (busyRow) return;
    setBusyRow(row.id); setLine("");
    try {
      const res = await fetch("/api/talk/documents", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: boardId, item: row.id, ...body }) });
      const out = await res.json().catch(() => null) as { card?: WorkCard; error?: { message?: string } } | null;
      if (res.ok && out?.card) setLive(out.card); else setLine(out?.error?.message ?? SHARE_LINE.failed);
    } catch { setLine(SHARE_LINE.failed); } finally { setBusyRow(null); }
  };
  const hands = task ? {
    accept: FILE_ACCEPT, busyRow,
    onHave: (row: WorkCardRow) => void act(row, { action: "have" }),
    onFile: (row: WorkCardRow, file: File) => {
      if (file.size > TALK_ATTACH.fileBytes) { setLine(ATTACH_REFUSED.size); return; }
      void readBase64(file).then((data) => act(row, { action: "file", file: { name: file.name, mediaType: file.type, data } })).catch(() => setLine(SHARE_LINE.failed));
    },
  } : undefined;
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
  return <WorkChecklistCard card={card.card} busy={busy} hands={hands} action={bundle ? { label: bundle.label, onClick: () => void sendBundle() } : null}>
    {card.note && <details className={styles.docNote} data-work-note>
      <summary>세무사에게 보낼 글</summary>
      <p>{card.note}</p>
    </details>}
    {line && <p className={styles.shareLine} role="status" data-talk-share-line>{line}</p>}
  </WorkChecklistCard>;
}
