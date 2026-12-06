import { DEFAULT_LOCALE, isLocale, type Locale } from "./locales";
import { en } from "./messages/en";
import { ja } from "./messages/ja";
import { ko, type Catalog, type MessageKey } from "./messages/ko";
import { vi } from "./messages/vi";
import { zh } from "./messages/zh";

/*
 * 번역 한 곳 — t(locale, 열쇠, 채울 값). 서버 부품 · 화면 부품 · 시험이 같이 쓴다(순수 모듈, next 를 가져오지 않는다).
 *   열쇠      lib/i18n/messages/ko.ts 의 열쇠만(타입). 다른 언어 표는 같은 열쇠를 빠짐없이 가진다(Catalog 타입)
 *   채울 값   {이름} 자리에 넣는다. 없는 이름은 그대로 둔다(빈칸으로 지우지 않는다 — 빠진 값을 화면에서 바로 보이게)
 *   언어      모르는 값이면 한국어
 * 화면에 한국어를 직접 적지 않는다: 새 문구는 ko.ts 에 열쇠로 넣고 t() 로 읽는다(규칙 시험 scripts/i18n-foundation.test.ts 의 줄어들기만 하는 수).
 */
export { LOCALES, DEFAULT_LOCALE, LOCALE_NAMES, LOCALE_TAGS, LOCALE_COOKIE, isLocale, resolveLocale, type Locale } from "./locales";
export type { MessageKey } from "./messages/ko";

export const CATALOGS: Record<Locale, Catalog> = { ko, en, ja, zh, vi };

export type MessageVars = Record<string, string | number>;

export function t(locale: Locale | string | null | undefined, key: MessageKey, vars?: MessageVars): string {
  const catalog = CATALOGS[isLocale(locale) ? locale : DEFAULT_LOCALE];
  const text = catalog[key] ?? ko[key];
  return vars ? text.replace(/\{(\w+)\}/g, (whole, name: string) => (name in vars ? String(vars[name]) : whole)) : text;
}

/** 언어 하나에 묶은 t — 부품 안에서 const tr = translator(locale); tr("my.title") */
export const translator = (locale: Locale | string | null | undefined) => (key: MessageKey, vars?: MessageVars) => t(locale, key, vars);

/** 표에 그 열쇠가 있는가 — 줄 id 로 열쇠를 만들 때(없으면 원래 글을 쓴다) */
export const hasMessage = (key: string): key is MessageKey => Object.prototype.hasOwnProperty.call(ko, key);
