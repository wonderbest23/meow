"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Check } from "lucide-react";
import { finishNativePurchase, nativeManageSubs, nativePlatform, nativeRestoreSubs, nativeSubPrices, nativeSubscribe } from "../../../../lib/native-app";
import styles from "./subscription.module.css";

/*
 * 구독 시트 — 상품 고르기 → 자동 갱신 안내 동의 → 스토어 결제창 → 서버 확인 → (아이폰) 거래 마무리. 대입: 23 문서 C-11 요금제 시트 · PlanCheckout 앱 결제 순서.
 * 구매 복원 · 구독 관리(해지)는 늘 보인다(스토어 심사 규칙 — 자동 갱신 구독은 복원 · 해지 길과 갱신 안내가 있어야 한다).
 * 웹 브라우저에서는 결제 단추 대신 '앱에서 구독할 수 있어요'.
 */
type Product = { id: string; label: string; apple: string; google: string; googleBasePlan: string; period: string; priceLabel: string; perks: string[] };
type Current = { label: string; status: string; expiresAt: string | null; autoRenew: boolean } | null;
const post = (url: string, body: unknown) => fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("ko-KR", { year: "numeric", month: "long", day: "numeric" }) : "");

export function SubscriptionSheet() {
  const [products, setProducts] = useState<Product[] | null>(null);
  const [current, setCurrent] = useState<Current>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState("");
  const [prices, setPrices] = useState<Record<string, string>>({});
  const native = typeof window === "undefined" ? null : nativePlatform();

  const load = async () => {
    const res = await fetch("/api/payments/iap/subscription").catch(() => null);
    const json = res?.ok ? ((await res.json()) as { products: Product[]; current: Current }) : null;
    setProducts(json?.products ?? []);
    setCurrent(json?.current ?? null);
    setPicked((value) => value ?? json?.products[0]?.id ?? null);
    if (json?.products.length && nativePlatform()) {
      const ios = nativePlatform() === "ios";
      setPrices(await nativeSubPrices(json.products.map((product) => (ios ? product.apple : product.google))).catch(() => ({})));
    }
  };
  useEffect(() => { void load(); }, []);

  const confirm = async (receipt: { transactionId: string; jws?: string; purchaseToken?: string }) => {
    const res = await post("/api/payments/iap/subscription/complete", native === "ios" ? { platform: "ios", jws: receipt.jws } : { platform: "android", purchaseToken: receipt.purchaseToken }).catch(() => null);
    const json = res ? ((await res.json().catch(() => ({}))) as { finish?: string; message?: string }) : {};
    if (!res?.ok) return json.message ?? "구독을 확인하지 못했어요. 구매 복원을 눌러 주세요.";
    // 서버가 반영한 뒤에만 마무리(마무리 전에 끊겨도 다음에 다시 확인된다)
    if (native === "ios" && json.finish) await finishNativePurchase(json.finish).catch(() => undefined);
    return null;
  };

  const subscribe = async () => {
    const product = products?.find((item) => item.id === picked);
    if (!product || !agreed || busy || !native) return;
    setBusy(true); setLine("");
    try {
      const start = await post("/api/payments/iap/subscription", { product: product.id, terms: true });
      const json = (await start.json().catch(() => ({}))) as { appAccountToken?: string; message?: string };
      if (!start.ok || !json.appAccountToken) { setLine(json.message ?? "지금은 구독을 시작할 수 없어요."); return; }
      let receipt;
      try { receipt = await nativeSubscribe(product, json.appAccountToken); } catch { setLine("결제를 마치지 않았어요."); return; }
      const failed = await confirm(receipt);
      setLine(failed ?? "구독을 시작했어요.");
      await load();
    } finally { setBusy(false); }
  };

  const restore = async () => {
    if (busy || !native) return;
    setBusy(true); setLine("");
    try {
      const state = await fetch("/api/payments/iap/subscription").then((res) => res.json()).catch(() => ({})) as { appAccountToken?: string };
      const receipts = await nativeRestoreSubs(state.appAccountToken ?? "").catch(() => []);
      let restored = 0;
      for (const receipt of receipts) if (!(await confirm(receipt))) restored += 1;
      setLine(restored ? "구독을 복원했어요." : "복원할 구독이 없어요.");
      await load();
    } finally { setBusy(false); }
  };

  const chosen = products?.find((item) => item.id === picked);
  const priceOf = (product: Product) => prices[native === "ios" ? product.apple : product.google] ?? product.priceLabel;
  return <main className={styles.sheet} data-subscription-sheet="">
    <SubscriptionHead />
    {current ? <p className={styles.now} data-subscription-current="">{current.label} 이용 중 · {current.autoRenew ? `${day(current.expiresAt)}에 자동 갱신` : `${day(current.expiresAt)}까지 이용`}{current.status === "grace" ? " · 결제 수단을 확인해 주세요" : ""}</p> : null}
    {products === null ? <p className={styles.status} role="status">불러오는 중…</p>
      : products.length === 0 ? <p className={styles.status} role="status">구독 상품을 준비하고 있어요.</p>
      : <div className={styles.cards} role="radiogroup" aria-label="구독 고르기">
        {products.map((product) => <button key={product.id} type="button" role="radio" aria-checked={picked === product.id} className={styles.card} onClick={() => setPicked(product.id)} data-subscription-product={product.id}>
          <span className={styles.cardTop}><b>{product.label}</b><span className={styles.price}>{priceOf(product)}</span></span>
          {product.perks.length ? <ul className={styles.perks}>{product.perks.map((perk) => <li key={perk}><Check aria-hidden="true" strokeWidth={3} />{perk}</li>)}</ul> : null}
        </button>)}
      </div>}
    {chosen && !current ? <>
      <p className={styles.fine}>{chosen.period} {priceOf(chosen)}이(가) {native === "android" ? "Google Play" : "Apple ID"} 계정으로 청구돼요. 기간이 끝나기 24시간 전까지 해지하지 않으면 같은 가격으로 자동 갱신돼요. 해지는 언제든 구독 관리에서 할 수 있고, 남은 기간까지 이용할 수 있어요.</p>
      <label className={styles.agree}><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />자동 갱신 안내와 <Link href="/terms">이용약관</Link> · <Link href="/privacy">개인정보 처리방침</Link>에 동의해요</label>
      <button type="button" className={styles.cta} disabled={!native || !agreed || busy} onClick={() => void subscribe()} data-subscription-buy="">{native ? (busy ? "확인하는 중…" : "구독하기") : "앱에서 구독할 수 있어요"}</button>
    </> : null}
    <p className={styles.status} role="status">{line}</p>
    {native ? <div className={styles.links}>
      <button type="button" className={styles.link} onClick={() => void restore()} disabled={busy}>구매 복원</button>
      <button type="button" className={styles.link} onClick={() => void nativeManageSubs().catch(() => undefined)}>구독 관리</button>
    </div> : null}
  </main>;
}

/** 머리 — card_header_bar(44 칸 · 가운데 제목). 들어가는 동안(loading.tsx)에도 같은 머리 */
export function SubscriptionHead() {
  return <header className={styles.head}>
    <Link href="/plan/my" className={styles.back} aria-label="내 설정으로 돌아가기"><ArrowLeft size={24} aria-hidden="true" /></Link>
    <h1>구독</h1>
    <span className={styles.slot} aria-hidden="true" />
  </header>;
}
