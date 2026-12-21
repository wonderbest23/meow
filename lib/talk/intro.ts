import type { TalkMessage } from "./protocol";
import { pressPromiseKo } from "../agent/press-promise";

/*
 * 첫 대화 — 빈 화면 · 예시 칩 대신 대화 맨 처음에 AI 말풍선 둘과 자율 단계 선택지를 둔다(참고 앱 실측 3-12 · 규칙 R-FIRST-1).
 *   1) 인사 + 사장님 쪽에서 묻는 한 줄('오늘 할 일, 뭐부터 덜어 드릴까요?') + '말만 하면 대신 한다'
 *   2) '이런 일을 맡기시면 돼요' + 글머리 목록 3개 — 범용 비서(2026-12-05): 사이트 일 대행 · 찾아보기와 서류 · 누가 누르나(되돌리기 어려운 상태 변경 표에서 만든 한 줄 — lib/agent/press-promise.ts). 계획서는 옵션이라 첫 인사에 넣지 않는다
 *   3) 선택지 '얼마나 맡기실래요?' + 세 단계(app/plan/talk/TalkFirst.tsx — 내 설정과 같은 표 lib/prefs/autonomy.ts)
 * 문구는 우리 말로 지었다(참고 앱 문구를 옮기지 않는다 — 역할만 같다). 2026-12-08 시작 멘트를 한 번 더 우리 말로(lib/look/own-look.json talk.*). 이 말은 AI 가 만든 것이 아니라 화면이 넣는 고정 글이다.
 * 기록이 아니다 — 화면(Talk.tsx)이 그릴 때만 대화 맨 앞에 붙인다. 이 기기 기록 · 서버 기록(lib/talk/history-sync.ts) · AI 에게 보내는 지난 대화 어디에도 들어가지 않는다
 * (기록에 넣으면 다른 기기에서 받은 지난 대화 뒤에 붙거나 서버에 손님 대화처럼 올라간다). 고른 단계(INTRO_PICK_ID)만 손님 말로 기록에 남아 다른 기기에서도 고른 것으로 보이고, AI 에게 손님 말처럼 보내 AI 가 이어서 일한다(참고 앱 4-2). 답을 못 받은 고른 단계는 기록에서 뺀다(isIntro + 답 번호 확인, Talk.tsx).
 */
export const INTRO_IDS = ["intro-hello", "intro-can"] as const;
/** 인사 한 줄 — 첫 대화의 첫 말풍선과 로그인 전 대화 화면(app/plan/talk/TalkLogin.tsx — 앱의 로그인 전 첫 화면)이 같은 말을 쓴다 */
export const TALK_GREETING = "안녕하세요, 오늘창업이에요";
/** 로그인 전 대화 화면의 단추 하나 — 처음 온 손님에게는 '로그인'보다 '시작'(누르면 로그인 · 가입 화면) */
export const TALK_START_LABEL = "시작하기";
/*
 * 로그인 전 앱 첫 화면의 한 줄 · 예시 질문 셋 — 2026-12-21 구글 플레이가 첫 정식 출시를 거부했다(메타데이터 정책: '스크린샷이 비었거나 앱 기능을 못 보여 준다').
 * 증거로 붙은 그림은 심사원이 안드로이드에서 연 이 화면(인사 + [시작하기]뿐)이었다 — 처음 여는 앱만 보고는 무엇을 하는 앱인지 알 수 없었다. 사장님 "고쳐서 다시 내".
 * 예시 질문은 스토어 사진과 같은 질문이고(손님 대화 점검에서 답 · 비교 카드가 나온 것), 눌리는 단추가 아니라 글이다.
 * 규칙 시험: scripts/app-first-screen.test.ts 3 · 화면에서 여는 확인 scripts/ui-rules.d/app-first-screen.mjs
 */
export const TALK_ABOUT = "창업과 가게 일을 물어보면 알아보고, 비교하고, 신청까지 도와드려요";
export const TALK_EXAMPLES_HEAD = "이렇게 물어보세요";
export const TALK_EXAMPLES = ["카페 열려면 어떤 신고부터 해야 해요?", "마포구 세무사 기장료 싼 곳 비교해 줘", "마포구 비상주 사무실 찾아 줘"] as const;
export const INTRO_TEXTS = [
  `${TALK_GREETING}. 오늘 할 일, 뭐부터 덜어 드릴까요? 말씀만 하시면 대신 해 드려요.`,
  `이런 일을 맡기시면 돼요.\n• 사이트에서 할 일은 제 컴퓨터로 대신 해요. 본인 인증만 직접 해 주세요.\n• 찾아보기, 비교하기, 서류 챙기기도 맡겨 주세요.\n• ${pressPromiseKo()}`,
] as const;
export const INTRO_QUESTION = "얼마나 맡기실래요?";
/** 첫 대화의 자율 단계 막대 — 고른 자리를 저장하는 단추 · 고른 뒤 단추 자리에 남는 한 줄(app/plan/talk/TalkFirst.tsx) */
export const INTRO_PICK_GO = "이대로 할게요";
export const INTRO_PICK_DONE = "골랐어요";

export function introMessages(now: number): TalkMessage[] {
  return INTRO_IDS.map((id, index) => ({ id, role: "assistant" as const, text: INTRO_TEXTS[index], at: now + index }));
}
/** 선택지에서 고른 단계가 손님 말풍선으로 남을 때의 번호 — AI 에게 보내지 않는다 */
export const INTRO_PICK_ID = "intro-pick";
/** 첫 대화의 고정 글 · 고른 단계 — 지난 대화(AI 에게 보내는 것)에서 뺀다 */
export const isIntro = (id: string) => id === INTRO_PICK_ID || (INTRO_IDS as readonly string[]).includes(id);
