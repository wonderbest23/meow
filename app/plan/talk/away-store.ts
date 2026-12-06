"use client";

import { useSyncExternalStore } from "react";
import { AwayNotices, type AwayState } from "../../../lib/talk/away-notice";

/*
 * 다른 화면 결과 알림 줄 — 탭(창) 하나에 하나. 화면(대화 틀)이 바뀌어도 떠 있는 알림 · 숫자가 이어지게 모듈에 둔다.
 * 알림을 그리는 곳은 TalkAwayNotice(대화 틀 머리줄 자리), 숫자를 그리는 곳은 아래 탭 줄(TalkNav.tsx) — 둘 다 이 줄을 읽는다.
 */
let notices: AwayNotices | null = null;
const SERVER: AwayState = { current: null, unseen: 0 };
const session = () => { try { return window.sessionStorage; } catch { return null; } };

export function awayNotices(): AwayNotices | null {
  if (typeof window === "undefined") return null;
  return (notices ??= new AwayNotices({ now: Date.now, after: (fn, ms) => { const timer = window.setTimeout(fn, ms); return () => window.clearTimeout(timer); } }, session()));
}

const noop = () => () => {};
export function useAwayState(): AwayState {
  const store = awayNotices();
  return useSyncExternalStore(store ? store.subscribe : noop, store ? store.snapshot : () => SERVER, () => SERVER);
}
