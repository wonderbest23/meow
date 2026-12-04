"use client";

import { useLayoutEffect, useRef } from "react";
import { holdScreenBackdrop, repaintScreenBackdrop } from "../lib/client/screen-backdrop";

/*
 * 이 부품을 품은 화면(부모 요소)의 바탕색을 문서(html) 바탕으로 옮긴다 — 앱의 상태 표시줄 · 홈 막대 자리가 화면 바탕과 같은 색이 된다.
 * 부모는 data-screen-bg="white|gray|black" 를 단다(자바스크립트 전 첫 그림). 구조 · 까닭: lib/client/screen-backdrop.ts
 * tone 이 바뀌면(같은 틀 · 다른 바탕) 다시 칠한다.
 */
export function ScreenBackdrop({ tone }: { tone?: string }) {
  const mark = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const screen = mark.current?.parentElement;
    return screen ? holdScreenBackdrop(screen) : undefined;
  }, []);
  useLayoutEffect(() => { repaintScreenBackdrop(); }, [tone]);
  return <span ref={mark} hidden data-screen-backdrop="" />;
}
