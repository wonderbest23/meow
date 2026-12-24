"use client";

import type { ReactNode } from "react";
import { useDialogFocus } from "../../../components/use-dialog-focus";
import styles from "./page.module.css";

/*
 * 홈페이지 전체 화면 창 — 방문자가 보는 그대로. 열면 닫기 단추로 초점을 옮기고, Tab 은 안에서만 돌고, Esc(안드로이드 뒤로)로 닫으면 연 단추로 돌아간다.
 * ScreenCover 안에 그리는 부품이다 — 창 훅(useDialogFocus)이 ScreenCover 가 주는 보임 값을 받아, 칸이 숨은 동안에는 키 · 뒤로를 듣지 않는다
 * (화면 파일에서 훅을 직접 부르면 그 값을 따로 넘겨야 하고, 빠뜨리면 숨은 창이 뒤로를 삼킨다). 규칙 시험: scripts/rule-top-layer-keys.test.ts
 */
export function HomepageFullscreen({ onClose, children }: { onClose: () => void; children: ReactNode }) {
  const ref = useDialogFocus<HTMLDivElement>(true, { onEscape: onClose });
  return (
    <div ref={ref} className={styles.fullscreen} role="dialog" aria-modal="true" aria-label="홈페이지 전체 화면">
      <button type="button" className={styles.fullscreenClose} onClick={onClose}>
        닫기 ✕
      </button>
      <div className={styles.fullscreenBody}>{children}</div>
    </div>
  );
}
