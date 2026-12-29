/*
 * 규칙: 표 · 문단 · 상자는 위의 제목과 떨어지지 않고, 바로 아래 딸린 줄('※' 안내, '출처 1)')과도 떨어지지 않는다 —
 * 제목은 첫 줄과 같은 쪽에, 딸린 줄은 끝줄과 같은 쪽에 있다.
 *
 * 왜: 2026-12-27 실제 AI 반찬가게 계획서에서 팀 구성 표는 13쪽 끝에 있고 '※ 지원사업에 낼 때는 …' 한 줄만 14쪽으로 넘어가,
 * 붙임이 새 쪽에서 시작하니 14쪽은 한 줄뿐인 빈 쪽이 됐다. 출처 주소도 표와 다른 쪽에 떨어져 무엇의 출처인지 알 수 없었다.
 * 그것을 붙이자 이번에는 제목이 딸린 줄의 높이를 몰라 제목만 앞쪽 끝에 남았다(같은 날 독립 대조). 그래서 위와 아래를 한 시험에서 함께 본다.
 * 한 경우가 아니라 앞글의 길이를 늘려 가며 쪽 경계를 훑고, 예시 문서 전부에서도 본다.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderDocx, renderPdf, type BusinessDocument, type DocumentProjectMeta } from "../lib/delivery/document-renderer";
import { assemblePlanForm } from "../lib/delivery/plan-form";
import { chaptersForType } from "../lib/plan-builder/blueprint";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { OLD_PLAN_DOCS } from "./old-plan-docs";
import { readPdf, squash } from "./read-files";
import JSZip from "jszip";

const font = readFileSync("public/fonts/NanumGothic-Regular.ttf"), date = new Date("2026-12-27T03:00:00Z");
const shell = assemblePlanForm({ title: "가게", planType: "일반 사업계획서", sections: [], date }).form;
const meta = (form = shell): DocumentProjectMeta => ({ title: "가게", sector: "", model: "일반 사업계획서", customer: "-", generatedAt: date.toISOString(), sample: false, form });
const document = (markdown: string): BusinessDocument => ({ id: "plan", title: "가게", type: "일반 사업계획서", versionLabel: "초안", markdown });

const rows = (count: number) => Array.from({ length: count }, (_, at) => `| ${at === 0 ? "처음 칸" : at === count - 1 ? "마지막 칸" : `항목 ${at + 1}`} | 값 ${at + 1} |`).join("\n");
const table = (count: number) => `| 구분 | 내용 |\n| --- | --- |\n${rows(count)}`;
const LONG = "가게를 여는 까닭을 적습니다. ".repeat(9), TITLE = "### 1-2. 살필제목\n\n";
const linked = `| 이름 | 출처 |\n| --- | --- |\n| 처음 칸 | [가](https://a.example/1) |\n| 마지막 칸 | [나](https://b.example/2) |`;
/** 글의 모양 → 제목과 같은 쪽에 있어야 하는 첫 줄, 딸린 줄과 같은 쪽에 있어야 하는 끝줄 */
const BLOCKS: Array<[name: string, markdown: string, start: string, end: string]> = [
  ["작은 표", `${TITLE}#### 팀 구성(안)\n\n${table(2)}`, "처음 칸", "마지막 칸"],
  ["큰 표", `${TITLE}#### 사업추진 일정(12주)\n\n${table(14)}`, "처음 칸", "마지막 칸"],
  ["출처가 있는 표", `${TITLE}#### 입지 조사\n\n${linked}`, "처음 칸", "마지막 칸"],
  ["한 줄 문단", `${TITLE}첫줄이자 끝나는글.`, "첫줄이자", "끝나는글."],
  ["세 줄 문단", `${TITLE}첫줄입니다. ${"가게를 여는 까닭을 적습니다. ".repeat(5)}끝나는글.`, "첫줄입니다.", "끝나는글."],
  ["긴 문단", `${TITLE}첫줄입니다. ${LONG}끝나는글.`, "첫줄입니다.", "끝나는글."],
  ["머리말 문단", `${TITLE}**앞말.** 첫줄이자 끝나는글.`, "첫줄이자", "끝나는글."],
  ["한 줄 목록", `${TITLE}- 첫줄이자 끝나는글.`, "첫줄이자", "끝나는글."],
  ["여러 줄 목록", `${TITLE}- 첫줄입니다.\n- 둘\n- 끝나는글.`, "첫줄입니다.", "끝나는글."],
  ["상자", `${TITLE}> 첫줄입니다.\n>\n> 끝나는글.`, "첫줄입니다.", "끝나는글."],
  ["여는 말과 상자", `${TITLE}이렇게 보냅니다.\n\n> 첫줄입니다.\n>\n> 끝나는글.`, "이렇게 보냅니다.", "끝나는글."],
  ["소제목 아래 상자", `${TITLE}#### 보낼 글\n\n> 첫줄입니다. ${LONG}\n>\n> 끝나는글.`, "첫줄입니다.", "끝나는글."],
  // 한 쪽을 거의 채우는 상자 — 통째로 옮기면 제목 놓을 자리가 없다
  ...[26, 32, 34].map((count): [string, string, string, string] => [`${count}줄 상자`, `${TITLE}> 첫줄입니다.\n${Array.from({ length: count - 2 }, (_, at) => `>\n> ${at + 2}째 말입니다.\n`).join("")}>\n> 끝나는글.`, "첫줄입니다.", "끝나는글."]),
];
const NOTES = ["※ 딸린 안내입니다.", `※ 딸린 안내입니다. ${"표를 읽을 때 함께 볼 말입니다. ".repeat(6)}`];

