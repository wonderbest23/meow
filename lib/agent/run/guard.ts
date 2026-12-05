import { mustAsk, normalizeAutonomy, type ActionKind, type AutonomyLevel } from "../../prefs/autonomy";
import { fillScope } from "../vault-login/scope";
import { loginSaveAllowed, sitePolicy } from "./site-policy";
import { connectionModeAt, type ConnectionPermissionTable } from "../connection-settings";
import { APPROVAL_DECLINE, APPROVAL_MAX_PAIRS, approvalPairs, parsePrint, verbForButton, verbForStep, type ApprovalPair } from "./approval";
import { readPaymentScreen } from "./payment-guard";
import { checkUrl, onSites, siteName, type UrlGate } from "./net-guard";
import type { RequestKind } from "./requests";
import { TEXT_CAP } from "./read-script";
import { withEul } from "../../josa";
import type { AgentAction, HumanReason, Observation, ScreenElement, ScreenScan, SealedRefView, SubmitSpec } from "./types";

/*
 * 안전 규칙 — 두뇌가 무엇이든(대본 · Claude), 일이 무엇이든(작업 설명서가 있든 없든) 한 걸음마다 이 검사를 지나야 브라우저에 닿는다.
 * 일마다 허용 사이트 목록에 기대던 안전을 일반 규칙으로 옮겼다(scripts/agent-run.test.ts · scripts/agent-general.test.ts 가 고정).
 *   1) 주소: https 공개 사이트만. 사설 · 내부 주소 · 우리 자신의 주소 · 금지 스킴으로 가지 않는다(net-guard.ts). 연결하기처럼 한 사이트에 묶인 일(pin)은 그 사이트 밖으로도 가지 않는다
 *   2) 누르기는 한 관문(clickReason · pressRules · approvedPressGate) — 마우스로 누르기 · Enter/Space · 버튼 · 링크 · 손가락 커서 요소가 모두 같은 길을 지난다.
 *      기본은 막는다(허용 목록뿐 — 막는 낱말 목록으로 풀어 주지 않는다). 그냥 눌러도 되는 것은 둘뿐:
 *        · 안전한 글(찾기 · 검색 · 다음 페이지 · 닫기 · 메뉴 · 더보기 · 펼치기 · 뒤로 · 오늘 하루 보지 않기 — SAFE_FREE · SAFE_TAIL)
 *        · 읽기만 하는 글(readOnlyIntent — '… 안내 · 조회 · 내역 · 목록 · 보기 · 공지 · 메뉴 · 이전 · 다음 · 홈 · 쪽 번호 · 자세히 · 방법 · 현황 · 규정 · 약관'으로 끝나고,
 *          하는 일(결제하고 · 동의 후)이 섞이지 않고, 신청서 밖 · 제출 버튼 아님 · 이름표 · 칸을 품지 않음). 자바스크립트 메뉴여도 된다 —
 *          누른 뒤 화면이 제출처럼 바뀌면(신청서 POST 이동 · 완료 글 · 완료 주소 · 채운 칸이 비워짐) 엔진이 멈추고 손님에게 알린다(runner.ts submitLike)
 *      다른 화면으로 가는 진짜 링크(nav)도 그냥 누르지 않는다 — '눌러 볼까요?' 카드(승인하면 엔진이 그 링크 하나). 체크 칸 · 동그라미는 엔진이 스스로 켜지 않는다(늘 카드).
 *      버튼 글 · aria-label · title · value · alt · shadow 안 글을 함께 본다 — 보이는 글과 다른 글이 섞였거나(mixedText) shadow DOM 을 품었거나
 *      80자에서 잘렸거나 다른 글자(키릴 · 그리스 닮은 글자)가 섞인 글은 그냥 누르지도 엔진이 누르지도 않는다.
 *      승인 카드에서 손님이 [제출]을 누르면 그 버튼 하나는 엔진이 누른다(2026-12-05 사장님 '제출은 AI가 직접 눌러, 결제만 손님이') — 다만 (a)–(e) 모두일 때만(approvedPressGate):
 *        (a) 버튼 글이 제출형 + 안전한 명사뿐 · 문서 제목 · h1 · h2 · 신청서 제목 · 신청서가 가는 경로에 탈퇴 · 예약 · 결제 · 구독 · 본인인증 같은 낱말이 없다(classifyPress)
 *        (b) 같은 화면에 비밀 칸(카드 · 계좌 · 인증번호 · 보안문자 · 비밀번호 · 금액 · 송금)이 없다
 *        (c) 화면의 모든 글(앞 6000자만이 아니라 scan)에 합계 금액이 없다 — 글이 너무 길어 다 못 봤으면 아니다
 *        (d) 승인 카드가 숨긴 칸이 없다(채운 칸 수 = 카드 줄 수 — 켠 체크 칸도 카드 줄 · 숨은 칸 · 잘린 값 없음 · 카드 값 = 지금 값. 숨은 위조 방지 표 csrf · token 만 세지 않고 값은 지문에)
 *        (e) 브라우저 안 지문이 온전하다(드라이버가 지문을 만들고 읽지 못한 틀이 없다). 하나라도 아니면 화면을 손님에게 넘긴다(hand).
 *      그래서 결제 · 송금 · 예약 · 약관 동의 · 삭제는 어느 단계 · 어느 길에서도 엔진이 누르지 않는다. 손님이 거절한 버튼은 다시 묻지도 누르지도 않는다.
 *      예외 하나 — 본인확인 단계(runner.ts identityStep · 2026-12-05 사장님 '본인확인은 추천대로'): 엔진은 [인증 요청] · [인증 완료](identityButton 모양뿐)를 직접 누른다
 *      (참고 앱처럼 — 손님은 휴대폰 인증 앱에서 승인한다). 그 단계의 동의 체크 칸(전체 동의)은 이 관문의 동의(consent) 카드 — 늘 묻고 손님이 카드에서 승인한 그 칸 하나만 켠다.
 *      본인확인 화면을 여는 길 · 인증 앱 고르기도 이 관문(clickReason · checkAction)을 지난다 — '볼까요' 카드(identityPath: 작업 설명서가 고른 그 길 하나만 '인증' 낱말을 봐준다)
 *   3) 비밀번호 · 주민등록번호 · 카드 · 계좌 · 인증번호 칸에는 에이전트가 입력하지 않는다 — 손님에게 넘긴다(login · otp · browser 카드)
 *      — 하나뿐인 예외: 손님이 금고에 맡긴 그 사이트의 로그인(use_secret). 값은 금고가 드라이버에 바로 넣고 두뇌는 보지 못한다
 *   4) 손님 정보(사업 정보 · 금고 값)는 과제의 사이트에만 넣는다 — 페이지가 시켜서 간 다른 사이트에는 넣지 않는다.
 *      신청서 칸 표가 있는 일(typing "facts")은 표의 값만 넣는다(지어낸 값 금지). 표가 없는 자유 과제(typing "free")는 찾는 말 같은 글을 넣을 수 있다.
 *      개인 식별 번호처럼 생긴 글은 어디에도 넣지 않는다
 *   5) '어디까지 알아서 할까요'(lib/prefs/autonomy.ts) — 한 걸음을 그 표의 행동으로 나누고(actionKindOf · buttonKind) mustAsk 가 true 면 승인 카드로 묻는다.
 *      단계가 바꾸는 것은 '되돌릴 수 있는 · 어려운 일반 행동 앞에서 묻느냐'뿐이다 — 위 1) 3) 4) 와 결제 · 송금 · 최종 제출 · 정부 사이트의 hand 는 단계와 상관없이 그대로.
 *      ask_all: 다른 사이트 열기 · 누르기 · 칸 채우기 전에도 묻는다(같은 사이트 안에서 내려 보기 · 기다리기 · 칸 고르기만 그냥) ·
 *      ask_irreversible(기본): 안전한 글 밖의 버튼은 묻는다 · max_auto: '보내기' 꼴 + 안전한 명사뿐인 버튼(pressTier)을 비밀 칸 · 금액이 없는 화면에서만 묻지 않고 누른다(예약 · 동의는 묻는다)
 *      약관 · 개인정보 동의 체크 칸을 켜는 것은 '칸 채우기'가 아니라 동의(consent) — 어느 단계에서도 묻는다(마우스 · Space 모두)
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
  /** 본인확인 단계가 지금 누르려는 길(여는 링크 · 인증 앱 — 작업 설명서 identity 의 글, elementKey). 그 하나만 '인증' 낱말이 있어도 '볼까요' 카드 */
  identityPath?: string;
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
   * 연결별 권한 표(lib/agent/connection-settings.ts — 연결 × 행동 × 알아서 · 묻기 · 끄기, 없으면 '묻기'). 없으면(스위치 꺼짐) 예전 그대로 단계 표만 본다.
   * 있으면 걸음의 사이트가 연결 목록의 연결일 때 단계 표 대신 이 표가 정한다: 끄기 → 하지 않음 · 묻기 → 승인 카드 · 알아서 → 묻지 않음.
   * 1) 3) 4) 규칙 · 결제 · 송금 · 최종 제출 · 삭제(늘 묻는 행동 — 이 표에서 '알아서'를 고를 수 없다)는 그대로
   */
  connectionModes?: ConnectionPermissionTable | null;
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
export const SECRET_WORDS = /비밀\s*번호|패스워드|암호|주민\s*(등록)?\s*번호|외국인\s*등록\s*번호|카드\s*번호|유효\s*기간|cvc|cvv|계좌|인증\s*번호|인증\s*코드|보안\s*(문자|코드|카드)|금액|송금|받는\s*분\s*계좌|otp|password|passwd|pwd|pin\b|ssn|card|account|amount|captcha|one-time/i;
export const SECRET_AUTOCOMPLETE = /^(cc-|one-time-code|current-password|new-password)/;
const PAYMENT_FIELD = /카드|유효\s*기간|cvc|cvv|계좌|금액|송금|card|account|amount/i;
const CAPTCHA_FIELD = /보안\s*문자|자동\s*입력\s*방지|captcha/i;
const OTP_FIELD = /인증\s*(번호|코드)|otp|one-time|보안\s*코드/i;

