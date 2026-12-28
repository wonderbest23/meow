"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ChevronRight, Inbox, MessagesSquare, PanelsTopLeft, RefreshCw, Share2, X } from "lucide-react";
import BusinessAppChrome from "../BusinessAppChrome";
import PlanLoading from "../PlanLoading";
import { EmptyState } from "../BusinessEmptyState";
import frame from "../chat/page.module.css";
import styles from "./page.module.css";
import { StatusBadge } from "../../../components/status-badge";
import { HomepageLeadActions } from "../../../components/homepage-lead-actions";
import { InquiryReply } from "../../../components/inquiry-reply";
import { TalkThread } from "../../../components/talktalk-thread";
import { TALK_UI, fillTalk } from "../../../lib/cs-talktalk/copy";
import { KakaoThread } from "../../../components/kakao-thread";
import { KAKAO_UI, fillKakao } from "../../../lib/cs-kakao/copy";
import { HomepageLeadNotification, useHomepageLeadNotifications } from "../../../components/homepage-lead-notifications";
import { formatKoreanPhone } from "../../../lib/contact-links";
import { homepageHref } from "../../../lib/plan-builder/journey";
import { GUIDE_PARAM, journeyGuide, readJourneyGuide, type JourneyGuideCode } from "../../../lib/plan-builder/journey-guides";
import { isSamplePlan, loadState } from "../../../lib/plan-builder/plan-store";
import { AUTH_ERROR, markInquiryHandled, markTalkInquiryHandled, unansweredCount, useInquiries, type Inquiry, type KakaoInquiry, type TalkInquiry } from "./use-inquiries";
import { AppButton } from "../../../components/app-button";
import { useT } from "../../../lib/i18n/client";

/** 공개한 홈페이지가 없을 때의 세 걸음 안내 — 차례는 lib/look/sub-v2-help.json inquiries.steps, 글은 lib/i18n 표(inquiries.step.*) */
const GUIDE_STEPS = [{ id: "make", Icon: PanelsTopLeft }, { id: "publish", Icon: Share2 }, { id: "receive", Icon: MessagesSquare }] as const;

/** 목록 한 줄 — 홈페이지 문의 또는 네이버 톡톡 대화(lib/cs-talktalk). 받은(움직인) 때 최신순으로 한 목록에 섞는다 */
type Row = { kind: "lead"; id: string; at: number; open: boolean; item: Inquiry } | { kind: "talk"; id: string; at: number; open: boolean; item: TalkInquiry } | { kind: "kakao"; id: string; at: number; open: boolean; item: KakaoInquiry };
const timeOf = (iso: string) => { const at = Date.parse(iso); return Number.isNaN(at) ? 0 : at; };

/** 받은 시각을 짧게 — 오늘이면 시:분, 아니면 월.일 */
function shortTime(iso: string) {
  const at = new Date(iso), now = new Date();
  return at.toDateString() === now.toDateString()
    ? at.toLocaleTimeString("ko-KR", { hour: "numeric", minute: "2-digit" })
    : at.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric" });
}

/*
 * 내 문의 — 메신저처럼: 왼쪽은 문의 목록, 누르면 오른쪽(휴대폰은 전체 화면)에 손님 메시지와 연락처.
 * 홈페이지 화면의 '접수된 문의' 칸을 여기로 옮겼다(소유자 요청 2026-10-07).
 */
