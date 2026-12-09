import { detectPii } from "../talk/pii";
import { APPLY_CONSENTS, fieldsFor, isApplyKind, type ApplyConsent, type ApplyField, type ApplyKind } from "./fields";

/*
 * 신청 한 건의 모양 · 검증 · 상태 옮기기 — 순수 함수(화면 · 서버 · 시험이 같이 쓴다). 칸은 lib/apply/fields.ts 표에서만 읽는다.
 *   검증       표의 필수 칸 · 고르는 칸은 표의 값만 · 휴대폰 꼴(01X) · 이메일 꼴 · 시작일(오늘~1년) · 글자 수 · 주민등록번호 / 카드 / 비밀번호 / 계좌 모양은 어느 칸에서도 거절
 *   동의       둘(개인정보 수집 · 이용 / 업체 · 세무사 제공)을 따로 — 하나라도 없으면 저장하지 않는다
 *   상태       new(새 신청) → contacted(연락함) → handed(넘김) → done(끝). 옮기기는 운영자만(관리자 길) — 손님 길에는 상태를 바꾸는 함수가 없다
 * 다음 차례(이번에 만들지 않음): 운영자가 신청에 계약서 PDF 를 붙여 손님에게 서명 링크(lib/sign-link)를 보내는 길 · 결제.
 * 규칙 시험: scripts/apply-request.test.ts
 */
export const APPLY_STATES = ["new", "contacted", "handed", "done"] as const;
export type ApplyState = (typeof APPLY_STATES)[number];
export const isApplyState = (value: unknown): value is ApplyState => (APPLY_STATES as readonly unknown[]).includes(value);
/** 운영자가 옮길 수 있는 다음 상태 */
export const APPLY_NEXT: Record<ApplyState, readonly ApplyState[]> = { new: ["contacted", "done"], contacted: ["handed", "done"], handed: ["done"], done: [] };
export const canMove = (from: ApplyState, to: ApplyState) => APPLY_NEXT[from].includes(to);
export const MEMO_MAX = 1000;

export type ApplyValues = Record<string, string>;
export type ApplyRequest = {
  id: string;
  /** 신청한 계정(식별 해시) */
  owner: string;
  /** 신청 카드 번호 — 같은 카드로 두 번 눌러도 한 건 */
  cardId: string;
  kind: ApplyKind;
  values: ApplyValues;
  consentVersion: string;
  consentedAt: string;
  state: ApplyState;
  /** 운영자 메모 */
  memo: string;
  createdAt: string;
  updatedAt: string;
};
/** 손님에게 돌려주는 것 — 상태와 때만(값은 손님이 이미 안다 · 운영자 메모는 주지 않는다) */
export type ApplyMine = { id: string; kind: ApplyKind; state: ApplyState; createdAt: string };
export const mineOf = (row: ApplyRequest): ApplyMine => ({ id: row.id, kind: row.kind, state: row.state, createdAt: row.createdAt });

export type ApplyFieldError = "required" | "option" | "phone" | "email" | "date" | "length" | "private";
export type ApplyCheck =
  | { ok: true; values: ApplyValues }
  | { ok: false; code: "bad_kind" }
  | { ok: false; code: "fields"; fields: Record<string, ApplyFieldError> }
  | { ok: false; code: "consent"; missing: ApplyConsent[] };

const ACCOUNT = /(계좌|통장)\s*(번호)?\s*(?:은|는|:)?\s*[\d-]{8,}/;
const HOMETAX = /(홈택스|공동인증서|공인인증서)\s*(아이디|id|비번|비밀번호|암호)/i;
/** 어느 칸에도 받지 않는 값 — 주민등록번호 · 카드 번호 · 비밀번호 · 계좌 번호 · 홈택스 / 인증서 비밀번호 */
export const privateValue = (text: string) => Boolean(detectPii(text)) || ACCOUNT.test(text) || HOMETAX.test(text);

