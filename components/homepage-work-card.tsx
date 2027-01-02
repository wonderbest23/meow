"use client";

import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { koreanText } from "../lib/client/user-error";
import { LOCALE_TAGS, type Locale } from "../lib/i18n";
import { useLocale, useT } from "../lib/i18n/client";
import { trackFunnel } from "../lib/funnel/client";
import { HOMEPAGE_FIX_MAX, homepageWorkDoor, type HomepageWorkKind } from "../lib/landing/homepage-work";
import { nativePlatform } from "../lib/native-app";
import { homepageHref } from "../lib/plan-builder/journey";
import { normalizePurchaseDomain, registrarOf, validateRegistrant } from "../lib/landing/domain-purchase";
import type { HomepageWorkView } from "../lib/payments/homepage-work-orders";
import { HOMEPAGE_MAKE_ADDRESS_AMOUNT, HOMEPAGE_CARE_FIX_COUNT, HOMEPAGE_CARE_PRODUCT_AMOUNT, HOMEPAGE_MAKE_FIX_COUNT, HOMEPAGE_MAKE_PRODUCT_AMOUNT } from "../lib/payments/domain";
import { AppButton } from "./app-button";
import { ConsentList } from "./consent-list";
import { FieldError, FieldHelp, FieldLabel, TextArea, TextField } from "./app-field";
import { DomainRegistrantFields, NO_REGISTRANT } from "./domain-registrant-fields";
import styles from "./homepage-work-card.module.css";

/*
 * 홈페이지 제작 · 홈페이지 관리 — 홈페이지 화면의 손님 쪽(2026-12-28 사장님 "이 값으로 시작" · "제작이면 그냥 제작이지 뭔 밑에 설명을").
 *   HomepageWorkStatus — 화면 맨 위 한 칸: 만드는 중 → 다 만들었어요(공개 · 고쳐 주세요) → 내 주소 정하기 → 고치는 중
 *   HomepageWorkDoor   — 다른 화면(계획서 끝 · 문의 목록)에서 그 칸으로 가는 한 줄: 상품 이름 · 값
 *   HomepageWorkOffer  — 접는 칸 안: 맡기기 · 관리(값은 웹에서만. 앱 안에서는 값 · 사는 길을 보이지 않는다)
 * 제목 하나 · 설명은 한 줄까지 · 채운 단추 하나(lib/look/tidy.json). 할 수 있는지는 서버(app/api/plan/homepage-work)가 정하고 화면은 그 답만 그린다.
 */
type T = ReturnType<typeof useT>;
const won = (t: T, value: number) => t("homepage.work.won", { n: value.toLocaleString("ko-KR") });
const day = (iso: string, locale: Locale) => new Date(iso).toLocaleDateString(LOCALE_TAGS[locale], { timeZone: "Asia/Seoul", month: "long", day: "numeric" });

type Post = (body: Record<string, unknown>) => Promise<string | null>;
export type HomepageWorkState = { view: HomepageWorkView | null; post: Post };

/** publishedAt — 공개할 때마다 다시 읽는다(공개 = 만들기가 끝남. 어느 단추로 공개해도 같게) */
export function useHomepageWork(planId: string | null, publishedAt: string | null): HomepageWorkState {
  const t = useT();
  const [view, setView] = useState<HomepageWorkView | null>(null);
  useEffect(() => {
    if (!planId) { setView(null); return; }
    let alive = true;
    fetch(`/api/plan/homepage-work?planId=${encodeURIComponent(planId)}`, { cache: "no-store" })
      .then(response => (response.ok ? response.json() : null))
      .then((data: HomepageWorkView | null) => { if (alive && data) setView(data); })
      .catch(() => { /* 못 읽으면 이 칸 없이 예전 화면 그대로 */ });
    return () => { alive = false; };
  }, [planId, publishedAt]);
  /** 보내고 새 상태로 — 돌려주는 값은 보일 오류(없으면 null) */
  const post = useCallback<Post>(async body => {
    try {
      const response = await fetch("/api/plan/homepage-work", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ planId, ...body }) });
      const data = await response.json().catch(() => null) as (HomepageWorkView & { error?: { message?: string } }) | null;
      if (!response.ok || !data) return koreanText(data?.error?.message, t("homepage.work.failed"));
      setView(data);
      return null;
    } catch { return t("homepage.work.offline"); }
  }, [planId, t]);
  return { view, post };
}

