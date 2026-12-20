import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/*
 * 규칙: 손님 화면(/plan · 고객센터 · 대화 안 카드 부품)의 CSS 는 어두운 테마에서도 읽힌다 —
 *   밝은 테마 값을 적어 둔 글자색(검정 쪽) · 바탕색(흰 쪽)은 테마 변수(--app-* · --ui-*)로 쓰거나,
 *   같은 파일에 어두운 테마 덮개(html[data-app-theme="dark"] …)가 그 칸(같은 클래스 · 같은 성질 · 같거나 센 세기)을 덮는다.
 * 2026-12-07 손님 계정 375px 전수 누르기(어두운 테마): /plan/people '직원 연결 아이디어' 제목 · /plan/files 빈 상태 글 · /plan/my/connection-settings 줄 설명이
 *   검은 바탕에 검은 글(대비 1.2~1.4). 사람 탭 카드 · 대화의 '사업계획서 만들기' 카드는 흰 카드 그대로였다.
 *   참고 앱에서 잰 밝은 값(lib/talk/measured.json)은 그대로 둔다 — 실측 시험이 그 값을 읽는다. 어두운 값만 덮개로 더한다.
 * 범위(이름으로 정함 — 목록을 손으로 고르지 않는다): app/plan · app/account 아래 모든 *.module.css + components/talk-* · agent-*.module.css(대화 안에 그리는 카드 · 시트 부품)
 *   + 로그인 · 회원가입 · 동의 부품(components/account-* · login-* · consent-* · ai-consent/*) — 테마는 로그인 · 동의 화면에도 걸린다(2026-12-07 점검 A-60: 어두운 테마에서 로그인 · 동의만 밝았다)
 *   + 손님 문의 부품(components/inquiry-* · talktalk-*) — 문의 화면(/plan/inquiries)에 그린다(2026-12-20 독립 대조: AI 답 초안 칸 · 켜기 줄이 고정 흰 판 · 검은 글이었다)
 * 덮개는 같은 요소(선택자의 대상 칸)에 걸려야 덮인 것으로 본다 — 2026-12-07 점검 A-62 · 63: 상자(.attach · .menu)에만 건 어두운 글자색이 안의 단추 고정 검정을 덮지 못했다
 * 위험한 값: 글자색이 검정 쪽(밝기 < 0.2, 불투명 ≥ 0.3) · 바탕색이 흰 쪽(밝기 > 0.6, 불투명 ≥ 0.5)인 고정 값(#hex · rgb() · white · black).
 * 일부러 밝게 두는 칸(슬라이더 · 스위치 손잡이처럼 어두운 테마에서도 흰 것)은 그 규칙 안에 `--keep-light: "까닭";` 을 적는다 — 까닭이 8자 미만이면 실패.
 */
const ROOT = fileURLToPath(new URL("..", import.meta.url));
const failures: string[] = [];
function rule(name: string, body: () => void) {
  try { body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n").slice(0, 400).join("\n     ") : String(error)}`); }
}

export function scopeFiles(root = ROOT): string[] {
  const out: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(dir)) { const path = join(dir, name); if (statSync(path).isDirectory()) walk(path); else if (name.endsWith(".module.css")) out.push(path); } };
  walk(join(root, "app/plan")); walk(join(root, "app/account")); walk(join(root, "components/ai-consent")); walk(join(root, "components/account-consents")); walk(join(root, "components/homepage-photo-consent"));
  for (const name of readdirSync(join(root, "components"))) if (/^(talk|talktalk|agent|account|login|consent|inquiry)-.*\.module\.css$/.test(name)) out.push(join(root, "components", name));
  return out.sort();
}

