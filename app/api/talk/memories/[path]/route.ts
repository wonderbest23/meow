import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../../lib/http/bounded-json";
import { memoryItem, memoryRefusalText, talkMemoryGate } from "../../../../../lib/talk/memory";
import { talkMemoryServer } from "../../../../../lib/talk/memory-server";
import { talkIdentity } from "../../../../../lib/talk/server";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const PATH = /^[A-Za-z0-9_-]{8,64}$/;
const MISSING = () => NextResponse.json({ error: { code: "TALK_MEMORY_NOT_FOUND", message: "그 기억은 없어요." } }, { status: 404, headers: NO_STORE });
const NOT_READY = () => NextResponse.json({ error: { code: "TALK_MEMORY_NOT_READY", message: "기억을 지금 바꾸지 못했어요. 잠시 뒤에 다시 해 주세요." } }, { status: 503, headers: NO_STORE });

/*
 * 기억 하나 — 참고 앱과 같은 범위: 보기 GET bubbles/{path} · 고치기 edit_episode(path, title, content) · 지우기 delete_episode(path).
 * 손님이 직접 고칠 때는 근거 구절이 필요 없고, 주민등록번호 · 카드 번호 · 비밀번호는 여기서도 받지 않는다(lib/talk/memory.ts).
 * 문: 기억이 꺼져 있으면 404 · 운영자가 아니면 404 · 바꾸는 길은 다른 사이트 요청을 막는다. 모든 일은 로그인한 계정 안에서만. AI 를 부르지 않는다.
 */
async function open(request: Request, context: { params: Promise<{ path: string }> }) {
  const gate = talkMemoryGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return { refused: NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE }) } as const;
  const memory = talkMemoryServer({ operator: gate.operator });
  const { path } = await context.params;
  if (!memory || !PATH.test(path ?? "")) return { refused: MISSING() } as const;
  return { memory, ownerHash: gate.identity.ownerHash, path } as const;
}

export async function GET(request: Request, context: { params: Promise<{ path: string }> }) {
  const opened = await open(request, context);
  if ("refused" in opened) return opened.refused;
  const row = await opened.memory.get(opened.ownerHash, opened.path);
  return row ? NextResponse.json({ item: memoryItem(row) }, { headers: NO_STORE }) : MISSING();
}

export async function PATCH(request: Request, context: { params: Promise<{ path: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const opened = await open(request, context);
  if ("refused" in opened) return opened.refused;
  const body = await readBoundedJson(request, 8_000).catch(() => null) as { title?: unknown; content?: unknown } | null;
  if (!body || typeof body !== "object") return NextResponse.json({ error: { code: "TALK_BAD_REQUEST", message: "고친 내용을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  const out = await opened.memory.edit(opened.ownerHash, opened.path, { title: body.title, content: body.content }, { by: "founder" });
  if (!out) return NOT_READY();
  if (!out.ok) return /no memory/.test(out.why) ? MISSING() : NextResponse.json({ error: { code: "TALK_MEMORY_REFUSED", message: memoryRefusalText(out.why) } }, { status: 400, headers: NO_STORE });
  return NextResponse.json({ item: memoryItem(out.row) }, { headers: NO_STORE });
}

export async function DELETE(request: Request, context: { params: Promise<{ path: string }> }) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const opened = await open(request, context);
  if ("refused" in opened) return opened.refused;
  const removed = await opened.memory.remove(opened.ownerHash, opened.path);
  if (removed === null) return NOT_READY();
  return removed ? NextResponse.json({ removed: true }, { headers: NO_STORE }) : MISSING();
}
