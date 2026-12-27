import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import JSZip from "jszip";
import { renderDocx, renderPdf } from "../lib/delivery/document-renderer";
import { OFFICIAL_FORM } from "../lib/delivery/form-style";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { readPdf, squash, unescape } from "./read-files";

/*
 * 규칙 — 받는 파일에서 금액 · 수는 두 줄로 쪼개지지 않는다.
 * 왜(2026-12-27): 표 글자를 정부 양식 크기로 키우자 여덟 칸짜리 12개월 표의 누적이 '109,920,00 / 0원'으로, 판매가 '15 / 6'으로 갈라졌다. 읽는 사람은 다른 수로 읽는다.
 * 표가 몇 칸이든, 어떤 수가 들었든, 줄글 끝에 걸리든 마찬가지다. 모자라면 여백을 먼저 줄이고, 그래도 모자랄 때만 글자를 줄인다.
 */
const meta = { title: "시험", sector: "사업", model: "계획서", customer: "-", generatedAt: "2026-12-27T00:00:00.000Z", sample: false, coverFields: [{ label: "사업명", value: "시험" }] };
const document = (markdown: string) => [{ id: "a", title: "시험", type: "일반 사업계획서", versionLabel: "1", markdown: `# 시험\n\n## 1. 장\n\n${markdown}` }] as never;
const AMOUNT = /[-−]?\d[\d,.]*(?:[만억천] ?원|원|%|잔|건|명|개월|월)/g;
const amounts = (text: string) => [...text.matchAll(AMOUNT)].map(match => squash(match[0]));

const VALUES = ["329,760,000원", "-4,500,000원", "1,234만 원", "1억 2,345만 원", "93.2%", "2,353잔", "12개월", "34,320,000원", "156건"];
const HEADS = ["월", "판매", "매출", "변동비", "공헌이익", "고정비", "영업손익", "누적", "비고"];
const PROSE = "주민 20명에게 지난주에 산 요일과 잔 수를 묻고 공책에 적어 둡니다";
const table = (columns: number, prose: number) => {
  const cell = (row: number, at: number) => (at < prose ? PROSE : VALUES[(row * 4 + at) % VALUES.length]);
  return [HEADS.slice(0, columns), HEADS.slice(0, columns).map(() => "---"), ...Array.from({ length: 9 }, (_, row) => Array.from({ length: columns }, (_, at) => cell(row, at)))].map(cells => `| ${cells.join(" | ")} |`).join("\n");
};

/** 워드 글자의 폭 어림(글자 크기의 몇 배) — 숫자 0.55 · 쉼표 0.28 · 한글 1 */
const wide = (text: string) => [...text].reduce((sum, char) => sum + (/[,.]/.test(char) ? 0.28 : /[\u0000-\u024f]/.test(char) ? 0.55 : 1), 0);
async function docxSplits(bytes: Buffer): Promise<string[]> {
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string"), out: string[] = [];
  for (const [whole] of xml.matchAll(/<w:tbl>[\s\S]*?<\/w:tbl>/g)) {
    const widths = [...whole.matchAll(/<w:gridCol w:w="(\d+)"/g)].map(match => Number(match[1]));
    for (const [row] of whole.matchAll(/<w:tr[ >][\s\S]*?<\/w:tr>/g)) {
      let at = 0;
      for (const [cell] of row.matchAll(/<w:tc>[\s\S]*?<\/w:tc>/g)) {
        const span = Number(cell.match(/<w:gridSpan w:val="(\d+)"/)?.[1] ?? 1), width = widths.slice(at, at + span).reduce((sum, one) => sum + one, 0); at += span;
        const size = Number(cell.match(/<w:sz w:val="(\d+)"/)?.[1] ?? 20) / 2, pad = [...cell.matchAll(/<w:(?:left|right|start|end) w:type="dxa" w:w="(\d+)"/g)].reduce((sum, one) => sum + Number(one[1]), 0);
        const text = unescape([...cell.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>/g)].map(match => match[1]).join(" "));
        for (const amount of amounts(text)) if (wide(amount) * size * 20 + pad > width) out.push(`${amount} (칸 ${width}, 글자 ${size}pt)`);
      }
    }
  }
  return out;
}

