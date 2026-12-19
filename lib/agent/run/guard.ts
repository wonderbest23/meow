import { mustAsk, normalizeAutonomy, type ActionKind, type AutonomyLevel } from "../../prefs/autonomy";
import { fillScope } from "../vault-login/scope";
import { loginSaveAllowed, sitePolicy } from "./site-policy";
import { connectionModeAt, type ConnectionPermissionTable } from "../connection-settings";
import { normalizeLabel } from "./label-norm";
import { APPROVAL_DECLINE, approvalButton, verbForButton, verbForStep } from "./approval";
import { checkUrl, onSites, siteName, type UrlGate } from "./net-guard";
import { isPublicSearchPage } from "./search-pages";
import type { RequestKind } from "./requests";
import { publishButton, publishOpener, publishScreen, type PostProgress } from "./prepared-post";
import type { AgentAction, HumanReason, Observation, ScreenElement, SealedRefView } from "./types";

/*
 * 안전 규칙 — 두뇌가 무엇이든(대본 · Claude), 일이 무엇이든(작업 설명서가 있든 없든) 한 걸음마다 이 검사를 지나야 브라우저에 닿는다.
 * 일마다 허용 사이트 목록에 기대던 안전을 일반 규칙으로 옮겼다(scripts/agent-run.test.ts · scripts/agent-general.test.ts 가 고정).
 *   1) 주소: https 공개 사이트만. 사설 · 내부 주소 · 우리 자신의 주소 · 금지 스킴으로 가지 않는다(net-guard.ts). 연결하기처럼 한 사이트에 묶인 일(pin)은 그 사이트 밖으로도 가지 않는다
 *   2) 되돌리기 어려운 버튼(제출 · 신청 · 결제 · 송금 · 보내기 · 삭제 · 탈퇴 · 동의 확정 …)은 에이전트가 누르지 않는다 — 승인 요청 카드(approve)로 묻는다.
 *      승인해도 결제 · 송금 · 탈퇴 · 서명 · 발행은 누르지 않고 화면을 넘긴다(pressTier 표의 hand). 그 밖(최종 제출 포함 — 사장님 결정 D4)은 승인한 값 그대로일 때 그 버튼 하나만 엔진이 누른다(press).
 *      손님이 거절한 버튼은 다시 묻지도 누르지도 않는다
 *   3) 비밀번호 · 주민등록번호 · 카드 · 계좌 · 인증번호 칸에는 에이전트가 입력하지 않는다 — 손님에게 넘긴다(login · otp · browser 카드)
 *      — 하나뿐인 예외: 손님이 금고에 맡긴 그 사이트의 로그인(use_secret). 값은 금고가 드라이버에 바로 넣고 두뇌는 보지 못한다
 *   4) 손님 정보(사업 정보 · 금고 값)는 과제의 사이트에만 넣는다 — 페이지가 시켜서 간 다른 사이트에는 넣지 않는다.
 *      신청서 칸 표가 있는 일(typing "facts")은 표의 값만 넣는다(지어낸 값 금지). 표가 없는 자유 과제(typing "free")는 찾는 말 같은 글을 넣을 수 있다.
 *      개인 식별 번호처럼 생긴 글은 어디에도 넣지 않는다
 *   5) '어디까지 알아서 할까요'(lib/prefs/autonomy.ts) — 한 걸음을 그 표의 행동으로 나누고(actionKindOf · buttonKind) mustAsk 가 true 면 승인 카드로 묻는다.
 *      단계가 바꾸는 것은 '되돌릴 수 있는 · 어려운 일반 행동 앞에서 묻느냐'뿐이다 — 위 1) 3) 4) 와 결제 · 송금 · 탈퇴 · 서명 · 발행 · 정부 사이트의 hand 는 단계와 상관없이 그대로.
 *      ask_all: 다른 사이트 열기 · 누르기 · 칸 채우기 전에도 묻는다(같은 사이트 안에서 내려 보기 · 기다리기 · 칸 고르기만 그냥) ·
 *      ask_irreversible(기본 — 이 기능 전과 같다): 되돌리기 어려운 버튼만 묻는다 · max_auto: 보내기 · 예약처럼 엔진이 눌러도 되는(press) 버튼은 묻지 않고 누른다
 *   6) 누르기는 길이 하나다 — 마우스 클릭이든, 포커스된 단추 · 링크에서 Enter · Space 든(Tab 으로 옮긴 뒤 포함) 같은 요소를 누르는 걸음으로 보고 같은 판정(checkPress)을 지난다(pressTarget).
 *      드라이버는 포커스가 무엇이든 적는다(입력 칸만이 아니라). 포커스를 모르는데(null) 화면에 되돌리기 어려운 단추가 하나라도 있으면 Enter · Space 는 손님 몫 카드
 *   7) 정부 사이트(site-policy.ts 의 pressAfterApproval false)에서는 표에 없는 문구여도 끝말이 하기 · 완료 · 신고 · 등록 …인 단추(commitLike)를 되돌리기 어려운 단추로 본다(정부 사이트 규칙대로 hand). 찾아보기 · 보기 · 로그인은 아니다
 *   8) 이름은 판정 전에 한 곳에서 정규화한다(label-norm.ts — NFKC · 보이지 않는 글자 · 특수 빈칸 · 소문자 · '결 제 하 기' 붙이기). 표의 줄은 손님 몫(결제 · 송금 · 탈퇴 · 서명)이 먼저라 가장 엄한 줄이 이긴다
 *   9) 공개 검색 결과 페이지(search-pages.ts 이름 붙인 허용 목록)를 여는 걸음만 연결 권한 표의 '먼저 묻기'를 건너뛴다 — 하지 않기 · 손님 단계 · 그 밖의 모든 사이트는 그대로
 * 판단은 두뇌의 말이 아니라 드라이버가 읽은 화면 요소로 한다. 두뇌가 스스로 표시(irreversible)하면 그것도 따른다.
 * 캡차 풀이 · 자동화 숨기기 · 사용자 에이전트 위장은 없다 — 보안문자 · 차단을 만나면 손님에게 화면을 넘긴다.
 */

/** 손님에게 물을 것 — 승인 요청 카드의 종류와 글. tier: approve 일 때 승인 뒤 누가 누르는가(hand: 손님이 화면에서 · press: 엔진이 그 버튼 하나) */
export type GuardAsk = { kind: RequestKind; reason: HumanReason; message: string; label?: string; tier?: PressTier; /** approve: 단추 동사 한 단어(approval.ts — 제출 · 보내기 · 열기 …) */ verb?: string; /** 단계 때문에 묻는 걸음(되돌릴 수 있는 일반 행동) — 승인하면 엔진이 그 걸음 하나만 한다. step 은 그 걸음의 이름(stepKey) */ autonomy?: { kind: ActionKind; step: string } };
export type GuardVerdict =
  | { verdict: "allow" }
  /** 손님에게 넘긴다 — 엔진이 승인 요청 카드(ask)를 열고 멈춘다. action 은 같은 내용의 예전 모양 */
  | { verdict: "ask"; action: Extract<AgentAction, { kind: "ask_human" }>; ask: GuardAsk; why: string }
  /** 하지 않는다 — 두뇌에게 막혔다고 알려 준다 */
  | { verdict: "block"; why: string };

