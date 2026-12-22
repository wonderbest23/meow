import { OFFICES } from "../agent/offices";

/*
 * 신청(사무실 계약 신청 · 세무사 상담 신청)의 칸 표 — 한 곳. 화면(app/plan/talk/TalkApply.tsx) · 관리자 화면 · 검증(lib/apply/domain.ts) · 대화 도구(lib/apply/tool.ts) · 시험이 모두 여기서 읽는다.
 * 근거: /Volumes/무제/ClaudeWork/reference-app-kb/platforms/사무실-세무사-신청-흐름-2026-12-09.md 의 C 장(2026-12-09 실측).
 *   basis   그 칸을 묻는 업체 수 — 사무실은 6곳 중(APPLY_BASIS_TOTAL.office), 세무사 연결은 폼을 본 3곳 중(APPLY_BASIS_TOTAL.tax)
 *   fromChat  대화에서 이미 알 수 있는 칸 — AI 가 미리 채우고 손님은 확인만 한다(이름 · 휴대폰 · 이메일은 언제나 손님이 직접)
 *   unknown   손님이 모를 수 있는 칸 — 선택지에 'unknown'(모름)이 있다
 *   head    신청서 요약 상자의 첫 줄(굵게)에 놓는 핵심 값 — 지역 · 종류 · 고른 사무실 · 원하는 일. 나머지 채운 값은 둘째 줄(옅게)
 * 화면 글은 i18n 열쇠: 칸 이름 apply.f.<id> · 선택지 apply.o.<id>.<값>(names 가 있는 칸은 이름 표 그대로 — 사무실 이름은 lib/agent/offices.ts).
 * 만들지 않는 칸(시험이 잠근다): 주민등록번호 · 홈택스 / 공동인증서 비밀번호 · 계좌 · 카드 번호 · 신분증 사진.
 *
 * 기대 바꿈 2026-12-22 — 사장님 말: "신청폼도 … 복잡하잖아, 과정도 … 어려워보이고". 이 신청은 계약이 아니라 오늘창업이 먼저 받아 영업일 2일 안에 연락하는 접수다.
 *   필수(required)는 두 갈래 모두 이름 · 휴대폰뿐이다 — 나머지(사업자 유형 · 업종 · 지역 · 사무실 · 기간 · 시작일 · 이메일 · 원하는 일 · 연매출 · 직원 수)는 선택이고, 통화에서 묻는다.
 *   (그전: 사무실 9칸 · 세무사 8칸이 필수 — 375 폭에서 시트가 2.3 화면이었다.) 저장은 answers jsonb 한 칸이라 표만 바꾸면 된다(칸마다 NOT NULL 없음).
 *   시트는 세 묶음으로만 그린다(sheetGroups): 대화에서 채운 칸 = 요약 상자 하나([바꾸기]) · 필수 칸 = 늘 보이는 입력칸 · 나머지 = 접힌 '더 적어 두기 · 선택'.
 * 규칙 시험: scripts/apply-request.test.ts · 화면 규칙: scripts/ui-rules.d/apply-sheet-simple.mjs
 */
export const APPLY_KINDS = ["office", "tax"] as const;
export type ApplyKind = (typeof APPLY_KINDS)[number];
export const isApplyKind = (value: unknown): value is ApplyKind => value === "office" || value === "tax";