function FixForm({ left, post, onClose }: { left?: number; post: Post; onClose?: () => void }) {
  const t = useT();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    /* 단추를 꺼 두지 않는다 — 비운 채 누르면 아래 도움말이 그대로 빨갛게 답한다 */
    if (text.trim().length < 5) { setError(t("homepage.work.fix.help")); return; }
    setSending(true); setError("");
    const failed = await post({ action: "fix", text });
    setSending(false);
    if (failed) setError(failed); else setText("");
  };
  return <form className={styles.form} onSubmit={submit}>
    <FieldLabel>
      <span>{t("homepage.work.fix.label")}{left ? <> <small>{t("homepage.work.fix.left", { n: left })}</small></> : null}</span>
      <TextArea rows={4} maxLength={HOMEPAGE_FIX_MAX} placeholder={t("homepage.work.fix.placeholder")} value={text} onChange={event => setText(event.target.value)} aria-invalid={error ? true : undefined} aria-describedby="homepage-fix-help" />
    </FieldLabel>
    {error ? <FieldError id="homepage-fix-help" role="alert">{error}</FieldError> : <FieldHelp id="homepage-fix-help">{t("homepage.work.fix.help")}</FieldHelp>}
    <div className={styles.actions}>
      <AppButton type="submit" variant={onClose ? "primary" : "secondary"} loading={sending}>{t("homepage.work.send")}</AppButton>
      {onClose ? <AppButton variant="secondary" disabled={sending} onClick={onClose}>{t("homepage.work.close")}</AppButton> : null}
    </div>
  </form>;
}

function AddressForm({ post, alertMissing }: { post: Post; alertMissing: boolean }) {
  const t = useT();
  const [address, setAddress] = useState("");
  const [registrant, setRegistrant] = useState(NO_REGISTRANT);
  const [consents, setConsents] = useState<Record<string, boolean>>({});
  const registrar = registrarOf(normalizePurchaseDomain(address));
  const agreed = Boolean(consents.agreed), alerts = Boolean(consents.alerts);
  const [asked, setAsked] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (sending) return;
    setAsked(true); setError("");
    const domain = normalizePurchaseDomain(address), who = validateRegistrant(registrant);
    if (!domain) { setError(t("homepage.work.address.invalid")); return; }
    if (!who.ok) { setError(who.message); return; }
    if (!agreed) return;
    setSending(true);
    const failed = await post({ action: "address", domain, registrant: who.value, agreed, ...(alerts ? { alerts } : {}) });
    setSending(false);
    if (failed) setError(failed);
  };
  return <form className={styles.form} onSubmit={submit}>
    <FieldLabel><span>{t("homepage.work.address.label")}</span><TextField inputMode="url" autoCapitalize="none" autoCorrect="off" spellCheck={false} placeholder="mybrand.kr" value={address} onChange={event => {
      // 끝자리가 바뀌면 정보를 받는 곳이 바뀐다 — 앞서 한 동의는 다른 곳에 대한 것이라 다시 받는다
      if (registrarOf(normalizePurchaseDomain(event.target.value)) !== registrar) setConsents(now => ({ ...now, agreed: false }));
      setAddress(event.target.value);
    }} /></FieldLabel>
    <DomainRegistrantFields value={registrant} onChange={setRegistrant} />
    {/* 등록기관에 명의자 정보를 넘기는 동의 — 서버도 이 값이 없으면 받지 않는다 */}
    <ConsentList missing={asked} items={[
      { key: "agreed", label: t("homepage.work.address.agree"), href: "/privacy", note: t(`domain.registrar.${registrar}`) },
      ...(alertMissing ? [{ key: "alerts", label: t("homepage.work.address.alerts"), required: false }] : []),
    ]} values={consents} onChange={setConsents} />
    {error ? <FieldError role="alert">{error}</FieldError> : null}
    <AppButton type="submit" variant="primary" className={styles.wide} loading={sending}>{t("homepage.work.address.send")}</AppButton>
  </form>;
}

/** said — 손님이 적은 글(고칠 곳)을 그대로 보일 때 */
const Card = ({ title, note, said, children }: { title: string; note?: ReactNode; said?: boolean; children?: ReactNode }) => <section className={styles.status} data-homepage-work>
  <h3 className={styles.title}>{title}</h3>
  {note ? <p className={styles.note} data-said={said ? "" : undefined}>{note}</p> : null}
  {children}
