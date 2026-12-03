import { TALK_MESSAGES } from "./protocol";
import { talkEnabled } from "./config";

/*
 * 자율 채팅의 문 — 화면(/plan/talk)과 API(/api/talk)가 같이 쓴다. next 전용 기능을 쓰지 않아 시험이 그대로 돈다.
 *   꺼져 있음(TALK_ENABLED 가 "1" 이 아님) → 404 성격의 '아직 준비 중' — 로그인 여부와 상관없이 가장 먼저(있는 줄도 모르게)
 *   로그인 안 함 → 401 · 운영자 계정 아님 → 403(안내 문구는 꺼져 있을 때와 같다)
 * 운영자 판별은 실행형 에이전트와 같은 곳(lib/agent/remote/server.ts 의 agentDeps.isOperator → HOMEPAGE_EDITOR_PREVIEW_EMAILS)을 넘겨받는다.
 * 규칙 시험: scripts/talk-engine.test.ts
 */
export type TalkIdentity = { userId: string; email: string | null; ownerHash: string };
export type TalkGateWhy = "ok" | "off" | "login" | "not_operator";
export type TalkGate = { ok: true; identity: TalkIdentity } | { ok: false; why: Exclude<TalkGateWhy, "ok">; status: 404 | 401 | 403; code: string; message: string };

export function talkGate(identity: TalkIdentity | null, deps: { env?: Record<string, string | undefined>; isOperator(email: string | null): boolean }): TalkGate {
  if (!talkEnabled(deps.env)) return { ok: false, why: "off", status: 404, code: "TALK_CLOSED", message: TALK_MESSAGES.closed };
  if (!identity) return { ok: false, why: "login", status: 401, code: "ACCOUNT_LOGIN_REQUIRED", message: TALK_MESSAGES.login };
  if (!deps.isOperator(identity.email)) return { ok: false, why: "not_operator", status: 403, code: "TALK_NOT_OPEN", message: TALK_MESSAGES.closed };
  return { ok: true, identity };
}
