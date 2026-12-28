"use client";

import { useCallback, useEffect, useState } from "react";
import { Hammer, RefreshCw } from "lucide-react";
import AdminNav from "../AdminNav";
import AdminLogin from "../AdminLogin";
import { askConfirm } from "../../../components/confirm-dialog";
import { HomepageKitPanel } from "../../../components/homepage-kit-panel";
import { LandingVisualBuilder } from "../../../components/landing-visual-builder";
import type { LandingDraft } from "../../../lib/landing/domain";
import { homepageWorkSms, type HomepageMakeState, type HomepageWork, type HomepageWorkKind } from "../../../lib/landing/homepage-work";
import styles from "../generation/page.module.css";
import own from "./makes.module.css";

type Order = {
  orderId: string; kind: HomepageWorkKind; paidAt: string; amount: number; phone: string | null; email: string | null; state: HomepageMakeState; until: string | null; work: HomepageWork; door: boolean; address: string | null; addressClosed: boolean;
  site: { name: string; live: string | null; customDomain: string | null } | null;
};
type Open = { order: Order; draft: LandingDraft; updatedAt: string; saved: boolean };

const API = "/api/admin/payments/homepage-work";
const day = (value: string) => new Date(value).toLocaleDateString("ko-KR", { timeZone: "Asia/Seoul", month: "long", day: "numeric" });
const date = (value: string) => new Date(value).toLocaleString("ko-KR", { timeZone: "Asia/Seoul", dateStyle: "medium", timeStyle: "short" });
/** 지금 사장님이 할 일 한 줄 */
function todo(order: Order): string {
  if (order.kind === "care") return order.door ? "고쳐 주세요" : "요청 기다리는 중";
  if (order.state === "paid") return "만들기 시작";
  if (order.state === "making") return order.work.fixes.some(fix => !fix.doneAt) ? "고쳐 주세요" : "만드는 중";
  if (order.state === "ready") return "손님 확인 중";
  if (order.addressClosed) return "끝남 · 주소 몫 환불";
  return !order.site?.customDomain ? "주소 연결 기다리는 중" : order.work.search?.at ? "끝남" : "검색 등록";
}

/** 사장님 손을 기다리는 주문 */
const waits = (order: Order) => order.state === "paid" || order.door || todo(order) === "검색 등록";

/*
 * 홈페이지 제작 · 홈페이지 관리 처리함(2026-12-28).
 * 순서: 만들기 시작 → 열어서 고치기 · 저장 → 다 만들었어요(손님에게 메일, 문자는 단추로) → 손님이 공개 → 주소(도메인 구매 화면) → 검색 등록.
 * 손님 초안은 만들거나 고칠 일이 있을 때만 열린다(서버 homepageDoorOpen).
 */
