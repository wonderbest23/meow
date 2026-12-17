import { NextResponse } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "../../../../lib/account-auth";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { HOMEPAGE_PHOTO_CONSENT_VERSION, PHOTO_CONSENT_ROUTE_MESSAGES as MESSAGES, photoConsentAgreed, setPhotoConsent } from "../../../../lib/consent/photo-consent";
import { photoConsentStore } from "../../../../lib/consent/photo-consent-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store, max-age=0" } });
const LOGIN = { error: { code: "LOGIN_REQUIRED", message: MESSAGES.login } };

/*
 * 홈페이지 AI 사진 — 구글로 보내는 데 대한 동의를 읽고(GET) 적는다(POST { agreed }). 규칙은 lib/consent/photo-consent.ts.
 * 로그인한 계정만(기록이 계정에 붙는다). 동의 · 거절 · 철회가 모두 이 길 하나다 — 홈페이지 만들기 화면의 시트와 내 계정 › 동의 표가 부른다.
 * 이 길 자체는 AI 를 부르지 않는다(사진 만들기는 …/landing/ai-photos 가 이 기록을 확인한 뒤에). 기능 스위치가 꺼져 있어도 열려 있다 — 철회는 언제든 할 수 있어야 한다.
 * 규칙 시험: scripts/homepage-photo-consent.test.ts ④
 */
export async function GET(request: Request) {
  const limited = await enforceRateLimit("homepage-photo-consent-status", request, { limit: 60, windowMs: 10 * 60_000, message: MESSAGES.busy });
  if (limited) return limited;
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return json(LOGIN, 401);
  const saved = await photoConsentStore().read(user.id).catch(() => null);
  return json({ consent: { id: "homepage-photos", agreed: photoConsentAgreed(saved), at: saved?.changedAt ?? null }, version: HOMEPAGE_PHOTO_CONSENT_VERSION });
}

const changeSchema = z.object({ agreed: z.boolean() }).strict();

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("homepage-photo-consent", request, { limit: 20, windowMs: 60_000, message: MESSAGES.busy });
  if (limited) return limited;
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return json(LOGIN, 401);
  const parsed = changeSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return json({ error: { code: "INVALID_REQUEST", message: MESSAGES.invalid } }, 400);
  const row = await setPhotoConsent(photoConsentStore(), user.id, parsed.data.agreed, new Date());
  if (!row) return json({ error: { code: "CONSENT_SAVE_FAILED", message: MESSAGES.saveFailed } }, 503);
  console.info("[homepage-photo-consent]", JSON.stringify({ event: row.agreed ? "agreed" : "withdrawn", version: HOMEPAGE_PHOTO_CONSENT_VERSION }));
  return json({ consent: row });
}
