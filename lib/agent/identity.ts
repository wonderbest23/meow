import table from "../rules/identity-methods.json";
import type { ScreenElement } from "./run/types";

/*
 * 본인확인 단계 — "어떤 칸에 금고의 어떤 값을 넣고, 어떤 버튼이 인증 요청인지"를 작업 설명서(recipes.ts 의 identity)에 적는 일반 틀.
 * 사이트마다 코드를 덧붙이지 않는다: 엔진(lib/agent/run/runner.ts)은 이 표만 읽고, 홈택스 간편인증이 첫 사례다.
 *
 *   손님      이름 · 생년월일 · 휴대폰 번호를 채팅 안 전용 입력 카드에 한 번 넣는다(components/agent-identity-card.tsx)
 *   오늘창업   그 값을 대화 AI · 로그 · 기록에 남기지 않고 작업 서버로 넘긴다(lib/agent/remote/service.ts saveAgentIdentity)
 *   작업 서버  금고 열쇠로 잠가 암호문만 운영 DB 에 둔다(vault-sealed — 종류 identity). 꺼내는 함수는 없다
 *   엔진      본인확인 화면이 보이면 두뇌(AI)에게 묻지 않고 금고 → 브라우저로 바로 넣고 [인증 요청]까지 누른다. 두뇌는 그 화면의 그림 · 값을 받지 않는다
 *   손님      휴대폰 앱(카카오톡)에서 승인하고 채팅의 [인증했어요]를 누른다
 * 엔진이 누르는 버튼은 '인증 요청 · 인증 완료' 모양뿐이다 — 제출 · 결제 · 신청 완료는 이 틀로도 누를 수 없다(guard.ts identityButton, scripts/agent-identity.test.ts).
 * 화면을 찾지 못하거나 넣다가 막히면 손님에게 화면을 넘긴다(자동화 차단 · 보안문자를 돌아가지 않는다).
 */
export type IdentityPart = "name" | "birth" | "phone";
export const IDENTITY_PARTS: readonly IdentityPart[] = ["name", "birth", "phone"];
/** name: 실명 · birth: YYYYMMDD · phone: 01012345678(숫자만) */
export type IdentityFacts = Record<IdentityPart, string>;

/** 금고의 자리 이름 — 사이트가 아니라 '이 손님의 본인확인 정보' 한 줄. 손님마다 하나다 */
export const IDENTITY_SITE = "identity.self";
/** 앱에서 승인한 뒤 손님이 누르는 단추 — 화면(카드)과 엔진의 기록이 같은 말을 쓴다 */
export const IDENTITY_APPROVED_LABEL = "인증했어요";
export const IDENTITY_LABEL = "본인확인 정보";

/**
 * 인증 수단 — 정본은 표 한 곳(lib/rules/identity-methods.json). 수단을 더할 때는 표에 줄 하나(코드 · 사이트별 규칙을 덧붙이지 않는다).
 * 엔진은 본인확인 화면에서 표의 낱말에 맞는 단추 · 링크를 모아(identityMethodsOn) 둘 이상이면 손님에게 고르기 카드로 묻는다.
 */
export type IdentityMethodId = string;
export type IdentityMethod = { id: IdentityMethodId; app: string; words: string; approve: string };
export const IDENTITY_METHOD_TABLE = table as { card: { message: string; pickedLine: string }; methods: IdentityMethod[] };
export const IDENTITY_METHOD_LIST: readonly IdentityMethod[] = IDENTITY_METHOD_TABLE.methods;
export const IDENTITY_METHODS: Readonly<Record<IdentityMethodId, Pick<IdentityMethod, "app" | "approve">>> = Object.fromEntries(IDENTITY_METHOD_LIST.map((method) => [method.id, { app: method.app, approve: method.approve }]));
/** 고르기 카드의 한 줄 · 고른 뒤 기록 한 줄 */
export const IDENTITY_PICK_MESSAGE = IDENTITY_METHOD_TABLE.card.message;
export const identityPickedLine = (app: string) => IDENTITY_METHOD_TABLE.card.pickedLine.replace("{app}", app);

/**
 * 값을 칸에 넣는 모양.
 *   birth  "yyyymmdd"(기본) · "yymmdd"
 *   phone  "digits"(기본 — 01012345678) · "rest"(앞자리 010 을 뺀 나머지 — 앞자리를 고르는 칸이 따로 있는 사이트)
 */
export type IdentityFormat = "yyyymmdd" | "yymmdd" | "digits" | "rest";
/** 글자 맞춤은 정규식 글(문자열) — 작업 설명서가 화면으로 넘어갈 수 있는 순수 데이터로 남게 */
export type IdentityField = { part: IdentityPart; label: string; format?: IdentityFormat; /** 휴대폰 앞자리를 고르는 칸(010 · 011 …) — 있으면 format 은 rest */ prefix?: string };
export type IdentityStep = {
  method: IdentityMethodId;
  /** 본인확인 화면이 아직 아닐 때 그 화면을 여는 링크 · 버튼(차례대로) — 누르면 이동만 한다 */
  open?: string[];
  /** 인증 수단(카카오톡)을 고르는 것 */
  provider?: string;
  fields: IdentityField[];
  /** 인증에 필요한 동의 체크 칸 — 손님이 입력 카드에서 '대신 눌러도 된다'고 한 것만(카드에 그 한 줄이 있다) */
  agree?: string[];
  /** 인증 요청 버튼 */
  request: string;
  /** 앱에서 승인한 뒤 누르는 버튼(있으면) */
  complete?: string;
  /** 실제 사이트 화면에서 이름을 확인했는가 — 내부 기록 */
  verified: boolean;
};

