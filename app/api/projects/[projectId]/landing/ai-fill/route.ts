import { NextResponse } from "next/server";
import { withUsageContext } from "../../../../../../lib/llm/usage-context";
import { z } from "zod";
import { requireGuestIdentity } from "../../../../../../lib/api-auth";
import { enforceRateLimit } from "../../../../../../lib/rate-limit";
import { getProject } from "../../../../../../lib/project-repository";
import { checkLandingEditAccess, landingEditErrorResponse } from "../../../../../../lib/landing/plan-entitlement";
import { getLandingForProject, saveLandingDraft } from "../../../../../../lib/landing/repository";
import { loadPlanState } from "../../../../../../lib/plan-builder/plan-server-store";
import { readCoach } from "../../../../../../lib/plan-builder/coach";
import { resolveLLMConfig } from "../../../../../../lib/llm/config";
import { completeJson } from "../../../../../../lib/llm/complete";
import { applyHomepageCopy, cleanPhotoPlan, fitHomepageSalesMode, homepageFillPrompt, homepageKnownPrice, normalizeHomepageCopy, photoGuardContext, withKnownPrice } from "../../../../../../lib/landing/ai-fill";
import { homepageAiPhotosFor } from "../../../../../../lib/landing/ai-photos-config";
import { photoBlockReason, photoJobsToMake } from "../../../../../../lib/landing/ai-photos";
import { photoConsentState } from "../../../../../../lib/consent/photo-consent";
import { photoConsentStore } from "../../../../../../lib/consent/photo-consent-server";
import { homepageSalesMode, specificIndustryLabel } from "../../../../../../lib/plan-builder/business-launch";
import { applyContactMethod, DEFAULT_CONTACT } from "../../../../../../lib/landing/contact-method";
import { recordAiFill } from "../../../../../../lib/landing/ai-fill-usage";
import { reserveDailyUsage, withDailySlot } from "../../../../../../lib/daily-usage";
import { HOMEPAGE_AI_FILL_DAILY_LIMIT, HOMEPAGE_AI_FILL_DAILY_TOTAL } from "../../../../../../lib/payments/domain";
import { homepageAiAccountLimit } from "../../../../../../lib/landing/homepage-ai-limits";

export const runtime = "nodejs";

/*
 * 계획서로 홈페이지 채우기(AI) — 카드·이용 순서·마무리 문구와 업종 사진.
 *
 * 홈페이지는 무료다(2026-12-05). 처음 만들 때 한 번 자동으로 돌고, '계획서로 다시 채우기'로 더 쓸 수 있다 —
 * 손님 한 사람당 하루(한국 시간) HOMEPAGE_AI_FILL_DAILY_LIMIT 번까지(모든 사업 합쳐서). AI 를 부르기 전에 자리를 먼저 잡고
 * (reserveDailyUsage — DB 한 문장이라 동시에 와도 넘지 않는다). AI 를 부르기 전에 끝난 경우만 자리를 돌려준다(withDailySlot).
 * 사장님이 고친 글·사진은 건드리지 않는다(applyHomepageCopy).
 */
/** 하루 전체 합계를 세는 자리 이름(모든 손님이 같은 줄) */
const AI_FILL_TOTAL_OWNER = "all";
const bodySchema = z.object({ expectedUpdatedAt: z.string().min(1).max(60) });

