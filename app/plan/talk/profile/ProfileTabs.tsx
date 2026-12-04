"use client";

import Link from "next/link";
import { useState } from "react";
import { Plus } from "lucide-react";
import { PROFILE_RECOMMENDED, profileRecommendHref, profileScheduleLine, scheduleDetailHref, type ProfileDoneItem, type ProfileSchedule } from "../../../../lib/talk/profile-view";
import styles from "./tabs.module.css";

/*
 * 프로필 첫째 · 둘째 칸 — 참고 앱 실측(10 문서 12-2 · 캡처 12-2-a · 12-2-b, 값 lib/talk/profile-measured.json · 모양 tabs.module.css 머리 주석).
 *   한 일     비었을 때: 그림 → 제목 → 설명 두 줄 → 검정 알약(누르면 대화로) — 구현(실측). 그림은 우리 것 · 글은 역할만 같고 우리 말.
 *             있을 때: 에이전트가 스스로 한 일(예약 실행 기록 — system_owned_actions, 명세 05 [확인]) 카드 — 구현(대입: 예약 카드 모양 · 스위치 자리 없음).
 *   예약한 작업  '반복' 묶음 → 카드(이모지 + 이름 · '매일 오전 7:24 · 9시간 뒤 실행' · 오른쪽 스위치) — 구현(실측). 카드 → 상세(schedule/[id]), 스위치 = 멈춤 · 다시 켜기
 *             (POST /api/talk/actions toggle_scheduled_action — AI 없음). '한 번' 묶음 — 구현(대입: '반복' 라벨 · 카드).
 *             '추천' 묶음(이모지 + 이름 · 설명 #AFAFAF · 오른쪽 + #AFAFAF, 81 · 두 줄이면 100) — 구현(실측 모양) · 누르면 대화 입력창 초안(구현(앱 코드: open_character_room_with_draft)).
 *             예약이 하나도 없으면 '추천' 묶음만 — 구현(대입: 실측 추천 묶음).
 */
const DONE_EMPTY = { title: "맡긴 일이 아직 없어요", text: "사업계획서, 서류 준비, 사이트에서 하는 일을\n대화로 부탁해 보세요.", button: "대화로 부탁하기" };
export const MEMORY_EMPTY = { title: "아직 남긴 기억이 없어요", text: "대화를 나누면 한 일과 다음 할 일을\n여기에 남겨 둘게요.", button: "대화 시작하기" };
export function ProfileDone({ items = [], copy = DONE_EMPTY }: { items?: ProfileDoneItem[]; copy?: typeof DONE_EMPTY }) {
  if (items.length) return <ul className={styles.cards} data-profile-done-list="">
    {items.map((item) => <li key={item.id} className={styles.item}>
      <Link href={item.href} className={`${styles.card} ${styles.cardWide}`} data-profile-done-item={item.id}>
        <strong className={styles.name}>{item.title}</strong>
        <span className={styles.line}>{item.line}</span>
      </Link>
    </li>)}
  </ul>;
  return <div className={styles.done} data-profile-done="">
    <svg className={styles.doneArt} viewBox="0 0 101 59" aria-hidden="true" data-profile-done-art="">
      <rect x="6" y="20" width="34" height="34" rx="5" fill="#E9E9E9" />
      <path d="M6 30h34" stroke="#D6D6D6" strokeWidth="2" />
      <rect x="34" y="6" width="32" height="44" rx="5" fill="#F4F4F4" stroke="#DADADA" strokeWidth="1.5" />
      <path d="M41 17h18M41 24h18M41 31h12" stroke="#BDBDBD" strokeWidth="2" strokeLinecap="round" />
      <rect x="60" y="24" width="35" height="30" rx="6" fill="#4C4C4C" />
      <path d="M70 24v-4a7.5 7.5 0 0 1 15 0v4" fill="none" stroke="#4C4C4C" strokeWidth="2.5" />
    </svg>
    <p className={styles.doneTitle} data-profile-done-title="">{copy.title}</p>
    <p className={styles.doneText} data-profile-done-text="">{copy.text}</p>
    <Link href="/plan/talk" className={styles.doneButton} data-profile-done-button="">{copy.button}</Link>
  </div>;
}

type Saved = { status: "idle" } | { status: "failed"; message: string };
async function toggle(id: string, paused: boolean): Promise<{ ok: true; nextRunAt: string | null } | { ok: false; message: string }> {
  const res = await fetch("/api/talk/actions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action_id: crypto.randomUUID(), kind: "toggle_scheduled_action", payload: { id, paused } }) }).catch(() => null);
  const body = res ? await res.json().catch(() => null) as { action?: { nextRunAt?: string | null }; error?: { message?: string } } | null : null;
  if (res?.ok) return { ok: true, nextRunAt: body?.action?.nextRunAt ?? null };
  return { ok: false, message: body?.error?.message ?? "연결이 고르지 않아 바꾸지 못했어요. 다시 눌러 주세요." };
}

export function ProfileSchedules({ initial, now }: { initial: ProfileSchedule[] | null; now: number }) {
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
  const groups = ([["repeat", "반복"], ["once", "한 번"]] as const).map(([id, label]) => ({ id, label, rows: items.filter((item) => item.group === id) })).filter((group) => group.rows.length);
  return <div data-profile-schedules="">
    {!initial && <p className={styles.status} role="status">예약을 지금 읽지 못했어요. 잠시 뒤에 다시 열어 주세요.</p>}
    {groups.map((group) => <div key={group.id} className={styles.group}>
      <p className={styles.label} data-profile-schedule-group={group.id}>{group.label}</p>
      <ul className={styles.cards}>
        {group.rows.map((item) => <li key={item.id} className={styles.item}>
          <Link href={scheduleDetailHref(item.id)} className={styles.card} data-profile-schedule={item.id}>
            <strong className={styles.name}><span className={styles.emoji} aria-hidden="true">{item.emoji}</span><span data-profile-schedule-name="">{item.name}</span></strong>
            <span className={styles.line} data-profile-schedule-line="">{profileScheduleLine(item, now)}</span>
          </Link>
          <button type="button" role="switch" aria-checked={item.on} aria-label={`${item.name} ${item.on ? "멈추기" : "다시 켜기"}`} className={styles.switch} disabled={busy === item.id} onClick={() => void flip(item)} data-profile-schedule-switch={item.on ? "on" : "off"}><span aria-hidden="true" /></button>
        </li>)}
      </ul>
    </div>)}
    {saved.status === "failed" && <p className={styles.status} role="status">{saved.message}</p>}
    {recommended.length > 0 && <div className={styles.group} data-profile-recommend="">
      <p className={styles.label} data-profile-schedule-group="recommend">추천</p>
      <ul className={styles.cards}>
        {recommended.map((item) => <li key={item.ask} className={styles.item}>
          <Link href={profileRecommendHref(item.ask)} className={`${styles.card} ${styles.rec}`} aria-label={`${item.name} 예약 부탁하기`} data-profile-recommend-item={item.ask}>
            <strong className={styles.name}><span className={styles.emoji} aria-hidden="true">{item.emoji}</span>{item.name}</strong>
            <span className={styles.recText}>{item.text}</span>
            <Plus className={styles.recPlus} size={24} strokeWidth={2} aria-hidden="true" />
          </Link>
        </li>)}
      </ul>
    </div>}
  </div>;
}
