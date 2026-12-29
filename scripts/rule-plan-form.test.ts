/*
 * 규칙: 사장님이 받는 계획서는 정부 사업계획서 양식의 모양이다 — 화면 · PDF · 워드가 같은 차례와 같은 번호를 쓴다.
 * (2026-12-27 사장님: "일반 AI에서 부탁한 디자인말고, 제대로된 정부 규격에 맞춘, 그리고 가독성높은 레이아웃" ·
 *  "이번주에할일 같은게 계획서에 들어가는게맞는거야?")
 *   ① 어느 종류든 모든 절이 네 부분에 꼭 한 번씩 들어간다
 *   ② 첫 쪽은 제목 띠 · 일반현황 · 목차, 그다음 개요(요약) → 1. 문제 인식 → 2. 실현 가능성 → 3. 성장전략 → 4. 팀 구성 → 붙임
 *   ③ 옮길 뿐 버리지 않는다 — 넣은 글은 모두 나온다. 혼자 쓰는 자료(이번 주에 할 일 · 제목이 보낼 글이나 물어볼 말이라고 하는 덩어리)는 통째로 붙임에만 있다
 *   ④ 표의 값은 저장된 답에서만. 짐작에는 '(제안)', 없는 칸은 만들지 않는다
 *   ⑤ 글자는 양식보다 작아지지 않는다(표 10pt · 가장 작은 글 9pt), 본문은 11pt 이상
 *   ⑥ 목차에 적힌 쪽에 그 제목이 있고, 긴 주소는 칸 밖(표 아래)에 다 남는다
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import type { Tokens } from "marked";
import { assemblePlanForm, FORMAL_NAMES } from "../lib/delivery/plan-form";
import { FORM, isTableName, OFFICIAL_FORM } from "../lib/delivery/form-style";
import { renderDocx, renderPdf, type BusinessDocument, type DocumentProjectMeta } from "../lib/delivery/document-renderer";
import { chaptersForType, documentArrangement, FORM_PARTS, partLabel, partNumber, PLAN_BLUEPRINT, PLAN_TYPE_SECTIONS } from "../lib/plan-builder/blueprint";
import { SAMPLE_DOCS } from "../lib/plan-builder/samples";
import { OLD_PLAN_DOCS } from "./old-plan-docs";
import { inlineText } from "../lib/delivery/block-lines";
import { createIntake } from "../lib/plan-builder/intake-core";
import { lexPlanMarkdown } from "../lib/plan-builder/markdown";
import { PAGE_HEIGHT, readDocx, readPdf, squash } from "./read-files";

const types = [undefined, "창업 초기 · 사업계획서", ...Object.keys(PLAN_TYPE_SECTIONS)];
const date = new Date("2026-12-27T03:00:00Z");

/* ① 모든 종류 · 모든 절이 한 번씩 */
for (const type of types) {
  const placed = documentArrangement(type).flatMap(part => part.keys);
  assert.equal(new Set(placed).size, placed.length, `${type}: 두 번 들어간 절이 있다`);
  for (const chapter of chaptersForType(type)) for (const section of chapter.sections) assert.ok(placed.includes(`${chapter.id}/${section.id}`), `${type}: '${section.title}'이 문서에서 빠진다`);
  const present = documentArrangement(type).map(part => part.keys.some(key => chaptersForType(type).some(chapter => chapter.sections.some(section => `${chapter.id}/${section.id}` === key))));
  assert.ok(present.slice(1, 4).every(Boolean), `${type}: 번호가 건너뛴다 — 문제 인식 · 실현 가능성 · 성장전략에는 늘 절이 있다`);
}
assert.deepEqual(FORM_PARTS.slice(1).map(part => part.title), [...OFFICIAL_FORM.parts], "부분 이름은 양식 그대로");
assert.deepEqual(FORM_PARTS.map(part => partNumber(part.title)), [null, 1, 2, 3, 4]);
assert.deepEqual(FORM_PARTS.map(part => partLabel(part.title)), ["개요(요약)", "1장 문제 인식", "2장 실현 가능성", "3장 성장전략", "4장 팀 구성"]);

/* ⑤ 크기 — 양식에서 잰 값과 견준다 */
assert.ok(FORM.title >= OFFICIAL_FORM.title && FORM.table >= OFFICIAL_FORM.tableBody && FORM.body >= 11 && FORM.leading >= 1.5);
assert.ok(Math.min(...Object.values(FORM).map(Number).filter(value => value > 2)) >= OFFICIAL_FORM.smallest, "가장 작은 글도 양식의 가장 작은 글보다 작지 않다");
assert.equal(FORM.grey, OFFICIAL_FORM.grey);

/* 표 이름과 문장 제목 */
for (const name of ["사업추진 일정(12주)", "입지 조사", "한 세트에 실제 남는 돈"]) assert.ok(isTableName(name), name);
for (const line of ["묶음 하나만 팝니다", "설비를 갖춘 자리만 봅니다", "얼마에 팔까요?"]) assert.ok(!isTableName(line), line);

