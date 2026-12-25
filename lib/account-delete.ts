import { createServerAuthClient } from "./account-auth";
import { LANDING_IMAGE_BUCKET, removeLandingImages } from "./landing/image-store";
import { removeSocialRows } from "./social/store";
import { SupabaseHandoffStore } from "./handoff/store-supabase";
import { SupabasePlayStore } from "./play/server";
import { AGENT_RUNNER_KEY_ENV } from "./agent/remote/config";
import { ownerAlias, usableRunnerKey } from "./agent/remote/token";
import { removeAgentVaultFor } from "./agent/vault-api";
import { forgetVaultLogFor } from "./agent/vault-log-api";
import { SupabaseVaultLogStore } from "./agent/vault-log-store";
import { removeAgentWorkRows } from "./agent/work-rows-delete";
import { removeAppDeviceRows } from "./push/rows-delete";
import { SupabaseSealedStore } from "./agent/vault-sealed/store";
import { hashIdentityToken, userProjectToken } from "./identity-tokens";
import { getServerSupabase } from "./persistence";
import { disconnectProjectDomains } from "./plan-builder/plan-homepage-cleanup";
import { removeTalkHistoryRows } from "./talk/history-supabase";
import { connectDeps } from "./connect/server";
import { removeOwnerConnections } from "./connect/service";
import { SupabaseConnectStore } from "./connect/store";
import { removeTalkMemoryRows } from "./talk/memory-supabase";
import { removeScheduleRows } from "./schedule/delete";
import { removePushDeviceRows } from "./push/devices";
import { removeArtifactRows } from "./artifacts/store";

/**
 * 회원 탈퇴 — 개인정보처리방침의 기준을 그대로 따른다.
 *
 * 지우는 것: 로그인 계정, 플랜(답변·본문), 프로젝트, 상담 내역, 추천 선호, 실행형 에이전트 금고(저장한 사이트 로그인 상태 · 금고형 로그인 표 agent_vault_items — 스위치가 켜졌을 때),
 *   실행형 에이전트 계정별 표 6개(자율 단계 · 서류 상황판 · 작업 알림 4개 — lib/agent/work-rows-delete.ts),
 *   예약 작업 · 앱 안 알림 · 먼저 하는 제안 표 7개(lib/schedule/delete.ts), 알림 받을 기기(push_devices — lib/push/devices.ts),
 *   이용 한도 칸(rate_limits 의 계정 번호 칸 — 전화 분 · 대화 횟수).
 *   앱 연결(MCP) 표 3개 connections · connection_secrets · connection_events(토큰 철회를 먼저 시도 — lib/connect/service.ts).
 * 보관 기간이 지난 줄은 탈퇴 전에도 lib/retention/purge.ts 가 하루 한 번 지운다.
 * 남기는 것: 결제·환불 기록 — 전자상거래법상 보존 의무가 있어 삭제할 수 없다.
 *   대신 계정 식별자(owner_id)를 끊어 사람과 연결되지 않게 분리한다.
 */
export interface AccountDeleteResult {
  deleted: { plans: number; projects: number; conversations: number; preferences: number; consultSessions?: number; serviceRequests?: number; businessChecks?: number; alertContacts?: number; agentVault?: number; agentVaultLog?: number; agentWork?: Record<string, number>; schedules?: Record<string, number>; pushDevices?: number; appDevices?: Record<string, number>; usageCounters?: number };
  keptForLegalRetention: { paymentOrders: number; refundRequests: number };
}

/** 표가 없다는 오류 코드 — 그 표에는 지울 것이 없다 */
const MISSING_TABLE = new Set(["PGRST205", "42P01"]);

