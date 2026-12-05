import type { ScreenElement } from "./types";

/*
 * 승인 카드에 싣는 자료 — 참고 앱 승인 카드 실측(2026-12-04, 저장소 밖 명세 09 §3)에 있는 것만:
 *   사이트 주소 한 줄(회색) · 이름–값 목록(입력한 값) · 단추 동사 한 단어(취소 / 제출).
 * 작업 서버(엔진)가 승인 카드를 열 때 이 함수들로 만들어 요청에 싣고(runner.ts pause), 오늘창업 서버가 손님 화면으로 보내기 전에 한 번 더 거른다(requests.ts cleanRequest).
 * 이 파일은 다른 엔진 파일을 가져오지 않는다(requests.ts 가 가져다 쓴다 — 서로 물리지 않게).
 *
 * 가리기 규칙(scripts/approval-card.test.ts): 비밀번호 · 인증번호 · 보안문자 · 카드 · 계좌 · 주민등록번호 · 생년월일 칸, 그리고 그렇게 생긴 값(숫자 여섯 자리 이상 ·
 * 글자 · 숫자 · 기호가 섞인 긴 낱말)은 목록에 아예 넣지 않는다 — '••••' 로도 보이지 않는다. 드라이버가 민감한 칸의 값을 읽지 않는 것(types.ts ScreenElement.value)에 더한 두 번째 둑이다.
 */
export type ApprovalPair = { name: string; value: string };
export type ApprovalVerb = { verb: string; /** 거절 말풍선의 앞말 — '제출하지' 말고 취소해 주세요 */ dont: string; /** 승인 말풍선 */ yes: string; /** 상태 줄 — 아직 제출하지 않았어요 */ notYet: string; /** 승인 뒤 AI 한 줄의 끝말 — 네, 바로 '제출할게요'! */ go: string };

/** 거절 단추 글(실측: 왼쪽 '취소') */
export const APPROVAL_DECLINE = "취소";
/** 목록에 싣는 쌍의 최대 개수(상태 줄 제외) */
export const APPROVAL_MAX_PAIRS = 5;

const verb = (name: string, dont: string, yes: string, go = `${name}할게요`): ApprovalVerb => ({ verb: name, dont, yes, notYet: `아직 ${dont} 않았어요`, go });
/**
 * 버튼 글 → 동사 한 단어. 한글 버튼은 동사가 끝에 오므로 가장 뒤에 걸린 낱말을, 영어 버튼은 가장 앞에 걸린 낱말을 고른다("예약 문의 보내기" → 보내기 · "Submit order" → 제출).
 */