/** 쪽마다 글 — 줄이 나뉘어도 찾게 빈칸 없이 잇는다 */
const pagesOf = (pdf: ReturnType<typeof readPdf>) => Array.from({ length: pdf.rows.at(-1)!.page + 1 }, (_, page) => squash(pdf.rows.filter(row => row.page === page && !/^- \d+ -$/.test(row.text)).map(row => row.text).join("\n")));

async function main() {
  let crossed = 0;
  const shapes = [...BLOCKS.flatMap(([name, ...rest]) => NOTES.map((note, at) => [`${name} · ${at ? "긴" : "한 줄"} 안내`, note, "딸린 안내입니다.", ...rest] as const)),
    ["표 이름 아래 보통 문단", "딸린 안내입니다.", "딸린 안내입니다.", ...BLOCKS[0].slice(1)] as const, ["안내 없이 출처만", "", "https://a.example/1", ...BLOCKS[2].slice(1)] as const];
  const cut: string[] = [];
  for (const [name, note, tail, block, start, end] of shapes) {
    const seen = new Set<number>();
    for (let lines = 12; lines < 42; lines += 1) {
      // 줄 높이가 다른 안내를 섞어 쪽 경계에 걸리는 자리를 조금씩 옮긴다
      const filler = Array.from({ length: lines }, (_, at) => (at < lines % 3 ? `※ ${at + 1}째 작은 줄입니다.` : `${at + 1}째 줄입니다.`)).join("\n\n");
      const pages = pagesOf(readPdf(await renderPdf([document(`# 가게\n\n## 1. 문제 인식\n\n### 1-1. 앞글\n\n${filler}\n\n${block}\n\n${note}\n\n## 붙임. 대표가 쓰는 실행 자료\n\n### 붙임 1. 이번 주에 할 일\n\n값을 봅니다.`)], meta(), font)));
      const [title, first, last, below] = ["살필제목", start, end, tail].map(text => pages.findLastIndex(page => page.includes(squash(text))));
      assert.ok(title > 0 && first > 0 && last > 0 && below > 0, `${name} · 앞글 ${lines}줄: 글이 사라졌다`);
      if (title !== first) cut.push(`${name} · 앞글 ${lines}줄: 제목은 ${title + 1}쪽, 글은 ${first + 1}쪽`);
      if (below !== last) cut.push(`${name} · 앞글 ${lines}줄: 끝줄은 ${last + 1}쪽, 딸린 줄은 ${below + 1}쪽`);
      seen.add(title);
    }
    crossed += seen.size > 1 ? 1 : 0;
  }
  assert.deepEqual(cut, [], "떨어진 곳");
  assert.equal(crossed, shapes.length, "모든 모양이 쪽 경계를 한 번은 넘어 봐야 한다");

  /* 예시 문서 — 어느 쪽도 딸린 줄 하나로 시작하지 않는다(바로 뒤 표를 여는 안내는 그 표와 함께 간다) */
  for (const doc of [...SAMPLE_DOCS, ...OLD_PLAN_DOCS]) {
    const title = doc.title.replace(/^(샘플|예시)\s*·\s*/, ""), sections = chaptersForType(doc.planType).flatMap(chapter => chapter.sections.map(section => ({ key: `${chapter.id}/${section.id}`, chapterTitle: chapter.title, sectionTitle: section.title as string, markdown: doc.sections?.[`${chapter.id}/${section.id}`]?.markdown ?? "" }))).filter(section => section.markdown.trim());
    const made = assemblePlanForm({ title, planType: doc.planType, sections, business: { industry: doc.industry }, date, sample: true, plan: { id: doc.id, title, planType: doc.planType, updatedAt: date.toISOString(), answers: doc.answers as never, sections: doc.sections } });
    const { rows: drawn } = readPdf(await renderPdf([document(made.markdown)], meta(made.form), font));
    for (let page = 1; page <= drawn.at(-1)!.page; page += 1) {
      const lines = drawn.filter(row => row.page === page && !/^- \d+ -$/.test(row.text));
      assert.ok(new Set(lines.map(row => Math.round(row.y))).size > 2, `${doc.id}: ${page + 1}쪽에 '${lines.map(row => row.text).join(" ")}'만 있다`);
      assert.ok(!/^출처/.test(lines[0].text), `${doc.id}: ${page + 1}쪽이 앞쪽 표의 출처로 시작한다`);
    }
  }

  /* 워드 — 쪽은 워드가 나누므로 '다음 문단과 함께' 표시를 본다: 표의 마지막 줄과 그 아래 줄들, 딸린 줄 앞의 문단 */
  for (const [name, note, , block, , end] of shapes) {
    const xml = await (await JSZip.loadAsync(await renderDocx([document(`# 가게\n\n## 1. 문제 인식\n\n### 1-1. 앞글\n\n${block}\n\n${note}`)], meta(), font))).file("word/document.xml")!.async("string");
    const from = xml.lastIndexOf("<w:p>", xml.indexOf(end)), until = xml.lastIndexOf("<w:p>", xml.indexOf(!note ? "https://b.example/2" : "딸린 안내입니다."));
    const kept = xml.slice(from, until).match(/<w:p>[\s\S]*?<\/w:p>/g)!;
    assert.ok(from > 0 && until > from && kept.length, `${name}: 워드에서 글을 찾지 못했다`);
    for (const paragraph of kept) assert.ok(/<w:keepNext\/>/.test(paragraph), `${name}: 워드에서 딸린 줄이 다음 쪽으로 떨어질 수 있다 — ${paragraph.replace(/<[^>]+>/g, "") || "(표와 안내 사이)"}`);
  }
  console.log("file notes ok");
}
main().catch(error => { console.error(error); process.exit(1); });
