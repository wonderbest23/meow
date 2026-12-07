"use client";

import { useEffect } from "react";

/*
 * 탭 옆 화면(둘러보기 · 사람 · 보관함 · 내 설정)의 보던 자리 — 이 화면들은 창이 아니라 안쪽 상자(talk-side-screen .scroll)가 굴러서,
 * 브라우저 뒤로 가기 · 상세의 ← (/plan/explore#showcase) 로 돌아오면 늘 맨 위에 떨어졌다(2026-12-07 사이트 점검 B-23 · B-24).
 *   굴릴 때마다 그 주소의 자리를 이 탭의 메모리에 적어 두고(저장 칸에는 남기지 않는다 — 손님 자료가 아니고 새로 열면 맨 위가 맞다),
 *   뒤로 가기(popstate)나 #구역 주소로 돌아오면 적어 둔 자리로, 적어 둔 자리가 없고 #구역이면 그 구역으로 내린다.
 *   목록이 늦게 그려지면(사업 구경은 이 기기 저장에서 읽어 그린다) 2초 동안 높이가 바뀔 때마다 다시 맞춘다 — 손님이 먼저 손대면 그만둔다.
 * 규칙 시험: scripts/site-check-tabs.test.ts
 */
const places = new Map<string, number>();
/** 마지막 뒤로 · 앞으로 가기 때 — 3초 안에 그려진 화면만 돌아온 화면으로 본다(다른 화면으로 돌아간 뒤 탭을 눌러 새로 연 것은 맨 위) */
let poppedAt = 0;
if (typeof window !== "undefined") window.addEventListener("popstate", () => { poppedAt = Date.now(); });

export function SideScrollKeeper({ screen }: { screen: string }) {
  useEffect(() => {
    const box = document.querySelector<HTMLElement>(`[data-side-screen="${screen}"]`);
    if (!box) return;
    const key = window.location.pathname;
    const back = Date.now() - poppedAt < 3000;
    poppedAt = 0;
    const hash = decodeURIComponent(window.location.hash.slice(1));
    const saved = places.get(key);
    const target = (back || hash) && saved !== undefined ? saved : null;
    const anchor = target === null && hash ? hash : null;
    const until = Date.now() + 2000;
    let done = target === null && anchor === null;
    const place = () => {
      if (done) return;
      if (target !== null) { box.scrollTop = target; if (Math.abs(box.scrollTop - target) < 2) done = true; }
      else if (anchor) { const node = document.getElementById(anchor); if (node && box.contains(node)) node.scrollIntoView({ block: "start" }); }
      if (Date.now() > until) done = true;
    };
    const stop = () => { done = true; };
    const remember = () => { places.set(key, box.scrollTop); };
    const grow = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(place);
    if (box.firstElementChild) grow?.observe(box.firstElementChild);
    const frame = window.requestAnimationFrame(place);
    const late = window.setTimeout(() => { place(); done = true; grow?.disconnect(); }, 2100);
    box.addEventListener("scroll", remember, { passive: true });
    for (const name of ["wheel", "touchstart", "keydown", "pointerdown"] as const) box.addEventListener(name, stop, { passive: true });
    return () => {
      // 떠날 때 다시 적지 않는다 — 이때는 상자가 이미 화면에서 빠져 자리가 0 으로 읽힌다(굴릴 때 적은 값이 맞다)
      window.cancelAnimationFrame(frame); window.clearTimeout(late); grow?.disconnect();
      box.removeEventListener("scroll", remember);
      for (const name of ["wheel", "touchstart", "keydown", "pointerdown"] as const) box.removeEventListener(name, stop);
    };
  }, [screen]);
  return null;
}
