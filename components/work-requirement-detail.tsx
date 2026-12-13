import { useRef, type ReactNode } from "react";
import { useT } from "../lib/i18n/client";
import { officialRow } from "../lib/talk/card-text";
import type { WorkCard, WorkCardRow } from "../lib/work/checklist";
import styles from "./work-checklist-card.module.css";

/*
 * 서류 표 체크리스트(lib/documents/card.ts)의 펼친 줄과 출처 — 카드 틀(work-checklist-card.tsx)의 '카드마다 단추 하나'는 그대로 두고,
 * 줄을 펼쳤을 때만 보이는 서류 한 장의 손을 여기 모은다: [떼러 가기](공식 주소 · 새 창) · [있어요] · [파일 올리기] — 한 줄에 셋까지.
 * 모양은 둘러보기 칩(알약 32 · 색은 토큰) — 카드 아래 큰 알약(TalkPill)과 섞이지 않게. 규칙은 scripts/documents-requirements.test.ts.
 */
export type RowHands = { onHave(row: WorkCardRow): void; onFile(row: WorkCardRow, file: File): void; busyRow?: string | null; accept: string;
  /** 그 줄의 손이 못 한 까닭 한 줄 — 손 바로 아래, 누른 줄 안에 그린다(카드 끝 공용 줄이 아니다 · scripts/rule-row-action-feedback.test.ts). 모양은 부르는 쪽 상태 한 줄 그대로 */
  line?(row: WorkCardRow): ReactNode };

/** 서류 한 장 — 언제 · 조건 · 주의 · 올린 파일, 그리고 손 셋 */
export function RequirementDetail({ row, hands }: { row: WorkCardRow; hands?: RowHands }) {
  const input = useRef<HTMLInputElement>(null);
  const tr = useT();
  const busy = hands?.busyRow === row.id;
  const official = officialRow(row);
  return <div className={styles.reqDetail} data-work-requirement={row.id}>
    <dl className={styles.facts}>
      {row.condition && <div><dt>{tr("work.req.condition")}</dt><dd>{row.condition}</dd></div>}
      {row.where && <div><dt>{tr("work.req.where")}</dt><dd>{[row.where, row.online === true ? tr("work.req.online") : row.online === false ? tr("work.req.visit") : null].filter(Boolean).join(" · ")}</dd></div>}
      {row.caution && <div><dt>{tr("work.req.caution")}</dt><dd>{row.caution}</dd></div>}
      {row.files.length > 0 && <div><dt>{tr("work.req.files")}</dt><dd>{row.files.join(", ")}</dd></div>}
    </dl>
    <div className={styles.hands}>
      {row.link && <a className={styles.act} href={row.link} target="_blank" rel="noopener noreferrer" data-work-go="">{tr(official ? "work.req.guide" : "work.req.go")}</a>}
      {hands && !official && row.status !== "ready" && <button type="button" className={styles.act} data-on={row.has ? "" : undefined} aria-pressed={row.has === true} disabled={busy} onClick={() => hands.onHave(row)} data-work-have="">{tr(row.has ? "work.req.have.on" : "work.req.have")}</button>}
      {hands && !official && <>
        <button type="button" className={styles.act} disabled={busy} onClick={() => input.current?.click()} data-work-upload="">{tr(row.status === "ready" ? "work.req.reupload" : "work.req.upload")}</button>
        <input ref={input} type="file" accept={hands.accept} hidden onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; if (file) hands.onFile(row, file); }} />
      </>}
    </div>
    {hands?.line?.(row)}
  </div>;
}

/** 카드 아래 접힌 글 — 알아 둘 것 · 공식 출처(새 창) · 확인한 날 */
export function RequirementNotes({ card }: { card: WorkCard }) {
  const tr = useT();
  if (!card.notes?.length && !card.sources?.length) return null;
  return <details className={styles.unread} data-work-notes>
    <summary>{tr("work.req.notes")}</summary>
    <ul>
      {(card.notes ?? []).map((note) => <li key={note}>{note}</li>)}
      {(card.sources ?? []).map((source) => <li key={source.url}><a href={source.url} target="_blank" rel="noopener noreferrer">{source.title}</a></li>)}
      {card.checkedAt && <li>{tr("work.req.checked", { day: card.checkedAt })}</li>}
    </ul>
  </details>;
}
