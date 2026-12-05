/*
 * 참고 앱 실측 값 한 곳(lib/measured/registry.json) — 읽기 도구.
 *
 * 2026-12-05 사장님 규칙: 참고 앱에서 잰 값은 한 번만 적는다. 그다음부터 만드는 화면은 이 표로 자동 확인 · 고친다.
 * 이미 잰 값을 다시 재러 참고 앱에 가지 않는다. 다시 재도 되는 것은 unmeasured: true 인 줄뿐이다.
 *
 * - 시험은 값을 숫자로 적지 말고 mv("talk/frame.button") 처럼 이 표에서 읽는다(scripts/measured-coverage.test.ts 가 센다).
 * - 예전 표(lib/talk/measured.json 등 legacy 파일)는 이 표에서 나온 사본이다. 값을 바꿀 때는 registry.json 을 고치고
 *   `node scripts/measured/sync.mjs --write` 로 사본을 맞춘다(scripts/measured-registry.test.ts 가 둘이 같은지 본다).
 * - 공개 저장소: 캡처 그림 · 개인정보 · 서버 주소 · 참고 앱 이름은 넣지 않는다. 값과 짧은 말만.
 */
import { readFileSync, writeFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url);
const REGISTRY_URL = new URL("./registry.json", import.meta.url);

/** @returns {any} */
function load() {
  return JSON.parse(readFileSync(REGISTRY_URL, "utf8"));
}

export const REGISTRY = load();
export const ENTRIES = REGISTRY.entries;
const BY_ID = new Map(ENTRIES.map((e) => [e.id, e]));

/** 줄 하나(없으면 던진다 — 시험이 없는 id 를 읽으면 바로 빨간 불) */
export function entry(id) {
  const found = BY_ID.get(id);
  if (!found) throw new Error(`실측 표에 없는 id: ${id}`);
  return found;
}

/** 실측 값(없거나 값이 null 이면 던진다 · 정본이 따로 있는 줄(supersededBy)이면 정본 id 를 알려 주며 던진다) */
export function mv(id) {
  const found = entry(id);
  if (found.supersededBy) throw new Error(`정본이 따로 있는 줄이다: ${id} → mv("${found.supersededBy}") 를 읽는다(${found.source?.note ?? "까닭은 registry.json"})`);
  if (found.value === null || found.value === undefined) throw new Error(`실측 값이 아직 없다(unmeasured): ${id}`);
  return found.value;
}

/** 정본 줄 — supersededBy 를 끝까지 따라간다 */
export function canonical(id) {
  let found = entry(id);
  for (let i = 0; found.supersededBy && i < 10; i++) found = entry(found.supersededBy);
  return found;
}

/** 우리가 일부러 다르게 둔 줄이면 그 까닭(우리 파랑 · 우리 문구 · 사장님이 뺀 것 …), 아니면 null */
export function intended(id) {
  return entry(id).intended ?? null;
}

/** 화면에서 재는 자리(where)가 적힌 줄 — 정본이고 · 잰 값이고 · 일부러 다른 줄이 아닌 것만 */
/** 실측 표가 재는 화면 폭(where.width 가 없으면 셋 다) — 화면 규칙 · 셈 도구가 함께 쓴다 */
export const MEASURE_WIDTHS = Object.freeze([375, 412, 1440]);

export function whereEntries() {
  // 안 잰 줄도 범위(range — 캡처로 둘 중 하나를 못 정함)가 있으면 그 범위로 잰다
  return ENTRIES.filter((e) => e.where && !e.supersededBy && (!e.unmeasured || Array.isArray(e.range)) && !e.intended && e.value !== null && e.value !== undefined);
}

/*
 * 허용 오차 — 이 표를 화면과 견줄 때 쓰는 오차는 여기 한 곳에만 둔다(2026-12-05 감사 ④-10).
 *   px  ±1(상자 크기 · 간격 — 반올림 · 하위 픽셀)   글자 크기  같아야(CSS 가 정수로 정한다)   비율(줄높이 ÷ 글자 크기 · 투명도)  ±0.02
 *   그 밖의 숫자(굵기 · 개수 · z)  같아야
 */
export const TOLERANCE = Object.freeze({ px: 1, font: 0, ratio: 0.02, exact: 0 });

const PX_UNITS = new Set(["px", "dp", "sp"]);
function rgbaOf(text) {
  const s = String(text).trim();
  let m = s.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let h = m[1];
    if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    const n = (i) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? +(n(6) / 255).toFixed(3) : 1];
  }
  m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) { const p = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [p[0], p[1], p[2], p.length > 3 ? p[3] : 1]; }
  return null;
}

