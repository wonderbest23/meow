import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { t, translator } from "../../../../../../lib/i18n";
import { requestLocale } from "../../../../../../lib/i18n/server";
import { scheduleStoreServer } from "../../../../../../lib/schedule/server";
import { talkPageGate } from "../../../../../../lib/talk/server";
import { talkProfileOn } from "../../../../../../lib/talk/profile-server";
import { PROFILE_RUNS_SHOWN, profileHref, profileOnceLine, profileRuleLine, profileRunRows, SCHEDULE_ID } from "../../../../../../lib/talk/profile-view";
import { ScreenBackdrop } from "../../../../../../components/screen-backdrop";
import { TalkLogin } from "../../../TalkLogin";
import { TALK_PARTNER } from "../../../talk-partner";
import { ScheduleMore } from "./ScheduleMore";
import profile from "../../profile.module.css";
import styles from "../../tabs.module.css";

export const metadata: Metadata = { title: t("ko", "profile.meta.schedule", { name: TALK_PARTNER }) };
export const dynamic = "force-dynamic";

/*
 * 예약 하나(상세) — 참고 앱 실측(10 문서 12-2 · 캡처 12-2-c · 2026-12-06 실측 059 · 069): 하위 화면(← 원 · 가운데 이름 · 오른쪽 ⋮ 원) · 흰 카드 하나에 '할 일' + 설명 / '하는 때' + 값.
 *   그 아래 '실행 기록' — 회차마다 한 줄(날짜 · 얼마 전, 최신이 위 — 실측 069 값 profile/record.*). 누르면 그 회차의 걸음 기록(run/[runId]).
 *   ⋮ → 작은 메뉴 세 줄(고치기 · 멈추기 · 지우기 — ScheduleMore). 고치기는 폼이 아니라 대화로(실측 061 · 062).
 * 문: 프로필과 같다(자율 채팅 문 + 예약이 이 계정에게 열림 — lib/talk/profile-server.ts). 남의 예약 · 없는 번호 · 초안(확정 전)이면 404.
 */
export default async function TalkScheduleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const on = talkProfileOn({ operator: gate.operator });
  const { id } = await params;
  if (!on?.schedule || !SCHEDULE_ID.test(id)) notFound();
  const entry = await scheduleStoreServer().entry(gate.identity.ownerHash, { scheduleId: id }).catch(() => null);
  if (!entry || entry.schedule.status === "draft") notFound();
  const runs = await scheduleStoreServer().runs(gate.identity.ownerHash, entry.schedule.id, PROFILE_RUNS_SHOWN).catch(() => []);
  const rows = profileRunRows(runs, Date.now(), entry.schedule.id);
  const tr = translator((await requestLocale({ operator: gate.operator })).locale);
  return <main className={profile.page} data-profile-schedule-detail={entry.schedule.id} data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={profileHref("scheduled")} className={profile.back} aria-label={tr("profile.back.scheduled")} data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <header className={styles.head}>
      <h1 className={styles.title} data-profile-schedule-title="">{entry.playbook.name}</h1>
      <ScheduleMore id={entry.schedule.id} name={entry.playbook.name} paused={entry.schedule.status === "paused"} />
    </header>
    <section className={styles.box} data-profile-schedule-box="">
      <h2 className={styles.boxLabel}>{tr("profile.detail.task")}</h2>
      <p className={styles.boxValue} data-profile-schedule-task="">{entry.playbook.body.task}</p>
      <h2 className={styles.boxLabel}>{tr("profile.detail.when")}</h2>
      <p className={styles.boxValue} data-profile-schedule-when="">{profileRuleLine(entry.schedule.rule) ?? profileOnceLine(entry.schedule.rule, entry.schedule.nextRunAt)}</p>
    </section>
    <section className={styles.record} data-profile-runs="">
      <h2 className={styles.recordLabel}>{tr("profile.detail.runs")}</h2>
      {rows.length ? <ul className={styles.recordList}>
        {rows.map((row) => <li key={row.id}>
          <Link href={row.href} className={styles.recordRow} data-profile-run={row.id}>
            <span className={styles.recordDate}>{row.date}</span>
            <span className={styles.recordAgo}>{row.ago}</span>
          </Link>
        </li>)}
      </ul> : <p className={styles.status} data-profile-runs-empty="">{tr("profile.detail.runs.empty")}</p>}
    </section>
  </main>;
}