const lum = (r: number, g: number, b: number) => { const f = (v: number) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
/** 고정 색 값 — 변수(var)면 null(테마가 정한다) */
export function literalColor(value: string): { l: number; a: number } | null {
  if (/var\(/.test(value)) return null;
  const hex = value.match(/#([0-9a-f]{3,8})\b/i);
  if (hex) {
    let h = hex[1]; if (h.length <= 4) h = [...h].map((c) => c + c).join("");
    return { l: lum(parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)), a: h.length > 6 ? parseInt(h.slice(6), 16) / 255 : 1 };
  }
  const rgb = value.match(/rgba?\(([^)]+)\)/);
  if (rgb) { const p = rgb[1].split(/[ ,/]+/).filter(Boolean).map(Number); return { l: lum(p[0], p[1], p[2]), a: p.length > 3 ? p[3] : 1 }; }
  if (/\bwhite\b/.test(value)) return { l: 1, a: 1 };
  if (/\bblack\b/.test(value)) return { l: 0, a: 1 };
  return null;
}
type Kind = "color" | "background";
const kindOf = (prop: string): Kind | null => (prop === "color" ? "color" : prop === "background" || prop === "background-color" ? "background" : null);
/** 어두운 바탕에서 안 보이는 글자 · 어두운 화면에 남는 흰 판 */
export function risky(kind: Kind, value: string): boolean {
  const c = literalColor(value);
  if (!c) return false;
  return kind === "color" ? c.l < 0.2 && c.a >= 0.3 : c.l > 0.6 && c.a >= 0.5;
}

/** 쉼표로 나눈다 — 괄호 안 쉼표는 그대로 */
function splitTop(list: string): string[] {
  const out: string[] = []; let depth = 0, start = 0;
  for (let i = 0; i < list.length; i++) { const ch = list[i]; if (ch === "(") depth++; else if (ch === ")") depth--; else if (ch === "," && depth === 0) { out.push(list.slice(start, i)); start = i + 1; } }
  out.push(list.slice(start));
  return out.map((part) => part.trim()).filter(Boolean);
}
/** 선택자 세기 [id, 클래스 · 속성 · 가상 클래스, 요소] — :where 는 0, :is · :not · :has 는 안쪽 가장 센 것, :global(x) 는 x 그대로 */
export function specificity(selector: string): [number, number, number] {
  let s = selector, a = 0, b = 0, c = 0;
  const add = (x: [number, number, number]) => { a += x[0]; b += x[1]; c += x[2]; };
  for (;;) {
    const m = s.match(/:(global|where|is|not|has)\(/);
    if (!m || m.index === undefined) break;
    let depth = 1, i = m.index + m[0].length;
    for (; i < s.length && depth; i++) { if (s[i] === "(") depth++; else if (s[i] === ")") depth--; }
    const inner = s.slice(m.index + m[0].length, i - 1);
    if (m[1] === "global") add(specificity(inner));
    else if (m[1] !== "where") add(splitTop(inner).map(specificity).reduce((best, x) => (cmp(x, best) > 0 ? x : best), [0, 0, 0] as [number, number, number]));
    s = `${s.slice(0, m.index)} ${s.slice(i)}`;
  }
  s = s.replace(/\[[^\]]*\]/g, () => { b++; return " "; });
  s = s.replace(/::[\w-]+/g, () => { c++; return " "; });
  s = s.replace(/#[\w-]+/g, () => { a++; return " "; });
  s = s.replace(/\.[\w-]+/g, () => { b++; return " "; });
  s = s.replace(/:[\w-]+(\([^)]*\))?/g, () => { b++; return " "; });
  s.replace(/(^|[\s>+~])([a-z][\w-]*)/gi, () => { c++; return ""; });
  return [a, b, c];
}
const cmp = (x: number[], y: number[]) => (x[0] - y[0]) || (x[1] - y[1]) || (x[2] - y[2]);

type Decl = { prop: string; value: string };
type Rule = { selector: string; decls: Decl[] };
export function parseRules(css: string): Rule[] {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  return [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
    selector: m[1].trim(),
    decls: m[2].split(";").map((part) => { const at = part.indexOf(":"); return at < 0 ? null : { prop: part.slice(0, at).trim(), value: part.slice(at + 1).trim() }; }).filter((d): d is Decl => !!d && !!d.prop),
  })).filter((r) => !r.selector.startsWith("@"));
}
const DARK = /html\[data-app-theme="dark"\]/;
const lastClass = (selector: string) => [...selector.replace(/:(?:global|where|is|not|has)\([^)]*\)/g, " ").matchAll(/\.([A-Za-z_][\w-]*)/g)].map((m) => m[1]).at(-1);

