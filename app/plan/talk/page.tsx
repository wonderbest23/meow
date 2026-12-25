import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { talkExtrasOn } from "../../../lib/talk/extras";
import { talkPageGate } from "../../../lib/talk/server";
import { renewVaultAccessOnVisit, vaultAccessEnabled } from "../../../lib/agent/vault-access";
import { vaultAccessDeps } from "../../../lib/agent/vault-access-server";
import { artifactsOpen } from "../../../lib/artifacts/server";
import Talk from "./Talk";
import { talkMemoryServer } from "../../../lib/talk/memory-server";
import { TalkMemoryProvider } from "./talk-memory";
import { talkProfileOn } from "../../../lib/talk/profile-server";
import { TalkProfileProvider } from "./talk-profile";
import { TalkLogin } from "./TalkLogin";
import type { TalkLoginParams } from "../../../lib/talk/login-next";
import { talkEventsEnabled } from "../../../lib/talk/live-events";
import { planOwnerKey } from "../../../lib/plan-builder/account-linking";

export const metadata: Metadata = { title: "오늘창업과 대화 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 자율 채팅 — 하나의 열린 대화로 사업 정리 · 계획서 · 대행까지(docs/자율-채팅-2026-12-04.md). 기존 /plan/studio 는 그대로 둔다.
 * 문(lib/talk/gate.ts): 환경값 TALK_ENABLED 가 "1" 이고 운영자 계정일 때만 열린다(TALK_OPEN_TO_ALL 이 "1" 이면 로그인 손님도). 꺼져 있으면 없는 화면(404), 열리지 않은 계정은 /plan, 로그인 전이면 로그인 안내.
 * 들어오는 길: 메뉴 첫 줄 '대화' · 운영자의 첫 화면(lib/talk/entry.ts).
 */
export default async function TalkPage({ searchParams }: { searchParams: Promise<TalkLoginParams> }) {
  const gate = await talkPageGate();
  // 로그인 전이면 새 대화의 로그인 안내(앱의 로그인 전 첫 화면도 이것 — lib/talk/entry.ts appSignedOutHome).
  // 대화를 못 쓰는 로그인 계정은 내 사업 첫 화면으로(로그인 안내에서 로그인한 손님이 없는 화면을 보지 않게 · /plan 은 그 계정을 여기로 되돌리지 않는다). 꺼져 있으면 없는 화면
  if (!gate.ok) { if (gate.why === "login") return <TalkLogin asked={searchParams} />; if (gate.why === "not_operator") redirect("/plan"); notFound(); }
  // 서버 금고 접근 허락 — 오늘창업을 열면 갱신(AGENT_VAULT_ACCESS_ENABLED · 운영자만, 갱신 간격에 한 번만 쓴다 · lib/agent/vault-access.ts)
  // 화면을 그린 뒤에(after) — 그리기 전에 기다리는 바깥 호출을 늘리지 않는다. 문이 이미 확인한 계정을 그대로 넘긴다(로그인 확인을 한 번 더 하지 않는다 · scripts/first-screen-one-hop.test.ts)
  if (vaultAccessEnabled()) { const identity = gate.identity; after(() => renewVaultAccessOnVisit(identity, vaultAccessDeps())); }
  // 결과물 스위치를 켠 운영자 — 답한 승인 카드 · 끝난 브라우저 카드의 화면 캡처를 보관함에도(lib/artifacts/capture-client.ts)
  // 기억(TALK_MEMORY_ENABLED — lib/talk/memory-server.ts)이 켜져 있으면 떠날 때 대화 한 덩어리를 정리한다.
  // 실시간 통로(TALK_EVENTS_ENABLED)가 꺼져 있으면 화면이 /api/talk/events 를 부르지 않는다(live — 규칙 시험 scripts/talk-live-events.test.ts)
  // 프로필(기억 또는 예약 스위치 + 볼 수 있는 계정 — lib/talk/profile-server.ts)이 켜져 있으면 ☰ 메뉴에 프로필 줄 · 일하는 동안 알약이 프로필로 간다
  // account — 문이 확인한 지금 계정의 구분값(/api/plan/state 의 accountKey 와 같은 값 · 자격 증명이 아니다). 화면은 이 기기에 남은 대화 가운데 이 계정 것만 읽고 올린다(규칙 시험 scripts/rule-device-talk-owner.test.ts)
  return <TalkProfileProvider on={Boolean(talkProfileOn({ operator: gate.sees }))}><TalkMemoryProvider on={Boolean(talkMemoryServer({ operator: gate.sees }))}><Talk extras={talkExtrasOn(gate.sees)} artifacts={artifactsOpen(gate.sees)} live={talkEventsEnabled()} account={planOwnerKey(gate.identity.ownerHash)} /></TalkMemoryProvider></TalkProfileProvider>;
}