export async function deleteAccount(userId: string): Promise<AccountDeleteResult> {
  const supabase = getServerSupabase();
  const ownerHash = hashIdentityToken(userProjectToken(userId));

  const result: AccountDeleteResult = {
    deleted: { plans: 0, projects: 0, conversations: 0, preferences: 0 },
    keptForLegalRetention: { paymentOrders: 0, refundRequests: 0 },
  };

  /*
   * 지우다 실패하면 던진다 — 예전엔 오류를 보지 않고 count ?? 0 으로 넘어가 사업·홈페이지(손님 연락처)가 남았는데도
   * '탈퇴 완료'라고 답했다. 표 자체가 없을 때(아직 적용 안 한 마이그레이션)만 지울 것이 없는 것으로 본다.
   */
  const checked = <T extends { error: { code?: string; message?: string } | null; count?: number | null }>(response: T, table: string): T => {
    if (response.error && !MISSING_TABLE.has(response.error.code ?? "")) {
      throw Object.assign(new Error(`ACCOUNT_DELETE_FAILED:${table}`), { cause: response.error });
    }
    return response;
  };

  if (supabase) {
    // 1) 플랜 빌더 데이터
    const plans = checked(await supabase.from("plan_states").delete({ count: "exact" }).eq("owner_hash", ownerHash), "plan_states");
    result.deleted.plans = plans.count ?? 0;

    // 2) 프로젝트(옛 서비스 산출물 포함) — 연결한 내 도메인은 Cloudflare 쪽부터 끊는다(행을 지우면 주소를 모른다)
    const owned = checked(await supabase.from("projects").select("id").eq("owner_id", userId), "projects");
    await disconnectProjectDomains((owned.data ?? []).map((row) => (row as { id: string }).id)).catch((error) => console.error("[account-delete] domain disconnect failed", error));
    const projects = checked(await supabase.from("projects").delete({ count: "exact" }).eq("owner_id", userId), "projects");
    result.deleted.projects = projects.count ?? 0;
    // 2-1) 홈페이지 AI 시안 · 사진 그림 파일(저장소 내 폴더의 ai- 파일) — 처리방침의 약속. 실패해도 탈퇴는 그대로 잇는다
    await removeOwnAiImages(supabase, userId).catch((error) => console.error("[account-delete] ai images remove failed", error));

    // 3) 1:1 상담 — 메시지는 대화 삭제 시 함께 정리된다(FK cascade). 아니면 먼저 지운다.
    const convos = checked(await supabase.from("support_conversations").select("id").eq("guest_token_hash", ownerHash), "support_conversations");
    const convoIds = (convos.data ?? []).map((row) => (row as { id: string }).id);
    if (convoIds.length) {
      checked(await supabase.from("support_messages").delete().in("conversation_id", convoIds), "support_messages");
      const removed = checked(await supabase.from("support_conversations").delete({ count: "exact" }).in("id", convoIds), "support_conversations");
      result.deleted.conversations = removed.count ?? 0;
    }

    // 3-2) 무료 상담 대화·'다음 단계' 서비스 신청(전화·메모)·사업자 확인 — 예전엔 남았다(표가 없으면 건너뜀)
    const optionalDelete = async (table: string, column: string, value: string) =>
      checked(await supabase.from(table).delete({ count: "exact" }).eq(column, value), table).count ?? 0;
    result.deleted.consultSessions = await optionalDelete("consult_sessions", "owner_hash", ownerHash);
    result.deleted.serviceRequests = await optionalDelete("service_requests", "owner_id", userId);
    result.deleted.businessChecks = await optionalDelete("business_checks", "owner_id", userId);
    // 진행 단계 안내 번호 · 동의 기록(표가 없으면 건너뜀)
    result.deleted.alertContacts = await optionalDelete("account_alert_contacts", "owner_id", userId);
    await optionalDelete("journey_notifications", "owner_id", userId);
    // 연결별 권한 · 공유 · 로그인된 기기(계정 보호 — 기기 줄은 계정이 지워지면 따라 지워지지만 먼저 지운다). 표가 없으면 건너뜀
    await optionalDelete("agent_connection_prefs", "owner_hash", ownerHash);
    await optionalDelete("account_login_sessions", "user_id", userId);
    // 사업(대화)별 알림 끄기(표가 없으면 건너뜀)
    await optionalDelete("talk_room_prefs", "owner_hash", ownerHash);
    // 친구 · 공개 범위 · 막기 — 내가 본 줄과 남이 나를 본 줄 모두(표가 없으면 건너뜀)
    await optionalDelete("people_links", "owner_hash", ownerHash);
    await optionalDelete("people_links", "peer_hash", ownerHash);
    // 사업 구경 › 사람들 — 내가 올린 사업(받은 고칠 점은 따라 지워진다)과 내가 적은 고칠 점. 표가 없으면 건너뜀
    await optionalDelete("open_businesses", "owner_hash", ownerHash);
    await optionalDelete("open_suggestions", "owner_hash", ownerHash);
    // 신고가 있던 채 내린 글의 표시(글은 없다)
    await optionalDelete("open_closed", "owner_hash", ownerHash);
    // 자체 서명 링크 — 내가 만든 서명 요청(열람 · 서명 기록은 따라 지워진다 · 표가 없으면 건너뜀). 모음함의 서명본은 결과물과 함께 지워진다
    await optionalDelete("sign_requests", "owner_hash", ownerHash);
    // 신청(사무실 계약 · 세무사 상담 — lib/apply) — 내가 낸 신청(이름 · 휴대폰 · 칸 값). 표가 없으면 건너뜀
    await optionalDelete("apply_requests", "owner_hash", ownerHash);
    // 내가 보낸 신고 — 신고 기록은 남기고 신고한 계정 표시만 지운다(표가 없으면 건너뜀)
    checked(await supabase.from("content_reports").update({ reporter_hash: null }).eq("reporter_hash", ownerHash), "content_reports");
    // 대화 하루 한도 사용량(숫자만 — 표가 없으면 건너뜀)
    await optionalDelete("talk_daily_usage", "user_id", userId);
    // 무료 기능 하루 상한 숫자(AI 채우기는 식별 해시, 사진은 계정 id — 표가 없으면 건너뜀)
    await optionalDelete("daily_usage_counters", "owner", ownerHash);
    await optionalDelete("daily_usage_counters", "owner", userId);

    // 3-3) 실행형 에이전트 금고 — 저장한 사이트 로그인 상태(암호문 줄)를 실제로 지운다. 실패해도 탈퇴는 이어진다(남은 줄은 쓰지 않으면 보관 기간 뒤 지워진다)
    result.deleted.agentVault = await removeAgentVaultFor(userId, new SupabaseSealedStore(supabase)).catch((error) => { console.error("[account-delete] agent vault delete failed", error instanceof Error ? error.message : "unknown"); return 0; });
    // 3-3b) 금고의 주소 · 전화번호 · 카드 이름표(lib/vault-info — 봉인된 줄 문서). 표가 없으면 건너뜀
    await optionalDelete("vault_info_docs", "owner_hash", ownerHash);

    // 3-3b) 금고 사용 기록 — 탈퇴하면 지운다(1단계는 보관 약속을 하지 않는다 · 명세 03 R17). 표가 없거나 실패해도 탈퇴는 이어진다
    result.deleted.agentVaultLog = await forgetVaultLogFor(userId, new SupabaseVaultLogStore(supabase)).catch((error) => { console.error("[account-delete] agent vault log delete failed", error instanceof Error ? error.message : "unknown"); return 0; });

    // 3-4) 실행형 에이전트 계정별 표 6개 — 자율 단계 · 서류 상황판(계정 해시) · 작업 알림(작업 서버 가명, 열쇠가 없으면 보낸 적이 없다). 실패하면 던진다
    const runnerKey = process.env[AGENT_RUNNER_KEY_ENV]?.trim();
    result.deleted.agentWork = await removeAgentWorkRows(supabase, { ownerHash, alias: usableRunnerKey(runnerKey) ? await ownerAlias(runnerKey, userId) : null });

    // 3-5) 앱 기기 표 — 푸시 기기 · 진행 표시 · 휴대폰 금고 공개키 · 허락 상태(표가 없으면 건너뜀, 그 밖의 오류는 던진다)
    result.deleted.appDevices = await removeAppDeviceRows(supabase, userId);

    // 4) 추천 선호
    const prefs = checked(await supabase.from("opportunity_preferences").delete({ count: "exact" }).eq("owner_id", userId), "opportunity_preferences");
    result.deleted.preferences = prefs.count ?? 0;
    // 4-1b) 사람끼리 프로필 · 친구 줄(lib/social). 표가 없으면 0
    await removeSocialRows(supabase, ownerHash);

    // 4-2) 자율 채팅 대화 기록(서버) — 말 · 대화를 지운다. 표가 없으면(적용 전) 건너뛰고, 그 밖의 오류는 던진다
    await removeTalkHistoryRows(supabase, ownerHash);
    // 4-3) 자율 채팅 기억(에피소드) — 그 계정 기억을 지운다. 표가 없으면(적용 전) 건너뛰고, 그 밖의 오류는 던진다
    await removeTalkMemoryRows(supabase, ownerHash);
    // 4-3b) 계정 보호 문서(확인한 전화 · 인증 앱 · 나라 — lib/account-security). 표가 없으면 건너뜀
    await optionalDelete("account_security_docs", "owner_hash", ownerHash);
    // 4-4) 예약 작업 · 앱 안 알림 · 먼저 하는 제안(실행 기록 → 예약 → 절차 순서) — 표가 없으면 건너뛰고, 그 밖의 오류는 던진다(lib/schedule/delete.ts)
    result.deleted.schedules = await removeScheduleRows(supabase, ownerHash);
    // 4-4a) 기다렸다 깨어나 잇기(lib/wait) — 알림 줄 → 기다림 순서. 표가 없으면 건너뜀
    await optionalDelete("talk_wait_notices", "owner_hash", ownerHash);
    await optionalDelete("talk_waits", "owner_hash", ownerHash);
    // 4-4b) 앱 설정 문서(언어 · 탭 · 안내 · 대화방 · 신고 요약 — lib/app-prefs). 표가 없으면 건너뜀
    await optionalDelete("app_prefs_docs", "owner_hash", ownerHash);
    // 4-4b) 이름 붙은 큰 일(lib/handoff) — 표가 없으면 건너뛴다
    await new SupabaseHandoffStore(supabase).removeOwner(ownerHash);
    // 4-4c) 놀이 요소 · 통화 통계(lib/play) — 표가 없으면 건너뛴다
    await new SupabasePlayStore(supabase).removeOwner(ownerHash);
    // 4-5) 알림 받을 기기(웹 푸시) — 계정이 지워지면 표가 따라 지우지만, 계정 삭제가 실패해도 먼저 지운다(lib/push/devices.ts)
    result.deleted.pushDevices = await removePushDeviceRows(supabase, userId);
    // 4-5b) AI 캐릭터 문서(lib/character). 표가 없으면 건너뜀
    await optionalDelete("character_docs", "owner_hash", ownerHash);

    // 4-6) 보관함 결과물(문서 · 그림 · 미니앱 — 판 · 미니앱 저장 칸). 표가 없으면(적용 전) 건너뛰고, 그 밖의 오류는 던진다
    await removeArtifactRows(supabase, ownerHash);
    // 4-7) 앱 연결(MCP) — 연결마다 토큰 철회를 시도(열쇠가 없거나 실패해도 진행)하고 연결 · 봉인한 열쇠 · 사용 기록 줄을 지운다. 표가 없으면 건너뛰고, 그 밖의 오류는 던진다
    await removeOwnerConnections(ownerHash, new SupabaseConnectStore(supabase), await connectDeps.keyRing(), connectDeps.fetch);
    // 4-7b) 인스타그램에 대신 올리기 — 연결(봉인한 열쇠) · 올릴 글 줄과 공개 보관소에 남은 사진("계정/ig-…")을 지운다. 표가 없으면(적용 전) 건너뛴다
    const instagramPosts = checked(await supabase.from("instagram_posts").delete().eq("owner_hash", ownerHash).select("image_paths"), "instagram_posts");
    await removeLandingImages(((instagramPosts.data ?? []) as { image_paths?: unknown }[]).flatMap((row) => (Array.isArray(row.image_paths) ? row.image_paths.filter((path): path is string => typeof path === "string") : [])));
    await optionalDelete("instagram_accounts", "owner_hash", ownerHash);
    // 브라우저 제어 길의 올릴 글 — 줄과 남아 있던 사진
    const browserPosts = checked(await supabase.from("instagram_browser_posts").delete().eq("owner_hash", ownerHash).select("image_paths"), "instagram_browser_posts");
    await removeLandingImages(((browserPosts.data ?? []) as { image_paths?: unknown }[]).flatMap((row) => (Array.isArray(row.image_paths) ? row.image_paths.filter((path): path is string => typeof path === "string") : [])));
    // 4-8) 이용 한도 칸(전화 분 · 대화 횟수 — key 가 계정 번호인 칸) — 예전엔 탈퇴 뒤에도 하루 칸이 남았다(lib/retention/rules.ts counters)
    result.deleted.usageCounters = await optionalDelete("rate_limits", "key", userId);

    /*
     * 5) 결제·환불 — 법정 보존 대상이라 지우지 않는다.
     *    소유자 연결만 끊어 남은 기록에서 사람을 식별할 수 없게 한다.
     */
    /*
     *    guest_token_hash 는 not null 이라 null 로 바꾸면 update 가 통째로 실패했다(에러를 안 봐서 몰랐다) —
     *    'deleted' 로 바꾸고, 보존 대상이 아닌 개인 정보(결제 안내 휴대폰·도메인 명의자·이메일)는 지운다.
     *    금액·상품·일시·주문번호는 남는다(전자상거래법 대금결제 기록).
     */
    const paidOrders = await supabase.from("payment_orders").select("order_id, opportunity").eq("owner_id", userId);
    if (paidOrders.error) throw paidOrders.error;
    let kept = 0;
    for (const row of paidOrders.data ?? []) {
      const opportunity = { ...((row.opportunity ?? {}) as Record<string, unknown>) };
      delete opportunity.noticePhone;
      if (opportunity.domainRequest && typeof opportunity.domainRequest === "object") {
        const { registrant: _registrant, ...rest } = opportunity.domainRequest as Record<string, unknown>;
        opportunity.domainRequest = rest;
      }
      const updated = await supabase.from("payment_orders")
        .update({ owner_id: null, guest_token_hash: "deleted", customer_email: null, opportunity })
        .eq("order_id", row.order_id as string);
      if (updated.error) throw updated.error;
      kept++;
    }
    result.keptForLegalRetention.paymentOrders = kept;

    const refunds = checked(await supabase
      .from("refund_requests")
      .update({ owner_id: "deleted", customer_email: "" }, { count: "exact" })
      .eq("owner_id", userId), "refund_requests");
    result.keptForLegalRetention.refundRequests = refunds.count ?? 0;
  }

  // 6) 마지막으로 로그인 계정 자체를 삭제한다 — 실패하면 탈퇴가 완료된 게 아니다(오류를 돌려줄 뿐 던지지 않으므로 직접 본다).
  //    이미 지워진 계정(다시 시도)은 완료로 본다.
  const removedUser = await createServerAuthClient().auth.admin.deleteUser(userId);
  if (removedUser.error && removedUser.error.status !== 404) {
    throw Object.assign(new Error("ACCOUNT_DELETE_FAILED:auth_user"), { cause: removedUser.error });
  }

  return result;
}

/** 내 폴더의 AI 그림 파일(ai-…)을 모두 지운다 — 탈퇴할 때만(lib/landing/image-store.ts 가 "주인/ai-…" 로 올린다) */
async function removeOwnAiImages(supabase: { storage: { from(bucket: string): { list(path: string, options: { limit: number }): Promise<{ data: { name: string }[] | null }>; remove(paths: string[]): Promise<unknown> } } }, userId: string): Promise<void> {
  const bucket = supabase.storage.from(LANDING_IMAGE_BUCKET);
  const { data } = await bucket.list(userId, { limit: 1000 });
  const paths = (data ?? []).map((file) => file.name).filter((name) => name.startsWith("ai-")).map((name) => `${userId}/${name}`);
  if (paths.length) await bucket.remove(paths);
}