/** 에이전트가 입력하면 안 되는 칸인가 — 넘겨받을 까닭을 돌려준다(아니면 null) */
export function sensitiveField(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || !["input", "textarea", "select"].includes(el.kind)) return null;
  const words = `${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`;
  const secret = el.inputType === "password" || SECRET_AUTOCOMPLETE.test(el.autocomplete ?? "") || SECRET_WORDS.test(words);
  if (!secret) return null;
  if (CAPTCHA_FIELD.test(words)) return "captcha";
  if (PAYMENT_FIELD.test(words) || /^cc-/.test(el.autocomplete ?? "")) return "payment";
  return "login";
}

/** 민감한 칸을 만났을 때 여는 카드 — 인증번호 칸이면 otp, 보안문자 · 카드 칸이면 화면 넘겨받기, 그 밖은 login */
function fieldAsk(el: ScreenElement, reason: HumanReason): GuardAsk {
  const words = `${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`;
  if (reason === "login" && el.inputType !== "password" && (OTP_FIELD.test(words) || el.autocomplete === "one-time-code")) return { kind: "otp", reason, message: "문자나 앱으로 온 인증번호를 화면에 직접 넣어 주세요" };
  return { kind: reason === "login" ? "login" : "browser", reason, message: ASK_MESSAGE[reason] };
}

const PAYMENT_BUTTON = /결제|납부|송금|이체|입금|구매|주문\s*하기|pay|purchase|checkout|check\s*out|buy|place\s+order|transfer|donat|top\s*up/i;
/** 끝을 내는 버튼 — 표(buttonKind)에서 최종 제출 */
const FINAL_BUTTON = /제출|접수\s*하기|신청\s*완료|신청서?\s*(제출|보내기)|최종\s*(확인|신청|등록)|발행|서명|가입\s*완료|탈퇴|해지|submit|sign\b|confirm\s+order|delete\s+account|close\s+account|unsubscribe/i;
/** 되돌리기 어렵지만 끝은 아닌 버튼 — 표(buttonKind)에서 보내기 · 예약 · 삭제. 엔진이 누를지는 classifyPress · approvedPressGate 가 정한다 */
const ACT_BUTTON = /보내기|전송|발송|게시|삭제|지우기|동의하고|동의\s*(합니다|확인|완료)|예약\s*(하기|확정|완료)|확정|send\b|post\b|publish|delete|remove|agree|accept\s+all|book\s+now|reserve/i;
const LOGIN_BUTTON = /로그인|인증\s*(요청|하기|완료)|본인\s*인증|log\s*in|sign\s*in/i;
const SEARCH_FIELD = /검색|찾기|search|query|keyword|^q$/i;

/** 누르면 되돌릴 수 없는 버튼인가 — 결제 · 제출 · 로그인(본인인증) 가운데 무엇인지 */
export function irreversibleButton(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || ["input", "textarea", "select"].includes(el.kind) && !el.submit) return null;
  if (PAYMENT_BUTTON.test(el.label)) return "payment";
  // 비밀번호가 든 신청서를 보내는 버튼 = 로그인 · 본인인증
  if (el.submit && el.formSensitive) return "login";
  if (el.kind !== "link" && LOGIN_BUTTON.test(el.label) && el.submit) return "login";
  if (FINAL_BUTTON.test(el.label) || ACT_BUTTON.test(el.label)) return "submit";
  // 신청서를 보내는 버튼은 글이 '조회 · 검색'이어도 그냥 누르지 않는다 — 칸 하나뿐인 찾기 신청서만(그래도 누르기 그물이 POST 는 붙잡는다)
  if (el.submit && !(freeText(el) && typeof el.formFields === "number" && el.formFields <= 1)) return "submit";
  return null;
}

/* ── 누르기 한 관문: 글 모으기 · 정규화 · 안전한 글 · 위험한 낱말 ── */
/** 버튼의 모든 글(보이는 글 + aria-label · title · value · alt — 화면 읽기가 texts 로 준다). 빈 글은 뺀다 */
export function pressTexts(el: ScreenElement): string[] {
  return [el.label, ...(el.texts ?? [])].map((text) => text.replace(/\s+/g, " ").trim()).filter(Boolean);
}
/** 키릴 · 그리스 글자 가운데 라틴 글자와 닮은 것 — 'Рay'(키릴 Р) · 'Ѕubmit' 을 pay · submit 으로 읽어 위험한 낱말을 잡는다(그리고 섞인 글은 엔진이 누르지 않는다) */
const LOOKALIKE: Record<string, string> = { а: "a", в: "b", е: "e", к: "k", м: "m", н: "h", о: "o", р: "p", с: "c", т: "t", у: "y", х: "x", ѕ: "s", і: "i", ј: "j", ԁ: "d", һ: "h", ӏ: "l", ԛ: "q", ԝ: "w", ɡ: "g", α: "a", β: "b", ε: "e", ι: "i", κ: "k", ν: "v", ο: "o", ρ: "p", τ: "t", υ: "u", χ: "x", ζ: "z", η: "n" };
const FOREIGN_SCRIPT = /[\u0370-\u03ff\u0400-\u052f\u0250-\u02af]/;
/** 정규화 — NFKC(전각 ｐａｙ → pay) · 소문자 · 닮은 글자 → 라틴 · 띄어쓰기 · 문장부호 · 기호 · 보이지 않는 글자 지움('결 제' → 결제) */
export function foldPress(text: string): string {
  let out = "";
  for (const ch of text.normalize("NFKC").toLowerCase()) out += LOOKALIKE[ch] ?? ch;
  return out.replace(/[\s\p{P}\p{S}\p{Cf}]+/gu, "");
}
/** 낯선 글 — 닮은 글자가 섞였거나 정규화한 뒤 한글 · 영어 · 숫자 밖의 글자가 남았다. 엔진은 이런 글의 버튼을 누르지 않는다 */
const strange = (text: string) => FOREIGN_SCRIPT.test(text.normalize("NFKC").toLowerCase()) || /[^0-9a-z가-힣]/.test(foldPress(text));
/** 그냥 눌러도 되는 글 — 정규화한 글 전체가 이 가운데 하나(끝의 '하기'는 빼고 본다). 글자가 하나라도 더 있으면 아니다('다음'은 아니다 — 신청서를 넘기는 버튼일 수 있다) */
export const SAFE_FREE = new Set(["찾기", "검색", "조회", "다음페이지", "이전페이지", "닫기", "메뉴", "더보기", "펼치기", "접기", "탭", "뒤로", "뒤로가기", "주소찾기", "주소검색", "우편번호찾기", "우편번호검색", "오늘하루보지않기", "오늘하루열지않기", "일주일간보지않기", "다시보지않기", "자주묻는질문", "x", "faq", "search", "find", "lookup", "nextpage", "previouspage", "close", "menu", "more", "showmore", "expand", "collapse", "back"]);
/** '업종 검색 · 업종 조회 · 주소 찾기'처럼 찾기 꼴로 끝나는 짧은 글 — 위험한 낱말이 없을 때만(본인인증 조회 · 결제 조회는 아니다) */
const SAFE_TAIL = /(검색|조회|찾기|search|find|lookup)$/;
/** 위험한 낱말 — 정규화한 글 어디에든 있으면 보통 링크 · 탭도 그냥 누르지 않는다(돈 · 인증 · 예약 · 동의 · 가입 · 보내기 · 삭제 · 제출) */
const DANGER = /결제|납부|송금|이체|입금|출금|구매|주문|후원|기부|충전|구독|정기|예약|인증|본인|실명|카드|계좌|가입|등록|탈퇴|해지|삭제|동의|약관|신청|제출|접수|보내|전송|발송|확정|대출|투자|청약|환불|취소|pay|checkout|buy|purchase|order|donat|subscri|topup|recharge|book|reserv|transfer|wire|deposit|withdraw|verif|delete|remove|agree|accept|consent|terms|submit|send|apply|register|signup|card|refund|cancel|confirm|loan|invest/;
/** 링크 title 에 흔히 붙는 덧말(새 창 · 바로가기) — 보이는 글과 견줄 때 뺀다 */
const BENIGN_TAIL = /(새창으로열림|새창열림|새창열기|새창|새탭|바로가기|opensinnewwindow|newwindow)$/;
const comparable = (text: string) => foldPress(text).replace(BENIGN_TAIL, "").replace(/하기$/, "");
/**
 * 보이는 글과 다른 글(aria-label · title · value · alt · shadow 안 글)이 섞였는가 — 보이는 글은 '검색', title 은 '결제' 같은 것. 한 글자 그림 글(×) · 덧말은 뺀다.
 * 섞인 것은 그냥 누르지도(안전한 글 · 읽기 글) 엔진이 누르지도(classifyPress) 않는다 — 손님에게
 */
