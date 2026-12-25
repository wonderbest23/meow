import { TALK_MESSAGES } from "./protocol";
import { talkEnabled, talkOpenToAll } from "./config";
import { openAllToSignedIn } from "../landing/editor-preview";

/*
 * 자율 채팅의 문 — 화면(/plan/talk)과 API(/api/talk)가 같이 쓴다. next 전용 기능을 쓰지 않아 시험이 그대로 돈다.
 *   꺼져 있음(TALK_ENABLED 가 "1" 이 아님) → 404 성격의 '아직 준비 중' — 로그인 여부와 상관없이 가장 먼저(있는 줄도 모르게)
 *   로그인 안 함 → 401 · 운영자 계정 아님 → 403(안내 문구는 꺼져 있을 때와 같다)
 *   손님에게 열기(TALK_OPEN_TO_ALL 이 "1") → 운영자가 아닌 로그인 계정도 통과한다(operator: false). 기본은 꺼짐.
 *     대화만 열린다 — 서버 브라우저 대행(start_work)은 /api/agent/* 와 같은 문(lib/agent/remote/service.ts)이 따로 운영자만 통과시키고,
 *     하루 말 수는 손님 한도(TALK_CUSTOMER_DAILY_TURNS)를 쓴다(계정 한도 표 lib/account-limits.ts).
 * 운영자 판별은 실행형 에이전트와 같은 곳(lib/agent/remote/server.ts 의 agentDeps.isOperator → HOMEPAGE_EDITOR_PREVIEW_EMAILS)을 넘겨받는다.
 *   operator = 진짜 운영자(한도 · 지우기 같은 (나) 문이 쓴다) · sees = 운영자에게만 보이던 기능을 볼 수 있나(운영자, 또는 모두에게 열기 OPEN_ALL_TO_SIGNED_IN —
 *   lib/landing/editor-preview.ts). 모두에게 열기가 켜지면 대화도 열린다. 어느 문이 어느 값을 쓰는지는 lib/access/feature-gates.ts 표.
 * 규칙 시험: scripts/talk-engine.test.ts · scripts/talk-entry.test.ts
 */
export type TalkIdentity = { userId: string; email: string | null; ownerHash: string };
export type TalkGateWhy = "ok" | "off" | "login" | "not_operator";
export type TalkGate = { ok: true; identity: TalkIdentity; operator: boolean; sees: boolean } | { ok: false; why: Exclude<TalkGateWhy, "ok">; status: 404 | 401 | 403; code: string; message: string };

/**
 * 로그인한 계정이면 누구나 대화 문을 지나는가 — 계정을 묻지 않고 스위치만으로 아는 경우(손님에게 열기 · 모두에게 열기).
 * 미들웨어가 로그인 쿠키만 보고 첫 화면(/ · /plan)을 그리기 전에 대화로 바로 보낼 때 쓴다(lib/talk/entry.ts signedInFirstScreen).
 * talkGate 와 같은 판단이어야 한다 — 시험 scripts/first-screen-one-hop.test.ts 가 모든 스위치 조합으로 맞춰 본다.
 */
export function talkOpenToEveryone(env: Record<string, string | undefined> = process.env): boolean {
  return talkEnabled(env) && (openAllToSignedIn(env) || talkOpenToAll(env));
}

/**
 * 보기만 하는 화면의 문 — 찾아보기 세 보기 · 사업 상세 · 창업 정보 목록은 로그인 전에도 열린다(2026-12-25: 처음 온 사람이 로그인 벽부터 만났다).
 * 꺼져 있거나 열리지 않은 계정은 talkGate 그대로 닫힌다. 맡기기 · 저장처럼 계정이 있어야 하는 일은 그 자리에서 로그인을 묻는다. 규칙 시험: scripts/rule-guest-first-use.test.ts
 */
export function browseOpen(gate: TalkGate): boolean {
  return gate.ok || gate.why === "login";
}

export function talkGate(identity: TalkIdentity | null, deps: { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean }): TalkGate {
  if (!talkEnabled(deps.env)) return { ok: false, why: "off", status: 404, code: "TALK_CLOSED", message: TALK_MESSAGES.closed };
  if (!identity) return { ok: false, why: "login", status: 401, code: "ACCOUNT_LOGIN_REQUIRED", message: TALK_MESSAGES.login };
  const operator = deps.isOperator(identity.email);
  const sees = operator || openAllToSignedIn(deps.env ?? process.env);
  if (!sees && !talkOpenToAll(deps.env)) return { ok: false, why: "not_operator", status: 403, code: "TALK_NOT_OPEN", message: TALK_MESSAGES.closed };
  return { ok: true, identity, operator, sees };
}
