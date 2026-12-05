"use client";

import { runClientEffect } from "../../../../lib/app-prefs/share-client";
import type { ScreenSection } from "../../../../lib/system-actions/core";
import { ActionPanel } from "../ActionPanel";

/* 앱 설정 화면 — 서버 화면을 그리고, 동작 결과의 복사 · 공유 · 이동은 브라우저에서 한다(lib/app-prefs/share-client.ts) */
export function AppPrefsPanel({ initial }: { initial: ScreenSection[] }) {
  return <ActionPanel id="app-prefs" endpoint="/api/app-prefs" initial={initial} onEffect={(data) => void runClientEffect(data)} />;
}
