import { keepDaysFor } from "./connections";
import { IDENTITY_SITE } from "./identity";
import { AGENT_RUNNER_KEY_ENV } from "./remote/config";
import { ownerAlias, runnerKeyMatches, usableRunnerKey } from "./remote/token";
import { loginSaveAllowed } from "./run/site-policy";
import type { VaultWireItem, VaultWireMeta } from "./vault-sealed/remote-store";
import { ADDRESS_SITE, PHONE_SITE, vaultLoginEnabled } from "./vault-login/items";
import type { SealedKind, SealedRow, SealedStore } from "./vault-sealed/store";
import type { AccessVerdict } from "./vault-access";

/*
 * 금고 API(서버끼리) — 작업 서버가 로그인 상태의 암호문 한 줄을 읽고 · 쓰고 · 지우는 길. /api/agent/vault/items 가 부르는 한 곳.
 * next 전용 기능을 쓰지 않아 시험(scripts/agent-vault-api.test.ts)이 메모리 저장소로 전부 돈다.
 * 규칙:
 *   잠금       머리글 x-agent-key 가 AGENT_RUNNER_KEY 와 같아야 한다(없거나 틀리면 401). 열쇠 · 저장소가 없으면 503
 *   암호문만   이 서버에는 금고 열쇠(AGENT_VAULT_KEY)가 없다 — 받는 칸은 정해진 암호문 칸(base64)뿐이고, 다른 칸은 버린다
 *   종류       로그인 상태(session)와 본인확인 정보(identity — 자리 이름이 IDENTITY_SITE 인 한 줄, lib/agent/identity.ts)만 받는다.
 *              아이디 · 비밀번호(login)는 받지 않는다 — 비밀번호 원문은 암호문으로도 두지 않는다.
 *              단 금고형 로그인 스위치(AGENT_VAULT_LOGIN_ENABLED="1" — lib/agent/vault-login/items.ts)가 켜지면 login · totp · app_password · api_key · address · phone 도 받는다
 *              (손님이 로그인 카드에 직접 넣고 [로그인]을 누른 값 — 작업 서버가 잠근 암호문만). 주소 · 전화는 정해진 자리에만
 *   사이트     로그인 상태를 받지 않는 사이트(정부 — site-policy.ts)의 줄은 거절한다
 *   남의 것    모든 읽기 · 쓰기 · 지우기는 owner(가명)로 좁힌다 — 남의 줄 번호를 대도 없는 줄(404)이다
 *   크기       요청 본문 256KB 까지(쿠키 묶음이 클 수 있다). 넘으면 413
 *   보관 기간  읽을 때, 마지막으로 쓴 지(없으면 만든 지) 보관 기간(서비스별 — 기본 30일)이 지난 줄은 실제로 지운다
 * 응답 · 오류 글에 줄 내용을 싣지 않는다. 목록에는 사이트 · 종류 · 이름 · 만든 때 · 마지막으로 쓴 때만.
 */
export const VAULT_BODY_MAX_BYTES = 256 * 1024;
const DAY_MS = 86_400_000;
const OWNER = /^[A-Za-z0-9_-]{32}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SITE = /^[a-z0-9.-]{1,100}(:\d{2,5})?$/;
const B64 = /^[A-Za-z0-9+/]+={0,2}$/;
/** v… 서버 금고 열쇠 판 · p<key_id> 휴대폰 금고(항목 열쇠를 빌린 열쇠에서 뽑으므로 감싼 열쇠 칸이 비어 있다) */
const KEY_VERSION = /^(v[0-9]{1,6}|p[0-9a-f]{16})$/;

/** access: 서버 금고 접근 허락(lib/agent/vault-access.ts — 스위치가 켜졌을 때만 있다). 서버 열쇠 줄(v…)을 내주거나 받기 전에 묻는다 */
export type VaultApiDeps = { env?: Record<string, string | undefined>; store: SealedStore | null; now?: () => Date; access?: (owner: string, now: number) => Promise<AccessVerdict> };
export type VaultApiRequest = { method: string; key: string | null; query: URLSearchParams; body?: unknown; tooLarge?: boolean };
export type VaultApiReply = { status: number; body: Record<string, unknown> };

