import { agentBlocked, agentCallRunner, agentFail, agentGate, type AgentDeps, type AgentIdentity, type AgentResult } from "../remote/service";
import { wipeSiteLogins } from "../site-login-wipe";
import { liveVaultRows } from "../vault-api";
import type { SealedKind } from "../vault-sealed/store";
import { cleanVaultItem, VAULT_ITEM_KINDS, vaultLoginEnabled } from "./items";
import { scopeHost } from "./scope";
import { TRANSIT_PUBLIC_ENV, usableTransitPublic } from "./transit";

/*
 * 금고형 로그인 — /api/agent/vault-login 이 부르는 한 곳(오늘창업 서버). next 전용 기능을 쓰지 않아 시험이 가짜 작업 서버로 전부 돈다.
 * 규칙(scripts/agent-vault-login.test.ts):
 *   문 걸기   서버 브라우저와 같다(설정 없음 503 · 로그인 안 함 401 · 운영자 아님 403) + 스위치 AGENT_VAULT_LOGIN_ENABLED="1" + 공개키 AGENT_VAULT_TRANSIT_PUBLIC_KEY. 하나라도 없으면 403 '아직 준비 중'
 *   받는 것   items.ts cleanVaultItem 모양만 — 비밀 칸은 손님 브라우저가 잠근 상자(이 서버는 열 수 없다). 받은 상자를 그대로 작업 서버의 POST /vault/item 으로 넘긴다
 *   남기지 않음 이 서버의 DB · 로그 · 응답 · 대화 AI 어디에도 값을 두지 않는다. 손님에게 돌려주는 것은 겉모습(자리 · 종류 · 이름)뿐
 *   보기     GET — 맡을 수 있는가 · 공개키 · 맡긴 항목의 겉모습(금고 저장소의 암호문 줄에서 — 값 없음)
 *   끊기     DELETE {site} — 그 사이트의 로그인 · 2단계 키 · 로그인 상태 줄을 실제로 지운다(참고 앱 [연결 끊기] = 금고에서 영구 삭제) · {id} — 주소 · 전화 · 앱 비밀번호 · API 키 한 줄
 */
export type VaultLoginMeta = { id: string; site: string; kind: SealedKind; label: string };
const NOT_OPEN = () => agentFail(403, "AGENT_NOT_OPEN", "아직 준비 중이에요.");
const FIELD_MESSAGE: Record<string, string> = {
  site: "사이트 주소를 다시 확인해 주세요.", username: "아이디를 넣어 주세요.", password: "비밀번호를 다시 넣어 주세요.", totp: "2단계 인증 키를 다시 확인해 주세요.",
  provider: "지원하지 않는 서비스예요.", apiKey: "API 키를 다시 넣어 주세요.", name: "이름을 넣어 주세요.", recipient: "받는 분을 넣어 주세요.", line1: "주소를 넣어 주세요.",
  postal_code: "우편번호를 확인해 주세요.", country: "나라를 확인해 주세요.", number: "전화번호를 확인해 주세요.", kind: "맡길 수 없는 항목이에요.",
};
const fieldFail = (field: string) => ({ status: 400, body: { error: { code: "AGENT_VAULT_ITEM_INVALID", message: FIELD_MESSAGE[field] ?? "다시 확인해 주세요.", field } } }) as AgentResult<never>;
const LOGIN_KINDS = new Set<SealedKind>(VAULT_ITEM_KINDS);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function open(identity: AgentIdentity | null, deps: AgentDeps) {
  const env = deps.env ?? process.env;
  const pass = await agentGate(identity, deps);
  if (agentBlocked(pass)) return pass;
  const publicKey = usableTransitPublic(env[TRANSIT_PUBLIC_ENV]);
  if (!vaultLoginEnabled(env) || !publicKey) return NOT_OPEN();
  return { ...pass, publicKey };
}