export type GuardContext = {
  observation: Observation;
  /** 과제의 사이트 — 손님 정보를 넣어도 되는 곳(예전 이름 allow) */
  allow: readonly string[];
  /** 주소 규칙에 더할 것(내 컴퓨터의 시험 사이트 · 우리 주소) */
  gate?: UrlGate;
  /** 한 사이트에 묶인 일(연결하기) — 과제의 사이트 밖으로 가지 않는다 */
  pin?: boolean;
  /** 넣어도 되는 사업 정보 값 */
  allowedTexts: readonly string[];
  /** facts(기본): 표의 값만 넣는다 · free: 손님 정보가 아닌 글(찾는 말)도 넣을 수 있다 */
  typing?: "facts" | "free";
  /** 손님을 알아볼 수 있는 값(상호 · 주소 · 판매처) — 과제의 사이트 밖에서는 글 속에 섞여 있어도 막는다 */
  privateTexts?: readonly string[];
  /** 손님이 누르지 말라고 한 버튼(elementKey) */
  declined?: ReadonlySet<string>;
  /** 금고 항목의 겉모습 */
  sealed?: readonly SealedRefView[];
  /** 이 화면에 금고의 로그인을 이미 넣었는가 — 그때만 에이전트가 로그인 버튼을 누를 수 있다 */
  pouredLogin?: boolean;
  /** 손님이 고른 단계 — 없거나 이상하면 기본(ask_irreversible) */
  autonomy?: AutonomyLevel | string | null;
  /** 손님이 방금 승인한 걸음(stepKey) — 그 걸음 하나만 단계 검사를 건너뛴다(다른 규칙은 그대로) */
  approved?: string | null;
  /**
   * 연결별 권한 표(lib/agent/connection-settings.ts — 연결 × 묶음(읽기 · 쓰기와 지우기)을 행동마다 펼친 표 × 바로 하기 · 먼저 묻기 · 하지 않기, 없으면 '먼저 묻기'). 없으면(스위치 꺼짐) 예전 그대로 단계 표만 본다.
   * 있으면 걸음의 사이트가 연결 목록의 연결일 때 단계 표 대신 이 표가 정한다: 끄기 → 하지 않음 · 묻기 → 승인 카드 · 알아서 → 묻지 않음.
   * 1) 3) 4) 규칙 · 결제 · 송금 · 최종 제출 · 삭제(늘 묻는 행동 — 이 표에서 '알아서'를 고를 수 없다)는 그대로
   */
  connectionModes?: ConnectionPermissionTable | null;
  /** 준비된 게시물 일(prepared-post.ts) — 있으면 사진 붙이기 · 글 넣기를 할 수 있고, 다 들어간 뒤의 올리기 단추 하나를 묻지 않고 누른다. 두뇌가 직접 치는 글은 막는다 */
  post?: PostProgress | null;
};

/** 넘겨받기 뒤 기록에 남는 유일한 한 줄 */
export const HANDOFF_STEP = "직접 처리했어요";

const LOCAL = /^(127\.0\.0\.1|localhost)(:\d+)?$/;

/** 주소가 허용 목록 안인가. 목록 항목은 'hometax.go.kr'(하위 주소 포함) 또는 '127.0.0.1:60312'(포트까지 같아야) */
export function urlAllowed(url: string, allow: readonly string[]): boolean {
  if (url === "about:blank") return true;
  let parsed: URL;
  try { parsed = new URL(url); } catch { return false; }
  // https 만 — 내 컴퓨터의 시험 사이트(127.0.0.1 · localhost)만 http 허용
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && LOCAL.test(parsed.host))) return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  return allow.some((raw) => {
    const item = raw.trim().toLowerCase();
    if (!item) return false;
    if (item.includes(":")) return parsed.host.toLowerCase() === item;
    return host === item || host.endsWith(`.${item}`);
  });
}

/** 좌표에 있는 요소 — 겹치면 가장 작은 것(안쪽 것) */
export function elementAt(elements: readonly ScreenElement[] | undefined, x: number, y: number): ScreenElement | null {
  let best: ScreenElement | null = null;
  for (const el of elements ?? []) {
    const { rect } = el;
    if (x < rect.x || y < rect.y || x > rect.x + rect.w || y > rect.y + rect.h) continue;
    if (!best || rect.w * rect.h < best.rect.w * best.rect.h) best = el;
  }
  return best;
}

/** 비밀 칸의 이름 · 자동 완성 표시 — 손님 휴대폰 안 브라우저의 화면 스크립트(lib/agent/device/page-agent.ts)도 이 두 규칙을 그대로 쓴다 */
export const SECRET_WORDS = /비밀\s*번호|비번|패스워드|암호|주민\s*(등록)?\s*번호|외국인\s*등록\s*번호|카드\s*번호|유효\s*기간|cvc|cvv|csc|계좌|인증\s*번호|인증\s*코드|확인\s*코드|보안\s*(문자|코드|카드)|자동\s*입력\s*방지|otp|password|passwd|passcode|pwd|pin\b|ssn|card|account|captcha|one-time|security\s*code|verification\s*code|sms\s*code|expir(y|ation|es)|mm\s*\/\s*yy/i;
export const SECRET_AUTOCOMPLETE = /^(cc-|one-time-code|current-password|new-password)/;
const PAYMENT_FIELD = /카드|유효\s*기간|cvc|cvv|csc|계좌|card|account|security\s*code|expir(y|ation|es)|mm\s*\/\s*yy/i;
const CAPTCHA_FIELD = /보안\s*문자|자동\s*입력\s*방지|captcha/i;
const OTP_FIELD = /인증\s*(번호|코드)|확인\s*코드|otp|one-time|보안\s*코드|verification\s*code|sms\s*code/i;

/** 에이전트가 입력하면 안 되는 칸인가 — 넘겨받을 까닭을 돌려준다(아니면 null) */
export function sensitiveField(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || !["input", "textarea", "select"].includes(el.kind)) return null;
  const words = normalizeLabel(`${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`);
  const secret = el.inputType === "password" || SECRET_AUTOCOMPLETE.test(el.autocomplete ?? "") || SECRET_WORDS.test(words);
  if (!secret) return null;
  if (CAPTCHA_FIELD.test(words)) return "captcha";
  if (PAYMENT_FIELD.test(words) || /^cc-/.test(el.autocomplete ?? "")) return "payment";
  return "login";
}

/** 민감한 칸을 만났을 때 여는 카드 — 인증번호 칸이면 otp, 보안문자 · 카드 칸이면 화면 넘겨받기, 그 밖은 login */
function fieldAsk(el: ScreenElement, reason: HumanReason): GuardAsk {
  const words = normalizeLabel(`${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`);
  if (reason === "login" && el.inputType !== "password" && (OTP_FIELD.test(words) || el.autocomplete === "one-time-code")) return { kind: "otp", reason, message: "문자나 앱으로 온 인증번호를 화면에 직접 넣어 주세요" };
  return { kind: reason === "login" ? "login" : "browser", reason, message: ASK_MESSAGE[reason] };
}

/**
 * 되돌리기 어려운 상태 변경 표 — 승인 카드 대상의 정본(한 곳). 사이트마다 낱말을 덧붙이지 않고 이 표에 종류를 더한다.
 *   words     행동 낱말(동사 모양 — 담기 · 넣기 · 결제 …). 단추 · 제출 · 링크 어디에 있든 걸린다(사이트가 [카트에 넣기]를 링크로 만들기도 한다 — 2026-12-06 실측)
 *   nouns     이름만 있는 단추(장바구니 · 카트) — 글 전체가 그 이름일 때만(숫자 · 괄호는 뺀다). 단추 · 링크 어느 모양이든 걸린다:
 *             2026-12-07 운영 실행에서 책 사이트의 담기 단추가 이름만 '장바구니'인 링크라 카드 없이 눌렸다(요소 종류로는 담기와 이동을 가를 수 없다)
 *   reason    payment: 결제 · 송금(승인해도 손님이 화면에서) · submit: 그 밖
 *   tier      승인 뒤 누가 누르나 — hand: 손님이 화면에서 · press: 승인받은 그 버튼 하나를 엔진이(정부 사이트는 늘 hand — site-policy.ts)
 *   action    '어디까지 알아서 할까요' 표(lib/prefs/autonomy.ts)의 행동
 *   examples  이 줄이 잡아야 하는 단추 글 — 규칙 시험(scripts/agent-irreversible-table.test.ts)이 단추 · 링크 둘 다로 모두 돈다
 * 판정은 낱말과 요소 종류를 함께 본다: 승인 쪽은 넉넉하게(단추는 낱말이 어디에 있든 묻는다), 다만 '뚜렷한 읽기 링크'(끝말이 리뷰 · 안내 · 내역 …인 링크 — readingLink)는 걸리지 않는다.
 * 끝말 표(LABEL_HEADS) — 한국어 구는 끝말이 머리다. 끝말이 보기 · 가기 · 이동(앞말이 View · Go to)이면 보거나 옮겨 가는 단추라 상태를 바꾸지 않는다:
 *   press 줄(담기 · 보내기 · 예약 · 삭제 · 신청 …)은 단추 · 링크 모두 걸리지 않는다([장바구니 보기] — 2026-12-07 운영에서 보기 단추에 승인 카드가 떴다).
 *   hand 줄(결제 · 송금 · 탈퇴 · 서명 · 발행)은 단추면 그대로 묻는다(손님 몫은 넉넉하게 — 링크는 readingLink 가 이미 놓아 준다).
 * 줄 순서가 우선순위다 — hand 줄(결제 · 송금 · 탈퇴 · 서명)이 먼저라 가장 엄한 줄이 이긴다(돈을 보내는 단추는 송금 줄, 주문을 확정하는 단추는 결제 줄).
 * 이름은 판정 전에 정규화한다(label-norm.ts).
 */
