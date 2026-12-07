import table from "../../rules/human-demands.json";
import type { FailKind } from "./fail-kinds";
import type { AgentRequest, RequestKind } from "./requests";
import type { Observation, ScreenElement } from "./types";

/*
 * 손님에게 넘기는 장면 표(정본 lib/rules/human-demands.json)를 읽는 곳 — 요구 종류 × 결과 갈래마다 넘기는 카드와 다음 행동.
 * 엔진(runner.ts)은 칸의 한 줄(실패 종류 표의 이름)을 여기서 읽고, 시험(scripts/human-demands.test.ts)은 표의 모든 칸을 돈다.
 * 화면 읽기도 여기 — 사이트 이름 없이 화면 글 · 칸 모양만 보는 일반 규칙(인증번호 화면 · 앱 승인 기다림 · 시간 지남 · 다시 보내기 단추 · 찾은 아이디).
 * 이 파일은 금고 값 · 화면 그림을 다루지 않는다.
 */
export type DemandId = "credentials" | "second_password" | "personal_info" | "code" | "app_approval" | "qr" | "cert_ars" | "simple_auth" | "captcha" | "terms" | "choice" | "irreversible" | "payment" | "document";
export type OutcomeId = "ok" | "wrong" | "expired" | "declined" | "blocked" | "lost";
export type NextId = "continue" | "same_card" | "pick_way" | "wait" | "say_stop";
export type CellState = "done" | "todo" | "na";
export type DemandCell = { state: CellState; next?: NextId; line?: FailKind; lineWays?: FailKind; note?: string };
export type Demand = { id: DemandId; name: string; card: Exclude<RequestKind, "other">; cells: Record<OutcomeId, DemandCell> };

export const DEMAND_TABLE = table as unknown as { cards: string[]; outcomes: Array<{ id: OutcomeId; name: string }>; nexts: Array<{ id: NextId; name: string }>; demands: Demand[] };
export const DEMANDS: readonly Demand[] = DEMAND_TABLE.demands;
export const OUTCOMES: readonly OutcomeId[] = DEMAND_TABLE.outcomes.map((item) => item.id);

export function demandCell(demand: DemandId, outcome: OutcomeId): DemandCell {
  const found = DEMANDS.find((item) => item.id === demand)?.cells[outcome];
  if (!found) throw new Error(`표에 없는 칸: ${demand}.${outcome}`);
  return found;
}
/** 칸의 한 줄(실패 종류 표의 이름) — 다른 길이 보이면 lineWays */
export function demandLine(demand: DemandId, outcome: OutcomeId, ways = false): FailKind {
  const cell = demandCell(demand, outcome);
  const line = (ways && cell.lineWays) || cell.line;
  if (!line) throw new Error(`한 줄이 없는 칸: ${demand}.${outcome}`);
  return line;
}

/** 대기 중이던 카드 → 요구 종류(거절 · 닫음 칸을 고를 때) */
export function demandOf(request: Pick<AgentRequest, "kind" | "reason" | "app" | "vault">, approval: boolean): DemandId {
  if (request.kind === "otp") return "code";
  if (request.kind === "choice") return "choice";
  if (request.kind === "approve") return request.reason === "payment" ? "payment" : "irreversible";
  if (request.kind === "login") return request.app ? (approval ? "app_approval" : "simple_auth") : "credentials";
  if (request.reason === "captcha") return "captcha";
  if (request.reason === "payment") return "payment";
  return "document";
}

/* ── 화면 읽기(일반 규칙) ── */

const fields = (observation: Pick<Observation, "elements">) => (observation.elements ?? []).filter((el) => !el.offscreen && (el.kind === "input" || el.kind === "textarea" || el.kind === "select") && el.inputType !== "checkbox" && el.inputType !== "radio" && el.inputType !== "hidden");
const CODE_WORDS = /인증\s*(번호|코드)|otp|one-time|보안\s*코드/i;
/** 인증번호 칸(비밀번호 칸이 아닌) — guard.ts 가 손님 몫으로 막는 칸과 같은 낱말 */
export const isCodeField = (el: ScreenElement) => (el.kind === "input" || el.kind === "textarea") && el.inputType !== "password" && (el.autocomplete === "one-time-code" || CODE_WORDS.test(`${el.label} ${el.name ?? ""} ${el.autocomplete ?? ""}`));
/** 인증번호를 보냈다는 글 — 칸만 있고 아직 안 보냈으면 손님에게 넘기지 않는다(받기 단추는 두뇌 · 엔진이 누른다) */
const CODE_SENT = /(인증\s*(번호|코드)|코드|번호)[^.\n]{0,12}(보냈|발송|전송)|(받은|온)\s*인증\s*(번호|코드)|인증\s*(번호|코드)를?\s*(넣어|입력해)\s*주세요/;
/** 인증번호 화면 — 보냈다는 글 + 빈 인증번호 칸 */
export function codeShown(observation: Pick<Observation, "text" | "elements">): ScreenElement | null {
  const text = observation.text ?? "";
  if (!CODE_SENT.test(text)) return null;
  return fields(observation).find((el) => isCodeField(el)) ?? null;
}
export const CODE_WRONG = /(인증\s*(번호|코드)|코드)[^.\n]{0,8}(일치하지|맞지\s*않|틀렸|잘못|올바르지)|잘못된\s*(인증\s*)?(번호|코드)/;
/** 시간 지남 — 인증번호 · 앱 승인 둘 다 */
export const TIME_PASSED = /(유효\s*)?시간이\s*(지났|초과|만료)|시간\s*초과|만료(되었|됐|되어)|(expired|timed\s*out)/i;

