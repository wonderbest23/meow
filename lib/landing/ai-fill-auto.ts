/*
 * 처음 열 때 자동으로 채울지 — 새로 만든 홈페이지만이 아니라, 만든 뒤 한 번도 채우지도
 * 고치지도 않은 홈페이지도 채운다. 첫 화면이 계획서를 불러오는 동안(10초 남짓) 새로고침하거나
 * 나가면 '방금 만듦' 신호를 놓쳐, 빈 카드·기본 문구 그대로 남는 일이 있었다(운영 점검).
 * 만든 뒤 저장한 적이 있으면(사장님 손이 닿았으면) 저절로 채우지 않는다.
 */
export function needsAutoAiFill(site: { createdAt: string; updatedAt: string; versions: unknown[]; draft: { pageData?: { brainwave?: unknown; aiFill?: unknown } | null } }): boolean {
  const data = site.draft.pageData;
  if (!data?.brainwave || data.aiFill || site.versions.length > 0) return false;
  const created = Date.parse(site.createdAt), updated = Date.parse(site.updatedAt);
  return Number.isFinite(created) && Number.isFinite(updated) && updated - created < 2000;
}

type FillMark = { draft: { pageData?: { aiFill?: { at?: string } | null } | null } };

/** 채우기 기록 시각(없으면 "") — 요청 전후를 견줘 새로 채워졌는지 본다 */
export function aiFillMark(site: FillMark | null | undefined): string {
  return site?.draft.pageData?.aiFill?.at ?? "";
}

/*
 * 채우기 답을 못 받았을 때(연결이 30초 남짓에서 끊김 등) 서버에는 이미 저장됐을 수 있다 — 운영 점검에서
 * 화면은 '하지 못했어요'인데 초안은 채워져 있었다. 요청 전과 채우기 기록이 달라졌으면 채워진 것으로 본다.
 */
export function aiFillLanded(before: string, site: FillMark | null | undefined): boolean {
  const after = aiFillMark(site);
  return Boolean(after) && after !== before;
}

/*
 * 사진 · 로고 AI 만들기(lib/landing/ai-photos-run.ts) — 글 채우기가 끝난 뒤 화면이 한 번 이어 부른다.
 * 글 채우기 답의 photosAvailable 이 true(엔진이 있고 로그인 계정)이고 photosConsent 가 "agreed"(구글 전송 동의를 받은 계정 —
 * lib/consent/photo-consent.ts)일 때만 — 스위치가 꺼진 운영 기본에서도, 동의하지 않은 계정에서도 두 번째 요청을 저절로 보내지 않는다.
 */
type FillReply = { photosAvailable?: unknown; photosConsent?: unknown } | null | undefined;
export function wantsAiPhotos(fillResponse: FillReply): boolean {
  return fillResponse?.photosAvailable === true && fillResponse.photosConsent === "agreed";
}

/**
 * 사진 만들기를 한 번 권할까(띠 하나) — 쓸 수 있는데 아직 동의하지 않았을 때만. 거절 · 철회를 적어 둔 계정(declined)에는 저절로 다시 묻지 않는다.
 * 상태를 모르면(칸 없음) 권한다 — 권하기만 하고 보내지는 않는다(보내기 전에 시트로 동의를 받고, 서버가 한 번 더 확인한다).
 */
export function offersAiPhotos(fillResponse: FillReply): boolean {
  return fillResponse?.photosAvailable === true && fillResponse.photosConsent !== "agreed" && fillResponse.photosConsent !== "declined";
}

type PhotoMark = { draft: { pageData?: { aiPhotos?: { at?: string } | null } | null } };

/** 사진 만들기 기록 시각(없으면 "") */
export function aiPhotosMark(site: PhotoMark | null | undefined): string {
  return site?.draft.pageData?.aiPhotos?.at ?? "";
}

/** 사진 만들기 답을 못 받았을 때 — 요청 전과 기록 시각이 달라졌으면 서버가 저장을 마친 것으로 본다(aiFillLanded 와 같은 방식) */
export function aiPhotosLanded(before: string, site: PhotoMark | null | undefined): boolean {
  const after = aiPhotosMark(site);
  return Boolean(after) && after !== before;
}