/** 표의 값과 화면에서 잰 값을 견준다 — { ok, want, got }. 오차는 TOLERANCE 하나만 쓴다 */
export function compareMeasured(e, got) {
  const want = e.value;
  const css = e.where?.css ?? "";
  if (got === null || got === undefined) return { ok: false, want, got: "없음" };
  if (Array.isArray(want)) return { ok: JSON.stringify(want) === JSON.stringify(got), want, got };
  if (typeof want === "number") {
    const n = typeof got === "number" ? got : parseFloat(String(got));
    if (!Number.isFinite(n)) return { ok: false, want, got };
    const tol = css === "font-size" ? TOLERANCE.font : css.includes("/") || e.unit === "ratio" || css === "opacity" ? TOLERANCE.ratio : PX_UNITS.has(e.unit) || /^(width|height|left|top|right|bottom)$|px|size|radius|padding|margin|gap|spacing|line-height$/.test(css) ? TOLERANCE.px : TOLERANCE.exact;
    if (Array.isArray(e.range)) return { ok: n >= e.range[0] - tol - 1e-9 && n <= e.range[1] + tol + 1e-9, want: `${e.range[0]}~${e.range[1]}`, got: n };
    return { ok: Math.abs(n - want) <= tol + 1e-9, want, got: n };
  }
  if (typeof want === "string") {
    const a = rgbaOf(want), b = rgbaOf(String(got));
    if (a && b) return { ok: a.slice(0, 3).every((v, i) => v === b[i]) && Math.abs(a[3] - b[3]) <= TOLERANCE.ratio, want, got };
    return { ok: String(got).replace(/\s+/g, " ").trim() === want, want, got };
  }
  return { ok: JSON.stringify(want) === JSON.stringify(got), want, got };
}

/** CSS 에 적힌 꼴(숫자 → "44px") */
export function px(id) {
  const value = mv(id);
  return typeof value === "number" ? `${value}px` : String(value);
}

/** 한 화면의 줄 전부 */
export function screenEntries(screen) {
  return ENTRIES.filter((e) => e.screen === screen);
}

/* ---------- 예전 표(legacy 사본)와 맞추기 ---------- */

function legacyForm(e) {
  const form = e.legacy?.form ?? "";
  let value = e.value;
  if (form.includes("px") && typeof value === "number") value = `${value}px`;
  return value;
}

function walkGet(obj, keys) {
  let node = obj;
  for (const key of keys) {
    if (node === null || typeof node !== "object" || !(key in node)) return { found: false };
    node = node[key];
  }
  return { found: true, node };
}

const META = new Set(["_", "_source", "section", "note", "src", "from", "_notMeasured"]);

/** 예전 표의 값 자리(메모 · 출처 글은 빼고) 전부 — "a.b.c" 경로 */
export function legacyLeaves(data) {
  const out = [];
  (function walk(node, path) {
    if (node && typeof node === "object" && !Array.isArray(node)) {
      if ("v" in node) return out.push(path.join("."));
      for (const [k, v] of Object.entries(node)) if (!META.has(k)) walk(v, [...path, k]);
      return;
    }
    out.push(path.join("."));
  })(data, []);
  return out;
}

function legacyFiles() {
  const files = new Map();
  for (const e of ENTRIES) if (e.legacy) files.set(e.legacy.file, [...(files.get(e.legacy.file) ?? []), e]);
  return files;
}

/** 실측 표와 예전 표가 다른 곳 목록(빈 배열이면 같다) */
export function checkLegacySync() {
  const problems = [];
  for (const [file, entries] of legacyFiles()) {
    const data = JSON.parse(readFileSync(new URL(file, ROOT), "utf8"));
    const known = new Set();
    for (const e of entries) {
      const keys = e.legacy.path.split(".");
      known.add(e.legacy.path);
      const got = walkGet(data, keys);
      const at = got.found && e.legacy.form?.startsWith("v-from") ? walkGet(got.node, ["v"]) : got;
      if (!at.found) { problems.push(`${file} 에 ${e.legacy.path} 자리가 없다(${e.id})`); continue; }
      if (JSON.stringify(at.node) !== JSON.stringify(legacyForm(e))) problems.push(`${file} ${e.legacy.path} = ${JSON.stringify(at.node)} · 실측 표 ${e.id} = ${JSON.stringify(legacyForm(e))}`);
    }
    for (const path of legacyLeaves(data)) if (!known.has(path)) problems.push(`${file} ${path} 값이 실측 표에 없다 — lib/measured/registry.json 에 줄을 더한다`);
  }
  return problems;
}

/** 실측 표 값으로 예전 표를 고쳐 쓴다(값 자리만 — 메모 · 순서는 그대로) */
export function writeLegacy() {
  const changed = [];
  for (const [file, entries] of legacyFiles()) {
    const url = new URL(file, ROOT);
    const text = readFileSync(url, "utf8");
    const data = JSON.parse(text);
    let dirty = false;
    for (const e of entries) {
      const keys = e.legacy.path.split(".");
      const parent = walkGet(data, keys.slice(0, -1));
      if (!parent.found) throw new Error(`${file} 에 ${keys.slice(0, -1).join(".")} 가 없다`);
      const last = keys[keys.length - 1];
      const want = legacyForm(e);
      if (e.legacy.form?.startsWith("v-from")) {
        const holder = parent.node[last];
        if (JSON.stringify(holder?.v) !== JSON.stringify(want)) { parent.node[last] = { ...holder, v: want }; dirty = true; }
      } else if (JSON.stringify(parent.node[last]) !== JSON.stringify(want)) { parent.node[last] = want; dirty = true; }
    }
    if (dirty) { writeFileSync(url, JSON.stringify(data, null, text.startsWith("{\n ") && !text.startsWith("{\n  ") ? 1 : 2) + "\n"); changed.push(file); }
  }
  return changed;
}

/** registry.json 을 한 줄에 줄 하나 꼴로(차이 보기 쉽게) */
export function formatRegistry(registry) {
  const { entries, ...head } = registry;
  const top = JSON.stringify(head, null, 2).replace(/\n}$/, "");
  return `${top},\n  "entries": [\n${entries.map((e) => `    ${JSON.stringify(e)}`).join(",\n")}\n  ]\n}\n`;
}
