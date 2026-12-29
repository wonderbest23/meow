import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { agentTaskHref } from "../lib/agent/links";
import { fileItems, opensInSheet, siteMedia, type FilePlan } from "../lib/files/items";
import { STUDIO_TABS } from "../lib/plan-builder/studio";
import { SELLABLE_PRODUCTS } from "../lib/payments/plan-orders";
import { TALK_FRAME_EXTRA_PATHS, TALK_FRAME_PATHS } from "../lib/talk/entry";
import { leavesResultSheet, RESULT_SHEET } from "../lib/talk/result-sheet";
import { talkLinkAction } from "../lib/talk/talk-links";
import { resultCard } from "../lib/talk/tools";

/*
 * 규칙: 모음함의 결과를 누르면 그 결과가 열린다 — 대화로 넘어가 손님 말을 대신 보내지 않는다.
 * 2026-12-29 운영 iOS 앱 — 모음함 '○○ 홈페이지' 줄을 누르니 홈페이지는 안 열리고 대화에 "홈페이지 만들어 줘"가 보내졌다(말 한 번 = 비용).
 *   까닭: 줄이 옛 화면 주소(/plan/homepage · /plan/document)로 가는 링크였고, 대화 틀(TalkFrame)은 그 링크를 모두 대화의 일로 바꾼다(lib/talk/talk-links.ts).
 * 칸(실제 AI · 네트워크 0):
 *   1) 모든 결과 — 대화 틀이 대화의 일로 바꾸는 주소면 시트로 여는 것(opensInSheet), 아니면 링크. 판단은 그 표 하나
 *   2) Files.tsx — 결과는 모두 ResultLink 로만 그린다(결과 주소를 바로 쓰는 링크가 없다) · 시트는 대화와 같은 부품
 *   3) TalkResultSheet — 대화 · 모음함이 같은 부품을 쓰고, 판 안에 그 주소를 그대로 연다
 *   4) 시트 안에는 결과만 — 결제 · 대화 틀의 화면 · 작업실 대화는 시트를 연 창에서(lib/talk/result-sheet.ts). 모음함 · 대화 카드가 여는 주소는 모두 시트에 남는다
 * 실제로 눌러 보는 화면 규칙: scripts/ui-rules.d/files-open-result.mjs
 */
let failed = 0;
const test = (name: string, run: () => void) => { try { run(); console.log(`  ok  ${name}`); } catch (error) { failed++; console.log(`  FAIL ${name}\n${String(error)}`); } };
const code = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

const plan: FilePlan = { id: "p1", title: "동네 꽃집", updatedAt: "2026-12-29T00:00:00+09:00", sections: { s1: { markdown: "본문" } } };
const results = [...fileItems([plan], { p1: "draft" }), ...siteMedia("p1", plan.title, { versions: [{ config: { heroImageUrl: "https://example.com/a.jpg" } }] }, () => false)];

test("1) 대화의 일로 바뀌는 주소는 시트로 연다", () => {
  assert.deepEqual(new Set(results.map((item) => ("kind" in item ? item.kind : "media"))), new Set(["plan", "homepage", "prep", "media"]), "모든 결과 종류를 본다");
  for (const item of results) assert.equal(opensInSheet(item.href), talkLinkAction(item.href) !== null, item.href);
  for (const kind of ["plan", "homepage"]) assert.ok(opensInSheet(fileItems([plan], { p1: "draft" }).find((item) => item.kind === kind)?.href ?? ""), `${kind} 는 시트로`);
  assert.ok(!opensInSheet("/plan/talk?planId=p1") && !opensInSheet("/plan/miniapp/a1"), "제 화면이 있는 주소는 링크 그대로");
});

