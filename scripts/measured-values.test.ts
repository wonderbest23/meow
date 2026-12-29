import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/*
 * 실측 값 맞추기(2026-12-04 23시 사장님: "니 스스로 추측하거나 임의로 하지 말고 그냥 그대로 학습해") — 14 문서 3장의 X- · Y- 행.
 * 값은 lib/talk/measured-values.json(참고 앱 실측만 · 출처 절 번호). 이 시험은 소스 · CSS 가 그 표와 같은지 본다(크롬 없이 PR 마다).
 * 실제 화면에서 계산된 값으로 다시 재는 것은 scripts/ui-rules-measured-values.mjs(375 · 412px).
 *   Y-01  말풍선 → 카드 2(같은 쪽 이어짐 — 10 §4-1 · §12-1)
 *   Y-32 · Y-33  아래 시트(사람 · 보관함): 손잡이 28×6 · 위 7 · 제목 19 굵게
 *   X-10  결과물 보기 시트: 아래 시트 실측(위 r32 · 막 30% · 손잡이) + 사용법 시트 머리(제목 19 가운데 · 위 48.4 · ✕ 원 44 위 30.9 오른쪽 24) — 머리 구분선 · '닫기' 글 단추 없음
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const V = JSON.parse(read("lib/talk/measured-values.json"));

/** CSS 한 규칙(맨 바깥 · @media 밖)의 선언 — 선택자가 글자 그대로 같은 것. 없으면 null */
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
// 대화 화면 글자 크기는 rem(큰 글씨 200% 따라감, 2026-12-07 사이트 점검 A-61) — 16px = 1rem
const rem = (value: number) => `${String(+(value / 16).toFixed(4)).replace(/^0\./, ".")}rem`;
const scrim = (alpha: number) => new RegExp(`^rgb\\(0 0 0 / 0?${String(alpha).replace(/^0/, "")}\\)$`);

async function main() {
  const talkCss = read("app/plan/talk/talk.module.css"), talk = read("app/plan/talk/Talk.tsx"), resultSheet = read("app/plan/talk/TalkResultSheet.tsx");
  const sheetCss = read("components/talk-sheet.module.css");

  await rule("Y-01 말풍선 → 카드 2 — 같은 차례 안 카드는 말풍선 줄의 간격(2)만 받는다(따로 띄우는 8 없음)", () => {
    assert.equal(decl(talkCss, ".turn").gap, px(V.cardGap.afterBubble), ".turn gap");
    const extra = find(talkCss, ".turn > :not(p):not(:first-child)");
    assert.ok(!extra || extra["margin-top"] === "0" || extra["margin-top"] === "0px", `말풍선 → 카드 사이에 따로 margin-top ${extra?.["margin-top"]} 이 있어요(실측 2)`);
  });

  await rule("Y-32 · Y-33 아래 시트 — 손잡이 28×6 · 위 7 · #E5E5E5 · 제목 19 굵게 · 위 r32 · 막 30%", () => {
    const S = V.sheet, handle = decl(sheetCss, ".handle"), title = decl(sheetCss, ".title"), sheet = decl(sheetCss, ".sheet");
    assert.equal(handle.width, px(S.handleWidth), "손잡이 폭");
    assert.equal(handle.height, px(S.handleHeight), "손잡이 굵기");
    assert.match(handle.margin ?? "", new RegExp(`^${S.handleTop}px auto 0$`), "손잡이 위 7");
    assert.equal(handle.background.toLowerCase(), S.handleColor.toLowerCase(), "손잡이 색");
    assert.equal(title["font-size"], px(S.title), "제목 글자");
    assert.equal(title["font-weight"], String(S.titleWeight), "제목 굵기");
    assert.equal(sheet["border-radius"], JSON.parse(read("lib/look/editorial.json")).sheet.radius, "위 모서리 = 새 모양");
    assert.match(decl(sheetCss, ".scrim").background, scrim(S.scrim), "막");
  });

  await rule("X-10 결과물 보기 시트 — 위 r32 · 아래 붙음 · 막 30% · 그림자 없음 · 손잡이 28×6 위 7", () => {
    const S = V.sheet, sheet = decl(talkCss, ".sheet"), handle = decl(talkCss, ".sheetHandle");
    assert.equal(sheet["border-radius"], JSON.parse(read("lib/look/editorial.json")).sheet.radius, "모서리 = 새 모양");
    assert.equal(sheet.bottom, "0", "아래에 붙음");
    assert.equal(sheet["box-shadow"], "none", "그림자");
    assert.match(decl(talkCss, ".scrim").background, scrim(S.scrim), "막");
    assert.equal(handle.width, px(S.handleWidth)); assert.equal(handle.height, px(S.handleHeight)); assert.equal(handle.top, px(S.handleTop));
    assert.equal(handle.background.toLowerCase(), S.handleColor.toLowerCase(), "손잡이 색");
    assert.ok(/<TalkResultSheet /.test(talk) && /className=\{styles\.sheetHandle\}/.test(resultSheet), "결과물 시트(TalkResultSheet.tsx)에 손잡이가 없어요");
  });

  await rule("X-10 결과물 보기 시트 머리 — 사용법 시트 머리 실측(제목 19 굵게 가운데 · 위 48.4 · ✕ 원 44 #F4F4F4 위 30.9 오른쪽 24 · 내용 위 93) · 구분선 · '닫기' 글 없음", () => {
    const H = V.sheetHead, head = decl(talkCss, ".sheet header"), title = decl(talkCss, ".sheet header strong"), close = decl(talkCss, ".close");
    assert.ok(!head["border-bottom"], `머리 구분선(${head["border-bottom"]})이 있어요`);
    assert.equal(head.height, px(H.contentTop), "머리 높이 = 내용 위 93");
    assert.equal(title["font-size"], rem(V.sheet.title)); assert.equal(title["font-weight"], String(V.sheet.titleWeight)); assert.equal(title["text-align"], "center");
    assert.equal(title["padding-top"], px(H.titleTop), "제목 위");
    assert.equal(close.width, px(H.close)); assert.equal(close.height, px(H.close)); assert.equal(close["border-radius"], "50%");
    assert.equal(close.top, px(H.closeTop)); assert.equal(close.right, px(H.closeRight));
    assert.equal(close.background.toLowerCase(), H.closeBackground.toLowerCase(), "✕ 원 바탕"); assert.equal(close.color.toLowerCase(), H.closeIcon.toLowerCase(), "✕ 색");
    const at = resultSheet.indexOf("data-talk-sheet>"), sheetJsx = resultSheet.slice(at, resultSheet.indexOf("</section>", at));
    assert.ok(at > 0, "결과물 시트를 찾지 못했어요");
    assert.ok(/className=\{styles\.close\}[^>]*aria-label="닫기"/.test(sheetJsx), "✕ 단추에 aria-label '닫기'가 없어요");
    assert.ok(!/<X [^>]*\/>닫기</.test(sheetJsx), "'닫기' 글이 단추에 보여요(실측: ✕ 원만)");
  });

  if (failures.length) { console.log(`\n${failures.length} failed`); process.exit(1); }
  console.log("\nall measured-values rules passed");
}

void main();
