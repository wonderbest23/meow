"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { loadNicepaySdk } from "../../../lib/payments/nicepay-sdk";
import { nativePlatform } from "../../../lib/native-app";
import { AlertCircle, ChevronRight, LogIn, Unlock } from "lucide-react";
import styles from "./PlanCheckout.module.css";
import { ConsentList } from "../../../components/consent-list";
import { payBackHref } from "../../../lib/plan-builder/journey";
import { Spinner } from "../PlanLoading";
import { DOMAIN_PRODUCT_AMOUNT, DOMAIN_PURCHASE_PRODUCT_AMOUNT, DOMAIN_PURCHASE_REGISTRATION_AMOUNT, HOMEPAGE_CARE_DAYS, HOMEPAGE_CARE_FIX_COUNT, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_CARE_PRODUCT_NAME, HOMEPAGE_MAKE_ADDRESS_AMOUNT, HOMEPAGE_MAKE_FIX_COUNT, HOMEPAGE_MAKE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_PRODUCT_NAME } from "../../../lib/payments/domain";
import { HOMEPAGE_WISH_MAX } from "../../../lib/landing/homepage-work";
import { normalizePurchaseDomain, validateRegistrant } from "../../../lib/landing/domain-purchase";
import { DomainRegistrantFields, NO_REGISTRANT } from "../../../components/domain-registrant-fields";
import { DocLink } from "../../../components/doc-sheet";
import { hydrateFromServer, isSamplePlan, lastHydrationFailed } from "../../../lib/plan-builder/plan-store";
import { MISSING_BUSINESS_TITLE } from "../../../lib/plan-builder/missing-business";
import { fetchWithTimeout, koreanText } from "../../../lib/client/user-error";
import { phoneFrameHost } from "../../../lib/client/phone-frame";
import { AppButton } from "../../../components/app-button";
import { FieldError, FieldHelp, FieldLabel, TextArea, TextField } from "../../../components/app-field";

type Phase = "idle" | "preparing" | "opening" | "error";

/** 결제 전 필수 확인(계좌이체 주문과 같은 항목). 서버(/api/payments/plan/prepare)도 모두 true인지 확인한다. */
const AGREEMENT_KEYS = ["service", "privacy", "aiLimitations", "refund", "digitalSupply", "personalizedDigitalNoRefund"] as const;
type Agreements = Record<(typeof AGREEMENT_KEYS)[number], boolean>;
const NO_AGREEMENTS: Agreements = { service: false, privacy: false, aiLimitations: false, refund: false, digitalSupply: false, personalizedDigitalNoRefund: false };

/** 상품별 제공 시점. 카드 결제는 승인 즉시 열린다(계좌이체처럼 관리자 확인을 기다리지 않는다). */
const SUPPLY = {
  domain: "결제가 승인되면 바로 도메인 연결 기능이 열리고 1년 호스팅 기간이 시작돼요.",
  "domain-purchase": "결제가 승인되면 1년 호스팅 기간이 시작되고, 아래 명의자 이름으로 도메인을 등록해 연결 준비를 마칩니다(.com 은 보통 몇 분, .kr·.co.kr 은 영업일 1~2일).",
  "homepage-make": "결제가 승인되면 담당자가 만들기 시작하고, 다 만들면 알려 드려요. 주소(도메인)는 완성된 홈페이지를 공개한 뒤 이용자 명의로 등록해요.",
  "homepage-care": `결제가 승인되면 바로 ${HOMEPAGE_CARE_DAYS}일 관리가 시작돼요(이미 관리받는 중이면 끝나는 날부터 이어져요).`,
} as const;

declare global {
  interface Window {
    AUTHNICE?: { requestPay: (options: Record<string, unknown>) => void };
  }
}

/**
 * 결제 시작 화면 — 파는 것은 홈페이지에 붙이는 것뿐이다: 내 도메인 · 대신 만들기 · 한 달 관리(2026-12-27 사업계획서 무료).
 * 주문번호·금액은 서버가 정하고(/api/payments/plan/prepare), 여기서는 결제창만 연다.
 * 승인은 returnUrl(/api/payments/plan/return)에서 서버가 처리한다.
 */
