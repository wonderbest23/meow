import { NextResponse } from "next/server";
import { isEditorPreviewAccount } from "../landing/editor-preview";
import { getServerSupabase } from "../persistence";
import { pushEnabled } from "./config";
import { supabasePushStore } from "./app-devices";
import type { PushReply, PushServiceDeps } from "./service";
import { apnsSender } from "./apns";
import { apnsConfig } from "./config";
import { fcmConfig, fcmSender } from "./fcm";
import type { KindDeps } from "./kinds-service";

/* 앱 푸시 길(app/api/push/*)이 쓰는 서버 준비물 — 스위치 · 운영자 판정 · 운영 DB 저장소 */
export function pushServiceDeps(): PushServiceDeps {
  const db = getServerSupabase();
  return { enabled: pushEnabled(), isOperator: (email) => isEditorPreviewAccount(email), store: db ? supabasePushStore(db) : null };
}
export function pushJson(reply: PushReply) {
  return NextResponse.json(reply.body, { status: reply.status, headers: { "Cache-Control": "no-store" } });
}

/** 그 밖의 종류(읽음 · 사람 · 금고 사건 · 공지 · 광고)를 보내는 준비물 — 열쇠가 없는 쪽은 null(그쪽 기기는 건너뜀) */
export function pushKindDeps(): KindDeps {
  const config = apnsConfig();
  const firebase = fcmConfig();
  return { ...pushServiceDeps(), sender: config ? apnsSender(config) : null, fcm: firebase ? fcmSender(firebase) : null, topic: config?.topic ?? "com.oneulstart.app", now: () => Date.now() };
}
