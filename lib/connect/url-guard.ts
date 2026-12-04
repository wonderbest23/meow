import { checkUrl } from "../agent/run/net-guard";
import { MCP_CATALOG, type McpCatalogEntry } from "./mcp-catalog";

/*
 * MCP 서버 · 권한 서버 주소 규칙(설계 13 의 3-9) — 서버 브라우저와 같은 함수(lib/agent/run/net-guard.ts checkUrl)를 다시 쓴다:
 *   https 만 · 우리 주소 금지 · IP 그대로 금지(공개 IP 도 — 이름 있는 서버만) · 사설 · 내부 이름 금지 · 주소 안 아이디/비밀번호 금지 · 443 포트만 · 500자까지
 *   손님 화면에서는 목록(mcp-catalog.ts)의 서버만. 목록 밖 주소는 운영자 + MCP_CUSTOM_URL=operator 일 때만
 *   권한 서버(OAuth) · 그 끝점 주소도 같은 규칙. 목록 서버는 그 서버의 authDomains 안이어야 한다
 * 글자만 본다 — 워커의 fetch 는 Cloudflare 망을 거쳐 나가 사설 주소에 닿지 않지만, 그것에 기대지 않고 여기서 먼저 막는다. 리다이렉트는 따라가지 않는다(lib/connect/oauth.ts).
 */
export const MCP_URL_MAX = 500;
export type McpUrlVerdict = { ok: true; url: string; entry: McpCatalogEntry | null } | { ok: false; why: string };

/** 공개 https 주소인가(IP 그대로 · 500자 넘음 포함 거절) */
export function publicHttps(url: string): { ok: true } | { ok: false; why: string } {
  if (typeof url !== "string" || !url.trim()) return { ok: false, why: "주소를 넣어 주세요" };
  if (url.length > MCP_URL_MAX) return { ok: false, why: "주소가 너무 길어요" };
  let parsed: URL;
  try { parsed = new URL(url.trim()); } catch { return { ok: false, why: "주소를 읽지 못했어요" }; }
  if (parsed.protocol !== "https:") return { ok: false, why: "https 주소만 연결해요" };
  const host = parsed.hostname.toLowerCase();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.startsWith("[")) return { ok: false, why: "숫자 주소(IP)는 연결하지 않아요" };
  const verdict = checkUrl(parsed.toString());
  return verdict.ok ? { ok: true } : { ok: false, why: verdict.why };
}

const normalize = (url: string) => { const parsed = new URL(url.trim()); parsed.hash = ""; return parsed.toString(); };

/** 연결을 시작해도 되는 MCP 서버 주소인가 — 목록 서버면 그 줄, 목록 밖이면 custom 이 켜져 있을 때만 */
export function checkMcpServerUrl(url: string, options: { custom: boolean }): McpUrlVerdict {
  const base = publicHttps(url);
  if (!base.ok) return base;
  const clean = normalize(url);
  const entry = MCP_CATALOG.find((item) => normalize(item.url) === clean) ?? null;
  if (!entry && !options.custom) return { ok: false, why: "목록에 있는 서비스만 연결할 수 있어요" };
  return { ok: true, url: clean, entry };
}

const within = (host: string, domain: string) => { const item = domain.trim().toLowerCase().replace(/^\.+/, ""); return Boolean(item) && (host === item || host.endsWith(`.${item}`)); };

/** 권한 서버 · 그 끝점 주소 — 공개 https 이고, 목록 서버면 그 서버의 authDomains 안 */
export function checkAuthUrl(url: unknown, entry: McpCatalogEntry | null): { ok: true } | { ok: false; why: string } {
  if (typeof url !== "string") return { ok: false, why: "권한 서버 주소가 없어요" };
  const base = publicHttps(url);
  if (!base.ok) return base;
  if (entry && !entry.authDomains.some((domain) => within(new URL(url).hostname.toLowerCase(), domain))) return { ok: false, why: "권한 서버 주소가 그 서비스의 주소가 아니에요" };
  return { ok: true };
}