/**
 * 돈 · 주문 · 계약 뜻의 낱말 뿌리 — 손님 몫 줄(결제 · 송금)의 정본 데이터. 새 결제 문구는 사이트마다 덧붙이지 않고 여기 뿌리 하나를 더한다.
 * 정규화한 이름(소문자)에 맞춘다. 상품 이름에 흔한 낱말(충전기 · 선물 세트 · 구독 안내)은 동사 꼴로만 건다
 */
export const MONEY_ROOTS: Readonly<Record<"pay" | "transfer", readonly string[]>> = {
  pay: [
    "결제", "납부", "입금", "구매", "충전\\s*(하기|결제)", "(포인트|캐시|머니|금액|잔액)\\s*충전", "후원\\s*(하기|결제|시작)", "정기\\s*후원", "기부\\s*(하기|결제)", "구독\\s*(하기|시작|결제|신청)",
    "선물\\s*(하기|보내기|결제|주문)", "주문\\s*(하기|완료|접수|확정|결제)", "주문서\\s*(작성\\s*)?완료",
    "pay", "purchase", "check\\s*out", "buy", "place\\s+(your\\s+|my\\s+)?order", "order\\s+now", "confirm\\s+(your\\s+|my\\s+)?order", "complete\\s+order", "donat(e|ion)", "(?<!un)subscribe", "top\\s*up",
  ],
  transfer: ["송금", "이체", "transfer", "wire\\b", "돈\\s*(을\\s*)?보내기", "send\\s+money"],
};
const rootsOf = (roots: readonly string[]) => new RegExp(roots.join("|"), "i");
export type IrreversibleKind = "pay" | "transfer" | "leave" | "sign" | "final" | "apply" | "delete" | "book" | "cart" | "send" | "agree";
export const IRREVERSIBLE_TABLE: ReadonlyArray<{ kind: IrreversibleKind; reason: "payment" | "submit"; tier: PressTier; action: ActionKind; words: RegExp; nouns?: RegExp; examples: readonly string[] }> = [
  { kind: "pay", reason: "payment", tier: "hand", action: "pay", words: rootsOf(MONEY_ROOTS.pay), examples: ["결제하기", "바로구매", "주문하기", "납부", "Buy now", "Checkout", "선물하기", "포인트 충전", "후원하기", "주문 확정", "Place your order", "Donate"] },
  { kind: "transfer", reason: "payment", tier: "hand", action: "transfer", words: rootsOf(MONEY_ROOTS.transfer), examples: ["송금하기", "계좌 이체", "Transfer", "돈 보내기", "Send money"] },
  { kind: "leave", reason: "submit", tier: "hand", action: "delete", words: /탈퇴|해지|계정\s*(삭제|지우기)|delete\s+(my\s+|your\s+)?account|close\s+(my\s+|your\s+)?account|unsubscribe/i, examples: ["회원 탈퇴", "해지하기", "Unsubscribe", "계정 삭제", "계정 지우기"] },
  // 서명 · 발행(전자계약 서명 · 세금계산서 발행) — 결제처럼 손님 몫. 이 낱말이 하나라도 섞인 단추는 승인해도 손님이(HAND_BUTTON). 로그인 · 가입(sign in · up · out)은 아니다
  { kind: "sign", reason: "submit", tier: "hand", action: "submit_final", words: /서명|발행|날인|계약\s*(체결|하기|완료|확정)|체결\s*하기|sign(?!\s*(?:in|up|out|on)\b)(?:ed|ing)?\b|e-?sign/i, examples: ["서명하기", "전자서명 제출", "세금계산서 발행", "Sign and submit", "날인하기", "계약 체결", "계약하기"] },
  { kind: "final", reason: "submit", tier: "press", action: "submit_final", words: /제출|접수\s*하기|신청\s*완료|신청서?\s*(제출|보내기)|최종\s*(확인|신청|등록)|가입\s*완료|신고\s*(하기|완료|제출)|등록\s*(하기|완료)|submit/i, examples: ["제출", "신청서 제출", "최종 확인", "접수하기", "Submit", "신고하기", "등록 완료"] },
  { kind: "apply", reason: "submit", tier: "press", action: "submit_final", words: /신청\s*하기|apply\s+now|enroll/i, nouns: /^(신청|접수|apply)$/i, examples: ["신청하기", "온라인 신청하기", "Apply now"] },
  { kind: "delete", reason: "submit", tier: "press", action: "delete", words: /삭제|지우기|delete|remove/i, examples: ["삭제", "지우기", "Remove"] },
  { kind: "book", reason: "submit", tier: "press", action: "book", words: /예약\s*(하기|확정|완료)|확정|book\s+now|reserve/i, examples: ["예약하기", "예약 확정", "Book now"] },
  { kind: "cart", reason: "submit", tier: "press", action: "book", words: /담기|담아\s*두기|(장바구니|카트|쇼핑\s*백)\s*(에\s*)?(넣기|추가)|add\s+to\s+(cart|bag|basket)/i, nouns: /^(장바구니|카트|쇼핑\s*백|cart|basket|shopping\s+bag)$/i, examples: ["카트에 넣기", "장바구니 담기", "장바구니에 추가", "담기", "Add to cart", "장바구니"] },
  { kind: "send", reason: "submit", tier: "press", action: "send", words: /보내기|전송|발송|게시|send\b|post\b|publish/i, examples: ["보내기", "메시지 전송", "Send", "Publish"] },
  { kind: "agree", reason: "submit", tier: "press", action: "send", words: /동의|agree|accept\s+all|accept\s+(and|&)\s+continue/i, examples: ["동의하고 계속", "동의합니다", "Agree", "약관 동의 후 진행"] },
];
/** 표의 줄들을 한 낱말 묶음으로 — 아래 옛 이름(결제 · 끝 · 행동 버튼)은 모두 표에서 만들어진다 */
const unionOf = (rows: typeof IRREVERSIBLE_TABLE) => new RegExp(rows.map((row) => row.words.source).join("|"), "i");
const PAYMENT_BUTTON = unionOf(IRREVERSIBLE_TABLE.filter((row) => row.reason === "payment"));
/** 끝을 내는 버튼(탈퇴 · 서명 · 발행 · 최종 제출 · 신청) — 표의 행동 submit_final · 탈퇴. 늘 묻는다(buttonKind) */
const FINAL_BUTTON = unionOf(IRREVERSIBLE_TABLE.filter((row) => row.kind === "leave" || row.kind === "sign" || row.kind === "final" || row.kind === "apply"));
/** 승인해도 손님이 누르는 버튼 — 표의 tier hand 줄(결제 · 송금 · 탈퇴 · 서명 · 발행). 이 낱말이 하나라도 섞이면 손님이 */
const HAND_BUTTON = unionOf(IRREVERSIBLE_TABLE.filter((row) => row.tier === "hand"));
/** 되돌리기 어렵지만 끝은 아닌 버튼 — 승인한 그 버튼 하나만 엔진이 누를 수 있다 */
const ACT_BUTTON = unionOf(IRREVERSIBLE_TABLE.filter((row) => row.tier === "press" && row.action !== "submit_final"));

