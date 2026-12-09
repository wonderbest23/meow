"use client";

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { translator } from "./index";
import { DEFAULT_LOCALE, isLocale, LOCALE_COOKIE, type Locale } from "./locales";

/*
 * 화면 부품의 언어.
 *   서버가 정한 언어가 있으면(LocaleProvider — 서버 부품이 requestLocale 로 정해 넘긴다) 그것을 쓴다.
 *   없으면 손님이 고른 언어(쿠키)만 본다 — 쿠키는 스위치 + 운영자일 때만 /api/locale 이 쓰므로, 스위치가 꺼진 손님은 언제나 한국어.
 *   첫 그리기는 한국어(서버 그림과 같게)로 하고 그다음에 쿠키를 읽는다.
 */
const LocaleContext = createContext<Locale | null>(null);

export function LocaleProvider({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <LocaleContext.Provider value={locale}>{children}</LocaleContext.Provider>;
}

export function readLocaleCookie(cookie: string): Locale | null {
  for (const part of cookie.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === LOCALE_COOKIE) { const value = decodeURIComponent(rest.join("=")); return isLocale(value) ? value : null; }
  }
  return null;
}

export function useLocale(): Locale {
  const given = useContext(LocaleContext);
  const [chosen, setChosen] = useState<Locale>(DEFAULT_LOCALE);
  useEffect(() => { if (!given) setChosen(readLocaleCookie(document.cookie) ?? DEFAULT_LOCALE); }, [given]);
  return given ?? chosen;
}

/**
 * 언어에 묶은 t — 언어가 같으면 같은 함수(그리기마다 새 함수면 useCallback · useEffect 의 의존에 넣은 부품이 그릴 때마다 다시 돌았다.
 * 2026-12-09 관리자 신청 목록이 불러오기를 끝없이 되풀이했다 — 규칙 시험 scripts/rule-stable-translator.test.ts)
 */
export function useT() {
  const locale = useLocale();
  return useMemo(() => translator(locale), [locale]);
}
