"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, CalendarDays, Clock3, List, NotebookText, Pencil, Plus, Share2 } from "lucide-react";
import { memoryDayLabel, memorySummary, type MemoryItem } from "../../../../lib/talk/memory-view";
import { PROFILE_CREATE_ASK, profileHref, profileRecommendHref, type ProfileDoneItem, type ProfileSchedule, type ProfileTab } from "../../../../lib/talk/profile-view";
import { hasFinalConsonant } from "../../../../lib/josa";
import { TALK_PARTNER } from "../talk-partner";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import { MEMORY_EMPTY, ProfileDone, ProfileSchedules } from "./ProfileTabs";
import styles from "./profile.module.css";
import tabs from "./tabs.module.css";

/*
 * 대화 상대 프로필 — 참고 앱 실측(10 문서 12-2 · 값 lib/talk/memory-measured.json · 모양 profile.module.css 머리 주석).
 *   ← 원 · 가운데 로고 원 80 · 이름 · 나눔 단추 3칸(아이콘만: 목록 · 시계 · 공책) · 묶음 제목.
 *   셋째 칸 = 기억: 날짜 묶음(오늘 · 어제 · yyyy. M. d + 개수) · 카드(제목 두 줄까지 + 요약 한 줄) · 최신이 위 · 카드를 누르면 상세.
 *   첫째(한 일) · 둘째(예약한 작업) 칸은 ProfileTabs.tsx(실측 값 lib/talk/profile-measured.json). 들어오면 첫 칸(한 일)이 골라져 있다(캡처 12-2-a) — 주소 ?tab= 이면 그 칸.
 *   칸의 기능 스위치가 꺼져 있으면(기억 · 예약 — lib/talk/profile-server.ts) 그 칸은 우리 '준비 중' 한 줄(내 설정의 준비 중 줄과 같은 말).
 *   다음 쪽은 목록 끝이 보이면 /api/talk/memories?cursor= 로 이어 받는다(30개씩).
 * 오른쪽 공유 원 44 — 구현(실측 자리) · 누르면 오늘창업 주소 공유(휴대폰 공유 시트 · 없으면 복사, 구현(앱 코드: share_invite_link 역할)).
 * 로고 위 ✎ 흰 원 32 — 구현(실측 자리) · 누르면 내 설정(자율 단계 · 알림 — 오늘창업이 일하는 방식을 바꾸는 곳, 구현(대입: 설정 화면 길)).
 * 묶음 제목 옆 아이콘 단추 48 — 예약 칸 +(28 #808080 실측) = 입력창 초안 '매일 오전 9시에 '(구현(대입: 추천 + 와 같은 길)) · 기억 칸 달력 = 날짜로 찾기(그날 묶음만, 구현(실측 역할 · 휴대폰 날짜 고르기)).
 * 기억이 하나도 없을 때 — 한 일 빈 화면 모양(구현(대입: 실측 한 일 빈 화면)).
 */
type Tab = ProfileTab;
/** 한국 날짜 'yyyy-mm-dd' — 달력 고르기 값과 견준다 */
const kstDay = (iso: string) => new Date(Date.parse(iso) + 9 * 3_600_000).toISOString().slice(0, 10);
const TABS: ReadonlyArray<{ id: Tab; label: string; Icon: typeof List }> = [
  { id: "done", label: "한 일", Icon: List },
  { id: "scheduled", label: "예약한 작업", Icon: Clock3 },
  { id: "memory", label: "기억", Icon: NotebookText },
];
/** 묶음 제목 — 한 일 칸은 '<이름>이/가 한 일'(실측 꼴), 예약 칸은 우리 말 */
const SECTION: Record<Tab, string> = { done: `${TALK_PARTNER}${hasFinalConsonant(TALK_PARTNER) ? "이" : "가"} 한 일`, scheduled: "예약해 둔 일", memory: "기억" };
const SOON = "준비 중이에요. 지금은 대화에서 부탁할 수 있어요.";