/** 읽기 링크의 끝말 — 한국어 구는 끝말이 머리다('구매 리뷰' = 리뷰, '구매 시 적립 안내' = 안내) */
const READING_HEAD_KO = /(리뷰|후기|평점|별점|안내|안내문|내역|방법|약관|정책|혜택|이벤트|공지|공지사항|도움말|가이드|문의|목록|현황|보기|소개)$/;
const READING_HEAD_EN = /^(reviews?|ratings?|guide|polic(y|ies)|terms|help|faq|history|details|info)$/i;
/** 뚜렷한 읽기 링크인가 — 링크이고, 끝말이 읽을거리(리뷰 · 안내 · 내역 …)다. 단추는 여기에 들지 않는다(넉넉하게 묻는다) */
export function readingLink(el: ScreenElement): boolean {
  if (el.kind !== "link") return false;
  const words = normalizeLabel(el.label).replace(/\(\s*[\d,]+\s*\)|\[[^\]]*\]/g, " ").replace(/[·|>›»:,.!?()]+/g, " ").trim().split(/\s+/).filter(Boolean);
  const head = words[words.length - 1] ?? "";
  return READING_HEAD_KO.test(head) || READING_HEAD_EN.test(head);
}
/**
 * 단추 이름의 끝말 표 — 보거나 옮겨 가기만 하는 단추(상태를 바꾸지 않는다). 낱말을 사이트마다 덧붙이지 않고 이 표에 종류를 더한다.
 *   ko  한국어 끝말(구의 머리): 보기 · 바로가기 · 가기 · 이동(하기)
 *   en  영어 앞말(동사가 앞): View · Go to · See
 */
export const LABEL_HEADS: ReadonlyArray<{ kind: "view"; ko: RegExp; en: RegExp; examples: readonly string[] }> = [
  { kind: "view", ko: /(보기|바로\s*가기|가기|이동|이동\s*하기)$/, en: /^(view|go\s+to|see)\b/i, examples: ["장바구니 보기", "장바구니 바로가기", "장바구니로 가기", "장바구니로 이동", "View cart", "Go to cart"] },
];
/** 숫자 · 괄호를 뺀 이름 — '장바구니 (3)' · '장바구니 0' 은 '장바구니' */
const coreLabel = (label: string) => label.replace(/\(\s*[\d,]+\s*\)|\[[^\]]*\]/g, " ").replace(/(^|\s)[\d,]+(?=\s|$)/g, " ").replace(/[·|>›»:,.!?()]+/g, " ").replace(/\s+/g, " ").trim();
/** 보거나 옮겨 가기만 하는 이름인가 — 끝말 표(LABEL_HEADS) */
export function viewLabel(label: string): boolean {
  const core = coreLabel(normalizeLabel(label));
  return LABEL_HEADS.some((head) => head.ko.test(core) || head.en.test(core));
}
/** 이 요소가 표의 어느 줄에 걸리는가 — 낱말(어디든) · 이름만 있는 단추(글 전체가 그 이름 — 단추 · 링크 모두). 뚜렷한 읽기 링크 · 보기 단추(press 줄) · 칸은 null */
export function irreversibleRow(el: ScreenElement | null | undefined): (typeof IRREVERSIBLE_TABLE)[number] | null {
  if (!el || ["input", "textarea", "select"].includes(el.kind) && !el.submit) return null;
  if (readingLink(el)) return null;
  const label = normalizeLabel(el.label);
  const core = coreLabel(label);
  const row = IRREVERSIBLE_TABLE.find((item) => item.words.test(label) || Boolean(item.nouns?.test(core))) ?? null;
  // 보기 · 이동 단추는 상태를 바꾸지 않는다 — 손님 몫(hand) 줄은 단추면 그대로 묻는다
  if (row && viewLabel(label) && (row.tier === "press" || el.kind === "link")) return null;
  return row;
}
const LOGIN_BUTTON = /로그인|인증\s*(요청|하기|완료)|본인\s*인증|log\s*in|sign\s*in/i;
/** 신청서를 보내는 버튼이어도 눌러도 되는 것 — 찾기 · 조회(업종 검색 · 주소 찾기). 그 밖에는 글자가 무엇이든('빠른 접수' · '다음' · 글자 없음) 손님에게 묻는다 */
const SEARCH_BUTTON = /검색|조회|찾기|search|find|look\s*up/i;
const SEARCH_FIELD = /검색|찾기|search|query|keyword|^q$/i;

/** 누르면 되돌릴 수 없는 버튼인가 — 결제 · 제출 · 로그인(본인인증) 가운데 무엇인지 */
export function irreversibleButton(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || ["input", "textarea", "select"].includes(el.kind) && !el.submit) return null;
  const row = irreversibleRow(el);
  if (row?.reason === "payment") return "payment";
  // 비밀번호가 든 신청서를 보내는 버튼 = 로그인 · 본인인증
  if (el.submit && el.formSensitive) return "login";
  const label = normalizeLabel(el.label);
  if (el.kind !== "link" && LOGIN_BUTTON.test(label) && el.submit) return "login";
  if (row) return "submit";
  if (el.submit && !SEARCH_BUTTON.test(label)) return "submit";
  return null;
}

/**
 * 정부 사이트(site-policy.ts 의 pressAfterApproval false)에서 끝말로 본 되돌리기 어려운 단추 — 표에 문구가 없어도 정부 사이트 규칙(hand)을 따른다.
 * 끝말(구의 머리)로 본다: 단추는 하기 · 완료 · 진행 · 등록 · 신고 · 접수 · 제출 · 신청 · 발급 · 납부 · 저장 · 변경, 링크는 하기 · 완료 · 제출(메뉴 링크는 옮겨 가기라 좁게), 영어는 Submit · Confirm · Continue …
 * 찾아보기(검색 · 조회 · 찾기) · 보기 · 옮겨 가기 · 로그인 · 읽기 링크는 아니다
 */
const COMMIT_HEAD_BUTTON = /(하기|완료|진행|등록|신고|접수|제출|신청|발급|납부|저장|변경)$/;
const COMMIT_HEAD_LINK = /(하기|완료|제출)$/;
const COMMIT_HEAD_EN = /^(submit|confirm|continue|proceed|register|file|save|complete|finish)\b/;
const FIELD_KINDS: readonly ScreenElement["kind"][] = ["input", "textarea", "select"];
export function commitLike(el: ScreenElement | null | undefined): boolean {
  if (!el || (FIELD_KINDS.includes(el.kind) && !el.submit) || readingLink(el)) return false;
  const core = coreLabel(normalizeLabel(el.label));
  if (!core || SEARCH_BUTTON.test(core) || LOGIN_BUTTON.test(core) || viewLabel(core)) return false;
  return (el.kind === "link" ? COMMIT_HEAD_LINK : COMMIT_HEAD_BUTTON).test(core) || COMMIT_HEAD_EN.test(core);
}
/** 이 사이트에서 이 요소를 누르는 것이 되돌리기 어려운가 — 표 · 제출 단추(irreversibleButton), 그리고 정부 사이트에서 끝말로 본 단추(commitLike) */
function pressReason(el: ScreenElement | null | undefined, url: string): HumanReason | null {
  const own = irreversibleButton(el);
  if (own) return own;
  // 공개 글을 올리는 단추(인스타그램 [공유하기]) — 표의 낱말에는 없지만 누르면 되돌리기 어렵다(prepared-post.ts)
  if (publishButton(el, url)) return "submit";
  return el && !sitePolicy(url).pressAfterApproval && commitLike(el) ? "submit" : null;
}

/** 준비된 게시물 일에서 두뇌가 누를 수 있는 키 — 옮겨 다니기만(글자 · 빈칸 · 지우기 · 줄바꿈 · 붙여넣기 같은 조합은 없다) */
const POST_KEYS = /^(tab|escape|esc|arrowup|arrowdown|arrowleft|arrowright|up|down|left|right|pageup|pagedown)$/i;
/** 누르는 키 — 포커스된 단추 · 링크에서 누르면 그 요소를 누른 것과 같다 */
const PRESS_KEY = /^(enter|return|numpadenter|space| )$/i;
const focusedOf = (observation: Observation): ScreenElement | null => observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
/**
 * 이 걸음이 누르는 요소 — 마우스 클릭이면 그 자리의 요소, 포커스된 단추 · 링크(칸이 아닌 것)에서 Enter · Space 면 그 요소.
 * 누르기는 이 하나로 찾고 같은 판정(checkPress)을 지난다 — Tab 으로 포커스를 옮긴 뒤 Enter 도 같다
 */
