import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { FRAME_GAP_KEY, HOME_FIX_MAX, GAP_BASELINE_MAX, homeFix, isTextEntry, keyboardUp, nextGapBaseline, readGapBaseline, writeGapBaseline } from "../lib/talk/frame-viewport";

/*
 * 아래 탭 줄은 늘 같은 자리 · 키보드가 뜨면 가려진다 — 원천 쪽 규칙(화면에서 재는 쪽: scripts/ui-rules.d/tab-bar-place.mjs).
 * 2026-12-06 운영 앱(아이폰 시뮬레이터) 두 가지:
 *   D. 탭을 처음 누르면 반응이 없고 두 번째에 넘어간다 · 화면마다 탭 줄 높이가 다르다(대화 y≈750pt, 다른 화면 · 키보드를 한 번 띄운 뒤 y≈785pt).
 *      캡처에서 잼: 머리줄(☰)은 같은 자리인데 틀 아래 끝만 778 ↔ 812pt 로 바뀐다 — 앱 웹 화면이 아래 가림 자리(홈 막대 34pt)를 잃으면 틀이 화면 맨 아래까지 내려가
 *      탭 줄이 홈 막대 자리에 놓인다. 그 자리의 첫 손가락은 기기가 먼저 가져가 처음 누름이 빠진다.
 *   F. 키보드가 올라와도 아래 탭 줄이 입력칸과 키보드 사이에 그대로 남는다.
 * 참고 앱 실측(KB 03 '아래 탭 줄 자리' · '키보드가 떴을 때 아래 탭 줄' — screens 215 · 216 · 218): 다섯 탭이 같은 자리(기기 제스처 막대 위),
 *   키보드가 뜨면 입력줄이 키보드 바로 위로 오고 탭 줄은 키보드에 가려 보이지 않는다. 키보드를 내리면 다시 입력줄 아래.
 * 규칙:
 *   1) 키보드가 떴나는 한 함수 — 앱이 알려 준 키보드 소식이 있으면 그것, 없으면 손가락 화면에서 글 넣는 칸에 초점
 *   2) 글 넣는 칸 = 글 상자 · 글 입력(체크 · 단추 · 파일 · 색 · 범위 아님) · 고칠 수 있는 칸. 읽기 전용 · 꺼진 칸은 아님
 *   3) 아래 가림 자리를 잃었나는 한 함수 — 앱 안 · 키보드 아래 · 처음 잰 틀 바깥 자리(화면 높이 − 틀 높이)보다 1~48px 줄었으면 그만큼 띄운다.
 *      처음 잰 자리는 기기 화면 크기별로 이 기기에 남긴다(앱을 다시 열어도) — 키보드가 떠 있거나 120px 넘는 자리는 재지 않는다
 *   4) 틀이 그린다 — 키보드가 뜨면 data-keyboard="up" 으로 탭 줄을 걷고(display:none), 띄울 값은 틀 아래 여백(--frame-home-fix).
 *      띄울 값은 문서 맨 위(html)에 적는다 — 틀은 탭마다 새로 그려지므로 틀에 두면 탭을 바꿀 때 한 번 내려갔다 올라온다. 그리기 전에 잰다(useLayoutEffect).
 *      탭 줄은 틀의 마지막 칸(고정 · 절대 위치 아님) — 그래서 다섯 탭 모두 같은 자리
 *   5) 키보드 소식(keyboardWillShow · keyboardWillHide)을 듣는 곳은 이 한 곳(app/plan/talk/use-frame-viewport.ts)
 *   6) 화면에서 재는 쪽 규칙이 있다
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
  return { getItem: (key: string) => { if (broken) throw new Error("denied"); return map.get(key) ?? null; }, setItem: (key: string, value: string) => { if (broken) throw new Error("full"); map.set(key, value); }, map };
}
const field = (tagName: string, extra: Record<string, unknown> = {}) => ({ tagName, type: "", readOnly: false, disabled: false, isContentEditable: false, ...extra });

rule("1) 키보드가 떴나 — 앱 소식이 이기고, 없으면 손가락 화면 + 글 넣는 칸 초점", () => {
  const cases: [Parameters<typeof keyboardUp>[0], boolean, string][] = [
    [{ editable: true, touch: true, native: null }, true, "손가락 화면에서 글 칸에 초점"],
    [{ editable: true, touch: false, native: null }, false, "마우스 화면(키보드가 화면을 덮지 않음)"],
    [{ editable: false, touch: true, native: null }, false, "초점 없음"],
    [{ editable: false, touch: true, native: true }, true, "앱이 키보드가 떴다고 알림"],
    [{ editable: true, touch: true, native: false }, false, "초점은 남았지만 손님이 키보드를 내림(앱 소식)"],
    [{ editable: true, touch: false, native: true }, true, "앱 소식이 이긴다"],
  ];
  for (const [signal, want, why] of cases) assert.equal(keyboardUp(signal), want, why);
});

rule("2) 글 넣는 칸 — 글 상자 · 글 입력 · 고칠 수 있는 칸만, 읽기 전용 · 꺼짐은 아님", () => {
  assert.equal(isTextEntry(field("TEXTAREA")), true);
  for (const type of ["", "text", "search", "email", "tel", "url", "number", "password"]) assert.equal(isTextEntry(field("INPUT", { type })), true, `input ${type || "(기본)"}`);
  for (const type of ["checkbox", "radio", "button", "submit", "reset", "range", "file", "color", "hidden", "image"]) assert.equal(isTextEntry(field("INPUT", { type })), false, `input ${type}`);
  assert.equal(isTextEntry(field("DIV", { isContentEditable: true })), true, "고칠 수 있는 칸");
  assert.equal(isTextEntry(field("TEXTAREA", { readOnly: true })), false, "읽기 전용");
  assert.equal(isTextEntry(field("INPUT", { type: "text", disabled: true })), false, "꺼진 칸");
  assert.equal(isTextEntry(field("SELECT")), false, "고르기 칸은 키보드가 아니다");
  assert.equal(isTextEntry(field("BUTTON")), false);
  assert.equal(isTextEntry(null), false);
});

rule("3) 아래 가림 자리를 잃었나 — 앱 안 · 키보드 아래 · 처음 잰 자리보다 1~48px 줄면 그만큼", () => {
  // 상한은 모듈 상수에서 읽고 그 경계에서 동작을 본다(숫자를 시험에 따로 적지 않는다)
  assert.equal(homeFix({ app: true, keyboard: false, baseline: GAP_BASELINE_MAX, gap: GAP_BASELINE_MAX - HOME_FIX_MAX }), HOME_FIX_MAX, "상한만큼 줄면 그만큼");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: GAP_BASELINE_MAX, gap: GAP_BASELINE_MAX - HOME_FIX_MAX * 2 }), 0, "상한을 넘게 줄면 홈 막대가 아니다");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: 84, gap: 50 }), 34, "운영 앱에서 잰 값: 812 − 728 = 84 → 812 − 762 = 50 → 34 띄움");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: 84, gap: 84 }), 0, "그대로면 0");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: 84, gap: 90 }), 0, "더 넓어지면 0");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: 84, gap: 20 }), 0, "48 넘게 줄면 홈 막대가 아니다");
  assert.equal(homeFix({ app: true, keyboard: true, baseline: 84, gap: 50 }), 0, "키보드가 떠 있으면 0");
  assert.equal(homeFix({ app: false, keyboard: false, baseline: 84, gap: 50 }), 0, "웹 브라우저는 주소 줄이 접히며 자리가 바뀌므로 하지 않는다");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: null, gap: 50 }), 0, "처음 잰 자리가 없으면 0");
  assert.equal(homeFix({ app: true, keyboard: false, baseline: 84, gap: 49.6 }), 34, "반올림");
  assert.equal(nextGapBaseline(null, 84, false), 84, "처음 잰 값");
  assert.equal(nextGapBaseline(84, 50, false), 84, "가장 넓은 값을 남긴다");
  assert.equal(nextGapBaseline(50, 84, false), 84, "더 넓은 값이 오면 바꾼다");
  assert.equal(nextGapBaseline(84, 400, false), 84, "120 넘는 자리(키보드 · 나눠 보기)는 재지 않는다");
  assert.equal(nextGapBaseline(84, 96, true), 84, "키보드가 떠 있으면 재지 않는다");
  assert.equal(nextGapBaseline(null, -4, false), null, "음수는 재지 않는다");
  const box = memory();
  assert.equal(readGapBaseline(box, "375x812"), null);
  writeGapBaseline(box, "375x812", 84);
  writeGapBaseline(box, "390x844", 81);
  assert.equal(readGapBaseline(box, "375x812"), 84, "화면 크기별로 남는다");
  assert.equal(readGapBaseline(box, "390x844"), 81);
  assert.deepEqual([...box.map.keys()], [FRAME_GAP_KEY], "저장 칸 이름은 하나");
  box.setItem(FRAME_GAP_KEY, "{깨짐");
  assert.equal(readGapBaseline(box, "375x812"), null, "깨진 값이면 없음");
  box.setItem(FRAME_GAP_KEY, JSON.stringify({ "375x812": "84", "390x844": 900 }));
  assert.equal(readGapBaseline(box, "375x812"), null, "숫자가 아니면 없음");
  assert.equal(readGapBaseline(box, "390x844"), null, "120 넘으면 없음");
  assert.equal(readGapBaseline(memory(true), "375x812"), null, "저장 칸이 막히면 없음(터지지 않음)");
  assert.doesNotThrow(() => writeGapBaseline(memory(true), "375x812", 84));
  assert.doesNotThrow(() => writeGapBaseline(null, "375x812", 84));
});

rule("4) 틀이 그린다 — 키보드가 뜨면 탭 줄을 걷고 · 띄울 값은 틀 아래 여백 · 탭 줄은 틀의 마지막 칸", () => {
  const frame = code("app/plan/talk/TalkFrame.tsx"), css = code("app/plan/talk/frame.module.css");
  assert.match(frame, /import \{ useFrameViewport \} from "\.\/use-frame-viewport";/);
  assert.match(frame, /const keyboard = useFrameViewport\(frameRef\);/);
  assert.match(frame, /<main className=\{styles\.page\} ref=\{frameRef\}/, "틀(main)이 잰다");
  assert.match(frame, /data-keyboard=\{keyboard \? "up" : undefined\}/);
  assert.ok(!frame.includes("--frame-home-fix"), "띄울 값은 틀이 아니라 문서 맨 위(탭을 바꿔도 첫 그림부터 같은 자리)");
  assert.match(css, /\.page \{[^}]*padding-bottom: var\(--frame-home-fix, 0px\);[^}]*\}/, "띄울 값은 틀 아래 여백");
  assert.match(css, /\.page \{[^}]*box-sizing: border-box;[^}]*height: 100dvh;[^}]*\}/, "여백을 넣어도 틀 높이는 그대로(잰 값이 흔들리지 않는다)");
  assert.match(css, /\.page\[data-keyboard="up"\] \.tabs \{ display: none; \}/, "키보드가 뜨면 탭 줄을 걷는다");
  const tabs = css.match(/\n\.tabs \{([^}]*)\}/)?.[1] ?? "";
  assert.ok(tabs, ".tabs 규칙");
  assert.ok(!/position:\s*(fixed|absolute|sticky)/.test(tabs), "탭 줄은 고정 · 절대 위치가 아니라 틀의 마지막 칸");
  assert.match(tabs, /flex: none;/);
  assert.ok(frame.indexOf("<TalkTabBar") > frame.indexOf("<TalkHead"), "탭 줄은 머리줄 뒤 — 틀의 마지막 칸(서랍은 덮는 층)");
});

rule("5) 키보드 소식 · 아래 가림 자리를 다루는 곳은 한 곳", () => {
  const hook = code("app/plan/talk/use-frame-viewport.ts");
  assert.match(hook, /^"use client";/);
  for (const name of ["focusin", "focusout", "keyboardWillShow", "keyboardWillHide", "resize"]) assert.ok(hook.includes(`"${name}"`), `${name} 을 듣는다`);
  assert.match(hook, /keyboardUp\(\{ editable: isTextEntry\(/, "판단은 lib/talk/frame-viewport.ts 함수");
  assert.match(hook, /homeFix\(\{ app,/);
  assert.match(hook, /APP_UA_MARK/, "앱 안인지는 앱 표시(OneulstartApp) 하나로");
  assert.match(hook, /\(pointer: coarse\)/, "손가락 화면");
  assert.match(hook, /useLayoutEffect\(\(\) => \{/, "그리기 전에 잰다 — 탭을 바꿀 때 첫 그림부터 맞는 자리");
  assert.match(hook, /document\.documentElement\.style/, "띄울 값은 문서 맨 위(html)");
  assert.match(hook, /root\.setProperty\("--frame-home-fix", `\$\{fix\}px`\); else root\.removeProperty\("--frame-home-fix"\);/);
  assert.match(hook, /screen\.height - /, "틀 바깥 자리 = 화면 높이 − 틀 높이");
  const offenders: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const path = `${dir}/${name}`;
      if (name === "node_modules" || name.startsWith(".")) continue;
      if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) { walk(path); continue; }
      if (!/\.(ts|tsx)$/.test(name)) continue;
      const body = code(path);
      if (path !== "app/plan/talk/use-frame-viewport.ts" && /keyboardWill(Show|Hide)/.test(body)) offenders.push(`${path}: 키보드 소식`);
      if (path !== "app/plan/talk/use-frame-viewport.ts" && body.includes("--frame-home-fix")) offenders.push(`${path}: 아래 여백`);
    }
  };
  for (const dir of ["app", "components", "lib"]) walk(dir);
  assert.deepEqual(offenders, [], "다른 곳에서 키보드 소식 · 아래 여백을 따로 다루지 않는다");
});

rule("6) 화면에서 재는 쪽 규칙이 있다", () => {
  const path = "scripts/ui-rules.d/tab-bar-place.mjs";
  assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
  const body = read(path);
  assert.match(body, /export default async function tabBarPlace\(\{ page, BASE, width, violations, sleep \}\)/, "폴더 규칙이 넘겨준 화면으로 잰다");
  assert.ok(!body.includes("createBrowserContext("), "따로 창을 만들지 않는다");
  for (const path of ["/plan/talk", "/plan/explore", "/plan/people", "/plan/files", "/plan/my"]) assert.ok(body.includes(`"${path}"`), `다섯 탭 — ${path}`);
  assert.match(body, /Emulation\.setDeviceMetricsOverride/, "앱이 아래 가림 자리를 잃은 상태를 흉내 낸다");
  assert.match(body, /keyboardWillHide/, "앱 키보드 소식도 재 본다");
  assert.match(body, /탭을 눌러 옮기는 동안/, "잃은 상태에서 탭을 눌러 옮기는 동안 모든 그림이 같은 자리");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
console.log("\ntab-bar-place: 키보드 판단 한 함수 · 글 칸 · 아래 가림 자리 · 틀이 그림 · 한 곳 · 화면 규칙 — 통과");
