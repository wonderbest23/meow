import { kstToday } from "../startup-info/domain";
import { enforceRateLimit } from "../rate-limit";
import { catalogBusinesses, catalogStartup, type CatalogBusiness } from "./catalog";
import { listOpen } from "./open-businesses";
import { openDeps } from "./open-server";

/*
 * 열린 자료 길(/llms.txt · /open/*)의 서버 쪽 — 우리 주소에서만 열린다(손님 도메인에서는 404), 어느 화면 · 어느 AI 에서나 읽을 수 있고(CORS), 로그인 값은 읽지 않는다.
 */
const OPEN_HEADERS = { "Access-Control-Allow-Origin": "*", "Cache-Control": "public, max-age=300", "X-Content-Type-Options": "nosniff" } as const;
export const OPEN_CORS = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Methods": "POST, OPTIONS", "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Method, Mcp-Name", "Access-Control-Max-Age": "86400" } as const;

/** 손님 도메인(내 홈페이지에 연결한 주소)에서는 없는 길 — robots.ts 와 같은 까닭 */
export function ourHost(list: Headers, env: Record<string, string | undefined> = process.env): boolean {
  const host = (list.get("x-forwarded-host") ?? list.get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  return host === "oneulstart.com" || host === "www.oneulstart.com" || env.NODE_ENV !== "production" || host.endsWith(".workers.dev");
}
export async function openGuard(request: Request): Promise<Response | null> {
  if (!ourHost(request.headers)) return new Response(null, { status: 404 });
  return enforceRateLimit("open-read", request, { limit: 120, windowMs: 60_000 });
}
/** 사람들 사업은 켜져 있을 때만 — 못 읽어도 예시는 나간다 */
export async function openCatalog(): Promise<CatalogBusiness[]> {
  const listed = await listOpen(null, openDeps).catch(() => null);
  return catalogBusinesses(listed?.status === 200 && "businesses" in listed.body ? listed.body.businesses : []);
}
export const openStartup = () => catalogStartup(kstToday(new Date()));
export const openText = (body: string, type: "text/plain" | "text/markdown") => new Response(body, { headers: { ...OPEN_HEADERS, "Content-Type": `${type}; charset=utf-8` } });
export const openJson = (body: unknown) => Response.json(body, { headers: OPEN_HEADERS });