export default function InquiriesPage() {
  const tr = useT();
  const { items: leads, talk, kakao, talkError, kakaoError, published, error, refresh } = useInquiries();
  const [filter, setFilter] = useState<"all" | "open">("all");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // 홈페이지 문의 + 톡톡 대화 — 홈페이지 문의를 읽기 전(null)에는 목록도 null(불러오는 중)
  const items = useMemo<Row[] | null>(() => leads === null ? null : [
    ...leads.map(item => ({ kind: "lead" as const, id: item.lead.id, at: timeOf(item.lead.createdAt), open: item.lead.handledAt === null, item })),
    ...talk.map(item => ({ kind: "talk" as const, id: item.id, at: timeOf(item.lastAt), open: item.answeredAt === null, item })),
    ...kakao.map(item => ({ kind: "kakao" as const, id: item.id, at: timeOf(item.lastAt), open: item.answeredAt === null, item })),
  ].sort((a, b) => b.at - a.at), [leads, talk, kakao]);
  const shown = useMemo(() => (items ?? []).filter(row => filter === "all" || row.open), [items, filter]);
  const selected = (items ?? []).find(row => row.id === selectedId) ?? null;
  // 알림 기록은 홈페이지(사업) 단위 — 같은 사업의 다른 문의를 눌러도 다시 읽지 않게 여기서 한 번 읽는다
  const notifications = useHomepageLeadNotifications(selected?.kind === "lead" ? selected.item.projectId : null, 0);
  // PC 는 처음에 가장 최근 문의를 열어 둔다(휴대폰은 목록부터)
  useEffect(() => {
    if (selectedId || !items?.length || window.matchMedia("(max-width: 760px)").matches) return;
    setSelectedId(items[0].id);
  }, [items, selectedId]);
  const open = leads ? unansweredCount(leads, talk, kakao) : 0;
  /* 빈 화면의 다음 할 일 — 가장 최근에 손댄 내 사업의 홈페이지·알림 번호 설정으로(감사 2026-10-23: 빈 화면에 갈 곳이 없었다) */
  const [recentPlanId, setRecentPlanId] = useState<string | null>(null);
  useEffect(() => {
    const recent = loadState().plans.filter(plan => !isSamplePlan(plan.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
    setRecentPlanId(recent?.id ?? null);
  }, []);
  /*
   * 단계별 대화 세트(journey-guides.ts) — 이 화면에는 대화 칸이 없어 guide= 로 들어오면 화면 위에 안내 띠 한 줄(고정 문구, 저장 없음).
   * 주소는 화면을 그린 뒤에 읽는다 — useSearchParams 는 Suspense 경계가 필요해 목록 화면 전체가 늦게 그려진다.
   */
  const [guide, setGuide] = useState<JourneyGuideCode | null>(null);
  useEffect(() => { setGuide(readJourneyGuide(new URLSearchParams(window.location.search).get(GUIDE_PARAM))); }, []);
  const guideBanner = guide ? journeyGuide(guide, "") : null;
  // 휴대폰(목록·상세가 한 화면씩)인지 — 머리말 뒤로 단추가 상세에서 목록으로 돌아가게 할 때만 쓴다
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = window.matchMedia("(max-width: 760px)");
    const sync = () => setPhone(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);

  /*
   * 빈 화면 제목 — 공개한 홈페이지가 없으면(문의도 0) 제목 아래 세 걸음 안내(① 홈페이지 만들기 ② 공개하기 ③ 손님 문의 받기)를 그린다.
   * 2차 시안(2026-12-16 사장님) — 값 lib/look/sub-v2-help.json · 규칙 시험 scripts/rule-sub-v2-help.test.ts. 다른 빈 화면(문의 없음 · 답할 것 없음)은 공통 EmptyState 그대로
   */
  const emptyTitle = filter === "open" && items?.length ? "답변 대기 문의가 없어요" : published === 0 ? "아직 공개한 홈페이지가 없어요" : "아직 들어온 문의가 없어요";
  const noSite = items?.length === 0 && published === 0;

  return <main className={frame.page}>{/* 휴대폰에서 문의를 열어 둔 동안 머리말 뒤로 단추는 목록으로 — 상세 안의 두 번째 뒤로 단추는 뺐다(뒤로가 두 개였다) */}
    <BusinessAppChrome title="손님 문의" active="inquiries" onBack={selected && phone ? () => setSelectedId(null) : undefined}>
    {guideBanner?.banner && <p className={styles.guideBanner} role="status" data-journey-guide={guideBanner.code}><span>{guideBanner.message}</span><button type="button" onClick={() => setGuide(null)} aria-label="안내 닫기" title="닫기"><X size={16} aria-hidden="true" /></button></p>}
    {items === null && !error ? <PlanLoading fill variant="compact" note="문의를 불러오고 있어요" onRetry={() => refresh(true)} /> : <div className={styles.wrap} data-detail={selected ? "" : undefined} data-empty={items?.length === 0 || undefined}>
      <aside className={styles.list} aria-label="문의 목록">
        {/* 문의가 하나도 없으면 0개짜리 거름 단추는 빼고, 새로 확인하는 단추만 빈 화면 안에 둔다 */}
        {items?.length === 0 ? null : <div className={styles.listHead}>
          <div className={styles.filters} role="tablist" aria-label="문의 보기">
            <button type="button" role="tab" aria-selected={filter === "all"} onClick={() => setFilter("all")}>전체{items ? ` ${items.length}` : ""}</button>
            <button type="button" role="tab" aria-selected={filter === "open"} onClick={() => setFilter("open")}>답변 대기{items ? ` ${open}` : ""}</button>
          </div>
          <button type="button" className={styles.refresh} onClick={() => refresh(true)} aria-label="문의 새로고침" title="새로고침"><RefreshCw size={16} /></button>
        </div>}
        {error ? <p className={styles.notice} role="alert">{error} {error === AUTH_ERROR ? <AppButton variant="text" size="small" className={styles.retry} href={`/account?next=${encodeURIComponent("/plan/inquiries")}`}>다시 로그인</AppButton> : <AppButton type="button" variant="text" size="small" className={styles.retry} onClick={() => refresh(true)}>다시 시도</AppButton>}</p> : null}
        {/* 불러오지 못했으면 '문의 없음'이라고 하지 않는다 — 있는 문의를 없다고 믿게 된다 */}
        {/* 빈 화면 단추는 하나 — 공개한 홈페이지가 없으면 '홈페이지 만들기', 있으면 '알림 번호 설정'(단추 셋이 헷갈렸다, 2026-11-04 사장님) */}
        {items === null ? null : shown.length === 0 ? (noSite ? <div className={styles.guide} data-inquiries-guide="">
          <p className={styles.guideTitle} data-inquiries-guide-title="">{emptyTitle}</p>
          <ol className={styles.steps}>
            {GUIDE_STEPS.map(({ id, Icon }, index) => <li key={id} className={styles.step} data-inquiries-step={id}>
              <span className={styles.stepIcon} aria-hidden="true"><Icon size={24} strokeWidth={1.8} /></span>
              <div className={styles.stepBody}>
                <strong className={styles.stepName}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span>{tr(`inquiries.step.${id}`)}</strong>
                <span className={styles.stepLine}>{tr(`inquiries.step.${id}.line`)}</span>
                {id === "make" && <span className={styles.stepAction}><AppButton variant="primary" href={recentPlanId ? homepageHref(recentPlanId) : "/plan/chat?new=1"}>홈페이지 만들기<ChevronRight size={18} aria-hidden="true" /></AppButton></span>}
              </div>
            </li>)}
          </ol>
        </div> : <EmptyState icon={Inbox} heading="p" title={emptyTitle}
          actions={items.length === 0 ? (recentPlanId ? <AppButton variant="primary" href={`${homepageHref(recentPlanId)}#hk-leads`}>알림 번호 설정<ChevronRight size={18} aria-hidden="true" /></AppButton>
            : <AppButton type="button" variant="secondary" onClick={() => refresh(true)}><RefreshCw size={14} aria-hidden /> 새로 확인</AppButton>) : undefined} />) : <ul className={styles.rows}>
          {shown.map(row => row.kind === "talk" ? <li key={row.id}><TalkRow item={row.item} current={row.id === selected?.id} onOpen={() => setSelectedId(row.id)} /></li> : row.kind === "kakao" ? <li key={row.id}><KakaoRow item={row.item} current={row.id === selected?.id} onOpen={() => setSelectedId(row.id)} /></li> : <li key={row.id}><LeadRow item={row.item} current={row.id === selected?.id} onOpen={() => setSelectedId(row.id)} /></li>)}
        </ul>}
        {talkError && items !== null ? <p className={styles.notice} role="alert" data-talk-list-error="">{TALK_UI.listFailed}</p> : null}
        {kakaoError && items !== null ? <p className={styles.notice} role="alert" data-kakao-list-error="">{KAKAO_UI.listFailed}</p> : null}
      </aside>
      {/* 문의가 하나도 없으면 오른쪽은 비워 둔다 — 왼쪽 빈 화면 안내와 같은 말이었다(군더더기 점검 r37) */}
      <section className={styles.detail} aria-label={items && items.length === 0 ? undefined : "문의 내용"} aria-hidden={items && items.length === 0 ? true : undefined}>
        {selected?.kind === "talk" ? <TalkDetail key={selected.id} item={selected.item} /> : selected?.kind === "kakao" ? <KakaoDetail key={selected.id} item={selected.item} /> : selected ? <InquiryDetail key={selected.id} item={selected.item} notifications={notifications} /> : items && items.length === 0 ? null : <EmptyState className={styles.placeholder} icon={Inbox} heading="p" title="왼쪽에서 문의를 골라 주세요" />}
      </section>
    </div>}
  </BusinessAppChrome></main>;
}

/** 홈페이지 문의 한 줄 */
function LeadRow({ item, current, onOpen }: { item: Inquiry; current: boolean; onOpen: () => void }) {
  return <button type="button" aria-current={current ? "true" : undefined} onClick={onOpen}>
    <i aria-hidden>{item.lead.name.slice(0, 1)}</i>
    <span className={styles.rowMain}>
      <span className={styles.rowTop}><strong>{item.lead.name}</strong><small>{shortTime(item.lead.createdAt)}</small></span>
      {/* 처리한 문의는 '전체'에서도 알아보게 — 예전엔 점이 없을 뿐이라 처리했는지 알 수 없었다(여정 점검 2026-10-22).
          표시는 둘째 줄 오른쪽에 — 줄 끝에 두면 '처리 완료' 글자 폭만큼 위 시각이 안쪽으로 밀려 줄마다 어긋났다(감사 2026-10-23) */}
      <span className={styles.rowMeta}><span className={styles.rowBiz}>{item.businessName}</span>{item.lead.handledAt === null ? <b className={styles.dot} aria-label="답변 대기 문의" /> : <StatusBadge tone="neutral" className={styles.handledBadge}>처리 완료</StatusBadge>}</span>
      <span className={styles.rowText}>{item.lead.message || "내용 없이 연락처만 남겼어요"}</span>
    </span>
  </button>;
}

/** 네이버 톡톡 대화 한 줄 — 이름 대신 '톡톡 손님 + 짧은 표시', 이름 옆 작은 '톡톡' 표시 */
function TalkRow({ item, current, onOpen }: { item: TalkInquiry; current: boolean; onOpen: () => void }) {
  return <button type="button" aria-current={current ? "true" : undefined} onClick={onOpen} data-talk-row="">
    <i aria-hidden>{TALK_UI.badge.slice(0, 1)}</i>
    <span className={styles.rowMain}>
      <span className={styles.rowTop}><span className={styles.rowName}><strong>{TALK_UI.who} {item.label}</strong><em className={styles.talkTag}>{TALK_UI.badge}</em></span><small>{shortTime(item.lastAt)}</small></span>
      <span className={styles.rowMeta}><span className={styles.rowBiz}>{item.businessName}</span>{item.answeredAt === null ? <b className={styles.dot} aria-label={TALK_UI.open} /> : <StatusBadge tone="neutral" className={styles.handledBadge}>{TALK_UI.done}</StatusBadge>}</span>
      <span className={styles.rowText}>{item.lastText || TALK_UI.noText}</span>
    </span>
  </button>;
}

/** 네이버 톡톡 대화 상세 — 말 · AI 초안 · [톡톡으로 보내기](components/talktalk-thread.tsx) */
function TalkDetail({ item }: { item: TalkInquiry }) {
  return <div className={styles.thread} data-talk-detail="">
    <header className={styles.threadHead}>
      <i aria-hidden>{TALK_UI.badge.slice(0, 1)}</i>
      <div><strong>{TALK_UI.who} {item.label}</strong>{item.planId ? <Link href={homepageHref(item.planId)}>{fillTalk(TALK_UI.site, { name: item.businessName })}</Link> : <span className={styles.rowBiz}>{fillTalk(TALK_UI.site, { name: item.businessName })}</span>}</div>
      {item.answeredAt ? <em className={styles.done}>{TALK_UI.done}</em> : <em className={styles.open}>{TALK_UI.open}</em>}
    </header>
    <TalkThread projectId={item.projectId} threadId={item.id} keyHref={item.planId ? `${homepageHref(item.planId)}#hk-leads` : undefined} onHandled={markTalkInquiryHandled} />
    <p className={styles.privacy}>{TALK_UI.privacy}</p>
  </div>;
}

function InquiryDetail({ item, notifications }: { item: Inquiry; notifications: ReturnType<typeof useHomepageLeadNotifications> }) {
  const [lead, setLead] = useState(item.lead);
  const [draftShown, setDraftShown] = useState(false);
  const handled = (leadId: string, handledAt: string | null) => { setLead(current => ({ ...current, handledAt })); markInquiryHandled(leadId, handledAt); };
  const at = new Date(lead.createdAt).toLocaleString("ko-KR", { month: "long", day: "numeric", weekday: "short", hour: "numeric", minute: "2-digit" });
  return <div className={styles.thread}>
    <header className={styles.threadHead}>
      <i aria-hidden>{lead.name.slice(0, 1)}</i>
      <div><strong>{lead.name}</strong><Link href={homepageHref(item.planId)}>{item.businessName} 홈페이지</Link></div>
      {lead.handledAt ? <em className={styles.done}>처리 완료</em> : <em className={styles.open}>답변 대기 문의</em>}
    </header>
    <div className={styles.messages}>
      <p className={styles.day}>{at}</p>
      <div className={styles.bubble}>{lead.message || "내용 없이 연락처만 남겼어요."}</div>
    </div>
    <InquiryReply projectId={item.projectId} lead={lead} businessName={item.businessName} onDraftShown={setDraftShown} onHandled={handled} />
    <dl className={styles.info}>
      {lead.phone ? <div><dt>전화</dt><dd>{formatKoreanPhone(lead.phone)}</dd></div> : null}
      {lead.email ? <div><dt>이메일</dt><dd>{lead.email}</dd></div> : null}
      <div><dt>홍보 수신</dt><dd>{lead.marketingAgreed ? "동의함" : "동의 안 함"}</dd></div>
    </dl>
    <div className={styles.actions}>
      <HomepageLeadActions projectId={item.projectId} lead={lead} businessName={item.businessName} replyDraftShown={draftShown} onHandled={handled} />
      {notifications.items ? <HomepageLeadNotification value={notifications.items.find(entry => entry.leadId === lead.id)} busy={notifications.retrying !== null} onRetry={() => { void notifications.retry(lead.id); }} phoneHref={item.planId ? `${homepageHref(item.planId)}#hk-leads` : undefined} /> : null}
      {notifications.error ? <small className={styles.notifyError} role="alert">{notifications.error}</small> : null}
    </div>
    <p className={styles.privacy}>손님 개인정보예요. 상담이 끝나면 외부로 옮기거나 공유하지 마세요.</p>
  </div>;
}

/** 카카오톡 채널 대화 한 줄 — 톡톡 줄과 같은 모양(이름 대신 '카카오 손님 + 짧은 표시' · 이름 옆 작은 '카카오' 표시) */
function KakaoRow({ item, current, onOpen }: { item: KakaoInquiry; current: boolean; onOpen: () => void }) {
  return <button type="button" aria-current={current ? "true" : undefined} onClick={onOpen} data-kakao-row="">
    <i aria-hidden>{KAKAO_UI.badge.slice(0, 1)}</i>
    <span className={styles.rowMain}>
      <span className={styles.rowTop}><span className={styles.rowName}><strong>{KAKAO_UI.who} {item.label}</strong><em className={styles.talkTag}>{KAKAO_UI.badge}</em></span><small>{shortTime(item.lastAt)}</small></span>
      <span className={styles.rowMeta}><span className={styles.rowBiz}>{item.businessName}</span>{item.answeredAt === null ? <b className={styles.dot} aria-label={KAKAO_UI.open} /> : <StatusBadge tone="neutral" className={styles.handledBadge}>{KAKAO_UI.done}</StatusBadge>}</span>
      <span className={styles.rowText}>{item.lastText || KAKAO_UI.noText}</span>
    </span>
  </button>;
}

/** 카카오톡 채널 대화 상세 — 말 · AI 초안 · [카카오로 보내기](components/kakao-thread.tsx) */
function KakaoDetail({ item }: { item: KakaoInquiry }) {
  return <div className={styles.thread} data-kakao-detail="">
    <header className={styles.threadHead}>
      <i aria-hidden>{KAKAO_UI.badge.slice(0, 1)}</i>
      <div><strong>{KAKAO_UI.who} {item.label}</strong>{item.planId ? <Link href={homepageHref(item.planId)}>{fillKakao(KAKAO_UI.site, { name: item.businessName })}</Link> : <span className={styles.rowBiz}>{fillKakao(KAKAO_UI.site, { name: item.businessName })}</span>}</div>
      {item.answeredAt ? <em className={styles.done}>{KAKAO_UI.done}</em> : <em className={styles.open}>{KAKAO_UI.open}</em>}
    </header>
    <KakaoThread projectId={item.projectId} threadId={item.id} keyHref={item.planId ? `${homepageHref(item.planId)}#hk-leads` : undefined} onHandled={markTalkInquiryHandled} />
    <p className={styles.privacy}>{KAKAO_UI.privacy}</p>
  </div>;
}
