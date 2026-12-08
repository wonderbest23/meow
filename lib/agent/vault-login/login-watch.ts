import { sensitiveField } from "../run/guard";
import type { Observation, ScreenElement } from "../run/types";

/*
 * 로그인 지켜보기 — 엔진이 금고의 아이디 · 비밀번호(저장해 둔 것이든 카드로 막 받은 시험 값이든)를 넣고 로그인을 누른 뒤,
 * 사이트가 받아 줬는지를 엔진이 본다. AI 를 부르지 않는다(runner.ts loginLook).
 * 규칙: 로그인이 틀리면 손님은 같은 자리에서 다시 넣을 수 있다 · 성공 전에는 저장하지 않는다(scripts/login-branches.test.ts)
 *   ok     비밀번호 칸이 사라졌다(다음 화면 · 인증번호 화면 포함) — 시험 값이면 이때 금고에 저장한다
 *   wrong  사이트가 틀렸다고 했다(오류 글 · 오류 창 — 창의 [확인]은 엔진이 닫는다) · 또는 누른 뒤 세 번 봐도 로그인 칸 그대로
 *   wait   아직 모른다(화면이 바뀌는 중) — 엔진이 잠깐 기다렸다 다시 본다
 *   hand   보안문자 — 지켜보기를 멈춘다(그 값은 확인되지 않았으니 저장하지 않는다). 두뇌가 손님에게 넘긴다
 *   blocked 사이트가 로그인을 막았다(계정 잠김 · 비정상 접근) — 돌아가지 않고 한 줄로 멈춘다(lib/rules/human-demands.json credentials.blocked)
 */
export type LoginSeen = { kind: "ok" } | { kind: "wrong"; close?: ScreenElement } | { kind: "wait" } | { kind: "hand" } | { kind: "blocked" };
/** 누른 뒤 이만큼 봐도 로그인 칸이 그대로면 틀린 것으로 본다(알림창은 드라이버가 이미 닫는다 — 글이 남지 않는 사이트) */
export const LOGIN_LOOKS = 3;
export const LOGIN_LOOK_MS = 800;

/** 사이트가 '틀렸다'고 하는 글 — 아이디 · 비밀번호 찾기 같은 늘 있는 글은 맞지 않는다 */
export const LOGIN_WRONG_TEXT = /(아이디|계정|ID)\s*(또는|나|와|및|·|\/|,)?\s*비밀번호(가|를)?\s*(다시\s*)?(확인해|일치하지|맞지\s*않|잘못|틀렸|올바르지)|비밀번호(가|를)\s*(다시\s*)?(확인해|일치하지|맞지\s*않|잘못|틀렸|올바르지)|(등록되지|존재하지)\s*않는\s*(아이디|계정|회원)|로그인(에|이)\s*실패|(incorrect|invalid|wrong)\s+(user\s*name|username|password|login|credentials)/i;
/** 사이트가 로그인을 막았다는 글 — 계정 잠김 · 접근 제한 · 비정상 시도 */
export const LOGIN_BLOCKED_TEXT = /(계정|아이디|로그인)[^.\n]{0,8}(잠겼|잠금\s*(되었|됐|처리)|잠긴|정지|제한되었|차단되었)|비정상적인\s*(접근|로그인|시도)|로그인\s*시도[^.\n]{0,10}(초과|제한)|account\s*(is\s*)?(locked|suspended)/i;
const CLOSE_LABEL = /^\s*(확인|닫기|ok|close)\s*$/i;
const CAPTCHA = /보안\s*문자|자동\s*입력\s*방지|로봇이\s*아닙니다|captcha/i;

/** 로그인을 누른 뒤 looks 번째로 본 화면 */
export function loginOutcome(observation: Pick<Observation, "text" | "elements">, looks: number): LoginSeen {
  const elements = observation.elements ?? [], text = observation.text ?? "";
  if (CAPTCHA.test(text) || elements.some((el) => sensitiveField(el) === "captcha")) return { kind: "hand" };
  if (LOGIN_BLOCKED_TEXT.test(text)) return { kind: "blocked" };
  const password = elements.some((el) => el.inputType === "password");
  if (LOGIN_WRONG_TEXT.test(text)) {
    const close = elements.find((el) => el.kind === "button" && !el.submit && CLOSE_LABEL.test(el.label));
    if (password || close) return { kind: "wrong", ...(close ? { close } : {}) };
  }
  if (!password) return { kind: "ok" };
  return looks >= LOGIN_LOOKS ? { kind: "wrong" } : { kind: "wait" };
}

/** 시험 중인 로그인(trial.ts)의 엔진 쪽 모습 — 엔진은 값을 보지 않고 저장 · 버리기만 부른다 */
/** remembers: 손님이 카드에서 '저장'을 골랐는가 — 고르지 않았으면 로그인이 맞아도 저장하지 않고 버린다 */
export type LoginTrial = { owns(refId: string): boolean; remembers(site: string): boolean; confirm(site: string): Promise<boolean>; drop(site: string): Promise<void>; dropAll(): Promise<void> };
/** 같은 사이트에서 이만큼 틀리면 카드 대신 화면 넘겨받기 */
export const LOGIN_MAX_FAILS = 3;

/** 로그인 버튼을 누른 걸음인가 — 로그인 버튼 클릭 · 비밀번호 칸에서 Enter */
export function pressesLogin(action: { kind: string; key?: string }, clicked: ScreenElement | null, loginButton: (el: ScreenElement) => boolean): boolean {
  if (action.kind === "click") return Boolean(clicked && loginButton(clicked));
  if (action.kind === "key") return /^enter$/i.test(action.key ?? "");
  return false;
}
