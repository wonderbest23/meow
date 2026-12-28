import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";

/*
 * 공개 문서 · 안내 화면 모양(사장님 2026-12-17 남은 화면 맞추기) — 약관 문서 화면과 계좌이체 안내. 값은 우리가 정한 값(lib/look/legal-look.json), 참고 앱 실측이 아니다.
 *   색 · 단추 모서리 · 채운 단추는 2026-12-25 새 모양(lib/look/editorial.json) — L0 이 같은 값인지 본다.
 *   L1 토큰      앱 틀 밖 화면이라 --ui-* 를 화면 범위에서 다시 정한다 — 앱 토큰(components/workspace-theme.module.css)의 밝은 화면 값과 같다
 *   L2 약관 문서 흰 바탕 · 가는 선 · 지금 문서 탭 · 상태 글 · 본문 링크 · 원문 링크는 강조색 · 안내 띠는 옅은 기운
 *   L3 계좌이체  흰 바탕 · 가는 선 카드(그림자 없음) · 계좌 · 안내 띠는 옅은 기운 · 주 단추는 납작한 검정
 *   L4 색        대상 규칙에 고정 색(#hex · rgb · white)과 예전 색 체계가 없다 · 그림자 없음
 *   L5 그대로    어두운 화면 표식은 이 화면들에 붙지 않는다 · 화면은 같은 className 을 쓴다 · 누르는 자리
 */