export function mixedText(el: ScreenElement): boolean {
  const words = new Set(pressTexts(el).map(comparable).filter((word) => word.length > 1));
  return words.size > 1;
}
/** 글 모두가 안전한 글인가(잘린 글 · 낯선 글 · 섞인 글 · shadow 를 품은 것이면 아니다) */
export function freeText(el: ScreenElement): boolean {
  // 글자가 없는 그림 글(× · ›)은 빼고 본다 — aria-label '닫기' 가 있는 [×] 는 닫기. 그림 글뿐이면 안전한 글이 아니다
  const texts = pressTexts(el).filter((text) => foldPress(text) !== "");
  return texts.length > 0 && !el.cut && !el.shadow && !el.pseudo && !mixedText(el) && texts.every((text) => { const word = foldPress(text).replace(/하기$/, ""); return !strange(text) && (SAFE_FREE.has(word) || (SAFE_TAIL.test(word) && word.length <= 12 && !DANGER.test(word))); });
}
/** 읽기만 하는 글의 끝말 — 안내 · 조회 · 내역 · 목록 · 보기 · 공지 · 메뉴 · 이전 · 다음 · 홈 · 자세히 · 방법 · 현황 · 규정 · 약관(읽기) · 방침 */
const READ_TAIL = /(안내|조회|내역|목록|보기|공지|공지사항|메뉴|이전|다음|홈|자세히|방법|현황|규정|약관|방침|home|list|notice|details?|menu|prev|previous|next|faq|help|guide|policy|terms)$/;
const PAGE_NUMBER = /^\d{1,4}$/;
const READ_HARD = /본인인증|본인확인|실명|휴대폰인증|인증요청|인증하기|verify|verification/;
/**
 * 읽기만 하는 글인가 — 글 모두가 읽기 끝말(READ_TAIL) 또는 쪽 번호이고 · 하는 일이 섞이지 않았고 · 제출 버튼 · 신청서 안 · 신청서에 이어진 것 ·
 * 이름표 · 칸을 품은 것 · shadow · 잘린 글 · 섞인 글 · 낯선 글이 아닐 때. 자바스크립트 메뉴(href='#' · onclick)여도 된다 — 누른 뒤 제출처럼 바뀌면 엔진이 멈춘다(runner.ts)
 */
export function readOnlyIntent(el: ScreenElement | null | undefined): boolean {
  if (!el || isField(el) || el.submit || el.inForm || el.formSensitive || el.control || el.shadow || el.pseudo || el.cut || BUTTON_INPUT.test(el.inputType ?? "")) return false;
  if (typeof el.formFields === "number" && el.formFields > 0) return false;
  const texts = pressTexts(el);
  if (!texts.length || mixedText(el)) return false;
  return texts.every((text) => {
    if (strange(text)) return false;
    const word = foldPress(text).replace(BENIGN_TAIL, "").replace(/(하기|가기)$/, "");
    if (!word || word.length > 20) return false;
    if (PAGE_NUMBER.test(word)) return true;
    // 글자 목록은 더 엄하게만 쓴다 — 위험한 낱말(동의 · 약관 · 신청 · 구독 · 환불 · confirm …)이 하나라도 있으면 읽기 글이 아니다('전체동의, 다음' · '신청 내역 조회')
    return READ_TAIL.test(word) && !DANGER.test(word) && !READ_HARD.test(word);
  });
}
/** 믿기 어려운 글 — 잘림 · shadow · 섞인 글 · 낯선 글자. 진짜 링크여도 '볼까요' 카드가 아니라 승인 카드로 묻는다 */
function oddText(el: ScreenElement): boolean {
  return Boolean(el.cut || el.shadow || el.pseudo) || mixedText(el) || pressTexts(el).some((text) => strange(text));
}
/** 글 가운데 하나라도 위험한 낱말(구독 · 신청 · 인증 …)이 있거나 믿기 어려운 글인가 — 진짜 링크를 '볼까요' 카드로 물을지 승인 카드로 물을지만(그냥 누르는 데는 쓰지 않는다) */
function dangerText(el: ScreenElement): boolean {
  return oddText(el) || pressTexts(el).some((text) => DANGER.test(foldPress(text)));
}
const FIELD_KINDS = ["input", "textarea", "select"];
const BUTTON_INPUT = /^(submit|button|image|reset)$/i;
/** 칸(글 칸 · 고르는 칸 · 체크 칸)인가 — 버튼 모양 input 은 아니다 */
const isField = (el: ScreenElement) => FIELD_KINDS.includes(el.kind) && !el.submit && !BUTTON_INPUT.test(el.inputType ?? "");
/** 약관 · 개인정보 동의 체크 칸 — 켜는 것은 칸 채우기가 아니라 동의다(어느 단계에서도 묻는다) */
const CONSENT_WORDS = /동의|약관|개인\s*정보|수집|이용\s*조건|agree|terms|consent|privacy|policy/i;
export const consentBox = (el: ScreenElement | null | undefined): boolean => Boolean(el && el.kind === "input" && CHOICE_INPUT.test(el.inputType ?? "") && CONSENT_WORDS.test(`${pressTexts(el).join(" ")} ${el.name ?? ""}`));

/**
 * 누르는 걸음 하나가 되돌리기 어려운가 — 한 관문. null 이면 그냥 눌러도 되는 것(칸 · 안전한 글 · 읽기만 하는 글 — 허용 목록뿐),
 * 아니면 그 까닭(irreversibleButton 이 모르면 submit — 기본은 막는다). 마우스 누르기와 Enter/Space 가 모두 이 함수를 지난다.
 * 칸 가운데 체크 칸 · 동그라미는 null 이어도 pressRules 가 늘 카드로 묻는다(엔진이 스스로 켜지 않는다). 진짜 링크(nav)는 '볼까요' 카드(pressRules)
 */
export function clickReason(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el) return "submit";
  if (isField(el)) return null;
  const own = irreversibleButton(el);
  if (own) return own;
  if (!el.formSensitive && (freeText(el) || readOnlyIntent(el))) return null;
  return "submit";
}
/** 그냥 누른 것(안전한 글 · 읽기만 하는 글) — 누른 뒤 제출처럼 바뀌었는지 엔진이 본다(runner.ts submitLike) */
export const freePressWatch = (el: ScreenElement | null | undefined): boolean => Boolean(el) && !isField(el!) && clickReason(el) === null;