export default function PlanCheckout({ receiptByEmail = false, homepageWork = false }: { receiptByEmail?: boolean; /** 대신 만들기 · 한 달 관리를 지금 파는지 — 서버가 정한다(약관을 알린 날부터) */ homepageWork?: boolean }) {
  // 어느 사업의 홈페이지에 붙는 결제인지
  const params = useSearchParams();
  const planId = params.get("planId") ?? "";
  const planType = params.get("planType") ?? "";
  /*
   * 도메인이 아닌 상품(사업계획서 2026-12-27 · 묶음과 홈페이지 2026-12-05 · 다시 생성과 토큰 2026-11-30)은 판매를 마쳤다.
   * 예전 링크로 오면 결제 화면을 보이지 않고 그 사업 화면으로 돌려보낸다(서버도 받지 않는다).
   */
  const isDomain = params.get("product") === "domain";
  /* 도메인 구매 대행 — 살 주소(domain)가 함께 온다 */
  const isDomainPurchase = params.get("product") === "domain-purchase";
  const purchaseDomain = isDomainPurchase ? normalizePurchaseDomain(params.get("domain") ?? "") : null;
  const isMake = homepageWork && params.get("product") === "homepage-make";
  const isCare = homepageWork && params.get("product") === "homepage-care";
  const closedProduct = !isDomain && !isDomainPurchase && !isMake && !isCare;
  const product = isDomainPurchase ? "domain-purchase" : isMake ? "homepage-make" : isCare ? "homepage-care" : "domain";
  const COPY: Record<typeof product, { title: string; desc: string; price: number; unit: string }> = {
    domain: { title: "내 도메인 연결하고 1년 호스팅", desc: "가비아 등에서 산 도메인(예: mybusiness.kr)을 이 홈페이지에 연결해요. 1년 동안 호스팅·보안 인증서·연결 관리를 맡아 드려요.", price: DOMAIN_PRODUCT_AMOUNT, unit: "홈페이지 1개 · 1년" },
    "domain-purchase": { title: purchaseDomain ? `${purchaseDomain} 사서 연결하기` : "도메인 구매하고 연결하기", desc: `원하는 주소를 이용자 명의로 등록하고 이 홈페이지에 연결해요. 첫해 등록비(${DOMAIN_PURCHASE_REGISTRATION_AMOUNT.toLocaleString("ko-KR")}원)와 1년 동안의 호스팅·보안 인증서·연결 관리가 포함돼요.`, price: DOMAIN_PURCHASE_PRODUCT_AMOUNT, unit: "주소 1개 · 1년" },
    "homepage-make": { title: HOMEPAGE_MAKE_PRODUCT_NAME, desc: `담당자가 사진·글·디자인을 다듬어 완성해 드려요. 내 주소 1년, 네이버·구글 등록 신청, 고치기 ${HOMEPAGE_MAKE_FIX_COUNT}번이 들어 있어요.`, price: HOMEPAGE_MAKE_PRODUCT_AMOUNT, unit: "홈페이지 1개 · 한 번만" },
    "homepage-care": { title: HOMEPAGE_CARE_PRODUCT_NAME, desc: `고칠 곳을 적으면 담당자가 고쳐요. ${HOMEPAGE_CARE_DAYS}일에 ${HOMEPAGE_CARE_FIX_COUNT}번이에요.`, price: HOMEPAGE_CARE_PRODUCT_AMOUNT, unit: `${HOMEPAGE_CARE_DAYS}일 · 자동 결제 없음` },
  };
  const copy = COPY[product];
  /* 머리줄 ← 와 같은 곳 — 도메인이면 그 사업의 홈페이지, 판매를 마친 상품이면 그 사업의 계획서 */
  const laterHref = payBackHref(params.get("product"), planId);
  const [phase, setPhase] = useState<Phase>("idle");
  const [agreements, setAgreements] = useState<Agreements>(NO_AGREEMENTS);
  const agreed = AGREEMENT_KEYS.every(key => agreements[key]);
  const agreedCount = AGREEMENT_KEYS.filter(key => agreements[key]).length;
  /* 아래 고정 결제 줄 — 동의 전에 누르면 동의 목록으로 데려가 알려 준다(예전엔 단추가 꺼져 있어 왜 안 눌리는지 몰랐다) */
  const consentRef = useRef<HTMLDivElement | null>(null);
  const [nudge, setNudge] = useState(false);
  // 부드러운 스크롤·다음 그림 기다리기는 화면이 가려진 탭 등에서 멈춘다 — 안내 글이 들어간 직후 바로 옮긴다
  const askAgree = () => { setNudge(true); window.setTimeout(() => consentRef.current?.scrollIntoView({ block: "start" }), 0); };
  const [message, setMessage] = useState<string | null>(null);
  /* 결제를 아직 열지 않아 거절된 경우 — 안내 옆에 고객센터 길을 붙인다(서버 오류 코드는 그대로 둔다) */
  const [paymentsClosed, setPaymentsClosed] = useState(false);
  /* 결제를 시작하지 못하면 초점을 안내 글로 — 아래 고정 줄의 글은 화면 낭독기·키보드 사용자가 놓쳤다(감사 2026-10-23) */
  const errorRef = useRef<HTMLParagraphElement | null>(null);
  useEffect(() => {
    if (phase === "error" && message) errorRef.current?.focus({ preventScroll: true });
  }, [phase, message]);
  /* 결제 안내 문자 받을 휴대폰(선택) — 비우면 계정 이메일로만 안내한다 */
  const [noticePhone, setNoticePhone] = useState("");
  const phoneDigits = noticePhone.replace(/[\s-]/g, "");
  const phoneInvalid = phoneDigits !== "" && !/^010\d{8}$/.test(phoneDigits);
  /* 대신 만들기 — 담당자가 연락할 번호는 꼭 받고, 바라는 점은 비워도 된다 */
  const phoneMissing = isMake && phoneDigits === "";
  const [wish, setWish] = useState("");
  /* 도메인 명의자 — 이용자 명의 등록에 필요(예전엔 결제 뒤 이메일로 받았다). .com 은 결제 직후 자동 등록 */
  const [registrant, setRegistrant] = useState(NO_REGISTRANT);
  const registrantCheck = isDomainPurchase ? validateRegistrant(registrant) : null;
  const [info, setInfo] = useState<{ payable: boolean; authenticated: boolean; unavailable?: boolean } | null>(null);
  const started = useRef(false);
  /* 결제 정보를 아예 받지 못함 — 예전엔 '확인하는 중…'에서 영원히 돌았다. 다시 확인 단추를 보인다 */
  const [infoFailed, setInfoFailed] = useState(false);
  const [infoAttempt, setInfoAttempt] = useState(0);
  /* 주소의 사업이 내 사업 목록에 있는지 — 목록을 못 불러왔으면 없다고 하지 않는다 */
  const [missingPlan, setMissingPlan] = useState(false);
  useEffect(() => {
    if (!planId || isSamplePlan(planId)) return;
    let alive = true;
    hydrateFromServer(false).then(state => {
      if (alive && !lastHydrationFailed() && !state.plans.some(plan => plan.id === planId)) setMissingPlan(true);
    }).catch(() => { /* 확인하지 못했으면 결제 화면을 그대로 둔다(서버가 결제 때 다시 확인한다) */ });
    return () => { alive = false; };
  }, [planId]);
  /*
   * 앱(아이폰·안드로이드) 안에서는 팔지 않는다 — 스토어 규칙상 앱 안에서는 카드 결제창을 띄울 수 없고, 앱에서 파는 상품은 없다(lib/payments/iap-products.ts).
   */
  const [inApp, setInApp] = useState(false);
  useEffect(() => { setInApp(nativePlatform() !== null); }, []);

  const router = useRouter();
  useEffect(() => {
    if (closedProduct) router.replace(laterHref);
  }, [closedProduct, laterHref, router]);
  useEffect(() => {
    let alive = true;
    setInfoFailed(false);
    fetchWithTimeout(`/api/plan/access?planType=${encodeURIComponent(planType)}&planId=${encodeURIComponent(planId)}`)
      /* 오류 응답(JSON 이어도)은 실패로 */
      .then((r) => { if (!r.ok) throw new Error("access"); return r.json(); })
      .then((d) => {
        if (alive) setInfo({ payable: d.payable, authenticated: d.authenticated, unavailable: d.unavailable === true });
      })
      .catch(() => {
        if (alive) { setInfo(null); setInfoFailed(true); }
      });
    return () => {
      alive = false;
    };
  }, [infoAttempt]);

  async function startPayment() {
    if (started.current || !agreed) return;
    if (phoneInvalid || phoneMissing) { setPhase("error"); setMessage(isMake ? "연락받을 휴대폰을 010으로 시작하는 11자리로 적어 주세요." : "휴대폰 번호를 010으로 시작하는 11자리로 적어 주세요. 비워 둬도 결제할 수 있어요."); return; }
    if (registrantCheck && !registrantCheck.ok) { setPhase("error"); setMessage(registrantCheck.message); return; }
    started.current = true;
    setPhase("preparing");
    setMessage(null);
    setPaymentsClosed(false);
    try {
      const res = await fetch("/api/payments/plan/prepare", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ planId, planType, product, ...(purchaseDomain ? { domain: purchaseDomain } : {}), ...(phoneDigits ? { noticePhone: phoneDigits } : {}), ...(isMake && wish.trim() ? { wish: wish.trim() } : {}), ...(registrantCheck?.ok ? { registrant: registrantCheck.value } : {}), terms: agreements }),
      });
      const data = (await res.json()) as {
        clientId?: string; sdkUrl?: string; orderId?: string; amount?: number; goodsName?: string; buyerEmail?: string | null;
        error?: string; message?: string;
      };
      if (!res.ok || !data.clientId || !data.orderId) {
        setPhase("error");
        setPaymentsClosed(data.error === "payments_unavailable" || data.error === "paid_launch_blocked");
        setMessage(koreanText(data.message, "결제를 시작하지 못했어요. 잠시 후 다시 시도해 주세요."));
        started.current = false;
        return;
      }

      await loadNicepaySdk(data.sdkUrl);
      /* 휴대폰 틀 안이면 맨 위 창의 결제창을 부른다(lib/payments/nicepay-sdk.ts 가 거기에 실었다) — 결제 뒤 돌아오는 주소도 맨 위 창에서 열린다 */
      const host = phoneFrameHost();
      if (!host.AUTHNICE) throw new Error("SDK_LOAD_FAILED");

      setPhase("opening");
      host.AUTHNICE.requestPay({
        clientId: data.clientId,
        method: "card",
        orderId: data.orderId,
        amount: data.amount,
        goodsName: data.goodsName,
        buyerEmail: data.buyerEmail ?? undefined,
        returnUrl: `${window.location.origin}/api/payments/plan/return`,
        fnError: (result: { errorMsg?: string; resultMsg?: string }) => {
          setPhase("error");
          setMessage(koreanText(result?.errorMsg ?? result?.resultMsg, "결제가 취소됐어요."));
          started.current = false;
        },
      });
    } catch {
      setPhase("error");
      setMessage("결제창을 여는 중 문제가 생겼어요. 잠시 후 다시 시도해 주세요.");
      started.current = false;
    }
  }

  if (closedProduct) return null;

  /* 결제 여부를 확인하지 못했으면 결제를 권하지 않는다 — 이미 산 사람이 두 번 결제하지 않게 */
  if (info?.unavailable && info.authenticated) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.icon} aria-hidden="true"><AlertCircle size={30} strokeWidth={1.8} /></div>
          <h1 className={styles.title}>결제 상태를 확인하지 못했어요</h1>
          <p className={styles.desc}>다시 결제하기 전에 잠시 후 확인해 주세요.</p>
          <AppButton type="button" variant="primary" className={styles.primary} onClick={() => window.location.reload()}>다시 확인하기</AppButton>
        </div>
      </div>
    );
  }

  if (info && !info.authenticated) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.icon} aria-hidden="true"><LogIn size={30} strokeWidth={1.8} /></div>
          <h1 className={styles.title}>로그인이 필요해요</h1>
                    <AppButton href={`/account?next=${encodeURIComponent(`/plan/pay?${params.toString()}`)}`} variant="primary" className={`${styles.primary} ${styles.nav}`}>로그인 · 회원가입<ChevronRight size={18} aria-hidden="true" /></AppButton>
        </div>
      </div>
    );
  }

  /*
   * 주소의 사업이 내 사업 목록에 없다(지웠거나 다른 계정 것) — '이미 열려 있어요'·결제 대신 다른 화면과 같은 말로.
   * 사업 번호(planId) 없이 들어온 경우도 같다 — 예전엔 '이 사업계획서는 이미 열려 있어요'가 떴다(감사 2026-10-23).
   * 잠긴 자물쇠가 열린 그림 대신 알림 그림을 쓴다(결제로 열린 게 아니다).
   */
  if (missingPlan || !planId) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.icon} aria-hidden="true"><AlertCircle size={30} strokeWidth={1.8} /></div>
          <h1 className={styles.title}>{MISSING_BUSINESS_TITLE}</h1>
          <p className={styles.desc}>결제는 진행되지 않았어요.</p>
          <AppButton href="/plan?view=all" variant="primary" className={`${styles.primary} ${styles.nav}`}>내 사업으로<ChevronRight size={18} aria-hidden="true" /></AppButton>
        </div>
      </div>
    );
  }


  if (isDomainPurchase && !purchaseDomain) {
    return (
      <div className={styles.page}>
        <div className={styles.card}>
          <div className={styles.icon} aria-hidden="true"><AlertCircle size={30} strokeWidth={1.8} /></div>
          <h1 className={styles.title}>살 주소를 먼저 골라 주세요</h1>
          <p className={styles.desc}>홈페이지 화면 아래 ‘내 도메인 연결’에서 원하는 주소(.com·.kr·.co.kr)가 비어 있는지 확인한 뒤 결제할 수 있어요.</p>
          <AppButton href={laterHref} variant="primary" className={`${styles.primary} ${styles.nav}`}>홈페이지로 돌아가기<ChevronRight size={18} aria-hidden="true" /></AppButton>
        </div>
      </div>
    );
  }

  /*
   * 지금 이 화면에서 결제할 수 없는 경우 — 결제 줄·결제 뒤 안내를 빼고 짧은 안내와 돌아가기만 둔다.
   * 앱에서 팔지 않는 상품(도메인)은 '다른 곳에서 사라'고 안내하지 않는다(App Store 3.1.1).
   */
  const paymentsOff = info !== null && !info.payable;
  const blocked = inApp || paymentsOff;
  return (
    <div className={styles.page}>
      <div className={styles.card}>
        {/* PC 에서는 왼쪽 칸(무엇을 사는지 · 값 · 제공 시점)과 오른쪽 칸(입력 · 동의)으로 나눠 한 화면에 들어오게 한다 — 한 줄로 쌓으면 1280×800 에서도 아래로 내려야 했다(대표 지적 2026-11-27) */}
        <div className={styles.summary}>
        {/* 맨 위 그림은 사는 것(여는 것)의 그림 하나 — 결제를 못 여는 때도 경고(!)로 바꾸지 않는다. 그 사정은 아래 결제 줄 자리의 안내가 말한다(손님 여정 3회차 점검 3위) */}
        <div className={styles.icon} aria-hidden="true"><Unlock size={30} strokeWidth={1.8} /></div>
        <h1 className={styles.title}>{copy.title}</h1>
        <p className={styles.desc}>{copy.desc}</p>

        {!inApp && <div className={styles.price}>
          {copy.price.toLocaleString("ko-KR")}원
          <span>{copy.unit} · 부가세 포함</span>
        </div>}
        {/* 결제 정보를 못 받았으면 알린다 — 예전엔 가격만 보이고 실패가 드러나지 않았다(점검 r41-A) */}
        {!inApp && infoFailed && <div className={styles.price} role="alert">
          <span>결제 정보를 확인하지 못했어요. 연결을 확인해 주세요.</span>
          <AppButton type="button" variant="secondary" className={styles.retry} onClick={() => setInfoAttempt((n) => n + 1)}>다시 확인하기</AppButton>
        </div>}

        {!blocked && <p className={styles.supply}><strong>제공 시점</strong>{SUPPLY[product]}</p>}
        {!blocked && <div className={`${styles.phone} ${styles.noticePhone}`}>
          <FieldLabel className={styles.phone}>
            {isMake ? <span>연락받을 휴대폰</span> : <span>결제 안내 받을 휴대폰 <small>(선택)</small></span>}
            <TextField type="tel" inputMode="numeric" autoComplete="tel" placeholder="01012345678" maxLength={13} value={noticePhone} onChange={event => setNoticePhone(event.target.value)} aria-invalid={phoneInvalid} aria-describedby="notice-phone-help" />
          </FieldLabel>
          {phoneInvalid ? <FieldError id="notice-phone-help">010으로 시작하는 11자리로 적어 주세요.</FieldError> : <FieldHelp id="notice-phone-help">{`${isMake ? "결제 완료 · 다 만들었을 때 알려 드려요" : "결제 완료 문자 1회"}${receiptByEmail ? " · 영수증은 가입한 이메일로도 가요" : ""}`}</FieldHelp>}
          {isMake ? <FieldLabel className={styles.phone}>
            <span>바라는 점 <small>(선택)</small></span>
            <TextArea rows={3} maxLength={HOMEPAGE_WISH_MAX} placeholder="예: 메뉴 사진을 크게, 전화 단추를 맨 위에" value={wish} onChange={event => setWish(event.target.value)} />
          </FieldLabel> : null}
        </div>}
        </div>
        {!blocked && (
          <section className={styles.terms} aria-label="결제 전 필수 확인">
            {isDomainPurchase ? <DomainRegistrantFields value={registrant} onChange={setRegistrant} /> : null}
            {/* 약관 동의 — 공용 동의 목록(동그란 체크·(필수)·›, 대표 요청 2026-10-16). 환불 제한처럼 꼭 읽어야 할 설명은 그 줄 아래에 그대로 */}
            <div ref={consentRef} className={styles.consentAnchor}>
            {nudge && !agreed ? <p className={styles.nudge} role="alert">필수 항목에 모두 동의해 주세요</p> : null}
            <ConsentList className={styles.consentList} allLabel="필수 항목 전체동의" items={[
              { key: "service", label: "이용약관 동의", href: "/terms" },
              { key: "privacy", label: "개인정보 수집·이용 동의", href: "/privacy" },
              { key: "aiLimitations", label: "인공지능·국외 처리 안내 확인", href: "/ai-notice" },
              { key: "refund", label: "취소·환불 기준 동의", href: "/refund" },
              { key: "digitalSupply", label: isMake || isCare ? "결제 즉시 서비스 제공 시작 확인" : "결제 즉시 디지털 콘텐츠 제공 시작 확인" },
              { key: "personalizedDigitalNoRefund", ...(product === "domain-purchase" ? (
                  { label: "도메인 구매·연결 환불 기준에 동의", note: <>도메인을 등록하기 전에는 전액 환불합니다. 등록한 뒤에는 첫해 등록비 {DOMAIN_PURCHASE_REGISTRATION_AMOUNT.toLocaleString("ko-KR")}원을 뺀 {DOMAIN_PRODUCT_AMOUNT.toLocaleString("ko-KR")}원에 연결·호스팅 환불 기준(연결 완료 후 7일 이내 전액, 그 뒤 남은 개월 수만큼 월할)을 적용합니다. 등록한 도메인은 이용자 명의이며, 환불하거나 해지해도 도메인은 이용자에게 남습니다. 등록을 위해 등록 명의자 이름·이메일·연락처·주소를 도메인 등록기관(.com 은 Cloudflare, Inc.(미국), .kr·.co.kr 은 ㈜가비아 등)에 제공하는 데 동의합니다.</> }
                ) : isMake ? (
                  { label: "대신 만들기 환불 기준에 동의", note: <>공개하기 전에는 전액 환불하고, 담당자가 만든 내용은 거두어 맡기기 전 모습으로 되돌립니다. 완성된 홈페이지를 공개하면 만들기가 끝난 것으로 보고, 그 뒤에는 만든 값을 단순 변심으로 환불하지 않습니다. 주소를 등록하기 전이면 주소 몫 {HOMEPAGE_MAKE_ADDRESS_AMOUNT.toLocaleString("ko-KR")}원을 환불하고, 등록한 뒤에는 연결·호스팅 몫({DOMAIN_PRODUCT_AMOUNT.toLocaleString("ko-KR")}원)만 환불합니다(7일 이내 전액, 그 뒤 남은 개월 수만큼). 약속한 내용과 다르면 고쳐 드리거나 환불합니다.</> }
                ) : isCare ? (
                  { label: "한 달 관리 환불 기준에 동의", note: <>관리 기간 안에는 쓰지 않은 고치기만큼 환불합니다(쓰지 않았으면 전액, 1번 썼으면 절반, {HOMEPAGE_CARE_FIX_COUNT}번 모두 썼으면 환불 없음). {HOMEPAGE_CARE_DAYS}일이 지나면 환불하지 않습니다. 자동으로 다시 결제되지 않습니다.</> }
                ) : (
                  { label: "도메인 연결 환불 기준에 동의", note: <>연결을 완료하기 전이나 연결 완료 후 7일 이내에는 전액 환불하고, 그 이후에는 남은 개월 수만큼 월할로 환불합니다(사용한 달은 한 달로 계산, 수수료 없음). 가비아 등에서 직접 구매한 도메인 등록비는 환불 대상이 아닙니다.</> }
                )) },
            ]} values={agreements} onChange={(next) => setAgreements({ ...NO_AGREEMENTS, ...next } as Agreements)} />
            </div>
            <p className={styles.disclaimer}>제공 자료는 사업 기획과 실행 준비를 돕는 초안이며 사업 성공, 수익, 투자 유치나 지원사업 선정을 보장하지 않습니다. <DocLink className={styles.infoLink} href="/business-info" title="판매자·사업자 정보">판매자·사업자 정보</DocLink></p>
          </section>
        )}

        {/* 결제 단추는 화면 아래에 늘 붙여 둔다(네이버페이처럼) — 동의 항목이 길어 단추를 찾으려면 한참 내려야 했다(대표 요청 2026-10-16) */}
        {blocked ? (
          <>
            {/* 결제를 아직 열지 않았을 때(출시 전·결제 설정 전) — '잠시 후 다시'는 기다리면 될 것처럼 읽혔다(감사 2026-10-23) */}
            <p className={styles.notice} role="status">{inApp ? "이 상품은 앱에서 결제할 수 없어요." : <>아직 결제를 열기 전이에요 · <Link href="/account/support">고객센터</Link></>}</p>
            <AppButton href={laterHref} variant="primary" className={`${styles.primary} ${styles.nav} ${styles.blockedBack}`}>돌아가기<ChevronRight size={18} aria-hidden="true" /></AppButton>
          </>
        ) : (
          <div className={styles.payBar} data-pay-bar>
            {/* 결제를 시작하지 못한 이유 — 아래 고정 줄 안에 보여야 눌렀는데 아무 일도 없는 것처럼 보이지 않는다 */}
            {message ? <p ref={errorRef} tabIndex={-1} className={styles.payBarError} role="alert">{message}{paymentsClosed ? <> <Link href="/account/support">고객센터</Link></> : null}</p> : null}
            <div className={styles.payBarInner}>
              <p className={styles.payBarNote}>{agreed ? "약관과 결제 내용을 확인했어요" : `필수 항목 ${agreedCount}/${AGREEMENT_KEYS.length} 동의`}</p>
              <AppButton
                type="button"
                variant="primary"
                className={styles.payBarButton}
                onClick={!agreed ? askAgree : startPayment}
                disabled={phase === "preparing" || phase === "opening" || (agreed && registrantCheck !== null && !registrantCheck.ok)}
              >
                {phase === "preparing" ? <><Spinner /> 결제 준비 중…</> : phase === "opening" ? <><Spinner /> 결제창을 여는 중…</> : `${copy.price.toLocaleString("ko-KR")}원 카드로 결제하기`}
              </AppButton>
            </div>
          </div>
        )}

        {blocked ? null : <>
          {/* 결제 뒤 직접 해야 할 일 */}
          <p className={styles.note}>
            {isMake ? "결제가 끝나면 홈페이지 화면에서 진행을 볼 수 있어요." : isCare ? "결제가 끝나면 홈페이지 화면에서 고칠 곳을 적어 주세요."
              : product === "domain" ? "결제가 끝나면 홈페이지 화면에서 가지고 있는 도메인의 www 주소를 넣고 ‘연결 시작’을 눌러요(홈페이지를 먼저 공개해야 해요). 도메인을 산 곳에서 안내대로 한 줄(CNAME)만 설정하면 보통 몇 분 안에 연결돼요."
              : "결제가 끝나면 적어 주신 명의자 이름으로 도메인을 등록해요(.com 은 보통 몇 분, .kr·.co.kr 은 영업일 1~2일). 진행 상황은 홈페이지 화면에서 볼 수 있어요."}
          </p>
        </>}
      </div>
    </div>
  );
}
