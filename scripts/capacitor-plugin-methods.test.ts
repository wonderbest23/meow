import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";

/*
 * 앱 부품(Capacitor 플러그인) 메서드 이름 규칙 — PR 마다 지키는 것.
 * 까닭(2026-12-05 모의 기기 점검): 기기 안 브라우저 부품의 안드로이드 메서드 이름이 `goto` 였다. `goto` 는 자바 예약어라
 *   안드로이드 앱이 아예 빌드되지 않았다. 웹 쪽 타입 · iOS 쪽은 멀쩡해서 PR 검사로는 보이지 않았다.
 *   1) 모든 앱 부품 메서드(자바 · 코틀린 @PluginMethod, 스위프트 CAPPluginMethod(name:))는 자바 · 코틀린 예약어가 아니다
 *   2) 웹이 부르는 메서드(부품 타입 표의 메서드)는 그 부품이 있는 모든 기기(안드로이드 · iOS)에 선언돼 있다
 *   3) 앱 부품이 새로 생기면 아래 웹 타입 표(WEB_TYPES)에 넣기 전에는 통과하지 않는다
 */
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const ROOT = new URL("..", import.meta.url).pathname;
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");

/* 자바 예약어(키워드 · 리터럴 · 예약 식별자) + 코틀린 하드 키워드 — 메서드 이름으로 못 쓰거나 백틱 없이는 못 쓴다 */
const RESERVED = new Set([
  "abstract", "assert", "boolean", "break", "byte", "case", "catch", "char", "class", "const", "continue", "default", "do", "double", "else", "enum",
  "extends", "final", "finally", "float", "for", "goto", "if", "implements", "import", "instanceof", "int", "interface", "long", "native", "new",
  "package", "private", "protected", "public", "return", "short", "static", "strictfp", "super", "switch", "synchronized", "this", "throw", "throws",
  "transient", "try", "void", "volatile", "while", "true", "false", "null", "var", "yield", "record", "sealed", "permits", "non-sealed", "_",
  "as", "fun", "in", "is", "object", "typealias", "typeof", "val", "when",
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "build", ".gradle", "Pods", "DerivedData", ".build"].includes(name)) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) walk(path, out);
    else if (/\.(java|kt|swift)$/.test(name)) out.push(path);
  }
  return out;
}

type Native = { plugin: string; platform: "android" | "ios"; file: string; methods: string[] };
function nativePlugins(): Native[] {
  const found: Native[] = [];
  for (const path of walk(join(ROOT, "mobile"))) {
    const text = readFileSync(path, "utf8");
    const file = relative(ROOT, path);
    if (/\.(java|kt)$/.test(path)) {
      const name = text.match(/@CapacitorPlugin\s*\(\s*name\s*=\s*"([^"]+)"/)?.[1];
      if (!name) continue;
      // @PluginMethod(...) 다음 첫 메서드 이름 — 자바 `public void x(` · 코틀린 `fun x(`
      const methods = [...text.matchAll(/@PluginMethod(?:\([^)]*\))?\s+(?:@\w+\s+)*(?:(?:public|private|protected|internal|override|open)\s+)*(?:void\s+|fun\s+)`?([A-Za-z_$][\w$]*)`?\s*\(/g)].map((m) => m[1]);
      found.push({ plugin: name, platform: "android", file, methods });
    } else {
      const name = text.match(/jsName\s*=\s*"([^"]+)"/)?.[1];
      if (!name) continue;
      const methods = [...text.matchAll(/CAPPluginMethod\s*\(\s*name:\s*"([^"]+)"/g)].map((m) => m[1]);
      found.push({ plugin: name, platform: "ios", file, methods });
    }
  }
  return found;
}