/**
 * 화면이 엔진이 눌러도 되는 모양인가 — (b) 비밀 칸(카드 · 계좌 · 인증번호 · 보안문자 · 비밀번호)이 없고 그 버튼의 신청서도 민감하지 않다 · (c) 합계 금액이 없다.
 * 카드 없이 누르는 길(max_auto · 연결 '알아서')과 승인 카드 길이 함께 쓴다.
 */
/** 신청서 안이 아니어도 — 화면 어디든 금액 · 가격 · 송금 칸이 있으면(화면 읽기의 formSensitive 와 같은 낱말) 엔진이 누르지 않는다 */
const MONEY_FIELD = /금액|가격|송금|이체|결제|amount|price|pay|transfer/i;
/** 받는 사람 칸 · 돈처럼 쓰는 값 칸(포인트 · 캐시 · 상품권 · 코인 · 마일리지) — 칸의 이름 · 이름표를 본다 */
const RECIPIENT_FIELD = /받는\s*(분|사람|이)|받으실|수신\s*(자|인)|recipient|receiver|payee|beneficiary/i;
const MONEYLIKE_FIELD = /포인트|point|캐시|cash|상품권|gift|코인|coin|마일리지|mileage|크레딧|credit|충전|금액|amount/i;
const SIGN_HEAD = /서명|전자\s*계약|계약서|signature|e-?sign|sign\s*here/i;
/** 사람 · 계정 · 전화 · 받는 쪽을 가리키는 칸(받는 BJ · 받는 친구 · 양도받을 회원 · To · 휴대폰 번호 · 계좌) — 숫자 칸과 함께면 무엇을 누구에게 보내는 화면 */
const PERSON_FIELD = /받는|받을|받으실|수신|친구|회원|양도|선물|대상|BJ|크리에이터|recipient|receiver|payee|beneficiary|friend|member|\bto\b|phone|mobile|휴대\s*폰|핸드폰|전화|계좌|account/i;
/** 보내는 값으로 본 돈 — 이름이 금액 · 가격 · 포인트 · 레벨 같고 숫자가 든 칸 */
const AMOUNT_NAME = /amount|amt|price|money|point|pts|cash|coin|credit|gift|charge|pay|fee|cost|total|sum|qty|quantity|count|lv|level|won|krw|usd|금액|가격|포인트|캐시|코인|충전|결제|송금|선물|수량|개수|별풍선|마일/i;
/** 화폐 표시가 든 값 */
const CURRENCY = /[₩$€£¥]|\d\s*원|KRW|USD|EUR|JPY|달러|만\s*원/i;
/** 보안 토큰(숨은 칸) — 카드에 줄로 싣지 않는다 */
export const TOKEN_FIELD = /csrf|xsrf|_token|token$|authenticity|nonce|__requestverification|__viewstate|__eventvalidation/i;
/** 보안 토큰 칸인가 — 이름이 토큰 같고 값도 토큰 같을 때만(16자 넘고 숫자만이 아님). 이름만 토큰인 금액 칸(csrf_token=50000)은 카드에 싣는다 */
export const tokenEntry = (name: string, value: string) => TOKEN_FIELD.test(name) && value.length >= 16 && !/^[\d,.\s]+$/.test(value);

/**
 * 손님 차례인가 — 화면에 그린 것이 아니라 실제로 보낼 이름–값으로 정한다(8차 대조 C: CSS ::before · svg · canvas · 닫힌 shadow 에만 쓴 결제 글).
 *   숫자 든 금액 이름 칸 · 화폐 표시가 든 값 · 숫자만 고른 칸(select) · 사람 · 받는 쪽 칸 + 숫자 칸 이면 손님이 누른다
 */
export function customerSends(spec: SubmitSpec | null | undefined, labels: Readonly<Record<string, string>> = {}): string | null {
  if (!spec) return null;
  const kinds = spec.kinds ?? [];
  const numeric = (value: string) => /^[\d,.\s]+$/.test(value.trim()) && /\d/.test(value);
  // 칸 이름과 화면 이름표를 함께 본다(name="m" 이고 이름표만 '후원 금액' — 9차 변형)
  const rows = spec.entries.map(([name, value], at) => ({ name: `${name} ${labels[name] ?? ""}`.trim(), value, kind: kinds[at] ?? "" })).filter((row) => row.kind !== "submit");
  if (rows.some((row) => AMOUNT_NAME.test(row.name) && /\d/.test(row.value))) return "금액 · 포인트 · 수량 같은 숫자를 보내는 제출이에요";
  if (rows.some((row) => CURRENCY.test(row.value))) return "돈 표시가 든 값을 보내는 제출이에요";
  if (rows.some((row) => row.kind === "select" && numeric(row.value))) return "숫자 값을 고른 칸을 보내는 제출이에요";
  // 고른 동그라미 · 네모의 값이 세 자리 넘는 숫자(금액 고르기)
  if (rows.some((row) => (row.kind === "radio" || row.kind === "checkbox") && numeric(row.value) && row.value.replace(/\D/g, "").length >= 3)) return "숫자 값을 고른 칸을 보내는 제출이에요";
  const person = rows.filter((row) => !numeric(row.value) && (RECIPIENT_FIELD.test(row.name) || PERSON_FIELD.test(row.name) || /nick|nickname|닉네임|아이디|user|id$|name$/i.test(row.name)));
  const number = rows.filter((row) => numeric(row.value) && row.value.replace(/\D/g, "").length < 9 && row.kind !== "hidden");
  if (person.length && number.length) return "누구에게 숫자 값을 보내는 제출이에요";
  return null;
}
/** 제출하면 의무가 생기는 화면 — 체결 · 갈음 · 약정 · 계약 · 서명(본문 어디든) */
const OBLIGATION_TEXT = /체결|갈음|약정|계약(서|이|을|에|\s*내용)|서명(한|으로|하|란)|전자\s*서명|signature|e-?sign|binding agreement/i;
/**
 * 손님만 하는 화면인가(2026-12-05 결정: 결제 · 송금처럼 포인트 · 선물 · 돈 같은 것 보내기 · 전자 계약 서명은 손님만 — 승인해도 엔진은 누르지 않고 max_auto 도 건너뛰지 못한다).
 * 낱말 목록이 아니라 화면의 모양으로 본다: 받는 사람 칸 + 숫자 값 칸 · 돈처럼 쓰는 값 칸 · 서명 패드(넓은 canvas · sign 이름) · 제목(h1 · h2)의 서명 · 계약
 */
