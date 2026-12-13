"use client";

import { useEffect, useRef, useState } from "react";
import { findCardMessage, TALK_FIND_PARAM } from "../../../lib/artifacts/archive-actions";
import type { TalkMessage } from "../../../lib/talk/protocol";
import { readTalkJump, TALK_SEARCH } from "../../../lib/talk/search";
import { queueTalkSend, takeTalkSend, TALK_SEND_EVENT } from "../../../lib/talk/send-once";
import { talkLinkGo, TALK_PATH, type TalkLinkAction } from "../../../lib/talk/talk-links";

/*
 * 대화 화면에 붙는 세 길 — Talk.tsx 에는 부르는 줄만 둔다.
 *   useTalkSendOnce  보관함 만들기 시트 '미니앱' 줄(참고 앱 실측 12-8) · ☰ 서랍 메뉴 — 열 때, 그리고 이미 열려 있으면 적었다는 알림(TALK_SEND_EVENT)마다
 *                    세션 저장소의 열쇠를 한 번 꺼내(lib/talk/send-once.ts), 대화가 준비되면 손님 말로 한 번 보낸다(대화 탭에서 누른 메뉴도 같은 일 — 2026-12-07 점검 A-46)
 *   useTalkFind      보관함 '대화에서 보기'(R-FILE-1 · open_chat_file_message) — 주소의 ?find= 카드가 든 말풍선까지 내린다. 이 기기 대화에 없으면 그냥 대화를 연다
 *   useTalkJump      대화 찾기(app/plan/talk/search) 결과 — 주소의 ?msg= 말까지 내려 가운데에 두고 잠깐 강조(TALK_SEARCH.highlightMs). 그 말이 이 기기에 아직 없으면 서버 기록이 들어올 때까지 기다린다
 *   두 길 모두 내리기는 대화 화면이 넘긴 한 길(go = talk-stick.ts goToMessage — 붙음을 먼저 푼다)로만
 * 규칙 시험: scripts/artifacts-archive.test.ts · scripts/ui-rules-archive.mjs(규칙 ㉒) · scripts/talk-search.test.ts · scripts/rule-talk-stick.test.ts · scripts/ui-rules.d/talk-search.mjs
 */
const session = () => { try { return window.sessionStorage; } catch { return null; } };

export function useTalkSendOnce(ready: boolean, send: (text: string) => void) {
  const [taken, setTaken] = useState<string[]>([]);
  useEffect(() => {
    const take = () => { const text = takeTalkSend(session()); if (text) setTaken((list) => [...list, text]); };
    take();
    window.addEventListener(TALK_SEND_EVENT, take);
    return () => window.removeEventListener(TALK_SEND_EVENT, take);
  }, []);
  useEffect(() => {
    if (!ready || !taken.length) return;
    const [text] = taken;
    setTaken((list) => list.slice(1));
    send(text);
  }, [ready, taken, send]);
}

/**
 * 메뉴에서 대화의 일을 시작 — 한 길(☰ 서랍 '새 미니앱 만들기' · 옛 주소 링크(계획서 · 홈페이지) 모두).
 *   이미 그 대화에 있으면 주소를 바꾸지 않고(이동 막음) 적기만 한다 → 열린 대화 화면이 알림을 듣고 바로 보낸다.
 *   다른 화면이면 알리지 않고 적은 뒤 그 대화로 간다(push 가 있으면 여기서, 없으면 링크가 간다) → 대화 화면이 열 때 꺼낸다.
 *   대화 화면에서 다른 사업의 대화로 갈 때는 새로 연다(같은 화면이 주소만 바꾸면 지금 대화가 그 말을 가져간다).
 * 규칙 시험: scripts/rule-menu-send-on-talk.test.ts
 */
export function goTalkAction(action: TalkLinkAction, event?: { preventDefault(): void }, push?: (href: string) => void) {
  const here = `${window.location.pathname}${window.location.search}`;
  const go = talkLinkGo(here, action, window.location.origin);
  if (go.stay) { event?.preventDefault(); if (action.send) queueTalkSend(session(), action.send); return; }
  if (action.send) queueTalkSend(session(), action.send, Date.now(), false);
  if (!push) return;
  event?.preventDefault();
  if (window.location.pathname.replace(/\/+$/, "") === TALK_PATH) window.location.assign(go.href); else push(go.href);
}

