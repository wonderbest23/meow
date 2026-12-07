"use client";

import { useEffect, useRef } from "react";
import { liveGiveUp, parseSse, reconnectDelay, renewAfterMs } from "./live-events";

/*
 * 화면 쪽 실시간 통로 — 참고 앱 J/ds4.java · J/mz9.java:1121-1131 그대로의 다시 붙기(모양 · 간격은 lib/talk/live-events.ts).
 *   · 끊기면 1 · 2 · 4 · 8 · 15 · 30초(Retry-After 머리글을 따른다). 잘 붙었다가 서버가 만료로 닫으면 곧바로 다시
 *   · 화면이 뒤로 가면 끊고, 앞으로 오면 다시 연다
 *   · stream 사건의 expires_in 25초 전에 POST /api/talk/events/authorization 으로 연장
 *   · room advanced · removed · pending 꺼짐 → onChange(그 사건) — 화면이 붙이기 · 빈 곳 받기 · 처음부터를 가른다(lib/talk/live-apply.ts)
 *   · 꺼짐 · 로그인 · 운영자 아님(404 · 401 · 403)이면 이 화면에서는 다시 붙지 않는다(스위치가 꺼진 지금은 요청 한 번뿐)
 * 규칙 시험: scripts/talk-live-events.test.ts
 */
export function useTalkLiveEvents(room: string | null, onChange: (data: Record<string, unknown>) => void) {
  const latest = useRef(onChange);
  useEffect(() => { latest.current = onChange; });
  useEffect(() => {
    if (!room || typeof window === "undefined" || typeof document === "undefined") return;
    let stopped = false, gaveUp = false, attempt = 0;
    let abort: AbortController | null = null, retry: ReturnType<typeof setTimeout> | null = null, renew: ReturnType<typeof setTimeout> | null = null;
    const clear = () => { abort?.abort(); abort = null; if (retry) clearTimeout(retry); retry = null; if (renew) clearTimeout(renew); renew = null; };
    const later = (ms: number) => { if (!stopped && !gaveUp && document.visibilityState === "visible") retry = setTimeout(open, ms); };
    async function open() {
      clear();
      if (stopped || gaveUp || document.visibilityState !== "visible") return;
      const controller = new AbortController(); abort = controller;
      let res: Response;
      try { res = await fetch(`/api/talk/events?rooms=${encodeURIComponent(room!)}`, { headers: { accept: "text/event-stream" }, cache: "no-store", signal: controller.signal }); }
      catch { if (!controller.signal.aborted) later(reconnectDelay(attempt++, null)); return; }
      if (liveGiveUp(res.status)) { gaveUp = true; return; }
      if (!res.ok || !res.body) { later(reconnectDelay(attempt++, res.headers.get("retry-after"))); return; }
      const openedAt = Date.now();
      const reader = res.body.getReader(), decoder = new TextDecoder();
      let buffer = "";
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          const parsed = parseSse(buffer + decoder.decode(value, { stream: true }));
          buffer = parsed.rest;
          for (const item of parsed.events) {
            const data = (item.data ?? {}) as Record<string, unknown>;
            if (item.event === "stream" && typeof data.expires_in === "number" && typeof data.stream_id === "string") {
              const id = data.stream_id;
              if (renew) clearTimeout(renew);
              renew = setTimeout(() => { void fetch("/api/talk/events/authorization", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stream_id: id }) }).catch(() => undefined); }, renewAfterMs(data.expires_in));
            } else if (item.event === "room" && (data.kind === "advanced" || data.kind === "removed" || (data.kind === "pending" && data.on === false))) latest.current(data);
          }
        }
        // 서버가 만료로 닫았다 — 곧바로 다시(붙은 직후 빠진 것을 받는다). 금방 닫혔으면 간격을 늘인다(헛돌지 않게)
        if (Date.now() - openedAt > 5_000) { attempt = 0; later(0); } else later(reconnectDelay(attempt++, null));
      } catch { if (!controller.signal.aborted) later(reconnectDelay(attempt++, null)); }
    }
    const visibility = () => { if (document.visibilityState === "visible") void open(); else clear(); };
    document.addEventListener("visibilitychange", visibility);
    void open();
    return () => { stopped = true; clear(); document.removeEventListener("visibilitychange", visibility); };
  }, [room]);
}
