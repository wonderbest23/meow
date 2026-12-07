"use client";

import { useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import type { TalkReturn } from "../lib/connect/talk-return";

/*
 * 대화 카드에서 연 화면이 그 대화로 돌아가는 한 길(lib/connect/talk-return.ts) — 뒤로(←) · 팝업 닫기 · 일이 끝남이 모두 이것을 부른다.
 * 카드를 눌러 들어왔으면(이 기기 세션에 남긴 표시가 이 화면 주소와 맞으면) 기록을 한 칸 되돌려 그 대화로 — 대화 기록이 두 번 쌓이지 않는다.
 * 표시가 없으면(주소로 바로 들어옴 · 새로 고침 뒤) 그 대화 주소로 바꿔 간다. 한 화면에서 한 번만 간다.
 * 표시에는 화면 주소(경로)와 시각만 있다 — 부탁 내용 · 비밀은 없다.
 */
const KEY = "oneulstart:talk-return:v1";
const FRESH_MS = 30 * 60 * 1000;

/** 대화 카드의 링크를 누른 순간 — 어느 화면으로 갔는지 이 기기 세션에만 적는다 */
export function markTalkLeave(href: string) {
  try { window.sessionStorage.setItem(KEY, JSON.stringify({ path: href.split("?")[0], at: Date.now() })); } catch { /* 저장 칸이 없으면 주소로 돌아간다 */ }
}

function cameByCard(): boolean {
  try {
    const raw = window.sessionStorage.getItem(KEY);
    window.sessionStorage.removeItem(KEY);
    const mark = raw ? JSON.parse(raw) as { path?: unknown; at?: unknown } : null;
    return Boolean(mark && mark.path === window.location.pathname && typeof mark.at === "number" && Date.now() - mark.at < FRESH_MS && window.history.length > 1);
  } catch { return false; }
}

/** 돌아가기 — 표시가 없으면(설정에서 들어옴) 아무것도 하지 않고 false */
export function useTalkReturn(ret: TalkReturn | null): () => boolean {
  const router = useRouter();
  const gone = useRef(false);
  return useCallback(() => {
    if (!ret) return false;
    if (gone.current) return true;
    gone.current = true;
    if (cameByCard()) router.back(); else router.replace(ret.href);
    return true;
  }, [ret, router]);
}
