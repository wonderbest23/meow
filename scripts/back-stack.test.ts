import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { backLayerCount, handleBack, pushBackLayer } from "../lib/client/back-stack";

/*
 * 안드로이드 뒤로 단추 — PR 마다 지키는 것.
 * 까닭(2026-12-05 모의 기기 점검): 앱에 뒤로 단추 처리(@capacitor/app)가 없어 메뉴가 열려 있어도 · 하위 화면이어도 앱이 꺼졌다.
 *   1) 앱에 @capacitor/app 이 있다(앱의 Capacitor 와 같은 큰 판)
 *   2) 뒤로 단추 듣개(addListener("backButton"))는 저장소 전체에서 lib/client/back-stack.ts 한 곳 · 그 설치는 app/layout.tsx 에서 한 번
 *   3) 순서: 모달 창 → 덮는 창(나중 것부터) → ⋯ 메뉴 → 앞 화면 → 첫 화면이면 앱 내리기
 *   4) Esc 로 닫히는 화면(덮는 창 · 메뉴 · 시트)은 모두 같은 표에 오른다 — useDialogFocus · useBackLayer · data-back-close.
 *      새 화면이 Esc 닫기만 달고 표에 안 오르면 통과하지 않는다(덮는 창이 아닌 곳은 아래 NOT_OVERLAY 에 까닭과 함께)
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

/* Esc 를 다루지만 덮는 창이 아닌 곳 — 까닭 */
const NOT_OVERLAY: Record<string, string> = {
  "app/plan/chat/intake-ui/IntakePanels.tsx": "이름 직접 적기 칸 안의 Esc — 덮는 창이 아니라 입력칸",
  "components/agent-run-card.tsx": "원격 화면에 보낼 키에서 Esc 를 빼는 곳(닫기 아님) · 이 카드의 모달 <dialog> 는 1) 길로 닫힌다",
  "components/agent-device-screen.tsx": "화면을 열 때 history 에 한 칸 넣고 popstate 로 닫는다 — 뒤로 단추의 history.back() 이 그대로 닫는다",
  "components/agent-handover-screen.tsx": "위와 같다 — history 한 칸 + popstate",
  "lib/agent/device/protocol.ts": "원격 브라우저 키 이름 표",
  "lib/agent/run/claude-brain.ts": "원격 브라우저 키 이름 표",
  "lib/agent/remote/input.ts": "원격 브라우저 키 이름 표",
};
const REGISTERS = /useDialogFocus\s*[<(]|useBackLayer\s*\(|data-back-close/;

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

rule("Esc 로 닫히는 화면은 모두 뒤로 표에 오른다", () => {
  const bad = sources.filter((file) => /["']Escape["']/.test(read(file)) && !REGISTERS.test(read(file)) && !(file in NOT_OVERLAY) && file !== "lib/client/back-stack.ts");
  assert.deepEqual(bad, [], `Esc 닫기만 있고 뒤로 표(useBackLayer · useDialogFocus · data-back-close)에 없음: ${bad.join(", ")}`);
  for (const file of Object.keys(NOT_OVERLAY)) assert.ok(sources.includes(file), `NOT_OVERLAY 에 없는 파일: ${file}`);
});

rule("뒤로 순서: 모달 → 덮는 창(나중 것부터) → ⋯ 메뉴 → 앞 화면 → 앱 내리기", () => {
  const log: string[] = [];
  const nav = { back: () => log.push("history"), leave: () => log.push("leave") };
  const empty = { querySelectorAll: () => [] };
  // 아무것도 없으면 앞 화면 · 첫 화면이면 앱 내리기
  assert.equal(handleBack({ canGoBack: true, doc: empty, ...nav }), "history");
  assert.equal(handleBack({ canGoBack: false, doc: empty, ...nav }), "root");
  // 덮는 창 둘 — 나중 것부터 하나씩
  const offA = pushBackLayer(() => { log.push("A"); offA(); });
  const offB = pushBackLayer(() => { log.push("B"); offB(); });
  assert.equal(handleBack({ canGoBack: true, doc: empty, ...nav }), "closed");
  assert.equal(handleBack({ canGoBack: true, doc: empty, ...nav }), "closed");
  assert.equal(backLayerCount(), 0);
  // 모달 창이 덮는 창보다 먼저 · cancel 을 막으면 닫지 않는다
  const offC = pushBackLayer(() => { log.push("C"); offC(); });
  let closed = 0;
  const modal = (prevent: boolean) => ({ matches: (s: string) => s === ":modal", dispatchEvent: (e: Event) => { assert.equal(e.type, "cancel"); return !prevent; }, close: () => { closed++; } });
  const menu = { open: true };
  const doc = (dialogs: unknown[]) => ({ querySelectorAll: (s: string) => (s === "dialog[open]" ? dialogs : s.startsWith("details") && menu.open ? [menu] : []) });
  assert.equal(handleBack({ canGoBack: true, doc: doc([modal(false)]), ...nav }), "closed");
  assert.equal(closed, 1);
  assert.equal(handleBack({ canGoBack: true, doc: doc([modal(true)]), ...nav }), "closed");
  assert.equal(closed, 1, "cancel 을 막은 창은 닫지 않는다");
  assert.equal(handleBack({ canGoBack: true, doc: doc([]), ...nav }), "closed"); // C
  assert.equal(handleBack({ canGoBack: true, doc: doc([]), ...nav }), "closed"); // ⋯ 메뉴
  assert.equal(menu.open, false);
  assert.equal(handleBack({ canGoBack: false, doc: doc([]), ...nav }), "root");
  assert.deepEqual(log, ["history", "leave", "B", "A", "C", "leave"]);
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
