import { OPEN_USE } from "../../../lib/open/catalog";
import { openCatalog, openGuard, openJson } from "../../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* 열린 자료 — 사업 모음(JSON). 사람들이 올린 사업 + 우리가 지은 예시(lib/open/catalog.ts) */
export async function GET(request: Request) {
  return (await openGuard(request)) ?? openJson({ use: OPEN_USE, businesses: await openCatalog() });
}
