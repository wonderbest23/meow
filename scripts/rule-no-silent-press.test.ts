import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { aiConsentAgreePress, type AiConsentAgreePress } from "../lib/consent/ai-consent-step";
import { ko } from "../lib/i18n/messages/ko";

/*
 * 규칙: 눌렀는데 아무 일도 안 하는 단추는 없다 — 단추가 그 일을 하거나, 안 되는 까닭 한 줄이 눌린 자리 가까이 보인다(누를 때마다).
 * 2026-12-07 운영 iOS 시뮬레이터: AI 국외 이전 동의 단계에서 칸을 체크하지 않고 [동의하고 시작]을 누르면 반응이 없어 보였다.
 *   (안내는 긴 요약 아래 · 단추 위에 작은 글로만 떴고, 다시 눌러도 같은 글이라 아무 변화가 없었다)
 *   동의는 손님이 칸을 직접 눌러야 한다 — scripts/ui-rules.d/ai-consent-step.mjs '체크 없이 누르면 안내 한 줄(통과 없음)'을 지킨다.
 * 칸: 안내 받음 2 × 저장 중 2 × 체크 2 = 8 칸 → 결과마다 보이는 것이 있다
 *   + 칸이 빈 채로 누름: 칸 바로 아래(요약 위) 빨간 한 줄 · 빈 동그라미 빨갛게 · 누를 때마다 새로 그림(key) · 칸으로 초점
 *   + 동그라미 자체(왼쪽 원)를 눌러도 체크된다 — 원은 체크 칸과 같은 <label> 안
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
  need_check: "칸 바로 아래 안내 한 줄 + 빨간 동그라미",
  save: "동의 기록 → 가려던 곳으로",
};

async function main() {
  const step = read("components/ai-consent/AiConsentStep.tsx");

  await rule("8 칸 — 어떤 때 눌러도 보이는 것이 있다", () => {
    for (const ready of [false, true]) for (const busy of [false, true]) for (const checked of [false, true]) {
      const press = aiConsentAgreePress({ ready, busy, checked });
      assert.ok(VISIBLE[press], `안내 ${ready} · 저장 중 ${busy} · 체크 ${checked}: 보이는 것 없음`);
      if (ready && !busy) assert.equal(press, checked ? "save" : "need_check", "누를 수 있는 때는 동의하거나 까닭 한 줄");
    }
    assert.match(step, /tr\(busy \? "aiStep\.saving" : "aiStep\.agree"\)/, "저장 중이면 단추 글이 바뀐다(saving 칸)");
    assert.match(step, /\{!notice \? <p /, "안내를 못 받았으면 단추 대신 불러오는 중 글(loading 칸)");
  });

  await rule("칸이 빈 채로 누름 — 칸 바로 아래 한 줄 · 누를 때마다 · 동그라미 빨갛게 · 초점", () => {
    assert.match(step, /aiConsentAgreePress\(\{ ready: Boolean\(status\), busy, checked \}\)/, "단추는 aiConsentAgreePress 표로 정한다");
    assert.match(step, /if \(press === "need_check"\) \{\s*setProblem\(NEED_CHECK\); setNudge\(\(count\) => count \+ 1\);/, "누를 때마다 안내를 새로(횟수 올림)");
    assert.match(step, /\.focus\(\{ preventScroll: true \}\)/, "칸으로 초점");
    assert.match(step, /detail: <>\{needCheck \? <p key=\{nudge\}[^>]*role="alert"[^>]*>\{said\}<\/p> : null\}<AiConsentSummary /, "안내 한 줄은 체크 줄 바로 아래(요약 위) · 누를 때마다 새로 그린다");
    assert.match(step, /data-consent-attention=\{needCheck \|\| undefined\}/, "빈 동그라미를 빨갛게 하는 표시");
    assert.match(read("components/consent-list.module.css"), /:global\(\[data-consent-attention\]\) \.row input:not\(:checked\) \+ \.check \{[^}]*border-color: var\(--app-danger/, "빨간 동그라미 모양");
    assert.match(read("components/ai-consent/ai-consent-step.module.css"), /\.needCheck \{[^}]*color: var\(--app-danger\)/, "안내 한 줄은 빨간 글");
    const line = ko["aiStep.needCheck"];
    assert.ok(line && /동의 칸/.test(line) && line.length <= 30, `안내 글은 무엇을 누를지 말한다(${line})`);
  });

  await rule("동그라미(왼쪽 원)를 눌러도 체크된다 — 원은 체크 칸과 같은 <label> 안", () => {
    const list = read("components/consent-list.tsx");
    const rows = list.match(/<label className=\{[^>]*styles\.row[^>]*\}>\s*<input type="checkbox"[^\n]*\/>\s*<span className=\{styles\.check\}/g) ?? [];
    assert.equal(rows.length, 2, "전체동의 줄 · 항목 줄 모두 원이 label 안에서 체크 칸 바로 뒤");
    const css = read("components/consent-list.module.css");
    assert.doesNotMatch(css, /\.check \{[^}]*pointer-events:\s*none/, "원이 누름을 막지 않는다");
    assert.match(css, /\.row \{[^}]*cursor: pointer/, "줄 전체가 누르는 자리");
  });

  await rule("동의 시트의 [동의하고 시작]은 바로 동의 — 저장 중에만 잠기고 글이 바뀐다", () => {
    const host = read("components/ai-consent/AiConsentHost.tsx");
    assert.match(host, /onClick=\{\(\) => void agree\(\)\} disabled=\{view\.saving\}[^>]*>\{view\.saving \? "저장하는 중" : "동의하고 시작"\}/);
    assert.match(host, /const agree = async \(\) => \{\s*if \(!view \|\| view\.saving\) return;\s*setView\(\{ \.\.\.view, saving: true/, "시트에는 칸이 없다 — 누르면 저장");
  });

  if (failures.length) { console.log(`\n${failures.length}개 규칙 실패`); process.exit(1); }
  console.log("\n아무 일도 안 하는 단추 없음 규칙 모두 통과");
}
void main().catch((error) => { console.error(error); process.exit(1); });