const VERB_TABLE: ReadonlyArray<{ pattern: RegExp; verb: ApprovalVerb }> = [
  { pattern: /제출|submit/gi, verb: verb("제출", "제출하지", "제출해 주세요.") },
  { pattern: /결제|pay|checkout/gi, verb: verb("결제", "결제하지", "결제해 주세요.") },
  { pattern: /주문|order/gi, verb: verb("주문", "주문하지", "주문해 주세요.") },
  { pattern: /구매|buy|purchase/gi, verb: verb("구매", "구매하지", "구매해 주세요.") },
  { pattern: /예약|book|reserv/gi, verb: verb("예약", "예약하지", "예약해 주세요.") },
  { pattern: /신청|접수|apply/gi, verb: verb("신청", "신청하지", "신청해 주세요.") },
  { pattern: /가입|sign\s*up|join|register/gi, verb: verb("가입", "가입하지", "가입해 주세요.") },
  { pattern: /등록/g, verb: verb("등록", "등록하지", "등록해 주세요.") },
  { pattern: /보내|전송|발송|send/gi, verb: verb("보내기", "보내지", "보내 주세요.", "보낼게요") },
  { pattern: /삭제|지우|delete|remove/gi, verb: verb("삭제", "삭제하지", "삭제해 주세요.") },
  { pattern: /탈퇴|withdraw|unsubscribe/gi, verb: verb("탈퇴", "탈퇴하지", "탈퇴해 주세요.") },
  { pattern: /동의|agree|accept/gi, verb: verb("동의", "동의하지", "동의해 주세요.") },
  { pattern: /저장|save/gi, verb: verb("저장", "저장하지", "저장해 주세요.") },
  { pattern: /로그인|log\s*in|sign\s*in/gi, verb: verb("로그인", "로그인하지", "로그인해 주세요.") },
  { pattern: /확인|confirm/gi, verb: verb("확인", "확인하지", "확인해 주세요.") },
];
/** 단계 때문에 묻는 걸음(되돌릴 수 있는 일반 행동)의 동사 — 열기 · 누르기 · 채우기 */
const STEP_VERBS = { open: verb("열기", "열지", "열어 주세요.", "열게요"), press: verb("누르기", "누르지", "눌러 주세요.", "누를게요"), fill: verb("채우기", "채우지", "채워 주세요.", "채울게요") } as const;
/** 버튼 글에서 동사를 찾지 못했을 때 — 까닭(reason)에서 */
const REASON_VERBS: Record<string, ApprovalVerb> = { payment: VERB_TABLE[1].verb, submit: VERB_TABLE[0].verb, login: VERB_TABLE[13].verb };
const FALLBACK_VERB = verb("진행", "진행하지", "진행해 주세요.");
/** 전화 대행의 승인 카드(lib/phone/tool.ts) — 버튼 글에서 고르는 동사가 아니라 카드가 직접 쓴다 */
export const CALL_VERB = "걸기";
const ALL_VERBS: ApprovalVerb[] = [...VERB_TABLE.map((row) => row.verb), ...Object.values(STEP_VERBS), verb(CALL_VERB, "걸지", "걸어 주세요.", "걸게요"), FALLBACK_VERB];

/** 되돌리기 어려운 버튼의 동사 한 단어 */
export function verbForButton(label: string, reason?: string): string {
  const text = label.replace(/\s+/g, " ").trim();
  const korean = /[가-힣]/.test(text);
  let best: { at: number; verb: ApprovalVerb } | null = null;
  for (const row of VERB_TABLE) for (const hit of text.matchAll(row.pattern)) {
    const at = hit.index ?? 0;
    if (!best || (korean ? at > best.at : at < best.at)) best = { at, verb: row.verb };
  }
  return (best?.verb ?? (reason ? REASON_VERBS[reason] : undefined) ?? FALLBACK_VERB).verb;
}
/** 단계 때문에 묻는 걸음의 동사 — 다른 사이트 열기 · 누르기 · 칸 채우기 */
export const verbForStep = (step: keyof typeof STEP_VERBS) => STEP_VERBS[step].verb;
/** 동사의 말 모양(표에 없는 동사는 '진행'으로 읽는다) */
export const approvalVerb = (name: string | undefined): ApprovalVerb => ALL_VERBS.find((item) => item.verb === name) ?? FALLBACK_VERB;

/**
 * 답한 뒤 손님 말풍선(실측: 거절 → "제출하지 말고 취소해 주세요." · 승인 → "입력한 내용 그대로 제출해 주세요." — 명세 10 §12-9 · §12-25).
 * entered: 카드에 입력한 값(이름–값)이 있었다 — 승인 말 앞에 '입력한 내용 그대로'
 */
export function approvalSaid(name: string | undefined, chosen: "approve" | "decline", entered = false): string {
  const words = approvalVerb(name);
  return chosen === "decline" ? `${words.dont} 말고 취소해 주세요.` : entered ? `입력한 내용 그대로 ${words.yes}` : words.yes;
}
/** 승인 뒤 AI 한 줄(실측 12-25: "네, 바로 제출할게요!") — 코드가 만든 말(AI 를 부르지 않는다). 엔진이 그 버튼을 직접 누를 때만 쓴다 */
export const approvalAck = (name: string | undefined): string => `네, 바로 ${approvalVerb(name).go}!`;
/**
 * 승인 뒤 AI 한 줄 아래 점 셋 · 머리줄 '생각 중…'을 보이는가(app/plan/talk/Talk.tsx) — 마지막 말이 그 한 줄이고 · 답이 흘러나오는 중이 아니고 ·
 * 다음 카드가 손님 답을 기다리지 않을 때만(링크 '볼까요'를 승인한 뒤 제출 카드가 떴으면 점 셋은 거둔다 — 기다리는 카드 아래 점 셋 없음)
 */