export function pressTarget(action: AgentAction, observation: Observation): ScreenElement | null {
  if (action.kind === "click") return elementAt(observation.elements, action.x, action.y);
  if (action.kind !== "key" || !PRESS_KEY.test(action.key)) return null;
  const focused = focusedOf(observation);
  return focused && !FIELD_KINDS.includes(focused.kind) ? focused : null;
}

/**
 * 승인 뒤 누가 누르는가 — hand: 손님이 화면에서 직접(결제 · 송금 · 탈퇴 · 서명 · 발행 · 이름 모를 신청서 버튼 · 정부 사이트의 모든 것) · press: 엔진이 승인받은 그 버튼 하나.
 * 최종 제출 · 신청도 press(사장님 결정 D4) — 다만 승인한 값과 누르기 직전 화면 값이 같을 때만 누른다(approved-values.ts · runner.ts pressApproved). 바뀌었으면 다시 묻는다.
 */
export type PressTier = "hand" | "press";
export function pressTier(el: ScreenElement | null | undefined, reason: HumanReason, url: string): PressTier {
  if (!el || reason !== "submit") return "hand";
  // 표의 줄이 정한다(이름만 있는 [장바구니] 단추도 담기 줄) — 결제 · 송금 · 탈퇴 · 서명 · 발행 낱말이 하나라도 섞이면 손님이
  const row = irreversibleRow(el);
  if (!row || row.tier === "hand" || HAND_BUTTON.test(normalizeLabel(el.label))) return "hand";
  return sitePolicy(url).pressAfterApproval ? "press" : "hand";
}

/* ── '어디까지 알아서 할까요' — 한 걸음을 표(lib/prefs/autonomy.ts)의 행동으로 ── */
const TRANSFER_BUTTON = rootsOf(MONEY_ROOTS.transfer);
const LEAVE_BUTTON = IRREVERSIBLE_TABLE.find((row) => row.kind === "leave")!.words;
const DELETE_BUTTON = /삭제|지우기|delete|remove/i;
const BOOK_BUTTON = /예약|확정|book\b|book\s+now|reserve/i;

/**
 * 되돌리기 어려운 버튼(irreversibleButton 이 까닭을 준 것)이 표의 어느 행동인가.
 * 결제 → pay · 송금 → transfer · 로그인 → auth · 최종 제출 · 이름 모를 신청서 버튼 → submit_final · 탈퇴 · 해지 · 삭제 → delete · 예약 → book · 보내기 · 게시 · 동의 → send.
 * 앞의 다섯은 mustAsk 가 어느 단계에서도 true 다.
 */
export function buttonKind(el: ScreenElement | null | undefined, reason: HumanReason): ActionKind {
  const label = normalizeLabel(el?.label ?? "");
  if (reason === "payment") return TRANSFER_BUTTON.test(label) ? "transfer" : "pay";
  if (reason === "login") return "auth";
  if (reason !== "submit" || !el) return "submit_final";
  if (PAYMENT_BUTTON.test(label)) return TRANSFER_BUTTON.test(label) ? "transfer" : "pay";
  if (LEAVE_BUTTON.test(label)) return "delete";
  if (FINAL_BUTTON.test(label)) return "submit_final";
  const row = irreversibleRow(el);
  if (!row || row.tier === "hand") return "submit_final";
  if (DELETE_BUTTON.test(label)) return "delete";
  if (BOOK_BUTTON.test(label)) return "book";
  // 그 밖의 행동 줄(담기 · 보내기 · 동의 …)은 표가 정한 행동
  return row.action;
}

const CHOICE_INPUT = /^(checkbox|radio)$/i;
/**
 * 되돌리기 어렵지 않은 한 걸음이 표의 어느 행동인가 — null 이면 묻지 않는 걸음.
 *   look  다른 사이트 열기 · 링크 · 버튼 누르기 · 찾는 칸에서 Enter
 *   fill  칸에 글 넣기 · 고르기 · 체크 칸 켜기
 *   null  같은 사이트 안에서 옮겨 가기 · 내려 보기 · 기다리기 · 글 칸을 눌러 고르기(넣는 걸음에서 묻는다) · 금고의 로그인 쓰기(손님이 맡긴 것 — 금고 규칙이 지킨다) · Tab 같은 움직임 키
 * 되돌리기 어려운 버튼 · Enter 로 신청서 보내기는 여기가 아니라 buttonKind 가 나눈다.
 */
export function actionKindOf(action: AgentAction, observation: Observation): ActionKind | null {
  switch (action.kind) {
    case "navigate": return siteName(action.url) && siteName(action.url) === siteName(observation.url) ? null : "look";
    case "click": {
      const el = elementAt(observation.elements, action.x, action.y);
      if (el && (el.kind === "textarea" || el.kind === "select" || (el.kind === "input" && !el.submit && !CHOICE_INPUT.test(el.inputType ?? "")))) return null;
      if (el && el.kind === "input" && CHOICE_INPUT.test(el.inputType ?? "")) return "fill";
      return "look";
    }
    case "type": case "select": return "fill";
    case "key": return pressTarget(action, observation) || /^(enter|return|numpadenter)$/i.test(action.key) ? "look" : action.key.length === 1 || action.key === "Space" ? "fill" : null;
    default: return null;
  }
}

/** 한 걸음의 이름 — 승인받은 걸음을 다시 알아보고, 손님이 거절한 걸음을 다시 묻지 않는 데 쓴다(입력한 글은 넣지 않는다) */
export function stepKey(action: AgentAction, observation: Observation): string {
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
  const at = (x: number, y: number) => { const el = elementAt(observation.elements, x, y); return el ? elementKey(el) : `${x},${y}`; };
  switch (action.kind) {
    case "navigate": return `go|${siteName(action.url) || action.url.slice(0, 80)}`;
    case "click": return `click|${siteName(observation.url)}|${at(action.x, action.y)}`;
    case "select": return `select|${siteName(observation.url)}|${at(action.x, action.y)}|${action.option}`;
    case "type": return `type|${siteName(observation.url)}|${focused ? elementKey(focused) : ""}|${action.text.length}`;
    case "key": return `key|${siteName(observation.url)}|${focused ? elementKey(focused) : ""}|${action.key}`;
    default: return action.kind;
  }
}

/** approve 카드의 단추 글 — [실행(동사 한 단어), 취소](참고 앱 실측: 오른쪽 검정 '제출' · 왼쪽 '취소'). 순서는 장부의 번호(approve · decline)를 정한다 */
export const approveOptions = (verb: string): [string, string] => [verb, APPROVAL_DECLINE];
const STEP_MESSAGE: Partial<Record<ActionKind, (what: string) => string>> = {
  look: (what) => `${what} 열어 볼까요?`,
  fill: (what) => `${what} 채울까요?`,
};
function stepAsk(kind: ActionKind, step: string, action: AgentAction, observation: Observation): GuardAsk {
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
  const el = action.kind === "click" || action.kind === "select" ? elementAt(observation.elements, action.x, action.y) : null;
  const pressing = Boolean(pressTarget(action, observation)) && kind === "look";
  const label = action.kind === "navigate" ? siteName(action.url) : short((el ?? focused)?.label ?? "");
  const what = action.kind === "navigate" ? `${label || "새 사이트"}를` : pressing ? (label ? `'${label}' 버튼을 눌러` : "이것을 눌러") : label ? `'${label}' 칸을` : "이 칸을";
  const message = pressing ? `${what} 볼까요?` : (STEP_MESSAGE[kind] ?? ((text: string) => `${text} 해도 될까요?`))(what);
  const verb = verbForStep(action.kind === "navigate" ? "open" : kind === "fill" ? "fill" : "press");
  return { kind: "approve", reason: "confirm", label, tier: "press", message, verb, autonomy: { kind, step } };
}

