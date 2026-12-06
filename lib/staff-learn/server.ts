import { agentDeps } from "../agent/remote/server";
import { takeLearnRecording } from "../agent/remote/service";
import { seesOperatorFeaturesByEmail } from "../landing/editor-preview";
import { getServerSupabase } from "../persistence";
import { staffLearnOn } from "./config";
import type { LearnDeps } from "./service";
import { learnStoreWithFallback, memoryLearnStore, supabaseLearnStore, type LearnStore } from "./store";

/*
 * 보여 주며 가르치기의 서버 연결(서버 전용) — /api/people/learn* 와 화면(app/plan/people/learn)이 같이 쓴다.
 *   문     스위치 STAFF_LEARN_ENABLED="1" + 넘겨받은 판단(seesOperatorFeaturesByEmail — 일 지도 · 예약과 같은 곳). 판단을 새로 만들지 않는다
 *   저장   기존 표 playbooks(서비스 역할) · 표가 없거나 DB 가 없으면 이 서버의 메모리(예약 저장과 같은 규칙)
 *   기록   작업 서버에서 한 번만 받아 온다(takeLearnRecording — 실행 시작과 같은 문). AI 는 부르지 않는다
 */
const MEMORY = globalThis as typeof globalThis & { __staffLearnMemory?: LearnStore };
export function learnStoreServer(): LearnStore {
  const db = getServerSupabase();
  return learnStoreWithFallback(db ? supabaseLearnStore(db) : null, (MEMORY.__staffLearnMemory ??= memoryLearnStore()));
}

export const learnDeps: LearnDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  sees: seesOperatorFeaturesByEmail,
  store: learnStoreServer,
  take: (identity, runId) => takeLearnRecording(identity, runId, agentDeps),
};

/** 화면(사람 탭 입구 · 가르치기 화면)이 보여도 되는가 — 문이 준 판정 + 스위치 */
export const staffLearnPageOn = (sees: boolean) => staffLearnOn({ sees });
