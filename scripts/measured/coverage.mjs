/*
 * 실측 표 확인 범위 세기 — 어떤 실측 값을 자동 시험이 읽고 있는지, 어떤 시험이 표 대신 숫자를 직접 적고 있는지.
 *   node scripts/measured/coverage.mjs                 빈 곳 목록을 화면별로 보여 준다
 *   node scripts/measured/coverage.mjs --update-baseline  지금 숫자 직접 적기 목록을 기준선으로 적는다(줄어들 때만 쓴다)
 * 시험(scripts/measured-coverage.test.ts)은 이 기준선이 늘어나면 떨어진다 — 새 시험은 mv("id") 로 표에서 읽는다.
 *
 * 읽는 길 두 가지를 갈라 센다(2026-12-05 감사 ④-5):
 *   render     실제 크롬에서 잰다 — 화면 규칙(scripts/ui-rules*.mjs · scripts/ui-rules.d/*.mjs)이 읽거나 where 가 적힌 줄(registry-driven)
 *   text-only  소스 글(CSS · 코드)만 맞춰 본다 — *.test.ts 만 읽는 줄
 *   behavior   시간 줄(kind timing)을 가짜 시계로 코드를 돌려 본다 — 화면에서 잴 수 없는 값(실제 시간 재기는 범위 밖)
 *   unread     아무도 읽지 않는다
 *   정본이 따로 있는 줄(supersededBy) · 일부러 다른 줄(intended) · 아직 안 잰 줄은 세지 않는다.
 *   기준선: unread-baseline.json(화면별 안 읽는 줄) · text-only-baseline.json(화면별 글만 맞춰 보는 줄) · loose-baseline.json(느슨한 단언)
 *   — 어느 것이든 늘면 떨어진다. 새 표 줄은 읽는 시험과 같이 들어온다.
 *   id-baseline.json: intended · unmeasured 줄 id(늘면 떨어진다) · where 줄 id(빠지면 떨어진다) — 기준선 파일을 같이 고쳐야만 바뀐다(main 과의 차이는 시험이 보여 준다)
 *   known-mismatches.json: 정본이지만 아직 코드가 다른 줄 — main 보다 늘면 떨어진다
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
export const UNREAD_BASELINE_FILE = "scripts/measured/unread-baseline.json";
export const TEXT_ONLY_BASELINE_FILE = "scripts/measured/text-only-baseline.json";
export const LOOSE_BASELINE_FILE = "scripts/measured/loose-baseline.json";
export const ID_BASELINE_FILE = "scripts/measured/id-baseline.json";
export const KNOWN_MISMATCH_FILE = "scripts/measured/known-mismatches.json";
/** 지금 표의 intended · unmeasured · where 줄 id */
export function idLists() {
  const ids = (f) => ENTRIES.filter(f).map((e) => e.id).sort();
  // whereAt: 'id@폭' — where.width 를 좁히면([375, 412] → [412]) 빠진 폭이 보인다(where 를 통째로 빼는 것과 같게 떨어진다)
  const whereAt = ENTRIES.filter((e) => e.where).flatMap((e) => (e.where.width ?? [375, 412, 1440]).map((w) => `${e.id}@${w}`)).sort();
  return { intended: ids((e) => e.intended), unmeasured: ids((e) => e.unmeasured), where: ids((e) => e.where), whereAt };
}
/** 실제 크롬에서 재는 화면 규칙 파일 */
export const isRenderFile = (rel) => /^scripts\/ui-rules[^/]*\.mjs$|^scripts\/ui-rules\.d\/[^/]+\.mjs$/.test(rel);
export const REGISTRY_DRIVEN = "scripts/ui-rules.d/registry-driven.mjs";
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
  return readsOfText(read(rel));
}
export function readsOfText(raw) {
  const text = stripComments(raw);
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
 * 느슨한 단언 — 화면 규칙에서 잰 값을 >= · > · <= · < 로 견주기(Math.abs(x - N) <= k · < k 와 변수 견주기 포함 · 2026-12-05 감사 ④-10).
 * 같아야 하는 값은 같다로(오차는 lib/measured TOLERANCE). 정말 범위인 줄은 끝에 '// 범위: <표 id>' — 그 범위를 정한 실측 표 줄 id 를 적는다.
 * 적은 id 는 정본 · 잰 줄이고, 그 줄이 재는 화면(screen)이 이 파일이 읽는 표 줄의 화면 가운데 하나여야 한다(아무 실측 id 나 적어 빠져나가는 길 막기).
 * for ( ; i < n ; ) 머리의 셈은 단언이 아니라 빼고 센다.
 */
const LOOSE = /(?<![=<>!\-])(?:>=|<=|>|<)(?![=<])\s*(?=[\w(.$-])/g;
/** '// 범위: id' 가 받아들여지나 — 표에 있고 정본 · 잰 줄이며, 화면이 파일이 읽는 화면 가운데 하나 */
export function rangeMarkOk(id, screens) {
  const e = ENTRIES.find((x) => x.id === id);
  return Boolean(e && !e.supersededBy && !e.unmeasured && !e.intended && screens.has(e.screen));
}
export function looseOf(rel, text = read(rel)) {
  if (!isRenderFile(rel)) return 0;
  const screens = new Set([...readsOfText(text)].map((id) => ENTRIES.find((e) => e.id === id)?.screen).filter(Boolean));
  let n = 0;
  for (const line of text.split("\n")) {
    if (/^\s*(\*|\/\/|\/\*)/.test(line)) continue;
    const marked = line.match(/\/\/\s*범위:\s*([^\s,·]+)/);
    if (marked && rangeMarkOk(marked[1], screens)) continue;
    const code = line.replace(/(["'`])(?:\\.|(?!\1).)*\1/g, '""').replace(/\/\/.*$/, "").replace(/\bfor\s*\([^;]*;[^;]*;/g, "for (;;");
    n += [...code.matchAll(LOOSE)].length;
  }
  return n;
}

const counted = (e) => !e.unmeasured && e.value !== null && e.value !== undefined && !e.supersededBy && !e.intended;

export function analyze() {
  const files = checkFiles();
  const ref = referenceLiterals();
  const read = new Map();
  const hardcoded = {};
  const loose = {};
  for (const rel of files) {
    for (const id of readsOf(rel)) read.set(id, [...(read.get(id) ?? []), rel]);
    const h = hardcodedOf(rel, ref);
    if (Object.keys(h).length) hardcoded[rel] = h;
    const l = looseOf(rel);
    if (l) loose[rel] = l;
  }
  for (const e of ENTRIES) if (e.where && counted(e)) read.set(e.id, [...(read.get(e.id) ?? []), REGISTRY_DRIVEN]);
  const measured = ENTRIES.filter((e) => !e.unmeasured && e.value !== null);
  const unchecked = measured.filter((e) => !read.has(e.id));
  const unknownIds = [...read.keys()].filter((id) => !ENTRIES.some((e) => e.id === id));
  // render · text-only · unread (정본 · 잰 값 · 일부러 다르지 않은 줄만)
  const render = [], textOnly = [], behavior = [], unread = [];
  for (const e of ENTRIES.filter(counted)) {
    const by = read.get(e.id) ?? [];
    if (by.some(isRenderFile)) render.push(e); else if (by.length && e.kind === "timing") behavior.push(e); else if (by.length) textOnly.push(e); else unread.push(e);
  }
  const perScreen = (list) => { const m = {}; for (const e of list) m[e.screen] = (m[e.screen] ?? 0) + 1; return Object.fromEntries(Object.entries(m).sort()); };
  return { files, entries: ENTRIES.length, measured: measured.length, unmeasured: ENTRIES.length - measured.length, checked: measured.length - unchecked.length, unchecked, read, hardcoded, unknownIds,
    render, textOnly, behavior, unread, unreadByScreen: perScreen(unread), textOnlyByScreen: perScreen(textOnly), loose,
    superseded: ENTRIES.filter((e) => e.supersededBy).length, intended: ENTRIES.filter((e) => e.intended).length };
}

/** 기준선보다 줄어든 숫자 직접 적기 — 줄었으면 기준선도 낮춘다(기준선은 내려가기만 한다) */
export function shrink(hardcoded, baseline) {
  const out = [];
  for (const [file, counts] of Object.entries(baseline)) for (const [lit, was] of Object.entries(counts)) {
    const n = hardcoded[file]?.[lit] ?? 0;
    if (n < was) out.push(`${file}: ${lit} ${was} → ${n}`);
  }
  return out;
}

/** 화면별(또는 파일별) 숫자가 기준선보다 늘었나 — 기준선에 없는 화면은 0 */
export function countGrowth(now, baseline) {
  return Object.entries(now).filter(([k, n]) => n > (baseline[k] ?? 0)).map(([k, n]) => `${k}: ${baseline[k] ?? 0} → ${n}`);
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
  lines.push(`정본 · 잰 값 기준: 실제 크롬(render) ${result.render.length} · 글만 맞춰 봄(text-only) ${result.textOnly.length} · 가짜 시계(behavior) ${result.behavior.length} · 안 읽음(unread) ${result.unread.length} · 정본 아님 ${result.superseded} · 일부러 다름 ${result.intended}`);
  const byScreen = new Map();
  for (const e of result.unread) byScreen.set(e.screen, [...(byScreen.get(e.screen) ?? []), e]);
  const total = new Map();
  for (const e of ENTRIES.filter(counted)) total.set(e.screen, (total.get(e.screen) ?? 0) + 1);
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
    writeFileSync(new URL(UNREAD_BASELINE_FILE, ROOT), JSON.stringify(result.unreadByScreen, null, 2) + "\n");
    writeFileSync(new URL(TEXT_ONLY_BASELINE_FILE, ROOT), JSON.stringify(result.textOnlyByScreen, null, 2) + "\n");
    writeFileSync(new URL(ID_BASELINE_FILE, ROOT), JSON.stringify(idLists(), null, 1) + "\n");
    writeFileSync(new URL(LOOSE_BASELINE_FILE, ROOT), JSON.stringify(Object.fromEntries(Object.entries(result.loose).sort()), null, 2) + "\n");
    console.log(`기준선을 적었다: ${BASELINE_FILE} · ${UNREAD_BASELINE_FILE} · ${TEXT_ONLY_BASELINE_FILE} · ${LOOSE_BASELINE_FILE} · ${ID_BASELINE_FILE}`);
  }
}
