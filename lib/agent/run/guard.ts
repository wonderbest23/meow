import type { AgentAction, HumanReason, Observation, ScreenElement, SealedRefView } from "./types";

/*
 * 안전 규칙 — 두뇌가 무엇이든(대본 · Claude) 한 걸음마다 이 검사를 지나야 브라우저에 닿는다(scripts/agent-run.test.ts 가 고정).
 *   1) 허용 사이트 목록 밖으로 가지 않는다
 *   2) 제출 · 결제 · 신청 완료처럼 되돌릴 수 없는 버튼은 에이전트가 누르지 않는다 — 손님에게 넘긴다
 *   3) 비밀번호 · 주민등록번호 · 카드 · 계좌 · 인증번호 칸에는 에이전트가 입력하지 않는다 — 손님에게 넘긴다
 *      — 하나뿐인 예외: 손님이 금고에 맡긴 그 사이트의 로그인(use_secret). 값은 금고가 드라이버에 바로 넣고 두뇌는 보지 못한다
 *   4) 에이전트가 입력하는 글은 손님 사업 정보에서 나온 값뿐이다(지어낸 값 · 개인 식별 번호 모양은 막는다)
 *      — 고르는 칸은 화면에 있는 선택지 가운데, 사업 정보 값과 같거나 그 값 안의 낱말인 것만 고른다
 * 판단은 두뇌의 말이 아니라 드라이버가 읽은 화면 요소로 한다. 두뇌가 스스로 표시(irreversible)하면 그것도 따른다.
 */

export type GuardVerdict =
  | { verdict: "allow" }
  /** 손님에게 넘긴다 — 엔진이 이 ask_human 으로 바꿔 멈춘다 */
  | { verdict: "ask"; action: Extract<AgentAction, { kind: "ask_human" }>; why: string }
  /** 하지 않는다 — 두뇌에게 막혔다고 알려 준다 */
  | { verdict: "block"; why: string };

