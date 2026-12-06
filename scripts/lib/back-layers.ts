import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/*
 * 덮는 층 세기 — scripts/back-stack.test.ts 가 쓴다. 파일마다 '층 수'와 '뒤로 표에 오른 수'를 센다.
 *
 * 층 신호(JSX 여는 태그 하나마다 — 화살표 `=>` 가 든 속성도 끝까지 읽는다):
 *   layer  role="dialog" · "alertdialog" · "menu" · aria-modal(모달 <dialog> 빼고 — showModal 창은 back-stack 이 DOM 으로 닫는다)
 *          · <dialog open>(모달 아님 — DOM 길로 안 닫힘) · <details> 메뉴(클래스에 menu · aria-haspopup — 그냥 펼치기 <details> 는 층이 아님)
 *   cover  바깥 누르면 닫기(className 에 scrim · backdrop · dim · overlay 가 든 요소에 onClick — 속성 순서 무관)
 *          · 화면 전체를 덮는 클래스(그 파일이 들인 CSS 모듈에서 position: fixed + inset: 0, 또는 top · right · bottom · left 가 모두 0)
 *   cover 는 바로 다음 창(1500자 안, 사이에 다른 창 없음) · 곁(400자 안)의 신호와 한 층으로 묶는다(가림막 + 시트 = 한 층). layer 둘은 묶지 않는다.
 *   Esc 로 닫는 곳("Escape")은 따로 세고, 층 수 = max(묶은 층, Esc 수)
 * 뒤로 표에 오름: useBackLayer( · useBackLock( · onEscape 를 준 useDialogFocus( · data-back-close — 하나마다 한 층
 * 주석은 세기 전에 지운다(주석 속 `// useBackLayer(...)` 는 등록이 아니다).
 */
export function stripComments(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const c = text[i], n = text[i + 1];
    if (c === '"' || c === "'" || c === "`") {
      const q = c; out += c;
      for (i++; i < text.length; i++) { out += text[i]; if (text[i] === "\\") { out += text[++i] ?? ""; continue; } if (text[i] === q) break; if (q !== "`" && text[i] === "\n") break; }
      continue;
    }
    if (c === "/" && n === "*") { const end = text.indexOf("*/", i + 2); const body = text.slice(i, end < 0 ? text.length : end + 2); out += body.replace(/[^\n]/g, " "); i = end < 0 ? text.length : end + 1; continue; }
    if (c === "/" && n === "/" && text[i - 1] !== ":") { const end = text.indexOf("\n", i); i = (end < 0 ? text.length : end) - 1; continue; }
    out += c;
  }
  return out;
}

type Tag = { start: number; name: string; text: string };
/** JSX 여는 태그 — 중괄호 · 따옴표 안의 `>`(화살표 등)는 건너뛴다 */
export function jsxTags(text: string): Tag[] {
  const tags: Tag[] = [];
  for (const m of text.matchAll(/<([A-Za-z][\w.]*)(?=[\s/>])/g)) {
    const at = m.index ?? 0;
    if (/[\w$)\]]/.test(text[at - 1] ?? "")) continue; // 제네릭 · 비교식
    let depth = 0, quote = "", i = at + m[0].length;
    for (; i < text.length && i < at + 4000; i++) {
      const c = text[i];
      if (quote) { if (c === "\\") { i++; continue; } if (c === quote) quote = ""; continue; }
      if (c === '"' || c === "'" || c === "`") quote = c;
      else if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === ">" && depth === 0) break;
    }
    tags.push({ start: at, name: m[1], text: text.slice(at, i + 1) });
  }
  return tags;
}

/** CSS 모듈에서 화면 전체를 덮는(fixed + inset 0) 클래스 이름 */
export function fullScreenClasses(css: string): Set<string> {
  const names = new Set<string>();
  const flat = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of flat.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const [, selector, body] = m;
    if (!/position\s*:\s*fixed/.test(body)) continue;
    const zero = (prop: string) => new RegExp(`(?:^|[;\\s])${prop}\\s*:\\s*0(?:px)?\\s*(?:!important)?\\s*(?:;|$)`).test(body);
    const inset = /(?:^|[;\s])inset\s*:\s*0(?:px)?\s*(?:!important)?\s*(?:;|$)/.test(body);
    if (!inset && !(zero("top") && zero("right") && zero("bottom") && zero("left"))) continue;
    for (const cls of selector.matchAll(/\.([A-Za-z_][\w-]*)/g)) names.add(cls[1]);
  }
  return names;
}