/** 앱 승인 기다림 — 입력칸 없이 '앱에서 승인 · 인증해 주세요' 글(2단계 알림) */
const APPROVAL_ASK = /(앱|휴대\s*폰|핸드폰|기기)[^.\n]{0,30}(승인|인증)[^.\n]{0,12}(해\s*주세요|하세요|하십시오|해주세요|해 주십시오)|2단계\s*인증\s*(알림|요청)|(승인|인증)\s*알림을?\s*(보냈|전송|발송)/;
export function approvalShown(observation: Pick<Observation, "text" | "elements">): boolean {
  return APPROVAL_ASK.test(observation.text ?? "") && !fields(observation).some((el) => el.inputType === "password" || isCodeField(el) || el.inputType === "text");
}

/*
 * QR 찍기 로그인 — 'QR 코드를 휴대폰으로 찍어(스캔해) 로그인' 화면(2026-12-07 사장님: 다른 앱으로 넘기는 로그인은 휴대폰 안 브라우저에서).
 * 서버 브라우저에 뜬 QR 은 같은 휴대폰을 든 손님이 찍을 수 없다. 아이디 · 비밀번호 칸이 보이면 아니다(QR 은 다른 길 링크일 뿐 — 그 칸으로 한다).
 * 앱 승인 알림(approvalShown)은 여기가 아니다 — 알림이 손님 휴대폰으로 가니 서버에서도 된다
 */
const QR_SCAN = /(QR|큐알)\s*(코드)?[^.\n]{0,40}(스캔|촬영|찍|인식|비춰)|(스캔|촬영|찍어|인식)[^.\n]{0,20}(QR|큐알)|scan(ning)?[^.\n]{0,40}QR|QR[^.\n]{0,20}scan/i;
const LOGIN_WORDS = /로그인|log\s*in|sign\s*in/i;
export function qrLoginShown(observation: Pick<Observation, "text" | "elements">): boolean {
  const text = observation.text ?? "";
  if (!QR_SCAN.test(text) || !LOGIN_WORDS.test(text)) return false;
  return !fields(observation).some((el) => el.inputType === "password" || el.inputType === "text" || el.inputType === "email" || el.inputType === "tel");
}

/** 다시 받기 · 다시 보내기 단추(제출 단추는 아님) */
const RESEND = /다시\s*(받기|보내기|요청|전송)|재\s*(전송|발송|요청)|인증\s*(번호|코드)?\s*재/;
export function resendButton(elements: readonly ScreenElement[] | undefined): ScreenElement | null {
  return (elements ?? []).find((el) => !el.offscreen && (el.kind === "button" || el.kind === "link") && RESEND.test(el.label)) ?? null;
}

/** 찾은 아이디 — '아이디는 ○○ 입니다' · '아이디: ○○' 모양(가려진 별표 포함). 없으면 null */
export function foundIdIn(text: string | undefined): string | null {
  const hit = (text ?? "").match(/아이디(?:는|:|：)\s*['"“]?([A-Za-z0-9._@*+-]{2,40})['"”]?\s*(?:입니다|이에요|예요|$|\s)/);
  return hit ? hit[1] : null;
}

/** 이어 가는 한 줄들 — 실패가 아니라 다음으로 넘어갈 때(손님 말 · 기록) */
export const DEMAND_SAY = {
  approvalPassed: "로그인을 마쳤어요. 하던 일을 이어서 할게요",
  approvedByHuman: "휴대폰 앱에서 승인했어요",
  codeAsk: "문자나 앱으로 온 인증번호를 화면에 직접 넣어 주세요",
  foundId: (id: string) => `찾은 아이디는 ${id} 예요. 로그인 카드에 넣어 주세요`,
  stopOption: "그만두기",
  resendFallback: "다시 받기",
} as const;
/** 앱 승인 카드의 앱 이름(사이트마다 다르다 — 화면 글에서 읽지 않고 한 이름으로) */
export const APPROVAL_APP = "휴대폰 앱";
