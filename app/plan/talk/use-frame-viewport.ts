"use client";

import { useLayoutEffect, useState, type RefObject } from "react";
import { APP_UA_MARK } from "../../../lib/landing/app-download";
import { homeFix, isTextEntry, keyboardUp, nextGapBaseline, readGapBaseline, writeGapBaseline } from "../../../lib/talk/frame-viewport";

/*
 * 대화 틀의 키보드 · 아래 가림 자리 — 판단은 lib/talk/frame-viewport.ts, 듣는 곳은 여기 한 곳(규칙 시험: scripts/tab-bar-place.test.ts).
 *   돌려주는 값  키보드가 떴나 → 틀이 data-keyboard="up" 으로 아래 탭 줄을 걷는다(참고 앱: 탭 줄은 키보드에 가려지고 입력줄이 키보드 바로 위)
 *   --frame-home-fix  앱 웹 화면이 아래 가림 자리(홈 막대)를 잃었을 때 띄울 값 — 문서 맨 위(html)에 적어 틀 아래 여백이 된다.
 *                     틀은 탭마다 새로 그려지므로 맨 위에 두어야 탭을 바꿀 때 첫 그림부터 같은 자리다(틀에 두면 한 번 내려갔다 올라온다)
 * 듣는 것: 초점(focusin · focusout) · 앱 키보드 소식(앱이 window 에 쏘는 keyboardWillShow · keyboardWillHide) · 화면 크기(resize)
 * 그리기 전에 잰다(useLayoutEffect) — 탭을 바꿀 때 첫 그림부터 맞는 자리.
 */
const deviceStorage = () => { try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; } };

export function useFrameViewport(frameRef: RefObject<HTMLElement | null>): boolean {
  const [keyboard, setKeyboard] = useState(false);
  useLayoutEffect(() => {
    const app = navigator.userAgent.includes(APP_UA_MARK);
    const touch = window.matchMedia("(pointer: coarse)");
    const screenKey = `${screen.width}x${screen.height}`;
    const root = document.documentElement.style;
    let native: boolean | null = null;
    let baseline = app ? readGapBaseline(deviceStorage(), screenKey) : null;
    const update = () => {
      const frame = frameRef.current;
      if (!frame) return;
      const up = keyboardUp({ editable: isTextEntry(document.activeElement as HTMLInputElement | null), touch: touch.matches, native });
      if (app) {
        // 틀 높이는 100dvh(여백을 넣어도 그대로) — 화면 높이와의 차이가 앱 웹 화면 바깥 자리(위 상태 줄 + 아래 홈 막대)
        const gap = screen.height - frame.getBoundingClientRect().height;
        const next = nextGapBaseline(baseline, gap, up);
        if (next !== baseline && next !== null) { baseline = next; writeGapBaseline(deviceStorage(), screenKey, next); }
        const fix = homeFix({ app, keyboard: up, baseline, gap });
        if (fix) root.setProperty("--frame-home-fix", `${fix}px`); else root.removeProperty("--frame-home-fix");
      }
      setKeyboard(up);
    };
    const onFocus = () => { native = null; update(); };
    const onShow = () => { native = true; update(); };
    const onHide = () => { native = false; update(); };
    update();
    document.addEventListener("focusin", onFocus);
    document.addEventListener("focusout", onFocus);
    window.addEventListener("keyboardWillShow", onShow);
    window.addEventListener("keyboardWillHide", onHide);
    window.addEventListener("resize", update);
    window.visualViewport?.addEventListener("resize", update);
    touch.addEventListener("change", update);
    return () => {
      document.removeEventListener("focusin", onFocus);
      document.removeEventListener("focusout", onFocus);
      window.removeEventListener("keyboardWillShow", onShow);
      window.removeEventListener("keyboardWillHide", onHide);
      window.removeEventListener("resize", update);
      window.visualViewport?.removeEventListener("resize", update);
      touch.removeEventListener("change", update);
    };
  }, [frameRef]);
  return keyboard;
}
