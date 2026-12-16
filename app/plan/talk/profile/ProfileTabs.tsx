"use client";

import Link from "next/link";
import { useState } from "react";
import { Briefcase, ChevronRight, FileText, Globe, Plus } from "lucide-react";
import { useT } from "../../../../lib/i18n/client";
import { talkAskHref } from "../../../../lib/talk/asks";
import { PROFILE_RECOMMENDED, profileDoneGroups, profileRecommendHref, profileScheduleGroups, profileScheduleLine, scheduleDetailHref, type ProfileDoneItem, type ProfileSchedule } from "../../../../lib/talk/profile-view";
import profile from "./profile.module.css";
import styles from "./tabs.module.css";

/*
 * 프로필 첫째 · 둘째 칸 — 참고 앱 실측(10 문서 12-2 · 2026-12-06 실측 042 · 058 · 079, 값 lib/measured/registry.json profile/* · 모양 tabs.module.css 머리 주석).
 *   한 일     비었을 때(2차 시안 2026-12-16 사장님 — 우리가 정한 모양 · 값 lib/look/sub-v2-help.json · 규칙 시험 scripts/rule-sub-v2-help.test.ts):
 *             제목 → 설명 → '이런 일을 맡겨 보세요' + 맡길 수 있는 일 카드 셋(선 아이콘 + 이름 + 한 줄) → 파란 단추(누르면 대화로).
 *             카드는 모음함 만들기 시트와 같은 길 — 대화 입력창에 초안만 넣는다(lib/talk/asks.ts plan · documents · homepage, 보내지 않는다).
 *             맡긴 일 · 진행 중 · 끝난 일 수는 두지 않았다 — 이 화면이 가진 것은 예약 실행 기록(끝난 일)뿐이라 셋을 셀 수 없다.
 *             기억 칸이 비었을 때는 예전 모양 그대로: 그림 → 제목 → 설명 두 줄 → 검정 알약 — 구현(실측). 그림은 우리 것 · 글은 역할만 같고 우리 말.
 *             있을 때: 날짜 묶음(오늘 · 어제 · 날짜 — 실측 042, 기억 칸과 같은 묶음 줄) → 카드(한 일 제목 · '시각 · 한 일') — 에이전트가 스스로 한 일(예약 실행 기록).
 *   예약한 작업  '반복' → '한 번' → '멈춤' 묶음(실측 079: 멈추면 아래 묶음으로 옮겨 간다 · 묶음 사이 16 · 카드 사이 10) → 카드(이모지 + 이름 · 줄 · 오른쪽 스위치).
 *             카드 → 상세(schedule/[id]), 스위치 = 멈춤 · 다시 켜기(POST /api/talk/actions toggle_scheduled_action — AI 없음). 멈춘 카드 줄은 하는 때만.
 *             '추천' 묶음(이모지 + 이름 · 설명 · 오른쪽 +) — 구현(실측 모양) · 누르면 대화 입력창 초안(구현(앱 코드: open_character_room_with_draft)).
 * 화면 글은 lib/i18n 표(profile.*)에서 읽는다.
 */
/** 한 일 빈 화면의 맡길 수 있는 일 — 대화 초안 열쇠(lib/talk/asks.ts) 그대로 · 차례는 lib/look/sub-v2-help.json profile.asks */
const PROFILE_ASKS = [{ ask: "plan", Icon: FileText }, { ask: "documents", Icon: Briefcase }, { ask: "homepage", Icon: Globe }] as const;

export function ProfileDone({ items = [], now = 0, kind = "done" }: { items?: ProfileDoneItem[]; now?: number; kind?: "done" | "memory" }) {
  const tr = useT();
  if (items.length) return <div data-profile-done-list="">
    {profileDoneGroups(items, now).map((group) => <div key={group.label} className={styles.doneGroup} data-profile-done-group="">
      <p className={profile.day} data-profile-done-day=""><b>{group.label}</b><span>{group.items.length}</span></p>
      <ul className={styles.cards}>
        {group.items.map((item) => <li key={item.id} className={styles.item}>
          <Link href={item.href} className={`${styles.card} ${styles.cardWide}`} data-profile-done-item={item.id}>
            <strong className={styles.name}>{item.title}</strong>
            <span className={styles.line}>{item.line}</span>
          </Link>
        </li>)}
      </ul>
    </div>)}
  </div>;
  if (kind === "done") return <div className={styles.ask} data-profile-done="">
    <p className={styles.askTitle} data-profile-done-title="">{tr("profile.done.empty.title")}</p>
    <p className={styles.askText} data-profile-done-text="">{tr("profile.done.empty.text")}</p>
    <h3 className={styles.askHead} data-profile-ask-head="">{tr("profile.done.suggest.title")}</h3>
    <ul className={styles.askList}>
      {PROFILE_ASKS.map(({ ask, Icon }) => <li key={ask}>
        <Link href={talkAskHref(ask)} className={styles.askCard} data-profile-ask={ask}>
          <span className={styles.askIcon} aria-hidden="true"><Icon size={20} strokeWidth={2} /></span>
          <span className={styles.askBody}><strong className={styles.askName}>{tr(`profile.done.suggest.${ask}`)}</strong><span className={styles.askLine}>{tr(`profile.done.suggest.${ask}.line`)}</span></span>
          <ChevronRight className={styles.askGo} size={18} strokeWidth={2} aria-hidden="true" />
        </Link>
      </li>)}
    </ul>
    <Link href="/plan/talk" className={styles.askButton} data-profile-done-button="">{tr("profile.done.empty.button")}</Link>
  </div>;
  return <div className={styles.done} data-profile-done="">
    <svg className={styles.doneArt} viewBox="0 0 101 59" aria-hidden="true" data-profile-done-art="">
      <rect x="6" y="20" width="34" height="34" rx="5" fill="#E9E9E9" />
      <path d="M6 30h34" stroke="#D6D6D6" strokeWidth="2" />
      <rect x="34" y="6" width="32" height="44" rx="5" fill="#F4F4F4" stroke="#DADADA" strokeWidth="1.5" />
      <path d="M41 17h18M41 24h18M41 31h12" stroke="#BDBDBD" strokeWidth="2" strokeLinecap="round" />
      <rect x="60" y="24" width="35" height="30" rx="6" fill="#4C4C4C" />
      <path d="M70 24v-4a7.5 7.5 0 0 1 15 0v4" fill="none" stroke="#4C4C4C" strokeWidth="2.5" />
    </svg>
    <p className={styles.doneTitle} data-profile-done-title="">{tr(kind === "memory" ? "profile.memory.empty.title" : "profile.done.empty.title")}</p>
    <p className={styles.doneText} data-profile-done-text="">{tr(kind === "memory" ? "profile.memory.empty.text" : "profile.done.empty.text")}</p>
    <Link href="/plan/talk" className={styles.doneButton} data-profile-done-button="">{tr(kind === "memory" ? "profile.memory.empty.button" : "profile.done.empty.button")}</Link>
  </div>;
}

