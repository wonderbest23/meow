"use client";

import { WorkChecklistCard } from "../../../components/work-checklist-card";
import { documentsAction } from "../../../lib/talk/documents";
import type { TalkCard } from "../../../lib/talk/protocol";
import styles from "./talk.module.css";

/*
 * 서류 카드 — 세무사 글에서 뽑은 준비할 서류 목록(도구 prepare_documents · bundle_documents). 그리는 것은 components/work-checklist-card.tsx 그대로.
 * 단추는 많아야 하나: 준비된 서류가 있을 때만 [묶음 받기](lib/talk/documents.ts documentsAction). 빈칸 채우기 · 묶어 달라는 말은 입력창으로 한다.
 * 묶었을 때의 안내 글(세무사에게 보낼 글)은 접힌 글로만 보인다 — 단추가 아니다. 규칙 시험: scripts/talk-work-tool.test.ts
 */
export function TalkDocumentsCard({ card }: { card: Extract<TalkCard, { kind: "documents" }> }) {
  return <WorkChecklistCard card={card.card} action={documentsAction(card.card)}>
    {card.note && <details className={styles.docNote} data-work-note>
      <summary>세무사에게 보낼 글</summary>
      <p>{card.note}</p>
    </details>}
  </WorkChecklistCard>;
}
