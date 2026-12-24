import { TalkLoginGate } from "../../../components/talk-side-screen";
import { TALK_EXAMPLE_ASKS, talkAskHref } from "../../../lib/talk/asks";
import { TALK_ABOUT, TALK_EXAMPLES, TALK_EXAMPLES_HEAD, TALK_GREETING, TALK_START_LABEL } from "../../../lib/talk/intro";
import { askedLine, talkLoginNext, type TalkLoginParams } from "../../../lib/talk/login-next";
import { TalkFrame } from "./TalkFrame";

/** 예시 질문 셋 — 누르면 로그인 뒤 그 질문이 입력창에 담긴다 */
const EXAMPLES = { head: TALK_EXAMPLES_HEAD, lines: TALK_EXAMPLES.map((text, index) => ({ text, next: talkAskHref(TALK_EXAMPLE_ASKS[index]) })) };

/*
 * 로그인 전 대화 화면 — 인사 한 줄 + 무엇을 하는 앱인지 한 줄 + 단추 하나 + 예시 질문 셋(옆 화면과 같은 부품, 빈 상태 실측 12-2-a). 앱의 로그인 전 첫 화면도 이것이다(lib/talk/entry.ts appSignedOutHome).
 * 인사는 첫 대화의 첫 말과 같은 말(lib/talk/intro.ts TALK_GREETING). 한 줄 · 예시는 2026-12-21 구글 플레이 거부 뒤 더했다(심사원이 연 이 화면이 인사 · 단추뿐이었다 — lib/talk/intro.ts TALK_ABOUT).
 * 고른 일(일감 · 사업 · 예시 질문)을 들고 왔으면 한 줄 자리에 그 일을 보여 주고, 로그인한 뒤 그 일로 돌아온다(lib/talk/login-next.ts · 2026-12-25).
 * 로그인한 뒤에는 대화로(대화를 못 쓰는 계정은 app/plan/talk/page.tsx 가 /plan 으로 보낸다).
 */
export async function TalkLogin({ asked }: { /** 대화 화면의 주소 값 — 다른 대화 화면(프로필 · 통화 기록)은 넘기지 않는다 */ asked?: Promise<TalkLoginParams> }) {
  const params = (await asked) ?? {}, line = askedLine(params);
  return <TalkFrame title="대화" state="login">
    <TalkLoginGate line={TALK_GREETING} about={line ? `로그인하면 ‘${line}’부터 이어 가요` : TALK_ABOUT} label={TALK_START_LABEL} examples={line ? undefined : EXAMPLES} next={talkLoginNext(params)} />
  </TalkFrame>;
}
