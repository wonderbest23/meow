import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { ADD_FRIEND_HREF, FRIENDS_TEXT } from "../../../../lib/people/friends-config";
import { friendsPageOn } from "../../../../lib/people/friends-server";
import { talkPageGate } from "../../../../lib/talk/server";
import AddFriend from "./AddFriend";

export const metadata: Metadata = { title: "친구 요청 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 친구 초대 링크를 연 화면(/plan/people/add?invite=…) — 보낸 사람 이름을 보이고, 내 이름을 적어 친구 요청을 보낸다(lib/people/friends.ts).
 * 문은 사람 탭과 같다(talkPageGate: 로그인 전이면 로그인 안내 — 돌아올 곳에 같은 링크), 그다음 친구 스위치(PEOPLE_FRIENDS_ENABLED)가 꺼져 있으면 없는 화면.
 * 링크 안의 값은 봉인돼 있어 화면은 그대로 서버에 넘기기만 한다. 규칙 시험: scripts/people-friends.test.ts 가3 · 화면 규칙 scripts/ui-rules.d/people-friends.mjs
 */
export default async function AddFriendPage({ searchParams }: { searchParams: Promise<{ invite?: string | string[] }> }) {
  const { invite } = await searchParams;
  const token = typeof invite === "string" ? invite.slice(0, 2_000) : "";
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title={FRIENDS_TEXT.addTitle} next={`${ADD_FRIEND_HREF}?invite=${encodeURIComponent(token)}`} />; notFound(); }
  if (!(await friendsPageOn())) notFound();
  return <AddFriend invite={token} />;
}
