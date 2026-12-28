"use client";

import { createContext, useContext, useEffect, useRef } from "react";
import { useBackLayer } from "../lib/client/back-stack";

/*
 * 화면을 덮는 창(편집기·전체 화면·상담 창)의 키보드 길.
 *
 * 예전엔 창이 열려도 초점이 뒤 화면에 남아 Tab 이 뒤 화면으로 빠져나갔고, Esc 로 닫히지 않았고,
 * 닫으면 초점이 문서 맨 앞(body)으로 가 키보드·화면 낭독 사용자는 어디에 있는지 잃었다.
 *  - 열리면 창 안으로 초점을 옮긴다 — 키보드로 열었으면 첫 단추(글자 칸에는 저절로 두지 않는다 — 자판이 올라와 창을 가린다 · pickInitialFocus),
 *    손가락 · 마우스로 열었으면 창 자체(첫 줄에 초점 테두리가 떠서 아무것도 안 눌렀는데 골라진 것처럼 보였다 — 2026-12-29 화면 점검). Tab 을 누르면 첫 단추부터 간다
 *  - Tab·Shift+Tab 은 창 안에서만 돈다
 *  - Esc 는 onEscape 에 맡긴다(저장하지 않은 수정이 있으면 확인을 묻는 등 창마다 다르다)
 *  - 닫히면 연 단추로 초점을 돌려준다
 *
 * 겹친 창의 규칙 둘(2026-12-24 독립 대조 · 규칙 시험 scripts/rule-top-layer-keys.test.ts):
 *  - Esc · Tab · 뒤로는 맨 위 층 하나만 받는다 — 창 안에 더 열린 창(이 훅을 쓰는 창)이 있으면 바깥 창은 그 키를 처리하지 않는다(keyOwner · topWindowIn).
 *    홈페이지 시안 고르기 창 안의 [크게 보기]에서 Esc 를 누르면 두 창이 같은 Esc 를 함께 받아 바깥 창까지 닫혔다.
 *    훅을 쓰지 않는 판(role="dialog" 인 aside — 고치기 창의 판들)은 여기에 들지 않는다: 그 판은 바깥 창의 onEscape 가 하나씩 닫는다.
 *  - 보이지 않는 창은 키 · 뒤로를 듣지 않는다 — 창을 띄운 칸이 숨으면(WindowShownContext — components/screen-cover.tsx 가 준다) 층 · 듣개를 내리고, 다시 보이면 올린다.
 *    작업실은 한 번 연 칸을 내리지 않고 숨기기만 해서, 숨은 창이 뒤로 · Esc 를 계속 삼켰다.
 */

/** 이 창을 띄운 칸이 지금 보이는가 — ScreenCover 가 준다(밖에서는 늘 보인다) */
export const WindowShownContext = createContext(true);
export function useWindowShown(): boolean { return useContext(WindowShownContext); }

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"]), [contenteditable="true"]';

/* 열려 있는(보이는) 창 — 초점이 body 로 떨어졌을 때 키 입력은 가장 나중에 연 창 하나만 받는다 */
const openStack: HTMLElement[] = [];
/* 창마다 지금의 Esc 길(없는 창은 undefined) — 뒤로 단추가 맨 위 창의 길을 부른다 */
const escapes = new Map<HTMLElement, () => (() => void) | undefined>();

/** 그 창 안에 열린 창 가운데 맨 위(가장 안쪽 · 가장 나중에 연 것) — 없으면 그 창 자신. only: 이 조건에 맞는 안쪽 창만 센다 */
function topWindowIn(node: HTMLElement, only: (inner: HTMLElement) => boolean = () => true): HTMLElement {
  let top = node;
  for (;;) {
    let inner: HTMLElement | null = null;
    for (const other of openStack) if (other !== top && top.contains(other) && only(other)) inner = other;
    if (!inner) return top;
    top = inner;
  }
}
/** 이 키를 받을 창 하나 — 초점을 잃었으면(body) 가장 나중에 연 창, 아니면 초점이 든 창. 어느 쪽이든 그 안에 더 열린 창이 있으면 그 맨 위 창 */
function keyOwner(target: Element | null): HTMLElement | null {
  const lost = !target || target === document.body || target === document.documentElement;
  let owner: HTMLElement | null = null;
  if (lost) owner = openStack[openStack.length - 1] ?? null;
  else for (const node of openStack) if (node.contains(target) && (!owner || owner.contains(node))) owner = node;
  return owner ? topWindowIn(owner) : null;
}

