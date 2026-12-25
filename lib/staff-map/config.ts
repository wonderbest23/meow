import { modelFor } from "../llm/models";
import { priceFor } from "../llm/cost";

/*
 * 직원 연결 1단계 — 권한 한 번 → 자동 분류 → 일 지도. 설정 · 상한은 이 파일 한 곳(값은 환경값 이름만 — 값은 어디에도 적지 않는다).
 *   STAFF_MAP_ENABLED        "1" 일 때만 연다(기본 꺼짐 · 운영 설정 wrangler.jsonc 에 넣지 않았다). 켜져 있어도 운영자 계정만
 *   syn_staffmap=1 (쿠키)    합성 미리보기(lib/synthetic-preview.ts)에서만 보는 시험 표시 — 운영에서는 쿠키를 보지 않는다
 *   STAFF_GOOGLE_CLIENT_ID · STAFF_GOOGLE_CLIENT_SECRET   구글 OAuth 클라이언트(사장님이 구글 클라우드 콘솔에서 만든 '웹 애플리케이션' 클라이언트). 없으면 [구글 연결]이 '준비 중'
 *   STAFF_GOOGLE_CALLBACK_URL                             구글이 돌아오는 주소(기본 https://oneulstart.com/api/people/work-map/google/callback — 콘솔의 '승인된 리디렉션 URI'에 같은 값)
 *   CONNECT_VAULT_KEY        (이미 있는 워커 비밀값) 진행 쪽지 · 잠깐 쓰는 접근 열쇠를 봉인하는 열쇠 — lib/connect/config.ts
 * 원칙: 읽기는 연결이, 분류 · 요약은 AI 가, 개수 · 주기 계산은 코드가. 한 번 훑기의 AI 호출은 aiCallsMax 를 넘지 않는다(scripts/staff-map.test.ts 다).
 */
type Env = Record<string, string | undefined>;

export const STAFF_MAP_ENV = "STAFF_MAP_ENABLED";
export const STAFF_MAP_PREVIEW_COOKIE = "syn_staffmap";
export const STAFF_GOOGLE_CLIENT_ID_ENV = "STAFF_GOOGLE_CLIENT_ID";
export const STAFF_GOOGLE_CLIENT_SECRET_ENV = "STAFF_GOOGLE_CLIENT_SECRET";
export const STAFF_GOOGLE_CALLBACK_ENV = "STAFF_GOOGLE_CALLBACK_URL";
export const DEFAULT_STAFF_GOOGLE_CALLBACK = "https://oneulstart.com/api/people/work-map/google/callback";
/** 일 지도 화면 · 사람 탭 입구가 가리키는 주소 */
export const WORK_MAP_HREF = "/plan/people/work-map";
/** 합성 미리보기 화면에서 고를 수 있는 시험 자료(lib/staff-map/fixtures.ts — 상한 시험 자료 huge 는 화면에 두지 않는다) */
export const STAFF_MAP_PREVIEW_FIXTURES = ["office", "alerts"] as const;
export type PreviewFixture = typeof STAFF_MAP_PREVIEW_FIXTURES[number];

/**
 * 구글에 받는 권한 — 읽기 둘뿐(쓰기 · 보내기 · 지우기 권한은 받지 않는다). 둘 다 구글 분류로 '제한(restricted)' 범위:
 * 시험 사용자(100명까지 · '확인되지 않은 앱' 화면)로는 바로 쓸 수 있고, 손님에게 열려면 앱 확인 + 보안 평가가 필요하다(PR 본문 · 보고).
 */
export const STAFF_GOOGLE_SCOPES = [
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/gmail.readonly",
] as const;

/** 분류 모델 — 요금표(lib/llm/cost.ts)에 있는 것만(사용량 · 비용 상한이 센다) */
export const STAFF_MAP_MODEL = modelFor("staffMap");
/** llm_usage 의 kind — 관리자 'API 사용량'에 이 이름으로 보인다 */
export const STAFF_MAP_USAGE_KIND = "staff_map";

