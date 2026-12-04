import { loginSaveAllowed, sitePolicy } from "./site-policy";
import { checkUrl, onSites, type UrlGate } from "./net-guard";
import type { RequestKind } from "./requests";
import type { AgentAction, HumanReason, Observation, ScreenElement, SealedRefView } from "./types";

/*
 * 안전 규칙 — 두뇌가 무엇이든(대본 · Claude), 일이 무엇이든(작업 설명서가 있든 없든) 한 걸음마다 이 검사를 지나야 브라우저에 닿는다.
 * 일마다 허용 사이트 목록에 기대던 안전을 일반 규칙으로 옮겼다(scripts/agent-run.test.ts · scripts/agent-general.test.ts 가 고정).
 *   1) 주소: https 공개 사이트만. 사설 · 내부 주소 · 우리 자신의 주소 · 금지 스킴으로 가지 않는다(net-guard.ts). 연결하기처럼 한 사이트에 묶인 일(pin)은 그 사이트 밖으로도 가지 않는다
 *   2) 되돌리기 어려운 버튼(제출 · 신청 · 결제 · 송금 · 보내기 · 삭제 · 탈퇴 · 동의 확정 …)은 에이전트가 누르지 않는다 — 승인 요청 카드(approve)로 묻는다.
 *      승인해도 결제 · 송금 · 최종 제출은 이 단계에서 누르지 않고 화면을 넘긴다(pressTier 표의 hand). 그 밖은 승인한 그 버튼 하나만 엔진이 누른다(press).
 *      손님이 거절한 버튼은 다시 묻지도 누르지도 않는다
 *   3) 비밀번호 · 주민등록번호 · 카드 · 계좌 · 인증번호 칸에는 에이전트가 입력하지 않는다 — 손님에게 넘긴다(login · otp · browser 카드)
 *      — 하나뿐인 예외: 손님이 금고에 맡긴 그 사이트의 로그인(use_secret). 값은 금고가 드라이버에 바로 넣고 두뇌는 보지 못한다
 *   4) 손님 정보(사업 정보 · 금고 값)는 과제의 사이트에만 넣는다 — 페이지가 시켜서 간 다른 사이트에는 넣지 않는다.
 *      신청서 칸 표가 있는 일(typing "facts")은 표의 값만 넣는다(지어낸 값 금지). 표가 없는 자유 과제(typing "free")는 찾는 말 같은 글을 넣을 수 있다.
 *      개인 식별 번호처럼 생긴 글은 어디에도 넣지 않는다
 * 판단은 두뇌의 말이 아니라 드라이버가 읽은 화면 요소로 한다. 두뇌가 스스로 표시(irreversible)하면 그것도 따른다.
 * 캡차 풀이 · 자동화 숨기기 · 사용자 에이전트 위장은 없다 — 보안문자 · 차단을 만나면 손님에게 화면을 넘긴다.
 */

/** 손님에게 물을 것 — 승인 요청 카드의 종류와 글. tier: approve 일 때 승인 뒤 누가 누르는가(hand: 손님이 화면에서 · press: 엔진이 그 버튼 하나) */
export type GuardAsk = { kind: RequestKind; reason: HumanReason; message: string; label?: string; tier?: PressTier };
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

const SECRET_WORDS = /비밀\s*번호|패스워드|암호|주민\s*(등록)?\s*번호|외국인\s*등록\s*번호|카드\s*번호|유효\s*기간|cvc|cvv|계좌|인증\s*번호|인증\s*코드|보안\s*(문자|코드|카드)|otp|password|passwd|pwd|pin\b|ssn|card|account|captcha|one-time/i;
const PAYMENT_FIELD = /카드|유효\s*기간|cvc|cvv|계좌|card|account/i;
const CAPTCHA_FIELD = /보안\s*문자|자동\s*입력\s*방지|captcha/i;
const OTP_FIELD = /인증\s*(번호|코드)|otp|one-time|보안\s*코드/i;