const answer = (key: string, value: string, basis: string) => ({ key, value, basis, quote: basis === "user" ? value : "", messageId: "" });
const coach = (fields: unknown[]) => ({ __business_coach: { state: { version: "2026-09-07.2", revision: 1, stage: "startup", depth: "quick", ready: true, messages: [], fields } } });
const text: Record<string, string> = {
  "overview/summary": "퇴근길 손님에게 반찬 묶음을 팝니다.\n\n노자는 『도덕경』에서 \"천 리 길도 발밑 한 걸음에서 시작된다.\"라고 했습니다. 그 걸음은 값을 적는 일입니다.\n\n## 이번 주에 할 일\n\n1. 이웃 가게 세 곳의 값을 적습니다.\n2. 구청에 신고 업종을 묻습니다.\n\n## 숫자로 보면\n\n| 볼 것 | 숫자 |\n| --- | ---: |\n| 판매가 | 15,000원 |\n\n남는 돈은 대표님이 가져가기 전 값입니다.",
  "overview/problem": "## 산 반찬은 질립니다\n\n늘 같은 반찬이 아쉽습니다.\n\n## 비슷한 곳과 가격\n\n인터넷에서 찾은 값입니다.\n\n| 이름 | 찾은 값 | 출처 |\n| --- | --- | --- |\n| 가나찬 | 3,000원 | [예시](https://example.com/a-very-long-address/that-would-fill-the-cell?in=seoul&type=month) |\n| 다라찬 | 5,000원 | [예시둘](https://example.org/b) |",
  "market/products": "## 묶음 하나만 팝니다\n\n네 가지를 담습니다.\n\n### 담는 순서\n\n무거운 것부터 담습니다.",
  "strategy/distribution": "## 자리는 이렇게 봅니다\n\n설비를 갖춘 자리만 봅니다.\n\n## 자리를 계약하기 전에 부동산과 건물 주인에게 이렇게 묻습니다\n\n- 전에 음식을 팔던 자리인가요?\n- 관리비에 무엇이 들어 있나요?\n- 환기 시설이 있나요?\n\n계약서에 넣을 특약입니다.\n\n> 영업신고를 할 수 없으면 계약을 해제한다.",
  "summary/roadmap": "## 12주 할 일\n\n구청에 이렇게 묻습니다.\n\n> 어떤 업종으로 신고하나요?\n\n| 주차 | 할 일 |\n| --- | --- |\n| 1~2주 | 시험 조리를 합니다 |",
  "summary/executive": "## 지금 정할 것\n\n1. 자리를 정합니다.\n\n오늘은 이웃 반찬가게 세 곳의 값을 적습니다.",
};
const type = "일반 사업계획서";
const titleOf = new Map<string, string>(PLAN_BLUEPRINT.flatMap(chapter => chapter.sections.map(section => [`${chapter.id}/${section.id}`, section.title] as const)));
const sections = Object.entries(text).map(([key, markdown]) => ({ key, chapterTitle: "", sectionTitle: titleOf.get(key)!, markdown }));
const fields = [answer("business", "퇴근길 반찬 묶음을 파는 가게", "user"), answer("problem", "매일 반찬 만들 시간이 없음", "proposal"), answer("customer", "퇴근길 직장인", "user"), answer("offer", "반찬 4가지 묶음", "user"), answer("price", "15000원", "proposal"), answer("budget", "20000000원", "user"), answer("hoursPerWeek", "60시간", "user"), answer("experience", "주방 경력 3년", "proposal")];
const plan = { id: "p", title: "동네 반찬가게", planType: type, updatedAt: date.toISOString(), answers: coach(fields), sections: {} } as never;
const made = assemblePlanForm({ title: "동네 반찬가게", planType: type, sections, business: { industry: "반찬가게" }, plan, date });

