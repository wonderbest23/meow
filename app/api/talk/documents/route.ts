import { NextResponse } from "next/server";
import { agentDeps } from "../../../../lib/agent/remote/server";
import { koreaToday } from "../../../../lib/agent/vault";
import { talkGate } from "../../../../lib/talk/gate";
import { talkIdentity, talkWorkStore } from "../../../../lib/talk/server";
import { bundleDocuments } from "../../../../lib/work/tool";
import { attachFile, markHave, requirementsCard } from "../../../../lib/documents/card";
import { ATTACH_REFUSED, parseTalkAttachments } from "../../../../lib/talk/attach";
import { talkWorkId } from "../../../../lib/talk/documents";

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
  const params = new URL(request.url).searchParams;
  const board = params.get("board") ?? "";
  if (!board || board.length > 80) return NextResponse.json({ error: { code: "WORK_BAD_REQUEST", message: "서류 목록을 찾지 못했어요." } }, { status: 400, headers: NO_STORE });
  // 서류 표 체크리스트의 지금 모양(대화를 다시 열었을 때 카드가 '있어요' · 올린 파일을 다시 보이게)
  if (params.get("view") === "card") {
    const saved = await talkWorkStore().loadBoard(gate.identity.ownerHash, board);
    if (!saved?.task) return NextResponse.json({ error: { code: "WORK_NOT_FOUND", message: "서류 목록을 찾지 못했어요." } }, { status: 404, headers: NO_STORE });
    return NextResponse.json({ card: requirementsCard(saved) }, { headers: NO_STORE });
  }
  const out = await bundleDocuments({ store: talkWorkStore(), today: () => koreaToday() }, { ownerHash: gate.identity.ownerHash, board });
  if (!out.ok) return NextResponse.json({ error: { code: "WORK_NOT_READY", message: out.say || "서류 목록을 찾지 못했어요. 세무사 글을 다시 붙여 넣어 주세요." } }, { status: 404, headers: NO_STORE });
  return new Response(new Blob([out.bundle.zip as BlobPart], { type: "application/zip" }), { headers: { ...NO_STORE, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="documents.zip"; filename*=UTF-8''${encodeURIComponent(out.bundle.filename)}` } });
}

/*
 * 서류 표 체크리스트 카드의 손 — AI 를 부르지 않는다. 문은 GET 과 같다. 판은 그 계정의 것만.
 *   { board, item, action: "have" }                               '있어요' 표시(다시 누르면 지움)
 *   { board, item, action: "file", file: { name, mediaType, data } } 파일 올리기 — 대화 첨부와 같은 형식 · 크기 규칙(lib/talk/attach.ts)
 * 돌려주는 것은 새 카드 내용뿐(lib/documents/card.ts). 올린 파일은 [보내기 · 저장] 묶음으로 보관함에 간다.
 */
const WHY_MESSAGE = { "no-board": "서류 목록을 찾지 못했어요. 다시 물어봐 주세요.", "unknown-item": "그 서류를 찾지 못했어요.", "not-allowed": "이미 올린 서류예요.", busy: "잠시 뒤에 다시 눌러 주세요." } as const;
export async function POST(request: Request) {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE });
  const body = await request.json().catch(() => null) as Record<string, unknown> | null;
  const board = typeof body?.board === "string" ? body.board : "", item = typeof body?.item === "string" ? body.item : "";
  if (!board || board.length > 80 || !item || item.length > 40) return NextResponse.json({ error: { code: "WORK_BAD_REQUEST", message: "서류 목록을 찾지 못했어요." } }, { status: 400, headers: NO_STORE });
  const store = talkWorkStore(), now = new Date();
  let out;
  if (body?.action === "have") out = await markHave(store, gate.identity.ownerHash, board, item, now);
  else if (body?.action === "file") {
    const parsed = parseTalkAttachments([body.file]);
    if (!parsed.ok || parsed.items.length !== 1) return NextResponse.json({ error: { code: "WORK_BAD_FILE", message: ATTACH_REFUSED[parsed.ok ? "shape" : parsed.why] } }, { status: 400, headers: NO_STORE });
    const file = parsed.items[0];
    out = await attachFile(store, gate.identity.ownerHash, board, item, { id: talkWorkId(), name: file.name, mime: file.mediaType, bytes: Uint8Array.from(atob(file.data), (char) => char.charCodeAt(0)) }, now);
  } else return NextResponse.json({ error: { code: "WORK_BAD_REQUEST", message: "무엇을 할지 모르겠어요." } }, { status: 400, headers: NO_STORE });
  if (!out.ok) return NextResponse.json({ error: { code: "WORK_NOT_DONE", message: WHY_MESSAGE[out.why] } }, { status: out.why === "no-board" ? 404 : 409, headers: NO_STORE });
  return NextResponse.json({ card: out.card }, { headers: NO_STORE });
}
