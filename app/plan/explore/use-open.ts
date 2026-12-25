"use client";

import { useCallback, useEffect, useState } from "react";
import { OPEN_API, OPEN_DRAFT_KEY, OPEN_FROM_KEY, OPEN_HIDDEN_KEY, OPEN_HIDDEN_MAX, openDraft, readFrom, readHidden, type OpenBusinessView, type OpenFrom } from "../../../lib/open/open-config";

/*
 * 사람들 사업 화면이 함께 쓰는 것 — 이 기기에서 숨긴 글 · 어디서 가져왔나 · 대화에 넣을 초안 · 서버에 쓰기.
 * 숨긴 것 · 가져온 곳은 이 기기에만 남는다(서버로 가지 않는다 — 가져온 곳은 사업을 올릴 때만 함께 보낸다).
 */
const tryKeep = (write: () => void) => { try { write(); } catch { /* 저장 칸이 막힌 브라우저 */ } };

export function useOpenHidden(): { hidden: ReadonlySet<string>; hide(kind: "b" | "s", id: string): void; show(kind: "b" | "s", id: string): void } {
  const [hidden, setHidden] = useState<ReadonlySet<string>>(new Set());
  const load = () => { try { return readHidden(window.localStorage.getItem(OPEN_HIDDEN_KEY)); } catch { return []; } };
  useEffect(() => { setHidden(new Set(load())); }, []);
  const put = useCallback((change: (list: string[]) => string[]) => { const next = change(load()).slice(-OPEN_HIDDEN_MAX); tryKeep(() => window.localStorage.setItem(OPEN_HIDDEN_KEY, JSON.stringify(next))); setHidden(new Set(next)); }, []);
  const hide = useCallback((kind: "b" | "s", id: string) => put((list) => [...list.filter((item) => item !== `${kind}:${id}`), `${kind}:${id}`]), [put]);
  const show = useCallback((kind: "b" | "s", id: string) => put((list) => list.filter((item) => item !== `${kind}:${id}`)), [put]);
  return { hidden, hide, show };
}

/** [가져와서 고치기]를 누를 때 — 어디서 가져왔는지 남긴다(올리기 화면이 읽는다) */
export const keepFrom = (from: OpenFrom | null) => tryKeep(() => { if (from) window.localStorage.setItem(OPEN_FROM_KEY, JSON.stringify(from)); else window.localStorage.removeItem(OPEN_FROM_KEY); });
export const loadFrom = (): OpenFrom | null => { try { return readFrom(window.localStorage.getItem(OPEN_FROM_KEY)); } catch { return null; } };
/** 사람들 사업을 가져갈 때 — 대화 입력창에 넣을 초안까지(보내지는 않는다) */
export function takeOpen(business: OpenBusinessView) { keepFrom({ id: business.id, name: business.name }); tryKeep(() => window.sessionStorage.setItem(OPEN_DRAFT_KEY, openDraft(business))); }

export type OpenSent = { ok: true; id: string } | { ok: false; code: string | null };
export async function sendOpen(body: Record<string, unknown>): Promise<OpenSent> {
  try {
    const response = await fetch(OPEN_API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
    const data = await response.json().catch(() => null) as { id?: string; error?: { code?: string } } | null;
    return response.ok && data?.id ? { ok: true, id: data.id } : { ok: false, code: data?.error?.code ?? null };
  } catch { return { ok: false, code: null }; }
}
export async function shareAddress(title: string, text: string, url: string): Promise<"shared" | "copied" | "stopped" | "failed"> {
  try {
    if (typeof navigator.share === "function") { await navigator.share({ title, text, url }); return "shared"; }
    await navigator.clipboard.writeText(url); return "copied";
  } catch (error) { return (error as Error)?.name === "AbortError" ? "stopped" : "failed"; }
}
