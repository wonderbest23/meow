import type { WorkNoticePrefs } from "../notify-work/channels";
import { runnerConfig } from "../agent/remote/config";
import { ownerAlias } from "../agent/remote/token";
import { getServerSupabase } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { workNoticePrefsStore, type WorkPrefsStore } from "./work-notice-prefs";

/*
 * 작업 알림 설정의 서버 쪽 길 — 내 설정 화면 · /api/prefs/work-notices · 작업 알림 보내기(lib/agent/remote/notices.ts)가 같은 저장을 쓴다.
 * 메모리 저장은 서버 하나에 하나(globalThis) — DB 모드가 아닐 때 화면에서 끈 값을 같은 서버의 알림 보내기도 따른다.
 * 손님 열쇠 = 작업 서버 가명(ownerAlias). 작업 서버 설정이 없으면 가명이 없고, 그때는 대신 하는 일 자체가 없으니 설정도 바꿀 수 없다(null).
 * 합성 미리보기(이 Mac · DB 없음)에서만 미리보기 열쇠로 가명을 만든다 — 화면 · 저장 왕복 확인용(메모리). 운영에서는 나오지 않는다.
 */
const PREVIEW_KEY = "synthetic-preview-only-runner-key-0000";
const shared = globalThis as typeof globalThis & { __workPrefsMemory?: Map<string, WorkNoticePrefs> };
export function serverWorkPrefsStore(): WorkPrefsStore {
  return workNoticePrefsStore(getServerSupabase(), (shared.__workPrefsMemory ??= new Map()));
}

export async function workNoticeOwner(userId: string): Promise<string | null> {
  const config = runnerConfig();
  if (config) return ownerAlias(config.key, userId);
  return syntheticPreviewEnabled() ? ownerAlias(PREVIEW_KEY, userId) : null;
}