export function focusableIn(node: HTMLElement): HTMLElement[] {
  return Array.from(node.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(el => !el.closest("[inert]") && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
}

/** 글자를 치는 칸인가 — 여기에 초점이 가면 휴대폰 자판이 올라온다 */
const TYPING_INPUT = /^(?:text|search|email|tel|url|number|password|date|datetime-local|month|time|week|)$/;
export function isTypingField(el: Pick<HTMLElement, "tagName" | "getAttribute">): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (el.getAttribute("contenteditable") === "true") return true;
  return tag === "INPUT" && TYPING_INPUT.test((el.getAttribute("type") ?? "").toLowerCase());
}
/**
 * 창을 열 때 처음 초점 — 글자 칸이 아닌 첫 단추(닫기 · 보내기 …). 없으면 null(창 자체에 초점).
 * 2026-12-10 손님 대화 점검 6차: 신청 시트가 열리자 미리 채운 첫 칸(지역)에 초점이 가 자판이 올라오고 시트 절반을 가렸다 — 손님이 칸을 누를 때만 자판.
 * 규칙 시험: scripts/rule-sheet-no-autofocus.test.ts
 */
export function pickInitialFocus<E extends Pick<HTMLElement, "tagName" | "getAttribute">>(items: readonly E[]): E | null {
  return items.find((el) => !isTypingField(el)) ?? null;
}

/** 마지막 조작이 키보드였나 — 글자 칸에서 친 글자는 세지 않는다(휴대폰 자판도 keydown 을 낸다). Tab 은 어디서 눌러도 키보드 */
let byKeyboard = false;
if (typeof document !== "undefined") {
  document.addEventListener("keydown", (event) => { byKeyboard = event.key === "Tab" || !(event.target instanceof HTMLElement && isTypingField(event.target)); }, true);
  document.addEventListener("pointerdown", () => { byKeyboard = false; }, true);
}

export function useDialogFocus<T extends HTMLElement>(open: boolean, options: { onEscape?: () => void; initialFocus?: () => HTMLElement | null | undefined } = {}) {
  const ref = useRef<T | null>(null);
  const latest = useRef(options);
  latest.current = options;
  /* 보이지 않는 창은 열리지 않은 것과 같다 — 뒤로 층 · 키 듣개 · 초점 가두기를 모두 내린다 */
  const shown = useWindowShown();
  const live = shown && open;
  // 안드로이드 뒤로 단추도 Esc 와 같이 닫는다(lib/client/back-stack.ts) — 이 창 안에 더 열린 창이 있으면 그 맨 위 창의 길을 부른다(층이 오른 차례와 상관없이 맨 위 하나만)
  useBackLayer(open && Boolean(options.onEscape) && shown, () => {
    const node = ref.current;
    const top = node ? topWindowIn(node, (inner) => Boolean(escapes.get(inner)?.())) : null;
    ((top && escapes.get(top)?.()) ?? latest.current.onEscape)?.();
  });
  useEffect(() => {
    if (!live) return;
    const node = ref.current;
    if (!node) return;
    const opener = document.activeElement instanceof HTMLElement && !node.contains(document.activeElement) ? document.activeElement : null;
    const start = () => {
      if (node.contains(document.activeElement)) return;
      const target = latest.current.initialFocus?.() ?? pickInitialFocus(focusableIn(node));
      if (target && (byKeyboard || latest.current.initialFocus)) target.focus({ preventScroll: true });
      else { if (!node.hasAttribute("tabindex")) node.setAttribute("tabindex", "-1"); node.style.outline = "none"; node.focus({ preventScroll: true }); }
    };
    // 창 안 내용이 한 박자 늦게 그려지는 경우가 있어 다음 프레임에 한 번 더 확인한다
    start();
    const frame = window.requestAnimationFrame(start);
    /*
     * 키는 문서 전체에서 듣는다 — 창 안 단추가 눌린 뒤 사라지면(상담 창 '문의하기'로 탭이 바뀔 때 등) 초점이 body 로 떨어져
     * 창에 붙인 듣개로는 Esc·Tab 을 못 받았다(감사 2026-10-23). 창 안이거나 초점을 잃은(body) 경우만 처리한다.
     */
    openStack.push(node);
    escapes.set(node, () => latest.current.onEscape);
    const onKey = (event: KeyboardEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      // 맨 위 층 하나만 — 이 키를 받을 창이 나일 때만 처리한다(내 안에 더 열린 창이 있으면 그 창이 받는다)
      if (keyOwner(target) !== node) return;
      // 창 안에서 띄운 다른 창(<dialog>, 예: 로그인 창)의 Esc 는 그 창이 처리한다
      const inner = target ? target.closest("dialog") : null;
      if (inner && (inner as Element) !== (node as Element) && node.contains(inner)) return;
      if (event.key === "Escape" && latest.current.onEscape) {
        if (event.defaultPrevented || event.isComposing) return;
        latest.current.onEscape();
        return;
      }
      if (event.key !== "Tab") return;
      const items = focusableIn(node);
      if (!items.length) { event.preventDefault(); node.focus({ preventScroll: true }); return; }
      const first = items[0], last = items[items.length - 1];
      const active = document.activeElement;
      if (event.shiftKey && (active === first || active === node || !node.contains(active))) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && (active === last || !node.contains(active))) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", onKey);
      const index = openStack.lastIndexOf(node);
      if (index >= 0) openStack.splice(index, 1);
      escapes.delete(node);
      // 닫힌 뒤 — 초점이 창 안에 있었거나 body 로 떨어졌으면 연 단추로 돌려준다
      const active = document.activeElement;
      if (opener?.isConnected && (!active || active === document.body || node.contains(active))) opener.focus({ preventScroll: true });
    };
  }, [live]);
  return ref;
}
