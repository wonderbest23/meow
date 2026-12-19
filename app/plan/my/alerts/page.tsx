import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Bell, ChevronRight, Headset, MessageSquareText, type LucideIcon } from "lucide-react";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { ALERT_LINKS, MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { serverWorkPrefsStore, workNoticeOwner } from "../../../../lib/prefs/work-notice-prefs-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { WorkAlerts } from "../WorkAlerts";
import { AlertKinds } from "../AlertKinds";
import { AlertsOffNotice } from "../AlertsOffNotice";
import { shownAlertKinds } from "../../../../lib/prefs/alert-kinds";
import { PEOPLE_AGENT_CHAT_ENV, PEOPLE_FRIENDS_ENV, peopleAgentChatEnabled } from "../../../../lib/people/friends-config";
import { friendsPageOn } from "../../../../lib/people/friends-server";
import { pushEnabled } from "../../../../lib/push/config";
import { ScheduleAlertSwitch } from "../ScheduleAlertSwitch";
import { scheduleEnabled } from "../../../../lib/schedule/config";
import { noticeSettingsServer } from "../../../../lib/schedule/server";
import { t } from "../../../../lib/i18n";
import { TALK_PARTNER } from "../../talk/talk-partner";
import styles from "../my.module.css";

/** 아래 링크 줄의 앞 아이콘(ALERT_LINKS 의 id) — 표에 줄이 늘어 여기 없으면 종 모양 */
const LINK_ICONS: Record<string, LucideIcon> = { "stage-alerts": MessageSquareText, "support-badge": Headset };

export const metadata: Metadata = { title: t("ko", "alerts.meta", { name: TALK_PARTNER }) };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 알림 — 2차 시안(사장님 2026-12-16 · 값 lib/look/sub-v2-my.json · 규칙 시험 scripts/rule-sub-v2-my.test.ts): 흰 바탕 · '알림 받기' 대표 카드 · 묶음 이름 + 선으로 나눈 줄 · 오른쪽 스위치.
 *   예전 모양은 참고 앱 알림 설정 화면 실측(2-7-3 — 줄마다 따로 떨어진 알약 · 아래 가운데 설명).
 * 묶음 차례 — 맨 위: 앱 안에서 운영체제 알림이 꺼져 있으면 안내 줄 + 알림 설정 바로가기(AlertsOffNotice — 작업표 04-L145, 운영자 + PUSH_ENABLED).
 *   ① 알림 종류 다섯 줄(알림 받기 · 친구 신청 · 친구 신청 수락 · 다른 AI 와의 대화 · 아침 인사 — 2026-12-06 참고 앱 행동 표 [알림 설정]과 같은 칸, 문구는 우리 말 · AlertKinds).
 *      꺼진 기능(친구 · 남의 AI 와 대화)의 줄은 그리지 않는다(2026-12-20 · lib/prefs/alert-kinds.ts shownAlertKinds).
 *      기기 알림이 꺼져 있어도 · 손님 누구나 줄과 저장이 있다(이 기기 저장 — lib/prefs/alert-kinds.ts)
 *   ② 대신 하는 일 알림 스위치 셋(우리에게만 있는 설정) + 예약한 일 알림(참고 앱 system_owned_actions 칸 · 운영자 + 스위치일 때만)
 *   ③ 이미 있는 설정 화면으로 가는 꺾쇠 줄(진행 단계 안내 문자 · 상담 답변 숫자).
 */
export default async function AlertsPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.alerts.title} next={MY_SUB_SCREENS.alerts.href} />; notFound(); }
  const { identity } = gate;
  // 작업 서버 가명이 없거나(꺼진 서버) 읽지 못하면 null(스위치를 잠그고 왜인지 보인다)
  const workAlerts = await workNoticeOwner(identity.userId).then(async (owner) => { if (!owner) return null; const prefs = await serverWorkPrefsStore().read(owner); return { enabled: prefs.enabled, progress: prefs.progress, hidden: prefs.hidden }; }).catch(() => null);
  // 예약한 일 알림(system_owned_actions) — 운영자 + TALK_SCHEDULE_ENABLED 일 때만 줄이 생긴다. 못 읽으면 기본(켜짐)
  // 알림 종류 줄 — 꺼진 기능의 줄은 그리지 않는다(친구 = 사람 탭 친구 칸과 같은 판단 · 남의 AI 와 대화 = 그 스위치). 거르는 곳은 shownAlertKinds 하나
  const friends = await friendsPageOn();
  const shown = shownAlertKinds((env) => (env === PEOPLE_FRIENDS_ENV ? friends : env === PEOPLE_AGENT_CHAT_ENV ? peopleAgentChatEnabled() : false)).map((kind) => kind.id);
  const scheduleAlerts = gate.sees && scheduleEnabled() ? await noticeSettingsServer().read(identity.ownerHash).then((value) => value.systemOwnedActions).catch(() => true) : null;
  return <SubScreen id="alerts" title={MY_SUB_SCREENS.alerts.title} tone="white">
    {gate.sees && pushEnabled() ? <AlertsOffNotice /> : null}
    <AlertKinds shown={shown} />
    <WorkAlerts initial={workAlerts}>{scheduleAlerts !== null ? <ScheduleAlertSwitch initial={scheduleAlerts} /> : null}</WorkAlerts>
    <section className={`${styles.v2} ${styles.v2Group}`} aria-labelledby="my-alert-group-more" data-my-alert-links="">
      <h2 id="my-alert-group-more" className={styles.v2GroupLabel}>{t("ko", "alerts.group.more")}</h2>
      <div className={styles.v2List}>
        {ALERT_LINKS.map((link) => {
          const Icon = LINK_ICONS[link.id] ?? Bell;
          return <Link key={link.id} className={styles.v2Row} href={link.href} aria-describedby={`my-alert-${link.id}`} data-my-alert-link={link.id}>
            <Icon className={styles.v2Icon} aria-hidden="true" />
            <span className={styles.v2Text}>
              <span className={styles.v2Title}>{link.label}</span>
              <span id={`my-alert-${link.id}`} className={styles.v2Line}>{link.line}</span>
            </span>
            <ChevronRight className={styles.v2Chev} aria-hidden="true" />
          </Link>;
        })}
      </div>
    </section>
  </SubScreen>;
}