export const showAfterYes = (input: { ackId: string | null | undefined; lastId: string | undefined; streaming: boolean; asking: boolean }): boolean =>
  Boolean(input.ackId && input.lastId === input.ackId && !input.streaming && !input.asking);
/**
 * 결과 말풍선 첫마디 — 실측(12-25-c)은 '제출 완료했어요!' 하나뿐. 다른 동사는 '○○ 완료했어요'를 붙이지 않고 자연스러운 말로(실측 표 result.otherVerbs 는 unmeasured)
 */
const DONE_WORDS: Record<string, string> = { 제출: "제출 완료했어요!", 보내기: "보냈어요!", 열기: "열었어요!", 누르기: "눌렀어요!", 채우기: "채웠어요!", 걸기: "걸었어요!" };
export const approvalDone = (name: string | undefined): string => { const words = approvalVerb(name); return DONE_WORDS[words.verb] ?? `${words.verb}했어요!`; };
/** 응답으로 성공을 확인하지 못했을 때의 첫마디 — 누른 것만 말한다(실측 없음 — registry doc10/12-25/result.unconfirmedFirst) */
export const approvalPressed = (name: string | undefined): string => `${approvalVerb(name).verb} 버튼을 눌렀어요.`;

/**
 * 브라우저 안 지문(read-script.ts FORM_PRINT_SCRIPT — 틀마다 "p2:채운:모든:해시", 틀 사이 "|", 읽지 못한 틀 "?")의 모양.
 * complete: 지문이 있고 모든 틀을 읽었다(guard.ts approvedPressGate (e)) · filled: 채운 칸 수(틀 모두 더함 — (d) 카드가 숨긴 칸이 없는지) · total: 모든 칸 수
 */
export function parsePrint(print: string): { complete: boolean; filled: number; total: number } {
  let complete = Boolean(print), filled = 0, total = 0;
  for (const frame of print ? print.split("|") : []) {
    const hit = /^p2:(\d+):(\d+):[0-9a-f]{16}$/.exec(frame);
    if (!hit) { complete = false; continue; }
    filled += Number(hit[1]); total += Number(hit[2]);
  }
  return { complete, filled, total };
}