export function TalkProfile({ tab: first, on, initial, schedules, done = [], now }: { tab: Tab; on: { memory: boolean; schedule: boolean }; initial: { items: MemoryItem[]; next: string | null } | null; schedules: ProfileSchedule[] | null; done?: ProfileDoneItem[]; now: number }) {
  const [tab, setTab] = useState<Tab>(first);
  const [items, setItems] = useState<MemoryItem[]>(initial?.items ?? []);
  const [next, setNext] = useState<string | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(on.memory && !initial);
  // 고른 칸을 주소에 적는다(기록 줄을 바꾼다) — 상세에 갔다가 뒤로 와도 그 칸
  const pick = (id: Tab) => { setTab(id); window.history.replaceState(window.history.state, "", profileHref(id)); };
  const end = useRef<HTMLDivElement | null>(null);
  const picker = useRef<HTMLInputElement | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [shared, setShared] = useState<string | null>(null);
  const share = async () => {
    const url = window.location.origin;
    try {
      if (navigator.share) { await navigator.share({ title: TALK_PARTNER, url }); return; }
      await navigator.clipboard.writeText(url); setShared("주소를 복사했어요.");
    } catch { /* 공유 시트를 닫았다 */ }
  };
  const loading = useRef(false);

  useEffect(() => {
    const node = end.current;
    if (!node || !next || tab !== "memory") return;
    const seen = new IntersectionObserver(async (entries) => {
      if (!entries.some((entry) => entry.isIntersecting) || loading.current) return;
      loading.current = true;
      try {
        const res = await fetch(`/api/talk/memories?cursor=${encodeURIComponent(next)}`, { cache: "no-store" });
        const body = await res.json().catch(() => null) as { items?: MemoryItem[]; next_cursor?: string | null } | null;
        if (!res.ok || !body?.items) { setFailed(true); return; }
        setItems((before) => [...before, ...body.items!.filter((item) => !before.some((old) => old.path === item.path))]);
        setNext(body.next_cursor ?? null);
      } finally { loading.current = false; }
    }, { rootMargin: "200px" });
    seen.observe(node);
    return () => seen.disconnect();
  }, [next, tab]);

  // 날짜 묶음 — 최신부터 온 순서 그대로 묶는다
  const groups: Array<{ label: string; items: MemoryItem[] }> = [];
  for (const item of day ? items.filter((row) => kstDay(row.at) === day) : items) {
    const label = memoryDayLabel(item.at, now);
    const last = groups.at(-1);
    if (last && last.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  const current = TABS.find((item) => item.id === tab)!;

  return <main className={styles.page} data-talk-profile={now ? "" : "loading"} data-screen-bg="white">
    <ScreenBackdrop />
    <Link href="/plan/talk" className={styles.back} aria-label="대화로 돌아가기" data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <button type="button" className={`${styles.back} ${tabs.share}`} aria-label="오늘창업 주소 공유" onClick={() => void share()} data-talk-profile-share=""><Share2 size={22} strokeWidth={2} aria-hidden="true" /></button>
    <div className={styles.who}>
      <span className={tabs.avatarWrap}>
        <span className={styles.avatar} data-talk-profile-avatar=""><img src="/today-startup-mark-2026-128.webp" width="44" height="44" alt="" /></span>
        <Link href="/plan/my" className={tabs.pen} aria-label="오늘창업 설정" data-talk-profile-edit=""><Pencil size={15} strokeWidth={2} aria-hidden="true" /></Link>
      </span>
      <h1 className={styles.name} data-talk-profile-name="">{TALK_PARTNER}</h1>
    </div>
    <div className={styles.seg} role="tablist" aria-label="프로필 칸" data-talk-profile-segment="">
      {TABS.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={label} onClick={() => pick(id)} data-talk-profile-tab={id}><Icon aria-hidden="true" strokeWidth={2} /></button>)}
    </div>
    {shared && <p className={styles.soon} role="status">{shared}</p>}
    <section role="tabpanel" aria-label={current.label} className={tabs.panel} data-talk-profile-panel={tab}>
      <h2 className={styles.section} data-talk-profile-section="">{SECTION[tab]}</h2>
      {tab === "scheduled" && on.schedule && <Link href={profileRecommendHref(PROFILE_CREATE_ASK)} className={tabs.tool} aria-label="예약 만들기" data-talk-profile-tool="create"><Plus size={28} strokeWidth={2} aria-hidden="true" /></Link>}
      {tab === "memory" && on.memory && <>
        <button type="button" className={tabs.tool} aria-label="날짜로 찾기" onClick={() => { const input = picker.current; if (!input) return; try { input.showPicker(); } catch { input.click(); } }} data-talk-profile-tool="calendar"><CalendarDays size={24} strokeWidth={2} aria-hidden="true" /></button>
        <input ref={picker} type="date" className={tabs.picker} tabIndex={-1} aria-hidden="true" onChange={(event) => setDay(event.target.value || null)} data-talk-profile-day="" />
      </>}
      {tab === "done" ? <ProfileDone items={done} />
        : tab === "scheduled" ? (on.schedule ? <ProfileSchedules key={(schedules ?? []).map((item) => `${item.id}:${item.on}`).join(",")} initial={schedules} now={now} /> : <p className={styles.soon} role="status">{SOON}</p>)
        : !on.memory ? <p className={styles.soon} role="status">{SOON}</p> : <>
        {groups.map((group) => <div key={group.label} data-memory-group="">
          <p className={styles.day} data-memory-day=""><b>{group.label}</b><span data-memory-count="">{group.items.length}</span></p>
          <ul className={styles.cards}>
            {group.items.map((item) => <li key={item.path}>
              <Link href={`/plan/talk/profile/memory/${encodeURIComponent(item.path)}`} className={styles.card} data-memory-card={item.path}>
                <strong className={styles.cardTitle} data-memory-title="">{item.title}</strong>
                <span className={styles.cardSummary} data-memory-summary="">{memorySummary(item.content)}</span>
              </Link>
            </li>)}
          </ul>
        </div>)}
        {day && <p className={styles.soon} role="status" data-talk-profile-day-filter="">{groups.length ? `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 기억만 보고 있어요. ` : `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 기억이 없어요. `}<button type="button" className={tabs.inline} onClick={() => setDay(null)}>전체 보기</button></p>}
        {!day && !failed && !items.length && <ProfileDone copy={MEMORY_EMPTY} />}
        {failed && <p className={styles.soon} role="status">기억을 지금 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>}
        {next && <div ref={end} className={styles.more} aria-hidden="true" />}
      </>}
    </section>
  </main>;
}