const reply = (status: number, body: Record<string, unknown>): VaultApiReply => ({ status, body });
const b64 = (value: unknown, max: number): value is string => typeof value === "string" && value.length > 0 && value.length <= max && B64.test(value);
const meta = (row: SealedRow): VaultWireMeta => ({ id: row.id, site: row.site, kind: row.kind, label: row.label, createdAt: row.createdAt, lastUsedAt: row.lastUsedAt });
const wire = (row: SealedRow): VaultWireItem => ({ ...meta(row), owner: row.customerId, keyVersion: row.keyVersion, wrappedKey: row.wrappedKey, wrapNonce: row.wrapNonce, ciphertext: row.ciphertext, nonce: row.nonce });

/** 보관 기간이 지났는가 — 마지막으로 쓴 때(없으면 만든 때)부터 센다 */
export function vaultRowExpired(row: Pick<SealedRow, "site" | "createdAt" | "lastUsedAt">, now: Date): boolean {
  const at = Date.parse(row.lastUsedAt ?? row.createdAt);
  return !Number.isFinite(at) || now.getTime() - at > keepDaysFor(row.site) * DAY_MS;
}

/** 이 손님의 줄 — 보관 기간이 지난 것은 지우고 남은 것만 */
export async function liveVaultRows(store: SealedStore, owner: string, now: Date): Promise<SealedRow[]> {
  const kept: SealedRow[] = [];
  for (const row of await store.list(owner)) {
    if (vaultRowExpired(row, now)) await store.remove(owner, row.id);
    else kept.push(row);
  }
  return kept;
}

/** 금고형 로그인 종류(스위치가 켜졌을 때만) — 주소 · 전화는 정해진 자리, 나머지는 본인확인 · 주소 · 전화 자리가 아닌 곳 */
function loginKind(kind: unknown, site: string, env: Record<string, string | undefined>): SealedKind | null {
  if (!vaultLoginEnabled(env)) return null;
  if (kind === "address") return site === ADDRESS_SITE ? "address" : null;
  if (kind === "phone") return site === PHONE_SITE ? "phone" : null;
  if (site === IDENTITY_SITE || site === ADDRESS_SITE || site === PHONE_SITE) return null;
  return kind === "login" || kind === "totp" || kind === "app_password" || kind === "api_key" ? kind : null;
}

/** 받은 줄에서 아는 칸만 고른다 — 모양이 틀리면 까닭(코드) */
function cleanItem(raw: unknown, now: Date, env: Record<string, string | undefined> = process.env): SealedRow | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "bad_item";
  const item = raw as Record<string, unknown>;
  if (typeof item.id !== "string" || !UUID.test(item.id) || typeof item.owner !== "string" || !OWNER.test(item.owner)) return "bad_item";
  if (typeof item.site !== "string" || !SITE.test(item.site)) return "bad_item";
  // 본인확인 정보는 정해진 자리에만, 그 자리에는 본인확인 정보만 — 로그인 상태가 그 자리를 쓰거나 본인확인 정보가 사이트 자리를 쓰지 못한다
  const kind = item.kind === "identity" && item.site === IDENTITY_SITE ? "identity" : item.kind === "session" && item.site !== IDENTITY_SITE ? "session" : loginKind(item.kind, item.site, env);
  if (!kind) return "kind_not_allowed";
  if ((kind === "session" || kind === "login" || kind === "totp") && !loginSaveAllowed(item.site)) return "site_not_saved";
  if (typeof item.keyVersion !== "string" || !KEY_VERSION.test(item.keyVersion)) return "bad_item";
  const phone = item.keyVersion.startsWith("p");
  const wrapOk = phone ? item.wrappedKey === "" && item.wrapNonce === "" : b64(item.wrappedKey, 200) && b64(item.wrapNonce, 40);
  if (!wrapOk || !b64(item.nonce, 40) || !b64(item.ciphertext, VAULT_BODY_MAX_BYTES * 2)) return "bad_item";
  const label = typeof item.label === "string" ? item.label.replace(/[\u0000-\u001f]/g, "").slice(0, 80) : "";
  // 만든 때는 이 서버의 시계로 적는다(작업 서버가 보낸 시각을 믿지 않는다)
  return { id: item.id, customerId: item.owner, site: item.site, kind, label, keyVersion: item.keyVersion, wrappedKey: String(item.wrappedKey), wrapNonce: String(item.wrapNonce), ciphertext: item.ciphertext, nonce: item.nonce, createdAt: now.toISOString(), lastUsedAt: null };
}