export const STAFF_MAP_LIMITS = {
  /** 훑는 기간(일) */
  windowDays: 90,
  /** 드라이브 파일 메타데이터(이름 · 종류 · 수정일 · 폴더 · 소유) 최대 */
  driveFilesMax: 1000,
  /** 메일 — 보낸 편지함 · 받은 편지함 메타데이터(제목 · 주고받은 곳 · 머리글) 최대 */
  mailSentMax: 150,
  mailInboxMax: 150,
  /** 한 번 훑기의 구글 읽기 요청 상한(워커 하위 요청 상한 1,000 보다 넉넉히 아래) */
  requestsMax: 450,
  /** 되풀이로 보는 최소 횟수 */
  minRepeats: 3,
  /** AI 에게 보내는 묶음 최대 · 한 번에 묶음 몇 개 · AI 호출 최대(= clustersMax / clustersPerCall) */
  clustersMax: 24,
  clustersPerCall: 4,
  aiCallsMax: 6,
  /** 묶음마다 AI 가 읽는 대표 자료 수 · 대표 자료 하나의 글자 상한(앞부분만 · 메일 주소 · 전화 · 숫자는 가린 뒤) */
  samplesPerCluster: 2,
  sampleChars: 1200,
  /** 묶음 하나를 설명하는 줄(코드가 쓴 종류 · 횟수 · 주기)의 글자 상한 */
  clusterMetaChars: 600,
  /** 지시문 글자 상한 · 답 토큰 상한 */
  systemCharsMax: 4000,
  aiOutputTokens: 1500,
  /** 계정 하루 훑기 횟수 */
  scansPerDay: 5,
} as const;
export type StaffMapLimits = { -readonly [K in keyof typeof STAFF_MAP_LIMITS]: number };

export const staffMapEnabled = (env: Env = process.env) => env[STAFF_MAP_ENV] === "1";
/** 보여도 되는가 — 서버가 판정한 운영자 + (스위치 "1" 또는 합성 미리보기의 시험 쿠키). 손님에게 대화를 열어도 손님에게는 없다 */
export const staffMapOn = (input: { operator: boolean; env?: Env; previewCookie?: boolean }) =>
  input.operator === true && (staffMapEnabled(input.env ?? process.env) || input.previewCookie === true);

export function staffGoogleClient(env: Env = process.env): { clientId: string; clientSecret: string } | null {
  const clientId = env[STAFF_GOOGLE_CLIENT_ID_ENV]?.trim(), clientSecret = env[STAFF_GOOGLE_CLIENT_SECRET_ENV]?.trim();
  return clientId && clientSecret ? { clientId, clientSecret } : null;
}
export function staffGoogleCallback(env: Env = process.env): string {
  const raw = env[STAFF_GOOGLE_CALLBACK_ENV]?.trim();
  if (!raw) return DEFAULT_STAFF_GOOGLE_CALLBACK;
  try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url.toString() : DEFAULT_STAFF_GOOGLE_CALLBACK; } catch { return DEFAULT_STAFF_GOOGLE_CALLBACK; }
}

/**
 * 한 번 훑기의 AI 비용 상한(원) — 상한 값만으로 계산한다(실제는 이보다 적다).
 * 입력 = 지시문 + 묶음마다(설명 줄 + 대표 자료 글자) · 한국어 한 글자를 토큰 하나로 넉넉히 잡는다. 답 = 상한 토큰 전부.
 */
export function staffMapCostCeiling(limits: StaffMapLimits = STAFF_MAP_LIMITS, krwPerUsd = 1400) {
  const price = priceFor(STAFF_MAP_MODEL)?.price;
  if (!price) return null;
  const inputPerCall = limits.systemCharsMax + limits.clustersPerCall * (limits.clusterMetaChars + limits.samplesPerCluster * limits.sampleChars);
  const usdPerCall = (inputPerCall * price.input + limits.aiOutputTokens * price.output) / 1_000_000;
  return { calls: limits.aiCallsMax, inputPerCall, usdPerCall, usd: usdPerCall * limits.aiCallsMax, krw: Math.ceil(usdPerCall * limits.aiCallsMax * krwPerUsd) };
}
