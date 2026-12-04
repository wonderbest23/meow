import { NextResponse, type NextRequest } from "next/server";
import { deviceOf, playStoreUrl, storeFor } from "../../lib/landing/app-download";

/*
 * 앱 받기 주소 — 첫 화면 QR(public/home/app-download-qr.png)이 가리키는 곳. 휴대폰 카메라로 찍으면 그 기기 가게로 보낸다.
 * 아이폰 → App Store, 안드로이드 → Play(NEXT_PUBLIC_PLAY_STORE_URL 이 있을 때, 없으면 App Store), PC → 첫 화면.
 * 규칙 시험: scripts/web-app-only.test.ts
 */
export const dynamic = "force-dynamic";

export function GET(request: NextRequest) {
  const device = deviceOf(request.headers.get("user-agent"));
  const target = device === "desktop" ? new URL("/", request.url).toString() : storeFor(device, playStoreUrl());
  const response = NextResponse.redirect(target, 302);
  response.headers.set("Cache-Control", "no-store");
  return response;
}
