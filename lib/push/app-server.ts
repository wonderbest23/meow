import { NextResponse } from "next/server";
import { isEditorPreviewAccount } from "../landing/editor-preview";
import { getServerSupabase } from "../persistence";
import { pushEnabled } from "./config";
import { supabasePushStore } from "./app-devices";
import type { PushReply, PushServiceDeps } from "./service";

/* 앱 푸시 길(app/api/push/*)이 쓰는 서버 준비물 — 스위치 · 운영자 판정 · 운영 DB 저장소 */
export function pushServiceDeps(): PushServiceDeps {
  const db = getServerSupabase();
  return { enabled: pushEnabled(), isOperator: (email) => isEditorPreviewAccount(email), store: db ? supabasePushStore(db) : null };
}
export function pushJson(reply: PushReply) {
  return NextResponse.json(reply.body, { status: reply.status, headers: { "Cache-Control": "no-store" } });
}