test("2) Files.tsx — 결과는 ResultLink 로만", () => {
  const src = code("app/plan/files/Files.tsx");
  const part = src.match(/function ResultLink\([\s\S]*?\n\}/)?.[0] ?? "";
  assert.match(part, /opensInSheet\(href\) \? <button type="button"[^>]*onClick=\{\(\) => onOpen\(\{ title, href \}\)\}/, "대화의 일로 바뀌는 주소는 단추(링크가 아니라 틀이 가로채지 않는다)");
  assert.match(part, /: <Link href=\{href\}/, "그 밖은 링크");
  assert.equal((src.match(/<ResultLink key=\{item\.key\} title=\{item\.name\} href=\{item\.href\} onOpen=\{setResult\}/g) ?? []).length, 2, "파일 줄 · 홈페이지 사진");
  // 결과 주소를 바로 쓰는 링크는 결과물(artifact — 제 화면 · 파일) 줄뿐이다: 줄 모양(own)을 펼치는 것
  for (const line of src.split("\n").filter((text) => /<(Link|a)\b[^>]*href=\{item\.href\}/.test(text))) assert.match(line, /\{\.\.\.own\}/, `결과를 ResultLink 없이 그린다: ${line.trim().slice(0, 120)}`);
  assert.match(src, /\{result && <ScreenCover className=\{styles\.resultCover\}><TalkResultSheet title=\{result\.title\} href=\{result\.href\} onClose=\{\(\) => setResult\(null\)\} \/><\/ScreenCover>\}/, "대화와 같은 시트 · 머리줄과 아래 탭까지 덮는다");
  const top = (css: string) => css.match(/--talk-top: ([^;]+);/)?.[1];
  assert.ok(top(code("app/plan/files/files.module.css")), "덮는 자리의 시트 위끝");
  assert.equal(top(code("app/plan/files/files.module.css")), top(code("app/plan/talk/frame.module.css")), "시트 위끝이 대화와 같다");
  assert.match(src, /useBackLayer\(result !== null, \(\) => setResult\(null\)\)/, "안드로이드 뒤로 단추로 닫힌다");
});

