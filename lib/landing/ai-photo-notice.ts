import type { LandingDraft } from "./domain";

/*
 * AI 가 만든 사진의 가벼운 판정 — 화면(app/plan/homepage) · 손님이 보는 공개 페이지(components/public-landing-client.tsx) · 서버가 같이 쓴다.
 * 형식만 가져온다(공개 페이지 묶음에 사진 만드는 코드 · 검사 도구가 딸려 가지 않게 — 규칙 시험 scripts/landing-ai-photos-route.test.ts ⑥).
 */

/**
 * 생성 사진이 지금 실제로 쓰이는 수 — 사진 자리의 값이 기록(pageData.aiPhotos.images)과 같고 그 자리를 숨기지 않았을 때만 센다.
 * 사장님이 자기 사진으로 바꾼 자리, 숨긴 자리는 세지 않는다. 로고는 사진이 아니라 세지 않는다(예시 사진 안내의 대상이 아니다).
 */
export function usedAiPhotoCount(draft: Pick<LandingDraft, "pageData"> | null | undefined): number {
  const data = draft?.pageData;
  const made = data?.aiPhotos?.images;
  const bw = data?.brainwave;
  if (!made || !bw) return 0;
  const hidden = new Set(bw.hidden ?? []);
  let count = 0;
  for (const [id, url] of Object.entries(made)) if (url && bw.images?.[id] === url && !hidden.has(id)) count += 1;
  return count;
}

/** '사진 다시 만들기' 단추를 보일까 — 엔진이 있고(스위치 켜짐) 오늘 남은 횟수가 있을 때. 남은 횟수를 아직 모르면(null) 보인다 */
export function showAiPhotoRedo(state: { available: boolean; remaining: number | null }): boolean {
  return state.available && (state.remaining === null || state.remaining > 0);
}

/** 서버가 '계정 하루 한도'로 거절할 때의 코드(lib/landing/ai-photos-run.ts) — 화면이 한도라고 말한다 */
export const AI_PHOTOS_LIMIT_CODE = "AI_PHOTOS_LIMIT";
/** 서버가 '모든 손님 하루 합계 한도'로 거절할 때의 코드 — 이것도 한도다(오늘은 더 못 만든다) */
export const AI_PHOTOS_BUSY_CODE = "AI_PHOTOS_BUSY";
/** 거절 코드가 한도인가(한 곳 판정) — limit: 이 계정이 오늘 횟수를 다 씀 · busy: 오늘 모두의 합계가 참 · null: 한도가 아님(화면은 '만들지 못했어요') */
export function aiPhotosRefusal(code: unknown): "limit" | "busy" | null {
  return code === AI_PHOTOS_LIMIT_CODE ? "limit" : code === AI_PHOTOS_BUSY_CODE ? "busy" : null;
}

/*
 * AI 사진이 한 장도 없는 홈페이지에 사진을 만들 길을 남길지(한 곳 판정) — 화면(app/plan/homepage)은 이것만 부른다.
 * '사진 다시 만들기'는 AI 사진이 이미 쓰일 때만 떠서, 처음 만들 때 하루 한도가 찼거나 실패해 한 장도 안 들어간 홈페이지는
 * 동의도 했고 남은 횟수도 있는데 만들 단추가 영영 없었다(2026-12-24 운영 앱 — 네일숍 대표 사진이 카페 실내로 남았다).
 *   make     엔진 있음(available) · 동의함 · 남은 횟수 있음(모르면 있음으로) · AI 사진 0장 · 만들 자리 있음 → 한 줄과 [사진 만들기]
 *   consent  엔진 있음 · 아직 동의 전 · AI 사진 0장 · 만들 자리 있음 → 지금의 동의 권유 띠(누르면 동의 시트 — 보내지 않는다)
 *   null     스위치 꺼짐 · 거절한 계정 · 남은 횟수 0 · 만들 자리 없음(jobs 0: 글을 채운 적 없음 · 사장님 사진뿐 · 사진을 안 만드는 업종) · AI 사진이 이미 쓰임
 * jobs 는 서버가 만드는 길과 같은 함수로 센 수(lib/landing/ai-photos-run.ts photoJobsToMake) — 눌러도 못 만드는 단추를 두지 않는다.
 * 규칙 시험: scripts/rule-homepage-photo-offer.test.ts
 */
export type AiPhotoOffer = "make" | "consent" | null;
export function aiPhotoOffer(state: { available: boolean; consent: unknown; remaining: number | null; used: number; jobs: number; dismissed?: boolean }): AiPhotoOffer {
  if (!state.available || state.used > 0 || !(state.jobs > 0)) return null;
  if (state.consent === "declined") return null;
  if (state.consent !== "agreed") return "consent";
  if (state.remaining === 0 || state.dismissed) return null;
  return "make";
}

/*
 * 합성 미리보기 전용 주소 — 합성 미리보기에는 저장소(Supabase Storage)가 없어 가짜 엔진의 작은 PNG 를 data URL 로 싣는다
 * (lib/landing/image-store.ts storeLandingImage 가 합성 미리보기일 때만 만든다). 받는 쪽(ai-photos.ts applyAiPhotos)도 allowDataUrl 을 켠 호출에서만 받는다 —
 * 운영 길은 켜지 않는다(라우트가 syntheticPreviewEnabled() 한 곳으로만 켠다 · 규칙 시험 ②).
 * 길이 한도는 페이지 기록(page-data.ts aiPhotos.images)의 칸 길이와 같다 — 그보다 긴 그림은 실을 수 없다.
 */
export const AI_PHOTO_PREVIEW_DATA_URL_MAX = 2000;
const PREVIEW_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
export const isPreviewDataUrl = (url: string | undefined): url is string => typeof url === "string" && url.length <= AI_PHOTO_PREVIEW_DATA_URL_MAX && PREVIEW_DATA_URL.test(url);
