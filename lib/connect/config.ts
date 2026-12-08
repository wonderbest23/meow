import { fromBase64, keyRingFrom, type KeyRing } from "../agent/vault-sealed/crypto";

/*
 * MCP 연결(PR-A2) 설정 — 저장소 밖 설계 13 의 3-5 · 3-9 · 3-10. 환경값 이름만 여기 있고 값은 어디에도 적지 않는다.
 *   MCP_CONNECT_ENABLED  "1" 일 때만 연다(운영 켜짐 2026-12-08). 문은 모두에게 열기(lib/connect/server.ts 가 seesOperatorFeaturesByEmail 을 넘긴다 — 로그인한 모든 계정)
 *   MCP_CUSTOM_URL       "operator" 이면 운영자가 목록 밖 MCP 주소를 직접 넣을 수 있다(주소 규칙은 그대로)
 *   CONNECT_VAULT_KEY    워커 비밀값 — 연결 열쇠(OAuth 토큰)를 잠그는 32바이트 열쇠. 사장님이 `openssl rand -base64 32` 로 만든 44글자 base64 한 줄을 넣었다.
 *                        바꿀 때를 위해 "v2:<base64>,v1:<base64>"(앞이 지금 열쇠) 모양도 읽는다. 없거나 길이가 32바이트가 아니면 null → 기능이 꺼진 채로 있다
 *   CONNECT_CALLBACK_URL OAuth 가 돌아오는 주소(기본 https://oneulstart.com/api/connect/callback). https 가 아니면 기본값
 * 규칙 시험: scripts/connect-mcp.test.ts
 */
export const MCP_CONNECT_ENV = "MCP_CONNECT_ENABLED";
export const MCP_CUSTOM_URL_ENV = "MCP_CUSTOM_URL";
export const CONNECT_VAULT_KEY_ENV = "CONNECT_VAULT_KEY";
export const CONNECT_CALLBACK_ENV = "CONNECT_CALLBACK_URL";
export const DEFAULT_CALLBACK_URL = "https://oneulstart.com/api/connect/callback";
/** 허락 화면을 다녀오는 동안 쓰는 봉인 쪽지(쿠키) — 10분 */
export const CONNECT_PENDING_COOKIE = "oneul_connect_pending";
export const CONNECT_PENDING_TTL_MS = 10 * 60 * 1000;

type Env = Record<string, string | undefined>;
const envOf = (env?: Env): Env => env ?? process.env;

export const mcpConnectEnabled = (env?: Env): boolean => envOf(env)[MCP_CONNECT_ENV]?.trim() === "1";
export const mcpCustomUrlAllowed = (env?: Env): boolean => envOf(env)[MCP_CUSTOM_URL_ENV]?.trim() === "operator";

export function connectCallbackUrl(env?: Env): string {
  const raw = envOf(env)[CONNECT_CALLBACK_ENV]?.trim();
  if (!raw) return DEFAULT_CALLBACK_URL;
  try { const url = new URL(raw); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash ? url.toString() : DEFAULT_CALLBACK_URL; } catch { return DEFAULT_CALLBACK_URL; }
}

const BASE64_32 = /^[A-Za-z0-9+/]{43}=$/;
/**
 * CONNECT_VAULT_KEY → 열쇠 꾸러미. 값은 오류 · 로그에 넣지 않는다.
 *   "<44글자 base64>"(openssl rand -base64 32)  → 열쇠 하나(판 v1)
 *   "v2:<base64>,v1:<base64>"                   → 앞이 지금 열쇠, 뒤는 예전 열쇠(열기만)
 * 그 밖(없음 · 32바이트가 아님 · 모양이 틀림)은 null — 기능이 꺼진 채로 있다(던지지 않는다)
 */
export async function connectKeyRing(raw: string | undefined | null): Promise<KeyRing | null> {
  const text = (raw ?? "").trim();
  if (!text) return null;
  try {
    if (!text.includes(":")) {
      if (!BASE64_32.test(text) || fromBase64(text).length !== 32) return null;
      return await keyRingFrom(`v1:${text}`);
    }
    return await keyRingFrom(text);
  } catch { return null; }
}
export const connectKeyRingFromEnv = (env?: Env) => connectKeyRing(envOf(env)[CONNECT_VAULT_KEY_ENV]);
