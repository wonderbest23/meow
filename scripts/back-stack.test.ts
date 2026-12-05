import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { backLayerCount, handleBack, inAppBackFrom, noteModalOpened, pushBackLayer, pushBackLock } from "../lib/client/back-stack";

/*
 * 안드로이드 뒤로 단추 — PR 마다 지키는 것.
 * 까닭(2026-12-05 모의 기기 점검): 앱에 뒤로 단추 처리(@capacitor/app)가 없어 메뉴가 열려 있어도 · 하위 화면이어도 앱이 꺼졌다.
 *   1) 앱에 @capacitor/app 이 있다(앱의 Capacitor 와 같은 큰 판)
 *   2) 뒤로 단추 듣개(addListener("backButton"))는 저장소 전체에서 lib/client/back-stack.ts 한 곳 · 그 설치는 app/layout.tsx 에서 한 번
 *   3) 순서: 잠금이면 앱 내리기만 → 맨 위 층(나중에 연 것, 모달 <dialog> 포함) → ⋯ 메뉴 → 앱 안 앞 화면 → 홈 → 첫 화면이면 앱 내리기
 *      앞 칸이 바깥(카카오 로그인 · 결제)이거나 없으면 history.back() 대신 홈(2026-12-05 검토)
 *   4) 덮는 층(창 · 시트 · 전체 화면)은 층마다 같은 표에 오른다 — 파일이 아니라 층 수로 센다(덮는 창이 아닌 곳은 NOT_LAYER 에 까닭과 함께)
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".")) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(ts|tsx)$/.test(name)) out.push(relative(ROOT, path));
  }
  return out;
}
const sources = ["app", "components", "lib"].flatMap((dir) => walk(join(ROOT, dir)));

/*
 * 덮는 층(layer)을 파일마다 '층 수'로 센다 — 파일 하나에 층이 둘이면 뒤로 표에 둘 다 올라야 한다(하나만 지우면 떨어진다).
 *   층 신호  a) role="dialog" · role="alertdialog" · aria-modal 이 붙은 요소(<dialog> 는 빼고 — showModal 창은 back-stack 이 DOM 으로 닫는다) — 요소마다 하나
 *           b) Esc 로 닫는 곳("Escape" 한 번마다)   c) 바깥(가림막 scrim · backdrop)을 눌러 닫는 곳
 *           층 수 = max(a, b, c) — 한 층이 셋을 다 가져도 하나로 센다
 *   표에 오름  useBackLayer( · useBackLock( · onEscape 를 준 useDialogFocus( · data-back-close — 하나마다 한 층
 */