</section>;

/** 관리에서 고친 뒤 아직 공개하지 않은 것이 있는지 */
const careFixed = (view: HomepageWorkView | null, publishedAt: string | null) => Boolean(view?.care?.fixes.every(item => item.doneAt) && view.care.fixes.some(item => !publishedAt || Date.parse(item.doneAt!) > Date.parse(publishedAt)));

export type HomepageWorkAsk = "publish" | "wait" | "answer" | null;
/**
 * 맨 위 칸이 지금 맡은 일 — 같은 일을 하는 단추를 한 화면에 둘 두지 않으려고 머리줄이 묻는다.
 *   publish  여기 공개 단추가 있다 → 머리줄 [공개하기]를 뺀다
 *   wait     만드는 중이라 서버가 공개를 받지 않는다 → 공개 단추가 어디에도 없다. 맡기기만 하고 시작 전이면 아직 손님 것이라 그대로 공개할 수 있다
 *   answer   이 칸이 답을 받는다(주소 정하기) → 머리줄 [공개하기]를 채우지 않는다
 */
export function homepageWorkAsks(view: HomepageWorkView | null, publishedAt: string | null): HomepageWorkAsk {
  const make = view?.make;
  if (make?.state === "making") return "wait";
  if (make?.state === "ready") return "publish";
  if (make?.addressOpen) return "answer";
  return careFixed(view, publishedAt) ? "publish" : null;
}

/** 화면 맨 위 — 지금 손님이 알아야 할 것 하나만. 할 일이 없으면 아무것도 그리지 않는다 */
export function HomepageWorkStatus({ state, busy, publishedAt, onPublish }: { state: HomepageWorkState; busy: boolean; publishedAt: string | null; onPublish: () => void }) {
  const t = useT();
  const [asking, setAsking] = useState(false);
  const { view, post } = state;
  const make = view?.make, care = view?.care;
  if (make?.state === "paid") return <Card title={t("homepage.work.paid.title")} note={t("homepage.work.paid.note")} />;
  if (make?.state === "making") {
    const fix = make.fixes.find(item => !item.doneAt);
    return fix ? <Card title={t("homepage.work.fixing")} note={fix.text} said /> : <Card title={t("homepage.work.making.title")} note={t("homepage.work.making.note")} />;
  }
  if (make?.state === "ready") return <Card title={t(make.fixes.length ? "homepage.work.fixed.title" : "homepage.work.ready.title")} note={t("homepage.work.ready.note")}>
    {asking && make.fixesLeft ? <FixForm left={make.fixesLeft} onClose={() => setAsking(false)} post={async body => { const failed = await post(body); if (!failed) setAsking(false); return failed; }} /> : <div className={styles.actions}>
      <AppButton variant="primary" disabled={busy} onClick={onPublish}>{t("homepage.work.publish")}</AppButton>
      {make.fixesLeft ? <AppButton variant="secondary" disabled={busy} onClick={() => setAsking(true)}>{t("homepage.work.fix.send")}</AppButton> : null}
    </div>}
  </Card>;
  if (make?.addressOpen) return <Card title={t("homepage.work.address.title")}><AddressForm post={post} alertMissing={Boolean(view?.alertMissing)} /></Card>;
  const fix = care?.fixes.find(item => !item.doneAt);
  if (fix) return <Card title={t("homepage.work.fixing")} note={fix.text} said />;
  if (careFixed(view, publishedAt)) return <Card title={t("homepage.work.fixed.title")} note={t("homepage.work.check")}><div className={styles.actions}><AppButton variant="primary" disabled={busy} onClick={onPublish}>{t("homepage.work.publish")}</AppButton></div></Card>;
  if (make?.address && !make.address.registered) return <Card title={t("homepage.work.address.registering")} note={make.address.domain} />;
  return null;
}

const Rows = ({ items }: { items: Array<[string, string]> }) => <dl className={styles.rows}>{items.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}</dl>;

/** 접는 칸 제목 — null 이면 이 칸 대신 예전 '전문가 상담' */
export function homepageWorkFold(view: HomepageWorkView | null, inApp: boolean, t: T): string | null {
  if (view?.care || (view?.careOffer && !inApp)) return t("homepage.work.care.fold");
  return view?.offer && !inApp ? t("homepage.work.make.fold") : null;
}

