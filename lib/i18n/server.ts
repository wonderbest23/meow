import { cookies, headers } from "next/headers";
import { DEFAULT_LOCALE, i18nEnabled, LOCALE_COOKIE, resolveLocale, type Locale } from "./locales";

/*
 * 서버 부품에서 이 요청의 언어 — 스위치(I18N_ENABLED=1) + 운영자일 때만 고른 언어 → Accept-Language → 한국어. 그 밖에는 언제나 한국어.
 * 손님이 고른 언어(쿠키)는 /api/locale 만 쓴다. 규칙 시험: scripts/i18n-foundation.test.ts
 */
export async function requestLocale(who: { operator: boolean }): Promise<{ locale: Locale; enabled: boolean; setting: string | null }> {
  const enabled = i18nEnabled(who);
  const setting = (await cookies()).get(LOCALE_COOKIE)?.value ?? null;
  if (!enabled) return { locale: DEFAULT_LOCALE, enabled, setting };
  return { locale: resolveLocale({ setting, acceptLanguage: (await headers()).get("accept-language") }), enabled, setting };
}