const NOT_LAYER: Record<string, { count: number; why: string }> = {
  "app/plan/chat/intake-ui/IntakePanels.tsx": { count: 1, why: "이름 직접 적기 칸 안의 Esc — 덮는 창이 아니라 입력칸" },
  "app/plan/PlanList.tsx": { count: 2, why: "이름 바꾸기 칸 · 검색칸 안의 Esc — 덮는 창이 아님. ⋯ 줄 메뉴는 data-back-close 로 따로 셈" },
  "app/account/page.tsx": { count: 1, why: "로그인 링크 확인 카드는 화면 본문(덮지 않음) — 뒤로는 앞 화면 · 홈" },
  "components/app-lock-gate.tsx": { count: 1, why: "같은 잠금 화면의 두 모양(확인 중 · 잠금 해제 단추) — useBackLock 한 층" },
  "app/plan/chat/BusinessIntake.tsx": { count: 1, why: "고치기 칩을 거두는 입력칸 안 Esc — 덮는 창이 아님" },
  "components/agent-run-card.tsx": { count: 1, why: "원격 화면에 보낼 키에서 Esc 를 빼는 곳(닫기 아님) · 이 카드의 모달 <dialog> 는 DOM 길로 닫힌다" },
  "components/agent-device-screen.tsx": { count: 1, why: "열 때 history 에 한 칸 넣고 popstate 로 닫는다 — 뒤로 단추의 history.back() 이 그대로 닫는다" },
  "components/agent-handover-screen.tsx": { count: 1, why: "위와 같다 — history 한 칸 + popstate" },
  "lib/agent/device/protocol.ts": { count: 1, why: "원격 브라우저 키 이름 표" },
  "lib/agent/run/claude-brain.ts": { count: 2, why: "원격 브라우저 키 이름 표" },
  "lib/agent/remote/input.ts": { count: 1, why: "원격 브라우저 키 이름 표" },
  "components/use-dialog-focus.ts": { count: 1, why: "공통 창 훅 자체 — 부르는 곳(onEscape)이 한 층씩 센다" },
  "lib/client/back-stack.ts": { count: 1, why: "뒤로 표 자체" },
};
const count = (text: string, re: RegExp) => (text.match(re) ?? []).length;
function layerCount(text: string): number {
  const starts: number[] = [];
  for (const m of text.matchAll(/role=["'](?:alert)?dialog["']|aria-modal\b/g)) {
    const at = text.lastIndexOf("<", m.index);
    if (at < 0 || /^<dialog\b/.test(text.slice(at, at + 8)) || starts.includes(at)) continue;
    starts.push(at);
  }
  const escape = count(text, /["']Escape["']/g);
  // 바깥 누르면 닫기(가림막) — 바로 곁(앞뒤 400자)에 창 요소가 있으면 그 창의 가림막, 없으면 따로 한 층(예: 목차 서랍의 가림막 단추)
  const outside = [...text.matchAll(/className=\{?[^>]*?\b(?:scrim|backdrop|Scrim|Backdrop)\b[^>]*?onClick=|onClick=\{[^>]*?className=\{?[^>]*?\b(?:scrim|backdrop|Scrim|Backdrop)\b/g)]
    .filter((m) => !starts.some((at) => Math.abs(at - (m.index ?? 0)) < 400)).length;
  return Math.max(starts.length + outside, escape);
}
function registeredCount(text: string): number {
  const focus = [...text.matchAll(/useDialogFocus\s*(?:<[^>]*>)?\s*\(([^;]*)/g)].filter((m) => /onEscape/.test(m[1])).length;
  return count(text, /\buseBackLayer\s*\(/g) + count(text, /\buseBackLock\s*\(/g) + focus + count(text, /data-back-close/g);
}

rule("앱에 @capacitor/app 이 있다(Capacitor 와 같은 큰 판)", () => {
  const pkg = JSON.parse(read("mobile/package.json")) as { dependencies: Record<string, string> };
  const major = (v: string | undefined) => v?.match(/\d+/)?.[0];
  assert.ok(pkg.dependencies["@capacitor/app"], "mobile/package.json 에 @capacitor/app 이 없어요");
  assert.equal(major(pkg.dependencies["@capacitor/app"]), major(pkg.dependencies["@capacitor/core"]));
  assert.match(read("mobile/android/capacitor.settings.gradle"), /:capacitor-app'/, "안드로이드 빌드에 들어가지 않았어요(npx cap sync)");
  assert.match(read("mobile/ios/App/CapApp-SPM/Package.swift"), /CapacitorApp/, "iOS 빌드에 들어가지 않았어요(npx cap sync)");
});

rule("뒤로 단추 듣개는 한 곳(lib/client/back-stack.ts) · 설치는 app/layout.tsx 에서 한 번", () => {
  const listeners = sources.filter((file) => /addListener\(\s*["']backButton["']/.test(read(file)));
  assert.deepEqual(listeners, ["lib/client/back-stack.ts"]);
  const installers = sources.filter((file) => file !== "lib/client/back-stack.ts" && /installNativeBackButton\s*\(/.test(read(file)));
  assert.deepEqual(installers, ["components/native-back-button.tsx"], "installNativeBackButton 을 부르는 곳은 하나");
  const layout = read("app/layout.tsx");
  assert.equal((layout.match(/<NativeBackButton\s*\/>/g) ?? []).length, 1, "app/layout.tsx 에 <NativeBackButton /> 한 번");
  assert.match(read("components/native-back-button.tsx"), /useEffect\(\(\) => installNativeBackButton\(\), \[\]\)/);
});

rule("공통 창 훅(useDialogFocus)이 같은 표에 오른다", () => {
  const hook = read("components/use-dialog-focus.ts");
  assert.match(hook, /from "\.\.\/lib\/client\/back-stack"/);
  assert.match(hook, /useBackLayer\(open && Boolean\(options\.onEscape\)/);
});

rule("덮는 층은 층마다 뒤로 표에 오른다(파일이 아니라 층 수로)", () => {
  const bad: string[] = [];
  for (const file of sources) {
    const text = read(file);
    const layers = layerCount(text), registered = registeredCount(text) + (NOT_LAYER[file]?.count ?? 0);
    if (registered < layers) bad.push(`${file}(층 ${layers} · 표 ${registered})`);
  }
  assert.deepEqual(bad, [], `뒤로 표에 덜 오른 층: ${bad.join(", ")}`);
  for (const file of Object.keys(NOT_LAYER)) assert.ok(sources.includes(file), `NOT_LAYER 에 없는 파일: ${file}`);
});

rule("층 세기 자체 — 둘 중 하나를 지우면 떨어진다(app/legacy-project-workspace.tsx)", () => {
  const text = read("app/legacy-project-workspace.tsx");
  assert.ok(layerCount(text) >= 2 && registeredCount(text) >= layerCount(text));
  const removed = text.replace(/\buseBackLayer\s*\(/, "noBackLayer(");
  assert.ok(registeredCount(removed) < layerCount(removed), "useBackLayer 하나를 지웠는데도 통과해요");
  assert.equal(layerCount('<div className={styles.scrim} onClick={() => setAsk(false)} aria-hidden="true" /><div role="alertdialog" aria-modal="true">'), 1);
  assert.equal(layerCount('<button className="mobile-report-backdrop" onClick={() => setOpen(false)} />' + " ".repeat(500) + '<div role="dialog" aria-modal="true">'), 2, "멀리 떨어진 가림막은 따로 한 층");
  assert.equal(layerCount('<dialog ref={ref} aria-modal="true">'), 0, "showModal <dialog> 는 DOM 길이 닫는다");
});

rule("잠금 화면은 뒤로로 넘어갈 수 없다(useBackLock) · 홈페이지 자유 편집은 저장 안 한 수정을 묻는다", () => {
  const lock = read("components/app-lock-gate.tsx");
  assert.match(lock, /useBackLock\(locked\)/);
  assert.doesNotMatch(lock, /useBackLayer\(/, "잠금 화면을 닫는 뒤로 층이 있으면 안 돼요");
  const builder = read("components/landing-visual-builder.tsx");
  assert.match(builder, /useBackLayer\(true, \(\) => \{ void close\(\); \}\)/, "뒤로는 [닫기]와 같은 길(저장 안 한 수정이면 묻기)");
});

rule("뒤로 순서: 맨 위 층(나중에 연 것 — 모달 <dialog> 든 덮는 창이든) → ⋯ 메뉴 → 앱 안 앞 화면 → 홈 → 앱 내리기", () => {
  const log: string[] = [];
  const nav = { back: () => log.push("history"), home: () => log.push("home"), leave: () => log.push("leave") };
  const empty = { querySelectorAll: () => [] };
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: empty, ...nav }), "history");
  assert.equal(handleBack({ inAppBack: false, atHome: false, doc: empty, ...nav }), "home", "앞 화면이 바깥(카카오 로그인 · 결제)이거나 없으면 홈으로");
  assert.equal(handleBack({ inAppBack: false, atHome: true, doc: empty, ...nav }), "root");
  // 덮는 창 둘 — 나중 것부터
  const offA = pushBackLayer(() => { log.push("A"); offA(); });
  const offB = pushBackLayer(() => { log.push("B"); offB(); });
  handleBack({ inAppBack: true, atHome: false, doc: empty, ...nav });
  handleBack({ inAppBack: true, atHome: false, doc: empty, ...nav });
  assert.equal(backLayerCount(), 0);
  // 모달 창과 덮는 창 — 나중에 연 쪽이 먼저(맨 위가 이긴다)
  let closed = 0;
  const modal = (prevent = false) => ({ matches: (q: string) => q === ":modal", dispatchEvent: (e: Event) => { assert.equal(e.type, "cancel"); return !prevent; }, close: () => { closed++; log.push("modal"); } });
  const menu = { open: true };
  const doc = (dialogs: unknown[]) => ({ querySelectorAll: (q: string) => (q === "dialog[open]" ? dialogs : q.startsWith("details") && menu.open ? [menu] : []) });
  const first = modal(); noteModalOpened(first);
  const offC = pushBackLayer(() => { log.push("C"); offC(); }); // 모달 위에 연 덮는 창
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: doc([first]), ...nav }), "closed");
  assert.equal(closed, 0, "모달 위에 연 덮는 창이 먼저 닫힌다");
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: doc([first]), ...nav }), "closed");
  assert.equal(closed, 1);
  const offD = pushBackLayer(() => { log.push("D"); offD(); });
  const second = modal(); noteModalOpened(second); // 덮는 창 위에 연 모달
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: doc([second]), ...nav }), "closed");
  assert.equal(closed, 2, "덮는 창 위에 연 모달이 먼저 닫힌다");
  const stubborn = modal(true); noteModalOpened(stubborn);
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: doc([stubborn]), ...nav }), "closed");
  assert.equal(closed, 2, "cancel 을 막은 창은 닫지 않는다");
  handleBack({ inAppBack: true, atHome: false, doc: doc([]), ...nav }); // D
  handleBack({ inAppBack: true, atHome: false, doc: doc([]), ...nav }); // ⋯ 메뉴
  assert.equal(menu.open, false);
  assert.deepEqual(log, ["history", "home", "leave", "B", "A", "C", "modal", "modal", "D"]);
});

rule("잠금 층이 있으면 뒤로는 앱을 내릴 뿐 — 뒤 화면으로 가지도 · 다른 층을 닫지도 않는다", () => {
  const log: string[] = [];
  const nav = { back: () => log.push("history"), home: () => log.push("home"), leave: () => log.push("leave") };
  const offLock = pushBackLock();
  const offSheet = pushBackLayer(() => log.push("sheet"));
  assert.equal(handleBack({ inAppBack: true, atHome: false, doc: { querySelectorAll: () => [] }, ...nav }), "locked");
  assert.deepEqual(log, ["leave"]);
  offSheet(); offLock();
  assert.equal(backLayerCount(), 0);
});

rule("앱 안 앞 화면 판단 — 같은 출처의 앞 칸이 있을 때만(Navigation API)", () => {
  assert.equal(inAppBackFrom({ currentEntry: { index: 2 }, entries: () => [{}, {}, {}] }), true);
  assert.equal(inAppBackFrom({ currentEntry: { index: 0 }, entries: () => [{}] }), false, "카카오 로그인 · 결제에서 돌아온 첫 칸");
  assert.equal(inAppBackFrom(undefined), false, "모르면 홈으로(바깥 화면으로 돌아가지 않게)");
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
