import { llmsText } from "../../lib/open/catalog";
import { openCatalog, openGuard, openText } from "../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* 다른 AI 가 처음 읽는 안내(llmstxt.org 꼴) — lib/open/catalog.ts */
export async function GET(request: Request) {
  return (await openGuard(request)) ?? openText(llmsText(await openCatalog()), "text/plain");
}
