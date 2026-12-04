import { isEditorPreviewAccount } from "../landing/editor-preview";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { KeyRing } from "../agent/vault-sealed/crypto";
import { CONNECT_PENDING_COOKIE, CONNECT_PENDING_TTL_MS, connectKeyRingFromEnv } from "./config";
import type { ConnectDeps } from "./service";
import { MemoryConnectStore, SupabaseConnectStore, type ConnectStore } from "./store";

/*
 * /api/connect/* 가 같이 쓰는 서버 쪽 연결 — 운영은 DB(서비스 역할). 합성 미리보기(이 Mac · DB 없음)에서만 서버 메모리(금고 저장소와 같은 방식 — lib/agent/remote/server.ts).
 * 그 밖에 DB 가 없으면 저장소 없음 = 기능 꺼짐. 열쇠는 어디서나 환경값에서만 읽는다(가짜 열쇠를 코드가 만들지 않는다).
 * 연결 열쇠는 워커 비밀값 CONNECT_VAULT_KEY 에서 한 번 읽어 둔다(값을 기록하지 않는다).
 */
let ringCache: { raw: string | undefined; ring: Promise<KeyRing | null> } | null = null;
function keyRing(): Promise<KeyRing | null> {
  const raw = process.env.CONNECT_VAULT_KEY;
  if (!ringCache || ringCache.raw !== raw) ringCache = { raw, ring: connectKeyRingFromEnv() };
  return ringCache.ring;
}
const memory = globalThis as typeof globalThis & { __connectPreview?: MemoryConnectStore };
function store(): ConnectStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseConnectStore(supabase);
  if (serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled()) return (memory.__connectPreview ??= new MemoryConnectStore());
  return null;
}

export const connectDeps: ConnectDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  fetch: (input, init) => fetch(input, init),
  isOperator: (email) => isEditorPreviewAccount(email),
  store,
  keyRing,
};

export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
/** 진행 쪽지 쿠키 — 돌아오는 길(/api/connect/callback)에만 · 10분 · 자바스크립트로 못 읽음 · 바깥 사이트에서 돌아오는 첫 이동(GET)에 붙도록 Lax */
export const pendingCookie = (value: string) => ({ name: CONNECT_PENDING_COOKIE, value, httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/connect/callback", maxAge: Math.floor(CONNECT_PENDING_TTL_MS / 1000) });
export const clearPendingCookie = () => ({ name: CONNECT_PENDING_COOKIE, value: "", httpOnly: true, secure: true, sameSite: "lax" as const, path: "/api/connect/callback", maxAge: 0 });
