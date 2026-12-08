/**
 * 휴대폰 안 브라우저가 떠났다 — 앱이 닫히거나 통로가 끊겨 다시 붙는 기다림(lib/agent/where.ts DEVICE_GONE)을 넘었다.
 * 기기 드라이버(lib/agent/device/driver.ts)가 던지고, 엔진(runner.ts)은 이것을 '화면 오류'로 뭉개지 않고 까닭 한 줄 device_gone('앱이 닫혀서 멈췄어요.')으로 끝낸다.
 * 엔진이 기기 드라이버를 가져오지 않게 여기에 둔다. 규칙 시험: scripts/server-first-device-life.test.ts
 */
export class DeviceGoneError extends Error {
  override readonly name = "DeviceGoneError";
  constructor() { super("device_gone"); }
}
