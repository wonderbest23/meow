"use client";

import { createContext, useContext, useEffect, useRef, type ReactNode } from "react";
import type { TalkMessage } from "../../../lib/talk/protocol";
import { scheduleEditText } from "../../../lib/talk/profile-view";

/*
 * 대화 상대 프로필(3칸)이 이 계정에 켜져 있는가 — 대화 화면(page.tsx)이 서버에서 정해 넘긴다(lib/talk/profile-server.ts: 운영자 + 기억 또는 예약 스위치).
 *   켜져 있으면 머리줄 가운데(로고 · 이름 알약)가 프로필 링크 — 참고 앱 실측 10 문서 12-2 '들어가는 길'. 꺼지면 링크가 아니다.
 * 고치기(프로필 → 예약 상세 → ⋮ → 고치기): 대화로 돌아오면 AI 가 먼저 말풍선 둘(지금 설정 · 말로 바꿔 달라)을 보낸다 — 손님 말풍선 없이(캡처 12-2-f).
 *   주소의 예약 번호(?schedule-edit= — lib/talk/explore-start.ts 가 꺼내고 지운다)로 서버에 그 예약을 물어 글을 만든다(AI 를 부르지 않는다). 남의 예약 · 없는 번호면 아무것도 넣지 않는다.
 * 규칙 시험: scripts/talk-profile-tabs.test.ts
 */
const TalkProfileOn = createContext(false);
export function TalkProfileProvider({ on, children }: { on: boolean; children: ReactNode }) {
  return <TalkProfileOn.Provider value={on}>{children}</TalkProfileOn.Provider>;
}
export const useTalkProfile = () => useContext(TalkProfileOn);

type Action = { name?: unknown; task?: unknown; line?: unknown };
/** 그 예약의 고치기 첫 말 — 서버 값으로만(예약 화면 자료 /api/talk/screen-data). 못 읽으면 null */
export async function scheduleEditMessage(id: string, make: { uid(): string; now(): number }): Promise<TalkMessage | null> {
  const res = await fetch(`/api/talk/screen-data?name=scheduled-action&id=${encodeURIComponent(id)}`, { cache: "no-store" }).catch(() => null);
  const body = res?.ok ? await res.json().catch(() => null) as { action?: Action } | null : null;
  const action = body?.action;
  if (!action || typeof action.name !== "string" || typeof action.task !== "string" || typeof action.line !== "string") return null;
  return { id: make.uid(), role: "assistant", text: scheduleEditText({ name: action.name, task: action.task, line: action.line }), at: make.now() };
}

/** 대화가 준비되면 한 번 — 고치기 첫 말을 대화 끝에 더한다(기기 · 서버 기록에 남는다) */
export function useScheduleEditOpen(ready: boolean, id: string | null, add: (message: TalkMessage) => void, uid: () => string) {
  const done = useRef<string | null>(null);
  useEffect(() => {
    if (!ready || !id || done.current === id) return;
    done.current = id;
    void scheduleEditMessage(id, { uid, now: Date.now }).then((message) => { if (message) add(message); });
  }, [ready, id, add, uid]);
}
