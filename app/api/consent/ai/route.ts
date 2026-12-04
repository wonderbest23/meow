import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuthenticatedUser } from "../../../../lib/account-auth";
import { agentDeps, agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { stopAgentRun } from "../../../../lib/agent/remote/service";
import { requireGuestIdentity } from "../../../../lib/api-auth";
import { consentSubject } from "../../../../lib/consent/ai-consent-gate";
import { accountConsentStore } from "../../../../lib/consent/ai-consent-server";
import { agreeConsent, consentStatus, withdrawConsent } from "../../../../lib/consent/ai-consent-service";
import { AI_CONSENT_COOKIE } from "../../../../lib/consent/ai-routes";
import { aiTransferNotice, defaultPlatformLegalSettings } from "../../../../lib/platform-legal/domain";
import { getPlatformLegalSettings } from "../../../../lib/platform-legal/repository";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/*
 * AI 국외 이전 동의 — 상태 읽기(GET) · 동의(POST) · 철회(DELETE). 규칙은 lib/consent/ai-consent-service.ts, 문지기는 middleware.ts.
 * 카드 문구는 처리방침과 같은 자료(lib/platform-legal/domain.ts 의 aiTransferNotice)에서 — 운영 설정을 읽어 그대로 돌려준다.
 * 이 길 자체는 AI 를 부르지 않는다. 규칙 시험: scripts/ai-transfer-consent.test.ts
 */
async function who() {
  const user = await getAuthenticatedUser().catch(() => null);
  const jar = await cookies();
  return { user, jar, subject: user ? `u:${user.id}` : consentSubject((name) => jar.get(name)?.value) };
}

function setConsentCookie(response: NextResponse, value: string | null) {
  if (value) response.cookies.set(AI_CONSENT_COOKIE, value, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: YEAR_SECONDS });
  else response.cookies.set(AI_CONSENT_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 0 });
  return response;
}

async function notice() {
  return aiTransferNotice(await getPlatformLegalSettings().catch(() => defaultPlatformLegalSettings));
}

export async function GET() {
  const { user, jar, subject } = await who();
  const { status, setCookie } = await consentStatus({ subject, userId: user?.id ?? null }, jar.get(AI_CONSENT_COOKIE)?.value, accountConsentStore());
  const response = NextResponse.json({ ...status, notice: await notice() }, { headers: NO_STORE });
  return setCookie ? setConsentCookie(response, setCookie) : response;
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("ai-consent", request, { limit: 30, windowMs: 10 * 60_000, message: "요청이 너무 많아요. 잠시 후 다시 눌러 주세요." });
  if (limited) return limited;
  const body = await request.json().catch(() => null) as { version?: unknown } | null;
  // 손님 쿠키가 없던 첫 방문이면 여기서 만든다 — 동의 기록은 그 손님(또는 로그인한 계정)에게 묶인다
  const identity = await requireGuestIdentity();
  const subject = identity.userId ? `u:${identity.userId}` : `g:${identity.token}`;
  const result = await agreeConsent({ subject, userId: identity.userId }, body?.version, accountConsentStore(), new Date());
  if (!result.ok) return NextResponse.json({ error: { code: result.code, message: result.message } }, { status: result.status, headers: NO_STORE });
  console.info("[ai-consent]", JSON.stringify({ event: "agreed", version: result.status.version, account: result.status.account }));
  return setConsentCookie(NextResponse.json(result.status, { headers: NO_STORE }), result.setCookie);
}

export async function DELETE(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const { user, subject } = await who();
  // 돌고 있는 대행 작업은 기존 멈추기 길로 멈춘다(그 손님의 작업일 때만 멈춘다)
  const identity = user ? await agentIdentity() : null;
  const { status, accountCleared, stopped } = await withdrawConsent({ subject, userId: user?.id ?? null }, accountConsentStore(), identity ? (runId) => stopAgentRun(identity, runId, agentDeps) : undefined);
  console.info("[ai-consent]", JSON.stringify({ event: "withdrawn", account: status.account, accountCleared, stoppedRuns: stopped.length }));
  // 계정 기록을 못 지웠으면 철회된 것처럼 보이지 않게 실패로 답한다(다음에 열면 기록에서 쿠키가 다시 생기므로)
  if (!accountCleared) return setConsentCookie(NextResponse.json({ error: { code: "AI_CONSENT_WITHDRAW_FAILED", message: "지금은 철회를 저장하지 못했어요. 잠시 후 다시 눌러 주세요." } }, { status: 503, headers: NO_STORE }), null);
  return setConsentCookie(NextResponse.json(status, { headers: NO_STORE }), null);
}
