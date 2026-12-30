import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiConsentAgreePress, type AiConsentAgreePress } from "../lib/consent/ai-consent-step";

/*
 * 규칙: 눌렀는데 아무 일도 안 하는 단추는 없다 — 단추가 그 일을 하거나, 안 되는 까닭 한 줄이 눌린 자리 가까이 보인다(누를 때마다).
 * 2026-12-07 운영 iOS 시뮬레이터: AI 국외 이전 동의 단계에서 칸을 체크하지 않고 [동의하고 시작]을 누르면 반응이 없어 보였다.
 *   (안내는 긴 요약 아래 · 단추 위에 작은 글로만 떴고, 다시 눌러도 같은 글이라 아무 변화가 없었다)
 * 2026-12-30 사장님: 체크 칸을 없앴다 — 누르면 바로 동의다. 멈추는 칸이 없으니 안내 한 줄도 없다(칸이 다시 생기지 않게는 rule-consent-one-tap).
 * 칸: 안내 받음 2 × 저장 중 2 = 4 칸 → 결과마다 보이는 것이 있다
 *   + 체크 줄이 있는 화면(가입 양식 · 결제)의 동그라미 자체(왼쪽 원)를 눌러도 체크된다 — 원은 체크 칸과 같은 <label> 안
 *   + 동의 시트(AiConsentHost)의 [동의하고 시작]은 칸 없이 바로 동의 — 저장 중에만 잠긴다(글이 '저장하는 중')
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

/** 결과마다 손님에게 보이는 것 — 비어 있으면 '아무 일도 안 하는 단추' */
const VISIBLE: Record<AiConsentAgreePress, string> = {
  loading: "단추를 그리지 않는다(안내를 불러오는 중 글)",
  saving: "단추 글 '저장하고 있어요'",
  save: "동의 기록 → 가려던 곳으로",
};

async function main() {
  const step = read("components/ai-consent/AiConsentStep.tsx"), ask = read("components/ai-consent/AiConsentAsk.tsx");

  await rule("4 칸 — 어떤 때 눌러도 보이는 것이 있다", () => {
    for (const ready of [false, true]) for (const busy of [false, true]) {
      const press = aiConsentAgreePress({ ready, busy });
      assert.ok(VISIBLE[press], `안내 ${ready} · 저장 중 ${busy}: 보이는 것 없음`);
      assert.equal(press, !ready ? "loading" : busy ? "saving" : "save", "누를 수 있는 때는 바로 동의");
    }
    assert.match(ask, /tr\(saving \? "aiStep\.saving" : "aiStep\.agree"\)/, "저장 중이면 단추 글이 바뀐다(saving 칸)");
    assert.match(step, /if \(aiConsentAgreePress\(\{ ready: Boolean\(status\), busy \}\) !== "save" \|\| !status\) return;/, "단추는 aiConsentAgreePress 표로 정한다");
    assert.match(step, /setProblem\(body\?\.error\?\.message \?\? SAVE_FAILED\)/, "저장하지 못하면 까닭 한 줄");
    assert.match(step, /\{!notice \? <p /, "안내를 못 받았으면 단추 대신 불러오는 중 글(loading 칸)");
  });

  await rule("동그라미를 눌러도 체크된다 — 원은 체크 칸과 같은 <label> 안", () => {
    const list = read("components/consent-list.tsx");
    const rows = list.match(/<label className=\{[^>]*styles\.row[^>]*>\s*<input type="checkbox"[^\n]*\/>\s*<span className=\{styles\.check\}/g) ?? [];
    assert.equal(rows.length, 2, "전체동의 줄 · 항목 줄 모두 원이 label 안에서 체크 칸 바로 뒤");
    const css = read("components/consent-list.module.css");
    assert.doesNotMatch(css, /\.check \{[^}]*pointer-events:\s*none/, "원이 누름을 막지 않는다");
    assert.match(css, /\.row \{[^}]*cursor: pointer/, "줄 전체가 누르는 자리");
  });

  await rule("동의 시트의 [동의하고 시작]은 바로 동의 — 저장 중에만 잠기고 글이 바뀐다", () => {
    const host = read("components/ai-consent/AiConsentHost.tsx");
    assert.match(host, /<AiConsentButtons place="sheet" saving=\{view\.saving\} onAgree=\{\(\) => void agree\(\)\} onDecline=\{decline\} \/>/, "시트도 같은 단추 부품");
    assert.equal((ask.match(/disabled=\{saving\}/g) ?? []).length, 2, "저장 중에만 둘 다 잠긴다");
    assert.match(host, /const agree = async \(\) => \{\s*if \(!view \|\| view\.saving\) return;\s*setView\(\{ \.\.\.view, saving: true/, "시트에는 칸이 없다 — 누르면 저장");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n아무 일도 안 하는 단추 없음 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
