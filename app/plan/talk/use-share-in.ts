"use client";

import { useEffect, useRef } from "react";
import { onSharedIn, takeSharedIn } from "../../../lib/native-device";
import { planSharedIn } from "../../../lib/talk/share-in";

/*
 * 다른 앱에서 공유 받은 것을 대화 입력칸으로 — 규칙은 lib/talk/share-in.ts 한 곳(표 · 숫자), 사진 · 파일을 읽는 것은 기존 첨부 길(onFiles → readPicked).
 * 꺼내는 때: 대화 화면이 준비됐을 때 · 앱이 다시 앞으로 왔을 때(화면이 보이게 됨) · 앱이 '받았어요' 신호(shareIn)를 줄 때.
 * 글 · 링크는 입력칸 초안(지금 글 뒤에 이음), 사진 · 파일은 첨부 줄, 받지 못한 까닭은 입력창 위 띠 한 줄. 보내지 않는다 — 보내는 것은 손님.
 * 웹 · 부품 없는 옛 앱은 꺼낼 것이 없어 아무 일 없음. 대화 화면은 로그인 뒤에만 그려진다 — 로그인 전에 받은 것은 기기에 남아 있다가 여기서 꺼내진다(한 시간 안)
 */
export type ShareInHands = {
  ready: boolean;
  /** 첨부 줄이 열린 계정인가 — [+] 상자와 같은 문(ATTACH_READY && extras) */
  attachOpen: boolean;
  draft(): string;
  tray(): number;
  onDraft(text: string): void;
  onFiles(files: File[], lead: string): void;
  onLine(line: string): void;
};

export function useShareIn(hands: ShareInHands) {
  const latest = useRef(hands);
  useEffect(() => { latest.current = hands; });
  useEffect(() => {
    if (!hands.ready) return;
    let alive = true, taking = false, off: (() => void) | null = null;
    const take = async () => {
      if (taking) return;
      taking = true;
      try {
        const got = await takeSharedIn();
        if (!alive || !got) return;
        const now = latest.current;
        const plan = planSharedIn(got, { now: Date.now(), attachOpen: now.attachOpen, draft: now.draft(), tray: now.tray() });
        if (plan.dropped) return;
        if (plan.draft !== null) now.onDraft(plan.draft);
        const lead = plan.lines.join(" ");
        if (plan.files.length) now.onFiles(plan.files, lead);
        else if (lead) now.onLine(lead);
      } finally { taking = false; }
    };
    void take();
    const shown = () => { if (document.visibilityState === "visible") void take(); };
    document.addEventListener("visibilitychange", shown);
    void onSharedIn(() => { void take(); }).then((remove) => { if (alive) off = remove; else remove(); });
    return () => { alive = false; document.removeEventListener("visibilitychange", shown); off?.(); };
  }, [hands.ready]);
}
