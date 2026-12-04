import type { SupabaseClient } from "@supabase/supabase-js";
import { removeAgentVaultFor } from "../agent/vault-api";
import { SupabaseSealedStore } from "../agent/vault-sealed/store";
import { removeScheduleRows } from "../schedule/delete";
import { removeTalkHistoryRows } from "../talk/history-supabase";
import { removeTalkMemoryRows } from "../talk/memory-supabase";
import type { ResetPort } from "./actions";

/*
 * 사업 데이터 초기화(참고 앱 reset_account_data · 서버 길 api/account/reset) — R-MEM-5: 초기화 ≠ 탈퇴.
 *   지우는 것  기억(talk_memories) · 대화(talk_threads · talk_messages) · 연결한 로그인 상태(실행형 에이전트 금고) · 예약 · 알림 · 제안
 *   남기는 것  로그인 계정 · 결제 · 환불 기록 · 계획서 · 프로젝트(산 결과물) — 탈퇴(lib/account-delete.ts)만 지운다
 * 지우는 함수는 탈퇴가 쓰는 것과 같은 것(규칙 시험이 '초기화 목록 ⊂ 탈퇴 목록'과 '결제 · 계정 표 없음'을 본다).
 */
export const RESET_PARTS = ["talk_history", "talk_memories", "agent_vault", "schedules"] as const;
export const RESET_KEEPS = ["auth.users", "payment_orders", "refund_requests", "plan_states", "projects"] as const;

export function supabaseResetPort(db: SupabaseClient): ResetPort {
  return {
    async reset({ userId, ownerHash }) {
      await removeTalkHistoryRows(db, ownerHash);
      await removeTalkMemoryRows(db, ownerHash);
      await removeAgentVaultFor(userId, new SupabaseSealedStore(db));
      await removeScheduleRows(db, ownerHash);
      return { tables: [...RESET_PARTS] };
    },
  };
}
