/**
 * 이 브라우저에서 못 쓰는 키 — 드라이버가 key(key) 에서 던진다(휴대폰 안 브라우저: lib/agent/device/driver.ts).
 * 엔진(runner.ts)은 이것을 일 실패로 보지 않는다: 걸음 결과 unavailable 로 두뇌에 알리고 다음 걸음으로 잇는다.
 * 기다리지 않고 곧바로 던진다 — 어느 키도 시간 초과로 일 전체를 죽이지 않는다(규칙 시험 scripts/device-keys.test.ts)
 */
export class KeyUnavailableError extends Error {
  override readonly name = "KeyUnavailableError";
  constructor(readonly key: string, readonly why: "not_supported" | "refused" = "not_supported") {
    super(`key_unavailable:${why}`);
  }
}

/** 두뇌에게 가는 까닭 한 줄(영문 — 두뇌 지시문과 같은 말) */
export function keyUnavailableReason(error: KeyUnavailableError): string {
  return error.why === "refused"
    ? `the ${error.key} key was refused on this screen and nothing was pressed. Use another way (click, type, or scroll).`
    : `the ${error.key} key is not available in this browser and nothing was pressed. Use another way (click the spot, type the text, or scroll).`;
}