export const homepageWorkPrice = (amount: number, t: T) => won(t, amount);

/** 이름 옆 한 낱말 — 직접 만드는 홈페이지(무료)와 갈리게 '대행', 기간이 있는 관리는 '30일' */
export const homepageWorkTag = (kind: HomepageWorkKind, t: T) => t(kind === "make" ? "homepage.work.make.tag" : "homepage.work.care.month");

/** 계획서 끝 · 문의 목록의 한 줄 — 권할 것이 없으면(파는 날 전 · 이미 맡김 · 앱 안) 아무것도 그리지 않는다. 값과 들어 있는 것은 누른 자리에서 본다 */
export function HomepageWorkDoor({ planId, place }: { planId: string; place: "plan" | "inquiry" }) {
  const t = useT();
  const { view } = useHomepageWork(planId, null);
  const [inApp, setInApp] = useState<boolean | null>(null);
  useEffect(() => { setInApp(nativePlatform() !== null); }, []);
  const door = homepageWorkDoor(view, inApp), product = door?.kind;
  useEffect(() => { if (product) trackFunnel("paid_offer_view", { place, product }); }, [place, product]);
  if (!door) return null;
  return <Link className={styles.door} href={`${homepageHref(planId)}#hk-expert`} data-paid-offer={place} onClick={() => trackFunnel("paid_offer_click", { place, product: door.kind })}>
    <b>{t(door.kind === "make" ? "homepage.work.make.fold" : "homepage.work.care.fold")} <small>{homepageWorkTag(door.kind, t)}</small></b>
    <strong>{won(t, door.amount)}</strong>
    <ChevronRight size={18} aria-hidden="true" />
  </Link>;
}

export function HomepageWorkOffer({ state, planId, inApp }: { state: HomepageWorkState; planId: string; inApp: boolean }) {
  const t = useT(), locale = useLocale();
  const { view, post } = state;
  if (!view) return null;
  if (view.care || view.careOffer) {
    const care = view.care;
    return <div className={styles.offer}>
      {care ? <>
        <p className={styles.until}>{t("homepage.work.care.until", { day: day(care.until, locale), n: care.fixesLeft })}</p>
        {care.fixesLeft && !care.fixes.some(item => !item.doneAt) ? <FixForm post={post} /> : null}
      </> : null}
      {view.careOffer && !inApp ? <>
        <p className={styles.price}>{won(t, HOMEPAGE_CARE_PRODUCT_AMOUNT)}<small>{t("homepage.work.care.month")}</small></p>
        <Rows items={[[t("homepage.work.fix"), t("homepage.work.times", { n: HOMEPAGE_CARE_FIX_COUNT })], [t("homepage.work.care.auto"), t("homepage.work.care.none")]]} />
        <AppButton href={`/plan/pay?product=homepage-care&planId=${encodeURIComponent(planId)}`} variant="secondary" className={styles.wide}>{t(care ? "homepage.work.care.more" : "homepage.work.care.buy")}</AppButton>
      </> : null}
    </div>;
  }
  return <div className={styles.offer}>
    <h3 className={styles.look}>{t("homepage.work.make.look")} <small>{t("sample.mark")}</small></h3>
    <img className={styles.shot} src="/samples/homepage-make.webp" alt={t("homepage.work.make.alt")} width={600} height={480} loading="lazy" />
    <p className={styles.price}>{won(t, HOMEPAGE_MAKE_PRODUCT_AMOUNT)}<small>{t("homepage.work.make.once")}</small></p>
    <Rows items={[
      [t("homepage.work.make.address"), t("homepage.work.make.address.value")],
      [t("homepage.work.make.search"), t("homepage.work.make.search.value")],
      [t("homepage.work.make.inquiry"), t("homepage.work.make.inquiry.value")],
      [t("homepage.work.fix"), t("homepage.work.times", { n: HOMEPAGE_MAKE_FIX_COUNT })],
      [t("homepage.work.make.cancel"), t("homepage.work.make.cancel.value")],
      [t("homepage.work.make.next"), t("homepage.work.make.next.value", { price: won(t, HOMEPAGE_MAKE_ADDRESS_AMOUNT) })],
    ]} />
    <AppButton href={`/plan/pay?product=homepage-make&planId=${encodeURIComponent(planId)}`} variant="secondary" className={styles.wide}>{t("homepage.work.make.buy")}</AppButton>
  </div>;
}
