"use client";
import { useEffect } from "react";
import { installNativeBackButton } from "../lib/client/back-stack";

/**
 * 앱(안드로이드) 뒤로 단추 — 모든 화면에 하나(app/layout.tsx). 그리는 것은 없다.
 * 열린 창 · 메뉴 · 시트를 먼저 닫고, 없으면 앞 화면, 첫 화면이면 앱을 내린다(lib/client/back-stack.ts).
 */
export function NativeBackButton() {
  useEffect(() => installNativeBackButton(), []);
  return null;
}
