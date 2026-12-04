"use client";

import { useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Copy, CornerUpLeft, Undo2 } from "lucide-react";
import type { TalkReply } from "../../../lib/talk/protocol";
import styles from "./talk.module.css";

/*
 * 말풍선 길게 누르기 — 0.45초 누르거나(휴대폰) 오른쪽 클릭(PC)하면 아래에서 작은 메뉴가 뜬다: [답장] [복사] (손님 말이고 그 뒤에 대화가 있으면) [여기로 되돌리기].
 * 근거(피클 명세 01 · 05 [확인]): 답장 · 반응은 말풍선 단위 · 복사 문구 · 되감기는 긴 누름 → 확인 → 그 말 뒤를 숨김. 메뉴 순서 · 조건은 명세에 없다(우리가 정함).
 * 되돌리기는 메뉴 안에서 한 번 더 묻는다(확인 문구는 lib/talk/rewind.ts — 시작한 서버 일은 계속된다고 말한다). 메뉴는 화면 아래 폭에 맞춰 375px 밖으로 나가지 않는다.
 * 규칙 시험: scripts/talk-send.test.ts
 */
export type PressTarget = { id: string; text: string; role: TalkReply["role"]; rewind?: string };
const HOLD_MS = 450;

export function usePress(open: (target: PressTarget) => void) {
  const timer = useRef<number | null>(null), start = useRef<{ x: number; y: number } | null>(null);
  const clear = () => { if (timer.current !== null) window.clearTimeout(timer.current); timer.current = null; start.current = null; };
  return (target: PressTarget) => ({
    "data-talk-press": "",
    onPointerDown: (event: ReactPointerEvent) => { if (event.button !== 0) return; clear(); start.current = { x: event.clientX, y: event.clientY }; timer.current = window.setTimeout(() => { clear(); open(target); }, HOLD_MS); },
    // 손가락이 움직이면(스크롤) 길게 누르기가 아니다
    onPointerMove: (event: ReactPointerEvent) => { if (start.current && Math.hypot(event.clientX - start.current.x, event.clientY - start.current.y) > 8) clear(); },
    onPointerUp: clear, onPointerCancel: clear, onPointerLeave: clear,
    onContextMenu: (event: ReactMouseEvent) => { event.preventDefault(); clear(); open(target); },
  });
}

export function TalkMenu({ target, onReply, onRewind, onClose }: { target: PressTarget; onReply(reply: TalkReply): void; onRewind(id: string): void; onClose(): void }) {
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try { await navigator.clipboard.writeText(target.text); setCopied(true); window.setTimeout(onClose, 700); } catch { onClose(); }
  };
  return <>
    <button type="button" className={styles.menuScrim} aria-label="닫기" onClick={onClose} />
    <div className={styles.menu} role="menu" data-talk-menu>
      <p className={styles.menuQuote}>{target.text}</p>
      {asking ? <>
        <p className={styles.menuAsk} data-talk-rewind-ask>{target.rewind}</p>
        <div className={styles.menuRow}>
          <button type="button" role="menuitem" className={styles.menuDanger} onClick={() => { onRewind(target.id); onClose(); }} data-talk-rewind-yes>지우기</button>
          <button type="button" role="menuitem" onClick={() => setAsking(false)}>취소</button>
        </div>
      </> : <>
        <button type="button" role="menuitem" onClick={() => { onReply({ text: target.text.replace(/\s+/g, " ").trim().slice(0, 200), role: target.role }); onClose(); }} data-talk-menu-item="reply"><CornerUpLeft size={18} aria-hidden="true" />답장</button>
        <button type="button" role="menuitem" onClick={() => void copy()} data-talk-menu-item="copy"><Copy size={18} aria-hidden="true" />{copied ? "복사했어요" : "복사"}</button>
        {target.rewind && <button type="button" role="menuitem" onClick={() => setAsking(true)} data-talk-menu-item="rewind"><Undo2 size={18} aria-hidden="true" />여기로 되돌리기</button>}
      </>}
    </div>
  </>;
}