/** 파일이 들인 CSS 모듈(import x from "./y.module.css") → { 이름: 덮는 클래스 } */
export function cssModulesOf(file: string, text: string, root: string): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const m of text.matchAll(/import\s+(\w+)\s+from\s+["'](\.{1,2}\/[^"']+\.module\.css)["']/g)) {
    try { map.set(m[1], fullScreenClasses(readFileSync(join(root, dirname(file), m[2]), "utf8"))); } catch { /* 없는 파일 */ }
  }
  return map;
}

const COVER_CLASS = /(scrim|backdrop|overlay|dim)(?![a-z])/i;
function classOf(tag: string): string {
  const m = tag.match(/className=(\{[\s\S]*?\}(?=\s+[\w-]+=|\s*\/?>)|"[^"]*"|'[^']*')/);
  return m ? m[1] : "";
}

type Signal = { start: number; cover: boolean };
/** 층 신호(태그 자리 · 덮개인가) — 시험이 어긋날 때 어디인지 보이려고 내보낸다 */
export function layerSignals(raw: string, css: Map<string, Set<string>> = new Map()): Signal[] {
  const text = stripComments(raw);
  const signals: Signal[] = [];
  for (const tag of jsxTags(text)) {
    const t = tag.text, cls = classOf(t);
    const modalDialog = tag.name === "dialog" && !/\sopen(?=[\s/>={])/.test(t);
    const layer = (!modalDialog && /role=["'](?:alert)?dialog["']|role=["']menu["']|aria-modal\b/.test(t))
      || (tag.name === "dialog" && !modalDialog)
      || (tag.name === "details" && (/menu/i.test(cls) || /aria-haspopup/.test(t)));
    const clickCover = /\sonClick=/.test(t) && cls.split(/[^\w-]+/).some((token) => COVER_CLASS.test(token));
    const fullCover = [...css].some(([alias, names]) => [...cls.matchAll(new RegExp(`\\b${alias}\\.([A-Za-z_][\\w]*)|\\b${alias}\\[["']([\\w-]+)["']\\]`, "g"))].some((m) => names.has(m[1] ?? m[2])));
    if (layer) signals.push({ start: tag.start, cover: false });
    else if (clickCover || fullCover) signals.push({ start: tag.start, cover: true });
  }
  return signals;
}

export function layerCount(raw: string, css: Map<string, Set<string>> = new Map()): number {
  const text = stripComments(raw);
  const signals = layerSignals(raw, css);
  const groups: Array<{ last: number; hasLayer: boolean }> = [];
  for (const s of signals) {
    const g = groups[groups.length - 1];
    const gap = g ? s.start - g.last : Infinity;
    // 가림막 → 바로 다음 창(사이에 다른 창이 없고 1500자 안) · 창 → 곁의 가림막(400자 안) · 가림막끼리(400자 안)는 한 층
    if (g && ((!g.hasLayer && !s.cover && gap < 1500) || (s.cover && gap < 400))) { g.last = s.start; g.hasLayer ||= !s.cover; continue; }
    groups.push({ last: s.start, hasLayer: !s.cover });
  }
  const escape = (text.match(/["']Escape["']/g) ?? []).length;
  return Math.max(groups.length, escape);
}

export function registeredCount(raw: string): number {
  const text = stripComments(raw);
  const count = (re: RegExp) => (text.match(re) ?? []).length;
  const focus = [...text.matchAll(/useDialogFocus\s*(?:<[^>]*>)?\s*\(([^;]*)/g)].filter((m) => /onEscape/.test(m[1])).length;
  return count(/\buseBackLayer\s*\(/g) + count(/\buseBackLock\s*\(/g) + focus + count(/data-back-close/g);
}
