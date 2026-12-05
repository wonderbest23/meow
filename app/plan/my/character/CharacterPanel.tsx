"use client";

import type { ScreenSection } from "../../../../lib/system-actions/core";
import { ActionPanel } from "../ActionPanel";

/* 캐릭터 화면 — 서버 화면을 그리고, '음성 대화' 같은 이동은 브라우저에서 */
export function CharacterPanel({ initial }: { initial: ScreenSection[] }) {
  return <ActionPanel id="character" endpoint="/api/character" initial={initial} onEffect={(data) => { if (typeof data?.go === "string" && data.go.startsWith("/")) window.location.assign(data.go); }} />;
}
