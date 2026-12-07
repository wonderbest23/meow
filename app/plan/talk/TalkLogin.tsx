import { TalkLoginGate } from "../../../components/talk-side-screen";
import { TALK_GREETING, TALK_START_LABEL } from "../../../lib/talk/intro";
import { TalkFrame } from "./TalkFrame";

/*
 * 로그인 전 대화 화면 — 인사 한 줄 + 단추 하나(옆 화면과 같은 부품, 빈 상태 실측 12-2-a). 앱의 로그인 전 첫 화면도 이것이다(lib/talk/entry.ts appSignedOutHome).
 * 인사는 첫 대화의 첫 말과 같은 말(lib/talk/intro.ts TALK_GREETING) — 사업 전용 문구 · 설명 줄은 두지 않는다.
 * 로그인한 뒤에는 대화로(대화를 못 쓰는 계정은 app/plan/talk/page.tsx 가 /plan 으로 보낸다).
 */
export function TalkLogin() {
  return <TalkFrame title="대화" state="login">
    <TalkLoginGate line={TALK_GREETING} label={TALK_START_LABEL} next="/plan/talk" />
  </TalkFrame>;
}