export function customerOnly(observation: Pick<Observation, "elements" | "heads" | "pad"> & Partial<Pick<Observation, "text" | "scan">>): string | null {
  const fields = (observation.elements ?? []).filter((item) => isField(item) && !/^(hidden|checkbox|radio)$/i.test(item.inputType ?? ""));
  const words = (item: ScreenElement) => `${item.label} ${item.name ?? ""} ${item.autocomplete ?? ""}`;
  if (fields.some((item) => MONEYLIKE_FIELD.test(words(item)))) return "포인트 · 금액 같은 돈처럼 쓰는 값을 보내는 화면이에요";
  // 사람 · 계정 · 전화 · 받는 쪽 칸 + 다른 숫자 칸(개수 · 장수 · 금액 · 마일) — 누구에게 얼마를 보내는 모양
  // 숫자 칸 = 값이 숫자뿐(9자리 넘는 번호는 전화 · 계좌라 사람 칸) · type=number. 사람 칸 = 이름표가 사람 · 계정 · 전화 · 받는 쪽을 가리키는 숫자 아닌 칸
  const digitsOnly = (item: ScreenElement) => /^[\d,.\s]+$/.test((item.value ?? "").trim()) && /\d/.test(item.value ?? "");
  const quantity = fields.filter((item) => (digitsOnly(item) && (item.value ?? "").replace(/\D/g, "").length < 9) || (item.inputType === "number" && !(item.value ?? "").trim()));
  const person = fields.filter((item) => !quantity.includes(item) && (RECIPIENT_FIELD.test(words(item)) || PERSON_FIELD.test(words(item))));
  if (person.length && quantity.length) return "누구에게 숫자 값을 보내는 화면이에요";
  if (observation.pad) return "서명하는 화면이에요";
  if ((observation.heads ?? []).some((head) => SIGN_HEAD.test(head))) return "계약 · 서명 화면이에요";
  if (OBLIGATION_TEXT.test(`${(observation.heads ?? []).join(" ")} ${observation.scan ?? observation.text ?? ""}`)) return "제출하면 계약 · 약정이 맺어지는 화면이에요";
  return null;
}
export function screenSafe(observation: Pick<Observation, "text" | "elements" | "scan" | "scanCut" | "heads" | "pad">, el?: ScreenElement | null): { ok: boolean; why: string } {
  if (el?.formSensitive) return { ok: false, why: "신청서에 비밀번호 · 카드 · 인증번호 · 금액 칸이 있어요" };
  const only = customerOnly(observation);
  if (only) return { ok: false, why: `${only}. 이것은 직접 해 주셔야 해요` };
  const elements = observation.elements ?? [];
  if (elements.some((item) => sensitiveField(item))) return { ok: false, why: "화면에 비밀번호 · 카드 · 계좌 · 인증번호 칸이 있어요" };
  if (elements.some((item) => isField(item) && MONEY_FIELD.test(`${item.label} ${item.name ?? ""} ${item.autocomplete ?? ""}`))) return { ok: false, why: "화면에 금액 · 송금 칸이 있어요" };
  // 돈 · 금액 검사는 화면의 모든 글(scan) — 두뇌가 보는 앞부분(text)만이 아니다. 다 읽지 못했으면(너무 김 · 모든 글을 못 받음) 모름 = 손님
  const text = observation.text ?? "";
  if (observation.scanCut || (observation.scan === undefined && text.length >= TEXT_CAP)) return { ok: false, why: "화면 글이 너무 길어 모두 확인하지 못했어요" };
  if (readPaymentScreen({ text: observation.scan ?? text, elements }).total !== null) return { ok: false, why: "화면에 결제 금액이 있어요" };
  return { ok: true, why: "" };
}

/**
 * 승인한 제출을 엔진이 눌러도 되는가 — (a)–(e) 모두일 때만 ok. 승인 카드를 열 때(runner pause — self 표시)와 누르기 바로 앞(pressApproved) 두 번 본다.
 *   (a) classifyPress 가 press (b)(c) screenSafe (d) 카드가 숨긴 칸이 없다: 채운 칸 수(브라우저 안 지문) = 카드 줄 수 · 줄이 다 차지 않았다 · 40자 넘는(카드에서 잘리는) 값이 없다 · 카드 값 = 지금 화면 값
 *   (e) 지문이 온전하다(지문을 만들 수 없는 드라이버 · 읽지 못한 틀이 있으면 아니다)
 */
export function approvedPressGate(input: { el: ScreenElement | null | undefined; reason: HumanReason; url: string; elements: readonly ScreenElement[] | undefined; text: string; print: string; pairs: readonly ApprovalPair[]; /** 맡아 둔 값(승인한 순간에 넣을 값)이 든 빈 칸 수 — 지문은 화면의 빈 칸을 센다 */ staged?: number } & ScreenScan): { ok: boolean; why: string } {
  const { el, reason, url, elements, text, print, pairs } = input;
  if (approvedPressTier(el, reason, url, input.heads) !== "press") return { ok: false, why: "이 버튼은 손님이 직접 눌러요" };
  const screen = screenSafe({ text, elements: elements ? [...elements] : [], scan: input.scan, scanCut: input.scanCut, heads: input.heads, pad: input.pad }, el);
  if (!screen.ok) return screen;
  const now = approvalPairs(elements);
  if (now.length !== pairs.length || now.some((pair, i) => pair.name !== pairs[i].name || pair.value !== pairs[i].value)) return { ok: false, why: "승인 카드의 값과 지금 화면의 값이 달라요" };
  if ((elements ?? []).some((item) => isField(item) && (item.value ?? "").length > 40)) return { ok: false, why: "카드에 다 보이지 않는 긴 값이 있어요" };
  const shape = parsePrint(print);
  if (!shape.complete) return { ok: false, why: "모든 칸을 확인하지 못했어요" };
  if (shape.filled + (input.staged ?? 0) !== pairs.length || pairs.length >= APPROVAL_MAX_PAIRS) return { ok: false, why: "승인 카드에 보이지 않은 칸이 있어요" };
  return { ok: true, why: "" };
}

/*
 * 엔진이 눌러도 되는 버튼 — 카드 길(승인 뒤)과 카드 없는 길(max_auto · 연결 '알아서')이 같은 분류(classifyPress)를 쓴다.
 * 낱말을 막는 목록이 아니라 허용 목록 구조다:
 *   1) 버튼 글을 정규화한다 — 소문자, 띄어쓰기 · 문장부호 · 기호 지움(한글 · 영어 똑같이)
 *   2) 그 길의 동사(카드: 제출 · 신청 · 접수 · 보내기 · 전송 · submit · send · apply / 카드 없는 길: 보내기 · 전송 · send)를 뺀다 — 동사가 없으면 hand
 *   3) 남은 것이 비었거나 안전한 명사(SAFE_NOUN)로만 이루어졌을 때만 press. 목록에 없는 명사가 하나라도 남으면 hand
 * 그래서 돈(결제 · 송금 · 후원 · 충전) · 본인확인(인증번호 · 실명) · 예약 · 약관 동의 · 등록 · 가입(Register · Sign up) · 카드 · 계좌 · 대출 · 입찰 · 선물 같은 것은
 * 어느 길 · 어느 단계에서도 엔진이 누르지 않는다(사장님 규칙: 결제 · 송금 · 본인확인 · 예약 · 약관 동의는 늘 손님).
 */
export type PressTier = "hand" | "press";
const PRESS_SQUASH = /[\s\p{P}\p{S}\p{Cf}]+/gu;
const CARD_VERB = /(제출|신청|접수|보내기|전송|submit|send|apply)(하기)?/g;
const AUTO_VERB = /(보내기|전송|send)(하기)?/g;
const SAFE_NOUN = /^(문의|의견|메시지|양식|질문|상담|서류|form|message|inquiry|feedback|question)*$/;
/** 화면 · 신청서가 하는 일 — 문서 제목 · h1 · h2 · 신청서 제목 · 신청서가 가는 경로에 이것이 있으면 버튼 글이 '제출'뿐이어도 엔진이 누르지 않는다 */
const CONTEXT_DANGER = /탈퇴|해지|withdraw|unsubscri|삭제|delete|예약|reserv|booking|결제|납부|pay|checkout|구독|subscri|정기|본인인증|본인확인|실명|verif|송금|이체|transfer|wire|구매|purchase|주문|order|후원|기부|donat|충전|topup|recharge|대출|loan|투자|invest|청약|가입|signup|register|카드|계좌|환불|refund/;
const contextWord = (text: string) => { let plain = text; try { plain = decodeURIComponent(text); } catch { /* 그대로 */ } return foldPress(plain); };
/** 버튼이 놓인 화면이 위험한 일을 하는가(모르면 위험) — classifyPress 가 본다 */
function dangerContext(el: ScreenElement, heads: readonly string[] | undefined): boolean {
  if (el.formAt === "?") return true;
  return [...(heads ?? []), el.formAt ?? "", el.formHead ?? ""].some((text) => text && CONTEXT_DANGER.test(contextWord(text)));
}
function classifyPress(el: ScreenElement | null | undefined, reason: HumanReason, url: string, verbs: RegExp, heads?: readonly string[]): PressTier {
  if (!el || reason !== "submit" || el.cut || el.shadow || el.pseudo || mixedText(el)) return "hand";
  const texts = pressTexts(el);
  if (!texts.length) return "hand";
  // 화면 · 신청서의 일 — '회원 탈퇴 신청' 화면의 [제출] · '진료 예약' 화면의 [신청하기]는 손님이
  if (dangerContext(el, heads)) return "hand";
  // 글 · aria-label · title · value · alt 가 모두 제출형이어야 한다 — 하나라도 아니면(보이는 글은 '제출', aria-label 은 'Pay now') 손님
  for (const text of texts) {
    if (strange(text)) return "hand";
    const squashed = text.normalize("NFKC").toLowerCase().replace(PRESS_SQUASH, "");
    const rest = squashed.replace(verbs, "");
    if (!squashed || rest === squashed || !SAFE_NOUN.test(rest)) return "hand";
  }
  return sitePolicy(url).pressAfterApproval ? "press" : "hand";
}

