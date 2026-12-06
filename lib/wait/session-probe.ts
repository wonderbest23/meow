import type { RunnerConfig } from "../agent/remote/config";
import { AGENT_KEY_HEADER } from "../agent/remote/token";
import { isBlockReason } from "../rules/wait-wake";
import type { CheckResult, Wait } from "./machine";

/*
 * 로그인해야 보이는 화면 확인(표 lib/rules/wait-wake.json 의 확인 길 session) — 오늘창업 서버 쪽. AI 를 부르지 않는다.
 *   묻는 곳      작업 서버 POST /watch(scripts/agent-runner/remote/core.ts · watch.ts) — 그 서버가 손님이 맡겨 둔 그 사이트 로그인 상태를 금고에서 꺼내
 *                (금고 API 의 허락 기간 규칙 그대로) 브라우저로 그 주소를 읽고 판정만 돌려준다
 *   누가         금고를 쓸 수 있는 계정만(ownerFor — lib/wait/borrowed-gates.ts: 맡긴 일의 금고와 같은 문). 아니면 묻지 않고 막힘(login → 연결 카드)
 *   보내는 것    가명(owner) · 주소 · 조건 · 기다림 번호(금고 사용 기록의 '어느 작업')뿐 — 이름 · 사업 · 계정 번호 · 목표 없음
 *   받는 것      판정(met · not_yet · blocked 까닭)만. 화면 글 · 주소가 와도 버린다
 *   답이 없으면  예전 작업 서버(404 — /watch 없음) → 지금처럼 막힘(login) · 바쁨(429) → later(확인으로 세지 않음) · 그 밖 → 막힘(network)
 * 하루 맡긴 일 장부 · 일 시작 길을 쓰지 않는다(브라우저로 읽기만 — 비용은 작업 서버 자리 하나, 확인 횟수 상한은 기다림 표 그대로).
 */
export type SessionProbeDeps = {
  runner: RunnerConfig | null;
  fetch: typeof fetch;
  /** 그 기다림 주인의 작업 서버 가명 — 금고를 쓸 수 없는 계정이면 null */
  ownerFor(wait: Wait): Promise<string | null>;
  timeoutMs?: number;
};
const LOGIN: CheckResult = { state: "blocked", reason: "login" };
const NETWORK: CheckResult = { state: "blocked", reason: "network" };

export function sessionProbe(deps: SessionProbeDeps): (wait: Wait) => Promise<CheckResult> {
  return async (wait) => {
    if (wait.check.how !== "session" || !deps.runner) return LOGIN;
    const owner = await deps.ownerFor(wait).catch(() => null);
    if (!owner) return LOGIN;
    try {
      const res = await deps.fetch(`${deps.runner.url}/watch`, {
        method: "POST", redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(deps.timeoutMs ?? 60_000),
        headers: { [AGENT_KEY_HEADER]: deps.runner.key, "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ owner, watchId: `wait-${wait.id}`, url: wait.check.url, test: wait.check.test }),
      });
      if (res.status === 404) return LOGIN;
      if (res.status === 429) return { state: "later" };
      if (res.status !== 200) return NETWORK;
      const body = await res.json().catch(() => null) as { state?: unknown; reason?: unknown } | null;
      if (body?.state === "met") return { state: "met" };
      if (body?.state === "not_yet") return { state: "not_yet" };
      if (body?.state === "blocked" && isBlockReason(body.reason) && body.reason !== "channel") return { state: "blocked", reason: body.reason };
      return NETWORK;
    } catch { return NETWORK; }
  };
}
