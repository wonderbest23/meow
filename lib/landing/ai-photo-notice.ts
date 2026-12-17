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

/*
 * 합성 미리보기 전용 주소 — 합성 미리보기에는 저장소(Supabase Storage)가 없어 가짜 엔진의 작은 PNG 를 data URL 로 싣는다
 * (lib/landing/image-store.ts storeLandingImage 가 합성 미리보기일 때만 만든다). 받는 쪽(ai-photos.ts applyAiPhotos)도 allowDataUrl 을 켠 호출에서만 받는다 —
 * 운영 길은 켜지 않는다(라우트가 syntheticPreviewEnabled() 한 곳으로만 켠다 · 규칙 시험 ②).
 * 길이 한도는 페이지 기록(page-data.ts aiPhotos.images)의 칸 길이와 같다 — 그보다 긴 그림은 실을 수 없다.
 */
export const AI_PHOTO_PREVIEW_DATA_URL_MAX = 2000;
const PREVIEW_DATA_URL = /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/;
export const isPreviewDataUrl = (url: string | undefined): url is string => typeof url === "string" && url.length <= AI_PHOTO_PREVIEW_DATA_URL_MAX && PREVIEW_DATA_URL.test(url);