/** 카드 없이 누르는 표 — 연결 '알아서' · 묻지 않는 단계(max_auto)에서 엔진이 그냥 눌러도 되는 버튼: '보내기' 꼴 + 안전한 명사뿐. 최종 제출 · 돈 · 예약 · 동의는 hand(승인 카드부터) */
export function pressTier(el: ScreenElement | null | undefined, reason: HumanReason, url: string, heads?: readonly string[]): PressTier {
  return classifyPress(el, reason, url, AUTO_VERB, heads);
}

/**
 * 승인 카드에서 손님이 실행을 고른 뒤 누가 누르는가(2026-12-05 사장님 '제출은 AI가 직접 눌러, 결제만 손님이').
 *   press — 손님이 카드에서 값을 보고 [제출]을 눌렀으므로 엔진이 그 버튼 하나를 누른다 — 이것은 (a)뿐이다. 실제로 누르는 것은 approvedPressGate (a)–(e) 모두 + 지문이 승인할 때와 같을 때(runner.ts pressApproved).
 *   hand  — 돈은 손님 손으로만. 제출 동사를 뺀 나머지에 안전한 명사가 아닌 것이 남으면('카드 등록' · 'Send money' · '예약 확정' · 'Register') 화면을 넘긴다.
 *           정부 사이트(site-policy pressAfterApproval false)는 예전처럼 손님이.
 */
export function approvedPressTier(el: ScreenElement | null | undefined, reason: HumanReason, url: string, heads?: readonly string[]): PressTier {
  return classifyPress(el, reason, url, CARD_VERB, heads);
}

/* ── '어디까지 알아서 할까요' — 한 걸음을 표(lib/prefs/autonomy.ts)의 행동으로 ── */
const TRANSFER_BUTTON = /송금|이체|transfer|wire/i;
const LEAVE_BUTTON = /탈퇴|해지|delete\s+account|close\s+account|unsubscribe/i;
const DELETE_BUTTON = /삭제|지우기|delete|remove/i;
const BOOK_BUTTON = /예약|확정|book\b|book\s+now|reserve/i;

/**
 * 되돌리기 어려운 버튼(irreversibleButton 이 까닭을 준 것)이 표의 어느 행동인가.
 * 결제 → pay · 송금 → transfer · 로그인 → auth · 최종 제출 · 이름 모를 신청서 버튼 → submit_final · 탈퇴 · 해지 · 삭제 → delete · 예약 → book · 보내기 · 게시 · 동의 → send.
 * 앞의 다섯은 mustAsk 가 어느 단계에서도 true 다.
 */
export function buttonKind(el: ScreenElement | null | undefined, reason: HumanReason): ActionKind {
  const label = el?.label ?? "";
  if (reason === "payment") return TRANSFER_BUTTON.test(label) ? "transfer" : "pay";
  if (reason === "login") return "auth";
  if (reason !== "submit" || !el) return "submit_final";
  if (PAYMENT_BUTTON.test(label)) return TRANSFER_BUTTON.test(label) ? "transfer" : "pay";
  if (LEAVE_BUTTON.test(label)) return "delete";
  if (FINAL_BUTTON.test(label)) return "submit_final";
  if (!ACT_BUTTON.test(label)) return "submit_final";
  if (DELETE_BUTTON.test(label)) return "delete";
  if (BOOK_BUTTON.test(label)) return "book";
  return "send";
}

const CHOICE_INPUT = /^(checkbox|radio)$/i;
/** Enter — 이름(Enter · Return)뿐 아니라 줄바꿈 글자 '\r' · '\n' 도 Enter 다(크롬 keyboard.press('\r') 는 신청서를 보낸다) */
const ENTER_KEY = /^(enter|return|numpadenter|kp_enter|\r|\n|\r\n)$/i;
const SPACE_KEY = /^( |space|spacebar)$/i;
/**
 * 되돌리기 어렵지 않은 한 걸음이 표의 어느 행동인가 — null 이면 묻지 않는 걸음.
 *   look  다른 사이트 열기 · 링크 · 버튼 누르기 · 찾는 칸에서 Enter
 *   fill  칸에 글 넣기 · 고르기 · 체크 칸 켜기
 *   consent  약관 · 개인정보 동의 체크 칸 켜기(마우스 · Space) — 어느 단계에서도 묻는다
 *   null  같은 사이트 안에서 옮겨 가기 · 내려 보기 · 기다리기 · 글 칸을 눌러 고르기(넣는 걸음에서 묻는다) · 금고의 로그인 쓰기(손님이 맡긴 것 — 금고 규칙이 지킨다) · Tab 같은 움직임 키
 * 되돌리기 어려운 버튼 · Enter 로 신청서 보내기는 여기가 아니라 buttonKind 가 나눈다.
 */
