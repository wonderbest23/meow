import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { ALERT_KINDS, ALERT_KINDS_KEY, alertKindLocked, alertKindOn, cleanAlertKinds, defaultAlertKinds, readAlertKinds, writeAlertKinds, type AlertKindId, type AlertKindPrefs } from "../lib/prefs/alert-kinds";

/*
 * 내 설정 › 알림 — 알림 종류 다섯 줄(알림 받기 · 친구 신청 · 친구 신청 수락 · 다른 AI 와의 대화 · 아침 인사)은 기기 알림이 아직 꺼져 있어도 줄과 저장이 있다.
 * 2026-12-06 참고 앱 행동 표 [알림 설정]: 같은 다섯 칸이 있다(문구는 우리 말 — 참고 앱 문구를 옮기지 않는다). 운영 DB 표는 바꾸지 않는다 — 이 기기에 저장(사람 탭과 같은 길).
 *   1) 다섯 줄 · 이 차례 · 이름 · 설명이 비지 않고 겹치지 않는다
 *   2) 저장값 다듬기 — 기본은 모두 켜짐 · 모르는 칸은 버림 · 참/거짓이 아니면 기본 · 깨진 값이면 기본
 *   3) 다섯 칸 모두 끄고 켜기가 저장을 거쳐 그대로 돌아온다(칸마다 왕복) · 저장 칸이 막히면 저장 실패를 돌려준다(화면이 앞 값으로 되돌린다)
 *   4) '알림 받기'를 끄면 나머지는 잠기고(값은 그대로) 보내는 쪽 판단(alertKindOn)도 꺼짐 — 판단은 한 함수
 *   5) 화면 — 알림 화면이 다섯 줄을 조건 없이 그린다(기기 알림 스위치 · 운영자 여부와 상관없이) · 표에서 그리고 · 누르면 바로 저장 · 안 되면 되돌림
 *   6) 화면에서 재는 쪽 규칙(scripts/ui-rules.d/alert-kinds.mjs)이 있다 — 375px 에서 다섯 줄 · 칸마다 눌러 바뀌고 새로 열어도 남는다
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
/** 이 기기 저장 칸 흉내 */
function memory(broken = false) {
  const map = new Map<string, string>();
  return { getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { if (broken) throw new Error("full"); map.set(key, value); }, map };
}
const IDS: AlertKindId[] = ["allow", "friendAsk", "friendYes", "aiTalk", "morning"];

rule("1) 다섯 줄 · 이 차례 · 이름 · 설명이 비지 않고 겹치지 않는다", () => {
  assert.deepEqual(ALERT_KINDS.map((kind) => kind.id), IDS);
  for (const kind of ALERT_KINDS) {
    assert.ok(kind.label.trim() && kind.label.length <= 14, `${kind.id}: 이름(14자 안) — ${kind.label}`);
    assert.ok(kind.line.trim() && kind.line.length <= 30, `${kind.id}: 설명(30자 안) — ${kind.line}`);
  }
  assert.equal(new Set(ALERT_KINDS.map((kind) => kind.label)).size, 5, "이름이 겹치지 않는다");
  assert.equal(new Set(ALERT_KINDS.map((kind) => kind.line)).size, 5, "설명이 겹치지 않는다");
});

rule("2) 저장값 다듬기 — 기본 모두 켜짐 · 모르는 칸 버림 · 참/거짓 아니면 기본", () => {
  const all = defaultAlertKinds();
  assert.deepEqual(Object.keys(all), IDS);
  assert.ok(IDS.every((id) => all[id] === true), "기본은 모두 켜짐");
  assert.deepEqual(cleanAlertKinds(null), all);
  assert.deepEqual(cleanAlertKinds("x"), all);
  assert.deepEqual(cleanAlertKinds([false]), all);
  assert.deepEqual(cleanAlertKinds({ friendAsk: false, other: false }), { ...all, friendAsk: false }, "모르는 칸은 버린다");
  assert.deepEqual(cleanAlertKinds({ morning: "false", aiTalk: 0 }), all, "참/거짓이 아니면 기본");
  const box = memory(); box.setItem(ALERT_KINDS_KEY, "{깨짐");
  assert.deepEqual(readAlertKinds(box), all, "깨진 저장값이면 기본");
  assert.deepEqual(readAlertKinds(null), all, "저장 칸이 없으면 기본");
});

