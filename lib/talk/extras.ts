/*
 * 자율 채팅에 새로 더한 것(사진 · 파일 첨부 · 링크 미리보기)의 스위치 — 2026-12-04 사장님 결정: 새 기능은 운영자만 + 스위치(기본 꺼짐), 손님에게는 약관 검토 뒤에.
 *   운영자      언제나 쓴다(대화 자체가 TALK_ENABLED · 운영자 문 뒤에 있다 — lib/talk/gate.ts)
 *   손님        TALK_OPEN_TO_ALL 로 대화를 열어도 이것들은 TALK_EXTRAS_OPEN 이 "1" 일 때만(기본 꺼짐 — 사진이 AI 로 가는 것은 약관 · 처리방침을 고친 뒤에 켠다)
 * 말로 멈추기(stop_work)는 스위치가 없다 — 서버 일을 시작할 수 있는 계정(운영자)에게만 있는 안전 장치라 시작과 같이 간다.
 * 규칙 시험: scripts/talk-extras.test.ts
 */
type Env = Record<string, string | undefined>;
export const TALK_EXTRAS_OPEN_ENV = "TALK_EXTRAS_OPEN";
export const talkExtrasOn = (operator: boolean, env: Env = process.env) => operator || env[TALK_EXTRAS_OPEN_ENV]?.trim() === "1";
