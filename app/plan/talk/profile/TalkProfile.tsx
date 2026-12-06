"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Clock3, List, NotebookText } from "lucide-react";
import { memoryDayLabel, memorySummary, type MemoryItem } from "../../../../lib/talk/memory-view";
import { TALK_PARTNER } from "../talk-partner";
import { ScreenBackdrop } from "../../../../components/screen-backdrop";
import styles from "./profile.module.css";

/*
 * 대화 상대 프로필 — 참고 앱 실측(10 문서 12-2 · 값 lib/talk/memory-measured.json · 모양 profile.module.css 머리 주석).
 *   ← 원 · 가운데 로고 원 80 · 이름 · 나눔 단추 3칸(아이콘만: 목록 · 시계 · 공책) · 묶음 제목.
 *   셋째 칸 = 기억: 날짜 묶음(오늘 · 어제 · yyyy. M. d + 개수) · 카드(제목 두 줄까지 + 요약 한 줄) · 최신이 위 · 카드를 누르면 상세.
 *   첫째(한 일) · 둘째(예약한 작업) 칸은 아직 없는 기능이라 우리 '준비 중' 한 줄(내 설정의 준비 중 줄과 같은 말)만 — 기억 칸으로 연다.
 *   둘째 칸에는 기다림 문이 켜졌을 때만 '기다리는 일' 화면 링크 한 줄(app/plan/talk/waits — 그 칸 자체는 다른 작업이 고치는 중).
 *   다음 쪽은 목록 끝이 보이면 /api/talk/memories?cursor= 로 이어 받는다(30개씩).
 * 넣지 않은 것(실측 대기): 오른쪽 공유 원 · 로고 위 ✎ · 묶음 제목 옆 달력 단추(날짜로 찾기) · 기억이 하나도 없을 때의 빈 화면 모양.
 */
type Tab = "done" | "scheduled" | "memory";
const TABS: ReadonlyArray<{ id: Tab; label: string; Icon: typeof List }> = [
  { id: "done", label: "한 일", Icon: List },
  { id: "scheduled", label: "예약한 작업", Icon: Clock3 },
  { id: "memory", label: "기억", Icon: NotebookText },
];
const SOON = "준비 중이에요. 지금은 대화에서 부탁할 수 있어요.";

export function TalkProfile({ initial, now, waitsHref = null }: { initial: { items: MemoryItem[]; next: string | null } | null; now: number; /** 기다리는 일 화면 — 기다림 문이 켜졌을 때만 */ waitsHref?: string | null }) {
  const [tab, setTab] = useState<Tab>("memory");
  const [items, setItems] = useState<MemoryItem[]>(initial?.items ?? []);
  const [next, setNext] = useState<string | null>(initial?.next ?? null);
  const [failed, setFailed] = useState(!initial);
  const end = useRef<HTMLDivElement | null>(null);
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
  for (const item of items) {
    const label = memoryDayLabel(item.at, now);
    const last = groups.at(-1);
    if (last && last.label === label) last.items.push(item); else groups.push({ label, items: [item] });
  }
  const current = TABS.find((item) => item.id === tab)!;

  return <main className={styles.page} data-talk-profile="" data-screen-bg="white">
    <ScreenBackdrop />
    <Link href="/plan/talk" className={styles.back} aria-label="대화로 돌아가기" data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <div className={styles.who}>
      <span className={styles.avatar} data-talk-profile-avatar=""><img src="/today-startup-mark-2026-128.webp" width="44" height="44" alt="" /></span>
      <h1 className={styles.name} data-talk-profile-name="">{TALK_PARTNER}</h1>
    </div>
    <div className={styles.seg} role="tablist" aria-label="프로필 칸" data-talk-profile-segment="">
      {TABS.map(({ id, label, Icon }) => <button key={id} type="button" role="tab" aria-selected={tab === id} aria-label={label} onClick={() => setTab(id)} data-talk-profile-tab={id}><Icon aria-hidden="true" strokeWidth={2} /></button>)}
    </div>
    <section role="tabpanel" aria-label={current.label} data-talk-profile-panel={tab}>
      <h2 className={styles.section} data-talk-profile-section="">{current.label}</h2>
      {tab === "scheduled" && waitsHref && <div className={styles.cards}><Link href={waitsHref} className={styles.card} data-talk-profile-waits=""><strong className={styles.cardTitle}>기다리는 일</strong><span className={styles.cardSummary}>자리 · 가격 · 답을 지켜보는 일 →</span></Link></div>}
      {tab !== "memory" ? <p className={styles.soon} role="status">{SOON}</p> : <>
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
        {failed && <p className={styles.soon} role="status">기억을 지금 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>}
        {next && <div ref={end} className={styles.more} aria-hidden="true" />}
      </>}
    </section>
  </main>;
}
