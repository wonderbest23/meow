import { documentArrangement, partNumber, PLAN_BLUEPRINT } from "../plan-builder/blueprint";
import { coachFieldDisplay } from "../plan-builder/coach-presentation";
import { readCoach, type CoachField } from "../plan-builder/coach";
import { buildExecutiveSummary } from "../plan-builder/executive-summary";
import { overviewFields } from "../plan-builder/document-context";
import { withoutRepeatedSectionHeading } from "./document-section";
import type { FormField, PlanForm } from "./form-style";

/*
 * 계획서 파일을 정부 사업계획서 양식의 차례로 조립한다 — 내려받기(/api/plan/document)와 예시 굽기(bake-sample-files.mts)가 이것 하나를 쓴다.
 *   제목 띠 → □ 일반현황 → □ 목차 → □ 개요(요약) → 1. 문제 인식 → 2. 실현 가능성 → 3. 성장전략 → 4. 팀 구성 → 붙임
 * 대표가 혼자 쓰는 것('이번 주에 할 일' · 제목이 보낼 글이나 물어볼 말이라고 하는 덩어리)은 버리지 않고 '붙임'으로 옮긴다
 * (2026-12-27 사장님: "이번주에할일 같은게 계획서에 들어가는게맞는거야?" — 양식에는 '사업추진 일정'만 있다).
 * 표의 값은 저장된 답에서만 온다. AI 가 짐작한 값에는 '(제안)'을 붙이고, 없는 칸은 만들지 않는다.
 * 규칙 시험: scripts/rule-plan-form.test.ts
 */
export type PlanFormSection = { key?: string; chapterTitle?: string; sectionTitle?: string; markdown?: string };
type PlanSource = Parameters<typeof buildExecutiveSummary>[0];
export type PlanFormInput = {
  title: string; planType?: string; sections: readonly PlanFormSection[];
  business?: { name?: string; industry?: string; region?: string; stage?: string };
  /** 저장된 계획 — 있으면 답으로 요약 표를 채운다 */
  plan?: PlanSource | null;
  date: Date; sample?: boolean; review?: readonly string[];
};

const TITLE_KEYS = new Map(PLAN_BLUEPRINT.flatMap(chapter => chapter.sections.map(section => [section.title, `${chapter.id}/${section.id}`] as const)));
/** 양식에 있는 이름으로 — 시스템이 늘 같은 이름으로 다는 표 제목만 바꾼다 */
export const FORMAL_NAMES: Record<string, string> = {
  "숫자로 보면": "주요 지표", "가진 돈 나누기": "준비 예산 집행 계획", "12주 할 일": "사업추진 일정(12주)", "비슷한 곳과 가격": "비슷한 업체와 가격 조사",
  "찾은 자리": "입지 조사", "견적을 받기 전에 볼 시세": "시세 조사", "매달 볼 숫자": "월별 점검 지표", "먼저 확인할 가정": "확인할 가정과 기준",
};

