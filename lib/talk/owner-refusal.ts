import { NextResponse } from "next/server";
import { planOwnerKey } from "../plan-builder/account-linking";
import { TALK_OWNER_CHANGED_CODE, TALK_OWNER_HEADER, talkUploadRefused } from "./device-owner";
import { talkFailLine } from "./fail-table";

/*
 * 옛 화면의 쓰기 거절 — 서버의 한 곳(응답까지 여기서 만든다).
 * 규칙: 대화 화면이 화면에 있던 대화 내용을 서버로 싣거나 계정의 대화 기록을 지우는 요청은, 그 화면의 주인(서버가 화면을 그릴 때 확인한 계정)을 함께 싣는다.
 *       서버는 그 주인이 지금 로그인한 계정과 다르면 받지 않는다(409 TALK_OWNER_CHANGED). 주인을 안 실은 요청은 그대로 받는다(옛 화면 코드 · 배포 중 옛 묶음).
 *   까닭       계정 A 로 그린 화면이 로그인이 B 로 바뀐 줄 모르고 A 의 지난 말(history)을 B 의 대화로 싣거나 B 의 서버 기록을 비울 수 있었다
 *   주인 값    화면이 받은 계정 값(planOwnerKey — /api/plan/state 의 accountKey 와 같은 값 · 자격 증명이 아니다). 계정은 늘 로그인에서 정한다:
 *              실어 온 값은 '받지 않을 까닭'으로만 쓴다 — 그 값으로 다른 계정의 일을 하게 되지는 않는다
 *   싣는 자리  머리줄 x-talk-owner(화면의 한 길 lib/talk/history-sync.ts talkWrite) · 몸통의 owner(기록 올리기). 어느 한쪽이라도 다르면 받지 않는다
 *   부르는 때  로그인 확인 뒤 · 몸통의 내용을 쓰는 일(AI 부르기 · 사업 만들기 · 저장 · 지우기)보다 앞
 * 손님이 읽는 한 줄은 대화 실패 표(lib/talk/fail-table.ts owner_changed)에서 온다. 규칙 시험: scripts/rule-device-talk-owner.test.ts 규칙 6(길을 직접 불러 본다)
 */
export function talkOwnerRefusal(request: Request, ownerHash: string, body?: unknown): Response | null {
  const carried: unknown[] = [request.headers.get(TALK_OWNER_HEADER) ?? undefined, body && typeof body === "object" && !Array.isArray(body) ? (body as { owner?: unknown }).owner : undefined];
  if (!carried.some((sent) => talkUploadRefused(sent, planOwnerKey(ownerHash)))) return null;
  return NextResponse.json({ error: { code: TALK_OWNER_CHANGED_CODE, message: talkFailLine(TALK_OWNER_CHANGED_CODE) } }, { status: 409, headers: { "Cache-Control": "private, no-store, max-age=0" } });
}