export type GuardContext = {
  observation: Observation; allow: readonly string[]; allowedTexts: readonly string[];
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

const PAYMENT_BUTTON = /결제|납부|송금|이체|입금|구매|주문\s*하기|pay|purchase|checkout|buy/i;
const SUBMIT_BUTTON = /제출|접수\s*하기|신청\s*완료|신청서?\s*(제출|보내기)|최종\s*(확인|신청|등록)|발행|서명|동의하고|가입\s*완료|탈퇴|해지|삭제|submit|sign\b|confirm\s+order/i;
const LOGIN_BUTTON = /로그인|인증\s*(요청|하기|완료)|본인\s*인증|log\s*in|sign\s*in/i;
/** 신청서를 보내는 버튼이어도 눌러도 되는 것 — 찾기 · 조회(업종 검색 · 주소 찾기). 그 밖에는 글자가 무엇이든('빠른 접수' · '다음' · 글자 없음) 손님이 누른다 */
const SEARCH_BUTTON = /검색|조회|찾기|search|find|look\s*up/i;

/** 누르면 되돌릴 수 없는 버튼인가 — 결제 · 제출 · 로그인(본인인증) 가운데 무엇인지 */
export function irreversibleButton(el: ScreenElement | null | undefined): HumanReason | null {
  if (!el || ["input", "textarea", "select"].includes(el.kind) && !el.submit) return null;
  if (PAYMENT_BUTTON.test(el.label)) return "payment";
  // 비밀번호가 든 신청서를 보내는 버튼 = 로그인 · 본인인증
  if (el.submit && el.formSensitive) return "login";
  if (el.kind !== "link" && LOGIN_BUTTON.test(el.label) && el.submit) return "login";
  if (SUBMIT_BUTTON.test(el.label)) return "submit";
  if (el.submit && !SEARCH_BUTTON.test(el.label)) return "submit";
  return null;
}

const IDENTITY_BUTTON = /^(간편\s*)?(본인\s*)?인증\s*(요청|완료|하기)$/;
/**
 * 본인확인 단계(lib/agent/identity.ts)에서 엔진이 눌러도 되는 버튼인가 — '인증 요청 · 인증 완료' 모양뿐이다.
 * 작업 설명서가 무엇을 적든(잘못 적어 [제출]을 가리켜도) 결제 · 제출 · 신청 완료 버튼은 여기서 걸러진다.
 */
export function identityButton(el: ScreenElement | null | undefined): boolean {
  if (!el) return false;
  const label = el.label.replace(/\s+/g, " ").trim();
  if (!IDENTITY_BUTTON.test(label) || PAYMENT_BUTTON.test(label) || SUBMIT_BUTTON.test(label)) return false;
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

const ASK_MESSAGE: Record<HumanReason, string> = {
  login: "여기서 로그인해 주세요",
  captcha: "보안문자를 직접 입력해 주세요",
  payment: "결제는 직접 확인하고 눌러 주세요",
  submit: "내용을 확인하고 직접 제출해 주세요",
  confirm: "이 부분은 직접 확인해 주세요",
};
export const askMessage = (reason: HumanReason) => ASK_MESSAGE[reason];
const ask = (reason: HumanReason, why: string): GuardVerdict => ({ verdict: "ask", action: { kind: "ask_human", reason, message: ASK_MESSAGE[reason] }, why });

/** 한 걸음 검사 */
export function checkAction(action: AgentAction, ctx: GuardContext): GuardVerdict {
  const { observation, allow, allowedTexts } = ctx;
  const loginHere = (ctx.sealed ?? []).some((ref) => ref.kind === "login" && urlAllowed(observation.url, [ref.site]));
  const focused = observation.focused === null || observation.focused === undefined ? null : observation.elements?.[observation.focused] ?? null;
  switch (action.kind) {
    case "navigate":
      return urlAllowed(action.url, allow) ? { verdict: "allow" } : { verdict: "block", why: "허용된 사이트가 아니에요" };
    case "click": {
      if (action.irreversible) return ask(action.irreversible, "두뇌가 되돌릴 수 없는 버튼이라고 표시했어요");
      const el = elementAt(observation.elements, action.x, action.y);
      const secret = sensitiveField(el);
      // 손님이 이 사이트의 로그인을 금고에 맡겼으면 로그인 칸을 눌러 고를 수는 있다(값은 금고가 넣는다)
      if (secret && !(secret === "login" && loginHere)) return ask(secret, "에이전트가 입력하지 않는 칸이에요");
      const button = irreversibleButton(el);
      if (button && !(button === "login" && ctx.pouredLogin)) return ask(button, "되돌릴 수 없는 버튼은 손님이 눌러요");
      return { verdict: "allow" };
    }
    case "type": {
      const secret = sensitiveField(focused);
      if (secret) return ask(secret, "에이전트가 입력하지 않는 칸이에요");
      if (!focused || !["input", "textarea"].includes(focused.kind)) return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      if (looksLikeSecret(action.text)) return { verdict: "block", why: "개인 식별 번호처럼 생긴 글은 넣지 않아요" };
      if (!allowedTexts.includes(action.text)) return { verdict: "block", why: "손님 사업 정보에 없는 값은 넣지 않아요" };
      return { verdict: "allow" };
    }
    case "select": {
      const el = elementAt(observation.elements, action.x, action.y);
      if (!el || el.kind !== "select") return { verdict: "block", why: "고르는 칸이 아니에요" };
      const secret = sensitiveField(el);
      if (secret) return ask(secret, "에이전트가 입력하지 않는 칸이에요");
      if (el.options && !el.options.includes(action.option)) return { verdict: "block", why: "그런 선택지가 없어요" };
      if (!fromBusinessFacts(action.option, allowedTexts)) return { verdict: "block", why: "손님 사업 정보에 없는 값은 고르지 않아요" };
      return { verdict: "allow" };
    }
    case "use_secret": {
      const ref = (ctx.sealed ?? []).find((item) => item.id === action.ref);
      if (!ref) return { verdict: "block", why: "금고에 없는 항목이에요" };
      if (!urlAllowed(`https://${ref.site}/`, allow) && !urlAllowed(`http://${ref.site}/`, allow)) return { verdict: "block", why: "허용된 사이트의 로그인이 아니에요" };
      if (action.part === "session") return ref.kind === "session" ? { verdict: "allow" } : { verdict: "block", why: "로그인 상태가 아닌 항목이에요" };
      // 두뇌가 쓸 수 있는 것은 아이디 · 비밀번호 · 로그인 상태뿐 — 본인확인 정보(이름 · 생년월일 · 휴대폰)는 엔진의 본인확인 단계만 넣는다
      if (ref.kind !== "login" || (action.part !== "username" && action.part !== "password")) return { verdict: "block", why: "아이디 · 비밀번호가 아닌 항목이에요" };
      // 맡긴 그 사이트의 화면에서만 — 닮은 가짜 사이트에 넣지 않는다
      if (!urlAllowed(observation.url, [ref.site])) return { verdict: "block", why: "이 로그인을 맡긴 사이트가 아니에요" };
      if (!focused || focused.kind !== "input") return { verdict: "block", why: "어느 칸에 넣는지 알 수 없어요" };
      // 비밀번호는 브라우저가 가려 주는 칸에만 넣는다
      if (action.part === "password" && focused.inputType !== "password") return { verdict: "block", why: "비밀번호는 가려지는 칸에만 넣어요" };
      if (action.part === "username" && focused.inputType === "password") return { verdict: "block", why: "아이디를 비밀번호 칸에 넣지 않아요" };
      return { verdict: "allow" };
    }
    case "key": {
      // Enter 는 신청서를 보낼 수 있다 — 칸 안에서 누르면 제출 버튼과 같게 본다
      if (/^(enter|return|numpadenter)$/i.test(action.key) && focused) {
        const secret = sensitiveField(focused);
        if (secret) return ask(secret, "에이전트가 입력하지 않는 칸이에요");
        // 고르는 칸에서 눌러도 신청서가 나간다(크롬에서 확인) — 줄바꿈이 되는 긴 글 칸만 빼고 모두
        if (focused.kind === "input" || focused.kind === "select" || focused.submit) return ask(irreversibleButton(focused) ?? "submit", "Enter 는 신청서를 보낼 수 있어요");
      }
      if (sensitiveField(focused) && action.key.length === 1) return ask(sensitiveField(focused)!, "에이전트가 입력하지 않는 칸이에요");
      return { verdict: "allow" };
    }
    default:
      return { verdict: "allow" };
  }
}
