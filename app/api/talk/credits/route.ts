import { NextResponse } from "next/server";
import { crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { creditConfig, TICKET_KINDS, type TicketKind } from "../../../../lib/credits/config";
import { creditHeads } from "../../../../lib/credits/heads";
import { talkCreditMeter } from "../../../../lib/credits/server";
import { talkPageGate } from "../../../../lib/talk/server";

export const runtime = "nodejs";
const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };

/*
 * 대화 크레딧 — 참고 앱 서버 응답 구조(credits · plans · consumables · storekit, lib/credits/heads.ts)와 설정 동작(앱 코드 시스템 동작 이름 그대로):
 *   GET                                   지금 크레딧 · 요금제 · 충전 · 쿠폰 목록
 *   POST { action: "credit_settings", credit_auto_use?, ticket_auto_use?, auto_use_order?, ticket_order? }   자동 사용 설정(기본 꺼짐)
 *   POST { action: "credit_ticket_auto_use", on }                                                          쿠폰 자동 사용 켜기 · 끄기
 *   POST { action: "credit_ticket_use", catalog_id?, key }                                                 쿠폰 1장 직접 쓰기(key 로 한 번만)
 *   POST { action: "credit_balance_use" }                                                                  충전 크레딧 쓰기 시작(이번 창 동안)
 * 문: 자율 채팅과 같은 문 + TALK_CREDITS_ENABLED · 숫자 설정 · 운영자(아니면 404). AI 를 부르지 않는다(lib/consent/ai-routes.ts 예외 표).
 */
async function open() {
  const gate = await talkPageGate();
  if (!gate.ok) return { error: NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: gate.status, headers: NO_STORE }) };
  const meter = talkCreditMeter(gate.operator), config = creditConfig();
  if (!meter || !config) return { error: NextResponse.json({ error: { code: "TALK_CREDITS_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE }) };
  return { gate, meter, config };
}

async function heads(opened: Exclude<Awaited<ReturnType<typeof open>>, { error: NextResponse }>) {
  const loaded = await opened.meter.state(opened.gate.identity.userId);
  if (!loaded) return NextResponse.json({ error: { code: "TALK_CREDITS_UNAVAILABLE", message: "지금은 크레딧을 읽지 못했어요. 잠시 뒤에 다시 열어 주세요." } }, { status: 503, headers: NO_STORE });
  return NextResponse.json(creditHeads(loaded.state, loaded.settings, opened.config, new Date()), { headers: NO_STORE });
}

export async function GET() {
  const opened = await open();
  if ("error" in opened) return opened.error;
  return heads(opened);
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const opened = await open();
  if ("error" in opened) return opened.error;
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const owner = opened.gate.identity.userId;
  let notice: string | undefined;
  if (body.action === "credit_settings") { if (!(await opened.meter.saveSettings(owner, body))) return NextResponse.json({ error: { code: "TALK_CREDITS_SAVE_FAILED", message: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." } }, { status: 503, headers: NO_STORE }); }
  else if (body.action === "credit_ticket_auto_use" && typeof body.on === "boolean") { if (!(await opened.meter.saveSettings(owner, { ticket_auto_use: body.on }))) return NextResponse.json({ error: { code: "TALK_CREDITS_SAVE_FAILED", message: "지금은 저장하지 못했어요. 잠시 후 다시 눌러 주세요." } }, { status: 503, headers: NO_STORE }); }
  else if (body.action === "credit_ticket_use" && typeof body.key === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(body.key)) {
    const kind = (TICKET_KINDS as readonly unknown[]).includes(body.catalog_id) ? body.catalog_id as TicketKind : null;
    const used = await opened.meter.useTicket(owner, kind, `ticket:${body.key}`);
    if (!used.ok) return NextResponse.json({ error: { code: "TALK_TICKET_NONE", message: "쓸 수 있는 쿠폰이 없어요." } }, { status: 409, headers: NO_STORE });
    notice = used.notice?.text;
  } else if (body.action === "credit_balance_use") {
    if (!(await opened.meter.startSpending(owner))) return NextResponse.json({ error: { code: "TALK_BALANCE_NONE", message: "쓸 수 있는 충전 크레딧이 없어요." } }, { status: 409, headers: NO_STORE });
  } else return NextResponse.json({ error: { code: "TALK_CREDITS_BAD_REQUEST", message: "요청을 읽지 못했어요." } }, { status: 400, headers: NO_STORE });
  const response = await heads(opened);
  if (!notice || !response.ok) return response;
  return NextResponse.json({ ...(await response.json()), notice }, { headers: NO_STORE });
}
