/*
 * 실측 표 확인 범위 세기 — 어떤 실측 값을 자동 시험이 읽고 있는지, 어떤 시험이 표 대신 숫자를 직접 적고 있는지.
 *   node scripts/measured/coverage.mjs                 빈 곳 목록을 화면별로 보여 준다
 *   node scripts/measured/coverage.mjs --update-baseline  지금 숫자 직접 적기 목록을 기준선으로 적는다(줄어들 때만 쓴다)
 * 시험(scripts/measured-coverage.test.ts)은 이 기준선이 늘어나면 떨어진다 — 새 시험은 mv("id") 로 표에서 읽는다.
 *
 * '읽는다'의 셈(정적 분석):
 *   - 표에서 읽기: mv("id") · px("id") · entry("id") · screenEntries("screen")
 *   - 예전 표(legacy JSON)에서 읽기: JSON.parse(... "lib/talk/measured.json" ...) 로 받은 이름과 그 별명(const F = M.frame),
 *     브라우저로 넘긴 매개변수(M.tabBar.height 처럼 표에 있는 경로만)를 따라간 값 자리. 묶음째 넘기면(Object.entries(V.login.vars)) 그 아래 전부.
 */
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { ENTRIES, legacyLeaves } from "../../lib/measured/index.mjs";

const ROOT = new URL("../../", import.meta.url);
const read = (rel) => readFileSync(new URL(rel, ROOT), "utf8");
export const BASELINE_FILE = "scripts/measured/hardcoded-baseline.json";
/** 표를 세는 시험 자신은 빼고 */
const SELF = new Set(["scripts/measured-coverage.test.ts", "scripts/measured-registry.test.ts"]);

/** 자동 시험 파일: 화면 규칙(ui-rules*) 전부 + 실측 · 참고 앱을 말하는 소스 시험 */
export function checkFiles() {
  const out = [];
  for (const name of readdirSync(new URL("scripts/", ROOT))) {
    const rel = `scripts/${name}`;
    if (SELF.has(rel)) continue;
    if (/^ui-rules.*\.mjs$/.test(name)) out.push(rel);
    else if (/\.test\.tsx?$/.test(name)) {
      const text = read(rel);
      if (/실측|measured|참고 앱|lib\/measured/.test(text)) out.push(rel);
    }
  }
  if (existsSync(new URL("scripts/ui-rules.d/", ROOT))) for (const name of readdirSync(new URL("scripts/ui-rules.d/", ROOT))) if (name.endsWith(".mjs")) out.push(`scripts/ui-rules.d/${name}`);
  return out.sort();
}

function stripComments(text) {
  return text.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/(^|[\s;{}(),])\/\/[^\n]*/g, "$1");
}

const LEGACY = (() => {
  const files = new Map();
  for (const e of ENTRIES) if (e.legacy) {
    if (!files.has(e.legacy.file)) files.set(e.legacy.file, { data: JSON.parse(read(e.legacy.file)), byPath: new Map() });
    files.get(e.legacy.file).byPath.set(e.legacy.path, e);
  }
  for (const f of files.values()) f.leaves = legacyLeaves(f.data);
  return files;
})();

function nodeAt(data, keys) {
  let node = data;
  for (const k of keys) { if (node === null || typeof node !== "object" || !(k in node)) return undefined; node = node[k]; }
  return node;
}

const CHAIN = /\b([A-Za-z_$][\w$]*)((?:\s*\.\s*[A-Za-z_$][\w$-]*|\[\s*["'][^"']+["']\s*\])+)/g;
const splitChain = (s) => [...s.matchAll(/\.\s*([A-Za-z_$][\w$-]*)|\[\s*["']([^"']+)["']\s*\]/g)].map((m) => m[1] ?? m[2]);

