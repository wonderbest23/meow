import { photoConsentState, type PhotoConsentState } from "../consent/photo-consent";
import { photoConsentStore } from "../consent/photo-consent-server";
import { homepageAiPhotosFor } from "./ai-photos-config";
import { photoJobsToMake } from "./ai-photos";
import type { LandingDraft } from "./domain";

/*
 * 홈페이지 화면이 열 때 아는 사진 상태 — 여는 답(POST /api/plan/landing)에 실어 보낸다(화면이 따로 묻지 않는다 · 꺼진 운영 기본에서 요청이 늘지 않는다).
 *   photosAvailable  이 계정이 지금 사진 만들기를 쓸 수 있는가(엔진 있음 · 이 계정에 열림 · 로그인 — 글 채우기 답의 같은 이름과 같은 뜻)
 *   photosConsent    구글 전송 동의 상태(agreed · declined · none)
 *   photoJobs        지금 만들 수 있는 사진 수 — 만드는 길과 같은 함수(photoJobsToMake)로 센다
 * 쓸 수 없으면(꺼진 운영 기본 · 로그인 전) 계정 기록을 읽지 않고 초안도 세지 않는다.
 * 화면은 이 셋으로 'AI 사진 0장' 홈페이지에 [사진 만들기] 줄을 남길지 정한다(lib/landing/ai-photo-notice.ts aiPhotoOffer).
 * 규칙 시험: scripts/rule-homepage-photo-offer.test.ts
 */
export type AiPhotosStatus = { photosAvailable: boolean; photosConsent: PhotoConsentState; photoJobs: number };
type Who = { userId: string | null; email?: string | null };
type PlanLike = { title?: string; answers: Record<string, Record<string, unknown>> };

export async function aiPhotosStatusFor(identity: Who, draft: LandingDraft, plan: PlanLike): Promise<AiPhotosStatus> {
  const available = Boolean(identity.userId) && homepageAiPhotosFor(identity);
  if (!available) return { photosAvailable: false, photosConsent: "none", photoJobs: 0 };
  const photosConsent = await photoConsentState(photoConsentStore(), identity.userId).catch((): PhotoConsentState => "none");
  let photoJobs = 0;
  try { photoJobs = photoJobsToMake(draft, plan).length; } catch { photoJobs = 0; }
  return { photosAvailable: true, photosConsent, photoJobs };
}
