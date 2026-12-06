import type { KeyRing } from "../agent/vault-sealed/crypto";
import { findMcpEntry, type McpCatalogEntry } from "../connect/mcp-catalog";
import { MCP_PROTOCOL_VERSION, rpcResult } from "../connect/mcp-client";
import { call, type Fetch } from "../connect/oauth";
import { openSecret, type ConnectionRecord, type ConnectStore } from "../connect/store";
import { WAIT_TABLE, type MailReader } from "../rules/wait-wake";
import type { Answer, CheckResult, Wait } from "./machine";

/*
 * 연결된 메일에서 그 스레드의 새 답만 읽기(표 lib/rules/wait-wake.json 의 확인 길 mail · 읽는 도구 표 mailReaders) — AI 를 부르지 않는다.
 *   고르기   메일 길은 모두 갖췄을 때만(mailReady): 연결의 문(borrowed-gates.ts — 연결 화면과 같은 문) · 연결이 살아 있음(active) · 읽는 도구 표에 그 서버 줄 ·
 *            연결 목록(lib/connect/mcp-catalog.ts)에서 검토됨(reviewed)이고 그 도구가 읽기(look) · 고정본에서 보이고 읽기 종류. 아니면 만들 때 손님 말 길(service.ts)
 *   부르기   표의 그 읽기 도구 하나(tools/call) · 입력은 스레드 번호 하나. 열쇠를 보내기 전에 연결 사용 기록(token_sent · context wait · 결과 내용 없음) —
 *            기록이 안 되면 부르지 않는다(lib/connect/service.ts 와 같은 규칙). 열쇠 기간이 끝났으면 부르지 않는다(갱신하지 않는다 — 막힘 → 손님이 다시 연결)
 *   남기기   만든 뒤에 온 · 손님이 보내지 않은 답의 '누구에게서(이름 — 없으면 주소 앞부분) · 언제'만. 본문 · 제목 · 주소는 결과 · 저장 어디에도 싣지 않는다
 *   막힘     문 닫힘 · 연결 없어짐 · 다시 연결 필요 · 열쇠 끝 · 기록 실패 · 서버 거절 · 오류 답 · 읽지 못한 답 → channel(표의 blockReasons — '메일 연결을 다시 확인해 주세요')
 * 지금 운영의 읽는 도구 표는 비어 있다(앱 심사 없이 붙는 메일 MCP 서버가 연결 목록에 없다) — 표에 한 줄이 생기면 이 길이 열린다.
 */
export const MAIL_READERS: readonly MailReader[] = WAIT_TABLE.mailReaders;
export type MailProbeDeps = {
  store: ConnectStore | null;
  ring: KeyRing | null;
  fetch: Fetch;
  now: () => Date;
  /** 연결의 문 — 그 기다림(또는 만드는 손님)이 MCP 연결을 쓸 수 있나 */
  allowed(who: Pick<Wait, "ownerHash" | "route">): Promise<boolean>;
  readers?: readonly MailReader[];
  catalog?: (provider: string) => McpCatalogEntry | undefined;
};
const CHANNEL: CheckResult = { state: "blocked", reason: "channel" };

/** 그 연결의 읽는 도구 — 모두 갖췄을 때만 */
export function readerFor(record: ConnectionRecord, deps: Pick<MailProbeDeps, "readers" | "catalog">): MailReader | null {
  if (record.status !== "active") return null;
  const reader = (deps.readers ?? MAIL_READERS).find((item) => item.provider === record.provider);
  const entry = (deps.catalog ?? findMcpEntry)(record.provider);
  if (!reader || !entry || entry.review !== "reviewed" || entry.tools[reader.tool] !== "look") return null;
  const pinned = record.toolsPinned.find((tool) => tool.name === reader.tool);
  return pinned && pinned.visible && pinned.kind === "look" ? reader : null;
}

/** 만들 때 — 메일 길로 만들어도 되나(부르지 않고 저장된 것만 본다) */
export function mailReady(deps: MailProbeDeps): (ownerHash: string, connectionId: string) => Promise<boolean> {
  return async (ownerHash, connectionId) => {
    if (!deps.store || !deps.ring || !(await deps.allowed({ ownerHash, route: null }).catch(() => false))) return false;
    const record = await deps.store.get(ownerHash, connectionId).catch(() => null);
    return Boolean(record && readerFor(record, deps));
  };
}