export async function POST(request: Request, context: { params: Promise<{ projectId: string }> }) {
  const limited = await enforceRateLimit("landing-ai-fill", request, { limit: 10, windowMs: 10 * 60_000, message: "요청이 너무 많아요. 잠시 후 다시 시도해 주세요." });
  if (limited) return limited;
  const { projectId } = await context.params;
  const identity = await requireGuestIdentity();
  const reason = await checkLandingEditAccess(projectId, identity.hash, identity.userId, identity.email);
  if (reason !== "ok") {
    const { status, body } = landingEditErrorResponse(reason);
    return NextResponse.json(body, { status });
  }
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: { code: "BAD_REQUEST", message: "요청을 확인해 주세요." } }, { status: 400 });

  const project = await getProject(projectId, identity.hash);
  const planId = String((project?.opportunity as { planId?: string } | null)?.planId ?? "");
  if (!planId) return NextResponse.json({ error: { code: "PLAN_REQUIRED", message: "계획서에서 만든 홈페이지만 채울 수 있어요." } }, { status: 400 });
  const site = await getLandingForProject(projectId, identity.hash);
  if (!site) return NextResponse.json({ error: { code: "LANDING_NOT_FOUND", message: "홈페이지를 찾을 수 없어요." } }, { status: 404 });
  if (site.updatedAt !== parsed.data.expectedUpdatedAt) {
    return NextResponse.json({ error: { code: "LANDING_DRAFT_CONFLICT", message: "다른 화면에서 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요." } }, { status: 409 });
  }
  const plan = (await loadPlanState(identity.hash)).plans.find((item) => item.id === planId);
  if (!plan) return NextResponse.json({ error: { code: "PLAN_NOT_FOUND", message: "계획서를 찾을 수 없어요." } }, { status: 404 });

  const limit = homepageAiAccountLimit(HOMEPAGE_AI_FILL_DAILY_LIMIT, identity);
  const config = resolveLLMConfig(identity.hash, "anthropic");
  if (!config) return NextResponse.json({ error: { code: "AI_UNAVAILABLE", message: "지금은 AI 채우기를 쓸 수 없어요." } }, { status: 503 });
  const mine = await reserveDailyUsage("landing-ai-fill", identity.hash, limit);
  /* 하루 전체 합계(모든 손님) — 계정 자리를 잡은 뒤에 잡고, 합계가 찼으면 계정 자리를 돌려준다(시안 그림 lib/landing/design-mockup.ts 와 같은 차례) */
  const all = mine.ok ? await reserveDailyUsage("landing-ai-fill-all", AI_FILL_TOTAL_OWNER, HOMEPAGE_AI_FILL_DAILY_TOTAL) : null;
  if (mine.ok && all && !all.ok) await mine.release();
  const slot = mine.ok && all ? (all.ok ? { ok: true as const, used: mine.used, release: async () => { await all.release(); await mine.release(); } } : all) : mine;
  if (!slot.ok && slot.reason === "unavailable") return NextResponse.json({ error: { code: "AI_FILL_UNAVAILABLE", message: "지금은 AI 채우기를 쓸 수 없어요. 잠시 후 다시 시도해 주세요." } }, { status: 503 });
  if (!slot.ok) {
    return NextResponse.json({ error: { code: "AI_FILL_LIMIT", message: mine.ok ? "오늘은 AI 채우기가 모두 찼어요. 내일 다시 쓰거나, 글은 에디터에서 직접 고칠 수 있어요." : `AI 채우기는 하루 ${limit}번까지 쓸 수 있어요. 내일 다시 쓰거나, 글은 에디터에서 직접 고칠 수 있어요.` } }, { status: 429 });
  }
  /* AI 를 부른 뒤에는 저장 충돌 · 오류가 나도 자리를 돌려주지 않는다(돌려주면 충돌을 일부러 내서 상한 없이 쓸 수 있다) */
  return withDailySlot(slot, async (markSpent) => {
  try {
    /*
     * 사진 지시문(photos) — 사진을 만들 엔진이 있을 때만 부탁하고 읽는다(한 곳 판정 homepageAiPhotosFor: 스위치 + 열쇠, 합성 미리보기는 가짜 엔진, 스위치가 operators 면 운영자 계정만).
     * 꺼져 있으면(운영 기본) 프롬프트 · 답 길이 · 저장 모양이 예전과 같다
     */
    const photos = homepageAiPhotosFor(identity);
    const prompt = homepageFillPrompt(plan, { photos });
    markSpent();
    const raw = await withUsageContext({ planId, ownerHash: identity.hash }, () => completeJson(config, { kind: "landing-ai-fill", system: prompt.system, user: prompt.user, maxOutputTokens: photos ? 3600 : 3000, jsonObject: true, timeoutMs: 120_000 }));
    const normalizedCopy = normalizeHomepageCopy(raw, { photos });
    const normalized = normalizedCopy ? cleanPhotoPlan(normalizedCopy, readCoach(plan.answers)?.business.name || plan.title, photoGuardContext(plan, site.draft)) : null;
    /* 사장님이 정한 가격이 하나뿐이면 메뉴의 '문의' 자리에 넣는다(상품이 여럿이면 'N원부터') */
    /* 스토어에서만 파는 사업은 주문을 스토어로, 1개 단위 상품은 '1개 ○원'으로(규칙) */
    const sales = homepageSalesMode(plan);
    const copy = normalized ? fitHomepageSalesMode(withKnownPrice(normalized, homepageKnownPrice(plan)), sales) : null;
    if (!copy) return NextResponse.json({ error: { code: "AI_FAILED", message: "AI 가 홈페이지 글을 만들지 못했어요. 잠시 후 다시 시도해 주세요." } }, { status: 502 });

    /* 연락 방법을 아직 고르지 않았으면(문의 양식 기본값) 스토어로 — 스토어 주소를 넣기 전까지 버튼은 문의 양식으로 간다 */
    const base = sales.storeOnly && (site.draft.contact ?? DEFAULT_CONTACT).method === "form" ? applyContactMethod(site.draft, { ...site.draft, contact: { ...(site.draft.contact ?? DEFAULT_CONTACT), method: "store" } }) : site.draft;
    /* 사진은 넓은 업종 이름('카페 · 음식점')보다 이 사업의 업종(업종 코드·가이드 이름)과 설명으로 고른다 — 반찬가게가 카페 사진을 받던 문제 */
    const coach = readCoach(plan.answers);
    const draft = applyHomepageCopy(base, copy, { industry: coach?.business.industry ?? "", businessType: specificIndustryLabel(plan), description: coach?.business.description ?? "" });
    /* 글 채우기는 시안 고르기 전 — 고르기 표시를 남긴다(lib/landing/pick-three.ts) */
    const saved = await saveLandingDraft(projectId, identity.hash, draft, { expectedUpdatedAt: site.updatedAt, keepPickPending: true });
    await recordAiFill(planId, identity.hash);
    /* photosAvailable — 화면이 이어서 사진 만들기(…/landing/ai-photos)를 부를지. 엔진이 있고 로그인한 계정일 때만 true(꺼진 운영 기본은 언제나 false) */
    /*
     * photosConsent — 구글 전송 동의 상태(agreed · declined · none, lib/consent/photo-consent.ts). 화면은 agreed 일 때만 저절로 잇고, none 이면 띠로 한 번 권한다.
     * 사진을 쓸 수 있을 때만 읽는다 — 꺼진 운영 기본에서는 계정 기록을 읽지 않고 언제나 "none"(photosAvailable 이 false 라 화면은 아무것도 하지 않는다)
     */
    /* 의료 판정 탓에 사진 일이 하나도 안 나오면 까닭 낱말 하나를 서버 기록에 남긴다(글 · 이름 · 계정은 싣지 않는다 — lib/landing/ai-photos.ts photoBlockReason) */
    if (photos && identity.userId) {
      const reason = photoBlockReason(saved.draft, plan);
      if (reason) console.info("[landing-ai-fill]", JSON.stringify({ event: "photo_jobs_zero", reason }));
    }
    const photosConsent = photos && identity.userId ? await photoConsentState(photoConsentStore(), identity.userId) : "none";
    return NextResponse.json({ site: saved, expectedUpdatedAt: site.updatedAt, remaining: Math.max(0, limit - slot.used), photosAvailable: photos && Boolean(identity.userId), photosConsent,
      /* photoJobs — 지금 만들 수 있는 사진 수(만드는 길과 같은 함수). 이어 만든 사진이 한도 · 실패로 한 장도 안 들어가도 화면에 [사진 만들기] 줄이 남는다(lib/landing/ai-photo-notice.ts aiPhotoOffer) */
      photoJobs: photos && identity.userId ? photoJobsToMake(saved.draft, plan).length : 0 });
  } catch (error) {
    if (error instanceof Error && error.message === "LANDING_DRAFT_CONFLICT") {
      return NextResponse.json({ error: { code: "LANDING_DRAFT_CONFLICT", message: "채우는 동안 초안이 바뀌었어요. 새로고침한 뒤 다시 시도해 주세요." } }, { status: 409 });
    }
    throw error;
  }
  });
}
