import type { ScreenElement } from "./types";

/*
 * 승인 카드에 싣는 자료 — 참고 앱 승인 카드 실측(2026-12-04, 저장소 밖 명세 09 §3 · 2026-12-06 행동 측정 상황 2-나 · 2-다)에 있는 것만:
 *   사이트 주소 한 줄(회색) · 이름–값 목록(입력한 값) · 오른쪽 단추 글(그 사이트 단추 이름 그대로 — 쓸 수 없는 글이면 동사 한 낱말) · 왼쪽 [취소].
 *   단추 글 하나에서 말 모양(거절 말풍선 · 상태 줄 · [취소] 뒤 한 줄)을 만든다(approvalWords) — 사이트마다 문장을 덧붙이지 않는다.
 * 작업 서버(엔진)가 승인 카드를 열 때 이 함수들로 만들어 요청에 싣고(runner.ts pause), 오늘창업 서버가 손님 화면으로 보내기 전에 한 번 더 거른다(requests.ts cleanRequest).
 * 이 파일은 다른 엔진 파일을 가져오지 않는다(requests.ts 가 가져다 쓴다 — 서로 물리지 않게).
 *
 * 가리기 규칙(scripts/approval-card.test.ts): 비밀번호 · 인증번호 · 보안문자 · 카드 · 계좌 · 주민등록번호 · 생년월일 칸, 그리고 그렇게 생긴 값(숫자 여섯 자리 이상 ·
 * 글자 · 숫자 · 기호가 섞인 긴 낱말)은 목록에 아예 넣지 않는다 — '••••' 로도 보이지 않는다. 드라이버가 민감한 칸의 값을 읽지 않는 것(types.ts ScreenElement.value)에 더한 두 번째 둑이다.
 */
export type ApprovalPair = { name: string; value: string };
export type ApprovalVerb = { verb: string; /** 거절 말풍선의 앞말 — '제출하지' 말고 … */ dont: string; /** 승인 말풍선 */ yes: string; /** 상태 줄 — 아직 제출하지 않았어요 */ notYet: string };

/** 거절 단추 글(실측: 왼쪽 '취소') */
export const APPROVAL_DECLINE = "취소";
/** 목록에 싣는 쌍의 최대 개수(상태 줄 제외) */
export const APPROVAL_MAX_PAIRS = 5;

const verb = (name: string, dont: string, yes: string): ApprovalVerb => ({ verb: name, dont, yes, notYet: `아직 ${dont} 않았어요` });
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
  { pattern: /담기|담아|넣기|장바구니|카트|add\s+to\s+(cart|bag|basket)/gi, verb: verb("담기", "담지", "담아 주세요.") },
  { pattern: /보내|전송|발송|send/gi, verb: verb("보내기", "보내지", "보내 주세요.") },
  { pattern: /삭제|지우|delete|remove/gi, verb: verb("삭제", "삭제하지", "삭제해 주세요.") },
  { pattern: /탈퇴|withdraw|unsubscribe/gi, verb: verb("탈퇴", "탈퇴하지", "탈퇴해 주세요.") },
  { pattern: /동의|agree|accept/gi, verb: verb("동의", "동의하지", "동의해 주세요.") },
  { pattern: /저장|save/gi, verb: verb("저장", "저장하지", "저장해 주세요.") },
  { pattern: /로그인|log\s*in|sign\s*in/gi, verb: verb("로그인", "로그인하지", "로그인해 주세요.") },
  { pattern: /확인|confirm/gi, verb: verb("확인", "확인하지", "확인해 주세요.") },
];
/** 단계 때문에 묻는 걸음(되돌릴 수 있는 일반 행동)의 동사 — 열기 · 누르기 · 채우기 */
const STEP_VERBS = { open: verb("열기", "열지", "열어 주세요."), press: verb("누르기", "누르지", "눌러 주세요."), fill: verb("채우기", "채우지", "채워 주세요.") } as const;
/** 버튼 글에서 동사를 찾지 못했을 때 — 까닭(reason)에서 */
const REASON_VERBS: Record<string, ApprovalVerb> = { payment: VERB_TABLE[1].verb, submit: VERB_TABLE[0].verb, login: VERB_TABLE[13].verb };
const FALLBACK_VERB = verb("진행", "진행하지", "진행해 주세요.");
/** 전화 대행의 승인 카드(lib/phone/tool.ts) — 버튼 글에서 고르는 동사가 아니라 카드가 직접 쓴다 */
export const CALL_VERB = "걸기";
const ALL_VERBS: ApprovalVerb[] = [...VERB_TABLE.map((row) => row.verb), ...Object.values(STEP_VERBS), verb(CALL_VERB, "걸지", "걸어 주세요."), FALLBACK_VERB];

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

