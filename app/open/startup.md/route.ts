import { startupMarkdown } from "../../../lib/open/catalog";
import { openGuard, openStartup, openText } from "../../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* 열린 자료 — 창업 정보(글). 줄마다 출처 */
export async function GET(request: Request) {
  return (await openGuard(request)) ?? openText(startupMarkdown(openStartup()), "text/markdown");
}