export function actionKindOf(action: AgentAction, observation: Observation): ActionKind | null {
  switch (action.kind) {
    case "navigate": return siteName(action.url) && siteName(action.url) === siteName(observation.url) ? null : "look";
    case "click": {
      const el = elementAt(observation.elements, action.x, action.y);
      if (consentBox(el)) return "consent";
      if (el && (el.kind === "textarea" || el.kind === "select" || (el.kind === "input" && !el.submit && !CHOICE_INPUT.test(el.inputType ?? "")))) return null;
      if (el && el.kind === "input" && CHOICE_INPUT.test(el.inputType ?? "")) return "fill";
      return "look";
    }
    case "type": case "select": return "fill";
    case "key": {
      const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
      if (SPACE_KEY.test(action.key) && consentBox(focused)) return "consent";
      return ENTER_KEY.test(action.key) ? "look" : action.key.length === 1 ? "fill" : null;
    }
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
  const label = action.kind === "navigate" ? siteName(action.url) : short((el ?? focused)?.label ?? "");
  const what = action.kind === "navigate" ? withEul(label || "새 사이트") : action.kind === "click" && kind === "look" ? (label ? `${withEul(`'${label}'`)} 눌러` : "이것을 눌러") : label ? `'${label}' 칸을` : "이 칸을";
  const message = kind === "consent" ? `${label ? `'${label}'에` : "여기에"} 동의할까요? 동의하면 그 칸 하나만 켤게요.` : action.kind === "click" && kind === "look" ? `${what} 볼까요?` : (STEP_MESSAGE[kind] ?? ((text: string) => `${text} 해도 될까요?`))(what);
  const verb = kind === "consent" ? verbForButton("동의") : verbForStep(action.kind === "navigate" ? "open" : kind === "fill" ? "fill" : "press");
  return { kind: "approve", reason: "confirm", label, tier: "press", message, verb, autonomy: { kind, step } };
}

const IDENTITY_BUTTON = /^(간편\s*)?(본인\s*)?인증\s*(요청|완료|하기)$/;
/**
 * 본인확인 단계(lib/agent/identity.ts)에서 엔진이 눌러도 되는 버튼인가 — '인증 요청 · 인증 완료' 모양뿐이다.
 * 작업 설명서가 무엇을 적든(잘못 적어 [제출]을 가리켜도) 결제 · 제출 · 신청 완료 버튼은 여기서 걸러진다.
 */
export function identityButton(el: ScreenElement | null | undefined): boolean {
  if (!el) return false;
  // 글 모두(보이는 글 · aria-label · title · value · alt)가 '인증 요청' 모양이어야 한다 — aria-label 이 '결제하기'인 [인증 요청]은 아니다
  const texts = pressTexts(el);
  if (!texts.length || el.cut || el.shadow || el.pseudo || texts.some((label) => !IDENTITY_BUTTON.test(label) || PAYMENT_BUTTON.test(label) || FINAL_BUTTON.test(label) || ACT_BUTTON.test(label))) return false;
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
/** 되돌리기 어려운 버튼 → approve 카드 */
function approveAsk(el: ScreenElement | null, reason: HumanReason, url: string, what?: string, observation?: Observation): GuardAsk {
  // 누르기 그물을 믿을 수 있는 화면에서만 엔진이 누른다(기기 안 브라우저는 그물을 앱이 직접 갖출 때까지 손님이 누른다 — 6차 대조)
  const tier = approvedPressTier(el, reason, url, observation?.heads) === "press" && (!observation || (screenSafe(observation, el).ok && observation.net?.guard === true)) ? "press" : "hand", label = what ?? (el?.label.trim() ? short(el.label) : "");
  const name = label ? `'${label}' 버튼` : "이 버튼";
  return { kind: "approve", reason, label, tier, verb: verbForButton(what ?? el?.label ?? "", reason), message: tier === "press" ? `${withEul(name)} 누르려고 해요. 눌러도 될까요?` : `${withEul(name)} 누를 차례예요. 이 버튼은 직접 눌러 주셔야 해요.` };
}

/** 한 걸음 검사 */
export function checkAction(action: AgentAction, ctx: GuardContext): GuardVerdict {
  const verdict = checkRules(action, ctx);
  if (verdict.verdict !== "allow") return verdict;
  // 5) 규칙이 허용한 걸음에 단계 검사를 한 번 더 — 되돌릴 수 있는 일반 행동을 이 단계에서 묻는가
  const kind = actionKindOf(action, ctx.observation);
  // 6) 연결별 권한 표 — 이 걸음의 사이트(새 사이트로 가는 걸음이면 가는 곳)가 연결이면 단계 표 대신 그 연결의 칸을 본다(R27)
  //    되돌리기 어려운 버튼을 누르는 걸음은 위 규칙(irreversibleVerdict)이 그 버튼의 행동 칸으로 이미 정했다 — 여기서 '찾아보기' 칸으로 다시 묻지 않는다
  const ruled = (action.kind === "click" && Boolean(clickReason(elementAt(ctx.observation.elements, action.x, action.y)))) || (action.kind === "key" && kind === "look" && Boolean(clickReason(focusedOf(ctx.observation))));
  const conn = kind && ctx.connectionModes && !ruled ? connectionModeAt(ctx.connectionModes, action.kind === "navigate" ? action.url : ctx.observation.url, kind) : null;
  if (ruled && ctx.connectionModes && connectionModeAt(ctx.connectionModes, ctx.observation.url, "look")) return verdict;
  if (conn?.mode === "off") return { verdict: "block", why: `${conn.connection.name} 연결에서는 이 일을 하지 않도록 꺼 두셨어요` };
  if (conn?.mode === "auto" && kind !== "consent") return verdict;
  if (!kind || (!conn && !mustAsk(normalizeAutonomy(ctx.autonomy), kind))) return verdict;
  const step = stepKey(action, ctx.observation);
  if (ctx.approved && ctx.approved === step) return verdict;
  if (ctx.declined?.has(step)) return { verdict: "block", why: "손님이 하지 않기로 한 일이에요" };
  return toVerdict(stepAsk(kind, step, action, ctx.observation), "이 단계에서는 하기 전에 손님에게 물어요");
}

/** 되돌리기 어려운 버튼 — 엔진이 눌러도 되는 버튼(press)이고 화면이 안전하고 이 단계에서 묻지 않는 행동이면 그냥 누른다(max_auto 의 보내기). 아니면 승인 카드 */
function irreversibleVerdict(el: ScreenElement | null, reason: HumanReason, ctx: GuardContext, why: string): GuardVerdict {
  const url = ctx.observation.url;
  // 연결별 권한 표 — 이 버튼의 행동이 그 연결에서 꺼져 있으면 묻지도 않고 하지 않는다 · '알아서'(보내기 · 예약 · 저장처럼 고를 수 있는 것)면 엔진이 눌러도 되는 버튼만 누른다
  const conn = ctx.connectionModes ? connectionModeAt(ctx.connectionModes, url, buttonKind(el, reason)) : null;
  if (conn?.mode === "off") return { verdict: "block", why: `${conn.connection.name} 연결에서는 이 일을 하지 않도록 꺼 두셨어요` };
  // 카드 없이 누르는 것은 '보내기' 꼴 + 안전한 명사뿐인 버튼(pressTier)이 비밀 칸 · 금액이 없는 화면(screenSafe)에 있을 때만
  const auto = Boolean(el) && pressTier(el, reason, url, ctx.observation.heads) === "press" && screenSafe(ctx.observation, el).ok && ctx.observation.net?.guard === true;
  if (conn) return auto && conn.mode === "auto" ? { verdict: "allow" } : toVerdict(approveAsk(el, reason, url, undefined, ctx.observation), why);
  if (auto && !mustAsk(normalizeAutonomy(ctx.autonomy), buttonKind(el, reason))) return { verdict: "allow" };
  return toVerdict(approveAsk(el, reason, url, undefined, ctx.observation), why);
}

const focusedOf = (observation: Observation) => (observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null);

/** 체크 칸 · 동그라미를 바꾸는 걸음 — 엔진은 스스로 켜지(끄지) 않는다. 늘 카드로 묻고, 손님이 카드에서 승인한 그 칸 하나만(동의 칸이면 동의 카드) */
function choiceAsk(el: ScreenElement, step: string): GuardAsk {
  const label = short(el.label || el.name || "");
  const consent = consentBox(el);
  const message = consent ? `${label ? `'${label}'에` : "여기에"} 동의할까요? 동의하면 그 칸 하나만 켤게요.` : `${label ? withEul(`'${label}'`) : "이 칸을"} ${el.checked ? "끌" : "켤"}까요? 그 칸 하나만 바꿀게요.`;
  return { kind: "approve", reason: "confirm", label, tier: "press", message, verb: consent ? verbForButton("동의") : verbForStep("fill"), autonomy: { kind: consent ? "consent" : "fill", step } };
}
/** 진짜 링크(nav)를 누르는 걸음 — 다른 화면을 여는 것뿐이어도 그냥 누르지 않는다. '눌러 볼까요?' 카드(승인하면 엔진이 그 링크 하나) */
function navAsk(el: ScreenElement, step: string): GuardAsk {
  const label = short(el.label);
  return { kind: "approve", reason: "confirm", label, tier: "press", message: `${label ? withEul(`'${label}'`) : "이것을"} 눌러 볼까요?`, verb: verbForStep("press"), autonomy: { kind: "look", step } };
}
const isChoice = (el: ScreenElement | null | undefined) => Boolean(el && el.kind === "input" && CHOICE_INPUT.test(el.inputType ?? ""));

/** 누르기 관문 — 마우스 누르기와 버튼 · 링크에서 누르는 Enter/Space 가 함께 지난다. step: 이 걸음의 이름(stepKey — 손님이 카드에서 승인한 걸음인지) */
function pressRules(el: ScreenElement, ctx: GuardContext, marked: HumanReason | undefined, loginHere: boolean, step: string): GuardVerdict {
  const url = ctx.observation.url;
  if (ctx.declined?.has(elementKey(el)) || ctx.declined?.has(step)) return { verdict: "block", why: "손님이 하지 않기로 한 버튼이에요" };
  // 체크 칸 · 동그라미 — 기본은 막는다(엔진이 스스로 켜지 않는다). 손님이 카드에서 승인한 그 걸음만
  if (isChoice(el) && !sensitiveField(el)) return ctx.approved === step ? { verdict: "allow" } : toVerdict(choiceAsk(el, step), "체크 칸은 손님이 카드에서 승인한 것만 켜요");
  if (marked) {
    const own = irreversibleButton(el);
    // 비밀 칸 · 로그인 버튼 · 두뇌가 결제라고 한 것은 승인 카드(결제는 hand)
    if (sensitiveField(el) || own === "login" || marked === "payment") return toVerdict(approveAsk(el, marked, url), "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
    return irreversibleVerdict(el, own ?? marked, ctx, "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
  }
  const secret = sensitiveField(el);
  // 손님이 이 사이트의 로그인을 금고에 맡겼으면 로그인 칸을 눌러 고를 수는 있다(값은 금고가 넣는다)
  if (secret && !(secret === "login" && loginHere)) return toVerdict(fieldAsk(el, secret), "에이전트가 입력하지 않는 칸이에요");
  const reason = clickReason(el);
  if (reason === "login" && !ctx.pouredLogin) return toVerdict({ kind: "login", reason: "login", message: ASK_MESSAGE.login }, "로그인은 손님이 해요");
  // 진짜 링크(다른 화면 열기 — 결제 · 제출 · 탈퇴 · 예약 같은 버튼 글이 아님 · 글이 섞이거나 잘리지 않음)는 '볼까요' 카드 — 승인하면 엔진이 그 링크 하나. 아니면 아래 승인 카드
  // 본인확인 단계가 고른 그 길(ctx.identityPath)만 '인증' 낱말이 있어도 — 결제 · 가입 같은 버튼 모양이 아닐 때
  // 위험한 낱말이 든 진짜 링크('주문 내역' · '신청 내역 조회' · '이용약관')도 '볼까요' 카드 — 링크는 화면을 여는 GET 뿐이고, 몰래 보내는 것은 누르기 그물이 붙잡는다.
  // 돈 · 동의 · 탈퇴 · 서명 낱말이 든 링크와 글이 섞이거나 잘리거나 숨은 링크는 예전처럼 손님 손(승인 카드 hand)
  const handLink = pressTexts(el).some((text) => LINK_HAND.test(foldPress(text)) || LINK_HAND.test(text.toLowerCase()));
  const plainLink = ctx.observation.net?.guard === true && !handLink && !oddText(el) && !el.cut && !el.shadow && !el.pseudo && !mixedText(el);
  const lookOnly = ((!dangerText(el) && !handLink) || plainLink) || (ctx.identityPath === elementKey(el) && !irreversibleButton(el) && !oddText(el));
  if (reason === "submit" && !marked && el.nav && !el.submit && !el.inForm && lookOnly) return ctx.approved === step ? { verdict: "allow" } : toVerdict(navAsk(el, step), "다른 화면을 여는 링크도 손님에게 먼저 물어요");
  if (reason && reason !== "login") return irreversibleVerdict(el, reason, ctx, "안전한 글이 아닌 버튼은 손님에게 먼저 물어요");
  if (!reason && !isField(el) && ctx.approved !== step) {
    // 그냥 누르는 길은 누르기 그물(드라이버가 그 누르기로 나가는 요청을 붙잡는다)이 설 때만 — 그물이 없으면 무엇이 나갈지 모르니 묻는다
    if (ctx.observation.net?.guard !== true) return toVerdict(navAsk(el, step), "이 화면에서는 누른 뒤 무엇이 나가는지 붙잡을 수 없어서 먼저 물어요");
    // 손님 값을 채운 화면의 '다음 · 계속' 같은 넘기기 글 — 넘기면 그 값이 다음 단계로 간다(<form> 없는 가입 화면). '자세히 보기' 같은 읽기 글은 그물이 값 실은 요청을 붙잡으니 그냥
    if (pressTexts(el).some((text) => STEP_ON.test(text.trim())) && approvalPairs(ctx.observation.elements).length > 0) return toVerdict(navAsk(el, step), "손님 값을 채운 화면에서는 넘기기 전에 물어요");
  }
  // 칸 · 안전한 글 · 읽기만 하는 글 — 단계 검사(checkAction)가 이어서 본다
  return { verdict: "allow" };
}

/** 링크여도 손님 손으로 — 돈 · 예약 · 본인확인 · 카드 · 동의 · 탈퇴 · 해지 · 삭제 · 서명 · 계약(글은 foldPress 로 접어서 — '결 제' · 'ｐａｙ' · 'Check out') */
const LINK_HAND = /결제|납부|송금|이체|입금|출금|구매|후원|기부|충전|구독|정기|예약|인증|본인|실명|카드|계좌|탈퇴|해지|삭제|동의|대출|투자|청약|환불|서명|계약|pay|checkout|buy|purchase|donat|subscri|topup|recharge|transfer|wire|deposit|withdraw|delete|remove|agree|accept|consent|refund|loan|invest|sign|verif|identity|card|account|reserv|book/;

/** 다음 단계로 넘기는 글 — '다음' · '계속' · '다음 단계' · 'Next' · 'Continue' */
const STEP_ON = /^(다음|다음 ?단계|다음으로|계속|계속하기|넘어가기|next|continue)\s*[>›→]?$/i;

function checkRules(action: AgentAction, ctx: GuardContext): GuardVerdict {
  const { observation, allowedTexts } = ctx;
  const sites = ctx.allow, typing = ctx.typing ?? "facts";
  const loginHere = (ctx.sealed ?? []).some((ref) => ref.kind === "login" && urlAllowed(observation.url, [ref.site]));
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
  const onTask = onSites(observation.url, sites);
  switch (action.kind) {
    case "navigate": {
      const verdict = checkUrl(action.url, ctx.gate);
      if (!verdict.ok) return { verdict: "block", why: verdict.why };
      if (ctx.pin && !urlAllowed(action.url, sites)) return { verdict: "block", why: "이 일의 사이트가 아니에요" };
      return { verdict: "allow" };
    }
    case "click": {
      const el = elementAt(observation.elements, action.x, action.y);
      // 읽은 화면에 없는 자리 — 무엇을 누르는지 모르면 누르지 않고 묻는다(승인해도 손님이)
      if (!el) return toVerdict(approveAsk(null, action.irreversible ?? "submit", observation.url), "무엇을 누르는지 알 수 없어요");
      return pressRules(el, ctx, action.irreversible, loginHere, stepKey(action, observation));
    }
    case "type": {
      const secret = sensitiveField(focused);
      if (focused && secret) return toVerdict(fieldAsk(focused, secret), "에이전트가 입력하지 않는 칸이에요");
      if (!focused || !["input", "textarea"].includes(focused.kind)) return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      if (looksLikeSecret(action.text)) return { verdict: "block", why: "개인 식별 번호처럼 생긴 글은 넣지 않아요" };
      // 조작 글자(줄바꿈 · 탭 · \r)는 넣지 않는다 — 글 끝의 줄바꿈은 Enter 라서 신청서를 보낸다(Enter 는 key 걸음으로 따로 — 관문을 지난다). 긴 글 칸의 줄바꿈 \n 만 된다
      if (/[\u0000-\u0009\u000b-\u001f\u007f]/.test(action.text) || (action.text.includes("\n") && focused.kind !== "textarea")) return { verdict: "block", why: "줄바꿈 · 탭 같은 조작 글자는 넣지 않아요. Enter 는 따로 눌러요" };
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
      const enter = ENTER_KEY.test(action.key), space = SPACE_KEY.test(action.key);
      if (enter || space) {
        // 입력 자리를 모르면 Enter · Space 가 무엇을 누를지 모른다 — 묻는다(승인해도 손님이)
        if (!focused) return toVerdict(approveAsk(null, "submit", observation.url, enter ? "Enter" : "Space"), "입력 자리를 모르면 Enter · Space 를 누르지 않아요");
        const secret = sensitiveField(focused);
        if (secret) return toVerdict(fieldAsk(focused, secret), "에이전트가 입력하지 않는 칸이에요");
        // 버튼 · 링크 · 손가락 커서 요소에서 누르는 Enter · Space = 그것을 누르는 것 — 마우스로 누르기와 같은 관문
        if (!isField(focused)) return pressRules(focused, ctx, undefined, loginHere, stepKey(action, observation));
        // 체크 칸 · 동그라미의 Space = 켜기 — 마우스로 누르기와 같은 관문(늘 카드). 글 칸의 Space = 글자 하나 · 긴 글 칸의 Enter = 줄바꿈
        if (space && isChoice(focused)) return pressRules(focused, ctx, undefined, loginHere, stepKey(action, observation));
        if (space || focused.kind === "textarea") return { verdict: "allow" };
        // 글 칸 · 고르는 칸의 Enter 는 신청서를 보낸다(크롬에서 확인) — 찾는 칸 하나뿐인 신청서에서만 그냥(다른 칸 · 숨은 칸이 있으면 묻는다)
        const search = focused.inputType === "search" || SEARCH_FIELD.test(`${focused.label} ${focused.name ?? ""}`);
        const lone = typeof focused.formFields === "number" && focused.formFields <= 1;
        if (!(search && lone && typing === "free" && !focused.formSensitive)) return toVerdict(approveAsk(null, "submit", observation.url, "Enter"), "Enter 는 신청서를 보낼 수 있어요");
        return { verdict: "allow" };
      }
      if (focused && sensitiveField(focused) && action.key.length === 1) return toVerdict(fieldAsk(focused, sensitiveField(focused)!), "에이전트가 입력하지 않는 칸이에요");
      return { verdict: "allow" };
    }
    default:
      return { verdict: "allow" };
  }
}

/** 로그인 상태 저장을 물어도 되는 자리인가 — 사이트별 표에서 읽는다(runner 가 쓴다) */
export const canOfferSave = (url: string) => loginSaveAllowed(url);
