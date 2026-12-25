import { OPEN_USE } from "../../../lib/open/catalog";
import { openGuard, openJson, openStartup } from "../../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* 열린 자료 — 창업 정보(JSON). 줄마다 출처 */
export async function GET(request: Request) {
  return (await openGuard(request)) ?? openJson({ use: OPEN_USE, ...openStartup() });
}