/** 휴대폰 — 숫자만 남겨 01X + 7~8자리 */
export function cleanPhone(raw: string): string | null {
  const digits = raw.replace(/[\s-]/g, "");
  return /^01[016789]\d{7,8}$/.test(digits) ? digits : null;
}
const EMAIL = /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,24}$/;
/** 한국 날짜(YYYY-MM-DD) */
export const koreaDate = (at: Date) => new Date(at.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
/** 그 한국 날짜가 시작하는 때(UTC ISO) */
export const koreaDayStart = (at: Date) => new Date(Date.parse(`${koreaDate(at)}T00:00:00+09:00`)).toISOString();
function dateOk(text: string, now: Date): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || Number.isNaN(Date.parse(`${text}T00:00:00+09:00`)) || new Date(`${text}T00:00:00Z`).toISOString().slice(0, 10) !== text) return false;
  const today = koreaDate(now), last = koreaDate(new Date(now.getTime() + 366 * 86_400_000));
  return text >= today && text <= last;
}

const clip = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max + 1) : "");
const clipMemo = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/\r\n?/g, "\n").replace(/[ \t]+/g, " ").trim().slice(0, max + 1) : "");

/** 칸 하나 — 빈 값이면 "" (필수는 위에서 따진다) */
function checkOne(field: ApplyField, raw: unknown, now: Date): { value: string; error?: ApplyFieldError } {
  const value = field.type === "long" ? clipMemo(raw, field.max) : clip(raw, field.max);
  if (!value) return { value: "" };
  if (value.length > field.max) return { value, error: "length" };
  if (field.type !== "tel" && field.type !== "date" && privateValue(value)) return { value, error: "private" };
  if (field.type === "select") return field.options?.includes(value) ? { value } : { value, error: "option" };
  if (field.type === "tel") { const phone = cleanPhone(value); return phone ? { value: phone } : { value, error: "phone" }; }
  if (field.type === "mail") return EMAIL.test(value) ? { value: value.toLowerCase() } : { value, error: "email" };
  if (field.type === "date") return dateOk(value, now) ? { value } : { value, error: "date" };
  return { value };
}

/** 신청 검증 — 표에 없는 칸은 버린다. 칸 잘못이 먼저, 그다음 동의 */
export function checkApply(kind: unknown, values: unknown, consents: unknown, now: Date): ApplyCheck {
  if (!isApplyKind(kind)) return { ok: false, code: "bad_kind" };
  const given = (values && typeof values === "object" ? values : {}) as Record<string, unknown>;
  const out: ApplyValues = {}, fields: Record<string, ApplyFieldError> = {};
  for (const field of fieldsFor(kind)) {
    const one = checkOne(field, given[field.id], now);
    if (one.error) fields[field.id] = one.error;
    else if (one.value) out[field.id] = one.value;
    else if (field.required.includes(kind)) fields[field.id] = "required";
  }
  if (Object.keys(fields).length) return { ok: false, code: "fields", fields };
  const agreed = (consents && typeof consents === "object" ? consents : {}) as Record<string, unknown>;
  const missing = APPLY_CONSENTS.filter((name) => agreed[name] !== true);
  if (missing.length) return { ok: false, code: "consent", missing };
  return { ok: true, values: out };
}

/** 미리 채울 값(대화 도구 · 카드 저장) — 표의 대화 칸만 · 고르는 칸은 표의 값만 · 비밀 모양은 버린다. 검사를 통과한 칸만 남는다 */
export function cleanPrefill(kind: ApplyKind, raw: unknown, now: Date): ApplyValues {
  const given = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: ApplyValues = {};
  for (const field of fieldsFor(kind)) {
    if (!field.fromChat) continue;
    const one = checkOne(field, given[field.id], now);
    if (!one.error && one.value) out[field.id] = one.value;
  }
  return out;
}

export const newApplyId = () => crypto.randomUUID();
export const isApplyId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value);
export const isCardId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9_-]{6,120}$/.test(value);
