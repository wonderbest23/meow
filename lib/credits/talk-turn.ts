import type { CreditNotice } from "./ledger";
import type { CreditMeter } from "./meter";

/*
 * 자율 채팅 차례 하나를 깎는 연결 — /api/talk 가 차례 끝에 부른다. 계량기가 없거나(꺼짐 · 설정 대기 · 손님) 저장소가 없으면 아무것도 하지 않는다.
 * 깎기가 실패해도 이미 보낸 답은 그대로 둔다(손님 탓이 아닌 실패로 대화를 깨지 않는다). 돌려주는 알림은 대화에 한 줄로 남는다(notice 사건).
 */
export async function chargeTalkTurn(meter: CreditMeter | null, ownerId: string, key: string, costKrw: number): Promise<CreditNotice[]> {
  if (!meter || costKrw <= 0) return [];
  const result = await meter.charge(ownerId, key, costKrw).catch(() => null);
  if (result?.status === "charged") console.log("[talk-credits]", JSON.stringify({ event: "charge", credits: result.credits, notices: result.notices.map((notice) => notice.code) }));
  return result?.notices ?? [];
}
