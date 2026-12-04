"use client";

import type { ScreenSection } from "../../../../lib/system-actions/core";
import { ActionPanel } from "../ActionPanel";

/* 사람끼리 화면 — 서버 화면을 그리고, 초대 링크 · 프로필 주소는 휴대폰 공유창(없으면 복사)으로 */
export function SocialPanel({ initial }: { initial: ScreenSection[] }) {
  return <ActionPanel id="social" endpoint="/api/social" initial={initial} onEffect={(data) => {
    const share = data?.share as { text?: unknown } | undefined;
    if (typeof share?.text !== "string") return;
    const text = share.text;
    if (navigator.share) void navigator.share({ text }).catch(() => undefined); else void navigator.clipboard?.writeText(text).catch(() => undefined);
  }} />;
}
