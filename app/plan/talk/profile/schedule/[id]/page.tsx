import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { scheduleStoreServer } from "../../../../../../lib/schedule/server";
import { talkPageGate } from "../../../../../../lib/talk/server";
import { talkProfileOn } from "../../../../../../lib/talk/profile-server";
import { profileHref, profileOnceLine, profileRuleLine, SCHEDULE_ID } from "../../../../../../lib/talk/profile-view";
import { TalkLogin } from "../../../TalkLogin";
import { ScheduleMore } from "./ScheduleMore";
import profile from "../../profile.module.css";
import styles from "../../tabs.module.css";

export const metadata: Metadata = { title: "예약 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 예약 하나(상세) — 참고 앱 실측(10 문서 12-2 · 캡처 12-2-c · 12-2-d): 하위 화면(← 원 · 가운데 이름 · 오른쪽 ⋮ 원) · 흰 카드 하나에 '할 일' + 설명 / '하는 때' + 값. 단추 없음.
 *   ⋮ → 작은 메뉴 두 줄(고치기 · 멈추기 — ScheduleMore). 지우기 줄은 참고 앱에도 없다. 고치기는 폼이 아니라 대화로(캡처 12-2-f).
 * 문: 프로필과 같다(자율 채팅 문 + 운영자 + 예약 스위치). 남의 예약 · 없는 번호 · 초안(확정 전)이면 404.
 */
export default async function TalkScheduleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const on = talkProfileOn({ operator: gate.operator });
  const { id } = await params;
  if (!on?.schedule || !SCHEDULE_ID.test(id)) notFound();
  const entry = await scheduleStoreServer().entry(gate.identity.ownerHash, { scheduleId: id }).catch(() => null);
  if (!entry || entry.schedule.status === "draft") notFound();
  return <main className={profile.page} data-profile-schedule-detail={entry.schedule.id}>
    <Link href={profileHref("scheduled")} className={profile.back} aria-label="예약 목록으로 돌아가기" data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <header className={styles.head}>
      <h1 className={styles.title} data-profile-schedule-title="">{entry.playbook.name}</h1>
      <ScheduleMore id={entry.schedule.id} paused={entry.schedule.status === "paused"} />
    </header>
    <section className={styles.box} data-profile-schedule-box="">
      <h2 className={styles.boxLabel}>할 일</h2>
      <p className={styles.boxValue} data-profile-schedule-task="">{entry.playbook.body.task}</p>
      <h2 className={styles.boxLabel}>하는 때</h2>
      <p className={styles.boxValue} data-profile-schedule-when="">{profileRuleLine(entry.schedule.rule) ?? profileOnceLine(entry.schedule.rule, entry.schedule.nextRunAt)}</p>
    </section>
  </main>;
}