const IDENTITY_BUTTON = /^(간편\s*)?(본인\s*)?인증\s*(요청|완료|하기)$/;
/**
 * 본인확인 단계(lib/agent/identity.ts)에서 엔진이 눌러도 되는 버튼인가 — '인증 요청 · 인증 완료' 모양뿐이다.
 * 작업 설명서가 무엇을 적든(잘못 적어 [제출]을 가리켜도) 결제 · 제출 · 신청 완료 버튼은 여기서 걸러진다.
 */
export function identityButton(el: ScreenElement | null | undefined): boolean {
  if (!el) return false;
  const label = el.label.replace(/\s+/g, " ").trim();
  if (!IDENTITY_BUTTON.test(label) || PAYMENT_BUTTON.test(label) || FINAL_BUTTON.test(label) || ACT_BUTTON.test(label)) return false;
  const why = irreversibleButton(el);
  return why === null || why === "login";
}

/** 개인 식별 번호처럼 생긴 글 — 주민등록번호 · 카드 번호 · 긴 숫자 */
export function looksLikeSecret(text: string): boolean {
  const digits = text.replace(/[\s-]/g, "");
  return /\d{6}-?[1-8]\d{6}/.test(text) || /^\d{13,19}$/.test(digits);
}

/** 사업 정보에서 나온 글인가 — 값 전체이거나, 값 안에 낱말로 들어 있는 글(두 글자 이상). 고르는 칸의 선택지 판단에 쓴다 */
export function fromBusinessFacts(text: string, allowedTexts: readonly string[]): boolean {
  const want = text.trim();
  if (!want) return false;
  if (allowedTexts.some((value) => value.trim() === want)) return true;
  if (want.length < 2) return false;
  const edge = "[\\s·,./()（）\\[\\]:：~-]";
  const pattern = new RegExp(`(^|${edge})${want.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|${edge})`);
  return allowedTexts.some((value) => pattern.test(value));
}

