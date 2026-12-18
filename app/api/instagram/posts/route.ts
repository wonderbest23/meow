import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { INSTAGRAM_LIMITS } from "../../../../lib/instagram/config";
import { instagramDeps, NO_STORE } from "../../../../lib/instagram/server";
import { createInstagramPost, instagramGate, instagramState } from "../../../../lib/instagram/service";
import { browserGate, browserState, createBrowserPost, instagramBrowserEnabled } from "../../../../lib/instagram/browser";
import { browserDeps } from "../../../../lib/instagram/browser-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 인스타그램에 올리기 — GET: 화면이 읽는 상태(연결됐는지 · 보낸 글). POST: 사진(JPEG) · 글 · 올릴 때를 받아 바로 올리거나 예약한다.
 * 스위치(INSTAGRAM_PUBLISH_ENABLED)가 꺼져 있으면 404. 사진은 받기 전에 문부터 본다(로그인 · 스위치). AI 를 부르지 않는다.
 * POST 본문(multipart): caption · when(올릴 때의 밀리초 · 비우면 바로) · photo(여러 장 · 순서대로).
 */
/** 브라우저 제어 길(주 길 — lib/instagram/browser.ts)이 켜져 있으면 그 길, 아니면 공식 API 길(꺼 둔 예비) */
const viaBrowser = () => instagramBrowserEnabled(process.env);

export async function GET() {
  if (viaBrowser()) { const state = await browserState(await agentIdentity(), browserDeps); return NextResponse.json(state.body, { status: state.status, headers: NO_STORE }); }
  const result = await instagramState(await agentIdentity(), instagramDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const blocked = crossSiteBlocked(request);
  if (blocked) return blocked;
  const identity = await agentIdentity();
  const browser = viaBrowser();
  const gate = browser ? browserGate(identity, browserDeps) : instagramGate(identity, instagramDeps);
  if (!gate.ok) return NextResponse.json(gate.result.body, { status: gate.result.status, headers: NO_STORE });
  const limited = await enforceRateLimit("instagram-post", request, { limit: 6, windowMs: 60_000 });
  if (limited) return limited;
  const bad = (status: number, code: string) => NextResponse.json({ error: { code } }, { status, headers: NO_STORE });
  if (Number(request.headers.get("content-length") ?? 0) > INSTAGRAM_LIMITS.bodyBytesMax) return bad(413, "IG_PHOTO_BIG");
  const form = await request.formData().catch(() => null);
  if (!form) return bad(400, "IG_PHOTO_COUNT");
  const files = form.getAll("photo").filter((item): item is File => item instanceof File);
  if (!files.length || files.length > INSTAGRAM_LIMITS.photosMax) return bad(400, "IG_PHOTO_COUNT");
  if (files.some((file) => file.size > INSTAGRAM_LIMITS.photoBytesMax) || files.reduce((sum, file) => sum + file.size, 0) > INSTAGRAM_LIMITS.bodyBytesMax) return bad(413, "IG_PHOTO_BIG");
  const photos: Uint8Array[] = [];
  for (const file of files) photos.push(new Uint8Array(await file.arrayBuffer()));
  const caption = form.get("caption"), when = form.get("when"), id = form.get("id");
  const post = { id: typeof id === "string" && id ? id : null, caption: typeof caption === "string" ? caption : "", when: typeof when === "string" && when.trim() ? Number(when) : null, photos };
  const result = browser ? await createBrowserPost(identity, post, browserDeps) : await createInstagramPost(identity, post, instagramDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}