/** 결과 주소 — 전체 주소(https:// 포함 · 실측 12-25-c). 물음표 · # 뒤는 손님 정보가 섞일 수 있어 버린다(엔진이 끝난 화면 주소에서 만든다) */
export function resultUrl(url: string): string | undefined {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return undefined; }
  if ((parsed.protocol !== "https:" && parsed.protocol !== "http:") || parsed.username || parsed.password) return undefined;
  const line = `${parsed.origin}${parsed.pathname === "/" ? "" : parsed.pathname}`;
  return line.length <= 200 ? line : undefined;
}
/** 바깥(작업 서버)에서 온 결과 주소 — 물음표 · # · 빈칸 없이 resultUrl 모양 그대로인 것만 */
export const cleanResultUrl = (raw: unknown): string | undefined => (typeof raw === "string" && !/[?#\s]/.test(raw) && resultUrl(raw) === raw ? raw : undefined);

/**
 * 결과 화면에서 승인한 값을 되읽는다 — 화면 글 안의 JSON(httpbin /post 처럼 받은 값을 되풀이하는 응답)에서 그 칸의 필드 이름으로 찾는다.
 * 승인한 칸의 이름만 찾고, 그 값이 손님 칸 값과 같을 때만 싣는다(다르면 싣지 않고 checked false). 찾지 못하면 비운다(지어내지 않는다).
 * checked: 승인한 칸 모두가 같은 값으로 응답에 있었다.
 */
export function readEcho(text: string, fields: ReadonlyArray<{ name: string; value: string; label?: string }>): { entered: ApprovalPair[]; checked: boolean } {
  const found = new Map<string, string>();
  const walk = (value: unknown, depth: number) => {
    if (depth > 4 || !value || typeof value !== "object") return;
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      if (typeof item === "string" && !found.has(key)) found.set(key, item);
      else walk(item, depth + 1);
    }
  };
  for (const block of text.match(/\{[\s\S]*\}/g) ?? []) { try { walk(JSON.parse(block), 0); } catch { /* JSON 이 아니다 */ } }
  const entered: ApprovalPair[] = [];
  let same = fields.length > 0;
  for (const field of fields) {
    const got = found.get(field.name);
    // 손님 칸 값과 같은 것만 싣는다 — 사이트 응답의 다른 글을 손님이 넣은 값처럼 보이지 않는다
    if (got === undefined || got !== field.value) { same = false; continue; }
    // 말풍선에는 카드에 보인 이름표로(who: · people: 같은 안쪽 필드 이름이 아니라 — 6차 대조)
    const pair = cleanPair(field.label || field.name, got);
    if (pair) entered.push(pair);
  }
  return { entered: entered.slice(0, APPROVAL_MAX_PAIRS), checked: same && entered.length === fields.length };
}
/** 이름–값 목록 맨 끝의 상태 줄(실측 12-9-b: 상태 — "제출 전 대기 중", 괄호 없음 — registry doc10/12-9/pairs.statusText) */
export function approvalStatusPair(name: string | undefined): ApprovalPair {
  const words = approvalVerb(name);
  return { name: "상태", value: `${words.verb} 전 대기 중` };
}

/** 사이트 주소 한 줄 — 호스트 + 경로만(물음표 뒤 · # 뒤는 버린다: 검색어 · 번호 같은 손님 정보가 섞일 수 있다). http(s) 가 아니면 빈 글 */
export function approvalSite(url: string): string {
  let parsed: URL;
  try { parsed = new URL(url); } catch { return ""; }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return "";
  let path = parsed.pathname;
  try { path = decodeURI(path); } catch { /* 그대로 */ }
  const line = `${parsed.host}${path === "/" ? "" : path.replace(/\/$/, "")}`;
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
}

/** 이름만 봐도 민감한 칸 */
const SECRET_NAME = /비밀|암호|password|passwd|passcode|\bpin\b|인증\s*(번호|코드)|otp|one-time|보안\s*(문자|코드)|captcha|자동\s*입력\s*방지|카드|card|cvc|cvv|유효\s*기간|expir|주민|생년월일|birth|외국인\s*등록|계좌|account\s*(no|num)|여권|passport|운전\s*면허/i;
const SECRET_AUTOCOMPLETE = /^(cc-|one-time-code|current-password|new-password|bday)/;
const NOT_TEXT = new Set(["password", "hidden", "checkbox", "radio", "file", "submit", "button", "image", "reset"]);
/** 값만 봐도 민감한 글 — 숫자가 여섯 개 이상인 숫자 덩어리(인증번호 · 카드 · 계좌 · 주민번호 · 생년월일 · 전화), 글자 · 숫자 · 기호가 섞인 긴 낱말(비밀번호 모양) */
export function secretValue(value: string): boolean {
  const text = value.trim();
  const digits = text.replace(/\D/g, "");
  if (digits.length >= 6 && /^[\d\s\-./()+]+$/.test(text)) return true;
  if (/\d{6}\s*-?\s*[1-8]\d{6}/.test(text) || /\d{4}[\s-]?\d{4}[\s-]?\d{4}[\s-]?\d{1,4}/.test(text)) return true;
  return /^\S{8,}$/.test(text) && /[A-Za-z]/.test(text) && /\d/.test(text) && /[^A-Za-z0-9가-힣]/.test(text);
}
const cut = (text: string, max: number) => { const one = text.replace(/\s+/g, " ").trim(); return one.length > max ? `${one.slice(0, max - 1)}…` : one; };
/** 쌍 하나를 거른다 — 이름이 민감하거나 값이 민감하게 생겼으면 null */
function cleanPair(name: string, value: string): ApprovalPair | null {
  const label = cut(name, 20), shown = cut(value, 40);
  if (!label || !shown || SECRET_NAME.test(name) || secretValue(value)) return null;
  return { name: label, value: shown };
}

/** 켜진 체크 칸의 카드 값 */
export const APPROVAL_CHECKED = "선택함";
const PHONE_NAME = /연락처|전화|휴대폰|핸드폰|phone|tel|mobile/i;
const PHONE_VALUE = /^0\d{1,2}[-\s.]?\d{3,4}[-\s.]?\d{4}$/;
/** 앞자리(010 · 02 — 누구나 같은 글)만 남기고 모두 가린다 — 손님 번호의 숫자는 카드에 나오지 않는다 */
const maskPhone = (value: string) => { const digits = value.replace(/\D/g, ""); return `${digits.slice(0, digits.startsWith("02") ? 2 : 3)}-****-****`; };
/** 지금 화면에서 채워진 칸 → 이름–값 목록(엔진이 승인 카드를 열 때). 민감한 칸 · 값은 넣지 않는다 */
export function approvalPairs(elements: readonly ScreenElement[] | undefined): ApprovalPair[] {
  const out: ApprovalPair[] = [];
  for (const el of elements ?? []) {
    if (out.length >= APPROVAL_MAX_PAIRS) break;
    if (!["input", "textarea", "select"].includes(el.kind) || el.submit) continue;
    const type = (el.inputType ?? "text").toLowerCase();
    if (SECRET_AUTOCOMPLETE.test(el.autocomplete ?? "") || SECRET_NAME.test(`${el.name ?? ""} ${el.autocomplete ?? ""}`)) continue;
    // 켜진 체크 칸 · 동그라미도 카드 줄이다('선택함') — 미리 켜 둔 칸이 카드에 숨지 않는다(지문의 채운 칸 수와 같아진다 · guard.ts approvedPressGate (d))
    if (el.kind === "input" && (type === "checkbox" || type === "radio")) {
      const pair = el.checked ? cleanPair(el.label || el.name || "", APPROVAL_CHECKED) : null;
      if (pair && !out.some((item) => item.name === pair.name)) out.push(pair);
      continue;
    }
    if (el.kind === "input" && NOT_TEXT.has(type)) continue;
    // 전화번호는 가린 모양으로 보인다(010-****-****) — 칸이 있다는 것만 손님이 본다(숫자는 나오지 않는다). 값 전체는 지문이 지킨다
    const raw = el.value ?? "";
    const value = (type === "tel" || PHONE_NAME.test(`${el.label} ${el.name ?? ""}`)) && PHONE_VALUE.test(raw.trim()) ? maskPhone(raw.trim()) : raw;
    const pair = cleanPair(el.label || el.name || "", value);
    if (pair && !out.some((item) => item.name === pair.name)) out.push(pair);
  }
  return out;
}

/** 바깥(작업 서버)에서 온 목록을 다시 거른다 — 모양 · 길이 · 가리기 */
export function cleanApprovalPairs(raw: unknown): ApprovalPair[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => {
    const pair = (item ?? {}) as Record<string, unknown>;
    if (typeof pair.name !== "string" || typeof pair.value !== "string") return [];
    const clean = cleanPair(pair.name, pair.value);
    return clean ? [clean] : [];
  }).slice(0, APPROVAL_MAX_PAIRS);
}
/** 바깥에서 온 동사 — 표에 있는 동사만 */
export const cleanApprovalVerb = (raw: unknown): string | undefined => (typeof raw === "string" && ALL_VERBS.some((item) => item.verb === raw) ? raw : undefined);
/** 바깥에서 온 사이트 줄 — 주소 모양(호스트 + 경로)만, 60자 */
export const cleanApprovalSite = (raw: unknown): string | undefined => (typeof raw === "string" && /^[a-z0-9.-]+(:\d{2,5})?(\/[^\s?#]*)?$/i.test(raw.replace(/…$/, "")) ? raw.slice(0, 60) : undefined);
/** 승인 카드 제목 앞의 이모지 — 이모지 한 개(합친 이모지 · 피부색 포함)만. 글자 · 여러 개는 버린다 */
export const cleanApprovalEmoji = (raw: unknown): string | undefined => {
  if (typeof raw !== "string") return undefined;
  const one = raw.trim();
  return one.length <= 12 && /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(️|⃣|\p{Emoji_Modifier}|‍\p{Extended_Pictographic}️?)*$/u.test(one) ? one : undefined;
};
