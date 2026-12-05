import { COUNTRIES, type Currency, type CurrencyCode } from "./countries";

/*
 * 나라 통화로 금액을 쓰고 읽는다 — 계산은 코드가 하고, 글에는 이 함수가 만든 금액만 나간다.
 * 원(KRW)은 예전 계획서와 같은 모양('12,500원')이다.
 */
const BY_CODE = Object.fromEntries(Object.values(COUNTRIES).map(row => [row.currency.code, row.currency])) as Record<CurrencyCode, Currency>;
export const currencyOf = (code: CurrencyCode): Currency => BY_CODE[code];

export function formatMoney(amount: number, code: CurrencyCode): string {
  const currency = currencyOf(code);
  if (code === "KRW") return `${Math.round(amount).toLocaleString("ko-KR")}원`;
  const factor = currency.decimals ? 100 : 1;
  const rounded = Math.round(Math.abs(amount) * factor) / factor;
  const digits = rounded.toLocaleString(currency.locale, { minimumFractionDigits: currency.decimals, maximumFractionDigits: currency.decimals });
  const sign = amount < 0 && rounded !== 0 ? "-" : "";
  return currency.position === "prefix" ? `${sign}${currency.symbol}${digits}` : `${sign}${digits} ${currency.symbol}`;
}

/** 다른 나라 통화 표시(이 통화가 아닌 것) — 금액 글이 다른 통화를 말하면 읽지 않는다 */
function otherCurrencyWords(code: CurrencyCode): string[] {
  const mine = new Set(currencyOf(code).words.map(word => word.toLowerCase()));
  return Object.values(BY_CODE).filter(currency => currency.code !== code).flatMap(currency => currency.words).filter(word => !mine.has(word.toLowerCase()) && ![...mine].some(own => own.includes(word.toLowerCase())));
}

/**
 * 손님이 적은 금액을 이 통화로 읽는다. '5달러' · '$4.50' · '5만 동' · '3천 파운드' · '12,000' 모두.
 * 대화 칸이 숫자 뒤에 붙이는 '원' 글자(질문 단위)는 단위 없는 숫자로 본다 — 나라 사업에서는 칸의 숫자를 그 나라 통화로 받는다.
 * 다른 나라 통화 표시가 있으면(엔 사업에 '달러') 읽지 않는다. 범위('5~7달러')는 적은 쪽.
 */
export function parseLocalAmount(text: string | null | undefined, code: CurrencyCode): number | undefined {
  let s = (text ?? "").trim();
  if (!s) return undefined;
  const lower = s.toLowerCase();
  const currency = currencyOf(code);
  if (code !== "KRW" && otherCurrencyWords(code).some(word => word !== "원" && lower.includes(word.toLowerCase()))) return undefined;
  for (const word of [...currency.words].sort((a, b) => b.length - a.length)) s = s.split(word).join(" ");
  s = s.replace(/^(약|대략|about)\s*/i, "").replace(/\s*(정도|쯤|가량|내외)$/, "").replace(/원$/, "").trim();
  s = s.split(/[~～〜–-]/)[0]!.trim();
  // 동처럼 소수가 없는 통화는 '1.250.000' 의 점을 자리 나눔으로 본다
  if (currency.decimals === 0 && /^\d{1,3}(?:\.\d{3})+$/.test(s.replace(/\s/g, ""))) s = s.replace(/\./g, "");
  const match = s.replace(/[\s,]/g, "").match(/^(\d+(?:\.\d+)?)(억|만|천|k|K)?$/);
  if (!match) return undefined;
  const unit = match[2] === "억" ? 1e8 : match[2] === "만" ? 1e4 : match[2] === "천" || match[2] === "k" || match[2] === "K" ? 1e3 : 1;
  const value = Number(match[1]) * unit;
  if (!Number.isFinite(value) || value < 0 || value > 1e14) return undefined;
  const factor = currency.decimals ? 100 : 1;
  return Math.round(value * factor) / factor;
}
