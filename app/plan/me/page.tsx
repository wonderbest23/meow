"use client";

import { Fragment, useEffect, useState, type ReactNode } from "react";
import { CircleAlert, CircleCheck, Copy, FolderOpen, Receipt, UserRound } from "lucide-react";
import { hydrateFromServer, lastHydrationFailed, isSamplePlan, loadState, type PlanState } from "../../../lib/plan-builder/plan-store";
import { businessEntryHref } from "../../../lib/plan-builder/business-hub";
import { planDisplayName } from "../../../lib/plan-builder/business-name";
import type { PaymentHistoryItem } from "../../../lib/payments/plan-orders";
import { displayOrderName, PAYMENT_STATUS_LABEL as STATUS_LABEL } from "../../../lib/payments/order-display";
import styles from "./PlanMe.module.css";
import { usePlanStage } from "../use-plan-stage";
import PlanLoading from "../PlanLoading";
import { EmptyState } from "../BusinessEmptyState";
import { loadAuthSession } from "../../../lib/client/auth-session";
import { apiMessage, userErrorMessage } from "../../../lib/client/user-error";
import { AppButton } from "../../../components/app-button";
import { TextArea } from "../../../components/app-field";
import { ScreenFail } from "../../../components/screen-state";
import { SIDE_LOGIN_LINE, TalkLoginGate } from "../../../components/talk-side-screen";
import { PLAN_VIEW_ALL } from "../MobileTabBar";
import { SubScreen } from "../my/SubScreen";
import { DeleteAccountRow, LogoutRow } from "./AccountActions";
import { MeCard, MeGroup, MeRow, ProfileLine } from "./MeRows";
import { ME_TITLE } from "./MeHead";
import { AiConsentRow } from "../../../components/ai-consent/AiConsentRow";
import { AccountConsents } from "../../../components/account-consents/AccountConsents";
import { useAccountProfile } from "../../../components/account-consents/use-account-profile";
import { usageBand } from "./usage-band";

/*
 * /plan/me — 마이페이지.
 *
 * 예전에는 레일의 계정 버튼이 /account로 나갔다. 그 화면은 옛 진단 퍼널의
 * 것이라 헤더도 흐름도 달라서 앱 밖으로 튕겨 나가는 느낌이었다.
 * 내 정보·내 사업·결제 내역을 셸 안에서 한 화면에 모은다.
 * 2026-12-06 참고 앱 '내 계정' 실측 모양으로 다시 지음(사장님: '참고 앱 것을 학습해서 바꿔 달라') — 하위 화면 틀(← 원 + 가운데 제목 · 회색 바탕, app/plan/my/SubScreen)
 *   → 계정 정보 카드 → 내 사업 → 결제 내역 → 동의 → 카드 밖 글자 줄(로그아웃 · 회원 탈퇴). 줄 부품: ./MeRows.tsx · 값: lib/measured/registry.json 의 account/*.
 *   결제 · 환불 · 탈퇴의 흐름 · 문구는 예전 그대로(모양만). #me-info · #me-business · #me-payments · #me-consents 닻 · ?to=consents 그대로.
 * 로그인 수단(카카오·애플) 표시·연결은 지금 서버가 알려 주지 않아(/api/auth/session 은 이메일만) 행을 두지 않는다 — 시안 문서에 적음.
 * 계정 정보(2026-12-06): 이름 · 전화번호는 우리가 실제로 가진 값만(간편 가입의 이름 · 진행 단계 안내에 등록한 번호, 가린 값) — 없으면 줄을 만들지 않는다.
 *   생년월일 · 사용 국가는 받지 않고, AI 학습 동의는 학습에 쓰지 않아서, 위치 약관은 위치 기능이 없어서 줄이 없다.
 * 2차 시안(사장님 2026-12-16 — 값 lib/look/sub-v2-account.json · 규칙 시험 scripts/rule-sub-v2-account.test.ts): 흰 바탕 · 강조색 파랑 하나.
 *   맨 위 프로필 구역(둥근 파란 기운 얼굴 + 이름 · 이메일 · 전화번호, 복사 단추 그대로) → 이용 상태는 파란 기운 띠 → 내 사업 · 결제 내역 요약 카드 둘(나란히)
 *   → 동의(제목 띠 + 줄 목록) → 로그아웃 · 회원 탈퇴 글자 줄. 사업 · 결제 줄이 있으면 그 묶음은 폭을 다 쓰고 목록을 그대로 보인다(감추지 않는다). 기능 · 글 · 자리(#me-*)는 그대로.
 * 동의(2026-12-06): 동의 종류 × 상태 × 바꾼 때를 한 표로(components/account-consents · lib/consent/account-consents.ts). 광고 알림의 수신거부 길이 여기(#me-consents).
 */