const pick = (value: unknown, path: string): unknown => path.split(".").reduce<unknown>((at, key) => (at && typeof at === "object" && !Array.isArray(at) ? (at as Record<string, unknown>)[key] : undefined), value);
/** 보낸 사람 → 이름만('이름 <주소>' 의 이름 · 주소뿐이면 @ 앞) — 도메인 · 전체 주소는 남기지 않는다 */
export function senderName(raw: unknown): string | null {
  const value = raw && typeof raw === "object" ? ((raw as { name?: unknown }).name || (raw as { email?: unknown; address?: unknown }).email || (raw as { address?: unknown }).address) : raw;
  if (typeof value !== "string") return null;
  const named = value.replace(/<[^>]*>/g, "").replace(/["']/g, "").replace(/\s+/g, " ").trim();
  const name = named && !named.includes("@") ? named : (value.match(/([^\s<>"]+)@/)?.[1] ?? "");
  return name ? name.slice(0, 30) : null;
}
/** 도구 결과 → 메시지 목록(structuredContent 먼저, 없으면 글 JSON). 못 읽으면 null */
function messagesOf(result: Record<string, unknown>, reader: MailReader): unknown[] | null {
  let body: unknown = result.structuredContent;
  if (!body || typeof body !== "object") {
    const text = Array.isArray(result.content) ? (result.content as Array<{ type?: unknown; text?: unknown }>).find((item) => item?.type === "text" && typeof item.text === "string")?.text : null;
    try { body = typeof text === "string" ? JSON.parse(text) : null; } catch { body = null; }
  }
  const list = body ? pick(body, reader.list) : null;
  return Array.isArray(list) ? list : null;
}
/** 새 답만 — 만든 뒤 · 손님이 보내지 않음 · 보낸 사람을 아는 것. 누구 · 언제만 */
export function newAnswers(messages: readonly unknown[], reader: MailReader, since: number): Answer[] {
  const out: Answer[] = [];
  for (const message of messages) {
    const at = Date.parse(String(pick(message, reader.at) ?? ""));
    if (!Number.isFinite(at) || at <= since) continue;
    if (reader.mine && pick(message, reader.mine) === true) continue;
    const from = senderName(pick(message, reader.from));
    if (from) out.push({ from, at: new Date(at).toISOString() });
  }
  return out.sort((a, b) => a.at.localeCompare(b.at));
}

/** 표의 읽기 도구 한 번 — initialize → initialized → tools/call(입력은 스레드 번호 하나). 열쇠는 Authorization 머리글에만 */
async function callReadTool(fetcher: Fetch, serverUrl: string, accessToken: string, reader: MailReader, thread: string): Promise<Record<string, unknown>> {
  const headers: Record<string, string> = { authorization: `Bearer ${accessToken}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": MCP_PROTOCOL_VERSION };
  const init = await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "oneulstart", version: "1" } } }) });
  if (init.status !== 200) throw new Error("mcp init");
  rpcResult(init.text, init.headers.get("content-type"), 1);
  const session = init.headers.get("mcp-session-id");
  if (session) headers["mcp-session-id"] = session.slice(0, 200);
  await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).catch(() => null);
  const res = await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name: reader.tool, arguments: { [reader.thread]: thread } } }) });
  if (res.status !== 200) throw new Error("mcp call");
  const result = rpcResult(res.text, res.headers.get("content-type"), 2);
  if (result.isError === true) throw new Error("mcp tool error");
  return result;
}

export function mailProbe(deps: MailProbeDeps): (wait: Wait) => Promise<CheckResult> {
  return async (wait) => {
    if (wait.check.how !== "mail" || !deps.store || !deps.ring) return CHANNEL;
    if (!(await deps.allowed(wait).catch(() => false))) return CHANNEL;
    const { connection, thread } = wait.check;
    const record = await deps.store.get(wait.ownerHash, connection).catch(() => null);
    const reader = record ? readerFor(record, deps) : null;
    if (!record || !reader) return CHANNEL;
    const secret = await deps.store.readSecret(wait.ownerHash, connection).catch(() => null);
    if (!secret || (secret.accessExpiresAt && Date.parse(secret.accessExpiresAt) <= deps.now().getTime())) return CHANNEL;
    try {
      const { accessToken } = await openSecret(deps.ring, record, secret);
      // 열쇠를 보내기 전에 기록 — 기록이 실패하면 보내지 않는다
      await deps.store.log({ ownerHash: wait.ownerHash, connectionId: record.id, provider: record.provider, action: "token_sent", tool: reader.tool, context: "wait", result: "pending" });
      const result = await callReadTool(deps.fetch, record.serverUrl, accessToken, reader, thread);
      const messages = messagesOf(result, reader);
      if (!messages) return CHANNEL;
      const answers = newAnswers(messages, reader, Date.parse(wait.createdAt));
      return answers.length ? { state: "answers", answers } : { state: "not_yet" };
    } catch { return CHANNEL; }
  };
}
