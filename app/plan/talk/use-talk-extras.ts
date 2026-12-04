"use client";

import { useEffect, useRef, useState } from "react";
import { findCardMessage, TALK_FIND_PARAM } from "../../../lib/artifacts/archive-actions";
import type { TalkMessage } from "../../../lib/talk/protocol";
import { takeTalkSend } from "../../../lib/talk/send-once";

/*
 * 대화 화면에 붙는 두 길 — Talk.tsx 에는 부르는 두 줄만 둔다.
 *   useTalkSendOnce  보관함 만들기 시트 '미니앱' 줄(참고 앱 실측 12-8) — 열 때 세션 저장소의 열쇠를 한 번 꺼내(lib/talk/send-once.ts), 대화가 준비되면 손님 말로 한 번 보낸다
 *   useTalkFind      보관함 '대화에서 보기'(R-FILE-1 · open_chat_file_message) — 주소의 ?find= 카드가 든 말풍선까지 내린다. 이 기기 대화에 없으면 그냥 대화를 연다
 * 규칙 시험: scripts/artifacts-archive.test.ts · scripts/ui-rules-archive.mjs(규칙 ⑳)
 */
const session = () => { try { return window.sessionStorage; } catch { return null; } };

export function useTalkSendOnce(ready: boolean, send: (text: string) => void) {
  const taken = useRef<string | null | undefined>(undefined);
  useEffect(() => { if (taken.current === undefined) taken.current = takeTalkSend(session()); }, []);
  useEffect(() => {
    if (!ready || !taken.current) return;
    const text = taken.current;
    taken.current = null;
    send(text);
  }, [ready, send]);
}

const FIND = /^[A-Za-z0-9_-]{1,80}$/;

export function useTalkFind(ready: boolean, messages: readonly TalkMessage[]) {
  // 대화 화면이 주소를 사업 주소로 바꾸기 전에(첫 그리기) 읽어 둔다
  const [key] = useState(() => {
    if (typeof window === "undefined") return null;
    const value = new URLSearchParams(window.location.search).get(TALK_FIND_PARAM);
    return value && FIND.test(value) ? value : null;
  });
  const done = useRef(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(TALK_FIND_PARAM)) return;
    params.delete(TALK_FIND_PARAM);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  useEffect(() => {
    if (!ready || !key || done.current) return;
    done.current = true;
    const id = findCardMessage(messages, key);
    if (!id) return;
    // 대화 화면이 맨 아래로 내린 뒤에 — 그 말을 가운데로
    const timer = window.setTimeout(() => {
      const node = document.querySelector(`[data-talk-id="${CSS.escape(id)}"]`);
      node?.scrollIntoView({ block: "center" });
      node?.setAttribute("data-talk-found", "");
    }, 400);
    return () => window.clearTimeout(timer);
  }, [ready, key, messages]);
}
