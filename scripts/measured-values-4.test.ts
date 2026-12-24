import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 실측 값 맞추기 4 — 로그인 안내 · 사람 탭(14 문서 3장 X-20 · X-21 · Y-47 · Y-55). 값은 lib/talk/measured-values-4.json(참고 앱 실측만 · 출처 절 번호).
 * 소스 · CSS 가 표와 같은지 본다(크롬 없이 PR 마다). 실제 화면의 계산 값은 scripts/ui-rules-measured-values-4.mjs(375 · 412px).
 *   X-20  로그인 안내(대화 · 옆 화면) = 빈 상태 실측(12-2-a): 가운데 제목 17 #4D4D4D + 검정 네모 45 × 158 · 흰 글 17(모서리는 2026-12-25 새 모양). 파란 그라데이션 AppButton 없음. 두 화면이 같은 부품 하나
 *   X-21 · Y-47  사람 추가 시트 입력칸 = 실측 입력칸(12-10-a): #F4F4F4 · 높이 44 · 글 17(모서리는 새 모양) · 자리글 #929292
 *   Y-55  사람 탭 머리줄 오른쪽 = 사람 추가 원 44(2-1 · 12-2) — 큰 제목 줄의 파란 글 단추('+ 사람 추가')는 없앤다(참고 앱의 그 자리는 '새 묶음' — 우리에게 없는 기능)
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const V = JSON.parse(read("lib/talk/measured-values-4.json"));

function find(css: string, selector: string): Record<string, string> | null {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const body = bare.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  return null;
}
/** 같은 선택자 블록이 여럿이면(토큰 파일) 모두 합친다 */
function merged(css: string, selector: string): Record<string, string> {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Record<string, string> = {};
  for (const [, sel, inner] of bare.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) if (sel.trim() === selector) for (const part of inner.split(";").map((item) => item.trim()).filter(Boolean)) { const at = part.indexOf(":"); out[part.slice(0, at).trim()] = part.slice(at + 1).trim(); }
  return out;
}
function decl(css: string, selector: string): Record<string, string> { const found = find(css, selector); if (!found) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`); return found; }
const px = (value: number) => `${value}px`;
const low = (value: string | undefined) => (value ?? "").toLowerCase();

async function main() {
  await rule("X-20 로그인 안내 — 대화 · 옆 화면이 같은 부품(TalkLoginGate) · AppButton(파란 그라데이션) 없음", () => {
    const side = read("components/talk-side-screen.tsx"), talk = read("app/plan/talk/TalkLogin.tsx");
    assert.match(side, /export function TalkLoginGate\(/, "로그인 안내 부품 하나");
    assert.match(side, /export function TalkSideLogin[\s\S]*?<TalkLoginGate /, "옆 화면이 그 부품을 쓴다");
    assert.match(talk, /<TalkLoginGate /, "대화 화면도 그 부품을 쓴다");
    assert.ok(!/AppButton/.test(talk) && !/<AppButton[^>]*로그인하기/.test(side) && !/import \{ AppButton \}/.test(side), "로그인 안내에 AppButton(파란 그라데이션)이 남아 있어요");
    assert.ok(!find(read("app/plan/talk/talk.module.css"), ".gate"), "대화 화면에 따로 그린 로그인 안내 모양(.gate)이 남아 있어요");
  });

  await rule("X-20 로그인 안내 값 — 제목 17 #4D4D4D · 검정 네모 45 × 158 · 흰 글 17", () => {
    const css = read("components/talk-side-screen.module.css"), G = V.loginGate;
    const title = decl(css, ".gate h1"), button = decl(css, ".gateButton");
    // 이 CSS 는 색을 토큰으로만 쓴다(explore-tasks 규칙) — 토큰 값이 실측인지 같이 본다
    const theme = merged(read("components/workspace-theme.module.css"), ".tokens, .theme");
    assert.equal(title["font-size"], px(G.title)); assert.equal(title.color, "var(--ui-empty-title)"); assert.equal(low(theme["--ui-empty-title"]), low(G.titleColor));
    assert.equal(button.height, px(G.button)); assert.equal(button.width, px(G.buttonWidth)); assert.equal(button["border-radius"], E.button.radius);
    assert.equal(button.background, "var(--ui-ink)"); assert.equal(low(theme["--ui-ink"]), low(G.buttonBackground));
    assert.equal(button.color, "var(--ui-on-ink)"); assert.equal(low(theme["--ui-on-ink"]), low(G.buttonColor)); assert.equal(button["font-size"], px(G.buttonText));
  });

  await rule("X-21 · Y-47 사람 추가 시트 입력칸 — #F4F4F4 · 44 · 새 모양 모서리 · 글 17 · 자리글 #929292", () => {
    const css = read("app/plan/people/people.module.css"), I = V.input;
    const field = decl(css, ".field"), holder = decl(css, ".form .field::placeholder"); // 화면 틀의 자리글 색 규칙보다 센 선택자
    assert.equal(low(field.background), low(I.background)); assert.equal(field.height, px(I.height)); assert.equal(field["border-radius"], E.button.radius); assert.equal(field["font-size"], `${px(I.text)} !important`, "글 17 — 휴대폰 입력칸 글 16 !important 전역 규칙보다 세게");
    assert.equal(low(holder.color), low(I.placeholder));
  });

  await rule("Y-55 사람 탭 머리줄 오른쪽 = 사람 추가 원 44 · 제목 줄 파란 글 단추 없음", () => {
    const frame = read("app/plan/talk/TalkFrame.tsx"), side = read("components/talk-side-screen.tsx"), people = read("app/plan/people/People.tsx"), css = read("app/plan/people/people.module.css");
    assert.match(frame, /action\?: TalkHeadAction/, "머리줄 오른쪽 원 자리(action)");
    assert.match(frame, /className=\{`\$\{styles\.round\} \$\{styles\.roundRight\}`\}/, "왼쪽 ☰ 원과 같은 원(44)");
    assert.equal(decl(read("app/plan/talk/frame.module.css"), ".roundRight")["margin-left"], "auto", "오른쪽 끝");
    assert.match(side, /action=\{action\}/, "옆 화면이 머리줄 원을 넘긴다");
    assert.match(people, /action=\{\{ label: "사람 추가"/, "사람 탭 → 머리줄 사람 추가 원");
    assert.ok(!/styles\.action/.test(people) && !find(css, ".action"), "제목 줄 파란 글 단추('+ 사람 추가')가 남아 있어요");
    assert.match(people, /data: "people-add"/, "머리줄 원의 이름표 data-people-add(화면 규칙이 이것으로 찾는다)");
    assert.match(frame, /\{\.\.\.\{ \[`data-\$\{action\.data\}`\]: "" \}\}/, "머리줄 원에 이름표를 붙인다");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall measured-values-4 rules passed");
}

void main();
