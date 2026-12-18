import { NextResponse } from "next/server";
import { z } from "zod";
import { withUsageContext } from "../../../../../../lib/llm/usage-context";
import { requireGuestIdentity } from "../../../../../../lib/api-auth";
import { getAuthenticatedUser } from "../../../../../../lib/account-auth";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";
import { getProject } from "../../../../../../lib/project-repository";
import { checkLandingEditAccess, landingEditErrorResponse } from "../../../../../../lib/landing/plan-entitlement";
import { getLandingForProject, saveLandingDraft } from "../../../../../../lib/landing/repository";
import { loadPlanState } from "../../../../../../lib/plan-builder/plan-server-store";
import { homepageAiPhotosAvailable, homepageAiPhotosDailyTotal, homepageAiPhotosOpenTo, homepageImageEngine, homepageImageModel } from "../../../../../../lib/landing/ai-photos-config";
import { AI_PHOTOS_MESSAGES, recordAiPhotoUsage, runAiPhotos } from "../../../../../../lib/landing/ai-photos-run";
import { landingImageHostAllowed, removeLandingImages, storeLandingImage } from "../../../../../../lib/landing/image-store";
import { reserveDailyUsage } from "../../../../../../lib/daily-usage";
import { HOMEPAGE_AI_PHOTOS_DAILY_LIMIT } from "../../../../../../lib/payments/domain";
import { homepageAiAccountLimit } from "../../../../../../lib/landing/homepage-ai-limits";
import { syntheticPreviewEnabled } from "../../../../../../lib/synthetic-preview";
import { photoConsentGiven, photoConsentState } from "../../../../../../lib/consent/photo-consent";
import { photoConsentStore } from "../../../../../../lib/consent/photo-consent-server";

export const runtime = "nodejs";

/*
 * 홈페이지 사진 · 로고를 그림 AI 로 만들기 — 글 채우기(…/landing/ai-fill)가 저장해 둔 사진 지시문(photos)으로 만든다.
 * 스위치(HOMEPAGE_AI_PHOTOS_ENABLED)가 꺼진 운영 기본에서는 엔진이 없어 404 다(없는 길처럼). 로그인한 계정만 쓴다(파일이 계정에 귀속된다).
 * 순서는 글 채우기와 같다: rate limit → 신원 → 편집 권한. 그다음 일은 lib/landing/ai-photos-run.ts(runAiPhotos)가 한다 —
 * 하루 자리(계정 HOMEPAGE_AI_PHOTOS_DAILY_LIMIT · 전체 HOMEPAGE_AI_PHOTOS_DAILY_TOTAL), 만들기, 저장소에 올리기, 초안 저장.
 * AI 국외 이전 동의 문지기(lib/consent/ai-routes.ts)가 POST 를 막는다. 규칙 시험: scripts/landing-ai-photos-route.test.ts
 * 그와 따로, 구글로 보내는 데 대한 동의(lib/consent/photo-consent.ts — 홈페이지에서 AI 사진을 처음 만들 때 화면이 묻는다)가 없으면
 * 만드는 길이 가장 먼저 403 PHOTO_CONSENT_REQUIRED 로 답한다(하루 자리 · 구글 호출 0). 규칙 시험: scripts/homepage-photo-consent.test.ts
 * 스위치가 "operators"(운영자 계정에게만)이면 운영자가 아닌 계정은 꺼진 것과 똑같이 404 다(로그인 전도). 규칙 시험: scripts/homepage-pick-three.test.ts ⑦
 */
const bodySchema = z.object({ expectedUpdatedAt: z.string().min(1).max(60), mode: z.enum(["auto", "redo"]) });
const notOpen = () => NextResponse.json({ error: { code: "NOT_FOUND", message: AI_PHOTOS_MESSAGES.notOpen } }, { status: 404 });

