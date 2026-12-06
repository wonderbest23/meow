import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { t, translator } from "../../../../../../../../lib/i18n";
import { requestLocale } from "../../../../../../../../lib/i18n/server";
import { scheduleStoreServer } from "../../../../../../../../lib/schedule/server";
import { talkPageGate } from "../../../../../../../../lib/talk/server";
import { talkProfileOn } from "../../../../../../../../lib/talk/profile-server";
import { PROFILE_RUNS_SHOWN, profileRunLog, scheduleDetailHref, SCHEDULE_ID } from "../../../../../../../../lib/talk/profile-view";
import { ScreenBackdrop } from "../../../../../../../../components/screen-backdrop";
import { TalkLogin } from "../../../../../TalkLogin";
import { TALK_PARTNER } from "../../../../../talk-partner";
import profile from "../../../../profile.module.css";
import styles from "../../../../tabs.module.css";

export const metadata: Metadata = { title: t("ko", "profile.meta.run", { name: TALK_PARTNER }) };
export const dynamic = "force-dynamic";

/*
 * 예약 실행 한 회차 — 참고 앱 실측 070(값 lib/measured/registry.json profile/run.*): 하위 화면(← 원 · 가운데 날짜) · 아래로 줄들.
 *   줄 셋 꼴 — 시작(회색) → 한 일(진한 글) → 걸린 시간(회색 · '6초 걸렸어요'). 왼쪽에 줄을 잇는 세로선.
 *   글은 저장된 실행 기록 줄(lib/schedule/runner.ts 의 log)을 그대로 쓴다 — AI 를 부르지 않는다(lib/talk/profile-view.ts profileRunLog).
 * 문: 상세와 같다. 회차는 그 계정 · 그 예약의 최근 회차 안에서만 찾는다 — 남의 예약 · 남의 회차 · 없는 번호면 404.
 */
export default async function TalkScheduleRunPage({ params }: { params: Promise<{ id: string; runId: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin />; notFound(); }
  const on = talkProfileOn({ operator: gate.operator });
  const { id, runId } = await params;
  if (!on?.schedule || !SCHEDULE_ID.test(id) || !SCHEDULE_ID.test(runId)) notFound();
  const runs = await scheduleStoreServer().runs(gate.identity.ownerHash, id, PROFILE_RUNS_SHOWN).catch(() => []);
  const run = runs.find((row) => row.id === runId);
  if (!run) notFound();
  const log = profileRunLog(run);
  const tr = translator((await requestLocale({ operator: gate.operator })).locale);
  return <main className={profile.page} data-profile-run-log={run.id} data-screen-bg="white">
    <ScreenBackdrop />
    <Link href={scheduleDetailHref(id)} className={profile.back} aria-label={tr("profile.back.detail")} data-talk-profile-back=""><ArrowLeft size={24} strokeWidth={2} aria-hidden="true" /></Link>
    <header className={styles.head}>
      <h1 className={styles.title} data-profile-run-title="">{log.title}</h1>
    </header>
    <ol className={styles.run} data-profile-run-lines="">
      {log.lines.map((line, index) => <li key={index} className={styles.runLine} data-kind={line.kind} data-profile-run-line={line.kind}>{line.text}</li>)}
    </ol>
  </main>;
}
