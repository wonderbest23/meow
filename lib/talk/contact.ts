import table from "../../data/talk/contact-methods.json";
import { formatKoreanPhone, mailtoHref, normalizeMobilePhone, phoneDigits, telHref } from "../contact-links";
import { checkPhoneNumber } from "../phone/number";

/*
 * 연락 방법 고르기 — 표(data/talk/contact-methods.json)를 읽는 코드 한 곳(2026-12-12 사장님: '전화 / 문자 혹은 인스타DM,메일보내기등 선택지가있을경우에 … 문자는 본인핸드폰으로 보내고').
 *   값 확인   verifyContacts — 꼴(CONTACT_NEEDS)이 맞고, 손님이 대화에서 말했거나 이번 차례 검색 결과에 나온 값만. 지어낸 값의 방법은 없다
 *   방법     contactMethods — 표 순서대로, 값이 있는 방법만. 전화번호가 휴대폰(01X)이면 문자도(유선 · 대표 번호에는 문자 없음)
 *   링크     contactHref — 손님 기기의 앱을 여는 링크(전화 · 문자 · 메일 앱, 인스타 대화 화면). 서버는 아무것도 보내지 않는다 — 손님이 그 앱에서 직접 [보내기]
 *            문자 본문은 기기마다 붙이는 꼴이 다르다: iOS `sms:번호&body=` · 안드로이드 `sms:번호?body=` · 모르면 둘 다 읽는 `sms:번호?&body=`(lib/contact-links.ts 와 같은 꼴)
 * 새 방법은 표에 한 줄 + 아래 두 표(CONTACT_NEEDS · CONTACT_OPENERS)에 맞는 꼴 · 여는 방식이 없을 때만 한 줄. 규칙 시험: scripts/rule-contact-methods.test.ts
 */
export type ContactMethodRow = (typeof table.methods)[number] & { agent?: string };
export type ContactMethodId = "call" | "sms" | "instagram" | "email";
export const CONTACT_METHODS: readonly ContactMethodRow[] = table.methods;
export const CONTACT_TEXT = table.text;
export const contactRow = (id: string): ContactMethodRow | undefined => CONTACT_METHODS.find((row) => row.id === id);
export const isContactMethodId = (id: unknown): id is ContactMethodId => typeof id === "string" && CONTACT_METHODS.some((row) => row.id === id);

/** 카드 · 기록에 남는 방법 하나 — value 는 보이는 값(번호 010-1234-5678 · 계정 이름 · 메일 주소) */
export type ContactMethod = { id: ContactMethodId; value: string };
export type ContactPlatform = "ios" | "android" | null;

const ACCOUNT = /^[a-z0-9._]{1,30}$/;
const MAIL = /^[^\s@?&#<>"'(),;:]+@[^\s@?&#<>"'(),;:]+\.[a-z]{2,}$/i;
/** 인스타그램 계정 — '@이름' · 'instagram.com/이름' · 이름. 점으로 시작 · 끝나거나 점 둘이 붙은 이름은 아니다 */
function account(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim().replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/^@/, "").replace(/\/+$/, "").toLowerCase();
  return ACCOUNT.test(text) && !/^\.|\.$|\.\./.test(text) ? text : null;
}
/** 걸 수 있는 한국 번호(긴급 · 짧은 특수 · 060 · 해외는 아니다 — lib/phone/number.ts 와 같은 거름) */
function dialable(raw: unknown): string | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const digits = phoneDigits(raw);
  const check = checkPhoneNumber(raw, [digits]);
  return check.ok ? check.digits : null;
}

/** 값 꼴(표의 needs) — 꼴이 맞으면 보이는 값, 아니면 null. 표의 needs 하나에 한 줄 */
export const CONTACT_NEEDS: Readonly<Record<string, (raw: unknown) => string | null>> = {
  phone: (raw) => { const digits = dialable(raw); return digits ? formatKoreanPhone(digits) : null; },
  mobile: (raw) => { const digits = dialable(raw); return digits && normalizeMobilePhone(digits) ? formatKoreanPhone(digits) : null; },
  instagram: account,
  email: (raw) => (typeof raw === "string" && MAIL.test(raw.trim()) ? raw.trim().toLowerCase() : null),
};

