import { connectionForSite } from "./connections";
import { scopeHost } from "./vault-login/scope";
import type { SealedKind, SealedRow, SealedStore } from "./vault-sealed/store";

/*
 * 연결 끊기 = 그 손님 · 그 사이트의 로그인을 모두 지우는 한 문(규칙 connections-disconnect-wipes · 시험 scripts/disconnect-wipe.test.ts).
 *   지우는 것  금고 줄 셋 — 로그인(아이디 · 비밀번호) · 2단계 키 · 서버 브라우저 로그인 상태(쿠키). 그 손님 가명(owner) 의 줄만, 그 사이트(연결)의 줄만.
 *   남기는 것  다른 손님 · 다른 사이트 · 사이트에 묶이지 않은 줄(본인확인 정보 · 주소 · 전화 · API 키 …)
 * 서버 브라우저 끊기(lib/agent/connections-service.ts) · 저장한 로그인 지우기(vault-login/service.ts) · 금고(vault-sealed/vault.ts removeSite) ·
 * MCP 연결 끊기(lib/connect/service.ts — 그 서비스 주소가 연결 목록의 사이트이면)가 모두 이 함수를 지난다.
 */
export const SITE_LOGIN_KINDS: ReadonlySet<SealedKind> = new Set<SealedKind>(["login", "totp", "session"]);
export const isSiteLogin = (kind: SealedKind) => SITE_LOGIN_KINDS.has(kind);

/** 어느 줄이 지울 대상인가 — 한 사이트(주소 그대로) 또는 연결 목록의 한 연결(그 연결의 모든 사이트) */
export type WipeTarget = { site: string } | { connectionId: string };
export function wipeMatches(target: WipeTarget, row: Pick<SealedRow, "site" | "kind">): boolean {
  if (!isSiteLogin(row.kind)) return false;
  if ("site" in target) { const host = scopeHost(target.site); return Boolean(host) && row.site === host; }
  return connectionForSite(row.site)?.id === target.connectionId;
}

/** 그 손님(owner) 의 대상 줄을 실제로 지운다. 지운 줄마다 onGone(기록 한 줄 — 실패해도 지우기는 막지 않는다). 지운 수 */
export async function wipeSiteLogins(store: Pick<SealedStore, "list" | "remove">, owner: string, target: WipeTarget, rows?: readonly SealedRow[], onGone?: (row: SealedRow) => Promise<unknown>): Promise<number> {
  if (!owner) return 0;
  let removed = 0;
  for (const row of rows ?? await store.list(owner)) {
    if (!wipeMatches(target, row)) continue;
    const gone = await store.remove(owner, row.id);
    removed += gone;
    if (gone > 0 && onGone) await onGone(row).catch(() => undefined);
  }
  return removed;
}
