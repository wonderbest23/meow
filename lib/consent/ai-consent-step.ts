import { safeNextPath } from "../http/safe-next";
import { consentSubject, readConsent, subjectTag, type CookieReader } from "./ai-consent-gate";
import { AI_CONSENT_COOKIE, AI_CONSENT_VERSION, aiConsentEntryScreen } from "./ai-routes";

/*
 * AI 국외 이전 동의 — 가입 · 로그인 단계에서 받는다(2026-12-06 사장님: "왜 안내 팝업이 가입할 때 안 나오고 … 하단 팝업 형태로 왜 뜨냐").
 *   로그인한 계정이 대화 화면(lib/consent/ai-routes.ts 의 AI_CONSENT_ENTRY_SCREENS)에 들어오는데 이 기기에 동의 쿠키가 없으면,
 *   화면에 들어가기 전에 서버가 보낸다: 동의 확인 길(/api/consent/ai/step) → 계정 기록이 있으면 쿠키를 다시 만들고 가려던 곳으로(가입 양식에서 동의한 계정),
 *   없으면 한 화면짜리 동의 단계(/account/ai-consent — 가입 양식의 동의 목록과 같은 생김새)로.
 *   동의하면 가려던 곳으로, 동의하지 않으면 'AI 없이 할 수 있는 것' 안내 뒤 가려던 곳으로. 대화 화면 위에 시트로 묻지 않는다.
 * 판단은 서버 문(middleware.ts)에서 — 앱(OneulstartApp) · 웹 · 간편 가입 · 이메일 가입 · 기존 계정 모두 같은 길로 지난다.
 * 이 판단은 '보내기'만 한다. AI 길을 여는 일은 없다(AI 길의 문은 lib/consent/ai-consent-gate.ts 의 서명 쿠키 하나 그대로 — 건너뛰기 표시로는 열리지 않는다).
 * 엣지 미들웨어에서 돈다 — Web Crypto 만 쓰는 gate 와 URL 만 쓰는 safe-next 만 가져온다.
 * 규칙 시험: scripts/ai-consent-step.test.ts · 화면 규칙 scripts/ui-rules.d/ai-consent-step.mjs
 */
export const AI_CONSENT_STEP_PATH = "/account/ai-consent";
/** 동의 확인 길 — GET: 계정 기록으로 쿠키를 다시 만들거나 동의 단계로 보낸다 · POST: '동의하지 않음' 표시(app/api/consent/ai/step/route.ts) */
export const AI_CONSENT_STEP_API = "/api/consent/ai/step";
/** 동의 단계에서 '동의하지 않음'을 고른 표시 — 이 브라우저 세션 · 이 사람 · 이 문구 버전에만. AI 길을 열지 않는다(대화 화면에 들어가는 것만 막지 않는다) */
export const AI_CONSENT_SKIP_COOKIE = "oneul_ai_consent_skip";

const backTo = (next: string | null | undefined) => safeNextPath(next ?? null) ?? "/plan";

/** 동의 단계 화면 주소 — 다 끝나면 돌아갈 곳(내부 경로만) */
export function aiConsentStepHref(next: string | null | undefined): string {
  return `${AI_CONSENT_STEP_PATH}?next=${encodeURIComponent(backTo(next))}`;
}
/** 동의 확인 길 주소 — 서버 문이 먼저 여기로 보낸다 */
export function aiConsentResumeHref(next: string | null | undefined): string {
  return `${AI_CONSENT_STEP_API}?next=${encodeURIComponent(backTo(next))}`;
}

/** 건너뛰기 표시 값 = 문구 버전 . 누구인지(해시) — 같은 기기에서 다른 계정으로 바꾸면 그 계정은 다시 동의 단계를 거친다 */
export async function aiConsentSkipValue(subject: string, version: string = AI_CONSENT_VERSION): Promise<string> {
  return `${version}.${await subjectTag(subject)}`;
}

/** 화면 쪽 — 이 브라우저에 지금 문구 버전의 건너뛰기 표시가 있는가(누구 것인지는 서버 문이 본다) */
export function skipMarkedNow(cookieHeader: string | null | undefined, version: string = AI_CONSENT_VERSION): boolean {
  const part = (cookieHeader ?? "").split(/;\s*/).find((item) => item.startsWith(`${AI_CONSENT_SKIP_COOKIE}=`));
  if (!part) return false;
  try { return decodeURIComponent(part.slice(AI_CONSENT_SKIP_COOKIE.length + 1)).startsWith(`${version}.`); } catch { return false; }
}

type Env = Record<string, string | undefined>;
export type StepRequest = { pathname: string; search: string; method: string; cookie: CookieReader };

/**
 * 동의 단계로 보낼까 — 보낼 주소, 아니면 null.
 * 보내는 때: 화면 요청(GET · HEAD, /api 아님) · 대화 화면 · 로그인한 계정 · 지금 문구 버전의 동의 쿠키 없음 · 이 사람의 건너뛰기 표시 없음.
 * 로그인 전 손님 · 동의한 계정 · 다른 화면 · API 는 그대로 지나간다(손님은 처음 AI 를 쓰려 할 때 시트로 — AI_CONSENT_SHEET_PATHS).
 */