/** 기기마다 다른 문자 본문 꼴 — 본문은 encodeURIComponent(& ? # 빈칸 · 줄바꿈이 링크를 깨지 않는다) */
export function smsLink(digits: string, body: string, platform: ContactPlatform): string {
  if (!body) return `sms:${digits}`;
  const join = platform === "ios" ? "&body=" : platform === "android" ? "?body=" : "?&body=";
  return `sms:${digits}${join}${encodeURIComponent(body)}`;
}
type Text = { message: string; subject: string };
/** 여는 방식(표의 opens) — 손님 기기의 앱을 여는 링크. 표의 opens 하나에 한 줄 */
export const CONTACT_OPENERS: Readonly<Record<string, (value: string, text: Text, platform: ContactPlatform) => string | null>> = {
  tel: (value) => telHref(value),
  sms: (value, text, platform) => { const digits = normalizeMobilePhone(value); return digits ? smsLink(digits, text.message, platform) : null; },
  instagram: (value) => { const name = account(value); return name ? `https://ig.me/m/${name}` : null; },
  mailto: (value, text) => mailtoHref(value, text.subject, text.message),
};

/** 이 방법을 누르면 여는 링크 — 표에 없는 방법 · 꼴이 틀린 값이면 null */
export function contactHref(method: ContactMethod, text: Text, platform: ContactPlatform): string | null {
  const row = contactRow(method.id);
  return row ? CONTACT_OPENERS[row.opens]?.(method.value, text, platform) ?? null : null;
}

/** 확인된 연락 값 — 꼴이 맞고 본 글(손님 말 · 이번 차례 검색 결과)에 나온 것만. phone.said = 손님이 대화에서 직접 말한 번호(AI 대신 걸기는 이때만 — lib/phone/number.ts) */
export type ContactValues = { phone?: { value: string; said: boolean }; instagram?: string; email?: string };
const onlyDigits = (text: string) => text.replace(/\D/g, "");
function seenNumber(digits: string, seen: readonly string[]): boolean {
  return seen.some((line) => { const all = onlyDigits(String(line ?? "")); return all.includes(digits) || all.includes(`82${digits.slice(1)}`); });
}
export function verifyContacts(input: { phone?: unknown; instagram?: unknown; email?: unknown }, seen: readonly string[], said: readonly string[] = seen): ContactValues {
  const out: ContactValues = {};
  const phone = CONTACT_NEEDS.phone!(input.phone);
  if (phone && seenNumber(onlyDigits(phone), seen)) out.phone = { value: phone, said: checkPhoneNumber(input.phone, said).ok };
  const lower = seen.map((line) => String(line ?? "").toLowerCase());
  const insta = CONTACT_NEEDS.instagram!(input.instagram);
  // 계정 이름은 글 안의 한 낱말로 나와야 한다('hanbit' 이 'hanbit_print' 안에 있다고 확인된 것이 아니다)
  if (insta && lower.some((line) => new RegExp(`(^|[^a-z0-9._])${insta.replace(/\./g, "\\.")}($|[^a-z0-9_])`).test(line))) out.instagram = insta;
  const mail = CONTACT_NEEDS.email!(input.email);
  if (mail && lower.some((line) => line.includes(mail))) out.email = mail;
  return out;
}

/** 보일 방법 — 표 순서대로, 그 방법의 값 꼴(needs)에 맞는 확인된 값이 있을 때만 */
export function contactMethods(values: ContactValues): ContactMethod[] {
  const source: Record<string, string | undefined> = { phone: values.phone?.value, mobile: values.phone?.value, instagram: values.instagram, email: values.email };
  return CONTACT_METHODS.flatMap((row): ContactMethod[] => {
    const value = CONTACT_NEEDS[row.needs]?.(source[row.needs]) ?? null;
    return value && isContactMethodId(row.id) ? [{ id: row.id, value }] : [];
  });
}

/** 지금 기기 — 앱 안이면 그 앱의 기기, 웹이면 브라우저 이름으로. 서버 그림에서는 null(둘 다 읽는 꼴) */
export function devicePlatform(): ContactPlatform {
  if (typeof navigator === "undefined") return null;
  const agent = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/i.test(agent) || (/Macintosh/i.test(agent) && (navigator.maxTouchPoints ?? 0) > 1)) return "ios";
  return /Android/i.test(agent) ? "android" : null;
}
