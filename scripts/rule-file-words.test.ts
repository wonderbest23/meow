import assert from "node:assert/strict";
import JSZip from "jszip";
import { renderDocx, renderPdf } from "../lib/delivery/document-renderer";
import { renderPlanMarkdown } from "../lib/plan-builder/markdown";

/*
 * 규칙 — 화면에 보이는 글은 받는 파일(PDF · 워드)에도 모두, 같은 차례로, 쪽 안에 있다.
 * 왜(2026-12-26): 실제 AI 카페 계획서 5쪽의 '부동산에 이렇게 읽습니다' 상자가 비어 있었다. 상자 안에 든 목록을 두 파일이 모두 건너뛰었고,
 * 사장님이 보기 전까지 아무 시험도 몰랐다. 한 모양만 고치지 않고 글의 모양을 서로 넣어 본 것을 모두 화면과 견준다.
 */
const meta = { title: "시험", sector: "사업", model: "계획서", customer: "-", generatedAt: "2026-12-26T00:00:00.000Z", sample: false, coverFields: [{ label: "사업명", value: "시험" }] };
const document = (markdown: string) => [{ id: "a", title: "시험", type: "일반 사업계획서", versionLabel: "1", markdown: `# 시험\n\n## 1. 장\n\n${markdown}` }] as never;

const PAGE_HEIGHT = 841.89, BOTTOM = 72;
type Row = { page: number; x: number; y: number; size: number; text: string };
type Box = { page: number; top: number; bottom: number };
/** PDF 를 읽는다 — 글자는 글꼴 표(ToUnicode)로 되돌리고, 상자는 왼쪽 굵은 줄(폭 3)로 찾는다. y 는 위에서부터 */
function readPdf(pdf: Buffer): { rows: Row[]; boxes: Box[] } {
  const raw = pdf.toString("latin1"), glyphs = new Map<string, string>();
  for (const [, from, to] of raw.matchAll(/<([0-9A-F]{4})>\s*<([0-9A-F]{4,8})>/g)) glyphs.set(from, Buffer.from(to, "hex").swap16().toString("utf16le"));
  const rows: Row[] = [], boxes: Box[] = [];
  [...raw.matchAll(/stream\r?\n([\s\S]*?)endstream/g)].map(match => match[1]).filter(body => /\/F1 [\d.]+ Tf/.test(body)).forEach((body, page) => {
    for (const [, size, x, y, hex] of body.matchAll(/\/F1 ([\d.]+) Tf .*? 1 0 0 1 ([\d.-]+) ([\d.-]+) Tm <([0-9A-F]*)> Tj/g)) {
      rows.push({ page, x: Number(x), y: PAGE_HEIGHT - Number(y), size: Number(size), text: (hex.match(/.{4}/g) ?? []).map(glyph => glyphs.get(glyph) ?? "?").join("") });
    }
    for (const [, y, height] of body.matchAll(/ rg [\d.]+ ([\d.-]+) 3\.00 ([\d.]+) re f Q/g)) boxes.push({ page, top: PAGE_HEIGHT - Number(y) - Number(height), bottom: PAGE_HEIGHT - Number(y) });
  });
  return { rows, boxes };
}
const unescape = (text: string) => text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&#39;|&apos;/g, "'").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const squash = (text: string) => text.replace(/\s+/g, "");
async function readDocx(bytes: Buffer): Promise<string> {
  const xml = await (await JSZip.loadAsync(bytes)).file("word/document.xml")!.async("string");
  return unescape([...xml.matchAll(/<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:br\/>|<\/w:p>/g)].map(match => match[1] ?? "\n").join(""));
}
/** 화면의 낱말 — '낱말12끝'처럼 하나뿐인 말만 센다 */
const words = (text: string) => squash(text).match(/낱말\d+끝/g) ?? [];

