import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { backdropColor, SCREEN_BG_ATTRIBUTE, SCREEN_TONES } from "../lib/client/screen-backdrop";

/*
 * 규칙: 앱의 위 상태 표시줄 · 아래 홈 막대 자리 색 = 그 화면의 바탕색(2026-12-05 — 앱 자동 시험 캡처에서 흰 대화 · 회색 내 설정 위아래가 연보라 #F6F5FF 띠였다).
 *   아이폰 앱은 그 자리를 웹 문서(html) 바탕으로 칠한다(mobile/ios/App/App/AppDelegate.swift · underPageBackgroundColor). 그래서 손님 화면의 맨 바깥은
 *   ① data-screen-bg(첫 그림 · 밝은 테마) 를 달고 ② <ScreenBackdrop/>(계산된 바탕 → html, 어두운 테마 · 겹친 화면 포함)을 품는다.
 *   값: 실측 10 문서 2-1(lib/talk/measured.json — 대화 · 둘러보기 · 보관함 흰 / 사람 · 나 회색 #F7F7F7) · 넘겨받기 검정 전체 화면.
 * 실제 화면에서 html 바탕 = 화면 바탕인지는 scripts/ui-rules-safe-area.mjs(PR 검사의 화면 규칙)가, 앱 캡처는 bash scripts/app-e2e/run.sh ios 가 본다.
 */
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const measured = JSON.parse(read("lib/talk/measured.json"));
const hex = (value: string) => value.trim().toLowerCase();

// 1) 실측 값과 첫 그림 값이 같다
assert.equal(SCREEN_TONES.white, hex(measured.frame.background), "흰 화면 = 실측 대화 바탕");
assert.equal(SCREEN_TONES.gray, hex(measured.people.background), "회색 화면 = 실측 사람 · 나 바탕");
assert.equal(SCREEN_TONES.white, hex(measured.files.background), "보관함 = 흰");
assert.match(read("components/agent-handover-screen.module.css"), new RegExp(`\\.screen \\{[^}]*background: ${SCREEN_TONES.black};`), "넘겨받기 바탕 = 검정");

// 2) 첫 그림(자바스크립트 전) — html 이 화면 바탕을 따른다. 세 색 모두, 검정(위에 덮는 화면)이 마지막이라 이긴다
const globals = read("app/globals.css");
const tones = Object.entries(SCREEN_TONES);
let last = -1;
for (const [tone, color] of tones) {
  // html 과 body 둘 다(앱이 칠하는 페이지 바탕은 body 를 따라갔다)
  const rule = `html:has([${SCREEN_BG_ATTRIBUTE}="${tone}"]), html:has([${SCREEN_BG_ATTRIBUTE}="${tone}"]) body { background: ${color}; }`;
  const at = globals.indexOf(rule);
  assert.ok(at >= 0, `globals.css 에 '${rule}' 가 있어야 해요`);
  assert.ok(at > last, "white → gray → black 순서(덮는 화면이 이긴다)");
  last = at;
}
assert.ok(last > globals.lastIndexOf("html:has([data-app-surface])"), "화면 바탕 규칙이 앱 화면 틀 흰색 규칙보다 뒤(덮어쓴다)");

