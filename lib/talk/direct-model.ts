import type { TalkModel } from "./engine";

/** 확인한 결과 차례(report.direct — lib/talk/report.ts) — AI 를 부르지 않는다. 빈 답이면 엔진이 report.say 를 그대로 낸다(0원 · 지어낼 틈 없음) */
export const directModel: TalkModel = async () => ({ ok: true, content: [], text: "", calls: [], stopReason: "end_turn", usage: null });

/** 이 차례의 모델 — 확인한 결과 차례면 directModel, 아니면 live() 가 만든 진짜 모델(그때만 만든다) */
export function modelForTurn(report: { direct?: boolean } | null | undefined, live: () => TalkModel): TalkModel {
  return report?.direct === true ? directModel : live();
}
