import { TalkLoginGate } from "../../../components/talk-side-screen";
import { TalkFrame } from "./TalkFrame";

/* 로그인 전 — 한 줄 + 단추 하나(옆 화면과 같은 부품, 빈 상태 실측 12-2-a) */
export function TalkLogin() {
  return <TalkFrame title="대화" state="login">
    <TalkLoginGate line="로그인하면 이어서 이야기할 수 있어요" next="/plan/talk" />
  </TalkFrame>;
}
