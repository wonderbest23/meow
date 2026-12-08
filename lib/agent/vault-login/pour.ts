import { irreversibleButton, sensitiveField, urlAllowed } from "../run/guard";
import type { AgentAction, BrainInput, ScreenElement } from "../run/types";

/*
 * 금고의 아이디 · 비밀번호를 로그인 화면에 넣는 대본 한 곳 — AI 를 부르지 않는다. 대본 두뇌(scripted-brain.ts)와 연결하기 대본(connect-brain.ts)이 함께 쓴다.
 *   이 화면의 사이트에 속한 금고 로그인(저장해 둔 것이든 금고 카드로 막 받은 시험 값이든)이 있고 비밀번호 칸이 보이면:
 *   아이디 칸 고르기 → 아이디 넣기(use_secret) → 비밀번호 칸 고르기 → 비밀번호 넣기(use_secret) → 로그인 버튼 한 번
 * 값은 두뇌 · 기록을 지나지 않는다 — 걸음은 금고 번호(ref)만 가리키고, 평문은 엔진이 드라이버에 넣는 순간에만 있다(runner.ts use_secret).
 * 넣고 눌렀는데도 그대로면 null — 엔진의 로그인 지켜보기(login-watch.ts)가 같은 카드를 다시 낸다.
 */
const center = (el: ScreenElement) => ({ x: Math.round(el.rect.x + el.rect.w / 2), y: Math.round(el.rect.y + el.rect.h / 2) });
export const POUR_PRESS_NOTE = "로그인 버튼을 눌렀어요";

export function pourLogin({ sealed, observation, history }: Pick<BrainInput, "sealed" | "observation" | "history">): AgentAction | null {
  const elements = observation.elements ?? [];
  const passwordAt = elements.findIndex((el) => el.inputType === "password");
  if (passwordAt < 0) return null;
  const login = sealed.find((ref) => ref.kind === "login" && urlAllowed(observation.url, [ref.site]));
  if (!login) return null;
  const did = (part: string) => history.some((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.ref === login.id && item.action.part === part && item.outcome === "ok");
  const userAt = elements.findIndex((el, index) => index < passwordAt && el.kind === "input" && !el.submit && !sensitiveField(el) && (!el.inputType || ["text", "email", "tel"].includes(el.inputType)));
  if (!did("password")) {
    if (userAt >= 0 && !did("username")) return observation.focused === userAt ? { kind: "use_secret", ref: login.id, part: "username" } : { kind: "click", ...center(elements[userAt]), note: "아이디 칸을 골랐어요" };
    return observation.focused === passwordAt ? { kind: "use_secret", ref: login.id, part: "password" } : { kind: "click", ...center(elements[passwordAt]), note: "비밀번호 칸을 골랐어요" };
  }
  const button = elements.find((el) => irreversibleButton(el) === "login");
  // 이 값(금고 번호)의 비밀번호를 넣은 뒤로 누른 적이 있는가 — 틀려서 새 값을 받으면 그 값으로 한 번 더 누른다
  const poured = history.findLastIndex((item) => item.by === "agent" && item.action.kind === "use_secret" && item.action.ref === login.id && item.action.part === "password" && item.outcome === "ok");
  const pressed = history.slice(poured + 1).some((item) => item.by === "agent" && item.action.kind === "click" && item.outcome === "ok" && item.action.note === POUR_PRESS_NOTE);
  if (button && !pressed) return { kind: "click", ...center(button), note: POUR_PRESS_NOTE };
  return null;
}

/** 이 일에서 금고 로그인의 비밀번호를 넣은 횟수(서로 다른 금고 번호) — 연결하기 대본이 '손님이 화면에서 한 번'과 나눠 센다 */
export function pouredLogins(history: BrainInput["history"]): number {
  return new Set(history.flatMap((item) => (item.by === "agent" && item.action.kind === "use_secret" && item.action.part === "password" && item.outcome === "ok" ? [item.action.ref] : []))).size;
}
