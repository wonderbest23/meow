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
 * 본문은 양식에 있는 것만 둔다. 대표가 혼자 쓰는 것(이번 주에 할 일 · 그대로 보낼 글 · 물어볼 말 · 용기를 주는 말)은 버리지 않고 '붙임'으로 옮긴다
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
    const heading = fenced ? null : line.match(/^(#{1,6})\s+(.+?)\s*#*$/);
    if (heading) blocks.push({ heading: heading[2], level: heading[1].length, lines: [] });
    else blocks[blocks.length - 1].lines.push(line);
  }
  return blocks;
}
const filled = (lines: readonly string[]) => lines.some(line => line.trim());

/** 채워야 할 자리를 알리는 상자 — 보낼 문구가 아니라 본문이다 */
const isNote = (line: string) => /^\s*>\s*(?:\*\*)?추가 정의 필요/.test(line);
/** 상자를 여는 글이 이만큼까지면 상자의 것으로 본다. 더 길면 계획을 설명하는 본문이다 */
const LEAD = 120;
/**
 * 덩어리가 통째로 대표 혼자 쓰는 자료인지 — 이번 주에 할 일, 물어볼 말 목록, 짧은 말로 여는 '그대로 보낼 글'('>' 상자).
 * 표나 그래프, 상자 밖 설명이 있는 덩어리는 계획 본문이다. 거기서는 상자만 떼어 간다(takeQuotes).
 */
