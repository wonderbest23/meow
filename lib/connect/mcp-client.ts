import type { ActionKind } from "../prefs/autonomy";
import type { McpCatalogEntry } from "./mcp-catalog";
import { call, ConnectError, type Fetch } from "./oauth";

/*
 * MCP 서버에서 도구 목록만 받는다(Streamable HTTP · JSON-RPC 2.0 — initialize → notifications/initialized → tools/list).
 * 이 PR(A2)은 연결 · 보관 · 목록까지 — 도구를 부르지 않는다(tools/call 은 PR-B 에서 우리 문을 거쳐서만).
 * 받은 목록은 '고정본'으로 줄여 저장하고 해시를 남긴다(설계 13 의 3-6 · 3-9): 이름 64자 · 설명 600자 · 입력 모양 8KB · 도구 100개까지.
 *   목록 서버(review: reviewed)  검토표에 있는 도구만 보인다. 결제 · 송금 · 최종 제출 종류는 1단계에서 내보내지 않는다(아래 MCP_BLOCKED_KINDS)
 *   목록 서버(pending) · 주소로 넣은 서버  받은 도구가 모두 보이되 종류 없음 = 늘 묻기
 * 서버가 붙인 힌트(readOnlyHint 등)로 덜 엄격하게 바꾸지 않는다 — 여기서는 힌트를 저장하지 않는다.
 */
export const MCP_PROTOCOL_VERSION = "2025-06-18";
export const TOOL_NAME_MAX = 64, TOOL_DESCRIPTION_MAX = 600, TOOL_SCHEMA_MAX = 8 * 1024, TOOLS_MAX = 100, TOOL_PAGES_MAX = 5;
/**
 * 1단계에서 MCP 로 내보내지 않는 행동 종류(설계 3-6) — 결제 · 송금은 표(run/guard.ts)의 hand 라 손님이 눌러야 하는데 넘길 화면이 없다.
 * 최종 제출(submit_final)은 표에서 press(승인한 값 그대로면 엔진이 — 사장님 결정 D4)지만, '값 그대로'는 화면의 칸을 찍어 견주는 도장(run/approved-values.ts)으로만 알 수 있어
 * 화면 없는 MCP 에서는 지킬 수 없다 — 그래서 막아 둔다(손님이 직접 눌러야 해서가 아니다). 같은 행동 종류에 서명 · 발행(hand)도 들어 있다.
 */
export const MCP_BLOCKED_KINDS: ReadonlySet<ActionKind> = new Set(["pay", "transfer", "submit_final"]);

export type PinnedTool = { name: string; description: string; inputSchema: unknown; kind: ActionKind | null; visible: boolean };

/** SSE 응답이면 data: 줄 중 마지막 JSON-RPC 응답, JSON 이면 그대로 */
export function rpcResult(text: string, contentType: string | null, id: number): Record<string, unknown> {
  const bodies = /text\/event-stream/i.test(contentType ?? "")
    ? text.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trim())
    : [text];
  for (const body of bodies.reverse()) {
    let parsed: unknown;
    try { parsed = JSON.parse(body); } catch { continue; }
    if (!parsed || typeof parsed !== "object" || (parsed as { id?: unknown }).id !== id) continue;
    const message = parsed as { result?: unknown; error?: unknown };
    if (message.error) throw new ConnectError("MCP_ERROR", "서버가 도구 목록을 주지 않았어요.");
    if (message.result && typeof message.result === "object") return message.result as Record<string, unknown>;
  }
  throw new ConnectError("MCP_BAD_REPLY", "서버의 답을 읽지 못했어요.");
}

/** 열쇠(접근 토큰)를 붙여 도구 목록을 받는다 — 열쇠는 Authorization 머리글에만 · 오류 글에 넣지 않는다 */
export async function listTools(fetcher: Fetch, serverUrl: string, accessToken: string): Promise<Array<Record<string, unknown>>> {
  const headers: Record<string, string> = { authorization: `Bearer ${accessToken}`, accept: "application/json, text/event-stream", "content-type": "application/json", "mcp-protocol-version": MCP_PROTOCOL_VERSION };
  const init = await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: MCP_PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "oneulstart", version: "1" } } }) });
  if (init.status === 401 || init.status === 403) throw new ConnectError("CONNECT_REAUTH", "다시 연결해 주세요.");
  if (init.status !== 200) throw new ConnectError("MCP_UNAVAILABLE", "서버가 답하지 않았어요.");
  rpcResult(init.text, init.headers.get("content-type"), 1);
  const session = init.headers.get("mcp-session-id");
  if (session) headers["mcp-session-id"] = session.slice(0, 200);
  await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }) }).catch(() => null);
  const tools: Array<Record<string, unknown>> = [];
  let cursor: string | null = null;
  for (let page = 0; page < TOOL_PAGES_MAX && tools.length < TOOLS_MAX; page++) {
    const id = 2 + page;
    const res = await call(fetcher, serverUrl, { method: "POST", headers, body: JSON.stringify({ jsonrpc: "2.0", id, method: "tools/list", params: cursor ? { cursor } : {} }) });
    if (res.status !== 200) throw new ConnectError("MCP_UNAVAILABLE", "서버가 도구 목록을 주지 않았어요.");
    const result = rpcResult(res.text, res.headers.get("content-type"), id);
    for (const tool of Array.isArray(result.tools) ? result.tools : []) if (tool && typeof tool === "object") tools.push(tool as Record<string, unknown>);
    cursor = typeof result.nextCursor === "string" && result.nextCursor ? result.nextCursor : null;
    if (!cursor) break;
  }
  return tools.slice(0, TOOLS_MAX);
}

const TOOL_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
const clip = (text: unknown, max: number) => (typeof text === "string" ? text.replace(/[\u0000-\u001F\u007F]+/g, " ").trim().slice(0, max) : "");

/** 받은 목록 → 고정본(검토표 적용). 이름이 모양에 안 맞거나 겹치면 버린다 */
export function pinTools(raw: ReadonlyArray<Record<string, unknown>>, entry: McpCatalogEntry | null): PinnedTool[] {
  const seen = new Set<string>();
  const pinned: PinnedTool[] = [];
  for (const tool of raw) {
    const name = typeof tool.name === "string" ? tool.name.trim() : "";
    if (!TOOL_NAME.test(name) || name.length > TOOL_NAME_MAX || seen.has(name)) continue;
    seen.add(name);
    const schemaText = JSON.stringify(tool.inputSchema ?? null) ?? "null";
    const inputSchema = schemaText.length <= TOOL_SCHEMA_MAX ? JSON.parse(schemaText) : { type: "object", note: "too_large" };
    const reviewed = entry?.review === "reviewed";
    const kind = reviewed && Object.hasOwn(entry!.tools, name) ? entry!.tools[name] : null;
    const visible = reviewed ? kind !== null && !MCP_BLOCKED_KINDS.has(kind) : true;
    pinned.push({ name, description: clip(tool.description, TOOL_DESCRIPTION_MAX), inputSchema, kind, visible });
  }
  return pinned.sort((a, b) => a.name.localeCompare(b.name));
}

/** 고정본 해시 — 이름 · 설명 · 입력 모양(종류 · 보임은 우리 판단이라 넣지 않는다). 나중에 받은 목록과 다르면 tools_changed */
export async function toolsHash(pinned: ReadonlyArray<PinnedTool>): Promise<string> {
  const canonical = JSON.stringify(pinned.map((tool) => [tool.name, tool.description, tool.inputSchema]));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(canonical)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
