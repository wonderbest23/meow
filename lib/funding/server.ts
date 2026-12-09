import { randomUUID } from "node:crypto";
import { hasAdminSession } from "../support-chat/admin-auth";
import { nicepayConfigured } from "../payments/nicepay-client";
import { isPaymentSameOrigin } from "../payments/request-origin";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { enforceRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { getAuthenticatedUser } from "../account-auth";
import { hashIdentityToken, userProjectToken } from "../identity-tokens";
import { fundingKeyRing } from "./billkey-vault";
import { getPlatformLegalSettings } from "../platform-legal/repository";
import { homeFooterBusiness } from "../platform-legal/footer";
import { fundingChargeMode, fundingFeeBps, fundingFirstPayoutBps, fundingMaxGoal, fundingRealEnabled, fundingSellerModel } from "./config";
import type { OperatorInfo } from "./domain";
import { nicepayFundingPayments, nicepayPayouts } from "./nicepay-port";
import { FakeFundingPayments, FakePayouts, manualPayouts } from "./ports";
import { FundingError, type FundingDeps } from "./service";
import { MemoryFundingStore, SupabaseFundingStore, type FundingStore } from "./store";

/*
 * /api/funding/** · /plan/funding/** 가 같이 쓰는 서버 쪽 연결(lib/connect/server.ts 와 같은 방식).
 *   저장소  운영은 DB(서비스 역할). 합성 미리보기(이 Mac · DB 없음)에서만 서버 메모리. 그 밖에 DB 가 없으면 저장소 없음 = 꺼짐.
 *           표가 아직 없으면(운영 미적용) available() false = 꺼짐.
 *   결제    나이스페이 설정이 있으면(nicepayConfigured — 운영에서 sandbox 면 false) 실제 포트. 합성 미리보기에서만 가짜 포트. 그 밖에는 없음(참여를 받지 않는다).
 *   지급    직접 판매(direct — 기본)는 운영자 직접 이체(manual — 바깥 호출 없음). 중개형(broker — 지급대행 계약 뒤)은 나이스페이 지급대행 포트(합성 미리보기는 가짜).
 *   파는 곳 오늘창업 사업자 정보는 지금 사업자 정보 표(lib/platform-legal — 바닥글과 같은 값)를 읽기만 한다(fundingOperator). 쓰지 않는다.
 *   열쇠    빌링키 봉인은 CONNECT_VAULT_KEY(lib/funding/billkey-vault.ts). 합성 미리보기에서 열쇠가 없으면 프로세스 안 임시 열쇠.
 * 스위치(FUNDING_REAL_ENABLED)가 꺼져 있으면 fundingDeps() 가 null — 길은 404, 화면은 notFound.
 */
const memory = globalThis as typeof globalThis & { __fundingPreview?: { store: MemoryFundingStore; payments: FakeFundingPayments; payout: FakePayouts; offsetMs: number } };
const preview = () => serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled();

function previewParts() {
  return (memory.__fundingPreview ??= { store: new MemoryFundingStore(), payments: new FakeFundingPayments(), payout: new FakePayouts(), offsetMs: 0 });
}

/**
 * 합성 미리보기 전용 시계 — 마감 · 청약철회 기간을 화면으로 확인하려고 펀딩 시계만 앞으로 돌린다(/api/dev/synthetic-funding-clock).
 * 운영(DB 있음 · 합성 미리보기 아님)에서는 false 를 돌려주고 아무것도 바꾸지 않는다.
 */
export function advancePreviewFundingClock(days: number): boolean {
  if (!preview() || !Number.isInteger(days) || days < 0 || days > 60) return false;
  previewParts().offsetMs += days * 86_400_000;
  return true;
}

function store(): FundingStore | null {
  const supabase = getServerSupabase();
  if (supabase) return new SupabaseFundingStore(supabase);
  return preview() ? previewParts().store : null;
}

let previewRing: ReturnType<typeof fundingKeyRing> | null = null;

/** 파는 곳(오늘창업) 표시 정보 — 첫 화면 바닥글과 같은 사업자 정보 표에서 읽기만 한다. 신고번호는 '신고 완료'일 때만 */
export async function fundingOperator(): Promise<OperatorInfo | null> {
  const settings = await getPlatformLegalSettings().catch(() => null);
  if (!settings) return null;
  const b = homeFooterBusiness(settings);
  return {
    name: b.operatorName, representative: b.representativeName, bizNo: b.businessRegistrationNumber,
    mailOrderNo: b.mailOrderStatus === "reported" ? b.mailOrderSalesNumber : "", address: b.businessAddress, contact: [b.supportPhone, b.supportEmail].filter(Boolean).join(" · "),
  };
}

export async function fundingDeps(): Promise<FundingDeps | null> {
  if (!fundingRealEnabled()) return null;
  const db = store();
  if (!db || !(await db.available().catch(() => false))) return null;
  const isPreview = preview();
  const ring = (await fundingKeyRing()) ?? (isPreview ? await (previewRing ??= import("../agent/vault-sealed/crypto").then((m) => m.ephemeralKeyRing())) : null);
  return {
    store: db,
    payments: nicepayConfigured() ? nicepayFundingPayments : isPreview ? previewParts().payments : null,
    payout: fundingSellerModel() === "direct" ? manualPayouts : isPreview ? previewParts().payout : nicepayPayouts,
    ring,
    feeBps: fundingFeeBps(),
    mode: fundingChargeMode(),
    model: fundingSellerModel(),
    firstPayoutBps: fundingFirstPayoutBps(),
    maxGoal: fundingMaxGoal(),
    operator: await fundingOperator(),
    now: isPreview ? () => new Date(Date.now() + previewParts().offsetMs) : () => new Date(),
    newId: () => randomUUID(),
  };
}

/** 로그인한 계정과 주인 해시 — 대화 · 대행과 같은 해시(lib/agent/remote/server.ts agentIdentity 와 같은 계산). AI 모듈을 들이지 않으려고 여기서 바로 계산한다 */
export async function fundingIdentity(): Promise<{ userId: string; ownerHash: string } | null> {
  const user = await getAuthenticatedUser().catch(() => null);
  return user ? { userId: user.id, ownerHash: hashIdentityToken(userProjectToken(user.id)) } : null;
}

export const NO_STORE = { "Cache-Control": "private, no-store, max-age=0" };
export const notFound = () => Response.json({ error: "NOT_FOUND" }, { status: 404, headers: NO_STORE });

/** 길 공통 — 스위치 · 교차 사이트(쓰기) · 로그인 · 속도 제한. 통과하면 deps 와 계정 해시 */
export async function fundingRoute(request: Request, options: { write: boolean; limit: number; bucket: string; login?: boolean }) {
  const deps = await fundingDeps();
  if (!deps) return { response: notFound() } as const;
  if (options.write && !isPaymentSameOrigin(request)) return { response: Response.json({ error: "ORIGIN_NOT_ALLOWED" }, { status: 403, headers: NO_STORE }) } as const;
  const identity = await fundingIdentity();
  if (options.login !== false && !identity) return { response: Response.json({ error: "ACCOUNT_LOGIN_REQUIRED", message: "로그인한 뒤에 할 수 있어요" }, { status: 401, headers: NO_STORE }) } as const;
  const limited = await enforceRateLimit(`funding-${options.bucket}`, request, { limit: options.limit, windowMs: 60_000 });
  if (limited) return { response: limited } as const;
  return { deps, ownerHash: identity?.ownerHash ?? null } as const;
}

/** 운영자 길 — 관리자 세션(지금 환불 화면과 같은 hasAdminSession("support")) */
export async function fundingAdminRoute(request: Request) {
  const deps = await fundingDeps();
  if (!deps) return { response: notFound() } as const;
  if (request.method !== "GET" && !isPaymentSameOrigin(request)) return { response: Response.json({ error: "ORIGIN_NOT_ALLOWED" }, { status: 403, headers: NO_STORE }) } as const;
  if (!(await hasAdminSession("support"))) return { response: Response.json({ error: "ADMIN_AUTH_REQUIRED" }, { status: 401, headers: NO_STORE }) } as const;
  return { deps } as const;
}

/** 서비스 오류 → 응답(문제 목록은 그대로, 그 밖의 오류는 일반 글 — 내부 글 · 비밀은 싣지 않는다) */
export function fundingErrorResponse(error: unknown) {
  if (error instanceof FundingError) return Response.json({ error: error.code, message: error.message, ...(error.problems.length ? { problems: error.problems } : {}) }, { status: error.status, headers: NO_STORE });
  console.error("[funding] failed", error instanceof Error ? error.message.split(":")[0] : "unknown");
  return Response.json({ error: "FUNDING_FAILED", message: "잠시 뒤 다시 시도해 주세요" }, { status: 500, headers: NO_STORE });
}
