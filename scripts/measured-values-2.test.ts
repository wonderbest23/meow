import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 실측 값 맞추기 2 — 내 설정 · AI 국외 이전 동의(14 문서 3장 X-09 · X-17 · Y-42). 값은 lib/talk/measured-values-2.json(참고 앱 실측만 · 출처 절 번호).
 * 소스 · CSS 가 표와 같은지 본다(크롬 없이 PR 마다). 실제 화면에서 계산된 값은 scripts/ui-rules-measured-values-2.mjs(375 · 412px).
 *   색 · 단추 모서리 = 2026-12-25 새 모양(lib/look/editorial.json) — 켜진 스위치 · 회색 글 · 네모 단추. 크기 · 글 · 간격은 실측 그대로
 *   Y-42  스위치 꺼짐 #DCDCDC(12-3)
 *   X-17  내 설정 'AI 국외 이전 동의' 줄 = 실측 설정 줄(아이콘 + 이름 + 오른쪽 회색 값 15 + ›) → 하위 화면의 스위치 줄(12-3-a · 12-3-b). 줄 안 단추 없음
 *   X-09  첫 대화 전 동의 시트 = 상세 시트(2-4: 위 r32 · 손잡이 28×6 · 막 30% · 제목 21 굵게 · 설명 14 #7F7F7F · 구분선 #F2F2F2) + 승인 카드 이름–값 · 단추 줄(09 §5-1: 왼 거절 · 오른 실행 44)
 *         그라데이션 · 테두리 상자 · r12/r16 없음. '아니요' 뒤 안내의 목록 = 번호 단계(번호 원 20 #F2F2F2), [확인] = 검정 네모 48
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
/** 2026-12-25 새 모양 — 색 · 단추 · 칩 모서리는 이 표(크기 · 글은 실측 그대로) */
const E = JSON.parse(read("lib/look/editorial.json"));
const exists = (path: string) => { try { read(path); return true; } catch { return false; } };
const V = JSON.parse(read("lib/talk/measured-values-2.json"));

function find(css: string, selector: string): Record<string, string> | null {
  const bare = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const body = bare.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g, "");
  for (const [, sel, inner] of body.matchAll(/([^{}]+?)\s*\{([^}]*)\}/g)) {
    if (sel.trim() !== selector) continue;
    return Object.fromEntries(inner.split(";").map((part) => part.trim()).filter(Boolean).map((part) => { const at = part.indexOf(":"); return [part.slice(0, at).trim(), part.slice(at + 1).trim()]; }));
  }
  return null;
}
function decl(css: string, selector: string): Record<string, string> { const found = find(css, selector); if (!found) throw new Error(`CSS 에 '${selector}' 규칙이 없어요`); return found; }
const px = (value: number) => `${value}px`;
const low = (value: string | undefined) => (value ?? "").toLowerCase();