rule("3) 다섯 칸 모두 끄고 켜기가 저장을 거쳐 그대로 돌아온다 · 저장이 막히면 실패를 돌려준다", () => {
  for (const id of IDS) {
    const box = memory();
    const off: AlertKindPrefs = { ...defaultAlertKinds(), [id]: false };
    assert.equal(writeAlertKinds(box, off), true, `${id}: 저장`);
    assert.deepEqual(readAlertKinds(box), off, `${id}: 끈 값이 돌아온다`);
    assert.equal(writeAlertKinds(box, { ...off, [id]: true }), true);
    assert.deepEqual(readAlertKinds(box), defaultAlertKinds(), `${id}: 다시 켠 값이 돌아온다`);
    assert.deepEqual([...box.map.keys()], [ALERT_KINDS_KEY], "저장 칸 이름은 하나");
  }
  assert.equal(writeAlertKinds(memory(true), defaultAlertKinds()), false, "저장 칸이 막히면 false");
  assert.equal(writeAlertKinds(null, defaultAlertKinds()), false, "저장 칸이 없으면 false");
});

rule("4) '알림 받기'를 끄면 나머지는 잠기고(값은 그대로) 보내는 쪽 판단도 꺼짐", () => {
  const prefs = { ...defaultAlertKinds(), allow: false };
  assert.equal(alertKindLocked(prefs, "allow"), false, "알림 받기 자신은 잠그지 않는다");
  for (const id of IDS.filter((each) => each !== "allow")) {
    assert.equal(alertKindLocked(prefs, id), true, `${id}: 잠김`);
    assert.equal(prefs[id], true, `${id}: 값은 그대로`);
    assert.equal(alertKindOn(prefs, id), false, `${id}: 보내지 않음`);
    assert.equal(alertKindOn(defaultAlertKinds(), id), true, `${id}: 켜져 있으면 보냄`);
    assert.equal(alertKindOn({ ...defaultAlertKinds(), [id]: false }, id), false, `${id}: 그 칸만 꺼도 보내지 않음`);
    assert.equal(alertKindLocked(defaultAlertKinds(), id), false);
  }
});

rule("5) 화면 — 묶음은 조건 없이 · 줄은 표에서(꺼진 기능 줄 빼고) · 누르면 바로 저장 · 안 되면 되돌림", () => {
  const page = code("app/plan/my/alerts/page.tsx"), view = code("app/plan/my/AlertKinds.tsx");
  assert.match(page, /import \{ AlertKinds \} from "\.\.\/AlertKinds";/);
  // 2026-12-20: 줄은 기능 스위치로 서버가 거른 번호만(lib/prefs/alert-kinds.ts shownAlertKinds · scripts/rule-final-ui-pass.test.ts U4) — 묶음 자체는 그대로 조건 없이 한 줄
  assert.match(page, /\n\s*<AlertKinds shown=\{shown\} \/>\n/, "한 줄로 그린다(앞에 조건 없음)");
  assert.ok(!/(\?|&&)\s*<AlertKinds/.test(page), "기기 알림 · 운영자 조건 밖");
  assert.ok(page.indexOf("<AlertKinds shown={shown} />") > 0 && page.indexOf("<AlertKinds shown={shown} />") < page.indexOf("<WorkAlerts"), "알림 화면 맨 위 묶음");
  assert.ok(!/만들지 않는다/.test(read("app/plan/my/alerts/page.tsx")), "옛 설명(친구 · 안부 줄을 만들지 않는다)을 지웠다");
  assert.match(view, /const kinds = ALERT_KINDS\.filter\(\(kind\) => shown\.includes\(kind\.id\)\);/, "줄은 표에서(서버가 거른 번호만)");
  assert.match(view, /readAlertKinds\(deviceStorage\(\)\)/, "이 기기 저장에서 읽는다");
  assert.match(view, /writeAlertKinds\(deviceStorage\(\), next\)/, "누르면 바로 저장");
  assert.match(view, /setValues\(saved \? next : before\)/, "저장이 안 되면 앞 값으로 되돌린다");
  assert.match(view, /disabled=\{!values \|\| alertKindLocked\(values, kind\.id\)\}/, "잠금은 한 함수");
  assert.match(view, /data-my-alert-kind=\{kind\.id\}/, "화면 규칙이 찾는 표시");
  assert.ok(!/pushEnabled|operator/.test(view), "기기 알림 · 운영자와 상관없이 저장");
});

rule("6) 화면에서 재는 쪽 규칙이 있다", () => {
  const path = "scripts/ui-rules.d/alert-kinds.mjs";
  assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
  const body = read(path);
  assert.match(body, /export default async function alertKinds\(\{ page, BASE, width, check, violations \}\)/, "폴더 규칙이 넘겨준 화면(틀에 싼 것)으로 잰다 — 따로 창을 만들지 않는다");
  assert.ok(!body.includes("createBrowserContext("), "따로 창을 만들지 않는다");
  assert.match(body, /\/plan\/my\/alerts/);
  assert.match(body, /for \(const id of IDS\)/, "칸마다 왕복");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\nalert-kinds: 다섯 줄 · 기본 켜짐 · 칸마다 왕복 · 알림 받기 잠금 · 조건 없는 화면 · 화면 규칙 — 통과");