async function metas(owner: string, deps: AgentDeps): Promise<VaultLoginMeta[]> {
  const store = deps.vaultStore?.();
  if (!store) return [];
  return (await liveVaultRows(store, owner, deps.now?.() ?? new Date())).filter((row) => LOGIN_KINDS.has(row.kind)).map((row) => ({ id: row.id, site: row.site, kind: row.kind, label: row.label }));
}

export async function readVaultLogin(identity: AgentIdentity | null, deps: AgentDeps): Promise<AgentResult<{ available: boolean; publicKey: string; items: VaultLoginMeta[] }>> {
  const pass = await open(identity, deps);
  if (agentBlocked(pass)) return pass;
  const res = await agentCallRunner(pass.config, deps, "/vault/item", { method: "GET" });
  const items = await metas(pass.owner, deps).catch(() => []);
  return { status: 200, body: { available: res?.status === 200 && res.json.vault === true, publicKey: pass.publicKey, items } };
}

export async function saveVaultLogin(identity: AgentIdentity | null, body: unknown, deps: AgentDeps): Promise<AgentResult<{ saved: VaultLoginMeta[] }>> {
  const pass = await open(identity, deps);
  if (agentBlocked(pass)) return pass;
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const clean = cleanVaultItem(input.item);
  if (!clean.ok) return fieldFail(clean.field);
  // 일의 카드에서 온 값(forRun) — 작업 서버가 그 일의 시험 자리에만 넣는다(기다리는 일이 없으면 409 · 저장 없음). answer: 대화 로그인 카드는 작업 서버가 그 요청에 [다 했어요]를 대신 보낸다
  const forRun = input.forRun === true, answer = input.answer === true;
  const res = await agentCallRunner(pass.config, deps, "/vault/item", { method: "POST", body: { owner: pass.owner, item: clean.item, ...(forRun ? { forRun: true } : {}), ...(answer ? { answer: true } : {}) } });
  if (res?.status === 200 && res.json.ok === true && Array.isArray(res.json.saved)) {
    // 작업 서버가 돌려준 겉모습도 아는 칸만(값이 섞여 오지 않게)
    const saved = (res.json.saved as Record<string, unknown>[]).flatMap((item): VaultLoginMeta[] => typeof item.id === "string" && typeof item.site === "string" && typeof item.label === "string" && LOGIN_KINDS.has(item.kind as SealedKind) ? [{ id: item.id, site: item.site, kind: item.kind as SealedKind, label: item.label.slice(0, 80) }] : []);
    return { status: 200, body: { saved } };
  }
  if (res?.status === 400 && typeof res.json.field === "string") return fieldFail(res.json.field);
  if (res?.status === 409) return agentFail(409, "AGENT_VAULT_NO_RUN", "지금 로그인을 기다리는 일이 없어요.");
  if (res && (res.status === 503 || res.status === 404)) return NOT_OPEN();
  return agentFail(502, "AGENT_RUNNER_UNAVAILABLE", "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요.");
}

export async function removeVaultLogin(identity: AgentIdentity | null, body: unknown, deps: AgentDeps): Promise<AgentResult<{ removed: number }>> {
  const pass = await open(identity, deps);
  if (agentBlocked(pass)) return pass;
  const store = deps.vaultStore?.();
  if (!store) return { status: 200, body: { removed: 0 } };
  const input = body && typeof body === "object" && !Array.isArray(body) ? body as Record<string, unknown> : {};
  const site = typeof input.site === "string" ? scopeHost(input.site) : "", id = typeof input.id === "string" && UUID.test(input.id) ? input.id : "";
  if (!site && !id) return fieldFail("site");
  try {
    if (site) return { status: 200, body: { removed: await wipeSiteLogins(store, pass.owner, { site }) } };
    let removed = 0;
    for (const row of await store.list(pass.owner)) if (row.id === id && LOGIN_KINDS.has(row.kind)) removed += await store.remove(pass.owner, row.id);
    return { status: 200, body: { removed } };
  } catch { return agentFail(502, "AGENT_VAULT_UNAVAILABLE", "지금은 지우지 못했어요. 잠시 후 다시 해 주세요."); }
}