/** 서버 금고 접근 — 허락이 없으면 403 { error: delegation_off | grant_required } */
async function accessDenied(deps: VaultApiDeps, owner: string, keyVersion: string, now: Date): Promise<VaultApiReply | null> {
  if (!deps.access || !keyVersion.startsWith("v")) return null;
  const verdict = await deps.access(owner, now.getTime());
  return verdict === "open" ? null : reply(403, { error: verdict });
}

export async function vaultApi(request: VaultApiRequest, deps: VaultApiDeps): Promise<VaultApiReply> {
  const key = (deps.env ?? process.env)[AGENT_RUNNER_KEY_ENV]?.trim();
  if (!usableRunnerKey(key)) return reply(503, { error: "not_ready" });
  if (!runnerKeyMatches(key, request.key)) return reply(401, { error: "unauthorized" });
  if (!deps.store) return reply(503, { error: "not_ready" });
  if (request.tooLarge) return reply(413, { error: "too_large" });
  const store = deps.store, now = deps.now?.() ?? new Date();
  try {
    if (request.method === "GET" || request.method === "DELETE") {
      const owner = request.query.get("owner") ?? "", id = request.query.get("id");
      if (!OWNER.test(owner) || (id !== null && !UUID.test(id))) return reply(400, { error: "bad_request" });
      if (request.method === "DELETE") {
        if (id) return reply(200, { removed: await store.remove(owner, id) });
        return request.query.get("all") === "1" ? reply(200, { removed: await store.removeAll(owner) }) : reply(400, { error: "bad_request" });
      }
      const rows = await liveVaultRows(store, owner, now);
      if (!id) return reply(200, { items: rows.map(meta) });
      // 목록에는 암호문이 없을 수 있다(저장소에 따라) — 한 줄은 번호로 다시 읽는다
      const row = rows.some((item) => item.id === id) ? await store.get(owner, id) : null;
      if (!row) return reply(404, { error: "not_found" });
      // 서버 금고 줄은 허락이 살아 있을 때만 내준다(꺼짐 · 기한 지남이면 403 — 휴대폰 금고 줄 p… 은 휴대폰 허락이 따로 지킨다)
      const denied = await accessDenied(deps, owner, row.keyVersion, now);
      return denied ?? reply(200, { item: wire(row) });
    }
    if (request.method === "PUT") {
      const body = request.body && typeof request.body === "object" && !Array.isArray(request.body) ? request.body as Record<string, unknown> : {};
      if (body.touch && typeof body.touch === "object") {
        const touch = body.touch as Record<string, unknown>;
        if (typeof touch.owner !== "string" || !OWNER.test(touch.owner) || typeof touch.id !== "string" || !UUID.test(touch.id)) return reply(400, { error: "bad_request" });
        await store.touch(touch.owner, touch.id, now.toISOString());
        return reply(200, { ok: true });
      }
      const row = cleanItem(body.item, now, deps.env ?? process.env);
      if (typeof row === "string") return reply(400, { error: row });
      // 꺼짐 · 허락 없음이면 새 서버 금고 줄을 받지 않는다(R9 · R10)
      const denied = await accessDenied(deps, row.customerId, row.keyVersion, now);
      if (denied) return denied;
      await store.put(row);
      return reply(200, { ok: true });
    }
    return reply(405, { error: "method_not_allowed" });
  } catch {
    // 저장소 오류 글에는 줄 내용이 섞일 수 있다 — 내보내지 않는다
    return reply(502, { error: "store_unavailable" });
  }
}

/** 회원 탈퇴 — 이 계정의 금고 줄을 모두 지운다. 가명은 작업 서버 열쇠로 만든다(열쇠가 없으면 금고에 든 것도 없다). 지운 줄 수 */
export async function removeAgentVaultFor(userId: string, store: SealedStore, env: Record<string, string | undefined> = process.env): Promise<number> {
  const key = env[AGENT_RUNNER_KEY_ENV]?.trim();
  if (!usableRunnerKey(key)) return 0;
  return store.removeAll(await ownerAlias(key, userId));
}
