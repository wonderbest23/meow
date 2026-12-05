import { NextResponse } from "next/server";
import { agentDeps, crossSiteBlocked } from "../agent/remote/server";
import { readBoundedJson } from "../http/bounded-json";
import { enforceRateLimit } from "../rate-limit";
import { talkGate, type TalkIdentity } from "../talk/gate";
import { talkIdentity } from "../talk/server";
import { runAction, type ActionTable, type ScreenSection } from "./core";

/*
 * 시스템 동작 API 한 벌(서버 전용) — GET 은 지금 화면, POST { action, params } 는 동작 하나 + 바뀐 화면.
 * 문: 자율 채팅과 같은 로그인 · 운영자 판별(lib/talk/gate.ts) → 운영자만 + 묶음 스위치(기본 꺼짐). 아니면 404 '아직 준비 중'(있는 줄도 모르게).
 * AI 를 부르지 않는다(lib/consent/ai-routes.ts 의 '막지 않는 길'). 이 파일은 여러 묶음 PR 에 같은 내용으로 들어간다.
 */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
const closed = () => NextResponse.json({ error: { code: "FEATURE_CLOSED", message: "아직 준비 중이에요." } }, { status: 404, headers: NO_STORE });

export type SystemActionsRoute<Ctx> = {
  bucket: string;
  enabled(): boolean;
  table: ActionTable<Ctx>;
  context(identity: TalkIdentity, request: Request): Promise<Ctx> | Ctx;
  screen(ctx: Ctx): Promise<ScreenSection[]>;
};

export async function systemActionsGate(enabled: () => boolean): Promise<{ ok: true; identity: TalkIdentity } | { ok: false }> {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok || !gate.operator || !enabled()) return { ok: false };
  return { ok: true, identity: gate.identity };
}

export function systemActionsHandlers<Ctx>(spec: SystemActionsRoute<Ctx>) {
  async function GET(request: Request) {
    const gate = await systemActionsGate(spec.enabled);
    if (!gate.ok) return closed();
    const ctx = await spec.context(gate.identity, request);
    return NextResponse.json({ screen: await spec.screen(ctx) }, { headers: NO_STORE });
  }
  async function POST(request: Request) {
    const cross = crossSiteBlocked(request);
    if (cross) return cross;
    const limited = await enforceRateLimit(spec.bucket, request, { limit: 60, windowMs: 60_000, message: "잠시 후 다시 눌러 주세요." });
    if (limited) return limited;
    const gate = await systemActionsGate(spec.enabled);
    if (!gate.ok) return closed();
    const body = await readBoundedJson(request, 1_500_000).catch(() => null);
    try {
      const ctx = await spec.context(gate.identity, request);
      const done = await runAction(spec.table, body, ctx);
      return NextResponse.json({ action: done.action, result: done.result, screen: await spec.screen(ctx) }, { status: done.status, headers: NO_STORE });
    } catch {
      return NextResponse.json({ error: { code: "ACTION_FAILED", message: "지금은 하지 못했어요. 잠시 후 다시 눌러 주세요." } }, { status: 503, headers: NO_STORE });
    }
  }
  return { GET, POST };
}
