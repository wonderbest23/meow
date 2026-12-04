"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Copy, CornerUpLeft, Undo2 } from "lucide-react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import type { TalkReply } from "../../../lib/talk/protocol";
import { REWIND_TITLE } from "../../../lib/talk/rewind";
import styles from "./talk.module.css";

/*
 * 말풍선 길게 누르기 — 참고 앱 실측(10 문서 3-7 · 3-8, 값은 lib/talk/measured.json).
 *   0.45초 누르거나(휴대폰) 오른쪽 클릭(PC)하면: 화면이 10% 어두워지고, 누른 말풍선이 제자리에서 1.04 배로 떠오르고, 그 곁에 작은 상자(170 · r20)가 뜬다.
 *   상자는 말풍선 아래(아래에 자리가 없으면 위) — AI 말은 말풍선 왼쪽 끝에, 손님 말은 오른쪽 끝에 맞춘다.
 *   줄: 답장 · 복사 · (손님 말이고 그 뒤에 대화가 있을 때만) 되돌리기(빨강). 참고 앱의 감정 반응 줄 · '선택'은 만들지 않는다(반응은 10 문서 8장 · '선택'은 동작 실측 없음).
 *   되돌리기를 누르면 가운데 확인창(316 · r33 · 막 24%): 제목 · 본문(lib/talk/rewind.ts — 시작한 서버 일은 계속된다고 말한다) · 왼쪽 취소(검정) · 오른쪽 되돌리기(빨강).
 * 실측 없는 값: 상자와 말풍선 사이 8 · 상자 안쪽 6 · 화면 가장자리 여백 12.
 * 규칙 시험: scripts/talk-frame-measured.test.ts(R-PRESS-1 · 3-8) · scripts/talk-send.test.ts
 */
type Box = { top: number; bottom: number; left: number; right: number; width: number; height: number };
export type PressTarget = { id: string; text: string; role: TalkReply["role"]; rewind?: string; rect?: Box };
const HOLD_MS = 450;
const GAP = 8, EDGE = 12;
const boxOf = (node: Element): Box => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };

export function usePress(open: (target: PressTarget) => void) {
  const timer = useRef<number | null>(null), start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null; start.current = null; };
  return (target: PressTarget) => ({
    "data-talk-press": "",
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => { if (event.button !== 0) return; clear(); const node = event.currentTarget; start.current = { x: event.clientX, y: event.clientY }; timer.current = window.setTimeout(() => { clear(); open({ ...target, rect: boxOf(node) }); }, HOLD_MS); },
    // 손가락이 움직이면(스크롤) 길게 누르기가 아니다
    onPointerMove: (event: ReactPointerEvent) => { if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 8) clear(); },
    onPointerUp: clear, onPointerCancel: clear, onPointerLeave: clear,
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => { event.preventDefault(); clear(); open({ ...target, rect: boxOf(event.currentTarget) }); },
  });
}

export function TalkMenu({ target, onReply, onRewind, onClose }: { target: PressTarget; onReply(reply: TalkReply): void; onRewind(id: string): void; onClose(): void }) {
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [place, setPlace] = useState<{ top?: number; bottom?: number } | null>(null);
  const menu = useDialogFocus<HTMLDivElement>(!asking, { onEscape: onClose });
  const copy = async () => {
    try { await navigator.clipboard.writeText(target.text); setCopied(true); window.setTimeout(onClose, 700); } catch { onClose(); }
  };
  const rect = target.rect;
  /* 상자는 말풍선 아래 — 아래에 자리가 없으면 위로(그려 본 뒤 높이를 재서 정한다) */
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node || asking) return;
    const tall = node.offsetHeight;
    if (!rect) setPlace({ bottom: EDGE });
    else setPlace(rect.bottom + GAP + tall <= window.innerHeight - EDGE ? { top: rect.bottom + GAP } : { bottom: Math.max(EDGE, window.innerHeight - rect.top + GAP) });
  }, [menu, rect, asking]);
  if (asking) return <RewindDialog text={target.rewind ?? ""} onYes={() => { onRewind(target.id); onClose(); }} onNo={onClose} />;
  const side = rect ? (target.role === "user" ? { right: Math.max(EDGE, window.innerWidth - rect.right) } : { left: Math.max(EDGE, rect.left) }) : { left: EDGE };
  return <>
    <button type="button" className={styles.pressDim} aria-label="닫기" onClick={onClose} />
    {rect && <p className={`${target.role === "user" ? styles.me : styles.ai} ${styles.lifted}`} style={{ top: rect.top, left: rect.left, width: rect.width, minHeight: rect.height }} aria-hidden="true">{target.text}</p>}
    <div ref={menu} className={styles.menu} role="menu" aria-label="말풍선 메뉴" data-talk-menu style={{ ...side, ...(place ?? {}), visibility: place ? undefined : "hidden" }}>
      <button type="button" role="menuitem" onClick={() => { onReply({ text: target.text.replace(/\s+/g, " ").trim().slice(0, 200), role: target.role }); onClose(); }} data-talk-menu-item="reply"><CornerUpLeft aria-hidden="true" />답장</button>
      <button type="button" role="menuitem" onClick={() => void copy()} data-talk-menu-item="copy"><Copy aria-hidden="true" />{copied ? "복사했어요" : "복사"}</button>
      {target.rewind && <button type="button" role="menuitem" className={styles.menuDanger} onClick={() => setAsking(true)} data-talk-menu-item="rewind"><Undo2 aria-hidden="true" />되돌리기</button>}
    </div>
  </>;
}

/** 되돌리기 확인 — 가운데 창. 왼쪽 취소 · 오른쪽 되돌리기(빨강) */
function RewindDialog({ text, onYes, onNo }: { text: string; onYes(): void; onNo(): void }) {
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onNo });
  return <>
    <button type="button" className={styles.rewindScrim} aria-label="닫기" onClick={onNo} />
    <div ref={ref} className={styles.rewind} role="alertdialog" aria-modal="true" aria-labelledby="talk-rewind-title" aria-describedby="talk-rewind-body" data-talk-rewind-ask>
      <strong id="talk-rewind-title">{REWIND_TITLE}</strong>
      <p id="talk-rewind-body">{text}</p>
      <div className={styles.rewindRow}>
        <button type="button" onClick={onNo} data-talk-rewind-no>취소</button>
        <button type="button" className={styles.rewindYes} onClick={onYes} data-talk-rewind-yes>되돌리기</button>
      </div>
    </div>
  </>;
}
