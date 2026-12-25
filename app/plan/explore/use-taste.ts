"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { TASTE_STORAGE_KEY, emptyTaste, learnTaste, parseTaste, readTaste, tasteIsEmpty, type Taste, type TasteAct } from "../../../lib/explore/taste";
import { STARTUP_PROFILE_STORAGE_KEY, parseStartupProfile, profileIsEmpty, type StartupProfile } from "../../../lib/startup-info/match";

/*
 * 찾아보기 맞춤 — 이 기기에만 두는 두 칸(고른 조건 · 누른 것)을 세 화면이 같이 쓴다. 서버로 보내지 않는다.
 *   순서는 화면에 들어올 때와 조건을 바꿀 때만 다시 정한다(settled) — 누르는 손가락 아래에서 줄이 움직이지 않게. 읽음 표시는 바로(taste)
 * 규칙 시험: scripts/explore-taste.test.ts
 */
/* 기기 저장소 — 칸 둘(lib/client/device-keys.json). 저장이 막힌 브라우저면 이번 화면에서만 */
const loadTaste = (): Taste => { try { return parseTaste(window.localStorage.getItem(TASTE_STORAGE_KEY)); } catch { return emptyTaste(); } };
const saveTaste = (next: Taste | null) => { try { if (next) window.localStorage.setItem(TASTE_STORAGE_KEY, JSON.stringify(next)); else window.localStorage.removeItem(TASTE_STORAGE_KEY); } catch { /* 이번 화면에서만 */ } };
const loadProfile = (): StartupProfile => { try { const raw = window.localStorage.getItem(STARTUP_PROFILE_STORAGE_KEY); return raw ? parseStartupProfile(JSON.parse(raw)) : {}; } catch { return {}; } };
const saveProfile = (next: StartupProfile) => { try { if (profileIsEmpty(next)) window.localStorage.removeItem(STARTUP_PROFILE_STORAGE_KEY); else window.localStorage.setItem(STARTUP_PROFILE_STORAGE_KEY, JSON.stringify(next)); } catch { /* 이번 화면에서만 */ } };

export type TasteBox = {
  /** 이 기기에서 읽었는가 — 그 전에는 원래 순서 */ ready: boolean; profile: StartupProfile; taste: Taste; settled: Taste; now: Date; /** 맞출 것이 하나라도 있는가 */ on: boolean;
  learn(tags: readonly string[], act?: TasteAct): void; read(id: string): void; setProfile(next: StartupProfile): void; clear(): void;
};
/** 상세 화면처럼 배우기만 하는 곳 */
export function learnOnDevice(tags: readonly string[], act: TasteAct) { saveTaste(learnTaste(loadTaste(), tags, act, new Date())); }

export function useTaste(): TasteBox {
  const [ready, setReady] = useState(false);
  const [profile, putProfile] = useState<StartupProfile>({});
  const [taste, setTaste] = useState<Taste>(emptyTaste);
  const [settled, setSettled] = useState<Taste>(emptyTaste);
  const [now] = useState(() => new Date());
  useEffect(() => { const kept = loadTaste(); setTaste(kept); setSettled(kept); putProfile(loadProfile()); setReady(true); }, []);
  // 쓸 때마다 기기의 것을 다시 읽어 더한다 — 다른 창 · 상세 화면에서 배운 것을 덮지 않게
  const change = useCallback((by: (old: Taste) => Taste) => { const next = by(loadTaste()); saveTaste(next); setTaste(next); return next; }, []);
  const learn = useCallback((tags: readonly string[], act: TasteAct = "open") => { change((old) => learnTaste(old, tags, act, new Date())); }, [change]);
  const read = useCallback((id: string) => { change((old) => readTaste(old, id)); }, [change]);
  const setProfile = useCallback((next: StartupProfile) => {
    const clean = parseStartupProfile(next);
    putProfile(clean); saveProfile(clean);
    setSettled(loadTaste());
  }, []);
  const clear = useCallback(() => { saveTaste(null); saveProfile({}); putProfile({}); setTaste(emptyTaste()); setSettled(emptyTaste()); }, []);
  const on = ready && !tasteIsEmpty(settled, profile, now);
  return useMemo(() => ({ ready, profile, taste, settled, now, on, learn, read, setProfile, clear }), [ready, profile, taste, settled, now, on, learn, read, setProfile, clear]);
}
