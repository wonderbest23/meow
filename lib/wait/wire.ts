import type { TalkTool } from "../talk/tools";

/*
 * 꺼짐 = 지금 그대로를 지키는 세 함수 — 운영 연결(app/api/talk/route.ts · lib/plan-builder/section-service.ts)이 반드시 거친다(scripts/wait-wake-off.test.ts).
 *   withWaitTools   준비물이 없으면 받은 도구 목록을 그대로(같은 배열 — 지침도 예전 그대로 고른다). 있으면 기다림 도구를 덧붙인 새 목록
 *   withWaitState   상태 줄이 없으면 받은 글 그대로. 있으면 끝에 한 줄
 *   withWaitSweep   5분 실행 결과 줄 — 꺼짐({ off: true })이면 받은 결과 그대로(칸이 늘지 않는다). 켜졌거나 실패면 waits 칸
 */
export function withWaitTools<T extends readonly TalkTool[]>(base: T, extra: readonly TalkTool[] | null): T | TalkTool[] {
  return extra && extra.length ? [...base, ...extra] : base;
}

export function withWaitState(state: string, line: string | null): string {
  return line ? `${state}\n${line}` : state;
}

const isOff = (waits: unknown) => Boolean(waits) && typeof waits === "object" && (waits as { off?: unknown }).off === true && Object.keys(waits as object).length === 1;

export function withWaitSweep<T extends object>(result: T, waits: unknown): T | (T & { waits: unknown }) {
  return isOff(waits) ? result : { ...result, waits };
}
