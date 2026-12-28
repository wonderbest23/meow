import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { entryGateEnabled, inviteRequired } from "../../../lib/entry/gate";
import { EntryCode } from "./EntryCode";

export const metadata: Metadata = { title: "초대 코드 · 오늘창업", robots: { index: false } };

// 입장 제한(lib/entry/gate.ts · ENTRY_GATE_ENABLED) — 초대 코드 넣기. 모양은 첫 화면 실측(가운데 한 줄 + 입력 한 칸 + 단추 하나)
// 입장 제한을 껐을 때는 열지 않는다 — 2026-12-29: 꺼 둔 채로 주소가 열려, 누구나 쓸 수 있는데 '초대 코드가 있어야 들어올 수 있어요'라고 보였다
export const dynamic = "force-dynamic";
export default function EntryPage() {
  if (!entryGateEnabled() || !inviteRequired()) notFound();
  return <EntryCode />;
}