let failed = 0;
function rule(name: string, body: () => void) { try { body(); console.log(`ok   ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); } }
const text = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const L = JSON.parse(text("lib/look/legal-look.json"));
const E = JSON.parse(text("lib/look/editorial.json"));
const TAP: number = JSON.parse(text("lib/look/frame-v2.json")).tap;
const bare = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");
const plain = (value: string | undefined) => (value ?? "").replace(/\s*!important$/, "");
/** 맨 바깥(@media 밖) 규칙 — 같은 선택자가 여러 번 나오면 뒤가 이긴다 */
function decl(css: string, selector: string): Record<string, string> {
  const top = bare(css).replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  const out: Record<string, string> = {}; let hit = false;
  for (const [, sel, inner] of top.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue; hit = true;
    for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = plain(part.slice(at + 1).trim()); }
  }
  if (!hit) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`);
  return out;
}
const TARGET = /\.platform-legal-|\.manual-payment-|\.manual-bank-account|\.manual-deposit-|\.manual-receipt-status|\.manual-reorder|\.manual-project-start/;
/** 대상 화면 규칙 전부(@media 안 포함) — 토큰을 정하는 범위 규칙은 뺀다 */
function targetRules(css: string): Array<[string, string]> {
  const out: Array<[string, string]> = [];
  for (const [, sel, inner] of bare(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) { const selector = sel.trim().replace(/\s+/g, " "); if (TARGET.test(selector) && selector !== L.scope) out.push([selector, inner]); }
  return out;
}
const globals = text("app/globals.css");

rule("L0 값 표 — 우리가 정한 값이라고 적혀 있다", () => {
  assert.match(L._, /사장님 2026-12-17\(남은 화면 맞추기\)/); assert.match(L._, /참고 앱을 잰 값이 아니다/);
  assert.equal(L.fill, E.button.fill); assert.equal(L.onFill, E.button.onFill); assert.equal(L.buttonRadius, E.button.radius); assert.equal(L.hair, E.row.line);
});

rule("L1 토큰 — 화면 범위에서 다시 정하고 앱 토큰의 밝은 화면 값과 같다", () => {
  const scope = decl(globals, L.scope), app = decl(text("components/workspace-theme.module.css"), ".tokens, .theme");
  for (const token of L.tokens) { assert.ok(app[token], `앱 토큰 ${token}`); assert.equal(scope[token], app[token], `${token} 는 앱 토큰과 같은 값`); if (E.tokens[token]) assert.equal(scope[token], E.tokens[token], `${token} 는 새 모양 표와 같은 값`); }
  assert.equal(scope["--legal-accent"], L.accentValue); assert.equal(scope["--legal-tint"], L.tintValue); assert.equal(scope["--legal-muted"], L.mutedValue);
  for (const [selector, inner] of targetRules(globals)) for (const [, name] of inner.matchAll(/var\((--(?:ui|legal)-[a-z-]+)/g)) assert.ok(name in scope, `${selector}: ${name} 는 화면 범위에서 정한 토큰이 아니다`);
});

rule("L2 약관 문서 — 흰 바탕 · 가는 선 · 강조색 하나 · 준비 상태를 손님에게 보이지 않는다", () => {
  assert.equal(decl(globals, ".platform-legal-page").background, L.page);
  const head = decl(globals, ".platform-legal-header");
  assert.equal(head["border-bottom"], L.hair); assert.equal(head.background, L.page); assert.equal(head.height, "var(--topbar-h)", "머리줄 높이는 그대로");
  assert.equal(decl(globals, ".platform-legal-header > a:last-child").color, L.muted);
  assert.equal(decl(globals, ".platform-legal-layout > aside nav")["border-top"], L.hair);
  assert.equal(decl(globals, ".platform-legal-layout > aside a")["border-bottom"], L.hair);
  const active = decl(globals, ".platform-legal-layout > aside a.active");
  assert.equal(active["border-left"], L.legal.activeBar); assert.equal(active.background, L.tint); assert.equal(active.color, L.accent); assert.equal(active["font-weight"], L.weight);
  assert.match(bare(globals), new RegExp(`\\.platform-legal-layout > aside a\\.active \\{ border-left-width: 1px; border-color: ${L.legal.activePillLine.replace(/[()]/g, "\\$&")}; \\}`), "휴대폰 탭 줄의 지금 문서");
  const doc = decl(globals, ".platform-legal-document");
  assert.equal(doc.border, L.hair); assert.equal(doc["border-radius"], L.radius); assert.equal(doc.background, L.page);
  const top = decl(globals, ".platform-legal-document > header");
  assert.equal(top.background, L.page); assert.equal(top["border-bottom"], L.hair);
  // 휴대폰은 짧은 이름의 글자 탭 한 줄 — 상자 다섯이 세 줄로 쌓이지 않는다(2026-12-29)
  const tab = bare(globals).match(/\.platform-legal-layout > aside a \{ min-height: (\d+)px; padding: 0; border: 0; border-radius: 0; font-size: \.875rem; \}/);
  assert.ok(tab && Number(tab[1]) >= TAP, "이름만 있는 탭 · 누르는 높이");
  assert.match(bare(globals), /\.platform-legal-layout > aside a\.active \{ border: 0; border-bottom: \d+px solid var\(--legal-accent\); background: none; \}/);
  assert.equal(decl(globals, ".platform-legal-document > section")["border-bottom"], L.hair);
  assert.equal(decl(globals, ".platform-legal-document > section a").color, L.accent);
  assert.equal(decl(globals, ".platform-legal-document > footer").background, L.page);
  const source = decl(globals, ".platform-legal-document > footer a");
  assert.equal(source.border, L.hair); assert.equal(source.color, L.accent); assert.equal(source["font-weight"], L.weight); assert.equal(source.background, L.page);
});

rule("L3 계좌이체 안내 — 흰 바탕 · 가는 선 카드 · 옅은 기운 · 납작한 검정 단추", () => {
  const page = decl(globals, ".manual-payment-page");
  assert.equal(page.background, L.page); assert.equal(page.color, L.ink);
  assert.equal(decl(globals, ".manual-payment-page > header > span svg").color, L.accent);
  const card = decl(globals, ".manual-payment-card");
  assert.equal(card.border, L.hair); assert.equal(card["border-radius"], L.radius); assert.equal(card.background, L.page); assert.equal(card["box-shadow"], "none");
  const state = decl(globals, ".manual-payment-state");
  assert.equal(state.background, L.page); assert.equal(state["border-bottom"], L.hair);
  const badge = decl(globals, ".manual-payment-state > svg");
  assert.equal(badge.background, L.tint); assert.equal(badge.color, L.accent);
  const bank = decl(globals, ".manual-bank-account");
  assert.equal(bank.background, L.tint); assert.equal(bank.border, "0"); assert.equal(bank["border-radius"], L.radius);
  assert.equal(decl(globals, ".manual-bank-account > div > svg").color, L.accent); assert.equal(decl(globals, ".manual-bank-account strong").color, L.ink);
  const copy = decl(globals, ".manual-bank-account button");
  assert.equal(copy.border, L.hair); assert.equal(copy.color, L.accent); assert.equal(copy["font-weight"], L.weight); assert.equal(copy["border-radius"], L.buttonRadius); assert.equal(copy.background, L.page);
  assert.equal(decl(globals, ".manual-payment-card > dl > div")["border-bottom"], L.hair);
  // 주 단추 — 납작한 검정 · 작은 모서리 · 굵기
  for (const selector of [".manual-deposit-report, .manual-project-start", ".manual-project-start", ".manual-reorder"]) {
    const main = decl(globals, selector);
    assert.equal(main.background, L.fill, selector); assert.equal(main.color, L.onFill, selector); assert.equal(main["border-radius"], L.buttonRadius, selector); assert.equal(main["font-weight"], L.weight, selector);
    assert.ok(!("box-shadow" in main) || main["box-shadow"] === "none", `${selector}: 그림자 없음`);
  }
  for (const selector of [".manual-deposit-report, .manual-project-start", ".manual-reorder", ".manual-payment-page.error a"]) assert.ok(parseFloat(decl(globals, selector)["min-height"]) >= L.tap, `${selector}: 누르는 자리`);
  const waiting = decl(globals, ".manual-deposit-waiting");
  assert.equal(waiting.background, L.tint); assert.equal(waiting.border, "0"); assert.equal(waiting["border-radius"], L.radius);
  assert.equal(decl(globals, ".manual-deposit-waiting > svg").color, L.accent);
  assert.equal(decl(globals, ".manual-receipt-status")["border-top"], L.hair); assert.equal(decl(globals, ".manual-receipt-status > svg").color, L.accent);
  assert.equal(decl(globals, ".manual-payment-message").background, L.tint);
  const foot = decl(globals, ".manual-payment-card > footer");
  assert.equal(foot.background, L.page); assert.equal(foot["border-top"], L.hair);
  assert.equal(decl(globals, ".manual-payment-card > footer a").color, L.accent);
  const door = decl(globals, ".manual-payment-page.error a");
  assert.equal(door.border, L.hair); assert.equal(door.color, L.accent); assert.equal(door["border-radius"], L.buttonRadius); assert.equal(door["font-weight"], L.weight); assert.equal(door.background, L.page);
  assert.equal(decl(globals, ".manual-payment-page.loading > svg, .manual-payment-page.error > svg").color, L.accent);
});

rule("L4 색 — 대상 규칙에 고정 색 · 예전 색 체계 · 그림자가 없다", () => {
  const rules = targetRules(globals);
  assert.ok(rules.length > L.tap, `대상 규칙을 찾지 못했다(${rules.length})`);
  for (const [selector, inner] of rules) {
    assert.ok(!/#[0-9a-f]{3,8}\b|rgba?\(|\bwhite\b(?!-)/i.test(inner), `${selector}: 고정 색 대신 토큰`);
    for (const old of L.old.colors) assert.ok(!inner.toLowerCase().includes(old), `${selector}: 예전 색 ${old}`);
    const shadow = inner.match(/box-shadow:\s*([^;]+)/)?.[1].trim();
    assert.ok(!shadow || plain(shadow) === "none", `${selector}: 그림자 없음`);
  }
});

rule("L5 그대로 — 어두운 화면 표식은 붙지 않는다 · 화면은 같은 className · 로고와 돌아가기", () => {
  // 테마 표식(html[data-app-theme])은 /plan · /account 레이아웃만 붙였다 뗀다 — 이 화면들은 늘 밝은 화면
  const users: string[] = [];
  const walk = (dir: string) => { for (const name of readdirSync(new URL(`../${dir}`, import.meta.url))) { const path = `${dir}/${name}`; if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path); else if (/\.tsx$/.test(name) && /<AppThemeSync \/>/.test(text(path))) users.push(path); } };
  walk("app");
  assert.ok(users.length > 0, "테마 표식을 붙이는 레이아웃"); for (const path of users) assert.match(path, /^app\/(plan|account)\//, `${path}: 공개 문서 · 결제 안내 쪽에서 테마 표식을 붙이지 않는다`);
  for (const [selector] of targetRules(globals)) assert.ok(!/data-app-theme/.test(selector), `${selector}: 붙지 않는 표식에 기대는 규칙`);
  const legal = text("components/platform-legal-page.tsx");
  for (const name of ["platform-legal-page", "platform-legal-header", "platform-legal-layout", "platform-legal-document"]) assert.ok(legal.includes(`className="${name}"`), name);
  assert.match(legal, /<LegalBackLink \/>/); assert.match(legal, /tab\.id === type \? "active" : ""/);
  const deletion = text("app/account-deletion/page.tsx");
  for (const name of ["platform-legal-page", "platform-legal-header", "platform-legal-layout", "platform-legal-document"]) assert.ok(deletion.includes(`className="${name}"`), `계정 삭제 안내: ${name}`);
  const transfer = text("app/payment/transfer/page.tsx");
  for (const name of ["manual-payment-page", "manual-bank-account", "manual-deposit-report", "manual-deposit-waiting", "manual-project-start", "manual-receipt-status", "manual-payment-message", "manual-reorder", "manual-payment-actions"]) assert.ok(transfer.includes(name), `계좌이체 안내: ${name}`);
  assert.equal(decl(globals, ".platform-legal-document h1")["font-size"], decl(globals, ".platform-legal-document h1")["font-size"].replace(/px$/, "rem"), "큰 제목은 rem 그대로");
});

if (failed) { console.log(`\nrule-legal-look: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-legal-look: ok");