/** 칸 모양 — mail: 이메일 주소 · long: 여러 줄 글 */
export type ApplyFieldType = "text" | "tel" | "mail" | "date" | "select" | "long";
export type ApplyField = {
  id: string;
  type: ApplyFieldType;
  /** 이 칸이 나오는 갈래 */
  kinds: readonly ApplyKind[];
  /** 꼭 넣어야 하는 갈래(kinds 안) */
  required: readonly ApplyKind[];
  /** 고르는 칸의 값 — 화면 글은 apply.o.<id>.<값> */
  options?: readonly string[];
  fromChat: boolean;
  /** 글자 수 상한 */
  max: number;
  basis: Partial<Record<ApplyKind, number>>;
  autocomplete?: string;
  /** 선택지 글이 i18n 이 아니라 이름 표에서 온다 — offices: lib/agent/offices.ts 의 사무실 이름(못 고름 'undecided' 만 i18n) */
  names?: "offices";
  /** 신청서 요약 상자의 첫 줄(굵게)에 놓는 핵심 값 — 없으면 둘째 줄(옅게) */
  head?: true;
};
/** 칸 모양 → 입력 상자의 type · inputMode(화면이 칸 이름을 직접 적지 않게 여기서) */
export const FIELD_INPUT: Record<ApplyFieldType, { type: string; inputMode?: "tel" | "email" | "text" }> = {
  text: { type: "text" }, tel: { type: "tel", inputMode: "tel" }, mail: { type: "email", inputMode: "email" }, date: { type: "date" }, select: { type: "text" }, long: { type: "text" },
};
export const APPLY_BASIS_TOTAL: Record<ApplyKind, number> = { office: 6, tax: 3 };
export const UNKNOWN = "unknown";
/** 사무실을 아직 못 골랐을 때 */
export const OFFICE_UNDECIDED = "undecided";
/** 신청 칸에 고를 수 있는 사무실 — 한국 비상주 · 공유 오피스(해외 주소 · 법인 설립 대행은 빼고). 순서는 표 순서 그대로(뜻 없음 — 제휴 · 추천이 아니다) */
export const APPLY_OFFICES = OFFICES.filter((office) => office.country === "KR").map((office) => ({ id: office.id, name: office.name }));
export const officeName = (id: string) => APPLY_OFFICES.find((office) => office.id === id)?.name ?? "";
const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, "").toLowerCase(); } catch { return ""; } };
/**
 * 줄 주소(비교 카드의 출처 페이지)의 사이트가 신청 칸 사무실 표(lib/agent/offices.ts — 신청 주소 · 출처)의 한 곳이면 그 id, 아니면(없음 · 여럿) 빈 글.
 * 비교 카드의 픽 줄을 신청서 사무실 칸에 골라 둘 때 쓴다(2026-12-11 점검 20차 12 · scripts/rule-apply-prefill-current.test.ts)
 */
export function officeOfUrl(url: string): string {
  const host = siteOf(url);
  if (!host) return "";
  const same = (other: string) => other === host || host.endsWith(`.${other}`) || other.endsWith(`.${host}`);
  const hits = OFFICES.filter((office) => office.country === "KR" && [office.applyUrl, ...office.sources].map(siteOf).some((site) => site && same(site)));
  return hits.length === 1 && APPLY_OFFICES.some((office) => office.id === hits[0]!.id) ? hits[0]!.id : "";
}

export const APPLY_FIELDS: readonly ApplyField[] = [
  // 두 갈래 공통 — 필수는 이름 · 휴대폰뿐(머리 주석 '기대 바꿈 2026-12-22')
  { id: "name", type: "text", kinds: ["office", "tax"], required: ["office", "tax"], fromChat: false, max: 30, basis: { office: 4, tax: 3 }, autocomplete: "name" },
  { id: "phone", type: "tel", kinds: ["office", "tax"], required: ["office", "tax"], fromChat: false, max: 20, basis: { office: 4, tax: 3 }, autocomplete: "tel" },
  { id: "bizType", type: "select", kinds: ["office", "tax"], required: [], options: ["personal", "corp", "planned"], fromChat: true, max: 20, basis: { office: 6, tax: 3 } },
  { id: "industry", type: "text", kinds: ["office", "tax"], required: [], fromChat: true, max: 40, basis: { office: 3, tax: 3 } },
  { id: "region", type: "text", kinds: ["office", "tax"], required: [], fromChat: true, max: 40, basis: { office: 6, tax: 3 }, head: true },
  // 사무실 계약에만
  // 종류(비상주 사무실 · 1인 소호/공유오피스 자리) — 손님이 물은 종류(data/providers/services.json office kinds 의 apply)로 미리 채운다. 근거: 스테이지나인 상담 폼 '상품 타입'(1곳).
  //   2026-12-10 점검 13차 10 · 12: 비상주 사무실을 비교한 차례에 연 신청서에 종류 칸이 없어 물은 종류가 신청에 남지 않았다
  { id: "officeType", type: "select", kinds: ["office"], required: [], options: ["address", "seat"], fromChat: true, max: 20, basis: { office: 1 }, head: true },
  { id: "officePick", type: "select", kinds: ["office"], required: [], options: [...APPLY_OFFICES.map((office) => office.id), OFFICE_UNDECIDED], fromChat: true, max: 40, basis: { office: 6 }, names: "offices", head: true },
  { id: "term", type: "select", kinds: ["office"], required: [], options: ["m3", "m6", "m12", "m24", "monthly"], fromChat: false, max: 20, basis: { office: 5 } },
  { id: "startDate", type: "date", kinds: ["office"], required: [], fromChat: false, max: 10, basis: { office: 2 } },
  { id: "email", type: "mail", kinds: ["office"], required: [], fromChat: false, max: 80, basis: { office: 4 }, autocomplete: "email" },
  { id: "company", type: "text", kinds: ["office"], required: [], fromChat: true, max: 40, basis: { office: 3 }, autocomplete: "organization" },
  // 세무사 상담에만
  { id: "want", type: "select", kinds: ["tax"], required: [], options: ["bookkeeping", "filing", "incorporation", "consult"], fromChat: true, max: 20, basis: { tax: 3 }, head: true },
  { id: "taxType", type: "select", kinds: ["tax"], required: [], options: ["general", "simple", "exempt", "mixed", UNKNOWN], fromChat: true, max: 20, basis: { tax: 2 } },
  { id: "sales", type: "select", kinds: ["tax"], required: [], options: ["none", "u75m", "u150m", "u300m", "u600m", "over600m", UNKNOWN], fromChat: true, max: 20, basis: { tax: 3 } },
  { id: "staff", type: "select", kinds: ["tax"], required: [], options: ["none", "s1to4", "s5plus", UNKNOWN], fromChat: true, max: 20, basis: { tax: 3 } },
  { id: "situation", type: "select", kinds: ["tax"], required: [], options: ["new", "switch", "never", "software", UNKNOWN], fromChat: true, max: 20, basis: { tax: 1 } },
  // 두 갈래 공통 — 하고 싶은 말(대화 요약을 미리 넣을 수 있다)
  { id: "memo", type: "long", kinds: ["office", "tax"], required: [], fromChat: true, max: 500, basis: { office: 1, tax: 3 } },
];

