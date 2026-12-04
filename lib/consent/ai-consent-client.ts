import { AI_CONSENT_DECLINED_CODE, AI_CONSENT_MESSAGES, AI_CONSENT_REQUIRED_CODE, aiConsentRoute } from "./ai-routes";

/*
 * AI 국외 이전 동의 — 화면 쪽 요청 붙잡기. 화면마다 고치지 않고 window.fetch 하나를 감싼다(components/ai-consent/AiConsentHost.tsx 가 한 번 건다).
 *   AI 길(lib/consent/ai-routes.ts 의 표, 같은 출처)로 가는 요청은 동의를 확인하기 전까지 내보내지 않는다:
 *     동의함 → 그대로 보낸다 · 모름 → 상태를 한 번 묻는다 · 동의 안 함 → 카드를 띄우고 기다린다
 *     카드에서 [동의하고 시작] → 붙잡아 둔 요청을 그때 보낸다(쓴 말이 사라지지 않는다)
 *     [동의하지 않음] → 요청을 보내지 않고 '동의 안 함' 답(403 AI_CONSENT_DECLINED)을 돌려준다 — 화면은 평소의 오류 한 줄로 보여 주고 깨지지 않는다
 *   서버가 '동의 필요'(문구 버전이 바뀜 · 다른 기기에서 철회)로 답하면 카드를 다시 띄우고, 동의하면 한 번만 다시 보낸다.
 * AI 가 아닌 요청 · 다른 출처 요청은 손대지 않는다. 서버 문지기(middleware)가 따로 있어 이 붙잡기를 우회해도 AI 는 불리지 않는다.
 * 규칙 시험: scripts/ai-transfer-consent.test.ts(가짜 fetch 로 동의 전 내보낸 요청 수가 0 인지 센다)
 */
export type ConsentAnswer = "agreed" | "declined";
export type ConsentClientDeps = {
  /** 서버에 지금 동의 상태를 묻는다(이 요청은 AI 길이 아니다) */
  status(): Promise<boolean>;
  /** 카드를 띄워 손님의 답을 기다린다 */
  ask(): Promise<ConsentAnswer>;
  origin: string;
  now?: () => number;
};

/** 동의하지 않은 직후 잠깐(같은 동작이 여러 요청을 한꺼번에 보낼 때) 카드를 다시 띄우지 않는 시간 */
export const DECLINE_QUIET_MS = 2_000;

export function declinedResponse(): Response {
  const body = { code: AI_CONSENT_DECLINED_CODE, message: AI_CONSENT_MESSAGES.declined, error: { code: AI_CONSENT_DECLINED_CODE, message: AI_CONSENT_MESSAGES.declined } };
  return new Response(JSON.stringify(body), { status: 403, headers: { "content-type": "application/json; charset=utf-8" } });
}

function target(input: RequestInfo | URL, init: RequestInit | undefined, origin: string): { path: string; method: string } | null {
  try {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const url = new URL(raw, origin);
    if (url.origin !== new URL(origin).origin) return null;
    const method = init?.method ?? (typeof input === "object" && !(input instanceof URL) ? input.method : "GET");
    return { path: url.pathname, method: method.toUpperCase() };
  } catch { return null; }
}

async function saysConsentRequired(response: Response) {
  if (response.status !== 403) return false;
  try { const body = await response.clone().json() as { code?: unknown; error?: { code?: unknown } }; return body.code === AI_CONSENT_REQUIRED_CODE || body.error?.code === AI_CONSENT_REQUIRED_CODE; } catch { return false; }
}

export type ConsentFetch = typeof fetch & { setAgreed(value: boolean | null): void; agreed(): boolean | null };

export function createConsentFetch(base: typeof fetch, deps: ConsentClientDeps): ConsentFetch {
  const now = deps.now ?? (() => Date.now());
  let agreed: boolean | null = null;
  let checking: Promise<boolean> | null = null;
  let asking: Promise<ConsentAnswer> | null = null;
  let declinedAt = -Infinity;

  const known = async () => {
    if (agreed !== null) return agreed;
    checking ??= deps.status().catch(() => false).finally(() => { checking = null; });
    const value = await checking;
    if (agreed === null) agreed = value;
    return agreed;
  };
  const askOnce = async (): Promise<ConsentAnswer> => {
    if (now() - declinedAt < DECLINE_QUIET_MS) return "declined";
    asking ??= deps.ask().catch((): ConsentAnswer => "declined").finally(() => { asking = null; });
    const answer = await asking;
    if (answer === "agreed") agreed = true; else declinedAt = now();
    return answer;
  };

  const wrapped = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const where = target(input, init, deps.origin);
    if (!where || !aiConsentRoute(where.path, where.method)) return base(input, init);
    // Request 객체는 한 번 보내면 다시 못 쓰므로, 다시 보낼 때를 위해 먼저 복사해 둔다
    const replay = typeof input === "object" && !(input instanceof URL) ? input.clone() : null;
    const send = (first: boolean) => base(first || !replay ? input : replay, init);
    if (!(await known()) && (await askOnce()) !== "agreed") return declinedResponse();
    const response = await send(true);
    if (!(await saysConsentRequired(response))) return response;
    agreed = false;
    if ((await askOnce()) !== "agreed") return declinedResponse();
    return send(false);
  }) as ConsentFetch;
  wrapped.setAgreed = (value) => { agreed = value; if (value) declinedAt = -Infinity; };
  wrapped.agreed = () => agreed;
  return wrapped;
}

/* 화면 여러 곳(내 설정의 동의 줄)이 같은 카드 · 같은 상태를 쓰도록 한 곳에 걸어 둔다 */
type Bridge = { ask(): Promise<ConsentAnswer>; setAgreed(value: boolean | null): void };
const BRIDGE = Symbol.for("oneulstart.aiConsent.bridge");
export function registerConsentBridge(bridge: Bridge | null) { (globalThis as Record<symbol, unknown>)[BRIDGE] = bridge; }
export function consentBridge(): Bridge | null { return ((globalThis as Record<symbol, unknown>)[BRIDGE] as Bridge | undefined) ?? null; }