/** 오른쪽 단추 글의 최대 길이(글자) — 넘으면 사이트 단추 이름 대신 동사 한 낱말 */
export const APPROVAL_BUTTON_MAX = 12;
/** 단추 이름에 쓸 수 있는 글자 — 한글 · 영문 · 숫자 · 띄어쓰기와 몇 가지 문장부호만 */
const BUTTON_TEXT = /^[가-힣A-Za-z0-9 ·.,!?&+'()/-]+$/;
/**
 * 사이트 단추 이름 → 카드 오른쪽 단추 글. 띄어쓰기를 하나로, 앞뒤 꺾쇠 · 화살표를 떼고, 짧은 글(APPROVAL_BUTTON_MAX)이고 글자가 있고
 * 민감하게 생긴 값(숫자 덩어리 · 비밀번호 모양)이 아니고 숫자가 네 개 미만일 때만. 아니면 undefined
 */
export function cleanButtonLabel(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const text = raw.replace(/\s+/g, " ").replace(/^[\s[\]<>«»‹›→←↗·|"'“”‘’]+|[\s[\]<>«»‹›→←↗·|"'“”‘’]+$/g, "").trim();
  if (!text || [...text].length > APPROVAL_BUTTON_MAX || !BUTTON_TEXT.test(text) || !/[가-힣A-Za-z]/.test(text)) return undefined;
  if ((text.match(/\d/g) ?? []).length >= 4 || secretValue(text)) return undefined;
  // 영문만인 단추는 행동 낱말(표)이 있어야 한다 — 'Add to cart' · 'Submit order' 는 되고, 명령 · 코드 같은 글은 버린다
  if (!/[가-힣]/.test(text) && !VERB_TABLE.some((row) => text.match(row.pattern))) return undefined;
  return text;
}
/**
 * 카드 오른쪽 단추 글 — 승인하면 엔진이 바로 그 사이트 단추를 누르는 카드(press)는 사이트 단추 이름 그대로(참고 앱 실측 2026-12-06 상황 2-나).
 * 손님이 직접 누르는 단추(결제 · 송금 · 탈퇴 · 서명 · 발행 — hand)는 승인해도 엔진이 누르지 않고 화면을 넘기므로 표의 동사 한 낱말(결제 카드 실측 '결제').
 * 사이트 이름을 쓸 수 없는 글이어도 동사 한 낱말(verbForButton)
 */
export const approvalButton = (label: string, reason?: string, tier: "press" | "hand" = "press"): string => (tier === "press" ? cleanButtonLabel(label) : undefined) ?? verbForButton(label, reason);

/** 한자어 행동 낱말 — 단추 이름이 이것으로 끝나면 '…하지' */
const SINO_ACTION = /(제출|결제|주문|구매|예약|신청|접수|가입|등록|삭제|탈퇴|동의|저장|확인|전송|발송|송금|이체|납부|로그인|확정|완료|추가|게시|발행|서명|해지)$/;
/**
 * 단추 글 하나 → 말 모양. 표의 동사(예전 카드 · 단계 카드 · 전화)는 표 그대로. 사이트 단추 이름이면:
 *   '…하기' · '…기'로 끝나면 '…하지' · '…지'(카트에 넣기 → 카트에 넣지) · 한자어 행동 낱말로 끝나면 '…하지'(바로 구매 → 바로 구매하지)
 *   그 밖(다음 · Add to cart)은 '[단추] 누르지'. 승인 말풍선은 '[단추] 눌러 주세요.'
 */
export function approvalWords(name: string | undefined): ApprovalVerb {
  const known = ALL_VERBS.find((item) => item.verb === name);
  if (known || !name) return known ?? FALLBACK_VERB;
  const label = cleanButtonLabel(name);
  if (!label) return FALLBACK_VERB;
  const korean = /[가-힣]기$/.test(label) ? `${label.slice(0, -1)}지` : SINO_ACTION.test(label) ? `${label}하지` : "";
  const dont = korean || `[${label}] 누르지`;
  return { verb: label, dont, yes: `[${label}] 눌러 주세요.`, notYet: `아직 ${dont} 않았어요` };
}
/** 단계 카드(열기 · 누르기 · 채우기)와 전화 카드 — 거절해도 브라우저를 닫지 않는다(그 걸음만 하지 않는다 · 전화만 걸지 않는다) */
const KEEPS_BROWSER = new Set<string>([...Object.values(STEP_VERBS).map((item) => item.verb), CALL_VERB]);
/** 이 카드의 [취소]가 브라우저를 닫고 일을 끝내는가 — 되돌리기 어려운 단추의 카드(사이트 단추 이름 · 표의 동사)면 그렇다 */
export const declineCloses = (name: string | undefined): boolean => !KEEPS_BROWSER.has(name ?? "");

/** 답한 뒤 손님 말풍선 — 거절: 되돌리기 어려운 단추 카드는 "…지 말고 브라우저를 닫아 주세요."(실측 2026-12-06 상황 2-다) · 단계 카드 · 전화는 "…지 말고 취소해 주세요."(실측 2026-12-04 명세 09) */
export function approvalSaid(name: string | undefined, chosen: "approve" | "decline"): string {
  const words = approvalWords(name);
  if (chosen === "approve") return words.yes;
  return declineCloses(name) ? `${words.dont} 말고 브라우저를 닫아 주세요.` : `${words.dont} 말고 취소해 주세요.`;
}
/**
 * 단계 카드(열기 · 누르기 · 채우기)의 [취소] 뒤 화면이 남기는 한 줄 — 그 걸음 하나만 하지 않고 일은 다른 길로 이어 간다(브라우저를 닫지 않는다 · declineCloses).
 * 2026-12-09 점검 3차 17: 'google.com를 열어 볼까요?'에 [취소]를 누르자 말 없이 일이 이어져 손님은 취소가 무엇을 했는지 몰랐다.
 * 되돌리기 어려운 단추 카드 · 전화 카드는 null(엔진의 '…않고 브라우저를 닫았어요' 한 줄 · 전화 카드 글이 그대로). 규칙 시험: scripts/rule-customer-words.test.ts
 */
export function declinedStepLine(name: string | undefined): string | null {
  const step = Object.values(STEP_VERBS).find((item) => item.verb === name);
  return step ? `알겠어요. 그 곳은 ${step.dont} 않고, 다른 길로 이어서 할게요.` : null;
}
/** [취소] 뒤 엔진의 한 줄 — 무엇을 안 했고 무엇을 닫았는지(실측 2026-12-06 상황 2-다). 사이트 이름을 모르면 브라우저만 */
export function declinedLine(name: string | undefined, site?: string): string {
  const where = site?.replace(/\s+/g, " ").trim().slice(0, 20);
  return `${approvalWords(name).dont} 않고 ${where ? `${where} ` : ""}브라우저를 닫았어요.`;
}
/** 승인받고 엔진이 그 단추를 누른 뒤의 작업 기록 한 줄(runner.ts pressApproved) — 결과 차례 · 화면이 이 꼴로 '눌렀다'를 안다 */
export const pressedStep = (label: string): string => `승인받고 '${label}' 버튼을 눌렀어요`;
/** 작업 기록 한 줄이 '승인받고 눌렀다'면 그 단추 이름 */
export function pressedLabel(text: string): string | null {
  const hit = /^승인받고 '(.{1,80})' 버튼을 눌렀어요$/.exec(text.trim());
  return hit ? hit[1] : null;
}
/** 결과 차례의 맺음 한 줄 앞말 — 무엇을 눌렀는지('[장바구니 담기]를 눌렀어요.'). 뒤에 결과 한 문장이 붙는다(lib/talk/report.ts) */
export const pressedSaid = (label: string): string => `[${label.replace(/\s+/g, " ").trim().slice(0, 40)}] 단추를 눌렀어요.`;
/** 승인했지만 엔진이 아직 누르기 전에 [멈추기]를 눌렀다 — 손님 말풍선. 무엇을(일 이름) 무엇을 누르지 말라는지(단추 이름) 둘 다 */
export function approvalCancelSaid(name: string | undefined, title?: string): string {
  const what = title?.replace(/\s+/g, " ").trim().slice(0, 30);
  const label = cleanButtonLabel(name) ?? approvalVerb(name).verb;
  return `${what ? `'${what}' — ` : ""}승인한 [${label}] 누르지 말고 브라우저를 닫아 주세요.`;
}
/** 이미 누른 뒤에 [멈추기]를 눌렀을 때 한 줄 */
export const APPROVAL_TOO_LATE = "이미 눌러서 되돌릴 수 없어요.";
/** declinedLine 이 만든 한 줄인가 — 결과 차례가 AI 없이 그대로 전한다(lib/talk/report.ts) */
export const isDeclinedLine = (text: string) => /^\S.{0,40} 않고 .{0,24}브라우저를 닫았어요\.$/.test(text.replace(/\s+/g, " ").trim());
/**
 * 이름–값 목록 맨 끝의 상태 줄 — 사이트 단추 카드: "[단추] 누르기 직전에서 멈춰 두었어요"(실측 2026-12-06 상황 2-나) ·
 * 표의 동사(예전 카드 · 단계 카드 · 전화): "제출 전 대기 중 (아직 제출하지 않았어요)"(실측 2026-12-04 명세 09)
 */
export function approvalStatusPair(name: string | undefined): ApprovalPair {
  const known = ALL_VERBS.find((item) => item.verb === name);
  const label = known ? undefined : cleanButtonLabel(name);
  if (label) return { name: "상태", value: `[${label}] 누르기 직전에서 멈춰 두었어요` };
  const words = approvalVerb(name);
  return { name: "상태", value: `${words.verb} 전 대기 중 (${words.notYet})` };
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

/** 지금 화면에서 채워진 칸 → 이름–값 목록(엔진이 승인 카드를 열 때). 민감한 칸 · 값은 넣지 않는다 */
export function approvalPairs(elements: readonly ScreenElement[] | undefined): ApprovalPair[] {
  const out: ApprovalPair[] = [];
  for (const el of elements ?? []) {
    if (out.length >= APPROVAL_MAX_PAIRS) break;
    if (!["input", "textarea", "select"].includes(el.kind) || el.submit) continue;
    if (el.kind === "input" && NOT_TEXT.has((el.inputType ?? "text").toLowerCase())) continue;
    if (SECRET_AUTOCOMPLETE.test(el.autocomplete ?? "") || SECRET_NAME.test(`${el.name ?? ""} ${el.autocomplete ?? ""}`)) continue;
    const pair = cleanPair(el.label || el.name || "", el.value ?? "");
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
/** 바깥에서 온 단추 글 — 표에 있는 동사, 또는 사이트 단추 이름 모양(cleanButtonLabel)만 */
export const cleanApprovalVerb = (raw: unknown): string | undefined => (typeof raw === "string" && ALL_VERBS.some((item) => item.verb === raw) ? raw : cleanButtonLabel(raw) === raw ? (raw as string) : undefined);
/** 바깥에서 온 사이트 줄 — 주소 모양(호스트 + 경로)만, 60자 */
export const cleanApprovalSite = (raw: unknown): string | undefined => (typeof raw === "string" && /^[a-z0-9.-]+(:\d{2,5})?(\/[^\s?#]*)?$/i.test(raw.replace(/…$/, "")) ? raw.slice(0, 60) : undefined);
/**
 * 카드 본문 아래 원본 링크 줄(파란 밑줄 — 참고 앱 실측 2026-12-06 상황 2-나 screens 762) — 주소 줄(cleanApprovalSite)이 웹 주소 모양일 때만 https 로.
 * 전화 카드(번호) · 주소가 아닌 글은 링크가 없다. 물음표 · # 뒤는 주소 줄에서 이미 버렸다(손님 정보가 섞이지 않는다)
 */
export function approvalLink(site: unknown): string | undefined {
  const clean = cleanApprovalSite(site);
  if (!clean || clean.endsWith("…")) return undefined;
  const host = clean.split("/")[0].replace(/:\d+$/, "");
  return /^([a-z0-9-]+\.)+[a-z]{2,}$/i.test(host) ? `https://${clean}` : undefined;
}
/** 승인 카드 제목 앞의 이모지 — 이모지 한 개(합친 이모지 · 피부색 포함)만. 글자 · 여러 개는 버린다 */
export const cleanApprovalEmoji = (raw: unknown): string | undefined => {
  if (typeof raw !== "string") return undefined;
  const one = raw.trim();
  return one.length <= 12 && /^(\p{Extended_Pictographic}|\p{Regional_Indicator}{2})(️|⃣|\p{Emoji_Modifier}|‍\p{Extended_Pictographic}️?)*$/u.test(one) ? one : undefined;
};
