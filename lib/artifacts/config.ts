/*
 * 결과물(문서 · 이미지 · 미니앱) 설정 — 환경값 이름과 상한을 한 곳에. 값은 코드 · 로그 · 응답에 쓰지 않는다.
 *   TALK_ARTIFACTS_ENABLED   "1" 일 때만 켜진다(기본 꺼짐 — 운영 wrangler.jsonc 에는 없다). 켜도 운영자 계정에게만(lib/artifacts/talk.ts 의 문)
 *                            손님에게 여는 것은 약관 검토 뒤(2026-12-04 23시 사장님 결정: 새 기능은 운영자만 + 스위치)
 *   ARTIFACT_IMAGE_ENGINE    그림 만들기 엔진 이름 — "openai"(실제 그림 API · 열쇠 필요) · "fake"(미리보기 그림 — 실제 AI 를 부르지 않는다).
 *                            비어 있으면 합성 미리보기에서만 fake, 운영에서는 '그림 만들기는 준비 중'(실제 업체는 사장님 결정 뒤 — 보고서에 후보)
 *   ARTIFACT_IMAGE_API_KEY   실제 그림 업체 열쇠 — 워커 비밀값으로 넣는다(lib/artifacts/image.ts imageEngineFrom 이 읽는다). ARTIFACT_IMAGE_MODEL 로 모델을 바꿀 수 있다(기본 gpt-image-1)
 * 규칙 시험: scripts/artifacts.test.ts
 */
type Env = Record<string, string | undefined>;

export const TALK_ARTIFACTS_ENABLED_ENV = "TALK_ARTIFACTS_ENABLED";
export const ARTIFACT_IMAGE_ENGINE_ENV = "ARTIFACT_IMAGE_ENGINE";
export const ARTIFACT_IMAGE_API_KEY_ENV = "ARTIFACT_IMAGE_API_KEY";

export const artifactsEnabled = (env: Env = process.env) => env[TALK_ARTIFACTS_ENABLED_ENV]?.trim() === "1";

/** 상한 — 저장 표의 제약(supabase/migrations/20261206120000_talk_artifacts.sql)과 같은 값 */
export const ARTIFACT_LIMITS = {
  /** 제목 글자 수 */
  title: 60,
  /** AI 에게 넘기는 부탁 글 */
  brief: 2_000,
  /** 미니앱 HTML 한 판(바이트가 아니라 글자) */
  html: 200_000,
  /** 문서 한 판의 글(모든 칸을 더한 글자) */
  docText: 60_000,
  /** 문서 한 판의 칸(제목 · 문단 · 목록 · 표) 수 */
  docBlocks: 300,
  /** 그림 한 장(바이트) */
  image: 2_000_000,
  /** 대화에서 나온 파일 하나(서류 묶음 zip · 화면 캡처 — 바이트) */
  chatFile: 2_000_000,
  /** 대화 카드 번호(chat_key) 글자 */
  chatKey: 80,
  /** 결과물 하나의 판 수 — 넘으면 고칠 때 가장 오래된 판부터 지운다 */
  versions: 30,
  /** 계정 하나의 결과물 수 */
  perOwner: 300,
  /** 미니앱 저장 칸(local) — 칸 수 · 모두 더한 글자 */
  stateKeys: 200,
  stateChars: 100_000,
  /** 칸 이름 글자 */
  stateKey: 200,
} as const;
