import type { BusinessCheckPort, BusinessCheckResult, BusinessState, BusinessStatus } from "./port";

/*
 * 국세청 사업자등록정보 상태조회 — 공공데이터포털(data.go.kr 15081808) 문서에서 확인한 모양(2026-12-08, 공식 Swagger infuser.odcloud.kr/api/stages/28493/api-docs):
 *   POST https://api.odcloud.kr/api/nts-businessman/v1/status?serviceKey=<열쇠>   몸통 { "b_no": ["0000000000", …] } (한 번에 100개까지 — 넘으면 413)
 *   응답 { status_code: "OK", request_cnt, match_cnt, data: [{ b_no, b_stt, b_stt_cd("01" 계속 · "02" 휴업 · "03" 폐업), tax_type, tax_type_cd("01"~"07"), end_dt(YYYYMMDD), … }] }
 *   등록 안 된 번호는 b_stt_cd 가 비고 tax_type 에 '등록되지 않은' 안내 글이 온다
 * 무료 · 자동 승인 · 하루 100만 건. 열쇠는 주소 쿼리로만 가고, 오류 · 결과 · 기록 어디에도 열쇠 · 주소를 넣지 않는다.
 */
export const ODCLOUD_STATUS_URL = "https://api.odcloud.kr/api/nts-businessman/v1/status";
export const ODCLOUD_MAX_NUMBERS = 100;
const STATE_BY_CODE: Record<string, BusinessState> = { "01": "active", "02": "suspended", "03": "closed" };
const date = (value: unknown) => (typeof value === "string" && /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : null);

export function readStatusResponse(body: unknown): BusinessCheckResult {
  const root = (body ?? {}) as Record<string, unknown>;
  if (root.status_code !== "OK" || !Array.isArray(root.data)) return { ok: false, error: "bad_response" };
  const items: BusinessStatus[] = [];
  for (const raw of root.data) {
    const row = (raw ?? {}) as Record<string, unknown>;
    if (typeof row.b_no !== "string" || !/^\d{10}$/.test(row.b_no)) continue;
    const state = STATE_BY_CODE[String(row.b_stt_cd ?? "")] ?? "unregistered";
    const taxType = state !== "unregistered" && typeof row.tax_type === "string" && row.tax_type.trim() ? row.tax_type.trim().slice(0, 40) : null;
    items.push({ number: row.b_no, state, taxType, closedOn: state === "closed" ? date(row.end_dt) : null });
  }
  return { ok: true, items };
}

export function odcloudBusinessCheck(input: { key: string; fetch: typeof fetch; timeoutMs?: number }): BusinessCheckPort {
  return {
    async status(numbers) {
      const list = numbers.slice(0, ODCLOUD_MAX_NUMBERS);
      if (!list.length) return { ok: true, items: [] };
      try {
        const response = await input.fetch(`${ODCLOUD_STATUS_URL}?serviceKey=${encodeURIComponent(input.key)}`, {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ b_no: list }),
          signal: AbortSignal.timeout(input.timeoutMs ?? 8_000),
        });
        if (!response.ok) return { ok: false, error: response.status === 401 || response.status === 403 ? "rejected" : "unavailable" };
        return readStatusResponse(await response.json().catch(() => null));
      } catch {
        // 오류 글에는 주소(열쇠 포함)가 섞일 수 있어 그대로 내보내지 않는다
        return { ok: false, error: "unavailable" };
      }
    },
  };
}
