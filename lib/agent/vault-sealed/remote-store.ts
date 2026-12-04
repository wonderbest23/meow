import type { SealedKind, SealedRow, SealedStore } from "./store";

/*
 * 작업 서버가 쓰는 금고 저장소 — 오늘창업 서버의 /api/agent/vault/items 를 거쳐 운영 DB(agent_sealed_items)에 둔다.
 * 작업 서버는 DB 열쇠를 갖지 않는다. 이 길로 오가는 것은 암호문뿐이다(잠그고 여는 열쇠 AGENT_VAULT_KEY 는 작업 서버에만 있다).
 * 잠금은 서버끼리 나눠 갖는 열쇠(머리글 x-agent-key). 오류 글에는 응답 본문 · 줄 내용을 넣지 않는다.
 * 약속(lib/agent/vault-api.ts 와 같은 모양 — scripts/agent-vault-api.test.ts 가 둘을 맞물려 돌린다):
 *   GET    ?owner=          → { items: [{ id, site, kind, label, createdAt, lastUsedAt }] }   겉모습만(암호문 없음)
 *   GET    ?owner=&id=      → { item: 암호문 줄 } · 없으면 404
 *   PUT    { item: 암호문 줄 } · { touch: { owner, id } }
 *   DELETE ?owner=&id=  ·  ?owner=&all=1   → { removed }
 */
export type VaultWireItem = { id: string; owner: string; site: string; kind: SealedKind; label: string; keyVersion: string; wrappedKey: string; wrapNonce: string; ciphertext: string; nonce: string; createdAt: string; lastUsedAt: string | null };
export type VaultWireMeta = Pick<VaultWireItem, "id" | "site" | "kind" | "label" | "createdAt" | "lastUsedAt">;

const fail = (what: string) => new Error(`금고 저장소: ${what}에 실패했어요`);
/** 금고 API 가 403(접근 꺼짐 · 기한 지남)을 줄 때 */
export const VAULT_ACCESS_CLOSED = "금고 접근이 꺼져 있어요. 계속하려면 오늘창업을 열어 접근을 켜 주세요.";

export class RemoteSealedStore implements SealedStore {
  private readonly base: string;
  constructor(private readonly opts: { url: string; key: string; fetch?: typeof fetch; timeoutMs?: number }) { this.base = `${opts.url.replace(/\/+$/, "")}/items`; }

  private async call(method: "GET" | "PUT" | "DELETE", query: Record<string, string>, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
    const search = new URLSearchParams(query).toString();
    const res = await (this.opts.fetch ?? fetch)(`${this.base}${search ? `?${search}` : ""}`, {
      method, headers: { "x-agent-key": this.opts.key, accept: "application/json", ...(body === undefined ? {} : { "content-type": "application/json" }) },
      body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
    });
    if (res.status >= 300 && res.status < 400) throw new Error("vault api redirected");
    const parsed: unknown = await res.json().catch(() => ({}));
    return { status: res.status, json: parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed as Record<string, unknown> : {} };
  }

  async put(row: SealedRow) {
    const { customerId, ...rest } = row;
    const res = await this.call("PUT", {}, { item: { ...rest, owner: customerId } satisfies VaultWireItem }).catch(() => null);
    if (res?.status === 403) throw new Error(VAULT_ACCESS_CLOSED);
    if (res?.status !== 200) throw fail("넣기");
  }
  async get(customerId: string, id: string) {
    const res = await this.call("GET", { owner: customerId, id }).catch(() => null);
    if (res?.status === 404) return null;
    // 서버 금고 접근이 꺼졌거나 기한이 지났다(lib/agent/vault-access.ts) — 손님이 할 일을 알 수 있게
    if (res?.status === 403) throw new Error(VAULT_ACCESS_CLOSED);
    const item = res?.status === 200 ? res.json.item as VaultWireItem | undefined : undefined;
    if (!item || item.owner !== customerId || item.id !== id) throw fail("읽기");
    const { owner, ...rest } = item;
    return { ...rest, customerId: owner };
  }
  /** 겉모습만 온다 — 암호문 칸은 비어 있다(내용이 필요하면 get) */
  async list(customerId: string) {
    const res = await this.call("GET", { owner: customerId }).catch(() => null);
    if (res?.status !== 200 || !Array.isArray(res.json.items)) throw fail("읽기");
    return (res.json.items as VaultWireMeta[]).map((item): SealedRow => ({ id: String(item.id), customerId, site: String(item.site), kind: item.kind, label: String(item.label ?? ""), createdAt: String(item.createdAt), lastUsedAt: item.lastUsedAt ?? null, keyVersion: "", wrappedKey: "", wrapNonce: "", ciphertext: "", nonce: "" }));
  }
  async touch(customerId: string, id: string, _at?: string) {
    // 쓴 때는 오늘창업 서버의 시계로 적는다(_at 은 보내지 않는다)
    const res = await this.call("PUT", {}, { touch: { owner: customerId, id } }).catch(() => null);
    if (res?.status !== 200) throw fail("쓴 때 적기");
  }
  async remove(customerId: string, id: string) {
    const res = await this.call("DELETE", { owner: customerId, id }).catch(() => null);
    if (res?.status !== 200) throw fail("지우기");
    return Number(res.json.removed ?? 0);
  }
  async removeAll(customerId: string) {
    const res = await this.call("DELETE", { owner: customerId, all: "1" }).catch(() => null);
    if (res?.status !== 200) throw fail("지우기");
    return Number(res.json.removed ?? 0);
  }
}

/**
 * 환경값 AGENT_VAULT_API_URL 이 쓸 만한가 — https 만. 검증 전용 스위치가 켜졌을 때만 http(이 Mac 의 가짜 금고 API)도 받는다.
 * 쓸 만하면 끝의 / 를 뗀 주소, 아니면 null.
 */
export function vaultApiUrl(raw: string | undefined, verify: boolean): string | null {
  if (!raw) return null;
  let url: URL;
  try { url = new URL(raw.trim()); } catch { return null; }
  if (url.username || url.password || url.search || url.hash) return null;
  if (url.protocol !== "https:" && !(url.protocol === "http:" && verify)) return null;
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}