/* 웹이 앱 부품을 부르는 타입 — 이 표의 메서드가 웹에서 부를 수 있는 전부다(호출은 tsc 가 이 타입으로 막는다) */
const WEB_TYPES: Array<{ plugin: string; file: string; type: string }> = [
  { plugin: "DeviceBrowser", file: "lib/agent/device/bridge.ts", type: "DeviceBrowserPlugin" },
  { plugin: "OneulDevice", file: "lib/native-device.ts", type: "DevicePlugin" },
  { plugin: "OneulPush", file: "lib/native-push.ts", type: "PushPlugin" },
  { plugin: "OneulVault", file: "lib/native-push.ts", type: "VaultPlugin" },
];
function typeMethods(file: string, type: string): string[] {
  const text = read(file);
  const start = text.search(new RegExp(`type ${type}\\s*=\\s*\\{`));
  assert.ok(start >= 0, `${file} 에 type ${type} 이 없어요`);
  let depth = 0, end = start;
  for (let i = text.indexOf("{", start); i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) { end = i; break; }
  }
  const body = text.slice(text.indexOf("{", start) + 1, end);
  // 맨 바깥 단계의 '이름(' · '이름?(' 만 — addListener 는 Capacitor 가 모든 부품에 준다
  const names: string[] = [];
  let level = 0;
  for (const line of body.split("\n")) {
    if (level === 0) { const m = line.match(/^\s*([A-Za-z_$][\w$]*)\??\s*\(/); if (m && m[1] !== "addListener") names.push(m[1]); }
    level += (line.match(/[{(]/g) ?? []).length - (line.match(/[})]/g) ?? []).length;
  }
  return names;
}

const natives = nativePlugins();

rule("앱 부품을 찾았다(안드로이드 · iOS 모두)", () => {
  assert.ok(natives.some((n) => n.platform === "android") && natives.some((n) => n.platform === "ios"), `찾은 부품: ${natives.map((n) => n.file).join(", ")}`);
  for (const n of natives) assert.ok(n.methods.length > 0, `${n.file} 에서 메서드를 하나도 못 읽었어요(읽는 식이 바뀌었나요?)`);
});

rule("앱 부품 메서드 이름은 자바 · 코틀린 예약어가 아니다", () => {
  const bad = natives.flatMap((n) => n.methods.filter((m) => RESERVED.has(m)).map((m) => `${n.file}: ${m}`));
  for (const { file, type } of WEB_TYPES) for (const m of typeMethods(file, type)) if (RESERVED.has(m)) bad.push(`${file} ${type}.${m}`);
  assert.deepEqual(bad, [], `예약어 메서드 이름: ${bad.join(" · ")}`);
});

rule("앱 부품마다 웹 타입 표가 있다", () => {
  const known = new Set(WEB_TYPES.map((t) => t.plugin));
  const missing = [...new Set(natives.map((n) => n.plugin))].filter((p) => !known.has(p));
  assert.deepEqual(missing, [], `웹 타입 표(WEB_TYPES)에 없는 부품: ${missing.join(", ")}`);
});

rule("웹이 부르는 메서드는 그 부품이 있는 모든 기기에 선언돼 있다", () => {
  const bad: string[] = [];
  for (const { plugin, file, type } of WEB_TYPES) {
    const sides = natives.filter((n) => n.plugin === plugin);
    if (!sides.length) { bad.push(`${plugin}: 앱 쪽 부품이 없어요`); continue; }
    for (const m of typeMethods(file, type)) for (const side of sides) if (!side.methods.includes(m)) bad.push(`${type}.${m} → ${side.platform}(${side.file})에 없음`);
  }
  assert.deepEqual(bad, [], bad.join(" · "));
});

rule("웹 쪽 호출은 타입에 있는 메서드만(기기 안 브라우저 다리)", () => {
  const declared = new Set(typeMethods("lib/agent/device/bridge.ts", "DeviceBrowserPlugin"));
  const calls = [...read("lib/agent/device/bridge.ts").matchAll(/\bplugin\.([A-Za-z_$][\w$]*)\s*\(/g)].map((m) => m[1]);
  const bad = [...new Set(calls)].filter((c) => !declared.has(c) && c !== "addListener");
  assert.ok(calls.length > 0);
  assert.deepEqual(bad, []);
});

if (failures.length) { console.log(`\n${failures.length} rule(s) failed`); process.exit(1); }