const NAME = /^[가-힣A-Za-z][가-힣A-Za-z\s]{0,28}[가-힣A-Za-z]$/;
const PHONE = /^01[016789]\d{7,8}$/;
function validBirth(text: string): boolean {
  if (!/^(19|20)\d{6}$/.test(text)) return false;
  const year = Number(text.slice(0, 4)), month = Number(text.slice(4, 6)), day = Number(text.slice(6, 8));
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

/** 입력 카드에서 온 값 — 모양이 맞는 것만. 숫자 사이의 띄어쓰기 · 줄표 · 점은 뗀다. 틀리면 어느 칸인지(값은 돌려주지 않는다) */
export function cleanIdentity(raw: unknown): { ok: true; facts: IdentityFacts } | { ok: false; field: IdentityPart } {
  const input = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  const text = (value: unknown) => (typeof value === "string" ? value.normalize("NFC").trim().slice(0, 60) : "");
  const name = text(input.name).replace(/\s+/g, " "), birth = text(input.birth).replace(/[\s.\-/]/g, ""), phone = text(input.phone).replace(/[\s.\-]/g, "");
  if (!NAME.test(name)) return { ok: false, field: "name" };
  if (!validBirth(birth)) return { ok: false, field: "birth" };
  if (!PHONE.test(phone)) return { ok: false, field: "phone" };
  return { ok: true, facts: { name, birth, phone } };
}

/** 금고 값 → 칸에 넣을 글. 금고가 값을 넘겨주는 그 순간(sink) 안에서만 부른다 */
export function formatIdentity(field: Pick<IdentityField, "part" | "format" | "prefix">, value: string): string {
  if (field.part === "birth") return field.format === "yymmdd" ? value.slice(2) : value;
  if (field.part === "phone") return field.format === "rest" || field.prefix ? value.slice(3) : value;
  return value;
}

const matcher = (source: string) => { try { return new RegExp(source); } catch { return /$^/; } };
/** 견주는 글 — 보이는 이름(label)과 칸의 name 을 따로 본다(둘을 이어 붙이면 "^이름$" 같은 정확한 무늬가 name 때문에 어긋난다) */
const words = (el: ScreenElement) => [el.label, el.name ?? ""].map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
const INPUT = new Set(["input", "textarea"]);
const PRESS = new Set(["button", "link", "other"]);
const TOGGLE = new Set(["checkbox", "radio"]);

/** 화면에서 본인확인 단계의 한 가지를 찾는다 — 글자 칸 · 고르는 칸 · 체크 칸 · 누르는 것 */
export function findIdentityElement(elements: readonly ScreenElement[], source: string, what: "field" | "select" | "check" | "press"): ScreenElement | null {
  const pattern = matcher(source);
  return elements.find((el) => {
    if (what === "field" ? !(INPUT.has(el.kind) && !TOGGLE.has(el.inputType ?? "") && !el.submit) : what === "select" ? el.kind !== "select" : what === "check" ? !(el.kind === "input" && TOGGLE.has(el.inputType ?? "")) : !(PRESS.has(el.kind) || (el.kind === "input" && el.submit))) return false;
    return words(el).some((text) => pattern.test(text));
  }) ?? null;
}

/** 이 화면 글(단추 · 링크 이름)이 어느 수단인가 — 맞는 줄이 여럿이면 가장 길게 맞는 줄(예: '삼성 PASS' 는 삼성패스). 없으면 null */
export function identityMethodOf(label: string): IdentityMethod | null {
  const text = label.replace(/\s+/g, " ").trim();
  if (!text || text.length > 30) return null;
  let best: IdentityMethod | null = null, length = 0;
  for (const method of IDENTITY_METHOD_LIST) {
    const hit = text.match(matcher(method.words));
    if (hit && hit[0].length > length) { best = method; length = hit[0].length; }
  }
  return best;
}
/** 본인확인 화면에 보이는 수단들 — 누르는 것(단추 · 링크)만, 수단마다 하나, 표 순서. 손님에게 보일 이름은 표의 앱 이름 */
export function identityMethodsOn(elements: readonly ScreenElement[]): Array<{ method: IdentityMethod; element: ScreenElement }> {
  const found = new Map<IdentityMethodId, ScreenElement>();
  for (const el of elements) {
    if (!(PRESS.has(el.kind) || (el.kind === "input" && TOGGLE.has(el.inputType ?? ""))) || el.submit) continue;
    const method = identityMethodOf(el.label);
    if (method && !found.has(method.id)) found.set(method.id, el);
  }
  return IDENTITY_METHOD_LIST.filter((method) => found.has(method.id)).map((method) => ({ method, element: found.get(method.id)! }));
}

/** 본인확인 화면인가 — 칸이 모두 있고 인증 요청 버튼이 있다(화면 밖으로 넘친 것까지 본 목록으로 판단한다) */
export function identityScreenShown(step: IdentityStep, elements: readonly ScreenElement[]): boolean {
  return step.fields.every((field) => findIdentityElement(elements, field.label, "field")) && Boolean(findIdentityElement(elements, step.request, "press"));
}
