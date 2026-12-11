import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Module from "node:module";
import type { ApprovalChoice } from "../components/agent-approval-card";
import { pressTier } from "../lib/agent/run/guard";
import { mv } from "../lib/measured/index.mjs";
import { ANSWERED_CELLS, CANCEL_VARS, cellLook } from "./answered-card-cells.mjs";

/*
 * 규칙: 답한 승인 카드의 단추 모양은 (단추 역할 × 고름) 네 칸 모두가 실측 표(lib/measured/registry.json)에 있고, 화면이 네 칸 모두 그 값과 같다.
 *   — 한쪽 답(거절)만 재서 '고른 쪽 · 안 고른 쪽'으로 칠하면 다른 쪽 답(승인)이 실측과 달라진다(#674 가 고치려던 것).
 * 그리고 이 조각의 울타리: 화면 모양을 맞추는 일은 누가 버튼을 누르는지를 바꾸지 않는다 —
 *   승인해도 결제 · 송금 · 탈퇴는 엔진이 누르지 않고 화면을 넘긴다(lib/agent/run/guard.ts pressTier — 최종 제출은 사장님 결정 D4 로 승인한 값 그대로일 때 엔진이, scripts/approval-values-hold.test.ts). #674 는 이 둘을 한 PR 에 섞어 대조에서 여섯 번 떨어졌다.
 * 진짜 브라우저에서 계산된 색은 화면 규칙 ⑪ · ⑰(scripts/ui-rules.mjs)이 같은 표(scripts/answered-card-cells.mjs)로 본다.
 */
// 시험에서는 CSS 모듈을 '이름 그대로' 돌려준다(styles.yes → "yes") — 카드가 단추에 어떤 역할 이름을 붙이는지 보려고
(Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, key) => String(key) }) }; };
const { AgentApprovalCard } = Module.createRequire(import.meta.url)("../components/agent-approval-card") as typeof import("../components/agent-approval-card");

