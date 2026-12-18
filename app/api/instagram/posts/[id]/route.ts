import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../../lib/agent/remote/server";
import { instagramDeps, NO_STORE } from "../../../../../lib/instagram/server";
import { cancelInstagramPost, readInstagramPostOne } from "../../../../../lib/instagram/service";
import { cancelBrowserPost, instagramBrowserEnabled, readBrowserPost } from "../../../../../lib/instagram/browser";
import { browserDeps } from "../../../../../lib/instagram/browser-server";

export const runtime = "nodejs";

/* 글 하나 읽기 — 내가 보낸 그 글이 서버에 있는지(두 길 모두 · 스위치가 꺼져 있으면 404). AI 를 부르지 않는다. */
export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const result = instagramBrowserEnabled(process.env) ? await readBrowserPost(await agentIdentity(), id, browserDeps) : await readInstagramPostOne(await agentIdentity(), id, instagramDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

/* 예약 취소 — 아직 올리지 않은 내 글만(올리는 중 · 올라간 글은 409 · 404). 스위치가 꺼져 있으면 404. AI 를 부르지 않는다. */
export async function DELETE(request: Request, context: { params: Promise<{ id: string }> }) {
  const blocked = crossSiteBlocked(request);
  if (blocked) return blocked;
  const { id } = await context.params;
  const result = instagramBrowserEnabled(process.env) ? await cancelBrowserPost(await agentIdentity(), id, browserDeps) : await cancelInstagramPost(await agentIdentity(), id, instagramDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
