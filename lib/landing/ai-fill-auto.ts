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

type NeverFilled = { draft: { pageData?: { brainwave?: unknown; aiFill?: unknown } | null } } | null | undefined;

/*
 * 한 번도 AI 글이 채워지지 않은 계획서 홈페이지 — 처음 저절로 채우기가 실패한 채 남은 것(하루 한도 · AI 오류 · 끊김).
 * 실패는 화면 상태에만 있어서, 다시 열면 '채우지 못했다'는 줄도 [다시 채우기]도 사라지고 기본 글만 남았다
 * (2026-12-24 운영 앱: 예시 사업 넷째 · 다섯째 홈페이지 — 하루 한도에 걸린 뒤 다시 열어도 채울 길이 없었다).
 * 채워진 적이 있는지는 초안에 남는 채우기 기록(pageData.aiFill)으로 본다 — 어느 화면 · 어느 날 열어도 같은 판정.
 * 규칙 시험: scripts/rule-homepage-refill-offer.test.ts
 */
export function neverAiFilled(site: NeverFilled): boolean {
  const data = site?.draft.pageData;
  return Boolean(data?.brainwave) && !data?.aiFill;
}

/*
 * 열 때 저절로 채울지(한 곳 판정) — 막 만든 홈페이지(needsAutoAiFill)이거나, 아직 시안을 고르기 전(picking)인데 한 번도 채워지지 않았을 때.
 * 시안 고르기 전에는 사장님 손이 닿은 글이 없다. 그런데 AI 시안 그리기가 초안을 저장하면 '만든 직후' 신호(2초)가 사라져,
 * 처음 채우기가 실패한 홈페이지는 다시 열어도 저절로 채우지 않고 실패 줄도 없이 기본 글 시안만 보였다.
 * 시안을 고른 뒤에는 저절로 돌리지 않는다(사장님이 고친 글일 수 있다) — 그때는 [다시 채우기] 줄을 보인다(neverAiFilled).
 */
export function retriesAutoAiFill(site: Parameters<typeof needsAutoAiFill>[0], picking: boolean): boolean {
  return needsAutoAiFill(site) || (picking && neverAiFilled(site));
}

/** 서버가 '하루 한도'로 거절했는지 — 화면이 까닭을 그대로 말한다(뭉뚱그린 '채우지 못해'가 아니라) */
export const AI_FILL_LIMIT_CODE = "AI_FILL_LIMIT";
export function aiFillLimited(reply: { error?: { code?: unknown } | null } | null | undefined): boolean {
  return reply?.error?.code === AI_FILL_LIMIT_CODE;
}

/*
 * 편집 화면의 [다시 채우기] 줄이 무슨 말을 할지(한 곳 판정) — 줄의 말은 언제나 참이어야 한다(독립 대조 2026-12-24):
 *   limit   이번에 하루 한도로 거절됨(저절로든 손으로 눌렀든) — 한도라고 말하고 내일을 가리킨다
 *   failed  이번에 저절로 채우기가 실패함 — 'AI로 다듬지 못해'
 *   never   이번에 실패한 것은 아니고 기록으로만 안다(전에 실패했거나 한 번도 돌린 적 없음) — '아직 AI로 다듬지 않았어요'(시도한 적 없는 홈페이지에도 참인 말) · 닫을 수 있다
 *   null    줄 없음
 */
export type RefillNotice = "limit" | "failed" | "never" | null;
export function refillNotice(input: { failedNow: boolean; limited: boolean; never: boolean; dismissed: boolean }): RefillNotice {
  if (input.limited && (input.failedNow || input.never)) return "limit";
  if (input.failedNow) return "failed";
  return input.never && !input.dismissed ? "never" : null;
}
export const REFILL_NOTICE_TEXT: Record<Exclude<RefillNotice, null>, string> = {
  limit: "오늘 AI 글 채우기 횟수를 다 썼어요. 내일 [다시 채우기]를 눌러 주세요.",
  failed: "AI로 다듬지 못해 계획서 답을 그대로 넣었어요. 직접 고치거나 [다시 채우기]를 눌러 주세요.",
  never: "아직 AI로 글을 다듬지 않았어요. [다시 채우기]를 누르면 계획서로 채워 드려요.",
};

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