test("3) 대화 · 모음함이 같은 시트 부품", () => {
  const talk = code("app/plan/talk/Talk.tsx"), sheet = code("app/plan/talk/TalkResultSheet.tsx");
  assert.match(talk, /\{sheet && <TalkResultSheet title=\{sheet\.title\} href=\{sheet\.href\}/);
  assert.ok(!/<iframe/.test(talk) && !/<iframe/.test(code("app/plan/files/Files.tsx")), "시트를 따로 그리지 않는다");
  assert.match(sheet, /<iframe src=\{href\} title=\{title\} \/>/);
  assert.match(code("app/plan/studio/Studio.tsx"), /\{!chatOutside && <button type="button" className=\{styles\.round44\} aria-label=\{`대화로 돌아가기/, "닫는 길은 시트의 ✕ 하나 — 시트 안에서 옛 작업실 대화로 가는 단추를 두지 않는다");
  assert.match(code("app/plan/studio/Studio.tsx"), /const chatOutside = useGoesOutsideSheet\(\(\) => studioHref\(planId, "chat"\)\);/, "단추를 숨기는 조건은 시트를 떠나는 조건과 같은 하나 — 대화 칸이 결과인 시트('사업 방향')에는 돌아가는 단추가 있다");
  assert.match(sheet, /role="dialog"[^>]*tabIndex=\{-1\}/, "화면 낭독 · 키보드 — 열린 창이라고 말하고 초점을 받는다");
  assert.match(sheet, /addEventListener\("pagehide", leave\)/, "연 창이 떠나면 닫아 둔다");
  // 시트는 대화 화면 밖에서도 열린다 — 어두운 색이 대화 칸(.stage) 안에서만 걸리면 모음함에서 진회색 바탕에 검은 제목이 된다
  const own = [...new Set([...sheet.matchAll(/styles\.(\w+)/g)].map(([, name]) => name))].join("|");
  const dark = code("app/plan/talk/talk.module.css").split("}").map((rule) => rule.split("{")[0].trim()).filter((one) => one.startsWith(':global(html[data-app-theme="dark"])') && new RegExp(`\\.(${own})\\b`).test(one));
  assert.ok(dark.length >= 2, "제목 · ✕ · 손잡이의 어두운 색");
  for (const one of dark) assert.match(one, new RegExp(`^:global\\(html\\[data-app-theme="dark"\\]\\) (:is\\(|\\.(${own})\\b)`), "시트의 어두운 색에 바깥 칸 조건을 붙이지 않는다");
});

test("4) 시트 안에는 결과만", () => {
  const cards = (["plan", "direction", "tasks", "homepage"] as const).map((what) => resultCard(what, "p1", "", "c1")).flatMap((card) => (card.kind === "result" ? [card.href] : []));
  assert.equal(cards.length, 4, "대화의 결과 카드 — 모음함(files)만 시트가 아니라 그 탭으로 가는 링크다");
  assert.match(code("app/plan/talk/TalkCards.tsx"), /what === "files" \? \{ href \} : \{ onClick: \(\) => onOpen\(\{ title, href \}\) \}/);
  const opens = [...results.map((item) => item.href).filter(opensInSheet), ...cards, agentTaskHref("t1", "p1")];
  // 누른 결과는 열린 그 자리에 남는다 — 시트가 뜨자마자 시트를 연 화면이 딴 데로 넘어가지 않는다
  for (const href of opens) assert.ok(!leavesResultSheet(href, href), `${href} 는 시트에 남는다`);
  for (const opened of opens) {
    for (const product of SELLABLE_PRODUCTS) assert.ok(leavesResultSheet(`/plan/pay?product=${product}`, opened), `${product} 결제는 시트를 연 창에서`);
    assert.ok(leavesResultSheet("/plan/pay/result", opened));
    for (const path of [...TALK_FRAME_PATHS, ...TALK_FRAME_EXTRA_PATHS]) assert.ok(leavesResultSheet(path, opened), `${path} 는 시트를 연 창에서`);
    for (const tab of STUDIO_TABS.filter((one) => one !== "chat")) assert.ok(!leavesResultSheet(`/plan/studio?planId=p1&tab=${tab}`, opened), `작업실 ${tab} 칸은 시트에 남는다(계획서 · 홈페이지 주소는 서버가 작업실로 보낸다)`);
  }
  // 대화 칸을 결과로 연 시트('사업 방향')는 안에서 계획서로 갔다가 대화 칸으로 돌아올 수 있다
  assert.ok(!leavesResultSheet("/plan/studio?planId=p1&tab=chat", cards[1]!), "'사업 방향' 시트의 대화 칸");
  for (const opened of ["/plan/document?planId=p1", "/plan/homepage?planId=p1"]) for (const query of ["&tab=chat", "&tab=chat&start=1", ""]) assert.ok(leavesResultSheet(`/plan/studio?planId=p1${query}`, opened), `작업실 대화 칸(${query || "칸 이름 없음"})은 시트를 연 창에서`);
  const studio = code("app/plan/studio/Studio.tsx");
  assert.equal((studio.match(/if \((?:next && )?openOutsideSheet\(/g) ?? []).length, 3, "작업실이 칸을 바꾸는 세 자리(주소가 바뀜 · selectTab · showTab) 모두");
  assert.equal((studio.match(/\bsetTab\(/g) ?? []).length, 3, "칸을 바꾸는 자리는 셋(주소가 바뀜 · selectTab · showTab) — 늘리면 시트 안 대화 칸도 막았는지 본다");
  assert.ok(code("app/plan/talk/TalkResultSheet.tsx").includes(RESULT_SHEET.slice(1, -1)), "시트 표식");
  assert.match(code("app/plan/layout.tsx"), /<ResultSheetGate><PlanShell>\{children\}<\/PlanShell><\/ResultSheetGate>/, "작업 화면 모두를 한 곳에서 지킨다");
});

if (failed) { console.log(`\nrule-files-open-result: ${failed}개 실패`); process.exit(1); }
console.log("\nrule-files-open-result: 모음함 결과 열기 규칙 통과");
