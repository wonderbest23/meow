"use client";

import { useLayoutEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Copy, CornerUpLeft, Crop, Plus, Undo2 } from "lucide-react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import type { TalkReply } from "../../../lib/talk/protocol";
import { TALK_REACTIONS } from "../../../lib/talk/reactions";
import { REWIND_TITLE } from "../../../lib/talk/rewind";
import { copyText } from "../../../lib/app-prefs/share-client";
import { createPressHold, type PressHold } from "../../../lib/talk/press-hold";
import styles from "./talk.module.css";

/*
 * 말풍선 길게 누르기 — 참고 앱 실측(10 문서 3-7 · 3-8, 값은 lib/talk/measured.json).
 *   0.45초 누르거나(휴대폰) 오른쪽 클릭(PC)하면: 화면이 10% 어두워지고, 누른 말풍선이 제자리에서 1.04 배로 떠오르고, 그 곁에 작은 상자(170 · r20)가 뜬다.
 *   상자는 말풍선 아래(아래에 자리가 없으면 위) — AI 말은 말풍선 왼쪽 끝에, 손님 말은 오른쪽 끝에 맞춘다.
 *   반응 줄: 누른 말풍선 바로 위(사이 7) 흰 알약 46 — 이모지 7개(👍 ❤️ 😂 😮 😢 👏 🔥) + 회색 원 30 의 +(이모지 더 보기). 말풍선과 같은 쪽 끝에 맞춘다(lib/talk/measured.json react).
 *            고르면 그 말풍선에 손님 반응을 적고 닫는다(lib/talk/reactions.ts). 이미 단 반응은 #E5E5E5 동그라미(실측 12-23), 다시 고르면 뗀다. 단 뒤 알약 · + 의 이모지 판은 app/plan/talk/TalkReactions.tsx(구현(대입)).
 *   줄: AI 말 = 답장 · 복사 · 선택 / 손님 말 = 답장 · 복사 · 선택 · 되돌리기(빨강) — 보내기 실패한 말에는 되돌리기가 없다(실측 3-7).
 *       선택: 구현(대입) 실측 12-23 은 메뉴만 닫히고 바뀜이 없음(그 기기에서만일 수 있다고 기록) → 23 문서 C-4 가 지목한 부품대로 말풍선이 들린 채(1.04 · 어둡게)
 *             그 글을 손잡이로 고르는 화면 + 같은 메뉴 판에 [복사 · 전체 선택](TalkReactions.tsx SelectOverlay).
 *   되돌리기를 누르면 가운데 확인창(316 · r33 · 막 24%): 제목 · 본문(lib/talk/rewind.ts — 시작한 서버 일은 계속된다고 말한다) · 왼쪽 취소(검정) · 오른쪽 되돌리기(빨강).
 * 구현(대입): 상자와 말풍선 사이 8(반응 줄 사이 7 에 가깝게) · 상자 안쪽 6(입력창 원 안쪽 6) · 화면 가장자리 여백 12(말풍선 옆 여백 12) · 아래에 자리가 없을 때 상자는 반응 줄 위.
 * 누르기 판정(0.45초 · 움직임 8 · 자리 이동은 끊지 않음)은 lib/talk/press-hold.ts 한 곳.
 * 규칙 시험: scripts/talk-frame-measured.test.ts(R-PRESS-1 · 3-8) · scripts/talk-send.test.ts · scripts/rule-press-any-focus.test.ts
 */
type Box = { top: number; bottom: number; left: number; right: number; width: number; height: number };
/** part: 한 답 안의 몇 번째 말풍선(반응은 말풍선 단위) · node: 누른 말풍선(선택할 글) */
export type PressTarget = { id: string; text: string; role: TalkReply["role"]; part?: number; rewind?: string; rect?: Box; node?: HTMLElement };
const GAP = 8, EDGE = 12;
/** 반응 줄 높이 · 말풍선과 사이(실측 3-7) */
const REACT_HEIGHT = 46, REACT_GAP = 7;
const boxOf = (node: Element): Box => { const r = node.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height }; };

export function usePress(open: (target: PressTarget) => void) {
  // 판정은 lib/talk/press-hold.ts 한 곳 — 손가락이 움직였는지로만 끊는다(말풍선이 손가락 밑에서 밀려도 끊지 않는다 · 2026-12-07 점검 A-29)
  const hold = useRef<PressHold | null>(null);
  const stop = () => { hold.current?.end(); hold.current = null; };
  return (target: PressTarget) => ({
    "data-talk-press": "",
    onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
      if (event.button !== 0) return;
      stop();
      const node = event.currentTarget;
      // 누른 말풍선이 움직여도(입력창 초점이 풀려 탭 줄이 돌아옴 · 자판이 내려감) move · up 이 이 말풍선으로 오게 포인터를 잡는다
      try { node.setPointerCapture?.(event.pointerId); } catch { /* 이미 놓친 포인터 */ }
      hold.current = createPressHold(() => { hold.current = null; open({ ...target, rect: boxOf(node), node }); }, { set: (run, ms) => window.setTimeout(run, ms), clear: (id) => window.clearTimeout(id) });
      hold.current.down(event.clientX, event.clientY);
    },
    // 손가락이 움직이면(스크롤 · 끌기) 길게 누르기가 아니다 — 자리 이동(leave)은 까닭이 아니다
    onPointerMove: (event: ReactPointerEvent) => hold.current?.move(event.clientX, event.clientY),
    onPointerUp: stop, onPointerCancel: stop,
    onContextMenu: (event: ReactMouseEvent<HTMLElement>) => { event.preventDefault(); stop(); open({ ...target, rect: boxOf(event.currentTarget), node: event.currentTarget }); },
  });
}

