import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { DeviceAccountClaim } from "../../../components/device-account-claim";
import { planOwnerKey } from "../../../lib/plan-builder/account-linking";
import { TalkSideLogin } from "../../../components/talk-side-screen";
import { friendsPageOn } from "../../../lib/people/friends-server";
import { peopleIdeasFor } from "../../../lib/people/ideas";
import { staffLearnPageOn } from "../../../lib/staff-learn/server";
import { staffMapPageOn } from "../../../lib/staff-map/server";
import { talkPageGate } from "../../../lib/talk/server";
import People from "./People";
import { PEOPLE_TITLE } from "./PeopleHead";

export const metadata: Metadata = { title: "사람 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 사람 — 아래 탭 줄 셋째 칸(참고 앱 실측 2-5). 직원 · 거래처를 이 기기에 적어 둔다(운영 DB 없음 — lib/people/store.ts).
 * 직원 연결 아이디어 시안은 스위치 PEOPLE_IDEAS_ENABLED=1 이고 운영자 계정 또는 모두에게 열기일 때만 덧붙는다(문이 준 gate.sees · 목록 lib/people/ideas.ts).
 * 일 지도 입구(직원 연결 1단계)도 같은 방식 — 스위치 STAFF_MAP_ENABLED=1(기본 꺼짐)이고 운영자 계정 또는 모두에게 열기일 때만(gate.sees · lib/staff-map/server.ts).
 * 업무 가르치기 입구(직원 연결 2단계)도 같은 방식 — 스위치 STAFF_LEARN_ENABLED=1(기본 꺼짐)이고 gate.sees 일 때만(lib/staff-learn/server.ts).
 * 친구 칸은 스위치 PEOPLE_FRIENDS_ENABLED=1 이면 이 화면에 들어온 모든 계정에게(lib/people/friends-server.ts friendsPageOn — 합성 미리보기는 시험 쿠키로도).
 * 문은 자율 채팅과 같다(lib/talk/gate.ts): 꺼져 있거나 운영자 계정이 아니면 없는 화면(404), 로그인 전이면 로그인 안내.
 */
export default async function PeoplePage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={PEOPLE_TITLE} next="/plan/people" />; notFound(); }
  return <><DeviceAccountClaim account={planOwnerKey(gate.identity.ownerHash)} /><People ideas={peopleIdeasFor(gate.sees)} staff={await staffMapPageOn(gate.sees)} learn={staffLearnPageOn(gate.sees)} friends={await friendsPageOn()} /></>;
}