const FIND = /^[A-Za-z0-9_-]{1,80}$/;

/** 그 말로 가는 길 — 대화 화면의 한 길(app/plan/talk/talk-stick.ts goToMessage: 붙음을 먼저 풀고 가운데로) */
type GoTo = (node: Element) => void;

export function useTalkFind(ready: boolean, messages: readonly TalkMessage[], go: GoTo) {
  // 대화 화면이 주소를 사업 주소로 바꾸기 전에(첫 그리기) 읽어 둔다
  const [key] = useState(() => {
    if (typeof window === "undefined") return null;
    const value = new URLSearchParams(window.location.search).get(TALK_FIND_PARAM);
    return value && FIND.test(value) ? value : null;
  });
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(TALK_FIND_PARAM)) return;
    params.delete(TALK_FIND_PARAM);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  useLandOnce(ready, go, key ? findCardMessage(messages, key) : null, "data-talk-found");
}

export function useTalkJump(ready: boolean, messages: readonly TalkMessage[], go: GoTo) {
  // 대화 화면이 주소를 사업 주소로 바꾸기 전에(첫 그리기) 읽어 둔다
  const [id] = useState(() => (typeof window === "undefined" ? null : readTalkJump(window.location.search)));
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (!params.has(TALK_SEARCH.jumpParam) && !params.has(TALK_SEARCH.threadParam)) return;
    params.delete(TALK_SEARCH.jumpParam); params.delete(TALK_SEARCH.threadParam);
    const query = params.toString();
    window.history.replaceState(null, "", `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`);
  }, []);
  // 그 말이 이 기기에 아직 없으면 서버 기록이 들어올 때까지 기다린다
  useLandOnce(ready, go, id && messages.some((message) => message.id === id) ? id : null, "data-talk-jumped", TALK_SEARCH.highlightMs);
}

/**
 * 두 길(?find= · ?msg=)의 한 내리기 — 그 말이 기록에 보이면 한 번만 그 말로 가고(go — 붙음을 먼저 풀고 가운데로) 표시(mark)를 단다. clearMs 가 있으면 그만큼 뒤 지운다.
 * 서버 기록 합치기로 말 목록이 바뀌어 다시 그려져도 잡은 타이머는 지우지 않는다 — 떠날 때만 멈춘다
 * (2026-12-06: 기다리는 0.4초 사이 말 목록이 바뀌면 effect 정리가 타이머를 지웠고 다시 걸지 않아 '대화에서 보기'가 말풍선에 닿지 못했다 — scripts/talk-search.test.ts)
 * (2026-12-13: 여기서 직접 내리면 대화 화면의 붙음이 그대로라, 같은 차례의 다시 붙이기가 맨 아래로 되돌렸다 — scripts/rule-talk-stick.test.ts 4 · 5)
 */
/** 말풍선이 그려지기를 기다리는 횟수(0.4초씩 — 약 6초) */
const LAND_TRIES = 15;

function useLandOnce(ready: boolean, go: GoTo, id: string | null, mark: string, clearMs?: number) {
  const done = useRef(false);
  const timers = useRef<number[]>([]);
  useEffect(() => () => { for (const timer of timers.current) window.clearTimeout(timer); }, []);
  useEffect(() => {
    if (!ready || !id || done.current) return;
    done.current = true;
    // 대화 화면이 맨 아래로 내린 뒤에 — 그 말을 가운데로. 말이 기록에 있어도 말풍선이 아직 그려지지 않았으면(느린 기기 · 서버 기록 합치기 직후) 잠깐씩 다시 본다
    // (2026-12-07 PR 검사: 0.4초에 말풍선이 없으면 그대로 포기해 '대화에서 보기'가 말풍선에 닿지 못했다 — 최대 LAND_TRIES 번)
    const land = (tries: number) => timers.current.push(window.setTimeout(() => {
      const node = document.querySelector(`[data-talk-id="${CSS.escape(id)}"]`);
      if (!node) { if (tries > 1) land(tries - 1); return; }
      go(node);
      node.setAttribute(mark, "");
      if (clearMs) timers.current.push(window.setTimeout(() => node.removeAttribute(mark), clearMs));
    }, 400));
    land(LAND_TRIES);
  }, [ready, go, id, mark, clearMs]);
}