/** 쓸 수 있는가(읽기만 — AI · 하루 자리 0). 화면이 '사진 다시 만들기' 단추를 보일지 정할 때 읽는다 */
export async function GET(request: Request) {
  const limited = await enforceRateLimit("landing-ai-photos-status", request, { limit: 60, windowMs: 10 * 60_000, message: AI_PHOTOS_MESSAGES.rateLimited });
  if (limited) return limited;
  if (!homepageAiPhotosAvailable()) return notOpen();
  const user = await getAuthenticatedUser();
  if (!homepageAiPhotosOpenTo(user)) return notOpen();
  /* consented — 구글 전송 동의를 받은 계정인가(읽기만). 화면은 false 여도 단추를 보이고, 누르면 동의 시트를 먼저 띄운다 */
  const consented = user ? await photoConsentGiven(photoConsentStore(), user.id) : false;
  /* consent — 동의 · 거절 · 기록 없음(글 채우기 답의 photosConsent 와 같은 값). 시안을 고른 뒤 다시 들어온 화면이 거절한 계정에 다시 묻지 않게 */
  const consent = user ? await photoConsentState(photoConsentStore(), user.id) : "none";
  return NextResponse.json({ available: Boolean(user), consented, consent }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const limited = await enforceRateLimit("landing-ai-photos", request, { limit: 10, windowMs: 10 * 60_000, message: AI_PHOTOS_MESSAGES.rateLimited });
  if (limited) return limited;
  const synthetic = syntheticPreviewEnabled();
  const engine = homepageImageEngine(process.env, synthetic);
  if (!engine) return notOpen();
  const { projectId } = await context.params;
  const identity = await requireGuestIdentity();
  if (!homepageAiPhotosOpenTo(identity)) return notOpen();
  if (!identity.userId) return NextResponse.json({ error: { code: "LOGIN_REQUIRED", message: AI_PHOTOS_MESSAGES.loginRequired } }, { status: 401 });
  const userId = identity.userId;
  const reason = await checkLandingEditAccess(projectId, identity.hash, identity.userId, identity.email);
  if (reason !== "ok") {
    const { status, body } = landingEditErrorResponse(reason);
    return NextResponse.json(body, { status });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "BAD_REQUEST", message: AI_PHOTOS_MESSAGES.badRequest } }, { status: 400 });

  const project = await getProject(projectId, identity.hash);
  const planId = String((project?.opportunity as { planId?: string } | null)?.planId ?? "");
  if (!planId) return NextResponse.json({ error: { code: "PLAN_REQUIRED", message: AI_PHOTOS_MESSAGES.planMissing } }, { status: 400 });
  const site = await getLandingForProject(projectId, identity.hash);
  if (!site) return NextResponse.json({ error: { code: "LANDING_NOT_FOUND", message: AI_PHOTOS_MESSAGES.landingNotFound } }, { status: 404 });
  const plan = (await loadPlanState(identity.hash)).plans.find((item) => item.id === planId);
  if (!plan) return NextResponse.json({ error: { code: "PLAN_NOT_FOUND", message: AI_PHOTOS_MESSAGES.planNotFound } }, { status: 404 });

  /* 기록에 남길 모델 — 진짜 엔진이면 모델 이름, 가짜 엔진이면 엔진 이름(값 표에 없어 값이 0 으로 읽힌다) */
  const model = engine.name === "gemini" ? homepageImageModel() : engine.name;
  const reply = await withUsageContext({ planId, ownerHash: identity.hash }, () => runAiPhotos(
    { userId, ownerHash: identity.hash, site, plan, expectedUpdatedAt: parsed.data.expectedUpdatedAt, mode: parsed.data.mode },
    {
      engine, model,
      /* 구글 전송 동의 — 계정 기록에서 읽는다. 없으면 runAiPhotos 가 아무것도 하지 않고 403 */
      consented: () => photoConsentGiven(photoConsentStore(), userId),
      limits: { account: homepageAiAccountLimit(HOMEPAGE_AI_PHOTOS_DAILY_LIMIT, identity), total: homepageAiPhotosDailyTotal() },
      reserve: (kind, owner, limit) => reserveDailyUsage(kind, owner, limit),
      store: (bytes, mime, ownerId) => storeLandingImage(bytes, mime, ownerId, { synthetic }),
      remove: (paths) => removeLandingImages(paths),
      /* 초안에는 우리 저장소(landing-images 버킷)의 공개 주소만 넣는다 */
      allowHost: (url) => landingImageHostAllowed(url),
      /* 합성 미리보기에는 저장소가 없어 작은 PNG data URL 을 쓴다 — 운영에서는 언제나 false */
      allowDataUrl: synthetic,
      save: (draft, expectedUpdatedAt) => saveLandingDraft(projectId, identity.hash, draft, { expectedUpdatedAt }),
      record: (line) => recordAiPhotoUsage(line),
    },
  ));
  return NextResponse.json(reply.body, { status: reply.status });
}