type Saved = { status: "idle" } | { status: "failed"; message: string | null };
async function toggle(id: string, paused: boolean): Promise<{ ok: true; nextRunAt: string | null } | { ok: false; message: string | null }> {
  const res = await fetch("/api/talk/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action_id: crypto.randomUUID(), kind: "toggle_scheduled_action", payload: { id, paused } }) }).catch(() => null);
  const body = res ? await res.json().catch(() => null) as { action?: { nextRunAt?: string | null }; error?: { message?: string } } | null : null;
  if (res?.ok) return { ok: true, nextRunAt: body?.action?.nextRunAt ?? null };
  return { ok: false, message: body?.error?.message ?? null };
}

export function ProfileSchedules({ initial, now }: { initial: ProfileSchedule[] | null; now: number }) {
  const tr = useT();
  const [items, setItems] = useState<ProfileSchedule[]>(initial ?? []);
  const [busy, setBusy] = useState<string | null>(null);
  const [saved, setSaved] = useState<Saved>({ status: "idle" });
  const taken = new Set(items.map((item) => item.name));
  const recommended = PROFILE_RECOMMENDED.filter((item) => !taken.has(item.name));
  const flip = async (item: ProfileSchedule) => {
    if (busy) return;
    const on = !item.on;
    setBusy(item.id); setSaved({ status: "idle" });
    setItems((list) => list.map((row) => (row.id === item.id ? { ...row, on } : row)));
    const result = await toggle(item.id, !on);
    setItems((list) => list.map((row) => (row.id === item.id ? (result.ok ? { ...row, on, nextRunAt: result.nextRunAt } : { ...row, on: item.on }) : row)));
    if (!result.ok) setSaved({ status: "failed", message: result.message });
    setBusy(null);
  };
  const groups = profileScheduleGroups(items);
  return <div data-profile-schedules="">
    {!initial && <p className={styles.status} role="status">{tr("profile.schedules.failed")}</p>}
    {groups.map((group) => <div key={group.id} className={styles.group}>
      <p className={styles.label} data-profile-schedule-group={group.id}>{tr(`profile.group.${group.id}`)}</p>
      <ul className={styles.cards}>
        {group.rows.map((item) => <li key={item.id} className={styles.item}>
          <Link href={scheduleDetailHref(item.id)} className={styles.card} data-profile-schedule={item.id}>
            <strong className={styles.name}><span className={styles.emoji} aria-hidden="true">{item.emoji}</span><span data-profile-schedule-name="">{item.name}</span></strong>
            <span className={styles.line} data-profile-schedule-line="">{profileScheduleLine(item, now)}</span>
          </Link>
          <button type="button" role="switch" aria-checked={item.on} aria-label={tr(item.on ? "profile.switch.pause" : "profile.switch.resume", { name: item.name })} className={styles.switch} disabled={busy === item.id} onClick={() => void flip(item)} data-profile-schedule-switch={item.on ? "on" : "off"}><span aria-hidden="true" /></button>
        </li>)}
      </ul>
    </div>)}
    {saved.status === "failed" && <p className={styles.status} role="status">{saved.message ?? tr("profile.toggle.failed")}</p>}
    {recommended.length > 0 && <div className={styles.group} data-profile-recommend="">
      <p className={styles.label} data-profile-schedule-group="recommend">{tr("profile.group.recommend")}</p>
      <ul className={`${styles.cards} ${styles.recCards}`}>
        {recommended.map((item) => <li key={item.ask} className={styles.item}>
          <Link href={profileRecommendHref(item.ask)} className={`${styles.card} ${styles.rec}`} aria-label={tr("profile.recommend.ask", { name: item.name })} data-profile-recommend-item={item.ask}>
            <strong className={styles.name}><span className={styles.emoji} aria-hidden="true">{item.emoji}</span>{item.name}</strong>
            <span className={styles.recText}>{item.text}</span>
            <Plus className={styles.recPlus} size={24} strokeWidth={2} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>
    </div>}
  </div>;
}
