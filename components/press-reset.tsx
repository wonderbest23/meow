"use client";
import { useEffect } from "react";
import { installPressReset } from "../lib/client/press-reset";

/** 앱 밖으로 나갔다 돌아오면 눌린 모양을 지운다 — 모든 화면에 하나(app/layout.tsx). 그리는 것은 없다(lib/client/press-reset.ts) */
export function PressReset() {
  useEffect(() => installPressReset(document, window), []);
  return null;
}