/** 동의 — 둘 다 따로 체크해야 저장된다(개인정보 수집 · 이용 / 업체 또는 세무사에게 제공) */
export const APPLY_CONSENTS = ["privacy", "provide"] as const;
export type ApplyConsent = (typeof APPLY_CONSENTS)[number];
/** 동의 글 버전 — 동의 글(i18n apply.consent.*)을 바꾸면 올린다. 신청 줄에 함께 남긴다 */
export const APPLY_CONSENT_VERSION = "2026-12-09";

export const fieldsFor = (kind: ApplyKind) => APPLY_FIELDS.filter((field) => field.kinds.includes(kind));
export const requiredFor = (kind: ApplyKind) => fieldsFor(kind).filter((field) => field.required.includes(kind)).map((field) => field.id);
export const chatFieldsFor = (kind: ApplyKind) => fieldsFor(kind).filter((field) => field.fromChat);
export const findField = (id: string) => APPLY_FIELDS.find((field) => field.id === id);
/**
 * 신청서 시트의 세 묶음(표 순서 그대로) — 화면은 칸 이름을 적지 않고 여기서 받는다:
 *   known  대화에서 이미 채운 칸(fromChat 이고 카드 prefill 에 값) — 요약 상자 하나, [바꾸기]를 눌러야 입력칸
 *   must   꼭 받는 칸(필수 — 지금은 이름 · 휴대폰) — 늘 보이는 입력칸
 *   more   나머지 — 접힌 '더 적어 두기 · 선택'
 * 묶음은 카드에 실려 온 값(prefill)으로 정한다 — 손님이 시트에서 값을 고쳐도 칸이 다른 묶음으로 옮겨 다니지 않는다.
 */
export function sheetGroups(kind: ApplyKind, prefill: Readonly<Record<string, string>>): { known: ApplyField[]; must: ApplyField[]; more: ApplyField[] } {
  const known: ApplyField[] = [], must: ApplyField[] = [], more: ApplyField[] = [];
  for (const field of fieldsFor(kind)) (field.fromChat && prefill[field.id] ? known : field.required.includes(kind) ? must : more).push(field);
  return { known, must, more };
}
/** 요약 상자 값 사이 */
export const SUMMARY_JOIN = " · ";
/**
 * 요약 상자의 두 줄 — 첫 줄(굵게)은 핵심 값(head 칸), 둘째 줄(옅게)은 나머지 채운 값. 빈 값은 건너뛰고, 핵심 값이 하나도 없으면 나머지가 첫 줄이 된다.
 * text: 그 칸의 지금 값을 화면 글로(고르는 칸은 선택지 글) — 값은 시트의 지금 값이라 [바꾸기]에서 고치면 요약도 따라 바뀐다.
 */
export function summaryLines(known: readonly ApplyField[], text: (field: ApplyField) => string): { head: string; rest: string } {
  const line = (head: boolean) => known.filter((field) => Boolean(field.head) === head).map((field) => String(text(field) ?? "").replace(/\s+/g, " ").trim()).filter(Boolean).join(SUMMARY_JOIN);
  const head = line(true), rest = line(false);
  return head ? { head, rest } : { head: rest, rest: "" };
}
/** 이름 표에서 오는 선택지 글(사무실 이름) — i18n 으로 읽을 선택지면 null */
export const optionName = (field: ApplyField, value: string): string | null => (field.names === "offices" && value !== OFFICE_UNDECIDED ? officeName(value) || null : null);
