import type { KeyRing } from "../agent/vault-sealed/crypto";
import type { AgentIdentity, AgentResult } from "../agent/remote/service";
import { openKeyFields, sealSecret, type ConnectionRecord, type ConnectStore, type OAuthPublic } from "../connect/store";
import { signLinkEnabled } from "../sign-link/config";
import { checkFields, entryReady, entryWhy, findIntegration, INTEGRATIONS, type IntegrationEntry, type IntegrationField, type IntegrationPrep } from "./catalog";
import { integrationsConnectEnabled, integrationsSendEnabled } from "./config";
import type { SignPort } from "./esign/port";
import { IntegrationError, type SmsPort } from "./sms/port";
import { aligoRelayConfig } from "./sms/aligo";

/*
 * 바깥 연동 열쇠 — 연결 · 끊기 · 상태 읽기(설계 6-1 · 6-7). 보내기는 text.ts · sign.ts.
 * 문: 스위치 INTEGRATIONS_CONNECT_ENABLED=1 · 저장소 · 연결 열쇠(CONNECT_VAULT_KEY) — 하나라도 없으면 404, 로그인이 없으면 401. 로그인한 모든 계정(운영자 문 없음).
 * 연결 순서: 칸 검사(표의 모양) → '열쇠 보냄' 기록(실패하면 업체에 보내지 않는다 — 앱 연결 token_sent 와 같은 규칙) → 업체의 돈 안 드는 확인 호출
 *            → 봉인(연결 번호 · 계정 · 업체 · 종류에 묶인 봉투) → 저장 → '연결됨' 기록.
 * 열쇠는 어떤 답에도 없다 — 끝 몇 자리 힌트도 없다. 상태는 업체에서 읽은 공개 값(잔액 · 활성 발신번호 · 채널 이름)뿐.
 * 기록(connection_events)은 시각 · 업체 · 행동 · 결과만(번호 · 글 · 열쇠 없음). 규칙 시험: scripts/integrations-connect.test.ts
 */
type Env = Record<string, string | undefined>;
export type IntegrationDeps = {
  env?: Env;
  store(): ConnectStore | null;
  keyRing(): Promise<KeyRing | null>;
  sms(id: string): SmsPort | null;
  sign(id: string): SignPort | null;
  now?: () => Date;
  newId?: () => string;
};
type Ready = { identity: AgentIdentity; store: ConnectStore; ring: KeyRing };
type Fail = { status: number; body: { error: { code: string; message: string } } };
const failWith = (status: number, code: string, message: string): Fail => ({ status, body: { error: { code, message } } });
export const INTEGRATION_NOT_FOUND = () => failWith(404, "NOT_FOUND", "찾는 화면이 없어요.");
const isFail = (value: Ready | Fail): value is Fail => "status" in value;
const nowOf = (deps: IntegrationDeps) => (deps.now ?? (() => new Date()))();

export async function integrationGate(identity: AgentIdentity | null, deps: IntegrationDeps): Promise<Ready | Fail> {
  if (!integrationsConnectEnabled(deps.env)) return INTEGRATION_NOT_FOUND();
  if (!identity) return failWith(401, "UNAUTHORIZED", "로그인해 주세요.");
  const store = deps.store();
  const ring = store ? await deps.keyRing().catch(() => null) : null;
  if (!store || !ring) return INTEGRATION_NOT_FOUND();
  return { identity, store, ring };
}

/* ── 화면에 가는 모양(열쇠 · 열쇠 힌트 없음) ── */
export type IntegrationConnectionView = { id: string; connectedAt: string; checked: boolean; balance: number | null; senders: string[]; channels: string[] };
/** 먼저 준비할 것 한 줄 — copy 는 [복사] 단추로 보일 값(발송 서버 IP, 환경값에서) */
export type IntegrationPrepView = Omit<IntegrationPrep, "copy"> & { copy?: string };
export type IntegrationView = {
  id: string; name: string; group: IntegrationEntry["group"]; summary: string; ready: boolean; why: string | null;
  prepare: IntegrationPrepView[]; signupUrl: string; fields: IntegrationField[]; connection: IntegrationConnectionView | null;
};

async function connectionView(record: ConnectionRecord, ready: Ready, deps: IntegrationDeps): Promise<IntegrationConnectionView> {
  const base = { id: record.id, connectedAt: record.createdAt, checked: false, balance: null, senders: [] as string[], channels: [] as string[] };
  const sms = deps.sms(record.provider);
  if (!sms) return { ...base, checked: true };
  try {
    const secret = await ready.store.readSecret(record.ownerHash, record.id);
    if (!secret) return base;
    const status = await sms.status(await openKeyFields(ready.ring, record, secret));
    return { ...base, checked: true, balance: status.balance, senders: status.senders, channels: status.channels.map((row) => row.name || "카카오 채널") };
  } catch { return base; }
}

export async function listIntegrations(identity: AgentIdentity | null, deps: IntegrationDeps): Promise<AgentResult<{ items: IntegrationView[]; send: boolean; signLink: boolean }>> {
  const ready = await integrationGate(identity, deps);
  if (isFail(ready)) return ready;
  const rows = await ready.store.list(ready.identity.ownerHash, "api_key");
  // 숨긴 업체(catalog hidden)는 이미 연결한 계정에만 보인다
  const shown = INTEGRATIONS.filter((entry) => !entry.hidden || rows.some((row) => row.provider === entry.id));
  const relayIp = aligoRelayConfig(deps.env)?.ip ?? "";
  const items = await Promise.all(shown.map(async (entry): Promise<IntegrationView> => {
    const record = rows.find((row) => row.provider === entry.id) ?? null;
    return {
      id: entry.id, name: entry.name, group: entry.group, summary: entry.summary, ready: entryReady(entry, deps.env), why: entryWhy(entry, deps.env),
      prepare: entry.prepare.map(({ copy, ...step }) => (copy === "relayIp" && relayIp ? { ...step, copy: relayIp } : step)), signupUrl: entry.signupUrl, fields: entry.fields.map((field) => ({ ...field })),
      connection: record ? await connectionView(record, ready, deps) : null,
    };
  }));
  return { status: 200, body: { items, send: integrationsSendEnabled(deps.env), signLink: signLinkEnabled(deps.env) } };
}

