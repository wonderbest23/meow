import assert from "node:assert/strict";
import { renderPdf } from "../lib/delivery/document-renderer";
import { PAGE_HEIGHT, readPdf, squash } from "./read-files";

/*
 * 규칙 — 받는 PDF 의 글은 어떤 모양에 얼마나 길게 들어 있어도 종이 여백 안에 있고, 한 글자도 사라지지 않는다.
 * 왜(2026-12-27): 정부 양식의 개요(요약) 표를 쪽을 넘기지 않고 한 번에 그려, 답을 길게 쓴 사업은 표가 종이 아래로 나가 글이 소리 없이 잘렸다(답은 1,200자까지 쓸 수 있다).
 * 그 표만 고치지 않고 글이 들어가는 자리 모두를 짧은 글부터 아주 긴 글까지 넣어 본다.
 */
const LENGTHS = [20, 540, 1200, 3600];
/** 자리마다 다른 번호가 든 글 — 사라지거나 두 번 나오면 드러난다 */
const long = (length: number, tag: string) => { let out = ""; for (let at = 0; out.length < length; at += 1) out += `${out ? " " : ""}${tag}${at}번 동네 손님 이야기`; return out; };
const marks = (text: string) => squash(text).match(/[가-하]\d+번/g) ?? [];
const field = (label: string, value: string) => ({ label, value });
const FORM = { heading: "시험 사업계획서", notice: "확인해야 합니다.", status: [field("사업명", "시험"), field("업종", "카페")], overview: [field("명칭", "시험")] };
type Shape = { markdown?: string; form?: Partial<typeof FORM>; cover?: Array<ReturnType<typeof field>> };
const SHAPES: Record<string, (length: number) => Shape> = {
  "문단": length => ({ markdown: long(length, "가") }),
  "목록": length => ({ markdown: `- ${long(length, "가")}\n- ${long(length, "나")}\n  - ${long(length, "다")}` }),
  "번호 목록": length => ({ markdown: `1. ${long(length, "가")}\n2. ${long(length, "나")}` }),
  "상자": length => ({ markdown: `> ${long(length, "가")}\n>\n> - ${long(length, "나")}\n> - ${long(length, "다")}` }),
  "옮겨 쓸 글": length => ({ markdown: `\`\`\`\n${long(length, "가")}\n${long(length, "나")}\n\`\`\`` }),
  "표 한 칸": length => ({ markdown: `| 항목 | 내용 |\n| --- | --- |\n| 짧은 칸 | 짧음 |\n| 긴 칸 | ${long(length, "가")} |\n| 다음 칸 | ${long(60, "나")} |` }),
  "표 여러 칸": length => ({ markdown: `| 항목 | 내용 | 까닭 |\n| --- | --- | --- |\n${["가나", "다라", "마바"].map(([a, b]) => `| 줄 | ${long(length, a)} | ${long(length / 2, b)} |`).join("\n")}` }),
  "제목": length => ({ markdown: `### ${long(Math.min(length, 540), "가")}\n\n글입니다.\n\n#### ${long(Math.min(length, 540), "나")}\n\n글입니다.` }),
  "개요 표": length => ({ form: { overview: [field("명칭", "시험"), field("문제 인식\n(Problem)", `◦ ${long(length, "가")}\n◦ 고객: ${long(length, "나")}`), field("실현 가능성\n(Solution)", `◦ 상품: ${long(length, "다")}\n◦ 가격: 4,500원`), field("성장전략\n(Scale-up)", `◦ 목표: ${long(length, "라")}`)] } }),
  "일반현황": length => ({ form: { status: [field("사업명", long(Math.min(length, 1200), "가")), field("업종", long(Math.min(length, 1200), "나")), field("작성일", "2026. 12. 27."), field("지역", long(Math.min(length, 540), "다"))] } }),
  "제목 띠": length => ({ form: { heading: long(Math.min(length, 540), "가"), notice: long(Math.min(length, 540), "나") } }),
  "표지": length => ({ cover: [field("사업명", long(Math.min(length, 1200), "가")), field("업종", long(Math.min(length, 1200), "나"))] }),
  "목차": length => { const parts = Math.min(9, Math.ceil(length / 160)), each = Math.min(24, Math.ceil(length / 100)); return { markdown: Array.from({ length: parts }, (_, part) => [`## ${part + 2}. 장 ${part + 2}`, ...Array.from({ length: each }, (_, at) => `### ${part + 2}-${at + 1}. 절 이름\n\n글입니다.`)].join("\n\n")).join("\n\n") }; },
};

