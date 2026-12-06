"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Clock3, List, NotebookText, Pencil, Plus, Share2, X } from "lucide-react";
import { useLocale, useT } from "../../../../lib/i18n/client";
import { kstDay, memoryDayLabel, memorySummary, type MemoryItem } from "../../../../lib/talk/memory-view";
import { calendarMonths, calendarWeeks, memoryFullDate, PROFILE_CREATE_ASK, profileHref, profileRecommendHref, type ProfileDoneItem, type ProfileSchedule, type ProfileTab } from "../../../../lib/talk/profile-view";
import { withIGa } from "../../../../lib/josa";
import { TALK_PARTNER } from "../talk-partner";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import { ProfileDone, ProfileSchedules } from "./ProfileTabs";
import styles from "./profile.module.css";
import tabs from "./tabs.module.css";

/*
 * 대화 상대 프로필 — 참고 앱 실측(10 문서 12-2 · 2026-12-06 실측 041 ~ 090 · 값 lib/talk/memory-measured.json · lib/measured/registry.json profile/* · 모양 profile.module.css 머리 주석).
 *   ← 원 · 가운데 로고 원 80 · 이름 · 나눔 단추 3칸(아이콘만: 목록 · 시계 · 공책) · 묶음 제목.
 *   셋째 칸 = 함께한 기록: 날짜 묶음(오늘 · 어제 · yyyy. M. d + 개수) · 카드(제목 두 줄까지 + 요약 한 줄) · 최신이 위 · 카드를 누르면 상세(→ ✎ 고치기 · 지우기).
 *   첫째(한 일) · 둘째(예약한 작업) 칸은 ProfileTabs.tsx. 들어오면 첫 칸(한 일)이 골라져 있다(캡처 12-2-a) — 주소 ?tab= 이면 그 칸.
 *   둘째 칸에는 기다림 문이 켜졌을 때만 '기다리는 일' 화면 링크 한 줄(app/plan/talk/waits).
 *   칸이 이 계정에게 열리지 않았으면(기억 · 예약 — lib/talk/profile-server.ts) 그 칸은 우리 '준비 중' 한 줄.
 *   다음 쪽은 목록 끝이 보이면 /api/talk/memories?cursor= 로 이어 받는다(30개씩).
 * 오른쪽 공유 원 44 — 구현(실측 자리) · 누르면 오늘창업 주소 공유(휴대폰 공유 시트 · 없으면 복사, 구현(앱 코드: share_invite_link 역할)).
 * 로고 위 ✎ 흰 원 32 — 구현(실측 자리) · 누르면 내 설정(자율 단계 · 알림 — 오늘창업이 일하는 방식을 바꾸는 곳, 구현(대입: 설정 화면 길)).
 * 묶음 제목 옆 아이콘 단추 48 — 예약 칸 +(28 #808080 실측) = 입력창 초안 '새 예약을 만들고 싶다'(보내지 않음 — 실측 080).
 *   기억 칸 달력 = 화면 안 달력(실측 088 — 값 profile/calendar.*): 달 이름 · 요일 줄 · 날짜마다 개수 · 오늘 파란 원. 개수 있는 날만 누른다 →
 *   그날 기억만(실측 089 — 전체 날짜 + 개수 묶음 줄, /api/talk/memories?date=). 달력이 열렸거나 날을 골랐으면 같은 자리가 닫기(회색 원 X) — 누르면 전체.
 *   참고 앱은 이번 달 뒤로 앞날 달을 보이고, 우리는 이번 달부터 지난 달로 보인다(기억은 지난 날에만 있다).
 * 기억이 하나도 없을 때 — 한 일 빈 화면 모양(구현(대입: 실측 한 일 빈 화면)).
 * 화면 글은 lib/i18n 표(profile.*)에서 읽는다.
 */
