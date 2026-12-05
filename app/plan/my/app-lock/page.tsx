import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { MY_SUB_SCREENS } from "../../../../lib/prefs/settings-menu";
import { serverWorkPrefsStore, workNoticeOwner } from "../../../../lib/prefs/work-notice-prefs-server";
import { talkPageGate } from "../../../../lib/talk/server";
import { SubScreen } from "../SubScreen";
import { AppLockSwitches } from "../AppLockSwitches";

export const metadata: Metadata = { title: "앱 잠금 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 내 설정 › 앱 잠금 — 참고 앱 '계정 보호 › 앱 잠금' 실측(명세 10 의 12-3-b): 회색 바탕 + 흰 카드 하나에 스위치 줄 둘.
 *   ① 앱 잠금 켜기(제목 + 설명) — 기기 부품이 있는 새 앱에서만 켤 수 있다(lib/native-device.ts)
 *   ② 알림에서 내용 가리기(제목만) — 작업 알림의 '내용 숨김'(운영 표 work_notice_prefs.hidden)과 같은 값
 */
export default async function AppLockPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={MY_SUB_SCREENS.appLock.title} next={MY_SUB_SCREENS.appLock.href} />; notFound(); }
  const hidden = await workNoticeOwner(gate.identity.userId).then(async (owner) => (owner ? (await serverWorkPrefsStore().read(owner)).hidden : null)).catch(() => null);
  return <SubScreen id="appLock" title={MY_SUB_SCREENS.appLock.title} tone="gray">
    <AppLockSwitches hidden={hidden} />
  </SubScreen>;
}
