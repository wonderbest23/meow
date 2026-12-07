import { FAIL_KIND_NAMES, type FailKind } from "./fail-kinds";

/*
 * 막힌 걸음의 까닭 이름 — 운영 호출 기록(call-log.ts · runs/<id>.calls.json)의 한 줄에 싣는 짧은 영문 이름.
 * 2026-12-07 운영: open_url 이 'blocked' 로만 남아 무엇에 막혔는지(주소 모양 · 이름 풀이 · 손님 거절 …) 알 수 없었다.
 * 엔진이 남긴 까닭 글(한국어 · 코드가 만든 정해진 글)을 표로 이름에 맞춘다. 실패 종류(fail-kinds.ts)가 있으면 그 이름 그대로.
 * 주소 · 화면 글 · 손님 값은 받지 않고 내보내지 않는다 — 표에 없는 글은 'other'.
 * 규칙 시험: scripts/device-screen-brain.test.ts '막힌 걸음은 기록에 까닭 이름이 남는다'
 */
const TABLE: ReadonlyArray<readonly [RegExp, string]> = [
  [/주소를 읽지 못했/, "bad_url"],
  [/아이디 · 비밀번호가 든 주소/, "userinfo"],
  [/내부 주소/, "internal"],
  [/https 사이트만/, "not_https"],
  [/기본이 아닌 포트/, "port"],
  [/오늘창업 자신의 주소/, "self"],
  [/이 일의 사이트가 아니/, "off_task"],
  [/연결에서는 이 일을 하지 않도록/, "connection_off"],
  [/손님이 하지 않기로/, "declined"],
  [/screen changed/, "screen_changed"],
  [/tip/, "tip"],
  [/a choice needs/, "bad_choice"],
  [/어느 칸에 넣는지/, "no_field"],
  [/식별 번호처럼/, "id_number"],
  [/상관없는 사이트에는 손님 정보/, "private_off_site"],
  [/사업 정보에 없는 값/, "not_a_fact"],
  [/너무 긴 글/, "too_long"],
  [/고르는 칸이 아니/, "not_select"],
  [/되돌리기 어려운 단추만 멈춰/, "bad_hold"],
  [/결제/, "payment"],
];
const KINDS = new Set<string>(FAIL_KIND_NAMES);

export function blockWhy(reason: string | undefined, fail?: FailKind | string): string {
  if (fail && KINDS.has(fail)) return fail;
  const text = reason ?? "";
  for (const [pattern, id] of TABLE) if (pattern.test(text)) return id;
  return "other";
}
