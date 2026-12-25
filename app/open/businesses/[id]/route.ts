import { businessMarkdown } from "../../../../lib/open/catalog";
import { openCatalog, openGuard, openMissing, openText } from "../../../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* 열린 자료 — 사업 하나(글). 사람에게도 AI 에게도 읽히는 Markdown */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const stop = await openGuard(request);
  if (stop) return stop;
  const { id } = await params, found = (await openCatalog()).find((item) => item.id === id);
  return found ? openText(businessMarkdown(found), "text/markdown") : openMissing();
}
