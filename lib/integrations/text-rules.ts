import { checkPhoneNumber } from "../phone/number";
import { TEXT_MAX_RECIPIENTS } from "./config";
import type { IntegrationEntry } from "./catalog";

/*
 * 문자 규칙 — 도구(카드를 낼 때)와 보내는 길(누른 때) 양쪽이 같은 함수를 쓴다(설계 6-3).
 *   받는 번호   손님이 이 대화에서 말한 번호만(전화와 같은 checkPhoneNumber) · 휴대폰(010 · 011 · 016~019)만 · 같은 번호는 한 번 · 한 번에 TEXT_MAX_RECIPIENTS 명까지
 *   종류        글 길이(바이트 — 한글 2 · 영문 · 숫자 · 빈칸 · 줄바꿈 1, 솔라피 문서 기준)로 코드가 정한다: 90 이하 SMS · 2,000 이하 LMS · 넘으면 받지 않는다
 *   광고        받지 않는다(정보성만) — '(광고)'로 시작하는 글은 거절. 광고 규칙(사전 동의 · 수신거부 · 표기)을 구조로 지킬 수 있을 때 연다(정보통신망법 제50조)
 *   밤          밤 9시 ~ 아침 8시(한국 시각)에는 보내지 않는다 — 카드를 낼 때와 누를 때 모두 본다
 *   어림 요금   표(catalog)의 단가 × 받는 사람 수 — 늘 '어림', 부가세 표기 그대로
 */
export type TextKind = "SMS" | "LMS" | "ATA";
export const SMS_MAX_BYTES = 90, LMS_MAX_BYTES = 2000;
export const textBytes = (text: string) => [...text].reduce((sum, char) => sum + ((char.codePointAt(0) ?? 0) < 128 ? 1 : 2), 0);
export function textKind(text: string): "SMS" | "LMS" | null {
  const bytes = textBytes(text);
  return bytes === 0 ? null : bytes <= SMS_MAX_BYTES ? "SMS" : bytes <= LMS_MAX_BYTES ? "LMS" : null;
}

export const isAdText = (text: string) => /^\s*[(（[]\s*광\s*고\s*[)）\]]/.test(text);
export const AD_REFUSAL = "advertising texts are not sent - 오늘창업 sends information texts only (예약 확인 · 안내 · 결과 알림). Tell the founder ad texts need prior consent, an opt-out line and the (광고) label, and are not supported yet";
/** 한국 시각의 시(0~23) */
export const kstHour = (now: Date) => (now.getUTCHours() + 9) % 24;
export const quietHours = (now: Date) => { const hour = kstHour(now); return hour >= 21 || hour < 8; };
export const NIGHT_REFUSAL = "texts are not sent between 21:00 and 08:00 Korea time - tell the founder it can be sent after 8 AM";
export const NIGHT_LINE = "밤 9시부터 아침 8시까지는 문자를 보내지 않아요. 아침 8시 뒤에 다시 눌러 주세요.";

export type RecipientCheck = { ok: true; to: string[]; display: string[] } | { ok: false; why: string };
export function checkRecipients(raw: unknown, said: readonly string[]): RecipientCheck {
  const list = (Array.isArray(raw) ? raw : typeof raw === "string" ? [raw] : []).filter((item) => typeof item === "string" && item.trim());
  if (!list.length) return { ok: false, why: "give the mobile numbers to text, as the founder wrote them in this chat" };
  const to: string[] = [], display: string[] = [];
  for (const item of list) {
    const number = checkPhoneNumber(item, said);
    if (!number.ok) return { ok: false, why: number.why };
    if (!/^01[016789]\d{7,8}$/.test(number.digits)) return { ok: false, why: "texts go to mobile numbers (010 …) only" };
    if (!to.includes(number.digits)) { to.push(number.digits); display.push(number.display); }
  }
  if (to.length > TEXT_MAX_RECIPIENTS) return { ok: false, why: `at most ${TEXT_MAX_RECIPIENTS} people per text` };
  return { ok: true, to, display };
}

/** 보이는 번호 모양 — 01012345678 → 010-1234-5678 */
export const showNumber = (digits: string) => digits.replace(/^(01\d)(\d{3,4})(\d{4})$/, "$1-$2-$3").replace(/^(02)(\d{3,4})(\d{4})$/, "$1-$2-$3").replace(/^(0\d{2})(\d{3,4})(\d{4})$/, "$1-$2-$3");

export function textEstimate(entry: IntegrationEntry, kind: TextKind, count: number): { unit: number; total: number; line: string } | null {
  if (!entry.prices) return null;
  const unit = kind === "SMS" ? entry.prices.sms : kind === "LMS" ? entry.prices.lms : entry.prices.alimtalk;
  const total = unit * count;
  return { unit, total, line: `어림 ${total.toLocaleString("ko-KR")}원 (${unit}원 × ${count}명 · 부가세 ${entry.prices.vat})` };
}

/** 알림톡 템플릿 채우기 — 템플릿의 변수 이름 모두에 값이 있어야. 값은 한 줄 · 100자 */
export function fillTemplate(content: string, variables: readonly string[], raw: unknown): { ok: true; text: string; values: Record<string, string> } | { ok: false; why: string } {
  const input = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const values: Record<string, string> = {};
  for (const name of variables) {
    const value = typeof input[name] === "string" ? (input[name] as string).replace(/\s+/g, " ").trim().slice(0, 100) : "";
    if (!value) return { ok: false, why: `fill every template variable: ${variables.join(", ")}` };
    values[name] = value;
  }
  let text = content;
  for (const [name, value] of Object.entries(values)) text = text.split(`#{${name}}`).join(value);
  return { ok: true, text, values };
}