export default function HomepageMakesAdminPage() {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [login, setLogin] = useState(false);
  const [open, setOpen] = useState<Open | null>(null);
  const [editor, setEditor] = useState(false);

  /** 부르고 답을 돌려준다 — 못 하면 까닭을 보이고 null */
  const call = useCallback(async (url: string, init?: RequestInit) => {
    setBusy(true); setError("");
    try {
      const response = await fetch(url, { cache: "no-store", ...(init ? { ...init, headers: { "Content-Type": "application/json" } } : {}) });
      const data = await response.json();
      setLogin(response.status === 401);
      if (!response.ok) throw new Error(data.error?.message ?? "처리하지 못했어요");
      return data;
    } catch (e) { setError(e instanceof Error ? e.message : "처리하지 못했어요"); return null; }
    finally { setBusy(false); }
  }, []);
  const load = useCallback(async () => { const data = await call(API); if (data) setOrders(data.orders); }, [call]);
  useEffect(() => { void load(); }, [load]);
  const post = async (body: Record<string, unknown>) => { const data = await call(API, { method: "POST", body: JSON.stringify(body) }); if (data) setOrders(data.orders); return data as { mailed?: boolean } | null; };

  const openDraft = async (order: Order) => {
    setNotice("");
    const data = await call(`${API}?orderId=${encodeURIComponent(order.orderId)}`);
    if (data) setOpen({ order, draft: data.draft, updatedAt: data.updatedAt, saved: true });
  };
  const start = async (order: Order) => { if (await post({ action: "start", orderId: order.orderId })) await openDraft(order); };
  const save = async (draft: LandingDraft) => {
    if (!open) return false;
    const data = await call(API, { method: "PUT", body: JSON.stringify({ orderId: open.order.orderId, draft, expectedUpdatedAt: open.updatedAt }) });
    if (data) setOpen({ ...open, draft: data.draft, updatedAt: data.updatedAt, saved: true });
    return Boolean(data);
  };
  const done = async () => {
    if (!open || !await askConfirm({ title: "다 됐나요?", message: "손님에게 확인해 달라고 알려요.", confirmLabel: "알리기", cancelLabel: "닫기" })) return;
    if (!open.saved && !await save(open.draft)) return;
    const data = await post({ action: "done", orderId: open.order.orderId });
    if (!data) return;
    setOpen(null);
    setNotice(data.mailed ? "손님에게 메일을 보냈어요. 아래 ‘문자 쓰기’로도 알려 주세요." : "메일은 보내지 못했어요. 아래 ‘문자 쓰기’로 알려 주세요.");
  };

  if (login) return <AdminLogin title="홈페이지 제작" Icon={Hammer} onLoggedIn={() => { setLogin(false); setError(""); void load(); }} />;

  if (open) return <main className={styles.page}>
    {editor && open.draft.pageData ? <LandingVisualBuilder data={open.draft.pageData} businessName={open.draft.businessName} onClose={() => setEditor(false)}
      onSave={async pageData => { const draft = { ...open.draft, pageData }; setOpen({ ...open, draft, saved: false }); if (!await save(draft)) throw new Error("저장하지 못했어요"); }} /> : null}
    <AdminNav title={open.order.site?.name || "홈페이지"} />
    <div className={styles.content}>
      <div className={styles.toolbar}>
        <button type="button" className={own.button} disabled={busy} onClick={async () => { if (open.saved || await askConfirm({ title: "저장하지 않고 나갈까요?", message: "고친 내용이 사라져요.", confirmLabel: "나가기", danger: true })) { setOpen(null); void load(); } }}>← 목록</button>
        <button type="button" className={own.button} disabled={busy || open.saved} onClick={() => void save(open.draft)}>{open.saved ? "저장됨" : "저장"}</button>
        <button type="button" className={`${own.button} ${own.main}`} disabled={busy} onClick={() => void done()}>다 됐어요</button>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      <div className={own.asks}><Asked work={open.order.work} /></div>
    </div>
    {/* 손님 화면과 같은 편집 틀 — 처리함의 단추 모양(.content button)이 닿지 않게 밖에 둔다 */}
    <div className={`plan-ui ${own.editor}`}>
      <HomepageKitPanel inChrome draft={open.draft} site={null} projectId={null} publicPath="" action={busy ? "saving" : "idle"} message="" onChange={draft => setOpen({ ...open, draft, saved: false })} onSave={() => void save(open.draft)} onPublish={() => {}} onOpenEditor={() => setEditor(true)} onSiteUpdated={() => {}} />
    </div>
  </main>;

  return <main className={styles.page}>
    <AdminNav title="홈페이지 제작" />
    <div className={styles.content}>
      <div className={own.bar}>
        <strong>{orders ? `할 일 ${orders.filter(waits).length}건` : "불러오는 중"}</strong>
        <button type="button" className={own.icon} title="새로고침" aria-label="새로고침" disabled={busy} onClick={() => void load()}><RefreshCw size={18} /></button>
      </div>
      {error && <p role="alert" className={styles.error}>{error}</p>}
      {notice && <p role="status" className={own.notice}>{notice}</p>}
      {orders?.map(order => <section key={order.orderId} className={own.order} data-kind={order.kind}>
        <header>
          <h2>{order.site?.name || "홈페이지 없음"}</h2>
          <strong className={own.state} data-wait={waits(order) || undefined}>{todo(order)}</strong>
        </header>
        <p className={own.meta}>{order.kind === "make" ? "제작" : "관리"} · {order.amount.toLocaleString("ko-KR")}원 · {day(order.paidAt)} 결제{order.until ? ` · ${day(order.until)}까지` : ""}</p>
        <p className={own.meta}>{order.phone ?? "번호 없음"} · {order.email ?? "메일 없음"}</p>
        <Asked work={order.work} />
        <div className={own.actions}>
          {order.kind === "make" && order.state === "paid" ? <button type="button" className={`${own.button} ${own.main}`} disabled={busy} onClick={() => void start(order)}>만들기 시작</button> : null}
          {order.door ? <button type="button" className={`${own.button} ${own.main}`} disabled={busy} onClick={() => void openDraft(order)}>열어서 고치기</button> : null}
          {order.phone ? <a className={own.button} href={`sms:${order.phone}?&body=${encodeURIComponent(homepageWorkSms({ ...order, name: order.site?.name ?? "" }))}`}>문자 쓰기</a> : null}
          {order.site?.live ? <a className={own.button} href={order.site.live} target="_blank" rel="noreferrer">공개된 화면</a> : null}
          {order.address && !order.site?.customDomain ? <a className={own.button} href="/admin/domains">주소 처리 · {order.address}</a> : null}
        </div>
        {order.kind === "make" && order.state === "approved" && !order.addressClosed && order.site?.customDomain ? <SearchForm order={order} host={order.site.customDomain} busy={busy} onSave={body => post({ action: "search", orderId: order.orderId, ...body })} /> : null}
      </section>)}
      {orders?.length === 0 && <p className={styles.empty}>아직 맡긴 홈페이지가 없어요</p>}
    </div>
  </main>;
}

