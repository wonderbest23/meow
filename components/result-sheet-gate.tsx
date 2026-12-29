"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore, type ReactNode } from "react";
import { goesOutsideSheet, openOutsideSheet, resultSheetHost } from "../lib/talk/result-sheet";

const never = () => () => {};

/** 지금 결과물 시트 안인가(서버 · 첫 그리기는 아니라고 본다) */
export const useInResultSheet = () => useSyncExternalStore(never, () => resultSheetHost() !== null, () => false);

/** 결과물 시트 안에서 시트를 떠나야 하는 화면(결제 · 대화 틀)은 그리지 않고 시트를 연 창에서 연다 — 표와 까닭은 lib/talk/result-sheet.ts. 시트 밖에서는 아무것도 하지 않는다 */
export function ResultSheetGate({ children }: { children: ReactNode }) {
  const path = usePathname() ?? "";
  const inSheet = useInResultSheet();
  const leaving = inSheet && goesOutsideSheet(`${path}${window.location.search}`);
  useEffect(() => { if (leaving) openOutsideSheet(window.location.href); }, [leaving]);
  return leaving ? null : children;
}
