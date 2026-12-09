/*
 * 자체 서명 링크 — 설정 한 곳. 아무것도 가져오지 않는다(미들웨어 · 엣지 · 화면 · 시험에서 그대로 돈다).
 *   SIGN_LINK_ENABLED   "1" 이면 대화 도구 request_signature 가 업체 대신 우리 서명 링크를 만든다(손님은 아무 열쇠도 연결하지 않는다).
 *                       꺼져 있으면 도구는 예전 그대로(모두싸인 연결 · INTEGRATIONS_SEND_ENABLED) · /sign/* · /api/sign 은 404
 *   SIGN_LINK_DAILY     계정 하나가 하루에 만들 수 있는 서명 링크 수(기본 10, 0~100)
 * 하루 한도를 계정 한도 표(lib/account-limits.ts)에 넣지 않은 까닭: 그 표는 대화 · 맡긴 일 두 줄로 시험이 못 박혀 있다 — 연동(lib/integrations/config.ts)과 같은 꼴로 여기 둔다.
 * 규칙 시험: scripts/sign-link.test.ts
 */
type Env = Record<string, string | undefined>;

export const SIGN_LINK_ENV = "SIGN_LINK_ENABLED";
export const SIGN_LINK_DAILY_ENV = "SIGN_LINK_DAILY";
/** 공개 화면 주소 앞부분 — 링크는 `${origin}${SIGN_LINK_PREFIX}${token}` */
export const SIGN_LINK_PREFIX = "/sign/";

export const SIGN_LIMITS = {
  /** 서명 그림 — 획 수 · 모든 획의 점 수 합 · 좌표 칸(가로 0~1000, 세로 0~400 정수) */
  strokes: 40,
  points: 1500,
  width: 1000,
  height: 400,
  /** 이름(서명할 사람 · 요청한 사람) 글자 수 */
  name: 30,
  /** 기기 정보(User-Agent) — 확인서에 싣는 길이 */
  agent: 200,
  /** 서명할 문서(그린 PDF) 크기 상한 — 기존 첨부 상한과 같은 값(lib/work/intake.ts WORK_ATTACHMENT_LIMIT · lib/talk/attach.ts fileBytes, 시험이 같은지 본다) */
  pdfBytes: 5 * 1024 * 1024,
  /** 기한(일) */
  minDays: 1,
  maxDays: 14,
} as const;

/** 거절 까닭 — 받은 사람이 고르는 값(글을 받지 않는다) */
export const DECLINE_REASONS = ["content", "not_me", "later", "other"] as const;
export type DeclineReason = (typeof DECLINE_REASONS)[number];

const envOf = (env?: Env | null): Env => env ?? process.env;
export const signLinkEnabled = (env?: Env | null) => envOf(env)[SIGN_LINK_ENV]?.trim() === "1";
export function signLinkDaily(env?: Env | null): number {
  const text = envOf(env)[SIGN_LINK_DAILY_ENV]?.trim();
  if (!text || !/^\d{1,4}$/.test(text)) return 10;
  return Math.min(Math.max(Number(text), 0), 100);
}

/** 공개 서명 화면 · 그 API 인가 — 미들웨어가 Referrer · 검색 막기 머리를 붙인다 */
export const signLinkPath = (pathname: string) => pathname === "/sign" || pathname.startsWith(SIGN_LINK_PREFIX) || pathname === "/api/sign";
