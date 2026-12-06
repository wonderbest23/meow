"use client";

import { useEffect, useState } from "react";

/*
 * 키보드가 떠 있나 — 글 입력칸(TEXTAREA · INPUT · 글 편집 칸)에 커서가 있는 동안을 떠 있는 것으로 본다(휴대폰 키보드는 그때 뜬다).
 * 쓰는 곳: Talk.tsx — 알림 허용 질문이 키보드 위로 덮지 않게(lib/push/ask-moment.ts, scripts/push-ask-moment.test.ts)
 */
const typingIn = (target: EventTarget | null) => target instanceof HTMLElement && (target.tagName === "TEXTAREA" || (target.tagName === "INPUT" && !/^(button|checkbox|radio|submit|reset|range|color|file|image|hidden)$/i.test((target as HTMLInputElement).type)) || target.isContentEditable);

export function useTyping(): boolean {
  const [typing, setTyping] = useState(false);
  useEffect(() => {
    const on = (event: FocusEvent) => { if (typingIn(event.target)) setTyping(true); };
    const off = (event: FocusEvent) => { if (!typingIn(event.relatedTarget)) setTyping(false); };
    document.addEventListener("focusin", on);
    document.addEventListener("focusout", off);
    setTyping(typingIn(document.activeElement));
    return () => { document.removeEventListener("focusin", on); document.removeEventListener("focusout", off); };
  }, []);
  return typing;
}