function isWorkSheet(block: Block): boolean {
  if (/^이번 주에 할 일/.test(block.heading)) return true;
  if (block.lines.some(line => /^\s*(?:\|.*\|\s*$|```)/.test(line))) return false;
  const outside = block.lines.filter(line => line.trim() && !/^\s*>/.test(line)), items = outside.filter(line => /^\s*(?:[-*]|\d+[.)])\s/.test(line));
  if (items.length >= 3 && items.filter(line => /\?["”’']?\s*$/.test(line)).length >= items.length * 0.6) return true;
  return block.lines.some(line => /^\s*>/.test(line)) && !block.lines.some(isNote) && !items.length && outside.join(" ").length <= LEAD * Math.max(1, block.lines.join("\n").split(/\n\s*\n(?=[^>\n])/).length);
}
/** 철학자의 말로 여는 문단 · 마지막의 '오늘 …' 한마디 — 대표에게 건네는 말이라 계획 본문이 아니다. 결론을 말하다가 끌어온 말은 결론이 딸려 가므로 그 자리에 둔다 */
const isCheer = (paragraph: string) => /^[^.!?|>#]{0,40}『[^』]+』[^"“]{0,20}["“][^"”]+["”]\s*(?:이?라|하)?(?:고|는)\s/.test(paragraph.trim());
const isToday = (paragraph: string) => /^오늘(?=[은\s:]).{8,160}[.!?]$/.test(paragraph.trim()) && !paragraph.includes("\n");

/**
 * 표나 설명과 함께 있는 '그대로 읽을 문구'만 떼어 낸다. 상자를 여는 짧은 글('부동산에 이렇게 읽습니다.')은 문구와 함께 가고, 표와 나머지 글은 제자리에 남는다.
 * 돌려주는 stay 의 null 은 문구가 있던 첫 자리 — 붙임을 가리키는 말이 들어간다.
 */
function takeQuotes(lines: readonly string[]): { stay: Array<string | null>; title: string | null; text: string } | null {
  const stay: Array<string | null> = [], taken: string[] = [];
  let title: string | null = null, fenced = false;
  for (let at = 0; at < lines.length; at += 1) {
    if (/^\s*(?:```|~~~)/.test(lines[at])) fenced = !fenced;
    if (fenced || !/^\s*>/.test(lines[at]) || isNote(lines[at])) { stay.push(lines[at]); continue; }
    let from = stay.length;
    while (from > 0 && stay[from - 1] !== null && !stay[from - 1]!.trim()) from -= 1;
    let start = from;
    while (start > 0 && stay[start - 1]?.trim() && !/^\s*(?:\||[-*]\s|\d+[.)]\s|>|```|※)/.test(stay[start - 1]!)) start -= 1;
    const lead = stay.slice(start, from).join("\n").trim(), goes = lead && lead.length <= LEAD;
    if (goes) stay.length = start;
    if (!taken.length) {
      stay.push("", null, "");
      if (goes && /^[^.\n]{4,40}\.$/.test(lead)) title = lead.slice(0, -1); else if (goes) taken.push(lead, "");
    } else if (goes) taken.push(lead, "");
    for (; at < lines.length && /^\s*>/.test(lines[at]); at += 1) taken.push(lines[at]);
    taken.push("");
    at -= 1;
  }
  const tidy = stay.filter((line, at) => line !== "" || stay[at - 1] !== "");
  return taken.length && stay.some(line => line?.trim()) ? { stay: tidy, title, text: taken.join("\n").trim() } : null;
}

const demote = (block: Block) => (block.heading ? `${"#".repeat(Math.min(6, Math.max(4, block.level + 2)))} ${FORMAL_NAMES[block.heading] ?? block.heading}\n\n` : "") + block.lines.join("\n").trim();
/** 돈은 한 꼴로 — '1500만원' · '15000000원' → '1,500만 원' */
const amount = (value: string) => value.replace(/(?<![\d.,])([\d,]{7,})\s*원/g, (all, digits: string) => { const won = Number(digits.replace(/,/g, "")); return won >= 1_000_000 && won % 10_000 === 0 ? `${(won / 10_000).toLocaleString("ko-KR")}만 원` : all; })
  .replace(/(\d억)\s*(?=\d)/g, "$1 ").replace(/(?<![\d.,])([\d,]+)\s*만\s*원/g, (_, digits: string) => `${Number(digits.replace(/,/g, "")).toLocaleString("ko-KR")}만 원`);
/**
 * 대화에서 받은 '…해요' 말끝을 공문서의 '…합니다'로. 아는 말끝만 바꾸고, 모르는 말끝이 하나라도 있으면 글 전체를 그대로 둔다(틀린 말을 만들거나 말투를 섞지 않는다).
 * 받침이 있으면(받아요 · 있어요 · 좋아요) 모두 '받침 + 습니다'이고, 나머지는 이 표의 말끝으로 본다. 긴 말끝이 먼저다.
 */
const SPOKEN: ReadonlyArray<readonly [string, string]> = ("거예요 것입니다|이에요 입니다|예요 입니다|해요 합니다|돼요 됩니다|되어요 됩니다|도와요 돕습니다|나와요 나옵니다|들어와요 들어옵니다|봐요 봅니다|줘요 줍니다|둬요 둡니다|"
  + "만들어요 만듭니다|팔아요 팝니다|열어요 엽니다|늘어요 늡니다|덜어요 덥니다|모아요 모읍니다|물어요 묻습니다|골라요 고릅니다|달라요 다릅니다|몰라요 모릅니다|들어가요 들어갑니다|나가요 나갑니다|만나요 만납니다|비싸요 비쌉니다|"
  + "보내요 보냅니다|끝내요 끝냅니다|써요 씁니다|커요 큽니다|려요 립니다|여요 입니다|녀요 닙니다|겨요 깁니다|쳐요 칩니다|져요 집니다|지켜요 지킵니다|시켜요 시킵니다|춰요 춥니다|꿔요 꿉니다|나눠요 나눕니다|"
  + "키워요 키웁니다|채워요 채웁니다|비워요 비웁니다|세워요 세웁니다|배워요 배웁니다|구워요 굽습니다|쉬워요 쉽습니다|려워요 렵습니다|거워요 겁습니다|까워요 깝습니다|가벼워요 가볍습니다|쉬어요 쉽니다").split("|").map(pair => pair.split(" ") as [string, string]).sort((a, b) => b[0].length - a[0].length);
const hasFinal = (char: string) => { const at = char.charCodeAt(0) - 0xac00; return at >= 0 && at < 11172 && at % 28 !== 0 && at % 28 !== 8; };
export function formalEnding(text: string): string {
  if (/요\?/.test(text)) return text;
  let known = true;
  const out = text.replace(/([가-힣]+)요(?=[.!]?(?:\s|$))/g, (word, stem: string) => {
    if (/^.*[아어]$/.test(stem) && stem.length > 1 && hasFinal(stem.at(-2)!)) return `${stem.slice(0, -1)}습니다`;
    const hit = SPOKEN.find(([from]) => word.endsWith(from));
    if (!hit) { known = false; return word; }
    return word.slice(0, -hit[0].length) + hit[1];
  });
  return known ? out : text;
}

/** 저장된 답 → 표의 값. 짐작한 값에는 '(제안)' */
function answers(plan: PlanSource | null | undefined) {
  const coach = plan ? readCoach(plan.answers) : null, fields = new Map((coach?.fields ?? []).map(field => [field.key, field]));
  const said = (key: CoachField["key"], guesses = true): string | null => {
    const field = fields.get(key), value = field?.value ? formalEnding(amount(coachFieldDisplay(field.value)).trim()) : "";
    return !value || (!guesses && field!.basis !== "user") ? null : `${key === "hoursPerWeek" && /^\d/.test(value) ? "주 " : ""}${value}${field!.basis === "user" ? "" : " (제안)"}`;
  };
  let breakEven: string | null = null, summaryLine: string | null = null;
  try {
    const summary = plan && coach ? buildExecutiveSummary(plan) : null, easy = summary?.easy;
    if (easy) breakEven = `${easy.perDay ? `하루 ${easy.dailyBreakEven.toLocaleString("ko-KR")}` : `한 달 ${easy.breakEven.toLocaleString("ko-KR")}`}${easy.unit} (계산)`;
    const line = summary?.blocks[0]?.lines[0];
    // 한 문장이면 '…가게'로 끝맺고, 여러 문장이면 문장마다 '…입니다'
    summaryLine = line && line.basis !== "missing" ? `${amount(/[.!?]\s/.test(line.value) ? formalEnding(line.value).replace(/\.$/, "") : formalEnding(line.value.replace(/(?:이에요|예요|입니다)\.?$/, "")))}${line.basis === "proposal" ? " (제안)" : ""}` : null;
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
    ...overviewFields({ ...input.business, name: input.title }, input.planType, input.date),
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
  const sheets: Array<{ heading: string; from: string; text: string }> = [], cheers: string[] = [], body: string[] = [];
  const lastName = sections[sections.length - 1]?.name;
  const sectionText = (section: (typeof sections)[number]) => {
    const blocks = splitBlocks(withoutRepeatedSectionHeading(section.markdown!.trim(), section.name).trim()), kept: Block[] = [], moved: number[] = [];
    blocks.forEach((block, at) => {
      if (!block.heading && !filled(block.lines)) return;
      // 아래에 더 작은 제목이 딸린 제목은 옮기지 않는다 — 딸린 글이 주인을 잃는다
      const leaf = !(blocks[at + 1] && block.heading && blocks[at + 1].level > block.level);
      if (block.heading && leaf && blocks.length > 2 && isWorkSheet(block)) {
        sheets.push({ heading: block.heading, from: section.name, text: block.lines.join("\n").trim() });
        moved.push(sheets.length);
        return;
      }
      const quotes = takeQuotes(block.lines);
      if (quotes) {
        sheets.push({ heading: quotes.title ?? `그대로 쓸 글 — ${(FORMAL_NAMES[block.heading] ?? block.heading) || section.name}`, from: section.name, text: quotes.text });
        block = { ...block, lines: quotes.stay.map(line => line ?? `※ 붙임 ${sheets.length} 「${sheets[sheets.length - 1].heading}」 참조`) };
      }
      const paragraphs = block.lines.join("\n").split(/\n\s*\n/), stay = paragraphs.filter(paragraph => !isCheer(paragraph) && !(isToday(paragraph) && at === blocks.length - 1 && section.name === lastName));
      if (stay.length < paragraphs.length && filled(stay)) { cheers.push(...paragraphs.filter(paragraph => !stay.includes(paragraph))); kept.push({ ...block, lines: stay.join("\n\n").split("\n") }); }
      else kept.push(block);
    });
    const see = moved.map(at => `붙임 ${at} 「${sheets[at - 1].heading}」`);
    return [...kept.map(demote), ...(see.length ? [`※ ${see.join(", ")} 참조`] : [])].join("\n\n");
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
    if (team.length) body.push("#### 팀 구성(안)", `| 구분 | 내용 |\n| --- | --- |\n${team.map(([label, value]) => `| ${label} | ${label === "대표" ? `준비와 운영에 ${value}` : value} |`).join("\n")}`, "※ 지원사업에 낼 때는 대표자의 경력과 자격, 함께할 사람을 이 표에 더해 적습니다.");
    part.own.forEach((section, at) => body.push(`### ${part.numbered ? `${number}-${at + 1}. ` : ""}${section.name}`, sectionText(section)));
  }

  // ── 붙임
  if (cheers.length) sheets.push({ heading: "시작하는 대표님께", from: "", text: cheers.join("\n\n") });
  if (sheets.length) body.push("## 붙임. 대표가 쓰는 실행 자료", ...sheets.flatMap((sheet, at) => [`### 붙임 ${at + 1}. ${sheet.heading}`, sheet.text]));
  if (input.review?.length) body.push("## 참고 사항", `직접 수정한 항목은 보존되어 있습니다. 최근 사업 정보와의 일치 여부를 확인해주세요: ${input.review.join(", ")}`);

  return {
    markdown: [`# ${input.title}`, ...body].join("\n\n"),
    form: {
      heading: /사업\s?계획서$/.test(input.title) ? input.title : `${input.title} 사업계획서`,
      notice: input.sample ? "이 문서는 화면 검증용 가상 사례입니다. 실제 사업 판단에는 사용할 수 없습니다." : "확정 표시가 없는 시장 수치와 가정은 인터뷰, 계약서, 견적서 또는 공식 자료로 다시 확인해야 합니다.",
      status, overview,
    },
  };
}
