"use client";

import { useEffect, useState } from "react";
import { readTalkEntry, TALK_ENTRY_CLOSED, TALK_STATUS_PATH, type TalkEntry } from "../../lib/talk/entry";
import type { Account } from "./use-account";

/*
 * 대화 입구를 보일지(lib/talk/entry.ts) — 왼쪽 메뉴 · 메뉴 서랍 · 프로필 시트 · 첫 화면이 같이 쓴다.
 * 로그인한 계정만 묻는다(로그인 전에는 묻지 않고 닫힘). 같은 계정이면 한 번 물은 답을 나눠 쓴다 — 메뉴가 여러 곳에 있어도 요청은 하나.
 * 모르는 동안(null)과 묻지 못했을 때는 아무것도 그리지 않는다(손님 화면은 전과 같다).
 */
let asked: { key: string; promise: Promise<TalkEntry> } | null = null;
let last: { key: string; entry: TalkEntry } | null = null;

function loadTalkEntry(key: string): Promise<TalkEntry> {
  if (asked?.key === key) return asked.promise;
  const promise = fetch(TALK_STATUS_PATH, { cache: "no-store", credentials: "same-origin" })
    .then(response => (response.ok ? response.json() : null))
    .then(readTalkEntry)
    .catch(() => TALK_ENTRY_CLOSED);
  asked = { key, promise };
  return promise;
}

/** 로그인 상태(useAccount)를 받아 대화 입구 상태를 돌려준다 — 확인하기 전이면 null */
export function useTalkEntry(account: Account | null): TalkEntry | null {
  const key = account === null ? null : account.authenticated ? `u:${account.email ?? ""}` : "";
  const [entry, setEntry] = useState<TalkEntry | null>(() => (key && last?.key === key ? last.entry : null));
  useEffect(() => {
    if (key === null) return;
    if (key === "") { setEntry(TALK_ENTRY_CLOSED); return; }
    let alive = true;
    void loadTalkEntry(key).then(value => { last = { key, entry: value }; if (alive) setEntry(value); });
    return () => { alive = false; };
  }, [key]);
  return entry;
}
