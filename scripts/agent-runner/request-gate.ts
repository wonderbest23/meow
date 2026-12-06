import { checkUrl, privateAddress, type UrlGate } from "../../lib/agent/run/net-guard";

/*
 * 서버 크롬의 문서 요청 문지기 — 문서(페이지 · 페이지 안의 틀)를 가지러 가기 전에 한 번 본다(local-chrome-driver.ts gateRequests).
 * 규칙 시험: scripts/request-gate.test.ts
 *   go       그대로 보낸다
 *   upgrade  공개 사이트의 http 문서 이동 — 막다른 차단 화면(ERR_BLOCKED_BY_CLIENT) 대신 같은 주소의 https 로 올려 보낸다(307 응답).
 *            로그인 마무리를 http 로 한 번 넘기는 사이트(포털 로그인 등)가 손님이 넘겨받은 화면에서 끊기지 않게.
 *            https 로 바꾼 주소가 주소 규칙(net-guard.ts checkUrl)을 그대로 지날 때만 — 내부 주소 · 오늘창업 자신의 주소 · 아이디가 든 주소 · 기본이 아닌 포트는 http 여도 그대로 막는다
 *   block    막는다 — 까닭 한 줄과 함께. 기록에는 호스트 + 경로만(쿼리 · 값 없이 — blockedWhere)
 * 이름 풀이: 공개 주소로 풀리면 10분 기억하고, 못 풀었거나 내부 주소로 풀리면 30초만 기억한다 — 한 번 실패했다고 그 사이트를 계속 막지 않는다.
 */
export type RequestVerdict = { kind: "go" } | { kind: "upgrade"; to: string } | { kind: "block"; why: string };
export const NAME_TTL_MS = { fine: 10 * 60_000, bad: 30_000 } as const;
const MAX_KNOWN = 2000;
const NAME_FAIL = "찾을 수 없거나 내부 주소로 풀리는 주소예요";

/** 글자만 보고 — 이 문서 요청을 보낼까 · https 로 올릴까 · 막을까 */
export function documentVerdict(url: string, gate: UrlGate = {}): RequestVerdict {
  const first = checkUrl(url, gate);
  if (first.ok) return { kind: "go" };
  let parsed: URL;
  try { parsed = new URL(url); } catch { return { kind: "block", why: first.why }; }
  if (parsed.protocol !== "http:") return { kind: "block", why: first.why };
  parsed.protocol = "https:";
  const to = parsed.toString();
  const second = checkUrl(to, gate);
  return second.ok ? { kind: "upgrade", to } : { kind: "block", why: second.why };
}

/** 기록 · 손님 화면에 남길 자리 — 호스트와 경로만(쿼리 · 조각 · 아이디 없이, 경로는 80자까지) */
export function blockedWhere(url: string): { host: string; path: string } {
  try { const parsed = new URL(url); return { host: parsed.hostname.toLowerCase(), path: parsed.pathname.slice(0, 80) }; }
  catch { return { host: "", path: "" }; }
}

/** 이름 풀이까지 보는 문지기 — 작업 서버(main.ts)가 크롬 하나하나에 넘긴다 */
export function createRequestGate(input: { gate: UrlGate; resolveHost: (host: string) => Promise<string[]>; now?: () => number }): (url: string) => Promise<RequestVerdict> {
  const known = new Map<string, { fine: boolean; until: number }>();
  const now = input.now ?? Date.now;
  return async (url) => {
    const verdict = documentVerdict(url, input.gate);
    if (verdict.kind === "block") return verdict;
    let host = "";
    try { const parsed = new URL(verdict.kind === "upgrade" ? verdict.to : url); if (parsed.protocol !== "https:") return verdict; host = parsed.hostname.toLowerCase(); }
    catch { return { kind: "block", why: "주소를 읽지 못했어요" }; }
    if (/^[\d.]+$/.test(host) || host.startsWith("[")) return verdict;
    const seen = known.get(host);
    let fine = seen && seen.until > now() ? seen.fine : undefined;
    if (fine === undefined) {
      try { const found = await input.resolveHost(host); fine = found.length > 0 && !found.some((ip) => privateAddress(ip)); } catch { fine = false; }
      if (known.size > MAX_KNOWN) known.clear();
      known.set(host, { fine, until: now() + (fine ? NAME_TTL_MS.fine : NAME_TTL_MS.bad) });
    }
    return fine ? verdict : { kind: "block", why: NAME_FAIL };
  };
}
