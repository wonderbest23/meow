import { NextResponse } from "next/server";
import { loadPlanState } from "../plan-builder/plan-server-store";

/** 지금 내 목록에 있는(내 소유 · 지우지 않은) 문서가 아니면 화면에 보일 응답, 맞으면 null — 지운 문서나 남의 문서 번호로 결제가 열리지 않게 */
export async function planNotInMyList(planId: string, ownerHash: string): Promise<NextResponse | null> {
  const state = await loadPlanState(ownerHash);
  if (state.plans.some((p) => p.id === planId)) return null;
  return NextResponse.json({ error: "not_found", message: "이 문서를 찾을 수 없습니다. 내 사업 목록에 있는 문서만 결제할 수 있어요." }, { status: 404 });
}
