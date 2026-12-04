import { NextResponse } from "next/server";
import { agentDeps } from "../agent/remote/server";
import { talkGate } from "../talk/gate";
import { talkIdentity } from "../talk/server";
import { artifactsOpen } from "./server";
import type { ArtifactVersion } from "./types";

/*
 * 보관함 결과물 길(/api/artifacts/*)의 문 — 자율 채팅의 문(꺼짐 · 로그인 · 운영자)을 지나고, 결과물 스위치가 켜져 있고, 운영자 계정일 때만.
 * 하나라도 아니면 404(있는 줄도 모르게) — 로그인 전이면 401. AI 를 부르지 않는다.
 */
export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0", "X-Content-Type-Options": "nosniff" } as const;
export const notFound = () => NextResponse.json({ error: { code: "NOT_FOUND", message: "찾지 못했어요." } }, { status: 404, headers: NO_STORE });

export async function artifactApiGate(): Promise<{ ok: true; ownerHash: string } | { ok: false; response: NextResponse }> {
  const gate = talkGate(await talkIdentity(), { isOperator: agentDeps.isOperator });
  if (!gate.ok) return { ok: false, response: gate.why === "login" ? NextResponse.json({ error: { code: gate.code, message: gate.message } }, { status: 401, headers: NO_STORE }) : notFound() };
  if (!artifactsOpen(gate.operator)) return { ok: false, response: notFound() };
  return { ok: true, ownerHash: gate.identity.ownerHash };
}

/** 판 하나를 화면에 보낼 모양 — 그림 · 캡처 · 묶음 바이트는 싣지 않는다(파일 길로 받는다) */
export function versionView(version: ArtifactVersion) {
  const { content } = version;
  const body = content.kind === "image" ? { kind: content.kind, mime: content.mime, prompt: content.prompt, engine: content.engine }
    : content.kind === "capture" ? { kind: content.kind, mime: content.mime }
    : content.kind === "bundle" ? { kind: content.kind, name: content.name }
    : content;
  return { version: version.version, at: version.at, note: version.note, content: body };
}

/** ?v=3 — 없거나 이상하면 undefined(가장 새 판) */
export const versionParam = (value: string | null) => (value && /^\d{1,4}$/.test(value) ? Number(value) : undefined);
