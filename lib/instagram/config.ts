/*
 * 인스타그램에 대신 올리기 — 가게의 인스타그램 프로 계정(비즈니스 · 크리에이터)을 '인스타그램 로그인'으로 연결하고, 내 채널에서 만든 사진 · 글을 올린다(바로 · 정한 날).
 * 설정 · 상한은 이 파일 한 곳(값은 환경값 이름만 — 값은 어디에도 적지 않는다). 공식 문서(2026-12-18 확인): Instagram API with Instagram Login · Content Publishing.
 *   INSTAGRAM_PUBLISH_ENABLED   "1" 일 때만 연다(기본 꺼짐 · 운영 설정 wrangler.jsonc 에 넣지 않았다). 꺼져 있으면 길은 404, 화면은 예전 그대로(사진 저장 · 글 복사)
 *   INSTAGRAM_APP_ID · INSTAGRAM_APP_SECRET   Meta 개발자 앱의 'Instagram 앱 ID · 앱 시크릿'(사장님이 Meta 앱 대시보드에서 만든다). 없으면 [연결하기]가 '준비 중'
 *   INSTAGRAM_CALLBACK_URL      인스타그램이 돌아오는 주소(기본 https://oneulstart.com/api/instagram/connect/callback — 대시보드의 'OAuth 리디렉션 URI'에 같은 값)
 *   CONNECT_VAULT_KEY           (이미 있는 워커 비밀값) 진행 쪽지 · 연결 열쇠를 봉인하는 열쇠 — lib/connect/config.ts
 *   INSTAGRAM_PREVIEW_FAKE      합성 미리보기(lib/synthetic-preview.ts)에서만 읽는다 — "1" 이면 가짜 인스타그램(lib/instagram/fake.ts)으로 화면을 눌러 본다. 운영에서는 보지 않는다
 * Meta 규칙: 프로 계정만 · JPEG 만 · 한 글에 사진 20장까지 · 계정당 24시간에 API 게시 100개(문서의 다른 곳은 50) · 사진은 올리는 순간 공개 주소에 있어야 한다 ·
 *           예약 게시 기능은 API 에 없다(우리 서버가 때맞춰 올린다) · 우리 앱에 등록한 계정 밖의 계정은 Meta 앱 심사(Advanced Access) 뒤에만.
 */
type Env = Record<string, string | undefined>;

export const INSTAGRAM_ENV = "INSTAGRAM_PUBLISH_ENABLED";
export const INSTAGRAM_APP_ID_ENV = "INSTAGRAM_APP_ID";
export const INSTAGRAM_APP_SECRET_ENV = "INSTAGRAM_APP_SECRET";
export const INSTAGRAM_CALLBACK_ENV = "INSTAGRAM_CALLBACK_URL";
export const INSTAGRAM_PREVIEW_FAKE_ENV = "INSTAGRAM_PREVIEW_FAKE";
export const DEFAULT_INSTAGRAM_CALLBACK = "https://oneulstart.com/api/instagram/connect/callback";
export const INSTAGRAM_CALLBACK_PATH = "/api/instagram/connect/callback";
export const INSTAGRAM_PENDING_COOKIE = "oneul_instagram_pending";
export const INSTAGRAM_PENDING_TTL_MS = 10 * 60 * 1000;

/** 부르는 주소는 이 표의 고정 주소뿐 — 응답이나 손님 글에서 온 주소로 열쇠를 보내지 않는다 */
export const INSTAGRAM = {
  authorize: "https://www.instagram.com/oauth/authorize",
  token: "https://api.instagram.com/oauth/access_token",
  graph: "https://graph.instagram.com",
  version: "v27.0",
} as const;
/** 받는 권한 둘 — 계정 이름 읽기 · 글 올리기. 댓글 · DM 권한은 받지 않는다 */
export const INSTAGRAM_SCOPES = ["instagram_business_basic", "instagram_business_content_publish"] as const;
export const INSTAGRAM_PUBLISH_SCOPE = INSTAGRAM_SCOPES[1];

const MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export const INSTAGRAM_LIMITS = {
  /** 한 글의 사진 수(내 채널 PHOTO_MAX 와 같다 — Meta 는 20) · 사진 하나의 크기(Meta 8MB) · 한 번에 받는 사진 합 */
  photosMax: 10,
  photoBytesMax: 8 * 1024 * 1024,
  bodyBytesMax: 30 * 1024 * 1024,
  /** 글 길이(Meta 2,200자) */
  captionMax: 2200,
  /** 인스타그램 피드가 받는 사진 비율(4:5 ~ 1.91:1) · 가장 좁은 너비 */
  ratioMin: 0.8,
  ratioMax: 1.91,
  widthMin: 320,
  /** 계정 하루 올리기 · 예약 수(Meta 상한 50 아래로) · 기다리는 예약 수 */
  postsPerDay: 25,
  pendingMax: 30,
  /** 이보다 가까운 때는 '바로' · 이보다 먼 날은 받지 않는다(연결 열쇠가 60일마다 새로 고쳐져야 해서) */
  soonMs: 2 * MIN,
  farMs: 60 * DAY,
  /** 예약 실행(5분마다)이 한 번에 집는 수 · 집은 표시가 사는 시간 · 다시 해 보는 횟수 · 이만큼 늦으면 올리지 않는다(늦게 불쑥 올라가지 않게) */
  perSweep: 5,
  leaseMs: 4 * MIN,
  attemptsMax: 5,
  lateMs: 6 * HOUR,
  /** 사진 준비 확인 — 바로 올리기는 화면이 기다리는 동안 몇 번, 예약 실행은 한 번 돌 때 몇 번 */
  inlineChecks: 4,
  sweepChecks: 2,
  checkGapMs: 1500,
  /** 연결 열쇠 새로 고침 — 받은 지 하루가 지났고 끝나기까지 이만큼 남았을 때(60일 열쇠) · 한 번 돌 때 몇 계정 */
  refreshWhenLeftMs: 30 * DAY,
  refreshMinAgeMs: DAY,
  refreshPerSweep: 3,
} as const;

export const instagramEnabled = (env: Env = process.env) => env[INSTAGRAM_ENV] === "1";
export function instagramClient(env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env[INSTAGRAM_APP_ID_ENV]?.trim(), clientSecret = env[INSTAGRAM_APP_SECRET_ENV]?.trim();
  return clientId && /^\d{5,30}$/.test(clientId) && clientSecret ? { clientId, clientSecret } : null;
}
export function instagramCallback(env: Env = process.env): string {
  const raw = env[INSTAGRAM_CALLBACK_ENV]?.trim();
  if (!raw) return DEFAULT_INSTAGRAM_CALLBACK;
  try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url.toString() : DEFAULT_INSTAGRAM_CALLBACK; } catch { return DEFAULT_INSTAGRAM_CALLBACK; }
}
