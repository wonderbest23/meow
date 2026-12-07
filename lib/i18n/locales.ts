/*
 * 화면 언어 다섯 개(2026-12-05 사장님 승인) — 한국어(기본) · 영어 · 일본어 · 중국어(간체) · 베트남어. 순수 모듈(서버 · 화면 · 시험이 같이 쓴다).
 *   고르는 순서   ① 손님이 고른 언어(쿠키 oneul_locale — /api/locale 만 쓴다) → ② 브라우저 언어(Accept-Language) → ③ 한국어
 *   스위치        I18N_ENABLED=1 + 운영자 계정일 때만 ①② 를 본다. 꺼져 있으면 누구에게나 한국어 — 지금 화면과 글자까지 같다.
 *   중국어        간체만. 번체(zh-TW · zh-HK · zh-Hant)는 간체로 바꾸지 않고 다음 후보로 넘어간다.
 * 규칙 시험: scripts/i18n-foundation.test.ts
 */
export const LOCALES = ["ko", "en", "ja", "zh", "vi"] as const;
export type Locale = (typeof LOCALES)[number];
export const DEFAULT_LOCALE: Locale = "ko";
/** 손님이 고른 언어(없으면 자동). 화면 스크립트도 읽는다(httpOnly 아님) — 값은 다섯 언어 이름뿐 */
export const LOCALE_COOKIE = "oneul_locale";
export const I18N_ENV = "I18N_ENABLED";

/** 언어 고르기 칸에 보이는 이름 — 그 언어 자신의 말로(어느 언어 화면에서도 자기 언어를 찾을 수 있게) */
export const LOCALE_NAMES: Record<Locale, string> = { ko: "한국어", en: "English", ja: "日本語", zh: "简体中文", vi: "Tiếng Việt" };
/** <html lang> · Intl 에 넘기는 이름 */
export const LOCALE_TAGS: Record<Locale, string> = { ko: "ko-KR", en: "en", ja: "ja-JP", zh: "zh-Hans", vi: "vi-VN" };

export const isLocale = (value: unknown): value is Locale => typeof value === "string" && (LOCALES as readonly string[]).includes(value);

/** 스위치 — 운영자 + I18N_ENABLED=1 일 때만(손님에게 여는 것은 다음 단계) */
export const i18nEnabled = (who: { operator: boolean }, env: Record<string, string | undefined> = process.env) => who.operator && env[I18N_ENV]?.trim() === "1";

/** 언어 이름 하나 → 다섯 언어 중 하나(모르면 null). zh 는 간체만 */
export function localeOfTag(tag: string): Locale | null {
  const parts = tag.trim().toLowerCase().replace(/_/g, "-").split("-").filter(Boolean);
  const base = parts[0];
  if (!base) return null;
  if (base === "zh") return parts.some((part) => part === "hant" || part === "tw" || part === "hk" || part === "mo") ? null : "zh";
  return isLocale(base) ? base : null;
}

/** Accept-Language → 우리 언어(가중치 q 순, 같으면 적힌 순). 맞는 것이 없으면 null */
export function localeFromAcceptLanguage(header: string | null | undefined): Locale | null {
  if (!header) return null;
  const ranked = header.split(",").map((item, index) => {
    const [tag = "", ...params] = item.split(";");
    const q = params.map((param) => param.trim()).find((param) => param.startsWith("q="));
    const weight = q ? Number(q.slice(2)) : 1;
    return { tag: tag.trim(), weight: Number.isFinite(weight) ? weight : 0, index };
  }).filter((item) => item.tag && item.tag !== "*" && item.weight > 0).sort((a, b) => b.weight - a.weight || a.index - b.index);
  for (const item of ranked) { const locale = localeOfTag(item.tag); if (locale) return locale; }
  return null;
}

/**
 * 언어 고르기 저장 규칙(/api/locale 이 부른다) — 로그인 · 스위치 + 운영자 · 다섯 언어 또는 auto 만.
 *   auto  고른 언어를 지운다(다시 브라우저 언어 → 한국어)
 *   스위치가 꺼졌거나 운영자가 아니면 403 + 남아 있던 쿠키도 지운다(스위치를 끈 뒤 남은 고른 언어가 화면 부품에 남지 않게)
 */
export type LocaleChoice = { status: number; body: { locale: Locale | "auto" } | { error: { code: string } }; cookie: { set: Locale } | "clear" | null };
export function chooseLocale(input: { signedIn: boolean; enabled: boolean; value: unknown }): LocaleChoice {
  if (!input.signedIn) return { status: 401, body: { error: { code: "ACCOUNT_LOGIN_REQUIRED" } }, cookie: null };
  if (!input.enabled) return { status: 403, body: { error: { code: "I18N_DISABLED" } }, cookie: "clear" };
  if (input.value === "auto") return { status: 200, body: { locale: "auto" }, cookie: "clear" };
  if (!isLocale(input.value)) return { status: 400, body: { error: { code: "LOCALE_INVALID" } }, cookie: null };
  return { status: 200, body: { locale: input.value }, cookie: { set: input.value } };
}

/** 고르는 순서 한 곳 — 고른 언어 → Accept-Language → 한국어 */
export function resolveLocale(input: { setting?: string | null; acceptLanguage?: string | null }): Locale {
  if (isLocale(input.setting)) return input.setting;
  return localeFromAcceptLanguage(input.acceptLanguage) ?? DEFAULT_LOCALE;
}
