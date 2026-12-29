"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { goesOutsideSheet, openOutsideSheet } from "../lib/talk/result-sheet";

const never = () => () => {};

/** 여기서 그 주소로 가면 결과물 시트를 떠나는가 — 시트 밖이거나 시트에 남을 주소면 false(서버 · 첫 그리기도 false) */
export const useGoesOutsideSheet = (href: () => string) => useSyncExternalStore(never, () => goesOutsideSheet(href()), () => false);

/** 결과물 시트 안에서 시트를 떠나야 하는 화면(결제 · 대화 틀)은 그리지 않고 시트를 연 창에서 연다 — 표와 까닭은 lib/talk/result-sheet.ts. 시트 밖에서는 아무것도 하지 않는다 */
export function ResultSheetGate({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  const leaving = useGoesOutsideSheet(() => `${path}${window.location.search}`);
  useEffect(() => { if (leaving) openOutsideSheet(window.location.href); }, [leaving]);
  return leaving ? null : children;
}
