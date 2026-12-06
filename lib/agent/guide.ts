import { founderPressesAll } from "./press-promise";
import type { AgentRecipe, HandoffReason } from "./types";

/*
 * 손님이 넘겨받는 순간의 안내 — "지금 무엇을 하면 되는지"를 제목 한 줄 + 번호 붙은 짧은 단계로.
 * 사이트마다 다른 단계(홈택스 간편인증)는 작업 설명서(recipes.ts 의 guide)에 두고, 없으면 까닭별 기본 문구를 쓴다.
 * 규칙(scripts/agent-auto-fill.test.ts): 모든 까닭에 제목과 2단계 이상, 마지막 단계는 [다 했어요]로 끝난다, 열린 일의 로그인 안내는 2단계 이상.
 */
export const HANDOFF_REASONS: HandoffReason[] = ["login", "captcha", "payment", "submit", "confirm"];
export const HANDOFF_DONE = "다 했어요";
/** 넘겨받은 화면 아래 한 줄 — 손님이 누르고 넣는 것은 서버 브라우저로 바로 가고 오늘창업에 남지 않는다 */
export const HANDOFF_PRIVACY = "오늘창업은 이 화면에 넣는 글자를 저장하지 않아요";

const TITLE: Record<HandoffReason, (site: string) => string> = {
  login: (site) => `${site}에 직접 로그인해 주세요`,
  captcha: () => "보안 문자를 직접 넣어 주세요",
  payment: () => "결제는 직접 해 주세요",
  submit: () => "내용을 확인하고 직접 제출해 주세요",
  confirm: () => "화면을 직접 확인해 주세요",
};
const STEPS: Record<HandoffReason, string[]> = {
  login: ["아래 화면에서 로그인 방법을 골라요", "로그인을 끝까지 마쳐요", `아래 [${HANDOFF_DONE}]를 눌러요`],
  captcha: ["아래 화면의 보안 문자를 보이는 대로 넣어요", `아래 [${HANDOFF_DONE}]를 눌러요`],
  payment: ["아래 화면에서 금액을 확인해요", "결제를 직접 마쳐요", `아래 [${HANDOFF_DONE}]를 눌러요`],
  /* 여기로 넘어오는 단추는 표의 hand 줄(탈퇴 · 서명 …) — 이름이 사이트마다 달라 "그 단추" */
  submit: ["아래 화면에서 내용을 확인해요", "맞으면 화면의 그 단추를 직접 눌러요", `누른 뒤 아래 [${HANDOFF_DONE}]를 눌러요`],
  confirm: ["아래 화면을 확인해요", `필요한 것을 직접 누른 뒤 아래 [${HANDOFF_DONE}]를 눌러요`],
};

/** 정부 사이트(run/site-policy.ts pressAfterApproval: false)는 제출까지 손님이 — 그 단추가 [제출] */
const GOV_SUBMIT_STEPS = ["아래 화면에서 내용을 확인해요", /* 정부 사이트 */ "맞으면 화면의 [제출]을 직접 눌러요", `누른 뒤 아래 [${HANDOFF_DONE}]를 눌러요`];

/** 인증번호 칸 앞에서 넘겨받을 때 — 에이전트는 인증번호를 넣지 않는다 */
export const OTP_GUIDE = { title: "인증번호를 직접 넣어 주세요", steps: ["문자나 앱으로 온 인증번호를 아래 화면에 넣어요", "화면의 확인 버튼을 직접 눌러요", `아래 [${HANDOFF_DONE}]를 눌러요`] };

export function handoffGuide(recipe: Pick<AgentRecipe, "site" | "guide"> | null | undefined, reason: HandoffReason): { title: string; steps: string[] } {
  const known = reason in TITLE ? reason : "confirm";
  const steps = recipe?.guide?.[known];
  const fallback = known === "submit" && recipe?.site && founderPressesAll(recipe.site.url) ? GOV_SUBMIT_STEPS : STEPS[known];
  return { title: TITLE[known](recipe?.site?.name ?? "사이트"), steps: steps?.length ? steps : fallback };
}
