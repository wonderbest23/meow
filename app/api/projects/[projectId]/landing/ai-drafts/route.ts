import { NextResponse } from "next/server";
import { z } from "zod";
import { withUsageContext } from "../../../../../../lib/llm/usage-context";
import { requireGuestIdentity } from "../../../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";
import { getProject } from "../../../../../../lib/project-repository";
import { checkLandingEditAccess, landingEditErrorResponse } from "../../../../../../lib/landing/plan-entitlement";
import { getLandingForProject, saveLandingDraft } from "../../../../../../lib/landing/repository";
import { loadPlanState } from "../../../../../../lib/plan-builder/plan-server-store";
import { homepageImageEngine, homepageImageModel } from "../../../../../../lib/landing/ai-photos-config";
import { photoIndustryEn } from "../../../../../../lib/landing/ai-photos";
import { homepageAiDraftsOpenTo } from "../../../../../../lib/landing/design-look-config";
import { AI_DRAFTS_MESSAGES, recordAiDraftsUsage, runAiDrafts } from "../../../../../../lib/landing/design-mockup";
import { landingImageHostAllowed, removeLandingImages, storeLandingImage } from "../../../../../../lib/landing/image-store";
import { reserveDailyUsage } from "../../../../../../lib/daily-usage";
import { HOMEPAGE_AI_DRAFTS_DAILY_LIMIT, HOMEPAGE_AI_DRAFTS_DAILY_TOTAL } from "../../../../../../lib/payments/domain";
import { homepageAiAccountLimit } from "../../../../../../lib/landing/homepage-ai-limits";
import { syntheticPreviewEnabled } from "../../../../../../lib/synthetic-preview";
import { photoConsentGiven } from "../../../../../../lib/consent/photo-consent";
import { photoConsentStore } from "../../../../../../lib/consent/photo-consent-server";

export const runtime = "nodejs";

/*
 * 홈페이지 AI 시안 셋 — 시안 고르기 화면이 글 채우기 뒤에 한 번 부른다(lib/landing/design-mockup.ts runAiDrafts).
 * 스위치(HOMEPAGE_AI_DRAFTS, lib/landing/design-look-config.ts)가 이 계정에게 열리지 않았으면 404(없는 길처럼) — 화면은 예전 시안 셋을 쓴다.
 * 순서는 사진 만들기와 같다: rate limit → 신원 → 편집 권한 → 초안. 설계도 셋은 늘 만들고, 시안 그림은 엔진(HOMEPAGE_AI_PHOTOS_ENABLED · 열쇠)과
 * 구글 전송 동의(lib/consent/photo-consent.ts)가 모두 있을 때만 그린다 — 없으면 그림 없이 설계도만(구글 호출 0).
 * AI 국외 이전 동의 문지기(lib/consent/ai-routes.ts)가 POST 를 막는다. 규칙 시험: scripts/homepage-ai-looks.test.ts
 */
const bodySchema = z.object({ expectedUpdatedAt: z.string().min(1).max(60) });
const notOpen = () => NextResponse.json({ error: { code: "NOT_FOUND", message: AI_DRAFTS_MESSAGES.notOpen } }, { status: 404 });

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const limited = await enforceRateLimit("landing-ai-drafts", request, { limit: 10, windowMs: 10 * 60_000, message: AI_DRAFTS_MESSAGES.rateLimited });
  if (limited) return limited;
  const { projectId } = await context.params;
  const identity = await requireGuestIdentity();
  if (!homepageAiDraftsOpenTo(identity)) return notOpen();
  if (!identity.userId) return NextResponse.json({ error: { code: "LOGIN_REQUIRED", message: AI_DRAFTS_MESSAGES.loginRequired } }, { status: 401 });
  const userId = identity.userId;
  const reason = await checkLandingEditAccess(projectId, identity.hash, identity.userId, identity.email);
  if (reason !== "ok") {
    const { status, body } = landingEditErrorResponse(reason);
    return NextResponse.json(body, { status });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "BAD_REQUEST", message: AI_DRAFTS_MESSAGES.badRequest } }, { status: 400 });
  const site = await getLandingForProject(projectId, identity.hash);
  if (!site) return NextResponse.json({ error: { code: "LANDING_NOT_FOUND", message: AI_DRAFTS_MESSAGES.landingNotFound } }, { status: 404 });
  const project = await getProject(projectId, identity.hash);
  const planId = String((project?.opportunity as { planId?: string } | null)?.planId ?? "");
  const plan = planId ? (await loadPlanState(identity.hash)).plans.find((item) => item.id === planId) : undefined;

  const synthetic = syntheticPreviewEnabled();
  const engine = homepageImageEngine(process.env, synthetic);
  const model = engine?.name === "gemini" ? homepageImageModel() : engine?.name ?? "";
  const reply = await withUsageContext({ planId, ownerHash: identity.hash }, () => runAiDrafts(
    { userId, ownerHash: identity.hash, site, expectedUpdatedAt: parsed.data.expectedUpdatedAt, industry: plan ? photoIndustryEn(site.draft, plan) : "" },
    {
      engine, model,
      consented: () => photoConsentGiven(photoConsentStore(), userId),
      limits: { account: homepageAiAccountLimit(HOMEPAGE_AI_DRAFTS_DAILY_LIMIT, identity), total: HOMEPAGE_AI_DRAFTS_DAILY_TOTAL },
      reserve: (kind, owner, limit) => reserveDailyUsage(kind, owner, limit),
      store: (bytes, mime, ownerId) => storeLandingImage(bytes, mime, ownerId, { synthetic }),
      remove: (paths) => removeLandingImages(paths),
      allowHost: (url) => landingImageHostAllowed(url),
      allowDataUrl: synthetic,
      /* 고르기 전 표시(pickPending)는 남긴다 — 이 저장은 사장님 손이 아니라 시안 만들기다(만들기 · 글 채우기와 같은 예외) */
      save: (draft, expectedUpdatedAt) => saveLandingDraft(projectId, identity.hash, draft, { expectedUpdatedAt, keepPickPending: true }),
      record: (line) => recordAiDraftsUsage(line),
    },
  ));
  return NextResponse.json(reply.body, { status: reply.status });
}
