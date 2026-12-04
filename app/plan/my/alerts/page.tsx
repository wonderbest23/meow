import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { ALERT_LINKS, MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { serverWorkPrefsStore, workNoticeOwner } from "../../../../lib/prefs/work-notice-prefs-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { WorkAlerts } from "../WorkAlerts";
import { ScheduleAlertSwitch } from "../ScheduleAlertSwitch";
import { PromoAlertSwitch } from "../PromoAlertSwitch";
import { pushEnabled } from "../../../../lib/push/config";
import { pushServiceDeps } from "../../../../lib/push/app-server";
import { scheduleEnabled } from "../../../../lib/schedule/config";
import { noticeSettingsServer } from "../../../../lib/schedule/server";
import styles from "../my.module.css";

export const metadata: Metadata = { title: "알림 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 알림 — 참고 앱 알림 설정 화면 실측(2-7-3): 흰 바탕 · 줄마다 따로 떨어진 알약 · 오른쪽 스위치 · 아래 가운데 설명.
 * 줄은 우리 것만 — 대신 하는 일 알림 스위치 셋(우리에게만 있는 설정, 그대로 둔다) + 예약한 일 알림(참고 앱 system_owned_actions 칸 · 운영자 + 스위치일 때만)
 *   + 광고 알림 받기(참고 앱 ad_notice 의 수신거부가 오는 줄 · 운영자 + PUSH_ENABLED 일 때만, 기본 꺼짐)
 *   + 이미 있는 설정 화면으로 가는 알약(진행 단계 안내 문자 · 상담 답변 숫자).
 * 참고 앱의 친구 · 안부 알림 줄은 우리에게 없는 기능이라 만들지 않는다.
 */
export default async function AlertsPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.alerts.title} next={MY_SUB_SCREENS.alerts.href} />; notFound(); }
  const { identity } = gate;
  // 작업 서버 가명이 없거나(꺼진 서버) 읽지 못하면 null(스위치를 잠그고 왜인지 보인다)
  const workAlerts = await workNoticeOwner(identity.userId).then(async (owner) => { if (!owner) return null; const prefs = await serverWorkPrefsStore().read(owner); return { enabled: prefs.enabled, progress: prefs.progress, hidden: prefs.hidden }; }).catch(() => null);
  // 예약한 일 알림(system_owned_actions) — 운영자 + TALK_SCHEDULE_ENABLED 일 때만 줄이 생긴다. 못 읽으면 기본(켜짐)
  const scheduleAlerts = gate.operator && scheduleEnabled() ? await noticeSettingsServer().read(identity.ownerHash).then((value) => value.systemOwnedActions).catch(() => true) : null;
  // 광고 알림 받기 — 운영자 + PUSH_ENABLED 일 때만. 못 읽으면 꺼짐으로 보인다(동의 없이 켜진 것처럼 보이지 않게)
  const promoStore = gate.operator && pushEnabled() ? pushServiceDeps().store : null;
  const promo = promoStore ? await promoStore.promoOf(identity.userId).catch(() => false) : null;
  return <SubScreen id="alerts" title={MY_SUB_SCREENS.alerts.title} tone="white">
    <WorkAlerts initial={workAlerts}>{scheduleAlerts !== null ? <ScheduleAlertSwitch initial={scheduleAlerts} /> : null}{promo !== null ? <PromoAlertSwitch initial={promo} /> : null}</WorkAlerts>
    <div className={styles.pills}>
      {ALERT_LINKS.map((link) => <div key={link.id} className={styles.pillItem}>
        <Link className={styles.pill} href={link.href} aria-describedby={`my-alert-${link.id}`} data-my-alert-link={link.id}>
          <span className={styles.pillLabel}>{link.label}</span>
          <ChevronRight className={styles.chev} size={20} aria-hidden="true" />
        </Link>
        <p id={`my-alert-${link.id}`} className={styles.pillNote}>{link.line}</p>
      </div>)}
    </div>
  </SubScreen>;
}
