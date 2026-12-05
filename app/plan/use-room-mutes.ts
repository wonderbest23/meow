"use client";

import { useCallback, useEffect, useState } from "react";
import { ROOM_MUTE_LINES } from "../../lib/talk/room-mute";

/*
 * 대화 목록 칸의 muted · 끄는 자리(사업 줄 ⋯ 메뉴 '알림 끄기 / 알림 켜기') — 참고 앱 set_room_notifications(room_id, muted).
 * GET /api/talk/rooms 가 404(스위치 꺼짐 · 운영자 아님)면 null — 메뉴 · 표시를 그리지 않는다.
 */
export type RoomMutes = { muted: string[]; toggle(roomId: string): Promise<string> };
export function useRoomMutes(): RoomMutes | null {
  const [muted, setMuted] = useState<string[] | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/talk/rooms", { cache: "no-store" }).then(async (res) => { if (!res.ok) return; const body = (await res.json().catch(() => null)) as { muted?: unknown } | null; if (alive && Array.isArray(body?.muted)) setMuted(body.muted.filter((id): id is string => typeof id === "string")); }).catch(() => undefined);
    return () => { alive = false; };
  }, []);
  const toggle = useCallback(async (roomId: string) => {
    const next = !(muted ?? []).includes(roomId);
    const res = await fetch(`/api/talk/rooms/${encodeURIComponent(roomId)}/notifications`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ muted: next }) }).catch(() => null);
    const body = (await res?.json().catch(() => null)) as { muted?: unknown; line?: unknown; error?: { message?: string } } | null;
    if (!res?.ok || typeof body?.muted !== "boolean") return body?.error?.message || "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.";
    setMuted((current) => { const set = new Set(current ?? []); if (body.muted) set.add(roomId); else set.delete(roomId); return [...set].sort(); });
    return typeof body.line === "string" ? body.line : body.muted ? ROOM_MUTE_LINES.savedOff : ROOM_MUTE_LINES.savedOn;
  }, [muted]);
  return muted ? { muted, toggle } : null;
}
