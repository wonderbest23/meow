import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { getAuthenticatedUser } from "../../../../lib/account-auth";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { accountInfoRows, consentRows, setMarketingConsent } from "../../../../lib/consent/account-consents";
import { marketingConsentStore, signupConsentFor } from "../../../../lib/consent/account-consents-server";
import { accountConsentStore } from "../../../../lib/consent/ai-consent-server";
import { consentStatus } from "../../../../lib/consent/ai-consent-service";
import { AI_CONSENT_COOKIE } from "../../../../lib/consent/ai-routes";
import { loadAlertContact, maskAlertPhone } from "../../../../lib/notify/account-alert-contact";
import { enforceRateLimit } from "../../../../lib/rate-limit";
import { photoConsentStore } from "../../../../lib/consent/photo-consent-server";
import { homepageAiPhotosFor } from "../../../../lib/landing/ai-photos-config";

export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
const LOGIN = { error: { code: "LOGIN_REQUIRED", message: "로그인하면 볼 수 있어요." } };

/*
 * 내 계정 — 계정 정보 줄(가진 값만) + 동의 표(종류 × 상태 × 바꾼 때). 표는 lib/consent/account-consents.ts.
 *   GET   읽기만 — 종류마다 이미 있는 기록(필수 동의 · AI 국외 이전 · 진행 단계 안내 · 광고 수신 · 홈페이지 AI 사진 구글 전송)
 *   PUT   { kind: "marketing", agreed } — 광고 수신만 여기서 바꾼다. AI 국외 이전은 /api/consent/ai(안내 카드), 진행 단계 안내는 /api/account/alerts, 홈페이지 AI 사진 구글 전송은 /api/consent/homepage-photos 그대로
 * 이 길은 AI 를 부르지 않는다. 규칙 시험: scripts/account-consents.test.ts
 */
export async function GET() {
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return json(LOGIN, 401);
  const jar = await cookies();
  const [signup, ai, alerts, marketing, photo] = await Promise.all([
    signupConsentFor(user.id).catch(() => null),
    consentStatus({ subject: `u:${user.id}`, userId: user.id }, jar.get(AI_CONSENT_COOKIE)?.value, accountConsentStore()).then(({ status }) => status).catch(() => ({ agreed: false, agreedAt: null })),
    loadAlertContact(user.id).catch(() => null),
    marketingConsentStore().read(user.id).catch(() => null),
    photoConsentStore().read(user.id).catch(() => null),
  ]);
  return json({
    info: accountInfoRows({ userMetadata: user.user_metadata, email: user.email ?? null, alertPhoneMasked: alerts ? maskAlertPhone(alerts.phone) : null }),
    consents: consentRows({ signup, ai: { agreed: ai.agreed, agreedAt: ai.agreedAt }, alerts: alerts ? { agreedAt: alerts.agreedAt, disabledAt: alerts.disabledAt } : null, marketing,
      /* 홈페이지 AI 사진 구글 전송 동의 — 기록이 있거나 이 계정에게 기능이 켜져 있을 때만 줄을 낸다(꺼진 운영 기본 · operators 의 운영자 아닌 계정 · 기록 없는 계정의 표는 예전 그대로) */
      homepagePhotos: photo || homepageAiPhotosFor(user) ? photo : undefined }),
  });
}

const changeSchema = z.object({ kind: z.literal("marketing"), agreed: z.boolean() }).strict();

export async function PUT(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("account-consents", request, { limit: 20, windowMs: 60_000, message: "요청이 너무 많아요. 잠시 후 다시 눌러 주세요." });
  if (limited) return limited;
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return json(LOGIN, 401);
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: { code: "INVALID_REQUEST", message: "바꿀 수 없는 동의예요." } }, 400);
  const row = await setMarketingConsent(marketingConsentStore(), user.id, parsed.data.agreed, new Date());
  if (!row) return json({ error: { code: "CONSENT_SAVE_FAILED", message: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." } }, 503);
  console.info("[marketing-consent]", JSON.stringify({ event: row.agreed ? "agreed" : "withdrawn" }));
  return json({ consent: row });
}