// 3) 손님 화면의 맨 바깥마다 data-screen-bg + <ScreenBackdrop/> — 정해 둔 목록이 아니라 손님 화면 폴더의 모든 <main> 을 훑는다(새 화면이 생겨도 빠지지 않게)
const SCREEN_DIRS = ["app/plan/talk", "app/plan/explore", "app/plan/people", "app/plan/files", "app/plan/my"];
const walk = (dir: string): string[] => readdirSync(new URL(`../${dir}`, import.meta.url)).flatMap((name) => {
  const path = `${dir}/${name}`;
  return statSync(new URL(`../${path}`, import.meta.url)).isDirectory() ? walk(path) : /\.tsx$/.test(name) ? [path] : [];
});
// 검정 전체 화면(넘겨받기 · 기기 안 브라우저) — handover.screen 바탕을 쓰는 부품은 모두
const fullScreens = readdirSync(new URL("../components", import.meta.url)).filter((name) => /\.tsx$/.test(name) && /className=\{(styles|handover)\.screen\}/.test(read(`components/${name}`)) && /agent-handover-screen\.module\.css/.test(read(`components/${name}`))).map((name) => `components/${name}`);
assert.ok(fullScreens.includes("components/agent-handover-screen.tsx") && fullScreens.includes("components/agent-device-screen.tsx"), `검정 전체 화면 부품을 찾았다(${fullScreens.join(", ")})`);
const files = [...SCREEN_DIRS.flatMap(walk), ...fullScreens];
let roots = 0;
for (const file of files) {
  const source = read(file);
  const opens = [...source.matchAll(/<main\b[^>]*>|<section className=\{(?:styles|handover)\.screen\}[^>]*>/g)].map((m) => m[0]);
  if (!opens.length) continue;
  for (const open of opens) {
    roots++;
    assert.match(open, /data-screen-bg=(\{tone\}|"(white|gray|black)")/, `${file}: 화면 맨 바깥(${open.slice(0, 60)}…)에 data-screen-bg`);
  }
  assert.equal((source.match(/<ScreenBackdrop\b/g) ?? []).length, opens.length, `${file}: 화면 맨 바깥마다 <ScreenBackdrop/>`);
}
assert.ok(roots >= 10, `손님 화면 맨 바깥을 찾았다(${roots})`);
assert.match(read("app/plan/talk/TalkFrame.tsx"), /<main className=\{styles\.page\}[^>]*data-screen-bg=\{tone\}/, "대화 틀");
assert.match(read("components/agent-handover-screen.tsx"), /data-screen-bg="black"/, "넘겨받기 = 검정");

// 4) 회색 화면(사람 · 나)은 틀에 회색을 넘긴다 — 위 흐림 · html 바탕이 같은 색
//    사람 · 나는 진짜 화면과 들어가는 동안 모양이 같은 틀 값(PEOPLE_FRAME · MY_FRAME)을 나눠 쓴다 — 그 값이 회색이고, 화면이 그 값을 쓴다
// 2026-12-16 새 모양(사장님 "기능은 살리되 다른 플랫폼처럼" — lib/look/tabs-look.json): 사람 · 나는 흰 바탕. 회색 tone 은 틀에 남아 있다(하위 화면 · 다른 화면이 쓴다)
assert.match(read("app/plan/people/PeopleHead.tsx"), /export const PEOPLE_FRAME = \{[^}]*tone: "white"/, "사람 = 흰 바탕(새 모양)");
assert.match(read("app/plan/people/People.tsx"), /<TalkSideScreen \{\.\.\.PEOPLE_FRAME\}/, "사람 화면이 틀 값을 쓴다");
assert.match(read("app/plan/my/MyHead.tsx"), /export const MY_FRAME = \{[^}]*tone: "white"/, "나 = 흰 바탕(새 모양)");
assert.match(read("app/plan/my/My.tsx"), /<TalkSideScreen [^>]*\{\.\.\.MY_FRAME\}/, "나 화면이 틀 값을 쓴다");
assert.match(read("app/plan/talk/frame.module.css"), /\.page:where\(\[data-screen-bg="gray"\]\) \{ --talk-bg: #f7f7f7; \}/, "틀의 회색 바탕 = 실측");
assert.doesNotMatch(read("app/plan/talk/TalkFrame.tsx"), /background\?: string/, "틀 바탕은 색 글자가 아니라 정해진 셋(white · gray) 가운데 하나");

// 5) 쌓기 — 맨 나중에 연 화면이 이기고, 투명은 건너뛰고, 없으면 원래 바탕("")
assert.equal(backdropColor([], () => "red"), "");
assert.equal(backdropColor(["frame", "handover"], (s) => (s === "frame" ? "rgb(255, 255, 255)" : "rgb(0, 0, 0)")), "rgb(0, 0, 0)");
assert.equal(backdropColor(["frame", "overlay"], (s) => (s === "frame" ? "rgb(247, 247, 247)" : "rgba(0, 0, 0, 0)")), "rgb(247, 247, 247)");
assert.equal(backdropColor(["frame"], () => "transparent"), "");

assert.match(read("lib/client/screen-backdrop.ts"), /document\.body\.style\.backgroundColor = color/, "계산된 바탕을 body 에도 옮긴다");

// 6) 실제 화면 규칙이 PR 검사에 걸려 있다
assert.match(read("scripts/ui-rules.d/safe-area.mjs"), /safeAreaRule\(/, "폴더 규칙(scripts/ui-rules.d/safe-area.mjs)이 상태 표시줄 · 홈 막대 색 규칙을 부른다");

console.log("screen-backdrop: 상태 표시줄 · 홈 막대 자리 색 = 화면 바탕 규칙 통과");
