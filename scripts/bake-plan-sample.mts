/*
 * 손님용 완성 예시(lib/plan-builder/samples/*.ts)를 실제 AI 계획서에서 굽는다.
 *
 *   npx tsx scripts/bake-plan-sample.mts <plan.json> <가림표.json> <예시 id> <예시 이름> <내보낼 .ts> <머리말 한 줄>
 *
 * 계획서 글은 AI 가 쓴 그대로 둔다. 글에서 바꾸는 것은 셋뿐이다:
 *   ① 웹에서 찾은 표의 이름 · 출처 칸 — 실제 가게 이름 · 매물 주소를 가림표의 말로 바꾼다. 표에 없는 줄이 하나라도 있으면 굽지 않는다
 *   ② '○○○○년 ○월 ○일에 찾은 값' → '예시를 만들 때 찾은 값'
 *   ③ 가린 표 아래에 가렸다는 안내 한 줄(SAMPLE_MASK_NOTE)
 * 답(answers)은 화면이 읽는 둘(__business_intake · __business_coach)만 남기고, 그 안의 사업 이름은 예시 이름으로 맞춘다(홈페이지 · 유지보수가 같은 이름을 쓴다).
 * 가림표에는 실제 이름이 들어 있으므로 저장소에 올리지 않는다(이 저장소는 공개다). 꼴: { "rows": { "<원래 이름 칸>": ["<가린 이름>", "<출처 종류>"] }, "words": [["값 칸의 이름", "바꿀 말"]], "never": ["남으면 안 되는 말"] }
 * 규칙 시험: scripts/rule-sample-private.test.ts. 구운 뒤에는 npx tsx scripts/bake-sample-files.mts 로 PDF · 워드도 다시 굽는다.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { renderPlanMarkdown } from "../lib/plan-builder/markdown";
import { SAMPLE_MASK_NOTE } from "../lib/plan-builder/sample-id";

const [source, maskFile, id, title, out, how] = process.argv.slice(2);
if (!how) throw new Error("쓰는 법은 이 파일 머리말에 있다");
const { plan } = JSON.parse(readFileSync(source, "utf8")), mask = JSON.parse(readFileSync(maskFile, "utf8")) as { rows: Record<string, [name: string, source: string]>; words: Array<[string, string]>; never: string[] };

const masked = (markdown: string) => {
  const blocks = markdown.replace(/\d{4}년 \d{1,2}월 \d{1,2}일에 인터넷에서 찾은 값입니다\./g, "예시를 만들 때 인터넷에서 찾은 값입니다.").split("\n\n");
  return blocks.flatMap(block => {
    if (!block.startsWith("|") || !/\]\(https?:/.test(block)) return [block];
    const lines = block.split("\n").map(line => {
      if (!/\]\(https?:/.test(line)) return line;
      const [, name, value] = line.split("|").map(cell => cell.trim()), to = mask.rows[name];
      if (!to) throw new Error(`가림표에 없는 줄: ${name}`);
      return `| ${to[0]} | ${mask.words.reduce((text, [from, word]) => text.replaceAll(from, word), value)} | ${to[1]} |`;
    });
    return [lines.join("\n"), SAMPLE_MASK_NOTE];
  }).join("\n\n");
};

const sections = Object.fromEntries(await Promise.all(Object.entries(plan.sections as Record<string, { markdown: string; coachRevision?: number }>).map(async ([key, section]) => {
  const markdown = masked(section.markdown);
  return [key, { markdown, html: await renderPlanMarkdown(markdown), coachRevision: section.coachRevision ?? null }] as const;
})));
const KEPT = ["__business_intake", "__business_coach"], shown = title.replace(/^예시\s*·\s*/, "");
const answers = JSON.parse(JSON.stringify(Object.fromEntries(KEPT.map(key => [key, plan.answers[key]]))).replaceAll(plan.title, shown));
Object.assign(answers.__business_intake.state, { job: null, receipts: [] }); // 만들 때의 작업 번호는 예시에 쓸 데가 없다
const body = `// 자동 생성 파일(scripts/bake-plan-sample.mts) — 손으로 고치지 않는다. ${how}
// 글은 AI 가 쓴 그대로이고, 웹에서 찾은 표의 가게 이름 · 매물 주소와 찾은 날짜만 가렸다.

export const SAMPLE = ${JSON.stringify({ id, title, planType: plan.planType, sections }, null, 1)};

export const SAMPLE_ANSWERS: Record<string, Record<string, unknown>> = ${JSON.stringify(answers, null, 1)};
`;
for (const word of mask.never) if (body.includes(word)) throw new Error(`가려야 할 말이 남았다: ${word}`);
writeFileSync(out, body);
console.log(`${out} — ${Object.keys(sections).length}절 · ${body.length}자`);
