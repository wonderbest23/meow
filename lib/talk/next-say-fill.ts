import type { ToolDefinition, ToolTurnResult, TurnMessage } from "../llm/tool-turn";
import { NEXT_SAY, NEXT_SAY_TOOL, NEXT_SAY_TOOL_NAME, type NextSayWhy } from "./next-say";
import { maskPii } from "./pii";

/*
 * 다음 말 채우기 — 붙여야 하는 차례인데 첫 호출이 suggest_next 를 빠뜨렸거나(missing) 거른 뒤 모자랄 때(bad) 짧은 호출 한 번으로 값을 받는다
 * (2026-12-12 사장님 '답이 끝날 때마다 다음 말이 늘 붙어야 한다' — 운영에서 긴 운영 고민 답은 매번 빠뜨렸다).
 *   모델 · 시간 제한 · 최대 토큰 · 입력 길이 · 사용량 이름은 표 data/talk/next-say.json fill 한 곳
 *   입력   방금 손님 말(앞에서) + 방금 답 글(끝에서) + 도구 설명뿐 — 대화 기록 · 사업 상태 · 지침은 보내지 않는다. 개인 식별 정보 모양은 가린다
 *   결과   도구 입력 그대로 돌려준다 — 거르기(nextSayFor · cleanNextSays)는 엔진이 첫 값과 같은 길로 한다
 *   실패   던짐 · ok 아님 · 시간 초과 → 값 없음(조용히). 다시 하지 않는다(차례당 한 번)
 * 규칙 시험: scripts/rule-next-say.test.ts 15~20
 */
export const NEXT_SAY_FILL = NEXT_SAY.fill;

export type NextSayFillRequest = {
  model: string;
  system: string;
  tools: ToolDefinition[];
  toolChoice: { type: "tool"; name: string };
  messages: TurnMessage[];
  maxOutputTokens: number;
  kind: string;
  signal: AbortSignal;
};
/** 채우기 호출 하나 — 운영: lib/talk/server.ts talkNextSayFill · 시험: 가짜 */
export type NextSayFillCall = (request: NextSayFillRequest) => Promise<ToolTurnResult>;
export type NextSayFill = { call: NextSayFillCall; /** 시험만 — 운영은 표 값 */ timeoutMs?: number };
export type NextSayFillOutcome = { ok: true; raw: unknown } | { ok: false; why: "failed" | "timeout" };

/** 채울 칸인가(표 fill.on) */
export const needsFill = (why: NextSayWhy): boolean => (NEXT_SAY_FILL.on as string[]).includes(why);

/** 보내는 요청 — 손님 말(앞) + 답 글(끝)만 */
export function nextSayFillRequest(input: { message: string; reply: string }, signal: AbortSignal): NextSayFillRequest {
  const message = maskPii(input.message.trim()).slice(0, NEXT_SAY_FILL.messageChars);
  const whole = maskPii(input.reply.trim());
  const reply = whole.length > NEXT_SAY_FILL.replyTailChars ? `…${whole.slice(-NEXT_SAY_FILL.replyTailChars)}` : whole;
  return {
    model: NEXT_SAY_FILL.model,
    system: `${NEXT_SAY_FILL.system} ${NEXT_SAY.inventHint}`,
    tools: [NEXT_SAY_TOOL],
    toolChoice: { type: "tool", name: NEXT_SAY_TOOL_NAME },
    messages: [{ role: "user", content: `[Founder's latest message]\n${message}\n\n[Assistant reply${reply.startsWith("…") ? " — last part" : ""}]\n${reply}` }],
    maxOutputTokens: NEXT_SAY_FILL.maxOutputTokens,
    kind: NEXT_SAY_FILL.kind,
    signal,
  };
}

/** 한 번 부른다 — 시간 제한 안에 도구 입력을 받으면 그 값, 아니면 실패 · 시간 초과(던지지 않는다) */
export async function fillNextSay(fill: NextSayFill, input: { message: string; reply: string }): Promise<NextSayFillOutcome> {
  const abort = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<"timeout">((resolve) => { timer = setTimeout(() => { abort.abort(); resolve("timeout"); }, fill.timeoutMs ?? NEXT_SAY_FILL.timeoutMs); });
  try {
    const answer = await Promise.race([fill.call(nextSayFillRequest(input, abort.signal)).catch(() => null), timeout]);
    if (answer === "timeout") return { ok: false, why: "timeout" };
    if (!answer?.ok) return { ok: false, why: "failed" };
    const call = answer.calls.filter((item) => item.name === NEXT_SAY_TOOL_NAME && item.invalid === undefined).at(-1);
    // 도구를 부르지 않은 답 · 읽지 못한 입력 — 값이 없는 것(엔진이 거른 뒤 bad 로 본다)
    return { ok: true, raw: call ? call.input : null };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