/** 에이전트가 입력하면 안 되는 칸인가 — 넘겨받을 까닭을 돌려준다(아니면 null) */
export function sensitiveField(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || !["input", "textarea", "select"].includes(el.kind)) return null;
  const words = `${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`;
  const secret = el.inputType === "password" || /^(cc-|one-time-code|current-password|new-password)/.test(el.autocomplete ?? "") || SECRET_WORDS.test(words);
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

const PAYMENT_BUTTON = /결제|납부|송금|이체|입금|구매|주문\s*하기|pay|purchase|checkout|buy|place\s+order|transfer/i;
/** 끝을 내는 버튼 — 승인해도 이 단계에서는 에이전트가 누르지 않는다 */
const FINAL_BUTTON = /제출|접수\s*하기|신청\s*완료|신청서?\s*(제출|보내기)|최종\s*(확인|신청|등록)|발행|서명|가입\s*완료|탈퇴|해지|submit|sign\b|confirm\s+order|delete\s+account|close\s+account|unsubscribe/i;
/** 되돌리기 어렵지만 끝은 아닌 버튼 — 승인한 그 버튼 하나만 엔진이 누를 수 있다 */
const ACT_BUTTON = /보내기|전송|발송|게시|삭제|지우기|동의하고|동의\s*(합니다|확인|완료)|예약\s*(하기|확정|완료)|확정|send\b|post\b|publish|delete|remove|agree|accept\s+all|book\s+now|reserve/i;
const LOGIN_BUTTON = /로그인|인증\s*(요청|하기|완료)|본인\s*인증|log\s*in|sign\s*in/i;
/** 신청서를 보내는 버튼이어도 눌러도 되는 것 — 찾기 · 조회(업종 검색 · 주소 찾기). 그 밖에는 글자가 무엇이든('빠른 접수' · '다음' · 글자 없음) 손님에게 묻는다 */
const SEARCH_BUTTON = /검색|조회|찾기|search|find|look\s*up/i;
const SEARCH_FIELD = /검색|찾기|search|query|keyword|^q$/i;

/** 누르면 되돌릴 수 없는 버튼인가 — 결제 · 제출 · 로그인(본인인증) 가운데 무엇인지 */
export function irreversibleButton(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || ["input", "textarea", "select"].includes(el.kind) && !el.submit) return null;
  if (PAYMENT_BUTTON.test(el.label)) return "payment";
  // 비밀번호가 든 신청서를 보내는 버튼 = 로그인 · 본인인증
  if (el.submit && el.formSensitive) return "login";
  if (el.kind !== "link" && LOGIN_BUTTON.test(el.label) && el.submit) return "login";
  if (FINAL_BUTTON.test(el.label) || ACT_BUTTON.test(el.label)) return "submit";
  if (el.submit && !SEARCH_BUTTON.test(el.label)) return "submit";
  return null;
}

/**
 * 승인 뒤 누가 누르는가 — hand: 손님이 화면에서 직접(결제 · 송금 · 최종 제출 · 이름 모를 신청서 버튼 · 정부 사이트의 모든 것) · press: 엔진이 승인받은 그 버튼 하나.
 * 다음 단계에서 '최종 제출도 승인하면 누른다'로 넓히려면 이 표만 바꾼다.
 */