function Asked({ work }: { work: HomepageWork }) {
  return <>
    {work.wish ? <p className={own.asked}><b>바라는 점</b>{work.wish}</p> : null}
    {work.fixes.map((fix, index) => <p key={fix.at} className={own.asked} data-done={fix.doneAt ? "" : undefined}><b>고칠 곳 {index + 1}{fix.doneAt ? " · 고침" : ""}</b>{fix.text}</p>)}
  </>;
}

/* 검색 등록 — 두 곳이 준 확인 글자를 적으면 그 주소에 바로 실린다. 그다음 두 곳에서 [확인] · 사이트맵 제출 */
function SearchForm({ order, host, busy, onSave }: { order: Order; host: string; busy: boolean; onSave: (body: { naver: string; google: string; finished: boolean }) => Promise<unknown> }) {
  const search = order.work.search;
  const [naver, setNaver] = useState(search?.naver ?? "");
  const [google, setGoogle] = useState(search?.google ?? "");
  if (search?.at) return <p className={own.meta}>검색 등록 마침 · {date(search.at)}</p>;
  const site = `https://${host}`;
  return <div className={own.search}>
    <h3>검색 등록</h3>
    <ol>
      <li><a href="https://searchadvisor.naver.com/console/board" target="_blank" rel="noreferrer">네이버 서치어드바이저</a> · <a href="https://search.google.com/search-console" target="_blank" rel="noreferrer">구글 서치콘솔</a>에 {site} 를 더하고 ‘HTML 태그’를 골라요.</li>
      <li>받은 태그를 아래에 붙이고 저장해요.</li>
      <li>두 곳에서 ‘확인’을 누르고 사이트맵 {site}/sitemap.xml 을 내요.</li>
    </ol>
    <label>네이버 태그<input value={naver} onChange={event => setNaver(event.target.value)} /></label>
    <label>구글 태그<input value={google} onChange={event => setGoogle(event.target.value)} /></label>
    <div className={own.actions}>
      <button type="button" className={own.button} disabled={busy} onClick={() => void onSave({ naver, google, finished: false })}>태그 저장</button>
      <button type="button" className={`${own.button} ${own.main}`} disabled={busy || !search?.naver || !search?.google} onClick={() => void onSave({ naver, google, finished: true })}>두 곳 다 등록했어요</button>
    </div>
  </div>;
}
