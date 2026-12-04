import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { koreaToday } from "../../../../lib/agent/vault";
import { talkGate } from "../../../../lib/talk/gate";
import { talkIdentity, talkWorkStore } from "../../../../lib/talk/server";
import { bundleDocuments } from "../../../../lib/work/tool";

export const runtime = "nodejs";

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 서류 카드의 [보내기 · 저장] — 준비된 서류 zip + 세무사에게 보낼 안내 글(00_안내.txt). 보내지는 않는다(손님이 직접 보낸다). AI 를 부르지 않는다.
 * 문은 자율 채팅과 같다(꺼짐 404 · 로그인 401 · 운영자 403). 판은 그 계정의 것만(ownerHash) — 남의 판 번호는 없는 판과 같다.
 * 저장소는 /api/talk 와 같은 곳(lib/talk/server.ts talkWorkStore). 지금은 메모리라 서버가 다시 뜨면 사라진다 — 그때는 "다시 만들어야 해요".
 */
export async function GET(request: Request) {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  const board = new URL(request.url).searchParams.get("board") ?? "";
  if (!board || board.length > 80) return NextResponse.json({ error: { code: "WORK_BAD_REQUEST", message: "서류 목록을 찾지 못했어요." } }, { status: 400, headers: NO_STORE });
  const out = await bundleDocuments({ store: talkWorkStore(), today: () => koreaToday() }, { ownerHash: gate.identity.ownerHash, board });
  if (!out.ok) return NextResponse.json({ error: { code: "WORK_NOT_READY", message: out.say || "서류 목록을 찾지 못했어요. 세무사 글을 다시 붙여 넣어 주세요." } }, { status: 404, headers: NO_STORE });
  return new Response(new Blob([out.bundle.zip as BlobPart], { type: "application/zip" }), { headers: { ...NO_STORE, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="documents.zip"; filename*=UTF-8''${encodeURIComponent(out.bundle.filename)}` } });
}
