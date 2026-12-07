import { readFileSync } from "node:fs";
import { BASELINE_FILE, analyze, growth, report, previewSizeLiterals, previewSizeLiteralsIn } from "./measured/coverage.mjs";

/*
 * 실측 표 확인 범위 — 2026-12-05 사장님 규칙(한 번 잰 값으로 자동 확인 · 고친다)을 PR 마다 지킨다.
 *   1) 지금 빈 곳 목록을 보여 준다: 아무 자동 시험도 읽지 않는 잰 값(화면별) · 표 대신 숫자를 직접 적은 시험
 *      — 지금 있는 빈 곳으로는 떨어지지 않는다
 *   2) 표 대신 숫자를 직접 적는 일이 새로 생기면 떨어진다(기준선 scripts/measured/hardcoded-baseline.json 보다 늘면).
 *      새 시험은 mv("talk/frame.button") 처럼 lib/measured/index.mjs 로 표에서 읽는다.
 *      숫자를 표 읽기로 바꿔 줄었으면 node scripts/measured/coverage.mjs --update-baseline 으로 기준선을 낮춘다.
 *   3) 시험이 표에 없는 id 를 읽으면 떨어진다
 *   4) 미리보기 · 그림 찍기 스크립트(scripts/preview/*.mjs)가 화면 크기(표의 width · height · safeTop …)를 숫자로 적으면 떨어진다
 */
const result = analyze();
console.log(report(result));
const baseline = JSON.parse(readFileSync(new URL(`../${BASELINE_FILE}`, import.meta.url), "utf8")) as Record<string, Record<string, number>>;
const failures: string[] = [];

const grown = growth(result.hardcoded, baseline);
if (grown.length) {
  failures.push("hardcoded");
  console.log(`FAIL 2) 시험에 참고 앱 값을 숫자로 새로 적었다 — mv("id") 로 실측 표에서 읽는다(lib/measured/index.mjs):\n     ${grown.slice(0, 20).join("\n     ")}`);
} else console.log("ok   2) 표 대신 숫자를 직접 적는 일이 늘지 않았다");

if (result.unknownIds.length) {
  failures.push("unknown");
  console.log(`FAIL 3) 표에 없는 id 를 읽는다: ${result.unknownIds.join(", ")}`);
} else console.log("ok   3) 시험이 읽는 id 는 모두 표에 있다");

if (result.files.length < 30 || result.checked < 500) {
  failures.push("scan");
  console.log(`FAIL 1) 시험 파일 ${result.files.length}개 · 읽는 값 ${result.checked} — 셈 도구가 시험을 못 찾는다`);
} else console.log(`ok   1) 시험 파일 ${result.files.length}개를 셌다 · 잰 값 ${result.measured} 중 ${result.checked} 를 시험이 읽는다`);

// 4) 셈 도구가 숫자 적기를 정말 잡는지 — 예전 그림 찍기 스크립트 꼴로 먼저 확인
const probe = previewSizeLiteralsIn(`await page.setViewport({ width: 375, height: 812, deviceScaleFactor: 780 / 375 });\nel.setAttribute("style", "width:375px!important;"); clip: { x: 0, y: 50, width: 375, height: 762 }`);
const probeClean = previewSizeLiteralsIn(`await page.setViewport({ width: W, height: H, deviceScaleFactor: OUT_W / W }); clip: { x: 0, y: SAFE_TOP, width: W, height: H - SAFE_TOP }`);
const preview = previewSizeLiterals();
if (probe.length < 5 || probeClean.length) {
  failures.push("preview-probe");
  console.log(`FAIL 4) 셈 도구가 숫자 크기를 못 잡는다(잡음 ${probe.length} · 깨끗한 꼴에서 ${probeClean.length})`);
} else if (Object.keys(preview).length) {
  failures.push("preview");
  console.log(`FAIL 4) 미리보기 스크립트가 화면 크기를 숫자로 적었다 — mv("intro/intro.phone.screen.width") 처럼 실측 표에서 읽는다:\n     ${Object.entries(preview).map(([f, l]) => `${f}: ${l.join(" · ")}`).join("\n     ")}`);
} else console.log("ok   4) 미리보기 스크립트(scripts/preview/*.mjs)가 화면 크기를 실측 표에서 읽는다");

if (failures.length) process.exitCode = 1;
