import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { lexPlanMarkdown, renderPlanMarkdown, splitLeadLabel } from "../lib/plan-builder/markdown";
import { overviewFields } from "../lib/plan-builder/document-context";
import { officialDate } from "../lib/delivery/official-date";
import { chartToSvg, type ChartSpec } from "../lib/plan-builder/chart";
import { restoreRangeTildes } from "../lib/plan-builder/range-tildes";
import { isAmountCell, isShortCell, tableHeaderLabels, withTableCellLabels } from "../lib/plan-builder/table-cells";
import { splitCircledSteps } from "../lib/plan-builder/text-steps";
import { editExamples } from "../lib/plan-builder/edit-examples";
import { renderDocx, renderPdf } from "../lib/delivery/document-renderer";
import { wrapPdfText } from "../lib/delivery/lightweight-pdf";
import type { Tokens } from "marked";

async function main() {
  // 1. Ranges never become strikethrough (real AI plan 2026-10-22: '2~3곳 … 각 2~3곳' read as '23곳').
  const cell = "출근 방향 위에 있는 상가 후보 2~3곳을 봅니다. 월세·보증금 견적과 설비 견적(새것·중고 각 2~3곳)을 받습니다";
  const markdown = [
    "## 12주 할 일",
    "",
    "| 주차 | 할 일 | 비용 |",
    "| --- | --- | --- |",
    `| 8주 | ${cell} | 10~20만원 |`,
    "",
    "예산은 10~20만원이고 9~10월에 엽니다. 후보 2~3곳, 각 2~3곳.",
  ].join("\n");
  const html = await renderPlanMarkdown(markdown);
  assert.ok(!/<(del|s)>/.test(html), "no strikethrough on screen");
  assert.ok(html.includes(cell), "the cell text keeps both ranges");
  assert.ok(html.includes("10~20만원이고 9~10월에 엽니다. 후보 2~3곳, 각 2~3곳."));
  const tokens = lexPlanMarkdown(markdown);
  const walk = (list: unknown[]): boolean => list.some(token => { const t = token as { type?: string; tokens?: unknown[]; header?: Array<{ tokens: unknown[] }>; rows?: Array<Array<{ tokens: unknown[] }>> }; return t.type === "del" || (!!t.tokens && walk(t.tokens)) || (!!t.header && walk(t.header.flatMap(c => c.tokens))) || (!!t.rows && walk(t.rows.flat().flatMap(c => c.tokens))); });
  assert.equal(walk(tokens), false, "PDF/Word lexer has no strikethrough tokens");
  const table = tokens.find(token => token.type === "table") as Tokens.Table;
  assert.equal(table.rows[0][1].text, cell);
  // Legacy stored html (made before this fix) is shown with its tildes back.
  assert.equal(restoreRangeTildes("<td>후보 2<del>3곳을 봅니다. 견적(각 2</del>3곳)</td>"), "<td>후보 2~3곳을 봅니다. 견적(각 2~3곳)</td>");
  assert.equal(restoreRangeTildes("<p>그대로</p>"), "<p>그대로</p>");

  const font = readFileSync("public/fonts/NanumGothic-Regular.ttf");
  const project = { title: "아파트 상가 아침 빵집", sector: "빵집", model: "일반 사업계획서", customer: "-", generatedAt: "2026-10-22T00:00:00.000Z", sample: false };
  const doc = { id: "plan", title: "아파트 상가 아침 빵집", type: "일반 사업계획서", versionLabel: "초안", markdown: `# 제목\n\n${markdown}\n\n| 월 | 통장 누적 |\n| --- | --- |\n| 1개월차 | 450원 |\n| 2개월차 | 900원 |\n\n\`\`\`plan-chart\n{"kind":"cumulative","title":"조심스러운 경우 통장 누적","points":[{"label":"1개월차","value":450},{"label":"2개월차","value":900}],"breakEvenMonth":null,"paybackMonth":null}\n\`\`\`` };
  const docx = await renderDocx([doc], project, font);
  const xml = await (await JSZip.loadAsync(docx)).file("word/document.xml")!.async("string");
  assert.ok(!xml.includes("<w:strike"), "no strikethrough in Word");
  assert.ok(xml.includes("2~3곳을 봅니다") && xml.includes("각 2~3곳"), "Word keeps both ranges");
  assert.ok(xml.includes("조심스러운 경우 통장 누적"), "Word chart has its title");
  assert.ok(/<w:jc w:val="right"\/><\/w:pPr><w:r>(?:(?!<\/w:p>).)*450원/.test(xml), "Word right-aligns an amount column");
  assert.ok((await renderPdf([doc], project, font)).subarray(0, 5).toString() === "%PDF-", "PDF renders");

  // 1b. 공문서 양식: 일반 현황 표는 넘긴 값만, 첫 장 머리 아래 한 번. 굵은 머리말만 '□ 소제목'이 된다.
  // 날짜는 정부 공문서 표기(연 · 월 · 일 글자 대신 온점), 한국 시각 기준 — 실행 환경에 따라 달라지지 않는다
  assert.equal(officialDate("2026-11-20T03:00:00Z"), "2026. 11. 20.");
  assert.equal(officialDate("2026-01-04T16:00:00Z"), "2026. 1. 5.", "한국 시각으로 날짜가 넘어간다");
  assert.equal(officialDate("없는 날짜"), "");
  assert.equal(overviewFields({ name: "아침 빵집" }, undefined, new Date("2026-11-20T03:00:00Z")).at(-1)?.value, "2026. 11. 20.");
  const overview = overviewFields({ name: "아침 빵집", industry: "빵집", region: " ", stage: "사업 기획" }, "일반 사업계획서");
  assert.deepEqual(overview.map(field => field.label), ["사업명", "업종", "진행 단계", "계획 유형"], "empty fields and the missing date are left out");
  const form = { heading: "아침 빵집 사업계획서", notice: "확인해야 합니다.", status: overview, overview: [{ label: "명칭", value: "아침 빵집" }] };
  const formDoc = { ...doc, markdown: "# 제목\n\n## □ 개요(요약)\n\n## 1. 사업 개요\n\n**핵심 고객.** 30대 직장인입니다.\n\n## 2. 시장\n\n본문 중 **굵은 말**은 그대로입니다." };
  const wordXml = async (meta: typeof project & { form?: typeof form }) => (await JSZip.loadAsync(await renderDocx([formDoc], meta, font))).file("word/document.xml")!.async("string");
  const formXml = await wordXml({ ...project, form });
  assert.equal(formXml.split("일반현황").length - 1, 1, "the status table appears once");
  assert.ok(formXml.includes("사업 기획") && formXml.includes("□ ") && !/0B7254/i.test(formXml), "entered values, box headings, no green");
  assert.ok(!(await wordXml(project)).includes("일반현황"), "no status table without a form");
  assert.ok((await renderPdf([formDoc], { ...project, form }, font)).subarray(0, 5).toString() === "%PDF-");
  const firstParagraph = (text: string) => (lexPlanMarkdown(text)[0] as Tokens.Paragraph).tokens;
  assert.equal(splitLeadLabel(firstParagraph("**핵심 고객.** 30대 직장인입니다."))?.label, "핵심 고객");
  assert.equal(splitLeadLabel(firstParagraph("**핵심 고객** 30대 직장인입니다.")), null, "a bold phrase that starts a sentence is not a heading");
  assert.equal(splitLeadLabel(firstParagraph("**1.** 첫 단계입니다.")), null);

  // 5. PDF line breaks: no line starts with closing punctuation; words are not split when a space is available.
  const sentence = "그 짧은 순간에 갓 구운 빵을 기다리지 않고 집어 갈 수 있으면 우리 가게를 고를 이유가 생깁니다. 손님이 몇 시에 지나가는지는 아직 기록이 없습니다.";
  for (const width of [120, 160, 200, 240, 300, 360, 420, 487]) {
    const lines = wrapPdfText(font, sentence, width, 10);
    assert.equal(lines.join(" "), sentence, `nothing is lost at ${width}pt`);
    for (const line of lines) assert.ok(!/^[.,)」』%]/.test(line), `line starts with punctuation at ${width}pt: ${line}`);
  }
  for (const width of [30, 34, 38, 42, 46]) {
    for (const line of wrapPdfText(font, "생깁니다.(확인필요)", width, 10)) assert.ok(!/^[.,)]/.test(line) && !/\($/.test(line), `char-level break keeps punctuation attached at ${width}pt: ${line}`);
  }

  // 2/3. Table cells: short numeric cells stay on one line on phones; long prose wraps; amounts align right.
  assert.equal(isShortCell("4,500원"), true);
  assert.equal(isShortCell("1,350원 → 2,700원"), true);
  assert.equal(isShortCell("약 4시간"), true);
  assert.equal(isShortCell(cell), false);
  assert.equal(isAmountCell("12주"), false, "a period label is not an amount column");
  const amounts = await renderPlanMarkdown("| 월 | 통장 누적 |\n| --- | --- |\n| 1개월차 | **450원** |\n| 2개월차 | 900원 |");
  assert.ok(amounts.includes('<td align="right" data-short><strong>450원</strong></td>'), "amount column is right-aligned on screen too");
  assert.ok(amounts.includes("<td data-short>1개월차</td>"), "the label column stays left");

  // 4. Phone card tables: every body cell carries its column name (data-label) so 4+ column tables stack as cards at 375px.
  const money = withTableCellLabels(await renderPlanMarkdown("| 월 | 매출 | 비용 | 통장 누적 |\n| --- | --- | --- | --- |\n| 1개월차 | 1,350,000원 | 1,800,000원 | **-450,000원** |"));
  assert.ok(money.includes('<th data-short>월</th>'), "the header row keeps no label");
  assert.ok(money.includes('<td data-short data-label="월">1개월차</td>'));
  assert.ok(money.includes('<td align="right" data-short data-label="매출">1,350,000원</td>'), "alignment and short marks stay");
  assert.ok(money.includes('<td align="right" data-label="통장 누적"><strong>-450,000원</strong></td>'));
  // Editor HTML (no thead, <p> inside cells) and header text with markup/quotes/entities.
  const edited = withTableCellLabels('<table style="min-width: 100px"><colgroup><col></colgroup><tbody><tr><th><p><strong>항목</strong></p></th><th><p>"예상" 금액 &amp; 근거</p></th></tr><tr><td><p>월세</p></td><td data-short><p>90만 원</p></td></tr></tbody></table><p>표 밖 <td>는 그대로</p>');
  assert.ok(edited.includes('<td data-label="항목"><p>월세</p></td>'));
  assert.ok(edited.includes('<td data-short data-label="&quot;예상&quot; 금액 &amp; 근거"><p>90만 원</p></td>'), "quotes are escaped, entities kept");
  assert.ok(edited.endsWith("<p>표 밖 <td>는 그대로</p>"), "only table contents change");
  assert.equal(withTableCellLabels(edited), edited, "running twice changes nothing");
  // A table whose first row is not a header row gets no labels (it keeps the sideways-scroll table on phones).
  const headless = "<table><tbody><tr><td>가</td><td>나</td></tr><tr><td>1</td><td>2</td></tr></tbody></table>";
  assert.equal(withTableCellLabels(headless), headless);
  assert.deepEqual(tableHeaderLabels([{ header: true, text: " 주차 " }, { header: true, text: "할\n일" }]), ["주차", "할 일"]);
  assert.equal(tableHeaderLabels([{ header: true, text: "월" }, { header: false, text: "매출" }]), null);

  // 굵은 글 뒤에 조사가 바로 붙는다 — 닫는 별표 앞이 괄호 · 따옴표 · % 면 화면과 파일에 별표가 그대로 보였다(2026-12-29 화면 점검, 예시 셋)
  for (const [line, bold] of [["취약한 때는 **개점 초기(개점 후 1~3개월)**입니다.", "개점 초기(개점 후 1~3개월)"], [`**6번 "어디서 보고 오셨나요?"**를 더합니다.`, `6번 "어디서 보고 오셨나요?"`], ["부차 목표인 **재구매율 25%**는 다릅니다.", "재구매율 25%"], [`핵심은**"맛"**이에요. **둘째**도 있어요.`, `"맛"`]] as Array<[string, string]>) {
    const drawn = await renderPlanMarkdown(line), strong = drawn.match(/<strong>([\s\S]*?)<\/strong>/)?.[1]?.replaceAll("&quot;", '"');
    assert.deepEqual([strong, drawn.includes("**")], [bold, false], line);
    assert.equal((lexPlanMarkdown(line)[0] as Tokens.Paragraph).tokens.find(token => token.type === "strong")?.raw, `**${bold}**`, `받는 파일도: ${line}`);
  }
  for (const line of ["별 두 개 ** 는 그대로", "2 ** 3 ** 4", "***둘 다***"]) assert.ok(!/<strong>\s|\s<\/strong>/.test(await renderPlanMarkdown(line)), line);
  // 계획서 글을 그리는 곳은 이 규칙이 든 분해기만 쓴다 — 따로 부른 곳은 별표와 물결(2~3곳)이 깨졌다
  assert.doesNotMatch(readFileSync(new URL("../components/delivery-document-preview.tsx", import.meta.url), "utf8"), /import \{ marked/);

  // 그래프의 글자는 그림 안에 있고 이웃과 겹치지 않는다 — 끝 이름표 '12개월차'의 '차'가 잘렸다(2026-12-29)
  for (const count of [6, 11, 12, 24]) for (const kind of ["monthly", "cumulative"] as const) {
    const svg = chartToSvg({ kind, title: "통장 잔고", points: Array.from({ length: count }, (_, index) => ({ label: `${index + 1}개월차`, value: (index - 3) * 1_000_000 })) } as ChartSpec);
    const labels = [...svg.matchAll(/<text x="([\d.]+)" y="280\.0"[^>]*>([^<]+)</g)].map(([, at, text]) => ({ at: Number(at), half: (text!.replace(/[0-9]/g, "").length * 12 + text!.replace(/[^0-9]/g, "").length * 7) / 2 }));
    assert.ok(labels.length >= 3, `${count}: 이름표를 읽었다`);
    for (const [index, one] of labels.entries()) { assert.ok(one.at + one.half <= 720 && one.at - one.half >= 0, `${count}달: 이름표가 그림 밖으로 나간다(${one.at} ± ${one.half})`); if (index) assert.ok(one.at - one.half >= labels[index - 1]!.at + labels[index - 1]!.half, `${count}달: 이웃 이름표와 겹친다`); }
  }

  // 6. Workspace summary steps.
  const split = splitCircledSteps("소량 굽는 안이에요. 운영 순서는 ① 단지 직장인이 몇 시에 사는지 확인 ② 원가 시험 ③ 네이버 플레이스에 가게 등록이에요.");
  assert.deepEqual(split, { intro: "소량 굽는 안이에요. 운영 순서예요.", steps: ["① 단지 직장인이 몇 시에 사는지 확인", "② 원가 시험", "③ 네이버 플레이스에 가게 등록"], outro: "" });
  // Real AI summary 2026-10-22 2nd check: advice after the last step is its own paragraph; the intro does not end on '는:'.
  const real = splitCircledSteps("메뉴는 말씀하신 식빵·소금빵 두 가지만, 한 개 4,500원으로 시작해요. 운영 순서는 ① 전날 반죽·발효 준비 ② 출근 시간 전에 굽기 ③ 아침 출근 시간대에 매장에서 판매 ④ 네이버 플레이스에 굽는 시간과 판매 요일 안내 ⑤ 매일 판매량과 남은 빵 기록이에요. 대표님 혼자, 주 10시간 안에서 운영하려면 매일 문을 열기보다 주 며칠 아침만 여는 방식부터 따져 보는 게 좋아요");
  assert.equal(real?.intro, "메뉴는 말씀하신 식빵·소금빵 두 가지만, 한 개 4,500원으로 시작해요. 운영 순서예요.");
  assert.equal(real?.steps.at(-1), "⑤ 매일 판매량과 남은 빵 기록");
  assert.equal(real?.outro, "대표님 혼자, 주 10시간 안에서 운영하려면 매일 문을 열기보다 주 며칠 아침만 여는 방식부터 따져 보는 게 좋아요.");
  assert.ok(!real?.intro.endsWith(":"));
  assert.equal(splitCircledSteps("단계 없는 설명이에요."), null);

  // 7. Chat edit example follows the plan's own price.
  assert.equal(editExamples(4500)[0], "가격을 5,000원으로 바꿔줘");
  assert.equal(editExamples(65000)[0], "가격을 72,000원으로 바꿔줘");
  assert.ok(!editExamples(null).some(text => text.includes("가격")), "no made-up price when the plan has none");
  assert.equal(editExamples("25000원")[0], "가격을 28,000원으로 바꿔줘", "대화 답은 '25000원' 글로 저장된다(r42)");
  console.log("document render: ranges, legacy tildes, Word/PDF output, Korean line breaks, table cells, phone card labels, summary steps and edit examples passed");
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