async function main() {
  const split: string[] = [];
  let seen = 0, least = 99;
  const look = async (name: string, markdown: string) => {
    const { rows } = readPdf(await renderPdf(document(markdown), meta as never)), lines = rows.map(row => squash(row.text));
    for (const amount of new Set(amounts(markdown))) {
      const wanted = markdown.split("\n").reduce((sum, line) => sum + amounts(line).filter(one => one === amount).length, 0);
      const found = lines.reduce((sum, line) => sum + amounts(line).filter(one => one === amount).length, 0);
      seen += wanted; if (found < wanted) split.push(`PDF · ${name}: ${amount} ${wanted}곳 가운데 ${found}곳`);
    }
    least = Math.min(least, ...rows.map(row => row.size));
    split.push(...(await docxSplits(await renderDocx(document(markdown), meta as never))).map(one => `워드 · ${name}: ${one}`));
  };
  // 1) 두 칸에서 아홉 칸까지, 줄글 칸이 섞인 것까지
  for (let columns = 2; columns <= HEADS.length; columns += 1) for (const prose of [0, 1, 2]) if (prose < columns) await look(`${columns}칸(줄글 ${prose})`, table(columns, prose));
  // 2) 실제로 갈라졌던 표 — 여덟 칸 12개월 손익. 양식의 가장 작은 글자(9pt)보다 작아지지 않는다
  const real = ["| 월 | 판매 | 매출 | 변동비 | 공헌이익 | 고정비 | 영업손익 | 누적 |", "|---:|---:|---:|---:|---:|---:|---:|---:|", ...Array.from({ length: 12 }, (_, at) => `| ${at + 1}월 | 156 | 34,320,000원 | 2,340,000원 | 31,980,000원 | 4,500,000원 | 27,480,000원 | ${(27_480_000 * (at + 1)).toLocaleString("en-US")}원 |`)].join("\n");
  await look("12개월 손익", real);
  const { rows } = readPdf(await renderPdf(document(real), meta as never));
  assert.equal(rows.filter(row => row.text === "156").length, 12, "판매 수도 한 줄");
  for (const head of ["판매", "공헌이익", "영업손익"]) assert.ok(rows.some(row => row.text === head), `머리줄 '${head}'도 한 줄`);
  assert.ok(Math.min(...rows.map(row => row.size)) >= OFFICIAL_FORM.smallest, "양식의 가장 작은 글자");
  // 3) 줄글 어디에서 줄이 바뀌어도 — 앞말 길이를 한 자씩 늘려 모든 자리에 걸어 본다
  for (let length = 1; length <= 60; length += 1) await look(`줄글 ${length}자 뒤`, `${"가".repeat(length % 7 + 1)} ${"나 다라 ".repeat(Math.floor(length / 3))}${"마".repeat(length % 3 + 1)} 1,234만 원 그리고 12,345,678원(부가세 1,234,567원 포함)입니다.`);
  // 4) 띄어쓰기 없이 이어 쓴 긴 말 속의 수도 — 줄이 바뀌는 자리를 한 자씩 옮겨 본다
  for (let length = 24; length <= 56; length += 1) await look(`붙여 쓴 ${length}자 뒤`, `${"가".repeat(length)}1,234,567원${"나".repeat(12)}`);
  assert.deepEqual(split, [], `쪼개진 수 ${split.length}곳`);
  assert.ok(seen > 900, `본 수 ${seen}`); assert.ok(least >= 7, `가장 작은 글자 ${least}`);
  // 5) 구워 둔 예시 파일 — 금액이 조각난 줄('0원' · '원')이 없다. 표 한 칸에 처음부터 '800원'만 적힌 값은 그 칸 수만큼만 온전한 것으로 센다
  const pieces = (lines: string[], markdown: string) => {
    const whole = markdown.split("\n").flatMap(line => line.split("|")).map(squash), found = lines.map(squash).filter(line => /^(?:0{0,3}원|\d?0{1,2}원|,\d{3}원?)$/.test(line) && line !== "0원");
    return [...new Set(found)].filter(line => found.filter(one => one === line).length > whole.filter(one => one === line).length);
  };
  assert.deepEqual(pieces(["12,8", "00원", "800원", "800원"], "| 12,800원 | 800원 |"), ["00원", "800원"], "조각은 잡고, 적힌 칸보다 많은 800원도 잡는다");
  assert.deepEqual(pieces(["1,", "800원"], "한 세트에 800원이 더 들면 1,800원입니다."), ["800원"], "문장 속의 800원은 홀로 선 줄의 까닭이 되지 않는다");
  assert.deepEqual(pieces(["1,800원", "800원"], "| 1,800원 | 800원 |"), [], "처음부터 800원인 칸은 조각이 아니다");
  for (const name of ["banchan_easy", "coffee", "flower_fm", "flower_psst", "pilates"]) {
    const doc = SAMPLE_DOCS.find(one => one.id === `sample_${name}`)!;
    const lines = readPdf(readFileSync(new URL(`../public/samples/sample_${name}.pdf`, import.meta.url))).rows.map(row => row.text);
    assert.deepEqual(pieces(lines, Object.values(doc.sections).map(section => section.markdown).join("\n")), [], name);
  }
  console.log(`rule-file-amounts ok (수 ${seen}곳 · 가장 작은 글자 ${least}pt)`);
}
main().catch(error => { console.error(error); process.exit(1); });