const BAD_STATUS = new Set(["canceled", "partial_canceled", "aborted", "expired", "failed"]);

/* 이용 상태 — 문서마다 결제하는 사람도 있다(모든 문서 / 결제한 문서 있음 / 없음 / 확인 못 함) */
const USAGE: Record<"all" | "some" | "unknown", { label: string; description: string; tone: "success" | "neutral" | "warning" }> = {
  all: { label: "모든 사업계획서 이용 중", description: "예전에 결제한 계획서를 그대로 열 수 있어요.", tone: "success" },
  some: { label: "예전에 결제한 사업계획서가 있어요", description: "그대로 열 수 있어요.", tone: "success" },
  unknown: { label: "확인하지 못했어요", description: "잠시 뒤 새로고침하면 다시 확인해요.", tone: "warning" },
};

type RefundInfo = { orderId: string; status: "received" | "processing" | "done" | "rejected"; adminNote?: string };

const REFUND_LABEL: Record<RefundInfo["status"], string> = {
  received: "환불 접수됨",
  processing: "환불 처리 중",
  done: "환불 완료",
  rejected: "환불 거절",
};

export default function PlanMePage() {
  /* usage — 모든 문서 / 결제한 문서 있음 / 무료 / 확인 못 함 */
  const [account, setAccount] = useState<{ authenticated: boolean; email: string | null; usage: "all" | "some" | "free" | "unknown" } | null>(null);
  /** 결제 내역을 불러오지 못함 — '결제 내역 없음'으로 보이지 않게 */
  const [paymentsFailed, setPaymentsFailed] = useState(false);
  const [payments, setPayments] = useState<PaymentHistoryItem[] | null>(null);
  const [state, setState] = useState<PlanState | null>(null);
  /* 서버 목록을 못 불러와 이 기기 저장본만 보이는지 — 그때 0개를 '사업 없음'이라고 하지 않는다 */
  const [plansStale, setPlansStale] = useState(false);
  /** orderId → 환불 요청 상태 */
  const [refunds, setRefunds] = useState<Record<string, RefundInfo>>({});
  const [refundsFailed, setRefundsFailed] = useState(false);
  /** 환불 사유 입력을 연 주문 */
  const [refundFor, setRefundFor] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refundBusy, setRefundBusy] = useState(false);
  const [refundMessage, setRefundMessage] = useState("");
  /* 승인 응답을 놓쳐 '승인 중'에 멈춘 카드 결제 — 결과 화면을 닫았어도 여기서 다시 확인한다 */
  const [recheckBusy, setRecheckBusy] = useState<string | null>(null);
  const [recheckMessage, setRecheckMessage] = useState<Record<string, string>>({});
  const recheck = async (orderId: string) => {
    setRecheckBusy(orderId);
    try {
      const response = await fetch("/api/payments/plan/reconcile", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId }) });
      const data = await response.json().catch(() => ({})) as { status?: string; reason?: string };
      if (data.status === "ok") {
        setPayments((current) => current?.map((item) => item.orderId === orderId ? { ...item, status: "done" } : item) ?? current);
        setRecheckMessage((current) => ({ ...current, [orderId]: "결제가 확인됐어요. 이제 바로 쓸 수 있어요." }));
      } else {
        setRecheckMessage((current) => ({ ...current, [orderId]: data.status === "fail" ? (data.reason ?? "완료되지 않은 결제예요.") : "아직 카드사 확인 중이에요. 잠시 뒤 다시 눌러 주세요. 다시 결제하지는 마세요." }));
      }
    } catch {
      setRecheckMessage((current) => ({ ...current, [orderId]: "확인하지 못했어요. 잠시 뒤 다시 눌러 주세요." }));
    } finally { setRecheckBusy(null); }
  };
  /** 로그인 확인 자체가 실패함 — 로그인 안내 대신 다시 시도 안내를 보인다 */
  const [loadFailed, setLoadFailed] = useState(false);
  /** 이메일 복사 결과 — 읽기 프로그램에도 알린다 */
  const [copied, setCopied] = useState("");
  /** 계정 정보 줄(이름 · 전화번호 — 가진 값만)과 동의 표가 함께 읽는 답 */
  const profile = useAccountProfile(account?.authenticated === true);
  const info = profile && profile !== "failed" ? profile.info : [];

  useEffect(() => {
    let alive = true;
    /*
     * 로그인 여부는 로그인 전용 주소(/api/auth/session)로 정한다 — 왼쪽 메뉴와 같은 곳.
     * 결제 정보(/api/plan/access)는 이용 상태 표시에만 쓰고, 그게 실패해도 로그인 안내로 바꾸지 않는다.
     */
    Promise.all([
      loadAuthSession(),
      fetch("/api/plan/access", { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null) as Promise<{ allAccess?: boolean; hasAnyPaid?: boolean; unavailable?: boolean } | null>,
    ])
      .then(([session, access]) => {
        if (!alive) return;
        const authenticated = !!session.authenticated;
        /* 문서마다 결제하는 사람도 있다 — 예전엔 '전체 이용권(paid)'만 봐서 결제한 사람에게도 '무료 구간'이라고 했다 */
        const usage = !access || access.unavailable ? "unknown" : access.allAccess ? "all" : access.hasAnyPaid ? "some" : "free";
        setAccount({ authenticated, email: session.email ?? null, usage });
        if (!authenticated) return;
        void fetch("/api/auth/payments", { cache: "no-store" })
          .then((r) => { if (!r.ok) throw new Error("payments unavailable"); return r.json(); })
          .then((data: { payments?: PaymentHistoryItem[] }) => alive && setPayments(data.payments ?? []))
          .catch(() => { if (alive) { setPayments([]); setPaymentsFailed(true); } });
        void fetch("/api/plan/refund", { cache: "no-store" })
          .then((r) => { if (!r.ok) throw new Error("refunds unavailable"); return r.json(); })
          .then((data: { requests?: RefundInfo[] }) => {
            if (!alive) return;
            const map: Record<string, RefundInfo> = {};
            for (const item of data.requests ?? []) map[item.orderId] = item;
            // 그사이 이 화면에서 접수한 요청은 남긴다(늦게 온 목록이 지우지 않게)
            setRefunds((current) => ({ ...current, ...map }));
            setRefundsFailed(false);
          })
          .catch(() => { if (alive) setRefundsFailed(true); });
      })
      .catch(() => alive && setLoadFailed(true));
    void hydrateFromServer().catch(() => loadState()).then((s) => { if (!alive) return; setState(s); setPlansStale(lastHydrationFailed()); });
    return () => {
      alive = false;
    };
  }, []);

  async function submitRefund(orderId: string) {
    const reason = refundReason.trim();
    if (reason.length < 5 || refundBusy) return;
    setRefundBusy(true);
    setRefundMessage("");
    try {
      const response = await fetch("/api/plan/refund", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, reason }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok || data === null) throw new Error(apiMessage(data, "환불 요청을 접수하지 못했어요. 잠시 후 다시 시도해 주세요."));
      setRefunds((current) => ({ ...current, [orderId]: { orderId, status: "received" } }));
      setRefundFor(null);
      setRefundReason("");
      setRefundMessage("환불 요청이 접수됐어요. 처리 결과는 이 화면에서 확인할 수 있어요.");
    } catch (error) {
      setRefundMessage(userErrorMessage(error, "환불 요청을 접수하지 못했어요. 잠시 후 다시 시도해 주세요."));
    } finally {
      setRefundBusy(false);
    }
  }

  /* 하위 화면 틀(← 원 + 가운데 제목) — 들어가는 동안(loading.tsx)과 같은 머리 */
  const frame = (children: ReactNode) => <SubScreen id="me" title={ME_TITLE} tone="white">{children}</SubScreen>;
  if (account === null && loadFailed) return frame(<ScreenFail line="계정 정보를 불러오지 못했어요. 연결을 확인한 뒤 새로고침해 주세요." />);
  if (account === null) return frame(<PlanLoading fill note="계정 정보를 불러오는 중…" />);
  if (!account.authenticated) return frame(<TalkLoginGate line={SIDE_LOGIN_LINE} next="/plan/me" />);

  /* 내 사업 — 예시 문서는 빼고, 최근에 손댄 순서로. 예전엔 옛 '사업 정보' 칸만 봐서 사업이 있어도 '없습니다'라고 했다 */
  const myPlans = (state?.plans ?? []).filter((plan) => !isSamplePlan(plan.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  /* 이용 상태 띠는 그 계정에 맞을 때만(결제 완료 계획서 주문 · 확인 실패) — 운영자 · 미리보기의 '모두 열림'만으로는 띠가 없다(./usage-band.ts) */
  const band = usageBand(account.usage, payments);
  const usage = band ? USAGE[band] : null;
  const copyEmail = async (email: string) => {
    try { await navigator.clipboard.writeText(email); setCopied("이메일을 복사했어요."); }
    catch { setCopied("복사하지 못했어요. 길게 눌러 직접 복사해 주세요."); }
  };

  /* 2차 시안 — 줄 목록이 없는 묶음(빈 칸 · 불러오는 중 · 못 불러옴 한 줄)은 요약 카드. 둘 다 그럴 때만 나란히 놓고, 목록이 있으면 폭을 다 쓴다 */
  const plansBrief = !myPlans.length && !plansStale;
  const paymentsBrief = !payments?.length;
  const UsageIcon = usage?.tone === "success" ? CircleCheck : CircleAlert;

  return frame(<div className={styles.page}>
    {/* 프로필 — 얼굴(꾸밈) → 이름 → 이메일(복사) → 전화번호(가진 값만) → 이용 상태 띠 */}
    <section id="me-info" className={styles.profile} aria-label={ME_TITLE}>
      <span className={styles.face} aria-hidden="true"><UserRound size={36} strokeWidth={1.6} /></span>
      {info.filter((row) => row.id === "name").map((row) => <ProfileLine key={row.id} kind="name" title={row.label} value={<span data-account-info={row.id}>{row.value}</span>} />)}
      <ProfileLine title="이메일" kind="email" value={account.email ?? "-"} action={account.email ? <AppButton type="button" variant="text" size="compact" className={styles.copy} aria-label="이메일 복사" title="이메일 복사" onClick={() => void copyEmail(account.email ?? "")}><Copy size={16} strokeWidth={1.8} aria-hidden="true" /></AppButton> : undefined}
        after={copied ? <p className={styles.profileNotice} role="status">{copied}</p> : undefined} />
      {info.filter((row) => row.id === "phone").map((row) => <ProfileLine key={row.id} kind="phone" title={row.label} value={<span data-account-info={row.id}>{row.value}</span>} />)}
      {band && <p className={styles.usage} data-usage={band} data-tone={band === "unknown" ? "danger" : usage!.tone}><UsageIcon size={20} strokeWidth={2} aria-hidden="true" /><span className={styles.srOnly}>이용 상태 </span>{usage!.label}</p>}
    </section>

    <div className={styles.pair} data-split={plansBrief && paymentsBrief ? "" : undefined}>
    <MeGroup id="me-business" title="내 사업" icon={<FolderOpen size={22} strokeWidth={1.8} />} look={plansBrief ? "summary" : undefined} aside={myPlans.length ? `사업 ${myPlans.length}개` : undefined}>
      {myPlans.length ? <MeCard>
        {myPlans.slice(0, 5).map((plan) => <PlanRow key={plan.id} plan={plan} />)}
        {/* 사업이 없으면 볼 목록도 없다 — 빈 목록으로 가는 줄을 두지 않는다(PC 점검 2026-10-24) */}
        <MeRow title="전체 보기" href={`/plan?view=${PLAN_VIEW_ALL}`} />
      </MeCard> : plansStale ? <MeCard>
        <p className={styles.notice} role="alert">사업 목록을 불러오지 못했어요. 새로고침해 다시 확인해 주세요.</p>
        <MeRow title="전체 보기" href={`/plan?view=${PLAN_VIEW_ALL}`} />
      </MeCard> : <EmptyState icon={FolderOpen} heading="p" size="compact" title="아직 시작한 사업이 없어요." actions={<AppButton href="/plan/chat?new=1" variant="secondary">새 대화로 시작하기</AppButton>} />}
    </MeGroup>

    <MeGroup id="me-payments" title="결제 내역" icon={<Receipt size={22} strokeWidth={1.8} />} look={paymentsBrief ? "summary" : undefined}>
        {payments === null ? <PlanLoading variant="compact" note="결제 내역을 불러오는 중…" /> : payments.length === 0 ? (
          paymentsFailed ? <p className={styles.notice} role="alert">결제 내역을 불러오지 못했어요. 새로고침해 주세요.</p> : <EmptyState icon={Receipt} heading="p" size="compact" title="아직 결제 내역이 없어요." />
        ) : <MeCard>{payments.map((item) => {
          const refund = refunds[item.orderId];
          return (
            <Fragment key={item.orderId}>
              <MeRow title={displayOrderName(item.orderName) || "-"}
                sub={`${item.amount.toLocaleString("ko-KR")}원 · ${new Date(item.paidAt ?? item.createdAt).toLocaleDateString("ko-KR")}`}
                /* 주문 상태 — 끝남은 검정, 취소 · 실패는 빨강, 그 밖은 회색(참고 앱 줄 오른쪽 값) */
                value={STATUS_LABEL[item.status] ?? item.status} tone={item.status === "done" ? "ink" : BAD_STATUS.has(item.status) ? "danger" : undefined}
                action={<>
                  {/* 환불이 끝나면 주문은 '환불됨'으로 바뀐다 — 그래도 요청 결과는 보여 준다 */}
                  {refund && !(refund.status === "done" && (item.status === "refunded" || item.status === "partial_canceled")) ? (
                    <span className={styles.rowValue} data-tone={refund.status === "rejected" ? "danger" : refund.status === "done" ? "ink" : undefined}>{REFUND_LABEL[refund.status]}</span>
                  ) : item.status === "confirming" ? (
                    <AppButton type="button" variant="soft" size="compact" className={styles.refundBtn} disabled={recheckBusy === item.orderId} onClick={() => void recheck(item.orderId)}>
                      {recheckBusy === item.orderId ? "확인 중…" : "결제 다시 확인"}
                    </AppButton>
                  ) : item.status !== "done" ? null : item.method === "APPLE_IAP" || item.method === "GOOGLE_IAP" ? (
                    /* 앱에서 결제한 주문은 스토어가 환불한다 — 여기서 접수하면 처리할 수 없다 */
                    <small className={styles.rowHint}>{item.method === "APPLE_IAP" ? "App Store에서 환불 신청" : "Google Play에서 환불 신청"}</small>
                  ) : refundsFailed ? (
                    /* 환불 상태를 못 읽었으면 '환불 요청'을 다시 보이지 않는다(이미 접수했을 수 있다) */
                    <small className={styles.rowHint}>환불 상태를 확인하지 못했어요</small>
                  ) : (
                    <AppButton type="button" variant="soft" size="compact" className={styles.refundBtn} aria-expanded={refundFor === item.orderId} onClick={() => { setRefundFor(refundFor === item.orderId ? null : item.orderId); setRefundReason(""); setRefundMessage(""); }}>
                      환불 요청
                    </AppButton>
                  )}
                </>}
                after={<>
                  {refund?.status === "rejected" && refund.adminNote ? <p className={styles.rowNotice}>사유: {refund.adminNote}</p> : null}
                  {recheckMessage[item.orderId] ? <p className={styles.rowNotice} role="status">{recheckMessage[item.orderId]}</p> : null}
                  {refundFor === item.orderId && (
                    <div className={styles.refundForm}>
                      <p className={styles.refundTitle}>환불 사유</p>
                      <p className={styles.refundGuide}>사업계획서 작성이 시작된 뒤에는 AI 작성 비용이 들어 단순 변심 환불은 되지 않아요.</p>
                      <TextArea
                        aria-label="환불 사유"
                        rows={3}
                        value={refundReason}
                        onChange={(event) => setRefundReason(event.target.value)}
                        placeholder="환불 사유를 적어 주세요(5자 이상)."
                        maxLength={1000}
                      />
                      <div className={styles.refundActions}>
                        <AppButton type="button" variant="soft" size="compact" className={styles.refundCancel} onClick={() => setRefundFor(null)}>취소</AppButton>
                        <AppButton type="button" variant="primary" size="compact" className={styles.refundSubmit} disabled={refundBusy || refundReason.trim().length < 5} onClick={() => void submitRefund(item.orderId)}>
                          {refundBusy ? "접수 중…" : "환불 요청 접수"}
                        </AppButton>
                      </div>
                    </div>
                  )}
                </>} />
            </Fragment>
          );
        })}</MeCard>}
      {refundMessage && <p className={styles.refundMessage} role="status">{refundMessage}</p>}
    </MeGroup>
    </div>

    {/* 동의 — 종류 × 상태 × 바꾼 때 한 표. AI 국외 이전 줄은 이미 있는 철회 · 다시 동의 줄 그대로(모든 손님). 2차 시안: 제목 띠 + 가는 선으로 나눈 줄 목록(모양은 이 화면 CSS 에서만) */}
    <MeGroup id="me-consents" title="동의">
      <AccountConsents ai={<AiConsentRow />} />
    </MeGroup>

    {/* 계정 정리 — 카드 밖 글자 줄: 로그아웃(검정) → 회원 탈퇴(빨강) */}
    <section id="me-danger" className={styles.plainGroup} aria-label="계정 정리">
      <LogoutRow look="plain" />
      <DeleteAccountRow email={account.email} look="plain" />
    </section>
  </div>);
}

/** 내 사업 한 줄 — 이름 · 수정한 날 · 오른쪽 단계(회색) · 줄 전체가 그 사업으로. 상태 이름은 내 사업 목록과 같은 함수로(usePlanStage(plan)) — 목록 '유지보수', 여기 '문서 완성'으로 달랐다(손님 여정 2026-11-30 2회차 장면 75 · 76) */
function PlanRow({ plan }: { plan: Parameters<typeof usePlanStage>[0] }) {
  const { label, tone } = usePlanStage(plan);
  const name = planDisplayName(plan);
  return <MeRow title={<span aria-label={`${name} 열기`}>{planDisplayName(plan)}</span>} sub={`${new Date(plan.updatedAt).toLocaleDateString("ko-KR", { month: "long", day: "numeric" })} 수정`}
    value={label} tone={tone === "success" ? "ink" : tone === "danger" ? "danger" : undefined} href={businessEntryHref(plan)} />;
}