async function main() {
  const wrong: string[] = [];
  let files = 0, turned = 0;
  await Promise.all(Object.entries(SHAPES).flatMap(([name, make]) => LENGTHS.flatMap(length => [0, 18].map(async before => {
    const shape = make(length), form = { ...FORM, ...shape.form };
    const markdown = `# 시험\n\n## □ 개요(요약)\n\n${"앞글입니다.\n\n".repeat(before)}${shape.markdown ?? "글입니다."}\n\n끝 문장입니다.`;
    const { rows } = readPdf(await renderPdf([{ id: "a", title: "시험", type: "일반 사업계획서", versionLabel: "1", markdown }] as never, { title: "시험", sector: "", model: "일반 사업계획서", customer: "-", generatedAt: "2026-12-27T00:00:00.000Z", sample: false, ...(shape.cover ? { coverFields: shape.cover } : { form }) } as never));
    const at = `${name} ${length}자(앞글 ${before}줄)`, out = rows.filter(row => !/^- \d+ -$/.test(row.text) && (row.y > PAGE_HEIGHT - 60 || row.y < 40 || row.x < 50));
    files += 1; if (rows.at(-1)!.page > 1) turned += 1;
    if (out.length) wrong.push(`${at}: 여백 밖 ${out.length}줄`);
    // 글은 그린 차례대로 이어 붙이면 넣은 글이다 — 여러 칸짜리 표는 쪽마다 칸 차례로 나오므로 갈래(가 · 나 …)마다 본다
    const said = marks(`${form.heading}${form.notice}${[...form.status, ...form.overview, ...(shape.cover ?? [])].map(one => one.value).join("")}${shape.markdown ?? ""}`), seen = marks(rows.map(row => row.text).join(""));
    for (const tag of new Set(said.map(one => one[0]))) {
      const want = said.filter(one => one[0] === tag), got = seen.filter(one => one[0] === tag);
      // 제목은 목차에도 한 번 더 나온다(목차는 첫 줄만)
      const body = name === "제목" ? got.slice(-want.length) : got;
      if (body.join() !== want.join()) wrong.push(`${at}: '${tag}' 글이 ${want.length}토막 가운데 ${body.length}토막`);
    }
    if (!rows.some(row => row.text.includes("끝 문장입니다"))) wrong.push(`${at}: 뒤 글이 없다`);
    // 목차는 모든 절을 그 쪽 번호와 함께 싣는다
    if (name === "목차") for (const [heading] of markdown.matchAll(/(?<=^### )\d+-\d+\. 절 이름/gm)) {
      const spots = rows.filter(row => squash(row.text) === squash(heading)), listed = spots[0], real = spots.at(-1)!;
      const number = listed && rows.find(row => row.page === listed.page && Math.abs(row.y - listed.y) < 1 && row.x > listed.x + 100 && /^\d+$/.test(row.text))?.text;
      if (spots.length !== 2 || Number(number) !== real.page + 1) wrong.push(`${at}: 목차의 '${heading}' ${spots.length}번 · ${number}쪽(실제 ${real?.page + 1}쪽)`);
    }
  }))));
  assert.deepEqual(wrong.slice(0, 40), [], `종이 밖으로 나가거나 사라진 글 ${wrong.length}곳`);
  assert.ok(turned > files / 3, "쪽을 넘기는 경우가 시험에 들어 있다");
  console.log(`rule-file-inside-paper ok (자리 ${Object.keys(SHAPES).length}가지 · 파일 ${files}개)`);
}
main().catch(error => { console.error(error); process.exit(1); });