async function main() {
  const theme = read("components/workspace-theme.module.css"), myCss = read("app/plan/my/my.module.css");

  await rule("Y-42 스위치 꺼짐 = #DCDCDC(실측 12-3) · 켜짐 = 새 모양 강조색", () => {
    assert.match(theme, new RegExp(`--ui-switch-off: ${low(V.switch.off)};`), "토큰 --ui-switch-off");
    assert.equal(decl(myCss, ".switch").background, "var(--ui-switch-off)", "스위치 꺼짐 바탕");
    assert.equal(decl(myCss, ".switch").width, px(V.switch.width));
    assert.ok(theme.includes(`--ui-switch-on: ${E.tokens["--ui-switch-on"]};`), "토큰 --ui-switch-on"); assert.equal(decl(myCss, ".switch:checked").background, "var(--ui-switch-on)", "스위치 켜짐 바탕");
  });

  await rule("X-17 내 설정 동의 줄 — 줄 안 단추 없이 실측 설정 줄(이름 + 오른쪽 회색 값 15 + ›) → 하위 화면", () => {
    const screen = read("app/plan/my/My.tsx"), menu = read("lib/prefs/settings-menu.ts");
    assert.ok(!/controlRow/.test(screen) && !find(myCss, ".controlRow"), "줄 안에 부품 판(controlRow)이 남아 있어요");
    assert.match(menu, /aiConsent: \{ href: "\/plan\/my\/ai-consent"/, "하위 화면 주소");
    assert.match(screen, /isControl\(row\) \? <Link key=\{row\.id\} className=\{styles\.row\} href=\{CONTROL_SCREENS\[row\.control\]\}/, "동의 줄도 다른 줄과 같은 Link 줄");
    assert.match(screen, /<AiConsentValue className=\{styles\.rowValue\} \/>/, "오른쪽 회색 값");
    const value = decl(myCss, ".rowValue");
    assert.equal(value["font-size"], px(V.valueRow.value)); assert.equal(value.color, "var(--ui-value)");
    assert.ok(theme.includes(`--ui-value: ${E.tokens["--ui-value"]};`), "토큰 --ui-value");
  });

  // 2026-12-17 남은 화면 맞추기(사장님) — 하위 화면은 2차 시안 대표 카드로 바꿨다. 설명 · 안쪽 값은 표의 switchRow(대입 — 우리 값)에서 그대로 읽고, 칸만 새 부품(.v2Hero · .v2Line · .v2Text)이다.
  //   제목은 실측 줄 제목 17(switchRow.title — 다른 화면이 같이 읽는 잰 값이라 그대로 둔다)이 아니라 대표 카드 제목(lib/look/sub-v2-my.json alerts.hero)이다. 나머지 모양은 scripts/rule-sub-v2-rest-my.test.ts
  await rule("X-17 동의 하위 화면 — 대표 카드 스위치 줄(설명 · 안쪽 값은 표 switchRow · 제목은 대표 카드 값 · 스위치 52)", () => {
    assert.ok(exists("app/plan/my/ai-consent/page.tsx"), "하위 화면이 없어요");
    const page = read("app/plan/my/ai-consent/page.tsx"), part = read("components/ai-consent/AiConsentSetting.tsx");
    assert.match(page, /<SubScreen id="aiConsent"/); assert.match(page, /<AiConsentSwitch \/>/);
    assert.match(part, /role="switch"/, "스위치(체크 상자 role=switch)");
    assert.match(part, /method: "DELETE"/, "끄면 철회(서버 기록 지움)");
    assert.match(part, /bridge\.ask\(\)/, "켜면 같은 동의 시트를 연다");
    assert.match(part, /<label className=\{styles\.v2Hero\} data-ai-consent-switch="">/, "스위치 줄 = 대표 카드"); assert.match(part, /className=\{styles\.v2HeroTitle\}>\{valueText\(state, locale\)\}</, "이름은 화면 제목에 한 번 — 카드 제목은 지금 상태"); assert.match(part, /role="switch"[^>]*aria-label="AI 국외 이전 동의"/, "스위치의 읽는 이름"); assert.match(part, /className=\{styles\.v2Line\} id="ai-consent-switch-line"/);
    const row = decl(myCss, ".v2Hero"), title = decl(myCss, ".v2HeroTitle"), text = decl(myCss, ".v2Line"), R = V.switchRow;
    assert.equal(row.padding, `${R.padY}px ${R.padX}px`, "줄 안쪽");
    const hero = JSON.parse(read("lib/look/sub-v2-my.json")).alerts.hero;
    assert.equal(title["font-size"], hero.title); assert.equal(title.color, "var(--ui-ink)"); assert.equal(title["font-weight"], hero.titleWeight);
    assert.equal(text["font-size"], px(R.text)); assert.equal(text.color, "var(--ui-sub)"); assert.equal(decl(myCss, ".v2Text").gap, px(R.textGap));
    assert.match(theme, new RegExp(`--ui-ink: ${low(R.titleColor)};`)); assert.ok(theme.includes(`--ui-sub: ${E.tokens["--ui-sub"]};`), "토큰 --ui-sub");
  });

  await rule("X-09 동의 시트 틀 — 위 r32 · 막 30% · 그림자 없음 · 손잡이 28×6 위 7 · 좌우 16", () => {
    const css = read("components/ai-consent/ai-consent.module.css"), S = V.consentSheet, host = read("components/ai-consent/AiConsentHost.tsx");
    const sheet = decl(css, ".sheet");
    assert.equal(sheet["border-radius"], E.sheet.radius, "위 모서리 = 새 모양"); assert.equal(sheet["box-shadow"], "none", "그림자");
    assert.equal(decl(css, ".sheet::backdrop").background, `rgb(0 0 0 / ${S.scrim})`, "막");
    const handle = decl(css, ".handle");
    assert.equal(handle.width, px(S.handleWidth)); assert.equal(handle.height, px(S.handleHeight)); assert.equal(handle["margin-top"], px(S.handleTop));
    assert.match(host, /className=\{styles\.handle\}/, "시트에 손잡이가 없어요");
    assert.match(decl(css, ".body").padding, new RegExp(`^0 ${S.side}px `), "좌우 16");
    assert.ok(!/gradient|border-radius: 1[26]px|border: 1px/.test(css.replace(/\/\*[\s\S]*?\*\//g, "")), "그라데이션 · 테두리 상자 · r12/r16 이 남아 있어요");
  });

  await rule("X-09 동의 시트 안 — 제목 21 굵게 · 설명 14 #7F7F7F · 구분선 #F2F2F2 · 이름–값(15 #7F7F7F / 16 #000 · 사이 10) · 밑줄 링크 #7B7B7B", () => {
    const css = read("components/ai-consent/ai-consent.module.css"), S = V.consentSheet;
    const title = decl(css, ".title"), lead = decl(css, ".lead"), rule = decl(css, ".rule"), rows = decl(css, ".rows"), dt = decl(css, ".rows dt"), dd = decl(css, ".rows dd"), more = decl(css, ".more");
    assert.equal(title["font-size"], px(S.title)); assert.equal(title["font-weight"], "700"); assert.equal(title.margin, `${S.titleTop}px 0 0`);
    assert.equal(lead["font-size"], px(S.lead)); assert.equal(low(lead.color), low(S.leadColor));
    assert.equal(low(rule.background), low(S.rule));
    assert.equal(rows.gap, px(S.pairGap));
    assert.equal(dt["font-size"], px(S.pairName)); assert.equal(low(dt.color), low(S.pairNameColor));
    assert.equal(dd["font-size"], px(S.pairValue)); assert.equal(low(dd.color), low(S.pairValueColor));
    assert.equal(low(more.color), low(S.link)); assert.equal(more["text-decoration"]?.split(" ")[0], "underline");
  });

  await rule("X-09 동의 시트 단추 — 승인 카드 단추 줄(반반 · 사이 8 · 44 네모 · 17): 왼 [동의하지 않음] #F4F4F4/#DB1A1D 보통 · 오른 [동의하고 시작] #000/#FFF 굵게 · 위 26", () => {
    const css = read("components/ai-consent/ai-consent.module.css"), host = read("components/ai-consent/AiConsentHost.tsx"), S = V.consentSheet;
    const actions = decl(css, ".actions"), button = decl(css, ".actions button"), no = decl(css, ".actions .no"), yes = decl(css, ".actions .yes");
    assert.equal(actions["grid-template-columns"], "1fr 1fr"); assert.equal(actions.gap, px(S.buttonGap)); assert.equal(actions["margin-top"], px(S.buttonsTop));
    assert.equal(button.height, px(S.button)); assert.equal(button["border-radius"], E.button.radius);
    assert.ok(host.includes("className={`${theme.tokens} ${styles.sheet}`}"), "시트가 토큰을 입는다 — 화면 틀 밖(body)이라 안 입으면 모서리 토큰이 빈다");
    // [확인]은 아래에 붙은 단추 줄(.foot)에 있다 — 내용만 스크롤(scripts/ui-rules.d/sheet-open-top.mjs ③)
    const strong = decl(css, ".sheet.sheet .actions :is(.no, .yes), .sheet.sheet .foot .single");
    assert.equal(strong["border-radius"], `${E.button.radius} !important`, "작은 모서리 — 사이트 전역 단추 규칙(모서리 12 · !important)보다 센 선택자로");
    assert.equal(decl(css, ".sheet.sheet .actions .no")["font-weight"], `${S.no.weight} !important`, "거절 굵기 — 전역 단추 규칙(700 · !important)보다 세게");
    assert.equal(decl(css, ".sheet.sheet .actions .yes")["font-weight"], `${S.yes.weight} !important`); assert.equal(button["font-size"], px(S.buttonText));
    assert.equal(low(no.background), low(S.no.background)); assert.equal(low(no.color), low(S.no.color)); assert.equal(no["font-weight"], String(S.no.weight));
    assert.equal(low(yes.background), low(S.yes.background)); assert.equal(low(yes.color), low(S.yes.color)); assert.equal(yes["font-weight"], String(S.yes.weight));
    const ask = host.slice(host.indexOf("styles.actions"), host.indexOf("</div>", host.indexOf("styles.actions")));
    assert.ok(ask.indexOf("data-ai-consent-decline") > 0 && ask.indexOf("data-ai-consent-decline") < ask.indexOf("data-ai-consent-agree"), "왼쪽 거절(동의하지 않음) · 오른쪽 실행(동의하고 시작) 순서가 아니에요");
  });

  await rule("X-09 '아니요' 뒤 안내 — 번호 단계(번호 원 20 #F2F2F2 · 사이 8) · [확인] 검정 네모 48", () => {
    const css = read("components/ai-consent/ai-consent.module.css"), host = read("components/ai-consent/AiConsentHost.tsx"), S = V.consentSheet;
    assert.match(host, /<ol className=\{styles\.steps\}/, "목록이 번호 단계가 아니에요");
    const steps = decl(css, ".steps"), no = decl(css, ".stepNo"), single = decl(css, ".single");
    assert.equal(steps.gap, px(S.stepGap)); assert.equal(no.width, px(S.step)); assert.equal(low(no.background), low(S.stepBackground)); assert.equal(no["border-radius"], "50%");
    assert.equal(single.height, px(S.single)); assert.equal(low(single.background), low(S.yes.background)); assert.equal(single["border-radius"], E.button.radius);
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall measured-values-2 rules passed");
}

void main();