type Block = { heading: string; level: number; lines: string[] };
/** 절을 소제목마다 나눈다. 코드(차트) 안의 '#'은 제목이 아니다 */
function splitBlocks(markdown: string): Block[] {
  const blocks: Block[] = [{ heading: "", level: 0, lines: [] }];
  let fenced = false;
  for (const line of markdown.split("\n")) {
    if (/^\s*(?:```|~~~)/.test(line)) fenced = !fenced;
    const heading = fenced ? null : line.match(/^(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/);
    if (heading) blocks.push({ heading: heading[2], level: heading[1].length, lines: [] });
    else blocks[blocks.length - 1].lines.push(line);
  }
  return blocks;
}
const filled = (lines: readonly string[]) => lines.some(line => line.trim());

/**
 * 붙임으로 가는 덩어리인가 — 덩어리는 쪼개지 않는다. 제목이 스스로 '이번 주에 할 일'이나 '그대로 보낼 글 · 물어볼 말'이라고 말할 때만 통째로 간다.
 * 그 밖의 상자 · 물음은 앞뒤 글이 가리키는 자리('아래 문구로 묻고')에 그대로 둔다. 표 · 차트 · 돈이 든 덩어리는 제목이 어떻든 계획 본문이다.
 * (2026-12-27 독립 대조 네 번: 글 모양을 보고 문장을 떼어 옮기면 결론 · 경고 · 월세 한도까지 딸려 가고, 본문의 말이 끊긴다. 철학자의 말도 바로 뒤 문장이 이 가게의 기준과 이어져 있어 본문에 둔다)
 */
const SCRIPT_NAME = new RegExp([
  "(?:이렇게|그대로)\\s(?:묻|물어|여쭤|말합)", "(?:에|에게|에는|에게는|께)\\s(?:이렇게|그대로)\\s읽",
  // '올립니다 · 보냅니다 · 씁니다'는 값 · 물건 · 돈에도 쓰는 말이라, 글을 올리고 보낸다고 할 때만
  "(?:글|말|문구|문자|메시지|안내문)[을를]?\\s(?:이렇게|그대로)\\s(?:올립|보냅|씁|남깁|읽)", "(?:보낼|물어볼|올릴|읽을|바로 쓸|그대로 쓸)\\s(?:글|말|문구|문자|질문)",
].join("|"));
function isSheet({ heading, lines }: Block): boolean {
  if (/^이번 주에 할 일/.test(heading)) return true;
  if (!SCRIPT_NAME.test(heading) || lines.some(line => /^\s*(?:\||```|~~~)|추가 정의 필요/.test(line))) return false;
  const quoted = lines.filter(line => /^\s*>/.test(line)), asked = lines.filter(line => /^\s*(?:[-*+]|\d+[.)])\s.*\?/.test(line));
  return (quoted.length > 0 || asked.length >= 3) && !lines.some(line => !/^\s*>/.test(line) && /\d\s*[천만억]*\s*원|%/.test(line));
}

const demote = (block: Block) => (block.heading ? `${"#".repeat(Math.min(6, Math.max(4, block.level + 2)))} ${FORMAL_NAMES[block.heading] ?? block.heading}\n\n` : "") + block.lines.join("\n").trim();
/** 돈은 한 꼴로 — '1500만원' · '15000000원' → '1,500만 원', '150000000원' → '1억 5,000만 원'. 세 자리 묶음이 아닌 쉼표('1,2만원' = 한두 만 원)와 '~'로 이은 수는 손대지 않는다 */
const amount = (value: string) => value.replace(/(\d억)\s*(?=\d)/g, "$1 ")
  .replace(/(?<![\d.,]|\d\s?[~\-–]\s?)(\d{1,3}(?:,\d{3})+|\d+)(\s*만)?\s*원/g, (all: string, digits: string, man: string | undefined, at: number, whole: string) => {
    const count = Number(digits.replace(/,/g, "")), tens = man ? count : count / 10_000;
    if (!man && (count < 1_000_000 || !Number.isInteger(tens))) return all;
    // 1억부터는 '1억 5,000만 원'. 앞에 이미 '억'이 있으면 그 뒤의 만 단위만 맞춘다
    const eok = /억\s*$/.test(whole.slice(0, at)) ? 0 : Math.floor(tens / 10_000), rest = tens - eok * 10_000;
    return `${eok ? `${eok.toLocaleString("ko-KR")}억${rest ? " " : ""}` : ""}${rest || !eok ? `${rest.toLocaleString("ko-KR")}만` : ""} 원`;
  }).replace(/(?<=\d\s?[~\-–]\s?)(\d{1,3}(?:,\d{3})+|\d+)만원/g, "$1만 원");