/* ② 차례 */
assert.deepEqual(made.markdown.match(/^##? .+$/gm), ["# 동네 반찬가게", "## □ 개요(요약)", "## 1. 문제 인식 (Problem)_창업 아이템의 필요성", "## 2. 실현 가능성 (Solution)_창업 아이템의 개발 계획", "## 3. 성장전략 (Scale-up)_사업화 추진 전략", "## 4. 팀 구성 (Team)_대표자 및 팀원 구성 계획", "## 붙임. 대표가 쓰는 실행 자료"]);
assert.deepEqual(made.markdown.match(/^### .+$/gm), ["### 한눈에 보기", "### 1-1. 문제와 해결", "### 2-1. 상품·서비스", "### 2-2. 유통 전략", "### 3-1. 12주 할 일과 매달 볼 숫자", "### 3-2. 실행 요약", "### 붙임 1. 이번 주에 할 일", "### 붙임 2. 자리를 계약하기 전에 부동산과 건물 주인에게 이렇게 묻습니다"]);

/* ③ 버리지 않고, 혼자 쓰는 자료는 붙임에만 */
const plain = (markdown: string) => markdown.replace(/^#+ (?!붙임 \d).*$|^※ 붙임 \d.*$/gm, "").replace(/[\s|#>*-]/g, "");
/** 넣은 글의 줄이 모두 나온 글에 있는지(제목은 양식 이름으로 바뀔 수 있다) */
function keepsEverything(input: readonly { markdown?: string }[], output: string, name: string) {
  const all = plain(output);
  for (const section of input) for (const line of (section.markdown ?? "").split("\n")) {
    const heading = line.match(/^#+\s+(.+?)\s*#*$/);
    if (heading) assert.ok(output.includes(FORMAL_NAMES[heading[1]] ?? heading[1]), `${name}: 제목이 사라졌다 — ${line}`);
    else if (plain(line)) assert.ok(all.includes(plain(line).replace(/[.:]$/, "")), `${name}: 글이 사라졌다 — ${line}`);
  }
}
keepsEverything(sections, made.markdown, "시험 글");
const [body, appendix] = made.markdown.split("## 붙임. ");
for (const only of ["이웃 가게 세 곳의 값을 적습니다", "전에 음식을 팔던 자리인가요?", "계약서에 넣을 특약입니다", "> 영업신고를"]) assert.ok(!body.includes(only) && appendix.includes(only), `붙임에만 있어야 한다 — ${only}`);
assert.ok(body.includes("※ 붙임 1 「이번 주에 할 일」 참조") && body.includes("※ 붙임 2 「자리를 계약하기 전에 부동산과 건물 주인에게 이렇게 묻습니다」 참조"), "본문이 붙임을 가리킨다");
assert.ok(["천 리 길도", "그 걸음은 값을 적는 일입니다", "오늘은 이웃"].every(line => body.includes(line)), "용기를 주는 말은 뒤 문장이 가게의 기준과 이어져 있어 본문에 둔다");
assert.ok(body.includes("#### 사업추진 일정(12주)") && body.includes("시험 조리를 합니다"), "일정표는 본문에 남는다");
/*
 * 덩어리는 쪼개지 않는다 — 제목이 스스로 '이번 주에 할 일'이나 '그대로 보낼 글 · 물어볼 말'이라고 말할 때만 통째로 붙임에 가고, 나머지는 글자 하나까지 그 차례 그대로 본문에 있다.
 * (2026-12-27 독립 대조 네 번: 글 모양을 보고 문장을 떼어 옮기면 결론 · 경고 · 월세 한도까지 딸려 가고, '아래 문구로 묻고' 아래가 비었다)
 */
assert.ok(body.includes("구청에 이렇게 묻습니다.\n\n> 어떤 업종으로 신고하나요?\n\n| 주차 | 할 일 |"), "일정표 앞의 물을 말은 가리키는 말과 함께 그 자리에");
const split = (markdown: string) => { const [front, back = ""] = assemblePlanForm({ title: "가", planType: type, sections: [{ key: "strategy/distribution", sectionTitle: "유통 전략", markdown }], date }).markdown.split("## 붙임. "); return { front, back }; };
for (const [heading, block] of [
  ["결론", "> **이 가게는 지금 조건으로는 어렵습니다.** 월세를 낮춰야 합니다."], ["주의할 점", "계약 전에 봅니다.\n\n> 주의: 위반건축물이면 영업신고가 안 됩니다. 계약하지 않습니다."],
  ["검증할 가설", "아래 셋이 맞아야 문을 엽니다.\n\n1. 주민이 일주일에 두 번 오는가?\n2. 4,500원을 내는가?\n3. 혼자 80잔을 만들 수 있는가?"], ["원칙", "방문 손님에게는 팔지 않고 문자 주문만 받습니다.\n\n> 안녕하세요, 주문 부탁드립니다."],
  ["첫 실행 순서", "1. 공지를 올립니다. 사용할 문구는 다음과 같습니다.\n\n> 안녕하세요.\n\n2. 시간표를 정합니다."], ["월 고정비를 이렇게 맞춥니다", "부동산에 이렇게 읽습니다.\n\n> 관리비는 얼마인가요?"],
  ["지켜야 할 선", "앞 문단입니다.\n\n니체는 『우상의 황혼』에서 \"살아야 할 이유가 있는 사람은 거의 어떤 방식도 견딘다.\"라고 했습니다. 그래서 월세는 100만 원을 넘기지 않습니다.\n\n- 하루 25잔보다 적으면 멈춥니다."], ["C# 과외", "오늘은 이웃 학원 세 곳의 값을 적습니다."],
  // 제목은 보낼 글인데 표 · 차트 · 돈 · 채울 자리가 들었으면 계획이다
  ["손님에게 이렇게 말합니다", "값은 4,500원으로 정합니다.\n\n> 어서 오세요."], ["부동산에 이렇게 묻습니다", "| 볼 것 | 값 |\n| --- | --- |\n| 월세 | 100 |\n\n> 관리비는요?"], ["이 글을 그대로 올립니다", "> **추가 정의 필요** — 배달 지역"], ["값을 그대로 올립니다", "재료비가 오르면 그만큼 올립니다."],
] as const) assert.deepEqual([split(`앞글입니다.\n\n## ${heading}\n\n${block}\n\n## 다음\n\n뒷글입니다.`)].map(({ front, back }) => [front.includes(`#### ${heading}\n\n${block}\n\n#### 다음`), back]), [[true, ""]], `본문에 그대로 — ${heading}`);
for (const [heading, block] of [
  ["부동산에 이렇게 묻습니다", "- 용도가 무엇인가요?\n- 권리금이 있나요?\n- 환기가 되나요?\n\n특약입니다.\n\n> 영업신고를 할 수 없으면 해제한다."], ["이 글을 그대로 올립니다", "묻는 글입니다. 3~4주차에 올립니다.\n\n> 언제 사시나요?\n\n여는 글입니다.\n\n> 문을 엽니다. 커피 3,000원"],
  ["바로 쓸 문구 세 가지", "**가게 앞 판**\n\n> 오늘 저녁 반찬\n\n**소개글**\n\n> 동네 반찬가게입니다."], ["구청에 물어볼 말", "> 어떤 업종인가요?"],
] as const) {
  const { front, back } = split(`앞글입니다.\n\n## 자리\n\n아래 말로 묻습니다.\n\n## ${heading}\n\n${block}\n\n## 다음\n\n뒷글입니다.`);
  assert.ok(back.endsWith(`### 붙임 1. ${heading}\n\n${block}`), `통째로 붙임에 — ${heading}`);
  assert.ok(front.includes(`아래 말로 묻습니다.\n\n※ 붙임 1 「${heading}」 참조\n\n#### 다음`), `글이 있던 자리가 붙임을 가리킨다 — ${heading}`);
}
assert.match(split("앞글입니다.\n\n## 이번 주에 할 일\n\n1. 값을 봅니다.\n\n## 구청에 물어볼 말\n\n> 되나요?").front, /앞글입니다\.\n\n※ 붙임 1 「이번 주에 할 일」, 붙임 2 「구청에 물어볼 말」 참조\s*$/, "잇따라 옮긴 글은 한 줄로 가리킨다");
/* 만들어 돌린다 — 어떤 조각을 섞어도 덩어리는 통째로 한 자리에만, 이음새 하나 바뀌지 않고 있다 */
const PIECES: ReadonlyArray<(id: string) => string> = [
  id => `월세는 ${id}만 원까지만 씁니다.`, id => `보증금은 돌려받습니다 ${id}. 특약에 적습니다.`, id => `이 동네는 저녁에 사람이 많습니다 ${id}.\n그래서 저녁에 엽니다.`, id => `1. 값을 적습니다 ${id}.\n2. 글을 올립니다.\n3. 답을 셉니다.`, id => `| 볼 것 | 값 |\n| --- | --- |\n| 월세 | ${id}만 원 |`,
  id => `> **추가 정의 필요** — 배달 지역 ${id}`, id => `\`\`\`chart\n> ${id}\n\`\`\``, id => `> 안녕하세요. ${id} 자리를 보고 싶습니다.`, id => `> 첫 줄입니다 ${id}.\n이어 쓴 둘째 줄입니다.`, id => `- 음식을 팔던 자리인가요? ${id}\n- 관리비에 무엇이 드나요?\n- 환기가 되나요?`,
  id => `부동산에 이렇게 묻습니다 ${id}.`, id => `**가게 앞 판 ${id}**`, id => `아래 문자를 보냅니다 ${id}:`,
  id => `노자는 『도덕경』에서 "천 리 길도 발밑 한 걸음에서 시작된다."라고 했습니다. 그래서 ${id}주째에 다시 정합니다.`, id => `오늘은 이웃 가게 ${id}곳의 값을 적습니다.`,
];
const HEADINGS = ["자리 계약 전에", "결론", "월 고정비를 이렇게 맞춥니다", "문구를 정하는 기준", "예산을 이렇게 씁니다", "값을 이렇게 올립니다", "물건을 그대로 보냅니다", "숫자를 이렇게 읽습니다", "부동산에 이렇게 묻습니다", "이 글을 그대로 올립니다", "이번 주에 할 일"];
let state = 20261227; const pick = (count: number) => { state = (Math.imul(state, 1103515245) + 12345) >>> 0; return (state >>> 8) % count; };
const shapes = new Set<string>(), seen = { moved: 0, stayed: 0 };
for (let round = 0; round < 9000; round += 1) {
  const chosen = Array.from({ length: 1 + pick(6) }, () => pick(PIECES.length)), block = chosen.map((piece, at) => PIECES[piece](String(700000 + round * 10 + at))).join("\n\n"), at = pick(HEADINGS.length), heading = HEADINGS[at];
  const markdown = `앞글입니다.\n\n## ${heading}\n\n${block}\n\n## 다음\n\n뒷글입니다.`, { front, back } = split(markdown), moved = back !== "";
  assert.equal(moved ? back.split(block).length : front.split(`#### ${heading}\n\n${block}\n\n#### 다음`).length, 2, `덩어리가 쪼개지거나 두 번 나왔다 — ${heading}\n${block}`);
  assert.equal(front.includes(block), !moved);
  assert.equal(front.includes("※ 붙임 1 "), moved);
  if (at < 8) assert.ok(!moved, `계획을 말하는 글이 본문을 떠났다 — ${heading}`);
  if (at === HEADINGS.length - 1) assert.ok(moved, "이번 주에 할 일은 늘 붙임에");
  seen[moved ? "moved" : "stayed"] += 1; shapes.add(`${at}:${chosen}`);
}
assert.ok(shapes.size > 4000 && seen.moved > 700 && seen.stayed > 1000, `서로 다른 모양 ${shapes.size}가지 · ${JSON.stringify(seen)}`);
const lone = assemblePlanForm({ title: "가", planType: type, sections: [{ key: "overview/summary", sectionTitle: "한눈에 보기", markdown: "## 이번 주에 할 일\n\n1. 값을 적습니다." }], date });
assert.ok(lone.markdown.includes("값을 적습니다") && !lone.markdown.includes("붙임"), "옮기면 절이 비는 글은 그 자리에 둔다");
const fenced = assemblePlanForm({ title: "가", planType: type, sections: [{ key: "financials/expenses", sectionTitle: "비용", markdown: "앞글입니다.\n\n```chart\n# 제목이 아니다\n```\n\n뒷글입니다." }], date });
assert.ok(fenced.markdown.includes("```chart\n# 제목이 아니다\n```"), "코드 안의 #은 제목이 아니다");
const unknown = assemblePlanForm({ title: "가", planType: type, sections: [{ chapterTitle: "덧붙인 장", sectionTitle: "새 절", markdown: "본문입니다." }], date });
assert.ok(unknown.markdown.includes("## 5. 덧붙인 장") && unknown.markdown.includes("### 5-1. 새 절"), "양식에 없는 장도 뒤에 붙는다");

/* ④ 표의 값 */
const cell = (label: string, form = made.form) => [...form.status, ...form.overview].find(field => field.label.startsWith(label))?.value;
assert.equal(made.form.heading, "동네 반찬가게 사업계획서");
assert.equal(cell("준비 예산"), "2,000만 원");
assert.equal(cell("투입 시간"), "주 60시간");
assert.equal(cell("문제 인식"), "◦ 매일 반찬 만들 시간이 없음 (제안)\n◦ 고객: 퇴근길 직장인");
assert.match(cell("실현 가능성")!, /^◦ 상품: 반찬 4가지 묶음\n◦ 가격: 15,?000원 \(제안\)/);
assert.equal(cell("팀 구성"), "◦ 대표 투입 시간: 주 60시간", "짐작한 경력은 팀 구성에 적지 않는다");
assert.ok(!made.markdown.includes("주방 경력"), "짐작한 경력이 본문 표에도 없다");
/* 짐작한 값은 어느 칸에서나 '(제안)' — 칸마다 값 하나만 짐작으로 바꿔 본다. 돈은 '1,500만 원' 꼴이고, 그 밖에는 손님이 한 말 그대로다 */
const formOf = (list: unknown[], more: object = {}) => assemblePlanForm({ title: "가", planType: type, sections, plan: { id: "p", title: "가", planType: type, updatedAt: date.toISOString(), answers: { ...coach(list), ...more }, sections: {} } as never, date }).form;
const VALUES: Array<[string, string, string]> = [["business", "퇴근길 반찬 묶음을 파는 가게예요. 배달은 나중에 해요.", "퇴근길 반찬 묶음을 파는 가게예요. 배달은 나중에 해요."], ["problem", "반찬 만들 시간이 없어요", "반찬 만들 시간이 없어요"], ["customer", "퇴근길 직장인", "퇴근길 직장인"], ["offer", "반찬 4가지 묶음", "반찬 4가지 묶음"], ["price", "15000원", "15,000원"], ["channel", "당근마켓", "당근마켓"], ["goal", "6개월 안에 월 1500만원", "6개월 안에 월 1,500만 원"], ["budget", "1억5000만원", "1억 5,000만 원"], ["cost", "월 1400000원", "월 140만 원"]];
for (const [key, , shown] of VALUES) {
  const form = formOf(VALUES.map(([one, value]) => answer(one, value, one === key ? "proposal" : "user"))), cells = form.overview.flatMap(one => one.value.split("\n"));
  assert.deepEqual(cells.filter(line => line.includes("(제안)")).map(line => line.replace(/^◦ (?:[^:]{1,8}: )?/, "")), [`${shown} (제안)`], `짐작한 ${key}에만 '(제안)'`);
}
/* 답에 무엇이 들어 있어도(줄바꿈 · 막대 · 기호) 팀 표는 한 줄이고 글자가 그대로 있다 */
const MARKS = ["\n", "\n\n", " | ", "|", "\n- ", "\n1. ", " **", "* ", "_", "`", "<b>", " <br> ", "\\", "[", "](", "~", "~~", "#", "\n# ", "\n> ", "&amp;", "\n| --- | --- |\n", "3~5년 "];
for (let round = 0; round < 1500; round += 1) {
  const words = Array.from({ length: 2 + pick(5) }, (_, at) => `경력${round}가${at}`), said = words.map((word, at) => (at ? MARKS[pick(MARKS.length)] : "") + word).join("");
  const markdown = assemblePlanForm({ title: "가", planType: type, sections, date, plan: { id: "p", title: "가", planType: type, updatedAt: date.toISOString(), answers: coach([answer("experience", said, "user"), answer("hoursPerWeek", "60시간", "user")]), sections: {} } as never }).markdown;
  const tokens = lexPlanMarkdown(markdown), at = tokens.findIndex(token => token.type === "heading" && token.text === "팀 구성(안)"), grid = tokens.slice(at + 1).find(token => token.type !== "space") as Tokens.Table;
  assert.ok(grid.type === "table" && grid.rows.length === 2 && grid.rows.every(row => row.length === 2), `표가 깨졌다 — ${JSON.stringify(said)}`);
  const shown = inlineText(grid.rows[1][1].tokens, grid.rows[1][1].text), bare = (value: string) => value.replace(/\s+/g, "");
  assert.equal(bare(shown), bare(said.split("\n").map(line => line.replace(/^\s*(?:[-*]|>|#+)\s+/, "")).join("")), `글자가 달라졌다 — ${JSON.stringify(said)}`);
}
/* 돈은 꼴만 바꾸고 값은 바꾸지 않는다. '1,2만 원'(한두 만 원)처럼 세 자리 묶음이 아닌 쉼표는 손대지 않는다 */
const priceOf = (value: string) => formOf([answer("business", "가게", "user"), answer("problem", "없음", "user"), answer("price", value, "user"), answer("goal", "목표", "user")]).overview.find(one => one.label.startsWith("실현"))!.value.replace(/^◦ 가격: /, "");
for (const [said, shown] of [["100000000원", "1억 원"], ["150,000,000원", "1억 5,000만 원"], ["15000만원", "1억 5,000만 원"], ["2억5000만원", "2억 5,000만 원"], ["1억원", "1억원"], ["123,456,789원", "123,456,789원"], ["객단가 1,2만원", "객단가 1,2만원"], ["3,4만원 정도", "3,4만원 정도"], ["50,000,000~70,000,000원", "50,000,000~70,000,000원"], ["3~5만원", "3~5만 원"], ["1.5만원", "1.5만원"], ["10,5000만원", "10,5000만원"], ["1,500만원", "1,500만 원"], ["3억2000만원", "3억 2,000만 원"], ["$1,2만", "$1,2만"]]) assert.equal(priceOf(said), shown);
/** 글에 적힌 돈을 차례로 원으로 */
const worth = (value: string) => [...value.matchAll(/(?:([\d,]+)억\s*)?(?:([\d,.]+)\s*만\s*)?(?:([\d,.]+)\s*)?원/g)].map(([, eok, man, won]) => Number((eok ?? "0").replace(/,/g, "")) * 1e8 + Number((man ?? "0").replace(/,/g, "")) * 1e4 + Number((won ?? "0").replace(/,/g, "")));
for (let round = 0; round < 4000; round += 1) {
  const digits = pick(9), won = (1 + pick(999)) * 10 ** Math.min(6, digits), man = 1 + pick(99999), eok = 1 + pick(30), comma = (value: number) => value.toLocaleString("ko-KR"), gap = ["", " "][pick(2)];
  const forms = [`${won}원`, `${comma(won)}원`, `${man}만${gap}원`, `${comma(man)}만${gap}원`, `${eok}억${gap}${1 + man % 9999}만${gap}원`, `${eok}억${gap}원`], said = `${forms[pick(forms.length)]}에서 ${forms[pick(forms.length)]} 사이`;
  assert.deepEqual(worth(priceOf(said)), worth(said), `값이 달라졌다 — ${said} → ${priceOf(said)}`);
}
/*
 * 손님이 답한 말은 고치지 않는다 — 말끝을 공문서처럼 바꾸면 '피겨요'가 '피깁니다'가 되고 '붙입니다'에서 '입니다'를 떼면 '붙'이 남는다.
 * 이 저장소의 글에서 '○○를'로 쓰인 이름에 말끝을 하나씩 붙여 모두 넣어 본다.
 */
const nouns = new Set("장어 연어 방어 단어 광어 문어 북어 잉어 붕어 언어 영어 한국어 인어 청어 민어 활어 육아 유아 치아 배려 고려 염려 격려 우려 대여 참여 기여 소녀 손녀 자녀 남녀 스티커 비커 타워 샤워 파워 손해 이해 남해 동해 피해 새해 오해 방해 콜라 기와 장난감대여 정수기대여 한국타워 광어랑연어 가죽공예 공예 원예 도예 서예 수예 집행유예".split(" "));
for (const file of readdirSync("lib/plan-builder", { recursive: true, encoding: "utf8" })) if (/\.(?:ts|json)$/.test(file)) for (const [, noun] of readFileSync(`lib/plan-builder/${file}`, "utf8").matchAll(/([가-힣]{2,})를(?=[\s.,])/g)) nouns.add(noun);
assert.ok(nouns.size > 400, `이름 ${nouns.size}개`);
const shownAs = (value: string) => { const form = formOf([answer("business", value, "user"), answer("problem", value, "user"), answer("goal", "목표", "user")]); return ["아이템 개요", "문제 인식"].map(label => form.overview.find(one => one.label.startsWith(label))!.value.replace(/^◦ /, "")); };
const ENDINGS = ["요", "예요", "입니다", "를 붙입니다", "를 팔아요", "를 열 거예요", ""];
[...nouns, "피겨", "퍼니쳐", "매니져", "쌀겨", "댄써"].forEach((noun, at) => { const said = `${noun}${ENDINGS[at % ENDINGS.length]}`; assert.deepEqual(shownAs(said), [said, said]); });
for (const said of ["수집용 피겨요", "값을 낮춰 손님을 높입니다", "동네 카페예요. 저녁에 열어요", "배달도 하나요? 네, 해요", "카페를 열고 싶은데 술은 안 팔 거예요", "네일샵을 차리려고 했지만 지금은 출장만 해요", `동네 카페입니다. ${"커피와 빵을 팝니다. ".repeat(20)}끝`]) assert.deepEqual(shownAs(said), [said, said]);
/* AI 가 정리한 한 문장 소개가 있으면 그것을 '(제안)'으로 */
const pitched = (() => { const list = [answer("business", "카페", "user"), answer("problem", "없음", "user"), answer("goal", "목표", "user")], base = coach(list).__business_coach.state; return assemblePlanForm({ title: "가", planType: type, sections, date, plan: { id: "p", title: "가", planType: type, updatedAt: date.toISOString(), answers: { __business_coach: { state: { ...base, design: { identity: { pitch: "출근길 손님에게 커피를 파는 가게입니다." } } } } }, sections: {} } as never }).form.overview.find(one => one.label === "아이템 개요")?.value; })();
assert.equal(pitched, "출근길 손님에게 커피를 파는 가게입니다 (제안)");
/* 짐작한 값으로 셈한 본전은 그렇다고 적고, 하루 몫은 한 달 며칠로 나눴는지 적는다 */
const earned = (basis: string) => { const list = [answer("business", "동네 카페", "user"), answer("problem", "없음", "user"), answer("offer", "커피", "user"), answer("price", "4500원", "user"), answer("unitCost", "1200원", basis), answer("cost", "3800000원", "user"), answer("budget", "40000000원", "user"), answer("capacity", "대표 혼자 / 하루 120잔", "user")]; const state = { ...coach(list).__business_coach.state, business: { industry: "카페" } }; return formOf(list, { __business_coach: { state }, __business_intake: { state: createIntake(state as never, "startup", date.toISOString()) } }).overview.find(one => one.label.startsWith("실현"))!.value.split("\n").at(-1); };
assert.match(earned("user")!, /^◦ 본전: 하루 \d+잔 \(월 \d+일 영업으로 계산\)$/); assert.match(earned("proposal")!, /^◦ 본전: 하루 \d+잔 \(제안한 값 · 월 \d+일 영업으로 계산\)$/);
const blank = assemblePlanForm({ title: "가 사업계획서", planType: type, sections, date });
assert.deepEqual([blank.form.heading, blank.form.overview], ["가 사업계획서", []], "답이 없으면 요약 표를 만들지 않고, 이름을 두 번 붙이지 않는다");
assert.ok(!/undefined|null|NaN/.test(JSON.stringify([made, blank])));

async function main() {
  const font = readFileSync("public/fonts/NanumGothic-Regular.ttf");
  const meta = (form: DocumentProjectMeta["form"], title: string): DocumentProjectMeta => ({ title, sector: "", model: type, customer: "-", generatedAt: date.toISOString(), sample: false, form });
  const document = (title: string, markdown: string): BusinessDocument => ({ id: "plan", title, type, versionLabel: "초안", markdown });
  const files = [{ id: "시험 글", title: "동네 반찬가게", made, sections }, ...[...SAMPLE_DOCS, ...OLD_PLAN_DOCS].map(doc => {
    const title = doc.title.replace(/^샘플\s*·\s*/, ""), list = chaptersForType(doc.planType).flatMap(chapter => chapter.sections.map(section => ({ key: `${chapter.id}/${section.id}`, chapterTitle: chapter.title, sectionTitle: section.title as string, markdown: doc.sections?.[`${chapter.id}/${section.id}`]?.markdown ?? "" }))).filter(section => section.markdown.trim());
    return { id: doc.id, title, sections: list, made: assemblePlanForm({ title, planType: doc.planType, sections: list, business: { industry: doc.industry }, date, sample: true, plan: { id: doc.id, title, planType: doc.planType, updatedAt: date.toISOString(), answers: doc.answers as never, sections: doc.sections } }) };
  })];
  for (const file of files) {
    keepsEverything(file.sections, file.made.markdown, file.id);
    const { rows } = readPdf(await renderPdf([document(file.title, file.made.markdown)], meta(file.made.form, file.title), font));
    const pages = Array.from({ length: rows.at(-1)!.page + 1 }, (_, page) => rows.filter(row => row.page === page));
    const pageText = pages.map(page => page.map(row => row.text).join("\n"));
    assert.ok(pageText[0].includes("□ 일반현황") && pageText[0].includes("□ 목차"), `${file.id}: 첫 쪽에 일반현황과 목차`);
    /* ⑤ */
    for (const row of rows) {
      assert.ok(row.size >= OFFICIAL_FORM.smallest, `${file.id}: ${row.size}pt 는 양식의 가장 작은 글보다 작다 — ${row.text}`);
      assert.ok(/^- \d+ -$/.test(row.text) || (row.y <= PAGE_HEIGHT - 60 && row.x >= 50), `${file.id}: 종이 여백 밖 — ${row.text}`);
    }
    /* 제목만 쪽 끝에 남지 않는다 */
    pages.slice(0, -1).forEach((page, at) => { const last = page.filter(row => !/^- \d+ -$/.test(row.text)).at(-1)!; assert.ok(![FORM.chapter, FORM.chapterSub, FORM.section, FORM.caption, FORM.box].includes(last.size as never), `${file.id} ${at + 1}쪽 끝에 제목만 남았다 — ${last.text}`); });
    /* ⑥ 목차의 쪽 = 그 제목이 있는 쪽 */
    const headings = [...file.made.markdown.matchAll(/^### (.+)$/gm)].map(match => match[1]);
    const front = pages[0];
    for (const heading of headings) {
      const row = front.find(line => squash(heading).startsWith(squash(line.text)) && line.text.length > 3);
      assert.ok(row, `${file.id}: 첫 쪽 목차에 '${heading}'이 없다`);
      const page = Number(front.find(line => Math.abs(line.y - row.y) < 1 && /^\d+$/.test(line.text) && line.x > row.x)?.text);
      assert.ok(page > 1 && squash(pageText[page - 1]).includes(squash(heading)), `${file.id}: 목차의 '${heading}' ${page}쪽이 틀리다`);
      assert.ok(squash(front.filter(line => line.x === row.x).map(line => line.text).join("")).includes(squash(heading)), `${file.id}: 목차에서 이름이 잘렸다 — ${heading}`);
    }
    const word = await readDocx(await renderDocx([document(file.title, file.made.markdown)], meta(file.made.form, file.title), font));
    const wordText = squash(word);
    for (const heading of file.made.markdown.match(/^#{2,3} .+$/gm)!) assert.ok(wordText.includes(squash(heading.replace(/^#+ /, "").split("_")[0])), `${file.id}: 워드에 '${heading}'이 없다`);
    for (const url of file.made.markdown.match(/\]\((https?:[^)\s]+)\)/g) ?? []) {
      const host = new URL(url.slice(2, -1)).host;
      assert.ok(pageText.join("").includes(host) && wordText.includes(host), `${file.id}: 출처 ${host}가 사라졌다`);
    }
  }
  /* 화면 · 내려받기 · 예시 굽기가 한 곳을 쓴다 */
  const source = (path: string) => readFileSync(path, "utf8");
  for (const path of ["app/api/plan/document/route.ts", "scripts/bake-sample-files.mts"]) assert.match(source(path), /assemblePlanForm\(/, `${path}: 조립은 plan-form.ts 한 곳`);
  assert.match(source("app/plan/document/PlanDocumentBody.tsx"), /documentArrangement\(/);
  assert.match(source("app/plan/document/PlanDocumentBody.tsx"), /`\$\{partNumber\(part\.title\)\}-\$\{at \+ 1\}\.`/, "화면의 절 번호도 '1-1.'");
  console.log(`rule-plan-form: 종류 ${types.length}개의 모든 절이 네 부분에 한 번씩 · 파일 ${files.length}개의 차례 · 쪽수 · 글자 크기 · 붙임 확인`);
}
void main().catch(error => { console.error(error); process.exitCode = 1; });
