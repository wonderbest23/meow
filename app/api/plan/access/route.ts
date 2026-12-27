import { NextResponse } from "next/server";
import { resolvePlanAccess } from "../../../../lib/plan-builder/access";
import { nicepayConfigured } from "../../../../lib/payments/nicepay-client";

export const runtime = "nodejs";

// 플랜 빌더 접근 권한 조회 — 로그인했는지와, 예전에 산 계획서가 있는지를 알려준다(사업계획서는 2026-12-27 부터 무료라 값은 주지 않는다).
// payable: 지금 카드 결제를 받을 수 있는지 — 파는 상품(도메인 연결)의 결제 화면이 본다.
// 판정은 서버(lib/plan-builder/access.ts)에서만 하고 화면은 결과만 받는다.

const headers = { "Cache-Control": "private, no-store, max-age=0" };

export async function GET(request: Request) {
  const url = new URL(request.url);
  try {
    const access = await resolvePlanAccess(url.searchParams.get("planType") ?? undefined, url.searchParams.get("planId") ?? undefined);
    return NextResponse.json({ authenticated: access.authenticated, email: access.email, paid: access.paid, paidBefore: access.paidBefore, allAccess: access.allAccess, hasAnyPaid: access.hasAnyPaid, payable: nicepayConfigured() }, { headers });
  } catch {
    // 로그인을 확인하지 못했다 — '로그인 안 됨'으로 읽지 않게 unavailable 로 알린다(화면은 다시 확인하게 한다)
    return NextResponse.json({ unavailable: true, authenticated: false, email: null, paid: false, paidBefore: false, allAccess: false, hasAnyPaid: false, payable: false }, { status: 200, headers });
  }
}