export type PressTier = "hand" | "press";
export function pressTier(el: ScreenElement | null | undefined, reason: HumanReason, url: string): PressTier {
  if (!el || reason !== "submit") return "hand";
  if (PAYMENT_BUTTON.test(el.label) || FINAL_BUTTON.test(el.label) || !ACT_BUTTON.test(el.label)) return "hand";
  return sitePolicy(url).pressAfterApproval ? "press" : "hand";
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
/** approve 카드의 단추 글 — [예, 아니오] */
export const APPROVE_OPTIONS: Record<PressTier, [string, string]> = { press: ["눌러 주세요", "하지 않을래요"], hand: ["화면에서 직접 누를게요", "하지 않을래요"] };

const toVerdict = (ask: GuardAsk, why: string): GuardVerdict => ({ verdict: "ask", action: { kind: "ask_human", reason: ask.reason, message: ask.message }, ask, why });
const short = (text: string) => { const one = text.replace(/\s+/g, " ").trim(); return one.length > 20 ? `${one.slice(0, 20)}…` : one; };
/** 되돌리기 어려운 버튼 → approve 카드 */
function approveAsk(el: ScreenElement | null, reason: HumanReason, url: string, what?: string): GuardAsk {
  const tier = pressTier(el, reason, url), label = what ?? (el?.label.trim() ? short(el.label) : "");
  const name = label ? `'${label}' 버튼` : "이 버튼";
  return { kind: "approve", reason, label, tier, message: tier === "press" ? `${name}을 누르려고 해요. 눌러도 될까요?` : `${name}을 누를 차례예요. 이 버튼은 직접 눌러 주셔야 해요.` };
}

/** 한 걸음 검사 */
export function checkAction(action: AgentAction, ctx: GuardContext): GuardVerdict {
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
      if (el && ctx.declined?.has(elementKey(el))) return { verdict: "block", why: "손님이 하지 않기로 한 버튼이에요" };
      if (action.irreversible) return toVerdict(approveAsk(el, action.irreversible, observation.url), "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
      const secret = sensitiveField(el);
      // 손님이 이 사이트의 로그인을 금고에 맡겼으면 로그인 칸을 눌러 고를 수는 있다(값은 금고가 넣는다)
      if (el && secret && !(secret === "login" && loginHere)) return toVerdict(fieldAsk(el, secret), "에이전트가 입력하지 않는 칸이에요");
      const button = irreversibleButton(el);
      if (button === "login" && !ctx.pouredLogin) return toVerdict({ kind: "login", reason: "login", message: ASK_MESSAGE.login }, "로그인은 손님이 해요");
      if (button && button !== "login") return toVerdict(approveAsk(el, button, observation.url), "되돌릴 수 없는 버튼은 손님에게 먼저 물어요");
      return { verdict: "allow" };
    }
    case "type": {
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
      // 두뇌가 쓸 수 있는 것은 아이디 · 비밀번호 · 로그인 상태뿐 — 본인확인 정보(이름 · 생년월일 · 휴대폰)는 엔진의 본인확인 단계만 넣는다
      if (ref.kind !== "login" || (action.part !== "username" && action.part !== "password")) return { verdict: "block", why: "아이디 · 비밀번호가 아닌 항목이에요" };
      // 맡긴 그 사이트의 화면에서만 — 닮은 가짜 사이트 · 페이지가 시켜서 간 다른 사이트에 넣지 않는다
      if (!urlAllowed(observation.url, [ref.site])) return { verdict: "block", why: "이 로그인을 맡긴 사이트가 아니에요" };
      if (!focused || focused.kind !== "input") return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      // 비밀번호는 브라우저가 가려 주는 칸에만 넣는다
      if (action.part === "password" && focused.inputType !== "password") return { verdict: "block", why: "비밀번호는 가려지는 칸에만 넣어요" };
      if (action.part === "username" && focused.inputType === "password") return { verdict: "block", why: "아이디를 비밀번호 칸에 넣지 않아요" };
      return { verdict: "allow" };
    }
    case "key": {
      // Enter 는 신청서를 보낼 수 있다 — 칸 안에서 누르면 제출 버튼과 같게 본다(찾는 칸에서 누르는 것만 빼고)
      if (/^(enter|return|numpadenter)$/i.test(action.key) && focused) {
        const secret = sensitiveField(focused);
        if (secret) return toVerdict(fieldAsk(focused, secret), "에이전트가 입력하지 않는 칸이에요");
        const search = focused.inputType === "search" || SEARCH_FIELD.test(`${focused.label} ${focused.name ?? ""}`);
        // 고르는 칸에서 눌러도 신청서가 나간다(크롬에서 확인) — 줄바꿈이 되는 긴 글 칸만 빼고 모두
        if (!(search && typing === "free") && (focused.kind === "input" || focused.kind === "select" || focused.submit)) return toVerdict(approveAsk(null, irreversibleButton(focused) ?? "submit", observation.url, "Enter"), "Enter 는 신청서를 보낼 수 있어요");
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
