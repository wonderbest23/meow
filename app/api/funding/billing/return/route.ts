import { NextResponse } from "next/server";
import { nicepayClientKey, verifyAuthSignature } from "../../../../../lib/payments/nicepay-client";
import { paymentRequestOrigin } from "../../../../../lib/payments/request-origin";
import { confirmCard } from "../../../../../lib/funding/service";
import { fundingDeps, notFound } from "../../../../../lib/funding/server";

export const runtime = "nodejs";

/*
 * 나이스페이 결제창(빌링 isBill=Y · 바로 결제)이 돌아오는 곳 — 나이스페이가 바깥에서 POST 하므로 교차 사이트 막기 대신
 * 계획서 결제 복귀(app/api/payments/plan/return)와 같은 확인을 한다: clientId 일치 · 서명 hex(sha256(authToken + clientId + amount + SecretKey)) ·
 * 주문 번호와 금액은 서버 기록과 대조(confirmCard). 빌링키 · 카드 정보는 주소 · 응답에 싣지 않는다.
 */
function back(request: Request, result: "ok" | "fail") {
  const url = new URL("/plan/funding/mine", paymentRequestOrigin(request));
  url.searchParams.set("result", result);
  return NextResponse.redirect(url, { status: 303, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  const deps = await fundingDeps();
  if (!deps) return notFound();
  let form: FormData;
  try { form = await request.formData(); } catch { return back(request, "fail"); }
  const get = (key: string) => (typeof form.get(key) === "string" ? String(form.get(key)) : "");
  const orderId = get("orderId"), tid = get("tid"), clientId = get("clientId"), amount = get("amount");
  if (get("authResultCode") !== "0000") return back(request, "fail");
  if (!tid || tid.length > 64 || !/^fcard_[A-Za-z0-9_]{1,60}$/.test(orderId) || !/^\d{1,12}$/.test(amount) || !get("authToken")
    || clientId !== nicepayClientKey() || !verifyAuthSignature({ authToken: get("authToken"), clientId, amount, signature: get("signature") })) return back(request, "fail");
  try { await confirmCard(deps, { orderId, tid, amount: Number(amount) }); return back(request, "ok"); }
  catch { return back(request, "fail"); }
}