type Tab = ProfileTab;
/** 달력에 보이는 달 수(이번 달부터 지난 달로) */
const CALENDAR_MONTHS = 3;
const TABS: ReadonlyArray<{ id: Tab; Icon: typeof List }> = [
  { id: "done", Icon: List },
  { id: "scheduled", Icon: Clock3 },
  { id: "memory", Icon: NotebookText },
];
type MemoriesBody = { items?: MemoryItem[]; next_cursor?: string | null; day_counts?: Record<string, number> } | null;

export function TalkProfile({ tab: first, on, initial, schedules, done = [], now, waitsHref = null }: { tab: Tab; on: { memory: boolean; schedule: boolean }; initial: { items: MemoryItem[]; next: string | null } | null; schedules: ProfileSchedule[] | null; done?: ProfileDoneItem[]; now: number; /** 기다리는 일 화면 — 기다림 문이 켜졌을 때만 */ waitsHref?: string | null }) {
  const tr = useT();
  const locale = useLocale();
  const [tab, setTab] = useState<Tab>(first);
  const [items, setItems] = useState<MemoryItem[]>(initial?.items ?? []);
  const [next, setNext] = useState<string | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(on.memory && !initial);
  // 고른 칸을 주소에 적는다(기록 줄을 바꾼다) — 상세에 갔다가 뒤로 와도 그 칸
  const pick = (id: Tab) => { setTab(id); window.history.replaceState(window.history.state, "", profileHref(id)); };
  const end = useRef<HTMLDivElement | null>(null);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [counts, setCounts] = useState<Record<string, Record<string, number>>>({});
  const [calendarFailed, setCalendarFailed] = useState(false);
  const [day, setDay] = useState<string | null>(null);
  const [dayItems, setDayItems] = useState<MemoryItem[] | null>(null);
  const [dayFailed, setDayFailed] = useState(false);
  const [shared, setShared] = useState<string | null>(null);
  const share = async () => {
    const url = window.location.origin;
    try {
      if (navigator.share) { await navigator.share({ title: TALK_PARTNER, url }); return; }
      await navigator.clipboard.writeText(url); setShared(tr("profile.share.copied"));
    } catch { /* 공유 시트를 닫았다 */ }
  };
  const loading = useRef(false);
  const today = kstDay(now || Date.now());
  const months = calendarMonths(today, CALENDAR_MONTHS);

  useEffect(() => {
    const node = end.current;
    if (!node || !next || tab !== "memory" || day || calendarOpen) return;
    const seen = new IntersectionObserver(async (entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || loading.current) return;
      loading.current = true;
      try {
        const res = await fetch(`/api/talk/memories?cursor=${encodeURIComponent(next)}`, { cache: "no-store" });
        const body = await res.json().catch(() => null) as MemoriesBody;
        if (!res.ok || !body?.items) { setFailed(true); return; }
        setItems((before) => [...before, ...body.items!.filter((item) => !before.some((old) => old.path === item.path))]);
        setNext(body.next_cursor ?? null);
      } finally { loading.current = false; }
    }, { rootMargin: "200px" });
    seen.observe(node);
    return () => seen.disconnect();
  }, [next, tab, day, calendarOpen]);

  // 달력 — 달마다 날짜별 개수(day_counts)를 한 번씩 읽는다
  const openCalendar = async () => {
    setCalendarOpen(true); setCalendarFailed(false);
    const missing = months.filter((month) => !counts[month]);
    const read = await Promise.all(missing.map(async (month) => {
      const res = await fetch(`/api/talk/memories?month=${month}`, { cache: "no-store" }).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) as MemoriesBody : null;
      return [month, body?.day_counts ?? null] as const;
    }));
    const got: Record<string, Record<string, number>> = {};
    for (const [month, days] of read) if (days) got[month] = days; else setCalendarFailed(true);
    setCounts((before) => ({ ...before, ...got }));
  };
  // 날 하나 — 그날 기억만 서버에서 읽는다(앞 쪽에 아직 없는 날도). 한 쪽 30개씩 이어 받는다
  const pickDay = async (day: string) => {
    setCalendarOpen(false); setDay(day); setDayItems(null); setDayFailed(false);
    const read = async (res: Response | null) => (res?.ok ? await res.json().catch(() => null) as MemoriesBody : null);
    let body = await read(await fetch(`/api/talk/memories?date=${day}`, { cache: "no-store" }).catch(() => null));
    if (!body?.items) { setDayFailed(true); return; }
    const found = [...body.items];
    for (let page = 1; body?.next_cursor && page < 10; page += 1) {
      body = await read(await fetch(`/api/talk/memories?date=${day}&cursor=${encodeURIComponent(body.next_cursor)}`, { cache: "no-store" }).catch(() => null));
      found.push(...(body?.items ?? []));
    }
    setDayItems(found);
  };
  const close = () => { setCalendarOpen(false); setDay(null); setDayItems(null); };

  // 날짜 묶음 — 최신부터 온 순서 그대로 묶는다
  const groups: Array<{ label: string; items: MemoryItem[] }> = [];
  for (const item of items) {
    const label = memoryDayLabel(item.at, now);
    const last = groups.at(-1);
    if (last && last.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  const section = tab === "done" ? tr("profile.section.done", { subject: locale === "ko" ? withIGa(TALK_PARTNER) : TALK_PARTNER }) : tr(tab === "scheduled" ? "profile.section.scheduled" : "profile.section.memory");
  const week = tr("profile.calendar.week").split(" ");
  const card = (item: MemoryItem) => <li key={item.path}>
    <Link href={`/plan/talk/profile/memory/${encodeURIComponent(item.path)}`} className={styles.card} data-memory-card={item.path}>
      <strong className={styles.cardTitle} data-memory-title="">{item.title}</strong>
      <span className={styles.cardSummary} data-memory-summary="">{memorySummary(item.content)}</span>
    </Link>
  </li>;

  return <main className={styles.page} data-talk-profile={now ? "" : "loading"} data-screen-bg="white">
    <ScreenBackdrop />
    <Link href="/plan/talk" className={styles.back} aria-label={tr("profile.back.talk")} data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <button type="button" className={`${styles.back} ${tabs.share}`} aria-label={tr("profile.share", { name: TALK_PARTNER })} onClick={() => void share()} data-talk-profile-share=""><Share2 size={22} strokeWidth={2} aria-hidden="true" /></button>
    <div className={styles.who}>
      <span className={tabs.avatarWrap}>
        <span className={styles.avatar} data-talk-profile-avatar=""><img src="/today-startup-mark-2026-128.webp" width="44" height="44" alt="" /></span>
        <Link href="/plan/my" className={tabs.pen} aria-label={tr("profile.settings", { name: TALK_PARTNER })} data-talk-profile-edit=""><Pencil size={15} strokeWidth={2} aria-hidden="true" /></Link>
      </span>
      <h1 className={styles.name} data-talk-profile-name="">{TALK_PARTNER}</h1>
    </div>
    <div className={styles.seg} role="tablist" aria-label={tr("profile.tabs")} data-talk-profile-segment="">
      {TABS.map(({ id, Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={tr(`profile.tab.${id}`)} onClick={() => pick(id)} data-talk-profile-tab={id}><Icon aria-hidden="true" strokeWidth={2} /></button>)}
    </div>
    {shared && <p className={styles.soon} role="status">{shared}</p>}
    <section role="tabpanel" aria-label={tr(`profile.tab.${tab}`)} className={tabs.panel} data-talk-profile-panel={tab}>
      {!(tab === "memory" && calendarOpen) && <h2 className={styles.section} data-talk-profile-section="">{section}</h2>}
      {tab === "scheduled" && on.schedule && <Link href={profileRecommendHref(PROFILE_CREATE_ASK)} className={tabs.tool} aria-label={tr("profile.create")} data-talk-profile-tool="create"><Plus size={28} strokeWidth={2} aria-hidden="true" /></Link>}
      {tab === "memory" && on.memory && <button type="button" className={tabs.tool} aria-label={calendarOpen || day ? tr("profile.calendar.close") : tr("profile.calendar")} aria-expanded={calendarOpen} onClick={() => (calendarOpen || day ? close() : void openCalendar())} data-talk-profile-tool="calendar">
        {calendarOpen || day ? <span className={tabs.toolClose} data-talk-profile-tool-close=""><X size={16} strokeWidth={2.5} aria-hidden="true" /></span> : <CalendarDays size={24} strokeWidth={2} aria-hidden="true" />}
      </button>}
      {tab === "scheduled" && waitsHref && <div className={styles.cards}><Link href={waitsHref} className={styles.card} data-talk-profile-waits=""><strong className={styles.cardTitle}>{tr("waits.title")}</strong><span className={styles.cardSummary}>{tr("profile.waits.summary")}</span></Link></div>}
      {tab === "done" ? <ProfileDone items={done} now={now} />
        : tab === "scheduled" ? (on.schedule ? <ProfileSchedules key={(schedules ?? []).map((item) => `${item.id}:${item.on}`).join(",")} initial={schedules} now={now} /> : <p className={styles.soon} role="status">{tr("profile.soon")}</p>)
        : !on.memory ? <p className={styles.soon} role="status">{tr("profile.soon")}</p>
        : calendarOpen ? <div className={tabs.calendar} data-talk-profile-calendar="">
          {months.map((month, order) => <div key={month} data-calendar-month={month}>
            <p className={`${styles.section} ${tabs.calendarMonth}`}>{tr("profile.calendar.month", { y: Number(month.slice(0, 4)), m: Number(month.slice(5, 7)) })}</p>
            {order === 0 && <p className={tabs.calendarWeek} aria-hidden="true">{week.map((letter, index) => <span key={index}>{letter}</span>)}</p>}
            <div className={tabs.calendarGrid}>
              {calendarWeeks(month, counts[month] ?? {}, today).flat().map((cell, index) => (!cell ? <span key={`e${index}`} aria-hidden="true" />
                : cell.count ? <button key={cell.date} type="button" className={tabs.calendarDay} onClick={() => void pickDay(cell.date)} data-today={cell.today ? "" : undefined} aria-label={tr("profile.calendar.day", { date: memoryFullDate(cell.date), n: cell.count })} data-calendar-day={cell.date}><span>{cell.day}</span><small>{cell.count}</small></button>
                : <span key={cell.date} className={tabs.calendarDay} data-today={cell.today ? "" : undefined} data-calendar-empty={cell.date}><span>{cell.day}</span></span>))}
            </div>
          </div>)}
          {calendarFailed && <p className={styles.soon} role="status">{tr("profile.calendar.failed")}</p>}
        </div>
        : day ? <div data-memory-group="" data-talk-profile-day-filter={day}>
          <p className={styles.day} data-memory-day=""><b>{memoryFullDate(day)}</b>{dayItems && <span data-memory-count="">{dayItems.length}</span>}</p>
          {dayItems && dayItems.length > 0 && <ul className={styles.cards}>{dayItems.map(card)}</ul>}
          {dayItems && !dayItems.length && <p className={styles.soon} role="status">{tr("profile.memory.dayEmpty")}</p>}
          {dayFailed && <p className={styles.soon} role="status">{tr("profile.memory.failed")}</p>}
        </div>
        : <>
          {groups.map((group) => <div key={group.label} data-memory-group="">
            <p className={styles.day} data-memory-day=""><b>{group.label}</b><span data-memory-count="">{group.items.length}</span></p>
            <ul className={styles.cards}>{group.items.map(card)}</ul>
          </div>)}
          {!failed && !items.length && <ProfileDone kind="memory" />}
          {failed && <p className={styles.soon} role="status">{tr("profile.memory.failed")}</p>}
          {next && <div ref={end} className={styles.more} aria-hidden="true" />}
        </>}
    </section>
  </main>;
}
