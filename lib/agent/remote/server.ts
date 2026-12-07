import { NextResponse } from "next/server";
import { vaultCustodyOf } from "../vault-phone/service";
import { phoneVaultDeps } from "../vault-phone/server";
import { getAuthenticatedUser } from "../../account-auth";
import { isSameOriginRequest } from "../../http/same-origin";
import { hashIdentityToken, userProjectToken } from "../../identity-tokens";
import { isEditorPreviewAccount } from "../../landing/editor-preview";
import { getServerSupabase, serverPersistenceMode } from "../../persistence";
import { loadPlanState } from "../../plan-builder/plan-server-store";
import { checkRateLimit, rateLimitRefunds, refundRateLimit } from "../../rate-limit";
import { syntheticPreviewEnabled } from "../../synthetic-preview";
import { noticeHandleFor } from "./notices";
import { roomMutedServer } from "../../talk/room-mute-server";
import { accountConsentStore } from "../../consent/ai-consent-server";
import { rememberConsentRun } from "../../consent/ai-consent-service";
import { autonomyStore } from "../../prefs/autonomy-server";
import { runnerPermissionTable } from "../connection-settings-api";
import { connectionPrefsStore } from "../connection-settings-server";
import { MemorySealedStore, SupabaseSealedStore, type SealedStore } from "../vault-sealed/store";
import { agentVaultLogStore } from "../vault-log-server";
import type { AgentDeps, AgentIdentity, AgentResult } from "./service";

/*
 * /api/agent/* 가 같이 쓰는 서버 쪽 연결 — 로그인(계정만, 손님 쿠키는 받지 않는다) · 운영자 계정 판별(결제 없이 여는 계정 목록과 같은 곳) ·
 * 서버에 저장된 계획 · 하루 시작 횟수(기존 공유 한도 카운터, 안 되면 서버별 메모리).
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const AGENT_DAILY_BUCKET = "agent-run-daily";

export async function agentIdentity(): Promise<AgentIdentity | null> {
  const user = await getAuthenticatedUser().catch(() => null);
  if (!user) return null;
  return { userId: user.id, email: user.email ?? null, ownerHash: hashIdentityToken(userProjectToken(user.id)) };
}

export const agentDeps: AgentDeps = {
  isOperator: (email) => isEditorPreviewAccount(email),
  vaultStore: () => agentVaultStore(),
  vaultLog: () => agentVaultLogStore(),
  noticeHandle: (userId, owner) => noticeHandleFor(userId, owner),
  roomMuted: (ownerHash, planId) => roomMutedServer(ownerHash, planId),
  // 휴대폰 금고 손님인가(PHONE_VAULT_ENABLED 를 켜고 계정 공개키를 등록했을 때만)
  vaultCustody: (userId) => vaultCustodyOf(userId, phoneVaultDeps()),
  // AI 동의 철회 때 멈출 작업 — 계정의 동의 기록에 작업 번호를 남긴다
  onRunStarted: (identity, runId) => rememberConsentRun(accountConsentStore(), identity.userId, runId),
  // '어디까지 알아서 할까요' — 운영 표 account_prefs, 표가 없으면 계정에 묶인 쿠키(lib/prefs/autonomy-server.ts · autonomy-db.ts). 둘 다 못 읽으면 기본 단계
  readAutonomy: (ownerHash) => autonomyStore().read(ownerHash),
  // 연결별 권한 표 — 스위치 + 운영자일 때만(lib/agent/connection-settings-api.ts)
  readConnectionModes: (identity) => runnerPermissionTable(identity, { isOperator: (email) => isEditorPreviewAccount(email), store: connectionPrefsStore() }),
  async loadPlan(ownerHash, planId) {
    const state = await loadPlanState(ownerHash);
    return state.plans.find((plan) => plan.id === planId) ?? null;
  },
  // 하루 시작 횟수 — 시작하지 못한 일로 돌려준 수(refundDailyStart → '<이름>:refund' 줄, lib/rate-limit.ts)만큼 한도를 늘려 센다(대화 하루 횟수와 같은 방식)
  async countDailyStart(userId, limit) {
    if (limit <= 0) return false;
    const back = await rateLimitRefunds(AGENT_DAILY_BUCKET, userId, { windowMs: DAY_MS });
    return (await checkRateLimit(AGENT_DAILY_BUCKET, userId, { limit: limit + back, windowMs: DAY_MS })).ok;
  },
  async refundDailyStart(userId) {
    await refundRateLimit(AGENT_DAILY_BUCKET, userId, { windowMs: DAY_MS });
  },
};

const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export const agentJson = <T,>(result: AgentResult<T>) => NextResponse.json(result.body, { status: result.status, headers: NO_STORE });

/**
 * 다른 사이트의 화면이 손님 로그인으로 작업을 시작 · 중지하지 못하게 — 브라우저가 붙인 Origin 이 이 요청이 온 주소(Host)와 같아야 한다.
 * (개발 서버는 request.url 을 localhost 로 바꿔 주므로 Host 머리글로도 견준다. Origin 이 없으면 기존 검사 그대로)
 */
export function crossSiteBlocked(request: Request) {
  const origin = request.headers.get("origin"), host = request.headers.get("host");
  let same = isSameOriginRequest(request);
  if (!same && origin && host) { try { same = new URL(origin).host === host; } catch { same = false; } }
  return same ? null : NextResponse.json({ error: { code: "FORBIDDEN", message: "요청을 처리하지 못했어요." } }, { status: 403, headers: NO_STORE });
}

/**
 * 금고 저장소(암호문만) — 운영은 DB 표 agent_sealed_items(서비스 역할). 이 서버에는 금고를 여는 열쇠가 없다.
 * 합성 미리보기(이 Mac · DB 없음)에서만 서버 메모리에 둔다. 그 밖에 DB 가 없으면 null(금고 꺼짐).
 */
const memoryVault = globalThis as typeof globalThis & { __agentVaultPreview?: MemorySealedStore };
export function agentVaultStore(): SealedStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseSealedStore(supabase);
  if (serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled()) return (memoryVault.__agentVaultPreview ??= new MemorySealedStore());
  return null;
}
