"use client";

import type { NoticeAct, NoticeTone, RenderedNotice } from "../lib/notice/table";
import styles from "./agent-run-card.module.css";
import { askConfirm } from "./confirm-dialog";
import { TalkPill } from "./talk-pill";

/*
 * 알림 틀 세 개 — 알림 자료 표(lib/notice/table.ts)의 renderNotice() 결과만 그린다. 이 파일에는 손님이 읽는 글을 적지 않는다(규칙 시험 scripts/notice-table.test.ts ①).
 * 새 디자인을 짓지 않는다 — 기존 부품의 생김새를 그대로 쓴다:
 *   progress  대화 안 작업 카드(agent-run-card.module.css 의 card · inline · head · badge · line · now)
 *   line      같은 카드에 한 줄 + (있으면) 대화 카드 단추(TalkPill)
 *   dialog    확인창(components/confirm-dialog.tsx askConfirm) — 단추 둘이면 [첫째(취소 자리)] [둘째(확인 자리)]
 * 375px 넘침 규칙: scripts/ui-rules-notice-frames.mjs(확인 화면 /dev/notice-frames).
 */

/** 색조 → 카드 알약 색(agent-run-card.module.css 의 data-status 색 그대로) */
const BADGE_STATUS: Record<NoticeTone, string> = { plain: "running", attention: "needs_human", warning: "failed", success: "done" };

export function NoticeFrame({ notice, onAct }: { notice: RenderedNotice; onAct?: (act: NoticeAct) => void }) {
  // 가운데 창은 대화 안에 그리지 않는다 — openNoticeDialog 로 띄운다
  if (notice.frame === "dialog") return null;
  const status = BADGE_STATUS[notice.tone];
  return <section className={`${styles.card} ${styles.inline}`} data-notice-frame={notice.frame} data-notice-key={notice.key} data-status={status} data-turn={notice.needsHand ? "" : undefined}>
    <header className={styles.head}>
      <strong>{notice.title}</strong>
      {notice.badge && <span className={styles.badge} data-status={status}>{notice.badge}</span>}
    </header>
    <p className={styles.line} role="status">{notice.body}</p>
    {notice.frame === "progress" && (notice.meta || notice.note) && <p className={styles.now}>{[notice.meta, notice.note].filter(Boolean).join(" · ")}</p>}
    {notice.buttons.map((button) => <TalkPill key={button.act} onClick={() => onAct?.(button.act)} data-notice-act={button.act}>{button.label}</TalkPill>)}
  </section>;
}

/** 가운데 창 — 누른 단추의 일을 돌려준다(창 밖을 누르거나 Esc 면 첫째 단추의 일 · 단추가 없으면 close) */
export async function openNoticeDialog(notice: RenderedNotice): Promise<NoticeAct> {
  const [first, second] = notice.buttons;
  if (!first) { await askConfirm({ title: notice.title, message: notice.body, cancelLabel: null }); return "close"; }
  if (!second) { await askConfirm({ title: notice.title, message: notice.body, cancelLabel: null, confirmLabel: first.label }); return first.act; }
  return (await askConfirm({ title: notice.title, message: notice.body, cancelLabel: first.label, confirmLabel: second.label })) ? second.act : first.act;
}