const squash = (text: string) => text.replace(/[\s·.,:：;~\-_/()（）[\]"'“”‘’]/g, "").toLowerCase();
/** 글 속에 손님을 알아볼 수 있는 값(상호 · 주소 · 판매처)이 들어 있는가 — 띄어쓰기 · 문장부호를 바꿔도 잡는다 */
export function carriesPrivate(text: string, privateTexts: readonly string[]): boolean {
  const hay = squash(text);
  return privateTexts.some((value) => { const needle = squash(value); return needle.length >= 2 && hay.includes(needle); });
}

/** 버튼 하나를 가리키는 이름 — 손님이 거절한 버튼을 기억하고, 승인받은 버튼을 다시 찾는 데 쓴다 */
export const elementKey = (el: ScreenElement) => `${el.kind}|${el.name ?? ""}|${el.label.replace(/\s+/g, " ").trim()}`;

const ASK_MESSAGE: Record<HumanReason, string> = {
  login: "여기서 로그인해 주세요",
  captcha: "보안문자를 직접 입력해 주세요",
  payment: "결제는 직접 확인하고 눌러 주세요",
  submit: "내용을 확인하고 직접 제출해 주세요",
  confirm: "이 부분은 직접 확인해 주세요",
};
export const askMessage = (reason: HumanReason) => ASK_MESSAGE[reason];
const KIND_FOR: Record<HumanReason, RequestKind> = { login: "login", captcha: "browser", payment: "browser", submit: "browser", confirm: "browser" };
/** 두뇌가 스스로 손님에게 넘길 때(ask_human)의 카드 종류 */
export const kindForReason = (reason: HumanReason): RequestKind => KIND_FOR[reason];

const toVerdict = (ask: GuardAsk, why: string): GuardVerdict => ({ verdict: "ask", action: { kind: "ask_human", reason: ask.reason, message: ask.message }, ask, why });
const short = (text: string) => { const one = text.replace(/\s+/g, " ").trim(); return one.length > 20 ? `${one.slice(0, 20)}…` : one; };
/**
 * 되돌리기 어려운 버튼 → approve 카드. 오른쪽 단추 글은 그 사이트 단추 이름 그대로(approval.ts approvalButton — 쓸 수 없는 글이면 동사 한 낱말).
 * hold: 손님이 하지 말라고 한 단계 — 바로 앞에서 멈춰 두었다고 말하고 이어 할지 묻는다(누르는 사람 규칙 tier 는 같다)
 */
function approveAsk(el: ScreenElement | null, reason: HumanReason, url: string, opts: { what?: string; hold?: boolean } = {}): GuardAsk {
  const { what, hold = false } = opts;
  const tier = pressTier(el, reason, url), label = what ?? (el?.label.trim() ? short(el.label) : "");
  const name = label ? `'${label}' 버튼` : "이 버튼";
  // 누르는 사람 규칙(tier)은 hold 여도 같다 — 결제 · 송금 · 탈퇴 · 서명 · 발행은 멈춰 둔 뒤에도 손님이 직접
  const message = hold ? (tier === "press" ? `${name} 바로 앞에서 멈춰 두었어요. 이어서 할까요?` : `${name} 바로 앞에서 멈춰 두었어요. 이 버튼은 직접 눌러 주셔야 해요.`)
    : tier === "press" ? `${name}을 누르려고 해요. 눌러도 될까요?` : `${name}을 누를 차례예요. 이 버튼은 직접 눌러 주셔야 해요.`;
  return { kind: "approve", reason, label, tier, verb: what ? verbForButton(what, reason) : approvalButton(el?.label ?? "", reason, tier), message };
}

/** 손님이 정한 칸만 남긴다 — 빈칸이면 null(단계 표로) */
const setMode = <T extends { mode: unknown }>(conn: T | null): (T & { mode: NonNullable<T["mode"]> }) | null => (conn && conn.mode !== null && conn.mode !== undefined ? conn as T & { mode: NonNullable<T["mode"]> } : null);

/** 한 걸음 검사 */
export function checkAction(action: AgentAction, ctx: GuardContext): GuardVerdict {
  const verdict = checkRules(action, ctx);
  if (verdict.verdict !== "allow") return verdict;
  // 5) 규칙이 허용한 걸음에 단계 검사를 한 번 더 — 되돌릴 수 있는 일반 행동을 이 단계에서 묻는가
  const kind = actionKindOf(action, ctx.observation);
  // 6) 연결별 권한 표 — 이 걸음의 사이트(새 사이트로 가는 걸음이면 가는 곳)가 연결이면 단계 표 대신 그 연결의 칸을 본다(R27)
  //    되돌리기 어려운 버튼을 누르는 걸음은 위 규칙(irreversibleVerdict)이 그 버튼의 행동 칸으로 이미 정했다 — 여기서 '찾아보기' 칸으로 다시 묻지 않는다
  const target = pressTarget(action, ctx.observation);
  const ruled = Boolean(target) && Boolean(pressReason(target, ctx.observation.url));
  //    손님이 정하지 않은 칸(mode null)은 표가 없는 것과 같다 — 아래 단계 검사로 간다(사장님 결정 2026-12-19)
  const conn = kind && ctx.connectionModes && !ruled ? setMode(connectionModeAt(ctx.connectionModes, action.kind === "navigate" ? action.url : ctx.observation.url, kind)) : null;
  if (ruled && ctx.connectionModes && connectionModeAt(ctx.connectionModes, ctx.observation.url, "look")) return verdict;
  if (conn?.mode === "off") return { verdict: "block", why: `${conn.connection.name} 연결에서는 이 일을 하지 않도록 꺼 두셨어요` };
  if (conn?.mode === "auto") return verdict;
  // 9) 공개 검색 결과 페이지를 읽으려고 여는 걸음 — 연결의 '먼저 묻기'만 건너뛰고 손님이 고른 단계 검사로 간다(search-pages.ts 허용 목록 · 꺼 둔 연결은 위에서 이미 막혔다)
  const asks = conn?.mode === "ask" && action.kind === "navigate" && isPublicSearchPage(action.url) ? null : conn;
  if (!kind || (!asks && !mustAsk(normalizeAutonomy(ctx.autonomy), kind))) return verdict;
  const step = stepKey(action, ctx.observation);
  if (ctx.approved && ctx.approved === step) return verdict;
  if (ctx.declined?.has(step)) return { verdict: "block", why: "손님이 하지 않기로 한 일이에요" };
  return toVerdict(stepAsk(kind, step, action, ctx.observation), "이 단계에서는 하기 전에 손님에게 물어요");
}

/** 되돌리기 어려운 버튼 — 엔진이 눌러도 되는 버튼(press)이고 이 단계에서 묻지 않는 행동이면 그냥 누른다(max_auto 의 보내기 · 예약). 아니면 승인 카드 */
function irreversibleVerdict(el: ScreenElement | null, reason: HumanReason, ctx: GuardContext, why: string): GuardVerdict {
  const url = ctx.observation.url;
  // 연결별 권한 표 — 이 버튼의 행동이 그 연결에서 꺼져 있으면 묻지도 않고 하지 않는다 · '알아서'(보내기 · 예약 · 저장처럼 고를 수 있는 것)면 엔진이 눌러도 되는 버튼만 누른다
  const conn = ctx.connectionModes ? setMode(connectionModeAt(ctx.connectionModes, url, buttonKind(el, reason))) : null;
  if (conn?.mode === "off") return { verdict: "block", why: `${conn.connection.name} 연결에서는 이 일을 하지 않도록 꺼 두셨어요` };
  if (conn) return el && conn.mode === "auto" && pressTier(el, reason, url) === "press" ? { verdict: "allow" } : toVerdict(approveAsk(el, reason, url), why);
  if (el && pressTier(el, reason, url) === "press" && !mustAsk(normalizeAutonomy(ctx.autonomy), buttonKind(el, reason))) return { verdict: "allow" };
  return toVerdict(approveAsk(el, reason, url), why);
}

/**
 * 누르기 한 번의 판정 — 마우스 클릭과 포커스된 단추 · 링크의 Enter · Space(pressTarget)가 같은 이 길을 지난다.
 * opts 는 두뇌가 붙인 표시(hold · irreversible) — 키 누르기에는 없다
 */
function checkPress(el: ScreenElement | null, opts: { hold?: boolean; irreversible?: HumanReason }, ctx: GuardContext): GuardVerdict {
  const { observation } = ctx;
  const loginHere = (ctx.sealed ?? []).some((ref) => ref.kind === "login" && urlAllowed(observation.url, [ref.site]));
  if (el && ctx.declined?.has(elementKey(el))) return { verdict: "block", why: "손님이 하지 않기로 한 버튼이에요" };
  // 손님이 하지 말라고 한 단계(hold) — 누르지 않고 그 단추 바로 앞에서 승인 카드. 되돌리기 어려운 단추(표의 줄 · 제출 단추)일 때만이고, 연결에서 꺼 둔 행동이면 묻지도 않는다
  if (opts.hold) {
    const own = pressReason(el, observation.url);
    if (!el || (own !== "submit" && own !== "payment")) return { verdict: "block", why: "되돌리기 어려운 단추만 멈춰 둘 수 있어요" };
    const conn = ctx.connectionModes ? connectionModeAt(ctx.connectionModes, observation.url, buttonKind(el, own)) : null;
    if (conn?.mode === "off") return { verdict: "block", why: `${conn.connection.name} 연결에서는 이 일을 하지 않도록 꺼 두셨어요` };
    return toVerdict(approveAsk(el, own, observation.url, { hold: true }), "손님이 하지 말라고 한 단계라서 바로 앞에서 멈춰요");
  }
  if (opts.irreversible) {
    const own = pressReason(el, observation.url);
    // 비밀 칸 · 로그인 버튼 · 두뇌가 결제라고 한 것은 예전 그대로(승인 카드 — 결제는 hand)
    if (sensitiveField(el) || own === "login" || opts.irreversible === "payment") return toVerdict(approveAsk(el, opts.irreversible, observation.url), "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
    return irreversibleVerdict(el, own ?? opts.irreversible, ctx, "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
  }
  // 공개 글을 올리는 단추 — 준비된 게시물 일이면 사진 · 글이 다 들어간 뒤 만들기 창의 그 단추 하나만(손님이 우리 화면에서 그 사진 · 그 글을 승인했다). 그 밖에는 늘 손님이 직접
  if (el && publishButton(el, observation.url)) {
    if (!ctx.post) return toVerdict({ ...approveAsk(el, "submit", observation.url), tier: "hand" }, "공개 글을 올리는 단추는 손님에게 먼저 물어요");
    if (ctx.post.shared) return { verdict: "block", why: "이미 올리기를 눌렀어요. 두 번 올리지 않아요" };
    if (!ctx.post.attached || !ctx.post.texted) return { verdict: "block", why: "사진과 글을 먼저 넣어야 해요" };
    if (!onSites(observation.url, ctx.allow) || !publishScreen(observation.url, observation.text)) return { verdict: "block", why: "새 게시물 만들기 창의 단추가 아니에요" };
    return { verdict: "allow" };
  }
  // 만들기 창을 여는 단추 — 준비된 게시물 일에서 사진을 넣기 전, 그 사이트에서만 묻지 않는다(창만 연다 — 올리기는 위 단추 하나뿐)
  if (el && ctx.post && !ctx.post.attached && !ctx.post.shared && onSites(observation.url, ctx.allow) && publishOpener(el, observation.url)) return { verdict: "allow" };
  const secret = sensitiveField(el);
  // 손님이 이 사이트의 로그인을 금고에 맡겼으면 로그인 칸을 눌러 고를 수는 있다(값은 금고가 넣는다)
  if (el && secret && !(secret === "login" && loginHere)) return toVerdict(fieldAsk(el, secret), "에이전트가 입력하지 않는 칸이에요");
  const button = pressReason(el, observation.url);
  if (button === "login" && !ctx.pouredLogin) return toVerdict({ kind: "login", reason: "login", message: ASK_MESSAGE.login }, "로그인은 손님이 해요");
  if (button && button !== "login") return irreversibleVerdict(el, button, ctx, "되돌릴 수 없는 버튼은 손님에게 먼저 물어요");
  // 되돌리기 어렵지 않은 걸음 — 단계 검사(checkAction)가 이어서 본다
  return { verdict: "allow" };
}

function checkRules(action: AgentAction, ctx: GuardContext): GuardVerdict {
  const { observation, allowedTexts } = ctx;
  const sites = ctx.allow, typing = ctx.typing ?? "facts";
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
  const onTask = onSites(observation.url, sites);
  switch (action.kind) {
    case "navigate": {
      const verdict = checkUrl(action.url, ctx.gate);
      if (!verdict.ok) return { verdict: "block", why: verdict.why };
      if (ctx.pin && !urlAllowed(action.url, sites)) return { verdict: "block", why: "이 일의 사이트가 아니에요" };
      return { verdict: "allow" };
    }
    case "click": return checkPress(elementAt(observation.elements, action.x, action.y), action, ctx);
    // 준비된 게시물 — 엔진이 쥔 사진 · 글만, 과제의 사이트에서만, 올리기를 누르기 전에만
    case "attach": case "put_post_text": {
      if (!ctx.post) return { verdict: "block", why: "준비된 게시물이 없는 일이에요" };
      if (!onTask) return { verdict: "block", why: "이 일의 사이트가 아니에요" };
      if (ctx.post.shared) return { verdict: "block", why: "이미 올리기를 눌렀어요" };
      // 만들기 창에서만 — 프로필 사진 바꾸기 같은 다른 파일 창 · 메시지 · 댓글 칸에는 손님의 사진 · 글을 넣지 않는다
      if (!publishScreen(observation.url, observation.text)) return { verdict: "block", why: "새 게시물 만들기 창이 아니에요" };
      if (action.kind === "attach") return ctx.post.attached ? { verdict: "block", why: "사진은 이미 넣었어요" } : { verdict: "allow" };
      if (!ctx.post.attached) return { verdict: "block", why: "사진을 먼저 넣어야 해요" };
      if (ctx.post.texted) return { verdict: "block", why: "글은 이미 넣었어요" };
      if (focused && sensitiveField(focused)) return { verdict: "block", why: "에이전트가 입력하지 않는 칸이에요" };
      // 한 줄 칸 · 고르는 칸(위치 찾기 · 대체 텍스트)은 문구 칸이 아니다 — 거기에 넣고 '글을 넣었다'고 하지 않는다
      if (focused && (focused.kind === "input" || focused.kind === "select")) return { verdict: "block", why: "문구 칸이 아니에요. 문구 칸을 먼저 눌러 주세요" };
      return { verdict: "allow" };
    }
    case "type": {
      // 준비된 게시물 일에서는 두뇌가 글을 직접 치지 않는다 — 손님이 본 글 그대로만 올라간다
      if (ctx.post) return { verdict: "block", why: "이 일에서는 준비된 글만 넣어요" };
      const secret = sensitiveField(focused);
      if (focused && secret) return toVerdict(fieldAsk(focused, secret), "에이전트가 입력하지 않는 칸이에요");
      if (!focused || !["input", "textarea"].includes(focused.kind)) return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      if (looksLikeSecret(action.text)) return { verdict: "block", why: "개인 식별 번호처럼 생긴 글은 넣지 않아요" };
      const isFact = allowedTexts.includes(action.text);
      // 손님 정보는 과제의 사이트에만 — 페이지가 시켜서 간 다른 사이트에는 넣지 않는다
      if (!onTask && (isFact || typing === "facts" || carriesPrivate(action.text, ctx.privateTexts ?? allowedTexts))) return { verdict: "block", why: "이 일과 상관없는 사이트에는 손님 정보를 넣지 않아요" };
      if (typing === "facts" && !isFact) return { verdict: "block", why: "손님 사업 정보에 없는 값은 넣지 않아요" };
      if (action.text.length > 500) return { verdict: "block", why: "너무 긴 글은 넣지 않아요" };
      return { verdict: "allow" };
    }
    case "select": {
      const el = elementAt(observation.elements, action.x, action.y);
      if (!el || el.kind !== "select") return { verdict: "block", why: "고르는 칸이 아니에요" };
      const secret = sensitiveField(el);
      if (secret) return toVerdict(fieldAsk(el, secret), "에이전트가 입력하지 않는 칸이에요");
      if (el.options && !el.options.includes(action.option)) return { verdict: "block", why: "그런 선택지가 없어요" };
      if (typing === "facts" && !fromBusinessFacts(action.option, allowedTexts)) return { verdict: "block", why: "손님 사업 정보에 없는 값은 고르지 않아요" };
      return { verdict: "allow" };
    }
    case "use_secret": {
      const ref = (ctx.sealed ?? []).find((item) => item.id === action.ref);
      if (!ref) return { verdict: "block", why: "금고에 없는 항목이에요" };
      // 과제의 사이트에 맡긴 로그인만 — 페이지가 시켜서 다른 사이트의 로그인 상태를 꺼내 쓰지 않는다
      if (!onSites(`https://${ref.site}/`, ctx.allow) && !onSites(`http://${ref.site}/`, ctx.allow)) return { verdict: "block", why: "이 일의 사이트에 맡긴 로그인이 아니에요" };
      if (action.part === "session") return ref.kind === "session" ? { verdict: "allow" } : { verdict: "block", why: "로그인 상태가 아닌 항목이에요" };
      // 2단계 인증 코드(금고가 시드로 만든 6자리 — 시드는 나오지 않는다): 맡긴 사이트 묶음의 화면 · 가려지지 않는 글자 칸에만
      if (action.part === "totp") {
        if (ref.kind !== "totp") return { verdict: "block", why: "2단계 인증 키가 아닌 항목이에요" };
        if (!urlAllowed(observation.url, [ref.site, ...fillScope(ref.site)])) return { verdict: "block", why: "이 로그인을 맡긴 사이트가 아니에요" };
        if (!focused || focused.kind !== "input" || focused.inputType === "password") return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
        return { verdict: "allow" };
      }
      // 두뇌가 쓸 수 있는 것은 아이디 · 비밀번호 · 2단계 코드 · 로그인 상태뿐 — 본인확인 정보(이름 · 생년월일 · 휴대폰)는 엔진의 본인확인 단계만 넣는다
      if (ref.kind !== "login" || (action.part !== "username" && action.part !== "password")) return { verdict: "block", why: "아이디 · 비밀번호가 아닌 항목이에요" };
      // 맡긴 그 사이트 · 하위 주소 · 같은 서비스 묶음의 화면에서만(lib/agent/vault-login/scope.ts) — 닮은 가짜 사이트 · 페이지가 시켜서 간 다른 사이트에 넣지 않는다
      if (!urlAllowed(observation.url, [ref.site, ...fillScope(ref.site)])) return { verdict: "block", why: "이 로그인을 맡긴 사이트가 아니에요" };
      if (!focused || focused.kind !== "input") return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      // 비밀번호는 브라우저가 가려 주는 칸에만 넣는다
      if (action.part === "password" && focused.inputType !== "password") return { verdict: "block", why: "비밀번호는 가려지는 칸에만 넣어요" };
      if (action.part === "username" && focused.inputType === "password") return { verdict: "block", why: "아이디를 비밀번호 칸에 넣지 않아요" };
      return { verdict: "allow" };
    }
    case "key": {
      // 포커스된 단추 · 링크에서 Enter · Space = 그 요소를 누르기 — 클릭과 같은 판정
      const target = pressTarget(action, observation);
      if (target) return checkPress(target, {}, ctx);
      // 준비된 게시물 일에서는 글자를 만들거나 지우는 키가 없다 — 손님이 본 글 그대로만 올라간다. 옮겨 다니는 키만(포커스된 단추의 Enter · Space 는 위에서 누르기로 판정)
      if (ctx.post && !POST_KEYS.test(action.key)) return { verdict: "block", why: "이 일에서는 준비된 글만 넣어요" };
      // 포커스를 모른다 — 화면에 되돌리기 어려운 단추가 하나라도 있으면 그 단추에 포커스가 있을 수 있다: 손님 몫 카드(가장 엄한 까닭으로)
      if (PRESS_KEY.test(action.key) && !focused) {
        const reasons = (observation.elements ?? []).map((el) => pressReason(el, observation.url));
        const worst = reasons.includes("payment") ? "payment" : reasons.includes("submit") ? "submit" : null;
        if (worst) return toVerdict({ ...approveAsk(null, worst, observation.url, { what: action.key === " " ? "Space" : action.key }), tier: "hand" }, "어디에 포커스가 있는지 모르는데 화면에 되돌리기 어려운 단추가 있어요");
      }
      // Enter 는 신청서를 보낼 수 있다 — 칸 안에서 누르면 제출 버튼과 같게 본다(찾는 칸에서 누르는 것만 빼고)
      if (/^(enter|return|numpadenter)$/i.test(action.key) && focused) {
        const secret = sensitiveField(focused);
        if (secret) return toVerdict(fieldAsk(focused, secret), "에이전트가 입력하지 않는 칸이에요");
        const search = focused.inputType === "search" || SEARCH_FIELD.test(`${focused.label} ${focused.name ?? ""}`);
        // 고르는 칸에서 눌러도 신청서가 나간다(크롬에서 확인) — 줄바꿈이 되는 긴 글 칸만 빼고 모두
        if (!(search && typing === "free") && (focused.kind === "input" || focused.kind === "select" || focused.submit)) return toVerdict(approveAsk(null, irreversibleButton(focused) ?? "submit", observation.url, { what: "Enter" }), "Enter 는 신청서를 보낼 수 있어요");
      }
      // Space 도 글자 하나(빈칸)로 본다 — 비밀 칸에 넣지 않는다
      if (focused && sensitiveField(focused) && (action.key.length === 1 || action.key === "Space")) return toVerdict(fieldAsk(focused, sensitiveField(focused)!), "에이전트가 입력하지 않는 칸이에요");
      return { verdict: "allow" };
    }
    default:
      return { verdict: "allow" };
  }
}

/** 로그인 상태 저장을 물어도 되는 자리인가 — 사이트별 표에서 읽는다(runner 가 쓴다) */
export const canOfferSave = (url: string) => loginSaveAllowed(url);
