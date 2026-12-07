import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../../components/device-account-claim";
import { planOwnerKey } from "../../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { WORK_MAP_HREF } from "../../../../lib/staff-map/config";
import { staffGoogleReady, staffMapPageOn, staffMapPreviewCookie } from "../../../../lib/staff-map/server";
import { WORK_MAP_TEXT } from "../../../../lib/staff-map/text";
import { talkPageGate } from "../../../../lib/talk/server";
import WorkMapScreen from "./WorkMap";

export const metadata: Metadata = { title: "일 지도 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 일 지도(/plan/people/work-map) — 직원 연결 1단계: 권한 한 번 → 자동 분류 → 되풀이 일 카드(lib/staff-map).
 * 문은 사람 탭과 같고(lib/talk/gate.ts), 그 위에 스위치 STAFF_MAP_ENABLED=1(기본 꺼짐) + 운영자 계정 또는 모두에게 열기(gate.sees)일 때만. 아니면 없는 화면(404).
 * 합성 미리보기에서는 쿠키 syn_staffmap=1 로 열고, 구글 대신 시험 자료(사무실 · 알림 9할 메일함)로 훑는다.
 */
export default async function WorkMapPage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={WORK_MAP_TEXT.title} next={WORK_MAP_HREF} />; notFound(); }
  if (!(await staffMapPageOn(gate.sees))) notFound();
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><WorkMapScreen google={await staffGoogleReady()} preview={await staffMapPreviewCookie()} /></>;
}
