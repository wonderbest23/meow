import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 같은 답은 어디서 눌러도 같은 선택지 — 2026-12-08 전수조사 ⑥: 넘겨받기 카드의 [다 했어요] 옆에는 '다음부터 자동으로 로그인'(offerSave)이 있는데,
 * 대화에서 로그인 차례는 늘 브라우저 카드 → [열기] → 전체 화면으로 가고, 전체 화면의 [다 했어요]는 저장 없이 보냈다(체크는 전체 화면 뒤 카드에만) → 매번 다시 로그인.
 *   1) 전체 화면도 같은 줄   로그인 요청이 저장을 물으면(offerSave) 전체 화면 [다 했어요] 위에 같은 글의 체크 한 줄
 *   2) 값이 닿는다          전체 화면의 [다 했어요]는 그 체크 값을 answerRequest 의 저장 값으로 보낸다(카드와 같은 길) · 요청이 바뀌면 꺼짐
 *   3) 같은 글              카드와 전체 화면이 같은 상수(HANDOVER_SAVE_LABEL)를 쓴다
 * 기기 화면(휴대폰 안 브라우저)은 금고가 없어 저장을 묻지 않는다(scripts/login-card-first.test.ts 4) — 그래서 기기 화면에는 줄이 없다.
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const code = (path: string) => read(path).replace(/(^|[^:"'`])\/\/.*$/gm, "$1").replace(/\/\*[\s\S]*?\*\//g, "");

async function main() {
  const screen = code("components/agent-handover-screen.tsx"), card = code("components/agent-run-card.tsx"), request = code("components/agent-request-card.tsx");

  await rule("1) 전체 화면 [다 했어요]에도 '다음부터 자동으로 로그인' — 손님 차례 · 저장을 묻는 로그인일 때", () => {
    assert.match(screen, /save\?: \{ checked: boolean; onChange\(next: boolean\): void \} \| null;/);
    assert.match(screen, /\{canAct && props\.save && <label className=\{styles\.save\}[^>]*data-handover="save">/);
    assert.match(screen, /<input type="checkbox" checked=\{props\.save\.checked\} onChange=\{\(event\) => props\.save\?\.onChange\(event\.target\.checked\)\} \/><span>\{HANDOVER_SAVE_LABEL\}<\/span>/);
    assert.match(card, /const screenOffersSave = request\?\.kind === "login" && request\.offerSave === true;/);
    assert.match(card, /save=\{screenOffersSave \? \{ checked: screenSave, onChange: setScreenSave \} : null\}/);
  });

  await rule("2) 그 체크 값이 [다 했어요]와 함께 간다(카드와 같은 answerRequest 길) · 요청이 바뀌면 꺼짐", () => {
    const done = card.slice(card.indexOf("const doneFromScreen = async"), card.indexOf("const deviceScreen ="));
    assert.match(done, /await answerRequest\(\{ action: "done" \}, screenOffersSave && screenSave\)/);
    assert.match(card, /useEffect\(\(\) => \{ setScreenSave\(false\); \}, \[request\?\.id\]\);/);
    assert.match(card, /const \[screenSave, setScreenSave\] = useState\(false\);/, "기본은 꺼짐(카드와 같다)");
    assert.match(request, /const \[saveLogin, setSaveLogin\] = useState\(false\);/);
    assert.match(request, /onAnswer\(answer, request\.offerSave === true && saveLogin\)/, "카드도 같은 조건");
  });

  await rule("3) 같은 글 — 카드와 전체 화면이 한 상수", () => {
    assert.match(read("components/agent-handover-screen.tsx"), /export const HANDOVER_SAVE_LABEL = "다음부터 자동으로 로그인";/);
    assert.match(request, /<span>\{HANDOVER_SAVE_LABEL\}<\/span>/);
    assert.ok(!/다음부터 자동으로 로그인/.test(request), "카드에 글을 따로 적지 않는다");
  });

  console.log(failures.length ? `\n${failures.length} rule(s) failed` : "\nall rules passed");
  if (failures.length) process.exitCode = 1;
}

void main();
