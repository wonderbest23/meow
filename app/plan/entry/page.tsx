import type { Metadata } from "next";
import { EntryCode } from "./EntryCode";

export const metadata: Metadata = { title: "초대 코드 · 오늘창업", robots: { index: false } };

// 입장 제한(lib/entry/gate.ts · ENTRY_GATE_ENABLED) — 초대 코드 넣기. 모양은 첫 화면 실측(가운데 한 줄 + 입력 한 칸 + 단추 하나)
export default function EntryPage() {
  return <EntryCode />;
}
