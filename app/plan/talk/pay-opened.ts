"use client";

import { useCallback, useEffect, useState } from "react";

/*
 * 결제 카드 등록 카드에서 [카드 정보 입력]을 눌러 결제 화면을 연 카드 번호 — 이 기기에만 적는다(카드가 '답한 알약'이 되게, lib/talk/cards-rest.ts restStates).
 * 카드 번호 · 결제 정보는 여기 없다. 저장 칸이 없거나 망가졌으면 빈 목록.
 */
const KEY = "oneulstart:talk:pay-opened:v1";
const read = (): string[] => { try { const rows = JSON.parse(window.localStorage.getItem(KEY) ?? "[]"); return Array.isArray(rows) ? rows.filter((row): row is string => typeof row === "string").slice(-50) : []; } catch { return []; } };

export function usePayOpened() {
  const [ids, setIds] = useState<ReadonlySet<string>>(() => new Set());
  useEffect(() => { setIds(new Set(read())); }, []);
  const add = useCallback((id: string) => {
    const next = [...new Set([...read(), id])].slice(-50);
    try { window.localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* 저장 칸이 꽉 찼으면 이번 화면에만 */ }
    setIds(new Set(next));
  }, []);
  return { ids, add };
}