/** :is(a, b) 를 펼친 선택자들 — :global · :not · :has · :where 안은 그대로 둔다 */
export function expandIs(selector: string): string[] {
  const at = selector.search(/(?<!:global\([^)]*):is\(/);
  if (at < 0) return [selector];
  let depth = 1, i = at + 4;
  for (; i < selector.length && depth; i++) { if (selector[i] === "(") depth++; else if (selector[i] === ")") depth--; }
  const inner = selector.slice(at + 4, i - 1), head = selector.slice(0, at), tail = selector.slice(i);
  return splitTop(inner).flatMap((alt) => expandIs(`${head}${alt}${tail}`));
}
/** 선택자의 대상 칸(마지막 조합자 뒤 — 괄호 · [] 안의 빈칸은 건너뛴다)의 조건 낱말: 요소 · .클래스 · [속성] · :가상 · ::가상요소 */
export function subjectTokens(selector: string): string[] {
  let depth = 0, start = 0;
  const s = selector.trim();
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    else if (depth === 0 && /[\s>+~]/.test(ch)) start = i + 1;
  }
  const compound = s.slice(start);
  return [...compound.matchAll(/::?[\w-]+(?:\((?:[^()]|\([^()]*\))*\))?|\.[\w-]+|\[[^\]]*\]|#[\w-]+|^[a-z*][\w-]*/gi)].map((m) => m[0]);
}
/** 덮개(dark)가 그 칸(risky)과 같은 요소에 걸리는가 — 덮개 대상의 조건이 모두 그 칸 대상에 있다(덮개가 더 넓거나 같다) */
export function sameSubject(dark: string, target: string): boolean {
  const want = new Set(subjectTokens(target));
  const have = subjectTokens(dark);
  return have.length > 0 && have.every((token) => want.has(token));
}

/** 한 파일의 어긋남 — '선택자 { 성질: 값 }' 목록 */
export function darkGaps(css: string): string[] {
  const rules = parseRules(css);
  const dark = rules.filter((r) => DARK.test(r.selector));
  const gaps: string[] = [];
  for (const r of rules) {
    if (DARK.test(r.selector) || /data-app-theme/.test(r.selector)) continue;
    const keep = r.decls.find((d) => d.prop === "--keep-light");
    for (const d of r.decls) {
      const kind = kindOf(d.prop);
      if (!kind || !risky(kind, d.value)) continue;
      if (keep) { if (keep.value.replace(/["'\s]/g, "").length < 8) gaps.push(`${r.selector} { --keep-light } 의 까닭이 너무 짧아요`); continue; }
      for (const single of splitTop(r.selector)) {
        const key = lastClass(single);
        const need = specificity(single);
        // 덮개는 같은 요소(대상 칸)에 걸려야 한다 — 상자(.attach)에 건 어두운 글자색은 안의 a · button 의 고정 검정 글자를 덮지 못한다(2026-12-07 점검 A-62 · 63)
        const covered = key !== undefined && dark.some((dr) => splitTop(dr.selector).flatMap(expandIs).some((ds) => new RegExp(`\\.${key}(?![\\w-])`).test(ds) && sameSubject(ds, single) && cmp(specificity(ds), need) >= 0)
          && dr.decls.some((dd) => kindOf(dd.prop) === kind && !risky(kind, dd.value)));
        if (!covered) gaps.push(`${single.replace(/\s+/g, " ")} { ${d.prop}: ${d.value} }`);
      }
    }
  }
  return gaps;
}

rule("검사기 자체 — 위험한 값 · 세기 · 덮개를 바르게 읽는다", () => {
  assert.equal(risky("color", "rgb(2 2 2)"), true); assert.equal(risky("color", "rgb(0 0 0 / .5)"), true); assert.equal(risky("color", "rgb(0 0 0 / .2)"), false, "옅은 그림자 글은 아님");
  assert.equal(risky("color", "var(--app-text)"), false); assert.equal(risky("background", "rgb(254 254 254)"), true); assert.equal(risky("background", "rgb(243 243 243)"), true);
  assert.equal(risky("background", "rgb(2 2 2)"), false); assert.equal(risky("color", "rgb(254 254 254)"), false); assert.equal(risky("background", "rgb(255 255 255 / .1)"), false);
  assert.deepEqual(specificity(".a"), [0, 1, 0]);
  assert.deepEqual(specificity(':global(html[data-app-theme="dark"]) .a'), [0, 2, 1]);
  assert.deepEqual(specificity(".picks.picks button"), [0, 2, 1]);
  assert.deepEqual(specificity(':global(html[data-app-theme="dark"]) :is(.a, .b.c) span'), [0, 3, 2]);
  assert.deepEqual(specificity(":where(.a) .b"), [0, 1, 0]);
  assert.deepEqual(darkGaps(".a { color: black; }"), [".a { color: black }"], "덮개 없음");
  assert.deepEqual(darkGaps('.a { color: black; } :global(html[data-app-theme="dark"]) .a { color: var(--app-text); }'), [], "덮개 있음");
  assert.equal(darkGaps('.a { color: black; } :global(html[data-app-theme="dark"]) .a { background: var(--app-bg); }').length, 1, "다른 성질만 덮으면 안 덮인 것");
  assert.equal(darkGaps('.a { color: black; } :global(html[data-app-theme="dark"]) .a { color: #111; }').length, 1, "덮개도 검정이면 안 덮인 것");
  assert.equal(darkGaps('.p.p .a b { color: black; } :global(html[data-app-theme="dark"]) .a { color: var(--app-text); }').length, 1, "약한 덮개는 진다");
  assert.deepEqual(darkGaps('.k { --keep-light: "어두운 테마에서도 흰 손잡이"; background: white; }'), [], "까닭을 적고 일부러 밝게");
  assert.equal(darkGaps('.k { --keep-light: "x"; background: white; }').length, 1, "까닭이 짧으면 실패");
  // 덮개는 같은 요소에 — 상자에 건 글자색은 안의 단추 고정 글자색을 덮지 못한다(2026-12-07 점검 A-62 · 63: [+] 메뉴 · 길게 누르기 상자 글자가 어두운 바탕에 검정)
  assert.deepEqual(expandIs(':global(html[data-app-theme="dark"]) .stage :is(.menu, .attach button)'), [':global(html[data-app-theme="dark"]) .stage .menu', ':global(html[data-app-theme="dark"]) .stage .attach button']);
  assert.deepEqual(subjectTokens(".attach a:active"), ["a", ":active"]); assert.deepEqual(subjectTokens('.react button[aria-pressed="true"]'), ["button", '[aria-pressed="true"]']);
  assert.deepEqual(subjectTokens(':global(html[data-app-theme="dark"]) .x'), [".x"]);
  assert.equal(darkGaps('.menu button { color: #3a3a3a; } :global(html[data-app-theme="dark"]) .stage .menu { color: var(--app-text); }').length, 1, "상자에만 건 덮개 — 안의 단추는 안 덮였다");
  assert.deepEqual(darkGaps('.menu button { color: #3a3a3a; } :global(html[data-app-theme="dark"]) .stage :is(.menu button, .x) { color: var(--app-text); }'), [], "단추에 건 덮개");
  assert.deepEqual(darkGaps('.menu button:active { background: #f1f1f2; } :global(html[data-app-theme="dark"]) .stage .menu button:active { background: var(--app-raised); }'), [], "누른 모양도 같은 요소");
  assert.equal(darkGaps('.menu button:active { background: #f1f1f2; } :global(html[data-app-theme="dark"]) .menu button:hover { background: var(--app-raised); }').length, 1, "다른 상태(:hover)는 덮지 못한다");
});

rule("손님 화면 CSS — 고정한 검정 글 · 흰 판은 모두 어두운 테마 덮개가 있다", () => {
  const files = scopeFiles();
  assert.ok(files.length > 50, `범위가 너무 작아요(${files.length})`);
  for (const must of ["app/plan/people/people.module.css", "app/plan/people/people-ideas.module.css", "app/plan/files/files.module.css", "app/plan/my/settings-detail.module.css", "components/agent-approval-card.module.css", "components/account-auth-form.module.css", "components/login-dialog.module.css", "app/account/Account.module.css", "components/ai-consent/ai-consent-step.module.css", "components/consent-list.module.css", "app/plan/talk/talk.module.css"]) {
    assert.ok(files.some((file) => relative(ROOT, file) === must), `${must} 가 범위에 없어요`);
  }
  const report = files.map((file) => ({ file: relative(ROOT, file), gaps: darkGaps(readFileSync(file, "utf8")) })).filter((x) => x.gaps.length);
  const total = report.reduce((sum, x) => sum + x.gaps.length, 0);
  if (total) throw new Error(`어두운 테마 덮개가 없는 칸 ${total}개(파일 ${report.length}개)\n${report.map((x) => `${x.file}\n  ${x.gaps.join("\n  ")}`).join("\n")}`);
});

if (failures.length) { console.log(`${failures.length} rule(s) failed`); process.exitCode = 1; }
else console.log("rule-dark-theme-colors: all rules passed");
