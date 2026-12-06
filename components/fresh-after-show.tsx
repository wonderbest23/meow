"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { tabNeedsFresh } from "../lib/talk/tab-fresh";

/**
 * 미리 받은 탭 화면이 오래됐으면 보인 뒤 조용히 새로 받는다 — 지금 화면은 그대로 둔 채 서버 값만 바뀐다(router.refresh 는 들어가는 동안 모양을 다시 띄우지 않는다).
 * 서버가 그린 때(servedAt)는 page.tsx 가 넘긴다. 판단은 lib/talk/tab-fresh.ts 한 곳. 그리는 것은 없다.
 * 한 번 보일 때 한 번만 — 기기 시계가 틀려 새로 받은 화면도 '오래됐다'로 보일 때 되풀이하지 않게.
 */
export function FreshAfterShow({ servedAt }: { servedAt: number }) {
  const router = useRouter();
  const done = useRef(false);
  useEffect(() => {
    if (done.current) return;
    done.current = true;
    if (tabNeedsFresh(servedAt, Date.now())) router.refresh();
  }, [servedAt, router]);
  return null;
}
