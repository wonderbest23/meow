import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import Module from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { DocSpec } from "../lib/artifacts/types";

/*
 * 규칙: 문서 카드 화면 규칙(scripts/ui-rules.d/doc-card.mjs)은 보기 시트가 그린 그대로의 표 글로 서명 표(칸 셋 맞춤 표)를 찾는다.
 * 2026-12-13 #891~#896 내내 '보기 시트에 칸 셋 표(서명 표)가 없어 맞춤을 못 봤어요' — 표는 있었는데 보기 몸(DocBody)이 칸마다 묶음 그리기(boundText)라
 *   머리 '서명 또는 인'이 '서명 또는 인'으로 그려져 날 글 찾기가 빗나갔다(검사 문제: 화면은 맞고 견주는 쪽이 글자를 몰랐다).
 *   화면 글을 보이는 글로 되돌리는 함수 자체는 scripts/rule-screen-text-seen.test.ts 가 본다. 여기는 이 규칙의 표 찾기가 그 길을 지나는지만.
 * 칸(크롬 · 실제 AI 0):
 *   1) 화면 규칙이 여는 가짜 AI 문서(lib/artifacts/author.ts)에 서명 표가 있고, 보기 몸이 그린 표 글(브라우저가 읽는 꼴)을 화면 규칙의 표 찾기
 *      (viewerTables → signTableShown)에 넣으면 서명 표를 찾는다
 *   2) 화면 규칙이 브라우저에서 읽은 표는 viewerTables(머리 글 = 공용 seenText)를 거치고, 서명 표 찾기는 signTableShown 한 곳
 */
const failures: string[] = [];
async function rule(name: string, body: () => Promise<void> | void) {
  try { await body(); console.log(`ok   ${name}`); }
  catch (error) { failures.push(name); console.log(`FAIL ${name}\n     ${error instanceof Error ? error.message.split("\n")[0] : String(error)}`); }
}
const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const decode = (html: string) => html.replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#x27;/g, "'");
/** 그려진 표 → 칸마다 글(꼬리표를 걷은 textContent 와 같은 글) */
const cells = (html: string, tag: "th" | "td") => [...html.matchAll(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, "g"))].map(([, inner]) => decode(inner.replace(/<[^>]+>/g, "")));
type Table = { fit: boolean; columns: number; heads: string[]; push: number; cut: string[] };
type DocRule = { viewerTables(raw: Table[]): Table[]; signTableShown(tables: Table[]): boolean; SIGN_HEAD: string };

async function main() {
  // @ts-expect-error 화면 규칙 스크립트(.mjs)라 타입 선언이 없다(ui-rules-folder.test.ts 와 같다)
  const { viewerTables, signTableShown, SIGN_HEAD } = await import("./ui-rules.d/doc-card.mjs") as DocRule;

  await rule("1) 보기 몸이 그린 그대로의 표 글로 서명 표(칸 셋 맞춤 표)를 찾는다 — 가짜 AI 문서의 '구분 · 성명 · 서명 또는 인'", async () => {
    (Module as unknown as { _extensions: Record<string, (module: { exports: unknown }) => void> })._extensions[".css"] = (module) => { module.exports = { __esModule: true, default: new Proxy({}, { get: (_, name) => String(name) }) }; };
    const req = Module.createRequire(import.meta.url);
    const { DocBody } = req("../components/talk-doc-viewer") as typeof import("../components/talk-doc-viewer");
    const { fakeArtifactAuthor } = await import("../lib/artifacts/author");
    const fake = await fakeArtifactAuthor.document({ title: "가게 행사 안내", format: "pdf", brief: "가게 행사 안내 PDF 문서 만들어 줘" }) as DocSpec;
    assert.ok(fake.sections.some((section) => section.blocks.some((block) => block.type === "table" && block.columns.includes(SIGN_HEAD))), `화면 규칙이 여는 가짜 AI 문서에 '${SIGN_HEAD}' 머리 표가 있다`);
    // 브라우저가 읽는 값과 같은 꼴 — 표마다 맞춤 표시 · 머리 글(textContent) · 밀림 0 · 잘린 머리 없음
    const raw: Table[] = [...renderToStaticMarkup(createElement(DocBody, { spec: fake })).matchAll(/<table( data-fit="")?>([\s\S]*?)<\/table>/g)]
      .map(([, fit, inner]) => ({ fit: Boolean(fit), columns: cells(inner, "th").length, heads: cells(inner, "th"), push: 0, cut: [] }));
    assert.ok(raw.length >= 2, "보기 몸이 표를 그렸다");
    assert.ok(signTableShown(viewerTables(raw)), `화면 규칙이 서명 표를 찾는다 — 읽은 머리 ${JSON.stringify(raw.map((table) => table.heads))}`);
  });

  await rule("2) 화면 규칙이 읽은 표는 viewerTables 를 거치고, 서명 표 찾기는 signTableShown 한 곳", () => {
    const doc = read("scripts/ui-rules.d/doc-card.mjs").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.match(doc, /import \{ seenText \} from "\.\.\/ui-rules-seen-text\.mjs"/, "보이는 글은 화면 규칙 공용 한 곳(scripts/ui-rules-seen-text.mjs)에서");
    assert.match(doc, /heads: table\.heads\.map\(seenText\)/, "머리 글은 seenText 를 거친다");
    assert.match(doc, /const tables = viewerTables\(await page\.evaluate\(/, "화면에서 읽은 표는 viewerTables 를 거친다");
    assert.match(doc, /if \(!signTableShown\(tables\)\)/, "서명 표 찾기는 signTableShown 한 곳");
    assert.doesNotMatch(doc, /\.includes\("서명 또는 인"\)/, "날 글 찾기가 남지 않았다");
  });

  if (failures.length) { console.log(`\nrule-doc-sign-table-seen: ${failures.length}개 실패`); process.exit(1); }
  console.log("\nrule-doc-sign-table-seen: 문서 카드 서명 표 찾기 규칙 2개 통과");
}
void main();