/* 글의 모양 — 안에 든 것을 받아 자기 모양으로 감싼다 */
let count = 0;
const word = () => `낱말${count += 1}끝`;
const indent = (text: string, first: string) => text.split("\n").map((line, at) => (at ? (line ? " ".repeat(first.length) + line : "") : first + line)).join("\n");
const quote = (text: string) => text.split("\n").map(line => (line ? `> ${line}` : ">")).join("\n");
const WRAPS: Array<[string, (inner: string) => string]> = [
  ["상자", quote],
  ["번호 목록", inner => `${indent(inner, "1. ")}\n${indent(word(), "2. ")}`],
  ["점 목록", inner => `${indent(inner, "- ")}\n${indent(word(), "- ")}`],
  ["말 뒤 목록", inner => `${indent(`${word()}\n\n${inner}`, "- ")}\n\n${indent(word(), "- ")}`],
];
const LEAVES: Array<[string, () => string]> = [
  ["문장", () => `${word()} 뒤에 **${word()}** 하나`],
  ["두 문단", () => `${word()}\n\n${word()}`],
  ["번호", () => `1. ${word()}\n2. ${word()}`],
  ["점", () => `- ${word()}\n- ${word()}`],
  ["안쪽 목록", () => `- ${word()}\n  - ${word()}\n  - ${word()}\n- ${word()}`],
  ["작은 제목", () => `#### ${word()}\n\n${word()}`],
  ["표", () => `| ${word()} | ${word()} |\n| --- | --- |\n| ${word()} | ${word()} |`],
  ["옮겨 쓸 글", () => `\`\`\`\n${word()}\n${word()}\n\`\`\``],
  ["줄 바꿈", () => `${word()}<br>${word()}  \n${word()}`],
];

