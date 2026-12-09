import { getAuthenticatedUser } from "../account-auth";
import { hashIdentityToken, userProjectToken } from "../identity-tokens";
import { notifyOwnerBySms } from "../notify/owner-sms";
import { notifyOperator } from "../ops-alerts";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import type { TalkTool } from "../talk/tools";
import { applyDaily, applyRequestEnabled } from "./config";
import { applyMail } from "./copy";
import { newApplyId } from "./domain";
import type { ApplyDeps } from "./service";
import { memoryApplyStore, supabaseApplyStore, type ApplyStore } from "./store";
import { APPLY_TOOL } from "./tool";

/*
 * 신청의 서버 연결 한 곳 — 저장소(운영 DB 표 apply_requests, 합성 미리보기는 프로세스 메모리) · 하루 한도 · 운영자 알림.
 * 스위치(APPLY_REQUEST_ENABLED)가 꺼졌거나 저장소가 없으면 null — 부르는 쪽은 404, 대화 도구는 붙지 않는다(지침도 그대로). AI 를 부르지 않는다.
 *   알림   운영자 문자는 기존 운영자 문자 길(lib/notify/owner-sms.ts notifyOwnerBySms — 새 문자 길 없음) · 운영자 메일(lib/ops-alerts.ts). 둘 다 종류와 신청 번호만
 */
const MEMORY_KEY = "__oneulstartApplyRequests";
type Env = Record<string, string | undefined>;

function applyStore(): ApplyStore | null {
  const supabase = getServerSupabase();
  if (supabase) return supabaseApplyStore(supabase);
  if (serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled()) {
    const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: ApplyStore };
    return (holder[MEMORY_KEY] ??= memoryApplyStore());
  }
  return null;
}

export function applyDeps(env: Env = process.env): ApplyDeps | null {
  if (!applyRequestEnabled(env)) return null;
  const store = applyStore();
  if (!store) return null;
  return {
    store, now: () => new Date(), newId: newApplyId, daily: applyDaily(env),
    async notify(kind, id) {
      const mail = applyMail(kind, id);
      await Promise.allSettled([notifyOwnerBySms(id, kind === "office" ? "apply-office" : "apply-tax"), notifyOperator(mail.subject, mail.lines)]);
    },
  };
}

/** 대화 도구 — 켜졌고 저장소가 있을 때만 [apply_request]. 아니면 null(받은 도구 목록 그대로 — lib/wait/wire.ts withWaitTools) */
export function applyTalkTools(env: Env = process.env): TalkTool[] | null {
  return applyDeps(env) ? [APPLY_TOOL] : null;
}

/** 로그인한 계정의 식별 해시 — 대화 · 탈퇴와 같은 값(hashIdentityToken(userProjectToken)) */
export async function applyOwner(): Promise<string | null> {
  const user = await getAuthenticatedUser().catch(() => null);
  return user ? hashIdentityToken(userProjectToken(user.id)) : null;
}