/** 시험 파일 하나가 읽는 실측 줄 id 들 */
export function readsOf(rel) {
  const text = stripComments(read(rel));
  const ids = new Set();
  for (const m of text.matchAll(/\b(?:mv|px|entry)\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) ids.add(m[1]);
  for (const m of text.matchAll(/\bscreenEntries\(\s*["'`]([^"'`]+)["'`]\s*\)/g)) for (const e of ENTRIES) if (e.screen === m[1]) ids.add(e.id);

  for (const [file, legacy] of LEGACY) {
    const base = file.split("/").pop();
    const roots = new Map(); // 이름 → 경로 목록(같은 이름을 함수마다 다른 묶음의 별명으로 쓰기도 한다)
    const addRoot = (name, keys) => { const list = roots.get(name) ?? []; if (!list.some((k) => k.join(".") === keys.join("."))) list.push(keys); roots.set(name, list); };
    const re = new RegExp(String.raw`(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:\(await [^;]*?)?JSON\.parse\([^;\n]*?${base.replace(/[.]/g, "\\.")}`, "g");
    for (const m of text.matchAll(re)) addRoot(m[1], []);
    if (!roots.size) continue;
    const cover = (keys) => {
      if (keys[keys.length - 1] === "v" || keys[keys.length - 1] === "from") keys = keys.slice(0, -1);
      const node = nodeAt(legacy.data, keys);
      if (node === undefined) return false;
      const prefix = keys.join(".");
      for (const leaf of legacy.leaves) if (!prefix || leaf === prefix || leaf.startsWith(prefix + ".")) { const e = legacy.byPath.get(leaf); if (e) ids.add(e.id); }
      return true;
    };
    const isGroup = (node) => node && typeof node === "object" && !Array.isArray(node) && !("v" in node);
    // 별명: const F = M.frame — 오른쪽 사슬은 '읽기'로 세지 않는다
    const aliasRhs = new Set();
    for (let round = 0; round < 3; round++) {
      for (const m of text.matchAll(/(?:const|let|var|,)\s*([A-Za-z_$][\w$]*)\s*=\s*(([A-Za-z_$][\w$]*)((?:\.[A-Za-z_$][\w$-]*|\[["'][^"']+["']\])+))\s*(?=[,;\n)])/g)) {
        const [whole, name, rhs, root, chain] = m;
        const bases = roots.get(root) ?? (nodeAt(legacy.data, splitChain(chain)) !== undefined && splitChain(chain).length >= 1 && /^[A-Z]{1,2}$/.test(root) ? [[]] : []);
        for (const b of bases) {
          const keys = [...b, ...splitChain(chain)];
          if (isGroup(nodeAt(legacy.data, keys))) { addRoot(name, keys); aliasRhs.add(m.index + whole.indexOf(rhs)); }
        }
      }
    }
    // 전부 넘기기: Object.entries(ROOT) · for (... of ROOT)
    for (const [name, list] of roots) {
      const n = name.replace(/\$/g, "\\$");
      if (new RegExp(String.raw`Object\.(?:entries|keys|values)\(\s*${n}\s*\)|\bof\s+${n}\b`).test(text)) for (const keys of list) cover([...keys]);
    }
    for (const m of text.matchAll(CHAIN)) {
      if (aliasRhs.has(m.index)) continue;
      const [, root, chain] = m;
      const keys = splitChain(chain);
      if (roots.has(root)) { for (const b of roots.get(root)) cover([...b, ...keys]); continue; }
      // 브라우저로 넘긴 매개변수(M · V …): 표에 실제로 있는 두 단계 이상 경로만
      if (keys.length >= 2 && nodeAt(legacy.data, keys) !== undefined && isGroup(legacy.data[keys[0]])) cover(keys);
    }
  }
  return ids;
}

const HEX_IN_VALUE = (v) => String(v).match(/#[0-9a-f]{3,8}\b/gi) ?? [];
function referenceLiterals() {
  const colors = new Set(), numbers = new Set();
  for (const e of ENTRIES) {
    // 짐작 줄(unmeasured — 대입 · 추정)은 참고 앱 값이 아니다: 시험의 375px(화면 폭) 같은 숫자를 '참고 앱 값을 손으로 적음'으로 세지 않는다
    if (e.value === null || e.value === undefined || e.unmeasured) continue;
    if (e.kind === "color" || typeof e.value === "string") for (const h of HEX_IN_VALUE(e.value)) colors.add(h.toUpperCase());
    if (typeof e.value === "number" && e.value >= 2) numbers.add(e.value);
  }
  return { colors, numbers };
}

/** 시험 파일 하나에 숫자로 직접 적힌 참고 앱 값(표에 있는 색 · px · 비교 숫자) → { 글자: 횟수 } */
export function hardcodedOf(rel, ref = referenceLiterals()) {
  // 규칙 이름 글(rule("… #F4F4F4 …")) 은 설명이라 세지 않는다 — 비교하는 값만
  const text = stripComments(read(rel)).replace(/\b(?:rule|test|it|describe|check)\(\s*(?:"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*?`)/g, 'rule(""');
  const counts = {};
  const add = (k) => { counts[k] = (counts[k] ?? 0) + 1; };
  for (const m of text.matchAll(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g)) if (ref.colors.has(m[0].toUpperCase())) add(m[0].toUpperCase());
  for (const m of text.matchAll(/(?<![\w.#-])(\d+(?:\.\d+)?)px\b/g)) if (ref.numbers.has(Number(m[1]))) add(`${m[1]}px`);
  for (const m of text.matchAll(/(?:[=!]==?|toBe\(|equal\([^,()\n]*,)\s*(\d+(?:\.\d+)?)(?![\d.\w])/g)) if (ref.numbers.has(Number(m[1]))) add(`= ${m[1]}`);
  return counts;
}

/*
 * 미리보기 · 그림 찍기 스크립트(scripts/preview/*.mjs)가 화면 크기를 숫자로 적지 않는다 — mv("…screen.width") 로 실측 표에서 읽는다.
 *   표의 크기 줄(width · height · safeTop · safeBottom, 짐작 줄 포함) 값이 width · height · x · y · top · left · deviceScaleFactor 자리에
 *   숫자 그대로(375 · "375px" · 780 / 375) 나오면 센다. 0 · 1 은 세지 않는다.
 */
export const PREVIEW_DIR = "scripts/preview/";
const SIZE_PROP = /^(?:width|height|safeTop|safeBottom)$/;
export function previewSizeValues() {
  const out = new Set();
  for (const e of ENTRIES) if (SIZE_PROP.test(e.property) && typeof e.value === "number" && e.value >= 2) out.add(e.value);
  return out;
}
/** 글 하나에서 크기 자리에 숫자로 적힌 표 값 → ["width: 375", …] */
export function previewSizeLiteralsIn(text, values = previewSizeValues()) {
  const found = [];
  for (const m of stripComments(text).matchAll(/\b(width|height|x|y|top|left|deviceScaleFactor)\s*:\s*([^,}\n;]*)/g)) {
    for (const n of m[2].matchAll(/(?<![\w.$#])(\d+(?:\.\d+)?)(?:px)?(?![\w.])/g)) if (values.has(Number(n[1]))) found.push(`${m[1]}: ${n[1]}`);
  }
  return found;
}
export function previewSizeLiterals() {
  const values = previewSizeValues();
  const out = {};
  if (!existsSync(new URL(PREVIEW_DIR, ROOT))) return out;
  for (const name of readdirSync(new URL(PREVIEW_DIR, ROOT))) if (name.endsWith(".mjs")) {
    const found = previewSizeLiteralsIn(read(`${PREVIEW_DIR}${name}`), values);
    if (found.length) out[`${PREVIEW_DIR}${name}`] = found;
  }
  return out;
}

export function analyze() {
  const files = checkFiles();
  const ref = referenceLiterals();
  const read = new Map();
  const hardcoded = {};
  for (const rel of files) {
    for (const id of readsOf(rel)) read.set(id, [...(read.get(id) ?? []), rel]);
    const h = hardcodedOf(rel, ref);
    if (Object.keys(h).length) hardcoded[rel] = h;
  }
  const measured = ENTRIES.filter((e) => !e.unmeasured && e.value !== null);
  const unchecked = measured.filter((e) => !read.has(e.id));
  const unknownIds = [...read.keys()].filter((id) => !ENTRIES.some((e) => e.id === id));
  return { files, entries: ENTRIES.length, measured: measured.length, unmeasured: ENTRIES.length - measured.length, checked: measured.length - unchecked.length, unchecked, read, hardcoded, unknownIds };
}

/** 기준선보다 늘어난 숫자 직접 적기 */
export function growth(hardcoded, baseline) {
  const out = [];
  for (const [file, counts] of Object.entries(hardcoded)) for (const [lit, n] of Object.entries(counts)) {
    const was = baseline[file]?.[lit] ?? 0;
    if (n > was) out.push(`${file}: ${lit} ${was} → ${n}`);
  }
  return out;
}

export function report(result, limit = 12) {
  const lines = [];
  lines.push(`실측 표 ${result.entries}줄 · 잰 값 ${result.measured} · 아직 안 잰 값(unmeasured) ${result.unmeasured}`);
  lines.push(`자동 시험이 읽는 잰 값 ${result.checked} · 아무 시험도 읽지 않는 잰 값 ${result.unchecked.length}`);
  const byScreen = new Map();
  for (const e of result.unchecked) byScreen.set(e.screen, [...(byScreen.get(e.screen) ?? []), e]);
  const total = new Map();
  for (const e of ENTRIES) if (!e.unmeasured && e.value !== null) total.set(e.screen, (total.get(e.screen) ?? 0) + 1);
  lines.push("시험이 읽지 않는 잰 값(화면별 — 많은 순):");
  for (const [screen, list] of [...byScreen].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`  ${screen} ${list.length}/${total.get(screen)}: ${list.slice(0, limit).map((e) => e.id).join(" · ")}${list.length > limit ? " …" : ""}`);
  }
  const hc = Object.entries(result.hardcoded).map(([f, c]) => [f, Object.values(c).reduce((a, b) => a + b, 0)]).sort((a, b) => b[1] - a[1]);
  lines.push(`표 대신 숫자를 직접 적은 시험 ${hc.length}개(기준선 — 늘면 안 됨):`);
  for (const [f, n] of hc) lines.push(`  ${f} ${n}`);
  return lines.join("\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const result = analyze();
  console.log(report(result, process.argv.includes("--all") ? 9999 : 12));
  if (process.argv.includes("--update-baseline")) {
    writeFileSync(new URL(BASELINE_FILE, ROOT), JSON.stringify(result.hardcoded, null, 2) + "\n");
    console.log(`기준선을 적었다: ${BASELINE_FILE}`);
  }
}
