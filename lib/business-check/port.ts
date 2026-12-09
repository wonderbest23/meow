import { formatBusinessNumber } from "./number";

/*
 * 사업자 확인(국세청 사업자등록정보 상태조회) — 포트. 구현은 공공데이터포털 열쇠로 부르는 lib/business-check/odcloud.ts 하나, 시험은 가짜.
 * 열쇠(DATA_GO_KR_SERVICE_KEY)가 없으면 포트가 없고(lib/business-check/config.ts) 도구도 AI 에게 가지 않는다.
 * 결과 · 오류 어디에도 열쇠 · 요청 주소를 넣지 않는다.
 */
export type BusinessState = "active" | "suspended" | "closed" | "unregistered";
export type BusinessStatus = {
  number: string;
  state: BusinessState;
  /** 과세 유형 이름(국세청이 준 말 그대로 — 예: 부가가치세 일반과세자). 등록 안 된 번호면 null */
  taxType: string | null;
  /** 폐업일 YYYY-MM-DD(폐업일 때만) */
  closedOn: string | null;
};
export type BusinessCheckResult = { ok: true; items: BusinessStatus[] } | { ok: false; error: "unavailable" | "bad_response" | "rejected" };

export interface BusinessCheckPort {
  status(numbers: readonly string[]): Promise<BusinessCheckResult>;
}

const STATE_LABEL: Record<BusinessState, string> = { active: "계속 사업 중", suspended: "휴업 중", closed: "폐업", unregistered: "국세청에 등록되지 않은 번호" };

/** 한 줄 답 — 예: 123-45-67890 · 계속 사업 중 · 부가가치세 일반과세자 */
export function businessStatusLine(item: BusinessStatus): string {
  const parts = [formatBusinessNumber(item.number), item.state === "closed" && item.closedOn ? `${STATE_LABEL.closed}(${item.closedOn})` : STATE_LABEL[item.state]];
  if (item.taxType && item.state !== "unregistered") parts.push(item.taxType);
  return parts.join(" · ");
}
