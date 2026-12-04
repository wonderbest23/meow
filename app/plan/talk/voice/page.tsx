import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import theme from "../../../../components/workspace-theme.module.css";
import { talkPageGate } from "../../../../lib/talk/server";
import VoiceCall from "./VoiceCall";

export const metadata: Metadata = { title: "음성 대화 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 음성 대화(📞) 화면 — 홈 위젯 [통화] 단추 · 앱 주소 oneulstart://call 이 여는 곳.
 * 구현(대입): 화면 모양은 이미 있는 휴대폰 통화 화면(app/dev/voice — 상태 한 줄 · 받아쓰기 · 음소거 · 끝내기 · 통화 중 글 입력)을 그대로 쓴다.
 *   참고 앱 통화 화면은 캡처가 없어 같은 종류의 부품 값으로 대입. 마이크 권한은 실측 12-6 흐름(lib/native-device.ts ensureMicrophone).
 * 실제 음성 업체 연결은 사장님 차례(#598 업체 고르기) — 그 전에는 꺼진 단추 + 한 줄, 미리 보기 계정은 가짜 업체로 움직인다.
 */
export default async function VoicePage() {
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="음성 대화" next="/plan/talk/voice" />; notFound(); }
  return <div className={`plan-ui ${theme.theme}`} data-voice-call><style>{"body:has([data-voice-call]) .support-chat-widget { display: none; }"}</style>
    <VoiceCall />
  </div>;
}