const NO_OAUTH = {} as OAuthPublic;
export async function connectIntegration(identity: AgentIdentity | null, body: unknown, deps: IntegrationDeps): Promise<AgentResult<{ ok: true; item: IntegrationView }>> {
  const ready = await integrationGate(identity, deps);
  if (isFail(ready)) return ready;
  const input = body && typeof body === "object" ? body as { provider?: unknown; fields?: unknown } : {};
  const entry = findIntegration(input.provider);
  if (!entry) return INTEGRATION_NOT_FOUND();
  if (!entryReady(entry, deps.env)) return failWith(409, "INTEGRATION_NOT_READY", entryWhy(entry, deps.env) ?? "아직 연결할 수 없어요.");
  const checked = checkFields(entry, input.fields);
  if (!checked.ok) return failWith(400, "INTEGRATION_FIELDS", checked.why);
  const ownerHash = ready.identity.ownerHash;
  if ((await ready.store.list(ownerHash, "api_key")).some((row) => row.provider === entry.id)) return failWith(409, "INTEGRATION_EXISTS", "이미 연결했어요. 끊고 다시 넣어 주세요.");
  const port = deps.sms(entry.id) ?? deps.sign(entry.id);
  if (!port) return failWith(409, "INTEGRATION_NOT_READY", "아직 연결할 수 없어요.");
  const id = (deps.newId ?? (() => crypto.randomUUID()))();
  // 열쇠를 업체에 보내기 전에 기록 — 적지 못하면 보내지 않는다
  try { await ready.store.log({ ownerHash, connectionId: null, provider: entry.id, action: "token_sent", tool: "check", result: "pending" }); }
  catch { return failWith(503, "INTEGRATION_LOG", "기록을 남기지 못해 확인하지 않았어요. 잠시 뒤 다시 해 주세요."); }
  try { await port.check(checked.fields); }
  catch (error) {
    await ready.store.log({ ownerHash, connectionId: null, provider: entry.id, action: "connect", result: "error" }).catch(() => undefined);
    if (error instanceof IntegrationError) return failWith(error.code === "bad_key" ? 400 : 502, `INTEGRATION_${error.code.toUpperCase()}`, error.message);
    return failWith(502, "INTEGRATION_VENDOR_DOWN", "업체에 닿지 못했어요. 잠시 뒤 다시 해 주세요.");
  }
  const base = { id, ownerHash, provider: entry.id, kind: "api_key" as const };
  const secret = await sealSecret(ready.ring, base, { fields: checked.fields }, null);
  const record: ConnectionRecord = { ...base, label: entry.name, serverUrl: "", status: "active", scopes: [], toolsPinned: [], toolsHash: "", oauth: NO_OAUTH, createdAt: nowOf(deps).toISOString(), lastUsedAt: null };
  await ready.store.insert(record, secret);
  await ready.store.log({ ownerHash, connectionId: id, provider: entry.id, action: "connect", result: "ok" }).catch(() => undefined);
  const listed = await listIntegrations(identity, deps);
  const item = "items" in listed.body ? listed.body.items.find((row) => row.id === entry.id) : undefined;
  return item ? { status: 200, body: { ok: true, item } } : failWith(500, "INTEGRATION_FAILED", "연결을 확인하지 못했어요.");
}

/** 끊기 — 기록(실패해도 진행) → 비밀 · 연결 줄 삭제. 업체 열쇠 자체는 손님이 업체에서 지운다(우리에게 철회 길이 없다) */
export async function disconnectIntegration(identity: AgentIdentity | null, id: unknown, deps: IntegrationDeps): Promise<AgentResult<{ ok: true; removed: number }>> {
  const ready = await integrationGate(identity, deps);
  if (isFail(ready)) return ready;
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return INTEGRATION_NOT_FOUND();
  const record = await ready.store.get(ready.identity.ownerHash, id);
  if (!record || record.kind !== "api_key") return INTEGRATION_NOT_FOUND();
  await ready.store.log({ ownerHash: record.ownerHash, connectionId: id, provider: record.provider, action: "disconnect", result: "ok" }).catch(() => undefined);
  return { status: 200, body: { ok: true, removed: await ready.store.remove(record.ownerHash, id) } };
}

/** 보내는 길(text.ts · sign.ts)이 쓰는 열쇠 — 이 계정 · 이 업체 연결이 없으면 null. 값은 부른 함수 안에서만 쓴다 */
export async function openIntegrationKeys(store: ConnectStore, ring: KeyRing, ownerHash: string, provider: string): Promise<{ record: ConnectionRecord; keys: Record<string, string> } | null> {
  const record = (await store.list(ownerHash, "api_key")).find((row) => row.provider === provider);
  if (!record) return null;
  const secret = await store.readSecret(ownerHash, record.id);
  if (!secret) return null;
  return { record, keys: await openKeyFields(ring, record, secret) };
}