export async function aiConsentStepRedirect(request: StepRequest, env: Env = process.env): Promise<string | null> {
  const method = request.method.toUpperCase();
  if (method !== "GET" && method !== "HEAD") return null;
  if (request.pathname.startsWith("/api/") || !aiConsentEntryScreen(request.pathname)) return null;
  const subject = consentSubject(request.cookie, env);
  if (!subject?.startsWith("u:")) return null;
  if ((await readConsent(request.cookie(AI_CONSENT_COOKIE), subject, env)).ok) return null;
  const skip = request.cookie(AI_CONSENT_SKIP_COOKIE);
  if (skip && safeDecode(skip) === await aiConsentSkipValue(subject)) return null;
  return aiConsentResumeHref(`${request.pathname}${request.search}`);
}
const safeDecode = (value: string) => { try { return decodeURIComponent(value); } catch { return value; } };

/**
 * 동의 확인 길(GET /api/consent/ai/step)이 보낼 곳 — 서버가 확인한 지금 상태로.
 *   계정 기록이 있어 쿠키를 만들었다 → 가려던 곳(쿠키와 함께)
 *   로그인이 풀렸다 → 로그인 화면(다시 로그인하면 가려던 곳으로)
 *   그 밖(기록 없음 · 쿠키를 못 만듦) → 동의 단계 화면. 서버 문으로 되돌려 보내지 않는다(돌고 도는 길이 없다)
 */
export function aiConsentResumeTarget(state: { account: boolean; agreed: boolean; cookie: string | null; next: string | null | undefined }): { location: string; cookie: string | null } {
  const next = backTo(state.next);
  if (state.account && state.agreed && state.cookie) return { location: next, cookie: state.cookie };
  if (!state.account) return { location: `/account?next=${encodeURIComponent(next)}`, cookie: null };
  return { location: aiConsentStepHref(next), cookie: null };
}

/**
 * 시트로 남는 길 — 가입 · 로그인 단계를 거칠 수 없는 길만(2026-12-06). 여기에 없는 까닭으로는 시트가 뜨지 않는다(components/ai-consent/AiConsentHost.tsx 가 aiConsentSheetReason 을 거친다).
 * 로그인한 계정이 대화 화면에 있을 때는 어느 길로도 시트가 뜨지 않는다 — 기록이 없으면 동의 단계로 보낸다.
 */
export const AI_CONSENT_SHEET_PATHS = [
  { id: "guest", when: "로그인 전 손님이 처음 AI 를 쓰려 할 때", why: "가입 · 로그인 단계를 거치지 않는 길이다 — 붙잡아 둔 요청을 그 자리에서 묻는다(동의 전에는 보내지 않는다)" },
  { id: "settings", when: "내 설정 › AI 국외 이전 동의 스위치를 켤 때 · 마이페이지 [동의하기]", why: "손님이 스스로 동의를 켜는 자리 — 그 자리에서 안내를 보여 주고 받는다" },
  { id: "outside-chat", when: "로그인한 계정이 대화 화면이 아닌 화면에서 AI 기능을 직접 누를 때(동의 단계에서 '동의하지 않음'을 골랐거나, 대화 화면을 거치지 않고 다른 화면 주소로 바로 들어온 때)", why: "손님이 직접 부른 AI 기능 — 쓰던 화면을 떠나지 않고 묻는다(대화 화면에서는 묻지 않고 쓴 말만 입력창으로 돌아온다)" },
] as const;
export type AiConsentSheetReason = (typeof AI_CONSENT_SHEET_PATHS)[number]["id"];

/**
 * 시트를 띄워도 되는 까닭 — 없으면 null(띄우지 않는다).
 *   viaSetting: 손님이 설정 · 마이페이지에서 동의를 켰다 · account: 로그인한 계정 · entryScreen: 지금 대화 화면(AI_CONSENT_ENTRY_SCREENS)
 */
export function aiConsentSheetReason(state: { viaSetting: boolean; account: boolean; entryScreen: boolean }): AiConsentSheetReason | null {
  if (state.viaSetting) return "settings";
  if (!state.account) return "guest";
  if (state.entryScreen) return null;
  return "outside-chat";
}

/**
 * 동의 단계의 [동의하고 시작]을 눌렀을 때 — 아무 일도 안 하는 칸은 없다(scripts/rule-no-silent-press.test.ts).
 *   loading     안내를 아직 못 받았다 — 단추를 그리지 않는다(누를 수 없다)
 *   saving      저장 중 — 단추 글이 '저장하고 있어요'로 바뀌어 있다
 *   need_check  칸이 비었다 — 칸 바로 아래 안내 한 줄 + 동그라미를 빨갛게 · 누를 때마다 다시 보인다
 *               (동의는 손님이 칸을 직접 눌러야 한다 — scripts/ui-rules.d/ai-consent-step.mjs '체크 없이 누르면 안내 한 줄(통과 없음)')
 *   save        동의 기록 → 가려던 곳으로
 * 2026-12-07 운영 iOS: 칸을 체크하지 않고 눌렀는데 반응이 없어 보였다(안내가 요약 아래 · 단추 위에 작게만 떴고, 다시 눌러도 그대로였다).
 */
export type AiConsentAgreePress = "loading" | "saving" | "need_check" | "save";
export function aiConsentAgreePress(state: { ready: boolean; busy: boolean; checked: boolean }): AiConsentAgreePress {
  if (!state.ready) return "loading";
  if (state.busy) return "saving";
  return state.checked ? "save" : "need_check";
}