/** 답을 마크다운 표의 한 칸에 — 줄바꿈은 칸 안의 줄바꿈으로, 막대와 꾸밈 기호는 글자로 */
const inCell = (value: string) => value.split("\n").map(line => line.replace(/^\s*(?:[-*]|>|#+)\s+/, "").trim().replace(/[\\`*_[\]<>|~&]/g, "\\$&")).filter(Boolean).join("<br>");

/** 저장된 답 → 표의 값. 돈의 꼴 말고는 손님이 한 말을 고치지 않는다(말끝을 공문서처럼 바꾸면 '피겨요'가 '피깁니다'가 된다). 짐작한 값에는 '(제안)' */
function answers(plan: PlanSource | null | undefined) {
  const coach = plan ? readCoach(plan.answers) : null, fields = new Map((coach?.fields ?? []).map(field => [field.key, field]));
  const said = (key: CoachField["key"], guesses = true): string | null => {
    const field = fields.get(key), value = field?.value ? amount(coachFieldDisplay(field.value)).trim() : "";
    return !value || (!guesses && field!.basis !== "user") ? null : `${key === "hoursPerWeek" && /^\d/.test(value) ? "주 " : ""}${value}${field!.basis === "user" ? "" : " (제안)"}`;
  };
  let breakEven: string | null = null;
  // 사업 방향을 정리하며 AI 가 만든 한 문장이 있으면 그것(제안), 없으면 손님이 말한 그대로 — 한 장 요약처럼 줄이면 '술은 안 팔 거예요'가 사라진다
  const pitch = coach?.design?.identity?.pitch?.trim().replace(/\.$/, ""), summaryLine = pitch ? `${amount(pitch)} (제안)` : said("business");
  try {
    const summary = plan && coach ? buildExecutiveSummary(plan) : null, easy = summary?.easy;
    const guessed = (["price", "unitCost", "cost"] as const).some(key => fields.get(key) && fields.get(key)!.basis !== "user");
    // 하루 몫은 한 달 영업일로 나눈 값이라 며칠로 셈했는지 함께 적는다
    const how = [guessed && "제안한 값", easy?.perDay && `월 ${easy.days}일 영업`].filter(Boolean).join(" · ");
    if (easy) breakEven = `${easy.perDay ? `하루 ${easy.dailyBreakEven.toLocaleString("ko-KR")}` : `한 달 ${easy.breakEven.toLocaleString("ko-KR")}`}${easy.unit} (${how ? `${how}으로 ` : ""}계산)`;
  } catch { /* 실적 기록을 읽지 못하면 요약 표의 그 줄만 비운다 */ }
  return { said, breakEven, summaryLine };
}
const rows = (...list: Array<[string, string | null]>) => list.flatMap(([label, value]) => (value ? [`◦ ${label ? `${label}: ` : ""}${value}`] : [])).join("\n");

export function assemblePlanForm(input: PlanFormInput): { markdown: string; form: PlanForm } {
  const sections = input.sections.filter(section => section.markdown?.trim()).map(section => ({ ...section, name: section.sectionTitle || "본문", key: section.key ?? TITLE_KEYS.get(section.sectionTitle ?? "") ?? "" }));
  const { said, breakEven, summaryLine } = answers(input.plan);
  const industry = input.business?.industry?.trim();

  // ── 표 두 개: 일반현황 · 개요(요약)
  const status: FormField[] = [
    // 예시에는 지어낸 작성일을 적지 않는다
    ...overviewFields({ ...input.business, name: input.title }, input.planType, input.date).map(field => (input.sample && field.label === "작성일" ? { ...field, value: "예시 문서" } : field)),
    ...([["준비 예산", said("budget", false)], ["투입 시간", said("hoursPerWeek", false)]] as Array<[string, string | null]>).flatMap(([label, value]) => (value ? [{ label, value }] : [])),
  ];
  const summaryRows: FormField[] = [
    { label: "아이템 개요", value: summaryLine ?? "" },
    { label: "문제 인식\n(Problem)", value: rows(["", said("problem")], ["고객", said("customer")]) },
    { label: "실현 가능성\n(Solution)", value: rows(["상품", said("offer")], ["가격", said("price")], ["판매 방법", said("channel")], ["본전", breakEven]) },
    { label: "성장전략\n(Scale-up)", value: rows(["목표", said("goal")], ["준비 예산", said("budget")], ["월 고정비", said("cost")]) },
    { label: "팀 구성\n(Team)", value: rows(["대표 투입 시간", said("hoursPerWeek")], ["관련 경험", said("experience", false)]) },
  ].filter(row => row.value);
  const overview = summaryRows.length >= 3 ? [{ label: "명칭", value: input.title }, ...(industry ? [{ label: "범주", value: industry }] : []), ...summaryRows] : [];

  // ── 본문: 양식의 부분 → 절. 번호는 '1-1.'
  const sheets: Array<{ heading: string; text: string }> = [], body: string[] = [];
  const sectionText = (section: (typeof sections)[number]) => {
    const blocks = splitBlocks(withoutRepeatedSectionHeading(section.markdown!.trim(), section.name).trim()).filter(block => block.heading || filled(block.lines)), kept: Block[] = [];
    // 아래에 더 작은 제목이 딸린 제목은 옮기지 않는다 — 딸린 글이 주인을 잃는다. 옮기면 절이 비는 글도 그 자리에 둔다
    const goes = blocks.map((block, at) => isSheet(block) && !(blocks[at + 1]?.level > block.level)), empties = !blocks.some((block, at) => !goes[at] && filled(block.lines));
    let see: Block | null = null;
    blocks.forEach((block, at) => {
      if (goes[at] && !empties) {
        sheets.push({ heading: block.heading, text: block.lines.join("\n").trim() });
        // 가리키는 말은 글이 있던 자리에 남긴다
        const name = `붙임 ${sheets.length} 「${block.heading}」`;
        if (see) see.lines = [see.lines[0].replace(/ 참조$/, `, ${name} 참조`)];
        else kept.push(see = { heading: "", level: 0, lines: [`※ ${name} 참조`] });
        return;
      }
      see = null;
      kept.push(block);
    });
    return kept.map(demote).join("\n\n");
  };
  const parts = documentArrangement(input.planType), known = new Set(parts.flatMap(part => part.keys));
  const extra = [...new Set(sections.filter(section => !known.has(section.key)).map(section => section.chapterTitle || "본문"))]
    .map(title => ({ title, sub: undefined, numbered: true, keys: [] as string[], own: sections.filter(section => !known.has(section.key) && (section.chapterTitle || "본문") === title) }));
  for (const [index, part] of [...parts.map(part => ({ ...part, own: part.keys.flatMap(key => sections.filter(section => section.key === key)) })), ...extra].entries()) {
    const team = part.title.startsWith("팀 구성") ? ([["대표", said("hoursPerWeek", false)], ["관련 경험", said("experience", false)]] as Array<[string, string | null]>).filter(([, value]) => value) : [];
    if (!part.own.length && !team.length && !(overview.length && !part.numbered)) continue;
    // 번호는 화면과 같다 — 양식의 부분은 늘 1~4, 양식에 없는 장은 그 뒤로
    const number = partNumber(part.title) ?? index;
    body.push(part.numbered ? `## ${number}. ${part.title}${part.sub ? `_${part.sub}` : ""}` : `## □ ${part.title}`);
    if (team.length) body.push("#### 팀 구성(안)", `| 구분 | 내용 |\n| --- | --- |\n${team.map(([label, value]) => `| ${label} | ${label === "대표" ? `준비와 운영에 ${inCell(value!)}` : inCell(value!)} |`).join("\n")}`, "※ 지원사업에 낼 때는 대표자의 경력과 자격, 함께할 사람을 이 표에 더해 적습니다.");
    part.own.forEach((section, at) => body.push(`### ${part.numbered ? `${number}-${at + 1}. ` : ""}${section.name}`, sectionText(section)));
  }

  // ── 붙임
  if (sheets.length) body.push("## 붙임. 대표가 쓰는 실행 자료", ...sheets.flatMap((sheet, at) => [`### 붙임 ${at + 1}. ${sheet.heading}`, sheet.text]));
  if (input.review?.length) body.push("## 참고 사항", `직접 수정한 항목은 보존되어 있습니다. 최근 사업 정보와의 일치 여부를 확인해주세요: ${input.review.join(", ")}`);

  return {
    markdown: [`# ${input.title}`, ...body].join("\n\n"),
    form: {
      heading: /사업\s?계획서$/.test(input.title) ? input.title : `${input.title} 사업계획서`,
      notice: input.sample ? "어떤 계획서가 나오는지 보여 드리는 예시입니다. 실제 사업 판단에는 쓰지 마세요." : "확정 표시가 없는 시장 수치와 가정은 인터뷰, 계약서, 견적서 또는 공식 자료로 다시 확인해야 합니다.",
      status, overview,
    },
  };
}
