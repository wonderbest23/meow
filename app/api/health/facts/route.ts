import { NextResponse } from "next/server";
import { cacheStore, factsLive, factsVerdict, refreshHeld } from "../../../../lib/facts/fresh";

/*
 * 혜택 표 다시 읽기 상태 — 운영 서버가 공식 글(법령정보센터 · 국세청 · 금융위 …)을 읽을 수 있는지, 지금 숨긴 줄이 있는지(lib/facts/fresh.ts).
 * 배포 뒤 확인용: unread 가 total 과 같으면 이 서버에서는 공식 글을 읽지 못한 것(그때는 날마다 도는 확인만 그물이다).
 * 판정이 낡았을 때만 다시 읽는다(6시간에 한 번) — 여러 번 불러도 바깥 페이지를 다시 읽지 않는다. 비밀값 없음 · 미리보기 · 시험에서는 읽지 않는다.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  if (!factsLive()) return NextResponse.json({ live: false }, { headers: { "Cache-Control": "no-store" } });
  const work = refreshHeld(new Date());
  const verdict = work ? await work : factsVerdict();
  return NextResponse.json(
    { live: true, shared: Boolean(cacheStore()), checkedAt: verdict ? new Date(verdict.at).toISOString() : null, until: verdict ? new Date(verdict.until).toISOString() : null, total: verdict?.total ?? 0, unread: verdict?.unread ?? 0, held: verdict?.held ?? [] },
    { headers: { "Cache-Control": "no-store" } },
  );
}
