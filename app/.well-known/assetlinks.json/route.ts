import { assetLinks } from "../../../lib/app-links/config";

// 안드로이드 앱 링크 확인 파일 — 앱 서명 지문이 설정돼 있을 때만 앱을 가리킨다. 규칙: lib/app-links/config.ts
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(assetLinks(), { headers: { "cache-control": "public, max-age=3600" } });
}
