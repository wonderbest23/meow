"use client";

import type { ReactNode } from "react";
import { useDialogFocus } from "./use-dialog-focus";
import { useSheetFieldVisible } from "./use-sheet-field-visible";
import styles from "./talk-sheet.module.css";

/*
 * 대화 틀 화면의 아래에서 올라오는 시트(사람 추가 · 지우기 · 보관함 만들기) — 참고 앱 실측(2-4 · 2-6, 값은 lib/talk/measured.json createSheet):
 *   막 = 흰 위 30% 검정(#B2B2B2) · 위 모서리 32 · 손잡이 28 #E5E5E5 · 좌우 16. 탭 줄까지 덮는다(화면 맨 아래에 붙는다).
 * 초점은 시트 안에서만 돈다 · Esc · 막을 누르면 닫힌다. 커서가 있는 글 칸은 아래에 붙은 띠 · 자판에 가리지 않게 옮긴다(use-sheet-field-visible · 화면 규칙 sheet-field-not-covered). name 으로 data-<name>-sheet · data-<name>-scrim 을 붙인다(화면 규칙 ⑬이 찾는다).
 */
export function TalkSheet({ name, title, open, onClose, head, className, children }: { name: string; title: string; open: boolean; onClose(): void; /** 제목 줄 대신 놓을 머리(미니앱 ⋯ 시트 — 아이콘 타일 + 이름 + 종류, 실측 12-8) */ head?: ReactNode; /** 시트에 더하는 class(문서 보기 시트의 높이 — components/talk-doc-viewer.module.css). 막 · 모서리 · 손잡이는 그대로 */ className?: string; children: ReactNode }) {
  const ref = useDialogFocus<HTMLDivElement>(open, { onEscape: onClose });
  useSheetFieldVisible(ref, open);
  if (!open) return null;
  return <>
    <button type="button" className={styles.scrim} aria-label="닫기" onClick={onClose} {...{ [`data-${name}-scrim`]: "" }} />
    <div ref={ref} className={className ? `${styles.sheet} ${className}` : styles.sheet} role="dialog" aria-modal="true" aria-label={title} {...{ [`data-${name}-sheet`]: "" }}>
      <span className={styles.handle} aria-hidden="true" />
      {head ?? <h2 className={styles.title}>{title}</h2>}
      {children}
    </div>
  </>;
}