let failed = 0;
function rule(name: string, body: () => void) {
  try { body(); console.log(`PASS ${name}`); } catch (error) { failed++; console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message : String(error)}`); }
}

type Cell = (typeof ANSWERED_CELLS)[number];
type Decl = { background?: string; color?: string };
// [취소] 글자색은 표 변수(사장님 2026-12-12 결정 D2 — lib/look/ours.json approvalCancel)라 그 값으로 풀어 견준다
const hexRgb = (value: string) => { const name = /^var\((--approval-cancel[\w-]*)\)$/.exec(value.trim())?.[1]; const hex = (name ? (CANCEL_VARS as Record<string, string>)[name] ?? value : value).trim().toLowerCase(); assert.match(hex, /^#[0-9a-f]{6}$/, `색은 #RRGGBB 로 적는다: ${value}`); const n = parseInt(hex.slice(1), 16); return `rgb(${n >> 16},${(n >> 8) & 255},${n & 255})`; };

/** 승인 카드 CSS 의 단추 규칙을 읽어, 답한 뒤(못 누름) 그 칸의 단추에 적용되는 바탕 · 글자색을 낸다(무게가 같으면 뒤에 온 규칙) */
function styleOf(css: string, cell: Cell): Decl {
  const rules = [...css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(([, selectors, body]) => selectors.split(",").map((selector) => ({ selector: selector.trim(), body })));
  const applied: { weight: number; decl: Decl }[] = [];
  for (const { selector, body } of rules) {
    const last = selector.split(/\s+/).pop() ?? "";
    if (!/^\.card \.buttons /.test(selector) || /::|:active|:focus|:hover/.test(last)) continue;
    const subject = last.match(/^(button|\.yes|\.no)/)?.[1];
    if (!subject || (subject !== "button" && subject !== `.${cell.role}`)) continue;
    const rest = last.slice(subject.length).replace(":disabled", "");
    const wantsChosen = rest.includes(":not([data-chosen])") ? false : rest.includes("[data-chosen]") ? true : null;
    assert.ok(!rest.replace(":not([data-chosen])", "").replace("[data-chosen]", ""), `읽지 못하는 단추 선택자예요: ${selector}`);
    if (wantsChosen !== null && wantsChosen !== cell.chosen) continue;
    const pick = (name: string) => body.match(new RegExp(`(?:^|;)\\s*${name}:\\s*([^;!]+)`))?.[1]?.trim();
    const weight = (selector.match(/\.[\w-]+|\[[^\]]+\]|:disabled/g) ?? []).length * 10 + (subject === "button" ? 1 : 0);
    applied.push({ weight, decl: { background: pick("background"), color: pick("color") } });
  }
  const out: Decl = {};
  for (const { decl } of applied.map((item, index) => ({ ...item, index })).sort((a, b) => a.weight - b.weight || a.index - b.index)) { if (decl.background) out.background = decl.background; if (decl.color) out.color = decl.color; }
  return out;
}
const mismatches = (css: string) => ANSWERED_CELLS.flatMap((cell) => {
  const got = styleOf(css, cell), want = cellLook(cell);
  const bg = got.background ? hexRgb(got.background) : "", color = got.color ? hexRgb(got.color) : "";
  return bg === want.bg && color === want.color ? [] : [`${cell.name}: 화면 ${bg} · ${color} ≠ 실측 표 ${cell.bgId} ${want.bg} · ${cell.colorId} ${want.color}`];
});

const CSS = readFileSync(new URL("../components/agent-approval-card.module.css", import.meta.url), "utf8");
const VIEW = { title: "예약 문의", site: "shop.example/form", pairs: [{ name: "예약자", value: "테스트 손님" }], verb: "제출", question: "제출할까요?" };

rule("1) 네 칸(실행 · [취소] × 고름 · 안 고름)이 빠짐없이 표에 있고, 칸마다 실측 표 줄이 있다", () => {
  assert.deepEqual(ANSWERED_CELLS.map((cell) => `${cell.role}:${cell.chosen}`).sort(), ["no:false", "no:true", "yes:false", "yes:true"]);
  for (const cell of ANSWERED_CELLS) assert.match(cellLook(cell).bg + cellLook(cell).color, /^rgb\(\d+,\d+,\d+\)rgb\(\d+,\d+,\d+\)$/, cell.name);
});

rule("2) 승인 카드 CSS 가 네 칸 모두 실측 표 값과 같다", () => {
  assert.deepEqual(mismatches(CSS), []);
});

rule("3) 이 시험이 눈을 뜨고 있다 — '고른 쪽 · 안 고른 쪽'으로 칠하던 예전 규칙을 넣으면 빨강", () => {
  const start = CSS.indexOf(".card .buttons .yes:disabled"), end = CSS.indexOf(".why");
  assert.ok(start > 0 && end > start, "답한 뒤 단추 규칙 자리를 찾는다");
  // 예전 규칙(main 의 CSS): 역할을 보지 않고 안 고른 쪽 = answeredOther, 고른 쪽 = answeredChosen 바탕 — 값은 실측 표에서 읽어 만든다
  const hex = (id: string) => String(mv(id)).toLowerCase();
  const old = `.card .buttons button:disabled:not([data-chosen]) { background: ${hex("doc09/5-1/answeredOther.background")}; color: ${hex("doc09/5-1/answeredOther.color")}; }\n.card .buttons button[data-chosen] { background: ${hex("doc09/5-1/answeredChosen.background")}; }\n.card .buttons .no[data-chosen] { color: ${hex("doc09/5-1/answeredChosen.color")}; }\n.card .buttons .yes[data-chosen] { color: ${hex("doc09/5-1/runButton.background")}; }\n`;
  const bad = mismatches(CSS.slice(0, start) + old + CSS.slice(end));
  assert.ok(bad.some((line) => line.startsWith("고른 실행")) && bad.some((line) => line.startsWith("안 고른 [취소]")), `예전 규칙이면 승인한 카드의 두 칸이 틀려야 한다 — ${JSON.stringify(bad)}`);
  const oneCell = CSS.replace(`.card .buttons .no[data-chosen] { background: ${hex("doc09/5-1/answeredChosen.background")};`, `.card .buttons .no[data-chosen] { background: ${hex("doc10/12-25/unchosenButton.background")};`);
  assert.notEqual(oneCell, CSS, "고른 [취소] 규칙 자리를 찾는다");
  assert.deepEqual(mismatches(oneCell).map((line) => line.split(":")[0]), ["고른 [취소]"], "한 칸만 바꿔도 그 칸을 잡는다");
});

rule("4) 카드가 그 네 칸을 그린다 — 두 답 모두에서 두 단추 못 누름 · 고른 쪽에만 ✓ 와 data-chosen", () => {
  for (const choice of ["decline", "approve"] as ApprovalChoice[]) {
    const html = renderToStaticMarkup(createElement(AgentApprovalCard, { view: VIEW, chosen: choice }));
    const buttons = [...html.matchAll(/<button[^>]*data-agent-answer="(decline|approve)"[^>]*>([\s\S]*?)<\/button>/g)].map(([tag, answer, inner]) => ({ answer, tag: tag.slice(0, tag.indexOf(">") + 1), inner }));
    assert.deepEqual(buttons.map((button) => button.answer), ["decline", "approve"], `${choice}: 단추는 [취소] · 실행 차례`);
    for (const button of buttons) {
      const chosen = button.answer === choice;
      assert.ok(/\sdisabled=""/.test(button.tag), `${choice}: ${button.answer} 단추는 못 누른다`);
      assert.equal(/data-chosen=""/.test(button.tag), chosen, `${choice}: ${button.answer} 단추의 data-chosen`);
      assert.equal(button.inner.includes("✓"), chosen, `${choice}: ${button.answer} 단추의 ✓`);
      assert.match(button.tag, new RegExp(`class="[^"]*\\b${button.answer === "approve" ? "yes" : "no"}\\b`), `${choice}: ${button.answer} 단추의 역할 이름`);
    }
    assert.match(html, /data-answered=""/, `${choice}: 답한 카드 표시`);
  }
});

rule("5) 울타리 — 승인해도 결제 · 송금 · 탈퇴 버튼은 엔진이 누르지 않고 화면을 넘긴다(모양 조각은 누르는 쪽을 바꾸지 않는다)", () => {
  const button = (label: string) => ({ ref: 1, tag: "button", role: "button", label, x: 10, y: 10, w: 80, h: 40 }) as unknown as Parameters<typeof pressTier>[0];
  assert.equal(pressTier(button("결제하기"), "submit", "https://shop.example/pay"), "hand", "결제");
  assert.equal(pressTier(button("송금하기"), "submit", "https://shop.example/pay"), "hand", "송금");
  assert.equal(pressTier(button("회원 탈퇴"), "submit", "https://shop.example/my"), "hand", "탈퇴");
  assert.equal(pressTier(button("제출하기"), "submit", "https://www.gov.kr/form"), "hand", "정부 사이트는 최종 제출도 손님이");
  assert.equal(pressTier(button("문의 보내기"), "submit", "https://shop.example/form"), "press", "대조군 — 그 밖의 승인한 버튼은 예전처럼 엔진이 누른다");
});

if (failed) process.exitCode = 1;
