import { readBoundedJson } from "../../../lib/http/bounded-json";
import { answerMcp } from "../../../lib/open/mcp";
import { OPEN_CORS, openCatalog, openGuard, openStartup } from "../../../lib/open/open-http";

export const dynamic = "force-dynamic";

/* AI 연결(MCP) — 열린 자료를 다른 AI 가 찾아 읽는 문. 읽기만 · 열쇠 없음 · 우리 AI 를 부르지 않는다(lib/open/mcp.ts) */
export async function POST(request: Request) {
  const stop = await openGuard(request);
  if (stop) return stop;
  const message = await readBoundedJson(request, 16_000).catch(() => null);
  const reply = message === null
    ? { status: 400, body: { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } } }
    : await answerMcp(message, (name) => request.headers.get(name), { businesses: openCatalog, startup: openStartup });
  return new Response(reply.body === null ? null : JSON.stringify(reply.body), { status: reply.status, headers: { ...OPEN_CORS, "Cache-Control": "no-store", ...(reply.body === null ? {} : { "Content-Type": "application/json" }) } });
}
export const OPTIONS = () => new Response(null, { status: 204, headers: OPEN_CORS });
const notAllowed = () => new Response(null, { status: 405, headers: { ...OPEN_CORS, Allow: "POST, OPTIONS" } });
export { notAllowed as GET, notAllowed as DELETE };
