"use client";

import { useEffect, useRef, useState } from "react";
import { Clock3, Copy, TextSelect } from "lucide-react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import { useT } from "../../../lib/i18n/client";
import { TALK_EMOJI_GROUPS, TALK_REACTIONS, type TalkReaction } from "../../../lib/talk/reactions";
import type { PressTarget } from "./TalkPress";
import press from "./talk.module.css";
import styles from "./talk-extras.module.css";

/*
 * 반응을 단 뒤 · 이모지 더 보기 · 글 선택 — 길게 누르기(app/plan/talk/TalkPress.tsx)에서 이어지는 화면.
 *   반응 알약  구현(실측 12-23 · 앱 코드) 그 말풍선 아래 모서리에 걸친 작은 회색 알약. 내 반응이 든 알약을 누르면 뗀다
 *   이모지 판  구현(실측 12-23) 아래 시트 — 분류 10개 줄 · '최근 사용'(이 기기) · 분류마다 소제목 + 7칸 격자(lib/talk/reactions.ts TALK_EMOJI_GROUPS). 고르면 반응 줄과 같은 반응
 *   글 선택    구현(대입) 아래 시트 — 말풍선 글 전체가 골라진 채로 열리고, 손으로 범위를 바꾸거나 [복사]
 * 값은 talk-extras.module.css 의 주석(대입 근거)
 */
export const reactedClass = styles.reacted;
export function ReactionBadge({ reactions, part, side, onRemove }: { reactions?: TalkReaction[]; part: number; side: "ai" | "me"; onRemove(): void }) {
  const tr = useT();
  const here = (reactions ?? []).filter((item) => item.part === part);
  if (!here.length) return null;
  const mine = here.some((item) => item.actor === "user");
  return <button type="button" className={styles.badge} data-side={side} data-talk-reaction={here.map((item) => item.actor).join(" ")} aria-label={tr(mine ? "talk.react.badgeMine" : "talk.react.badge", { emojis: here.map((item) => item.emoji).join(" ") })}
    onPointerDown={(event) => event.stopPropagation()} onContextMenu={(event) => event.stopPropagation()} onClick={(event) => { event.stopPropagation(); if (mine) onRemove(); }}>
    {here.map((item) => <span key={item.actor}>{item.emoji}</span>)}
  </button>;
}

const RECENT_KEY = "oneul-talk-recent-emoji";
export const recentEmojis = (): string[] => { try { const list = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]"); return Array.isArray(list) ? list.filter((item): item is string => typeof item === "string").slice(0, 14) : []; } catch { return []; } };
export const rememberEmoji = (emoji: string) => { try { localStorage.setItem(RECENT_KEY, JSON.stringify([emoji, ...recentEmojis().filter((item) => item !== emoji)].slice(0, 14))); } catch { /* 저장 막힘 — 최근 줄만 비어 있다 */ } };

export function EmojiSheet({ current, onPick, onClose }: { current?: string; onPick(emoji: string): void; onClose(): void }) {
  const tr = useT();
  const box = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  const scroller = useRef<HTMLDivElement | null>(null);
  const [recent] = useState(() => { const mine = recentEmojis(); return mine.length ? mine : [...TALK_REACTIONS]; });
  const groups = [{ name: tr("talk.react.recent"), emojis: recent }, ...TALK_EMOJI_GROUPS];
  const [at, setAt] = useState(0);
  const jump = (n: number) => { const head = scroller.current?.querySelector<HTMLElement>(`[data-talk-emoji-group="${n}"]`); if (head && scroller.current) scroller.current.scrollTop = head.offsetTop - scroller.current.offsetTop; setAt(n); };
  const follow = () => {
    const root = scroller.current; if (!root) return;
    const heads = [...root.querySelectorAll<HTMLElement>("[data-talk-emoji-group]")];
    const top = root.scrollTop + root.offsetTop + 4;
    let found = 0; heads.forEach((head, n) => { if (head.offsetTop <= top) found = n; }); setAt(found);
  };
  return <>
    <button type="button" className={styles.sheetScrim} aria-label={tr("talk.close")} onClick={onClose} />
    <div ref={box} className={styles.sheet} role="dialog" aria-modal="true" aria-label={tr("talk.react.more")} data-talk-emoji-sheet>
      <span className={styles.sheetHandle} aria-hidden="true" />
      <div className={styles.emojiTabs} role="tablist" aria-label={tr("talk.react.groups")}>{groups.slice(0, 10).map((group, n) => <button key={group.name} type="button" role="tab" aria-selected={n === at} aria-label={group.name} onClick={() => jump(n)}>{n === 0 ? <Clock3 aria-hidden="true" /> : group.emojis[0]}</button>)}</div>
      <div ref={scroller} className={styles.emojiScroll} onScroll={follow}>
        {groups.map((group, n) => <section key={group.name} aria-label={group.name}>
          <h3 className={styles.emojiHead} data-talk-emoji-group={n}>{group.name}</h3>
          <div className={styles.emojiGrid}>{group.emojis.map((emoji) => <button key={emoji} type="button" aria-label={tr("talk.react.pick", { emoji })} aria-pressed={emoji === current} onClick={() => { rememberEmoji(emoji); onPick(emoji); }} data-talk-emoji={emoji}>{emoji}</button>)}</div>
        </section>)}
      </div>
    </div>
  </>;
}

export function SelectOverlay({ target, onClose }: { target: PressTarget; onClose(): void }) {
  const tr = useT();
  const box = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  const area = useRef<HTMLParagraphElement | null>(null);
  const [copied, setCopied] = useState(false);
  const all = () => {
    const node = area.current;
    if (!node) return;
    const range = document.createRange(), selection = window.getSelection();
    range.selectNodeContents(node); selection?.removeAllRanges(); selection?.addRange(range);
  };
  useEffect(all, []);
  const copy = async () => {
    const selection = window.getSelection(), picked = String(selection ?? "").trim();
    const inside = picked && area.current?.contains(selection?.anchorNode ?? null);
    try { await navigator.clipboard.writeText(inside ? picked : target.text); setCopied(true); window.setTimeout(onClose, 700); } catch { onClose(); }
  };
  const rect = target.rect, user = target.role === "user";
  const below = rect ? rect.bottom + 8 + 96 <= window.innerHeight - 12 : true;
  const menuPlace = rect ? { ...(user ? { right: Math.max(12, window.innerWidth - rect.right) } : { left: Math.max(12, rect.left) }), ...(below ? { top: rect.bottom + 8 } : { bottom: Math.max(12, window.innerHeight - rect.top + 8) }) } : { left: 12, bottom: 12 };
  return <>
    <button type="button" className={press.pressDim} aria-label={tr("talk.close")} onClick={onClose} />
    <div ref={box} role="dialog" aria-modal="true" aria-label={tr("talk.select.title")} data-talk-select-sheet>
      <p ref={area} className={`${user ? press.me : press.ai} ${press.lifted} ${styles.selectable}`} style={rect ? { top: rect.top, left: rect.left, width: rect.width, minHeight: rect.height } : { left: 12, right: 12, bottom: 120 }} data-talk-select-text>{target.text}</p>
      <div className={press.menu} role="menu" aria-label={tr("talk.select.menu")} style={menuPlace}>
        <button type="button" role="menuitem" onClick={() => void copy()} data-talk-select-copy><Copy aria-hidden="true" />{tr(copied ? "talk.select.copied" : "talk.select.copy")}</button>
        <button type="button" role="menuitem" onClick={all} data-talk-select-all><TextSelect aria-hidden="true" />{tr("talk.select.all")}</button>
      </div>
    </div>
  </>;
}
