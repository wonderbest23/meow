import { TalkLoginGate } from "../../../components/talk-side-screen";
import { TALK_ABOUT, TALK_EXAMPLES, TALK_EXAMPLES_HEAD, TALK_GREETING, TALK_START_LABEL } from "../../../lib/talk/intro";
import { TalkFrame } from "./TalkFrame";

/*
 * 로그인 전 대화 화면 — 인사 한 줄 + 무엇을 하는 앱인지 한 줄 + 단추 하나 + 예시 질문 셋(옆 화면과 같은 부품, 빈 상태 실측 12-2-a). 앱의 로그인 전 첫 화면도 이것이다(lib/talk/entry.ts appSignedOutHome).
 * 인사는 첫 대화의 첫 말과 같은 말(lib/talk/intro.ts TALK_GREETING). 한 줄 · 예시는 2026-12-21 구글 플레이 거부 뒤 더했다(심사원이 연 이 화면이 인사 · 단추뿐이었다 — lib/talk/intro.ts TALK_ABOUT).
 * 로그인한 뒤에는 대화로(대화를 못 쓰는 계정은 app/plan/talk/page.tsx 가 /plan 으로 보낸다).
 */
export function TalkLogin() {
  return <TalkFrame title="대화" state="login">
    <TalkLoginGate line={TALK_GREETING} about={TALK_ABOUT} label={TALK_START_LABEL} examples={{ head: TALK_EXAMPLES_HEAD, lines: TALK_EXAMPLES }} next="/plan/talk" />
  </TalkFrame>;
}
