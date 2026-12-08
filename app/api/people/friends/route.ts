import { NextResponse } from "next/server";
import { agentIdentity, crossSiteBlocked } from "../../../../lib/agent/remote/server";
import { readBoundedJson } from "../../../../lib/http/bounded-json";
import { actOnFriend, blockByInvite, listFriends, makeInvite, readInvite, sendRequest } from "../../../../lib/people/friends";
import { friendsDeps, NO_STORE } from "../../../../lib/people/friends-server";
import { enforceRateLimit } from "../../../../lib/rate-limit";

export const runtime = "nodejs";

/*
 * 친구(계정끼리) — 스위치(PEOPLE_FRIENDS_ENABLED)가 켜지면 로그인한 모든 계정, 꺼져 있으면 404(lib/people/friends.ts 의 문). AI 를 부르지 않는다.
 *   GET                         내 사람 줄(받은 요청 · 친구 · 보낸 요청 · 막은 사람) — 상대 계정 값 없이 줄 번호로
 *   GET ?invite=…               초대 링크를 연 사람에게 — 보낸 사람 이름 · 지금 사이
 *   POST { op: "invite", name } 초대 링크 만들기(7일)
 *   POST { op: "request", invite, name } 친구 요청 보내기
 *   POST { op: "act", action, link, level? } 수락 · 거절 · 요청 취소 · 친구 끊기 · 막기 · 막기 풀기 · 공개 단계
 *   POST { op: "block-invite", invite }    초대 링크를 보낸 사람 막기(친구 요청 화면의 [신고 없이 막기]) — 답에는 상태만(상대 계정 값 없음)
 * 규칙 시험: scripts/people-friends.test.ts
 */
export async function GET(request: Request) {
  const limited = await enforceRateLimit("people-friends-read", request, { limit: 60, windowMs: 60_000 });
  if (limited) return limited;
  const invite = new URL(request.url).searchParams.get("invite");
  const identity = await agentIdentity();
  const result = invite !== null ? await readInvite(identity, invite, friendsDeps) : await listFriends(identity, friendsDeps);
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

export async function POST(request: Request) {
  const cross = crossSiteBlocked(request);
  if (cross) return cross;
  const limited = await enforceRateLimit("people-friends-write", request, { limit: 30, windowMs: 60_000 });
  if (limited) return limited;
  const body = await readBoundedJson(request, 2_000).catch(() => null) as { op?: unknown } | null;
  const identity = await agentIdentity();
  const result = body?.op === "invite" ? await makeInvite(identity, body, friendsDeps)
    : body?.op === "request" ? await sendRequest(identity, body, friendsDeps)
      : body?.op === "act" ? await actOnFriend(identity, body, friendsDeps)
      : body?.op === "block-invite" ? await blockInviteView(identity, (body as { invite?: unknown }).invite)
        : { status: 400, body: { error: { code: "BAD_REQUEST", message: "할 일을 알 수 없어요." } } };
  return NextResponse.json(result.body, { status: result.status, headers: NO_STORE });
}

/** 초대 링크 막기 — 화면에는 상태만 보낸다(상대 계정 값 · 이름은 빼고) */
async function blockInviteView(identity: Awaited<ReturnType<typeof agentIdentity>>, invite: unknown) {
  const result = await blockByInvite(identity, invite, friendsDeps);
  return result.status === 200 && "state" in result.body ? { status: 200, body: { state: result.body.state } } : result;
}
