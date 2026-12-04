import { appleAppSiteAssociation } from "../../../lib/app-links/config";

// 아이폰 유니버설 링크 확인 파일 — 애플이 받아 간다(돌려보내기 없이 JSON 으로). 규칙: lib/app-links/config.ts
export const dynamic = "force-static";

export function GET() {
  return Response.json(appleAppSiteAssociation(), { headers: { "cache-control": "public, max-age=3600" } });
}
