import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../../components/device-account-claim";
import { planOwnerKey } from "../../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { talkPageGate } from "../../../../lib/talk/server";
import PersonProfile from "./PersonProfile";

export const metadata: Metadata = { title: "사람 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 사람 프로필(/plan/people/<번호>) — 참고 앱 실측 명세 10 §12-4. 사람은 이 기기에만 있어 화면이 이 기기 목록에서 찾는다(lib/people/store.ts).
 * 문은 사람 탭과 같다(lib/talk/gate.ts): 꺼져 있거나 운영자 계정이 아니면 없는 화면(404), 로그인 전이면 로그인 안내.
 */
export default async function PersonPage({ params }: { params: Promise<{ id: string }> }) {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="사람" next="/plan/people" />; notFound(); }
  const { id } = await params;
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><PersonProfile id={decodeURIComponent(id)} /></>;
}
