import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/*
 * 앱 자동 시험 장치(scripts/app-e2e/run.sh)의 규칙 — 시뮬레이터 · 에뮬레이터 없이 도는 부분만(PR 검사에는 맥이 없다).
 *   1 아이폰(XCUITest)과 안드로이드(adb) 흐름이 같은 단계 · 같은 순서 · 같은 이름이다 — 한쪽만 고치면 결과 표가 어긋난다
 *   2 결과 표: 실패한 단계는 까닭 · 그 순간 캡처, 그 뒤 단계는 '건너뜀', 통과 기기는 '통과' — 흐름이 멈춘 곳을 표만 보고 안다
 *   3 시험 빌드는 복사본의 capacitor 설정만 바꾼다 — 저장소의 mobile/capacitor.config.json · 앱 Xcode 프로젝트를 건드리지 않는다
 *   4 내려받기 없음 — npm 은 캐시만(--offline), gradle 도 --offline, 새 AVD 를 만들지 않는다
 */
const root = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(root, path), "utf8");

// 1 — 두 흐름의 단계 표
const swift = read("mobile/e2e-ios/OneulE2EUITests/AppFlowTests.swift");
const android = read("scripts/app-e2e/android-flow.mjs");
const iosSteps = [...swift.matchAll(/E2EStep\(id: "(\d+)", title: "([^"]+)"\)/g)].map((hit) => `${hit[1]} ${hit[2]}`);
const androidSteps = [...android.matchAll(/^\s*\["(\d+)", "([^"]+)", async/gm)].map((hit) => `${hit[1]} ${hit[2]}`);
assert.ok(iosSteps.length >= 15, `아이폰 단계가 너무 적어요(${iosSteps.length})`);
assert.deepEqual(androidSteps, iosSteps, "아이폰 · 안드로이드 흐름의 단계가 같아야 해요");
assert.deepEqual(iosSteps.map((step) => step.slice(0, 2)), iosSteps.map((_, index) => String(index + 1).padStart(2, "0")), "단계 번호는 01 부터 빠짐없이");
for (const must of ["앱 열기", "합성 로그인", "대화 탭", "들어가기 전 AI 동의 단계", "사업 한 문장", "동의 창 없이 바로 보냄", "AI 답", "탭 2 둘러보기", "탭 3 사람", "탭 4 보관함", "탭 5 내 설정", "넘겨받기 전체 화면", "길게 누르기"]) {
  assert.ok(iosSteps.some((step) => step.includes(must)), `흐름에 '${must}' 단계가 있어야 해요`);
}

// 동의는 대화 화면에 들어가기 전 단계(02)에서 받는다 — 06 은 동의 창 없이 보낸 뒤 '답이 온다'를 본다 — 가짜 AI 답의 고정 꼬리표(fake-anthropic.mjs talkScript 의 mark)로, 두 흐름 모두
{
  const mark = /const mark = "([^"]+)"/.exec(read("scripts/synthetic-e2e/fake-anthropic.mjs"))?.[1];
  assert.ok(mark, "가짜 AI 대본의 꼬리표(mark)를 찾을 수 있어야 해요");
  assert.ok(swift.includes(`let aiMark = "${mark}"`) && /E2EStep\(id: "06"[\s\S]*?try wait\(text\(aiMark\), "AI 답 말풍선"/.test(swift), "아이폰 06 은 가짜 AI 답 꼬리표를 기다린다");
  assert.ok(android.includes(`const AI_MARK = "${mark}"`) && /\["06"[\s\S]*?wait\(containing\(AI_MARK\), "AI 답 말풍선"/.test(android), "안드로이드 06 도 같은 꼬리표");
}

// 2 — 결과 표
const day = mkdtempSync(join(tmpdir(), "app-e2e-report-"));
try {
  const device = (name: string, meta: object, rows: object[]) => {
    mkdirSync(join(day, name), { recursive: true });
    writeFileSync(join(day, name, "meta.json"), JSON.stringify(meta));
    writeFileSync(join(day, name, "steps.jsonl"), rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
  };
  const planned = [{ id: "01", title: "앱 열기", planned: true }, { id: "02", title: "대화 탭", planned: true }, { id: "03", title: "넘겨받기", planned: true }];
  device("ios-375", { platform: "ios", tag: "375", model: "iPhone-13-mini", exit: 65, seconds: 70 }, [
    ...planned, { meta: true, width: 375, height: 812 },
    { id: "01", title: "앱 열기", ok: true, ms: 5000, shot: "01-앱-열기.png" },
    { id: "02", title: "대화 탭", ok: false, ms: 20000, shot: "02-실패.png", detail: "'입력창'이(가) 20초 안에 보이지 않았어요" },
  ]);
  device("android", { platform: "android", tag: "android", model: "emulator-5554", exit: 0, seconds: 90 }, [
    ...planned, { meta: true, width: 412, height: 915 },
    ...planned.map((step) => ({ id: step.id, title: step.title, ok: true, ms: 1000, shot: `${step.id}.png` })),
  ]);
  execFileSync(process.execPath, [join(root, "scripts/app-e2e/report.mjs"), day], { env: { ...process.env, GIT_LINE: "feat/x @ abc1234" } });
  const report = readFileSync(join(day, "report.md"), "utf8");
  assert.match(report, /\| ios-375 \| iPhone 13 mini \| 375×812pt \| \*\*실패\*\* \| 1\/3 \|/, "요약 줄: 실패 · 통과 단계 수 · 화면 크기");
  assert.match(report, /\| android \| emulator-5554 \| 412×915dp \| 통과 \| 3\/3 \|/, "통과한 기기");
  assert.match(report, /실패한 단계: 02 대화 탭\*\* — '입력창'이\(가\) 20초 안에 보이지 않았어요/, "실패 단계의 이름과 까닭");
  assert.match(report, /!\[02 실패\]\(ios-375\/02-%EC%8B%A4%ED%8C%A8\.png\)/, "실패한 순간의 캡처를 표 위에 붙인다");
  assert.match(report, /\| 03 넘겨받기 \| 건너뜀\(앞 단계 실패\) \|/, "실패 뒤 단계는 건너뜀");
  assert.match(report, /feat\/x @ abc1234/, "어느 코드로 돌렸는지");
  assert.ok(report.indexOf("## ios-375") < report.indexOf("## android"), "아이폰이 먼저");
} finally {
  rmSync(day, { recursive: true, force: true });
}

// 3 · 4 — 시험 빌드 · 내려받기
const run = read("scripts/app-e2e/run.sh");
assert.ok(!/"\$REPO\/mobile\/capacitor\.config\.json"/.test(run) && /"\$src\/capacitor\.config\.json"/.test(run), "설정은 복사본($WORK/mobile-src)의 것만 바꾼다");
assert.ok(!/cap (copy|sync)[^\n]*\$REPO/.test(run) && !/cd "\$REPO\/mobile" && npx cap/.test(run), "저장소 mobile/ 에서 cap copy · sync 를 돌리지 않는다");
assert.match(run, /npm ci --offline/, "npm 은 캐시에서만");
assert.match(run, /gradlew --offline/, "gradle 도 캐시에서만");
assert.ok(!/avdmanager|sdkmanager|brew install|curl |wget /.test(run), "새 AVD · 내려받기 없음");
// 아이폰 시험 빌드는 다른 번들 이름(진짜 앱 위에 깔지 않는다). 위젯 같은 확장도 같이 바꾼다 — 확장 이름은 앱 이름 아래여야 깔린다
// (명령줄 PRODUCT_BUNDLE_IDENTIFIER 한 값은 확장까지 앱과 같은 이름으로 덮어써 'Mismatched bundle IDs' 로 설치가 실패했다 — #602 위젯 뒤)
assert.ok(!/PRODUCT_BUNDLE_IDENTIFIER="\$IOS_BUNDLE"/.test(run), "번들 이름을 명령줄 한 값으로 모든 대상에 덮어쓰지 않는다");
assert.match(run, /\$src\/ios\/App\/App\.xcodeproj\/project\.pbxproj/, "번들 이름은 복사본의 Xcode 프로젝트에서만 바꾼다");
{
  const pbx = read("mobile/ios/App/App.xcodeproj/project.pbxproj");
  const ids = [...pbx.matchAll(/PRODUCT_BUNDLE_IDENTIFIER = ([^;]+);/g)].map((m) => m[1].replace(/"/g, ""));
  assert.ok(ids.length > 0 && ids.every((id) => id === "com.oneulstart.app" || id.startsWith("com.oneulstart.app.")), `앱 · 확장 번들 이름은 모두 com.oneulstart.app 아래: ${ids.join(", ")}`);
  const e2e = ids.map((id) => id.replace(/^com\.oneulstart\.app/, "com.oneulstart.app.e2e"));
  assert.ok(e2e.every((id) => id === "com.oneulstart.app.e2e" || id.startsWith("com.oneulstart.app.e2e.")), "시험 빌드의 확장 이름은 시험 앱 이름 아래");
}
assert.match(run, /simctl shutdown/, "시뮬레이터는 쓰고 나면 끈다(한 번에 한 대)");
assert.match(run, /case "\$name" in oneul-e2e-\*\) xcrun simctl erase/, "처음 상태로 지우기(erase)는 이 시험이 만든 시뮬레이터(oneul-e2e-*)만");
const server = read("scripts/app-e2e/server.ts");
assert.match(server, /AGENT_VERIFY_FAKE_SITE: "1"/, "작업 서버는 검증 전용(가짜 가게)으로만");
assert.match(server, /ANTHROPIC_API_KEY: undefined/, "작업 서버에 AI 열쇠를 넘기지 않는다");
assert.match(server, /scripts\/preview\/env\.sh/, "화면 서버는 합성 미리보기 설정(가짜 AI · 메모리 DB)");
const pbx = read("mobile/e2e-ios/OneulE2E.xcodeproj/project.pbxproj");
assert.match(pbx, /com\.apple\.product-type\.bundle\.ui-testing/, "별도 UI 시험 프로젝트");
assert.ok(!/TEST_TARGET_NAME/.test(pbx), "앱 프로젝트를 대상으로 묶지 않는다(번들 이름으로 연다)");
console.log(`app-e2e: 단계 ${iosSteps.length}개 · 결과 표 · 시험 빌드 규칙 통과`);
