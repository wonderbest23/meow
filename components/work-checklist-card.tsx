import type { ReactNode } from "react";
import type { WorkCard } from "../lib/work/checklist";
import { cardFactLine, documentsTag } from "../lib/talk/card-text";
import { KeyValue } from "./talk-key-value";
import { ChevronRight } from "lucide-react";
import { TalkPill } from "./talk-pill";
import styles from "./work-checklist-card.module.css";
import { RequirementDetail, RequirementNotes, type RowHands } from "./work-requirement-detail";
import { OPTIONAL_HEAD, skippedLine } from "../lib/documents/labels";

/*
 * 서류 준비 상황판 카드 — 대화 안에 넣는다. 내용은 lib/work/checklist.ts 의 boardCard 가 만든 것만 그린다(여기서 판단하지 않는다).
 * 카드마다 단추 하나(자율 채팅 규칙): 부르는 쪽이 지금 할 일 하나를 action 으로 준다(예: 묶음 받기). 없으면 단추가 없다.
 * 줄을 누르면 그 서류를 요청한 원문 문장이 펼쳐진다(단추가 아니라 details — 근거를 늘 확인할 수 있게).
 * 단추는 참고 앱에서 잰 부품(components/talk-pill — 검정 알약 42 가로 꽉). 카드 틀은 우리 것 그대로(명세 10 §7).
 * 서류 표 체크리스트(card.task — lib/documents/card.ts)면 펼친 줄 안의 손과 출처는 work-requirement-detail.tsx 가 그린다(카드 단추 하나는 그대로).
 */
/** 서류 줄 아래 작은 줄 — 얻는 곳 · 조건은 옅게, 기한은 집중 값(data/talk/card-text.json emphasis.documents · 2026-12-12 사장님 '집중적으로 봐야 하는 부분들'). 글은 예전 ' · ' 이음 그대로 */
function RowFacts({ facts, due }: { facts: readonly (string | null)[]; due: string | null }): ReactNode {
  const lead = facts.filter(Boolean).join(" · ");
  if (!due) return lead;
  return <>{lead ? `${lead} · ` : null}<KeyValue kind="documents" role="due">{due}</KeyValue></>;
}

export function WorkChecklistCard({ card, action, busy = false, hands, children }: { card: WorkCard; action?: { label: string; onClick(): void } | { label: string; href: string; download: string } | null; busy?: boolean; hands?: RowHands; children?: ReactNode }) {
  return <section className={styles.card} data-talk-card="work" data-work-card={card.boardId}>
    {/* 준비 수는 제목 옆 작은 표(2026-12-11 사장님 '상태는 제목 옆 작은 표' — data/talk/card-text.json status.documents). 한 줄은 표가 말하지 않는 사실일 때만('요청 글에서 서류를 찾지 못했어요.' · 언제) */}
    <div className={styles.head}><span className={styles.headRow}><strong data-card-title="">{card.title}</strong>{documentsTag(card) ? <b className={styles.countTag} data-card-tag="count">{documentsTag(card)}</b> : null}</span>{cardFactLine(card.line) ? <small>{card.line}</small> : null}</div>
    {card.transcribed && <p className={styles.note}>캡처에서 읽은 글이에요. 틀린 곳이 있으면 알려 주세요.</p>}
    {/* '해당할 때만' 묶음 머리 — 첫 해당할 때만 줄 앞에 한 번(lib/documents/card.ts · 사장님 2026-12-15) */}
    {card.rows.length > 0 && <ul className={styles.rows}>{card.rows.map((row, index) => <li key={row.id} data-optional={row.optional ? "" : undefined}>
      {row.optional && !card.rows[index - 1]?.optional ? <p className={styles.optionalHead} data-optional-head="">{OPTIONAL_HEAD}</p> : null}
      <details className={styles.row} data-work-row={row.status}>
        <summary>
          <span className={styles.name}>{row.name}<small>{card.task ? [row.condition, row.where].filter(Boolean).join(" · ") : <RowFacts facts={[row.condition ? "해당하실 때만" : null, row.source, row.where]} due={row.due} />}</small></span>
          <span className={styles.rowEnd}><b className={styles.rowTag} data-row-tag="" data-quiet={row.status === "ready" ? "" : undefined}>{row.statusLabel}</b><ChevronRight className={styles.chevron} size={18} strokeWidth={2} aria-hidden="true" /></span>
        </summary>
        {card.task ? <RequirementDetail row={row} hands={hands} /> : <dl className={styles.detail}>
          <div><dt>요청 글</dt><dd>“{row.reason}”</dd></div>
          {row.condition && <div><dt>조건</dt><dd>“{row.condition}”</dd></div>}
          {row.files.length > 0 && <div><dt>파일</dt><dd>{row.files.join(", ")}</dd></div>}
          {row.blanks.length > 0 && <div><dt>빈칸</dt><dd>{row.blanks.join(", ")}</dd></div>}
        </dl>}
      </details>
    </li>)}</ul>}
    {card.skipped?.length ? <p className={styles.skipped} data-work-skipped="">{skippedLine(card.skipped)}</p> : null}
    {card.unread.length > 0 && <details className={styles.unread} data-work-unread>
      <summary>읽지 못한 부분 {card.unread.length}곳</summary>
      <ul>{card.unread.map((passage) => <li key={passage}>{passage}</li>)}</ul>
    </details>}
    {card.task && <RequirementNotes card={card} />}
    {children}
    {action && ("href" in action
      ? <TalkPill href={action.href} download={action.download}>{action.label}</TalkPill>
      : <TalkPill loading={busy} onClick={action.onClick}>{action.label}</TalkPill>)}
  </section>;
}