export function TalkMenu({ target, current, onReply, onRewind, onReact, onMore, onSelect, onClose }: { target: PressTarget; current?: string; onReply(reply: TalkReply): void; onRewind(id: string): void; onReact(id: string, part: number, emoji: string): void; onMore(target: PressTarget): void; onSelect(target: PressTarget): void; onClose(): void }) {
  const [asking, setAsking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [place, setPlace] = useState<{ top?: number; bottom?: number } | null>(null);
  const [reactTop, setReactTop] = useState<number | null>(null);
  const menu = useDialogFocus<HTMLDivElement>(!asking, { onEscape: onClose });
  const copy = async () => {
    // 인증번호 · 카드 · 계좌 모양이면 1분 뒤 클립보드를 비운다(참고 앱 copy_text sensitive — lib/app-prefs/share-client.ts)
    if (await copyText(target.text)) { setCopied(true); window.setTimeout(onClose, 700); } else onClose();
  };
  const rect = target.rect;
  /* 상자는 말풍선 아래 — 아래에 자리가 없으면 위로(그려 본 뒤 높이를 재서 정한다) */
  useLayoutEffect(() => {
    const node = menu.current;
    if (!node || asking) return;
    const tall = node.offsetHeight;
    if (!rect) { setPlace({ bottom: EDGE }); setReactTop(null); return; }
    // 반응 줄은 늘 떠오른 말풍선(1.04배) 바로 위 7(실측) — 상자는 아래에 자리가 있으면 아래, 없으면 반응 줄 위
    const pill = Math.max(EDGE, rect.top - rect.height * 0.02 - REACT_GAP - REACT_HEIGHT);
    setReactTop(pill);
    setPlace(rect.bottom + GAP + tall <= window.innerHeight - EDGE ? { top: rect.bottom + GAP } : { bottom: Math.max(EDGE, window.innerHeight - pill + GAP) });
  }, [menu, rect, asking]);
  if (asking) return <RewindDialog text={target.rewind ?? ""} onYes={() => { onRewind(target.id); onClose(); }} onNo={onClose} />;
  const side = rect ? (target.role === "user" ? { right: Math.max(EDGE, window.innerWidth - rect.right) } : { left: Math.max(EDGE, rect.left) }) : { left: EDGE };
  return <>
    <button type="button" className={styles.pressDim} aria-label="닫기" onClick={onClose} />
    {rect && <p className={`${target.role === "user" ? styles.me : styles.ai} ${styles.lifted}`} style={{ top: rect.top, left: rect.left, width: rect.width, minHeight: rect.height }} aria-hidden="true" data-talk-lifted="">{target.text}</p>}
    {rect && <div className={styles.react} role="group" aria-label="반응" data-talk-react style={{ ...side, top: reactTop ?? rect.top, visibility: reactTop === null ? "hidden" : undefined }}>
      {TALK_REACTIONS.map((emoji) => <button key={emoji} type="button" aria-label={`반응 ${emoji}`} aria-pressed={emoji === current} onClick={() => { onReact(target.id, target.part ?? 0, emoji); onClose(); }} data-talk-react-emoji={emoji}>{emoji}</button>)}
      <button type="button" className={styles.reactMore} aria-label="이모지 더 보기" onClick={() => { onClose(); onMore(target); }} data-talk-react-more><Plus aria-hidden="true" /></button>
    </div>}
    <div ref={menu} className={styles.menu} role="menu" aria-label="말풍선 메뉴" data-talk-menu style={{ ...side, ...(place ?? {}), visibility: place ? undefined : "hidden" }}>
      <button type="button" role="menuitem" onClick={() => { onReply({ text: target.text.replace(/\s+/g, " ").trim().slice(0, 200), role: target.role }); onClose(); }} data-talk-menu-item="reply"><CornerUpLeft aria-hidden="true" />답장</button>
      <button type="button" role="menuitem" onClick={() => void copy()} data-talk-menu-item="copy"><Copy aria-hidden="true" />{copied ? "복사했어요" : "복사"}</button>
      <button type="button" role="menuitem" onClick={() => { onClose(); onSelect(target); }} data-talk-menu-item="select"><Crop aria-hidden="true" />선택</button>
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
