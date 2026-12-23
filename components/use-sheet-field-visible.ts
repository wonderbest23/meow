"use client";

import { useEffect, type RefObject } from "react";
import { isTypingField } from "./use-dialog-focus";

/*
 * 시트의 글 칸은 넣는 동안 보인다 — 커서가 있는 칸을 시트의 보이는 자리(위 끝 ~ 아래에 붙은 띠 위 · 자판 위) 안으로 옮긴다.
 *   2026-12-23 운영 앱에서 봄: 신청서의 휴대폰 칸을 누르자 자판이 올라와 시트가 줄었고, 아래에 붙은 [신청하기] 띠가 칸을 덮어 치는 번호가 안 보였다.
 *   브라우저는 손가락으로 누른 칸 · 시트가 줄어든 뒤의 칸을 띠 밑에서 꺼내 주지 않는다(크롬 실측 — 화면 규칙 scripts/ui-rules.d/sheet-field-not-covered.mjs).
 *   시트 부품(components/talk-sheet.tsx) 한 곳에서 불러, 시트마다 따로 하지 않는다. 아래에 붙은 띠는 표시 없이 찾는다(position: sticky 로 시트 아래 끝에 닿아 있는 것).
 * 옮기는 때: 칸에 커서가 올 때 · 화면 높이가 바뀔 때(자판이 올라오고 내려감 — 앱 웹 화면은 창 크기가, 사파리는 보이는 화면(visualViewport)이 줄어든다).
 */
const GAP = 8;

/** 보이는 자리 [top, bottom] 안에 칸 [top, bottom] 을 넣으려면 시트를 얼마나 내려야 하나(+ 는 아래로 스크롤) — 칸이 자리보다 크면 위 끝을 맞춘다 */
export function scrollToShow(field: { top: number; bottom: number }, room: { top: number; bottom: number }, gap = GAP): number {
  const top = room.top + gap, bottom = room.bottom - gap;
  if (field.bottom - field.top > bottom - top) return field.top - top;
  if (field.bottom > bottom) return field.bottom - bottom;
  if (field.top < top) return field.top - top;
  return 0;
}

function show(sheet: HTMLElement) {
  const field = document.activeElement;
  if (!(field instanceof HTMLElement) || field === sheet || !sheet.contains(field) || !isTypingField(field)) return;
  const box = sheet.getBoundingClientRect();
  const view = window.visualViewport;
  let bottom = Math.min(box.bottom, view ? view.offsetTop + view.height : window.innerHeight);
  const top = Math.max(box.top, view ? view.offsetTop : 0);
  // 아래에 붙어 시트 아래 끝에 닿아 있는 띠 — 그 위 끝까지만 보이는 자리
  for (const el of sheet.querySelectorAll<HTMLElement>("*")) {
    if (el.contains(field) || getComputedStyle(el).position !== "sticky") continue;
    const r = el.getBoundingClientRect();
    if (r.height > 0 && r.bottom >= bottom - 2 && r.top < bottom) bottom = Math.min(bottom, r.top);
  }
  const r = field.getBoundingClientRect();
  const by = scrollToShow({ top: r.top, bottom: r.bottom }, { top, bottom });
  if (by) sheet.scrollTop += by;
}

export function useSheetFieldVisible(ref: RefObject<HTMLElement | null>, open: boolean) {
  useEffect(() => {
    if (!open) return;
    const sheet = ref.current;
    if (!sheet) return;
    let timers: number[] = [];
    const now = () => show(sheet);
    // 자판은 0.3초쯤 걸려 올라온다 — 바로 한 번, 올라오는 동안 · 다 올라온 뒤 한 번씩
    const soon = () => {
      timers.forEach((id) => window.clearTimeout(id));
      now();
      timers = [120, 350, 600].map((ms) => window.setTimeout(now, ms));
    };
    sheet.addEventListener("focusin", soon);
    window.addEventListener("resize", soon);
    window.visualViewport?.addEventListener("resize", soon);
    return () => {
      timers.forEach((id) => window.clearTimeout(id));
      sheet.removeEventListener("focusin", soon);
      window.removeEventListener("resize", soon);
      window.visualViewport?.removeEventListener("resize", soon);
    };
  }, [ref, open]);
}