async function main() {
  // 1) 모양을 두 겹까지 서로 넣어 본 것 모두 — 화면의 말이 두 파일에 빠짐없이, 같은 차례로
  const cases: Array<[string, string]> = [];
  for (const [leaf, make] of LEAVES) {
    cases.push([leaf, make()]);
    for (const [outer, wrap] of WRAPS) {
      cases.push([`${outer} > ${leaf}`, wrap(make())]);
      for (const [inner, wrapInner] of WRAPS) cases.push([`${outer} > ${inner} > ${leaf}`, wrap(wrapInner(make()))]);
    }
  }
  assert.ok(cases.length > 150, `${cases.length}가지`);
  const missing: string[] = [];
  for (const [name, markdown] of cases) {
    const screen = words(await renderPlanMarkdown(markdown));
    assert.ok(screen.length, `${name}: 화면에 글이 있다`);
    const { rows, boxes } = readPdf(await renderPdf(document(markdown), meta as never)), pdf = rows.map(row => row.text).join(""), docx = await readDocx(await renderDocx(document(markdown), meta as never));
    if (words(pdf).filter((one, at, all) => all.indexOf(one) === at).join() !== screen.join()) missing.push(`PDF · ${name}`);
    if (words(docx).join() !== screen.join()) missing.push(`워드 · ${name}`);
    for (const [file, text] of [["PDF", pdf], ["워드", docx]]) if (/<br|\?낱말|```|\*\*/.test(text)) missing.push(`${file} · ${name}: 글의 기호가 그대로 보임`);
    // 상자는 비어 있지 않고, 글은 상자 안에 있다
    for (const box of boxes) if (!rows.some(row => row.page === box.page && row.y > box.top && row.y < box.bottom)) missing.push(`PDF · ${name}: 빈 상자`);
  }
  assert.deepEqual(missing, [], `화면에는 있는데 파일에서 빠진 말 ${missing.length}곳`);

  // 2) 실제로 비었던 상자 — 물어볼 말 다섯 줄이 번호와 함께, 한 줄에 하나씩 상자 안에
  const asks = ["보증금과 월세가 얼마인가요?", "권리금이 있나요?", "관리비에는 무엇이 들어 있나요?", "수도와 배수가 있나요?", "간판은 어디에 달 수 있나요?"];
  const read = `부동산에 이렇게 읽습니다.\n\n> ${asks.map((ask, at) => `${at + 1}. ${ask}`).join("\n> ")}`;
  const { rows, boxes } = readPdf(await renderPdf(document(read), meta as never));
  assert.equal(boxes.length, 1);
  const inside = rows.filter(row => row.page === boxes[0].page && row.y > boxes[0].top && row.y < boxes[0].bottom);
  const lines = [...new Set(inside.map(row => row.y))].map(y => inside.filter(row => row.y === y).map(row => row.text).join(" ").replace(/\s+/g, " ").trim());
  assert.deepEqual(lines, asks.map((ask, at) => `${at + 1}. ${ask}`), "PDF 상자");
  const docxLines = (await readDocx(await renderDocx(document(read), meta as never))).split("\n").map(line => line.trim());
  for (const [at, ask] of asks.entries()) assert.ok(docxLines.includes(`${at + 1}. ${ask}`), `워드 상자: ${ask}`);

  // 3) 번호는 화면과 같은 수에서 시작한다 — 글 사이에 끼인 목록의 '3.'이 파일에서 다시 '1.'이 되지 않는다
  const later = "1. 첫째\n2. 둘째\n\n사이에 낀 글입니다.\n\n3. 셋째\n4. 넷째";
  assert.match(await renderPlanMarkdown(later), /start="3"/);
  assert.match(readPdf(await renderPdf(document(later), meta as never)).rows.map(row => `${row.text} `).join("").replace(/\s+/g, " "), /3\. 셋째 4\. 넷째/);
  assert.match(await readDocx(await renderDocx(document(later), meta as never)), /3\. 셋째\s+4\. 넷째/);
  // 0번부터 세는 목록도, 상자 안 표의 빈 칸도 화면과 같은 자리에 — 빈 칸을 빼면 다음 값이 앞 칸의 것으로 읽힌다
  const kept = "0. 영번\n1. 일번\n\n> | 가게 | 값 |\n> |---|---|\n> |  | 삼천원 |";
  for (const text of [readPdf(await renderPdf(document(kept), meta as never)).rows.map(row => `${row.text} `).join("").replace(/\s+/g, " "), (await readDocx(await renderDocx(document(kept), meta as never))).replace(/\s+/g, " ")]) { assert.match(text, /0\. 영번 1\. 일번/); assert.match(text, /가게 \| 값 - \| 삼천원/); }

  // 4) 상자가 어디서 시작하고 얼마나 길어도 — 글이 쪽 아래로 나가지 않고, 쪽마다 상자 안에 있다
  let crossed = 0;
  for (const long of [3, 12, 70]) for (let before = 0; before <= 44; before += 4) {
    const box = Array.from({ length: long }, (_, at) => `> ${at + 1}. ${word()} 하고 물어볼 말입니다.`).join("\n");
    const markdown = `${Array.from({ length: before }, (_, at) => `${at + 1}번째 줄입니다.`).join("\n\n")}\n\n이렇게 읽습니다.\n\n${box}\n\n끝입니다.`;
    const { rows: drawn, boxes: frames } = readPdf(await renderPdf(document(markdown), meta as never)), body = drawn.filter(row => /낱말\d+끝/.test(row.text));
    assert.equal(body.length, long, `${long}줄 상자, 앞에 ${before}줄`);
    if (frames.length > 1) crossed += 1;
    assert.equal(drawn.find(row => row.text.startsWith("이렇게 읽습니다"))?.page, frames[0].page, `상자를 여는 줄만 앞쪽에 남음: ${long}줄 · 앞 ${before}줄`);
    for (const row of body) {
      assert.ok(row.y <= PAGE_HEIGHT - BOTTOM, `쪽 아래로 나감: ${long}줄 · 앞 ${before}줄 · ${row.y}`);
      assert.ok(frames.some(frame => frame.page === row.page && row.y - row.size >= frame.top && row.y <= frame.bottom), `상자 밖에 그려짐: ${long}줄 · 앞 ${before}줄 · ${row.y}`);
    }
  }
  assert.ok(crossed > 5, "쪽을 넘는 상자가 시험에 들어 있다");
  console.log(`ok rule-file-words — ${cases.length}가지`);
}
main().catch(error => { console.error(error); process.exit(1); });
