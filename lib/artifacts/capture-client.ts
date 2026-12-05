/*
 * 화면 캡처를 보관함에 — 답한 승인 카드 · 끝난 브라우저 카드의 그림(이 기기 메모리의 data 주소)을 서버 보관함으로(R-FILE-1 '신청서 캡처').
 * 대화 화면(Talk.tsx)이 결과물 스위치를 켠 운영자일 때만 부른다. 기다리지 않는다 — 실패해도 대화는 그대로(카드 그림은 이 기기 메모리에 남는다).
 * 받는 쪽: app/api/artifacts/captures/route.ts(문 · 바이트 머리 · 크기 확인 — lib/artifacts/archive.ts archiveCapture). 같은 카드는 한 줄만.
 */
export const CAPTURES_PATH = "/api/artifacts/captures";

export function keepCapture(input: { cardId: string; title: string; image: string; planId: string | null }): void {
  if (!/^data:image\/(?:png|jpeg|webp);base64,/.test(input.image)) return;
  void fetch(CAPTURES_PATH, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input), credentials: "same-origin" }).catch(() => undefined);
}
