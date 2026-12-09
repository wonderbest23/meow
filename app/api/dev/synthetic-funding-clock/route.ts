// 합성 미리보기 전용(lib/synthetic-preview.ts) — 펀딩 시계만 며칠 앞으로(마감 처리 · 2차 지급 화면 점검). 운영에서는 404(미들웨어 · 이 조건 · 메모리 저장소 조건 셋 다).
import { advancePreviewFundingClock } from "../../../../lib/funding/server";
import { syntheticPreviewEnabled, syntheticPreviewNotFound } from "../../../../lib/synthetic-preview";

export async function POST(request: Request) {
  if (!syntheticPreviewEnabled()) return syntheticPreviewNotFound();
  const days = Number(new URL(request.url).searchParams.get("days") ?? "0");
  if (!advancePreviewFundingClock(days)) return syntheticPreviewNotFound();
  return Response.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}
