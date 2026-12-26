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

/** 덩어리를 이루는 조각 — 상자('>') · 물어볼 말 목록은 대표가 쓰는 글(work), 나머지는 계획 본문 */
type Piece = { lines: string[]; work: boolean; text: boolean };
const LISTED = /^\s*(?:[-*+]|\d+[.)])\s/, QUOTED = /^\s*>/, FENCE = /^\s*(?:```|~~~)/, ROW = /^\s*\|/;
/** 줄 → 조각. 빈 줄은 앞 조각에 붙여 두어, 이어 붙이면 처음 글이 된다 */
function piecesOf(lines: readonly string[]): Piece[] {
  const pieces: Piece[] = [];
  for (let at = 0; at < lines.length;) {
    const first = lines[at], from = at, plain = (line: string | undefined) => !!line?.trim() && ![LISTED, QUOTED, FENCE, ROW].some(kind => kind.test(line));
    let work = false, text = false;
    at += 1;
    if (!first.trim()) { if (pieces.length) { pieces[pieces.length - 1].lines.push(first); continue; } }
    else if (FENCE.test(first)) { while (at < lines.length && !FENCE.test(lines[at])) at += 1; at += 1; }
    // 상자 — '>' 없이 이어 쓴 다음 줄까지. '추가 정의 필요'는 채워야 할 자리를 알리는 본문이다
    else if (QUOTED.test(first)) { while (at < lines.length && (QUOTED.test(lines[at]) || plain(lines[at]))) at += 1; work = !lines.slice(from, at).some(line => /^\s*>\s*(?:\*\*)?추가 정의 필요/.test(line)); }
    else if (ROW.test(first)) { while (at < lines.length && ROW.test(lines[at])) at += 1; }
    else if (LISTED.test(first)) {
      // 같은 단계에서 기호가 바뀌면('-' ↔ '1.') 다른 목록이다
      const indent = first.search(/\S/), numbered = /^\s*\d/.test(first), same = (line = "") => LISTED.test(line) && (line.search(/\S/) > indent || /^\s*\d/.test(line) === numbered);
      while (at < lines.length && (same(lines[at]) || plain(lines[at]) || (!lines[at].trim() && same(lines[at + 1])))) at += 1;
      const items = lines.slice(from, at).join("\n").split(/\n(?=\s*(?:[-*+]|\d+[.)])\s)/);
      work = items.length >= 3 && items.every(item => item.includes("?"));
    } else { while (plain(lines[at])) at += 1; text = true; }
    pieces.push({ lines: lines.slice(from, at), work, text });
  }
  return pieces;
}
/** 바로 뒤의 글을 여는 말('부동산에 이렇게 묻습니다.' · '특약입니다.')이거나 그 이름표('**가게 앞 판**') — 한 줄이고 수가 없다. 그 밖의 문장은 계획을 말하는 본문이라 옮기지 않는다 */
const isOpener = (text: string) => /^(?:\*\*)?[^.!?\n\d*|]{2,40}(?<!다)(?:\*\*)?:?$/.test(text) || /^[^.!?\n\d]{2,60}[.:]?$/.test(text) && /이렇게|그대로|아래|다음|문자|문구|특약|질문|여쭤|읽|묻|물어|보냅|보낼|말합|남깁|올립/.test(text);

/** 철학자의 말로 여는 문단 · 마지막의 '오늘 …' 한마디 — 대표에게 건네는 말이라 계획 본문이 아니다. 결론을 말하다가 끌어온 말은 결론이 딸려 가므로 그 자리에 둔다 */
const isCheer = (paragraph: string) => /^[^.!?|>#]{0,40}『[^』]+』[^"“]{0,20}["“][^"”]+["”]\s*(?:이?라|하)?(?:고|는)\s/.test(paragraph.trim());
const isToday = (paragraph: string) => /^오늘(?:은|:)\s.{8,160}[.!?]$/.test(paragraph.trim()) && !paragraph.includes("\n");

/**
 * 대표가 혼자 쓰는 글(보낼 문구 · 물어볼 말)과 그것을 여는 말만 떼어 낸다. 표 · 차례 · 설명은 길이가 어떻든 제자리에 남는다.
 * 바로 앞의 짧은 설명('묻는 글입니다. 3주차에 올립니다.')은 본문에 두고 붙임에도 적는다 — 붙임만 펴도 어느 글인지 안다.
 * 남는 글이 없으면 덩어리가 통째로 그런 글이다(stay 가 빈 배열).
 */
function takeWork(lines: readonly string[]): { stay: string[]; title: string | null; text: string } | null {
  const pieces = piecesOf(lines), said = (piece: Piece) => piece.lines.join("\n").trim(), opens = pieces.map((piece, at) => piece.text && !!pieces[at + 1]?.work), goes = pieces.map((piece, at) => piece.work || (opens[at] && isOpener(said(piece))));
  if (!goes.some(Boolean)) return null;
  const stay = pieces.filter((piece, at) => !goes[at] && filled(piece.lines)), taken = pieces.filter((piece, at) => goes[at] || (opens[at] && said(piece).length <= 120));
  const opener = stay.length && taken[0].text && !stay.includes(taken[0]) ? said(taken[0]).replace(/[.:]$/, "") : null, title = opener && opener.length <= 40 ? opener : null;
  const join = (list: Piece[]) => list.map(piece => piece.lines.join("\n").trimEnd()).join("\n\n");
  return { stay: stay.length ? join(stay).split("\n") : [], title, text: join(title ? taken.slice(1) : taken) };
}

const demote = (block: Block) => (block.heading ? `${"#".repeat(Math.min(6, Math.max(4, block.level + 2)))} ${FORMAL_NAMES[block.heading] ?? block.heading}\n\n` : "") + block.lines.join("\n").trim();
/** 돈은 한 꼴로 — '1500만원' · '15000000원' → '1,500만 원'. 세 자리 묶음이 아닌 쉼표('1,2만원' = 한두 만 원)와 '~'로 이은 수는 손대지 않는다 */
const amount = (value: string) => value.replace(/(\d억)\s*(?=\d)/g, "$1 ")
  .replace(/(?<![\d.,]|\d\s?[~\-–]\s?)(\d{1,3}(?:,\d{3})+|\d+)(\s*만)?\s*원/g, (all, digits: string, man?: string) => {
    const count = Number(digits.replace(/,/g, "")), tens = man ? count : count / 10_000;
    return man || (count >= 1_000_000 && Number.isInteger(tens)) ? `${tens.toLocaleString("ko-KR")}만 원` : all;
  }).replace(/(?<=\d\s?[~\-–]\s?)(\d{1,3}(?:,\d{3})+|\d+)만원/g, "$1만 원");
/**
 * 대화에서 받은 '…해요' 말끝을 공문서의 '…합니다'로. 아는 동사의 말끝만 바꾼다 — 이름에 '요'를 붙인 답('연어요' · '장비 대여요')이나 모르는 말끝이
 * 하나라도 있으면 글 전체를 그대로 둔다(틀린 말을 만들거나 말투를 섞지 않는다). [말끝의 꼴, 바꾼 말끝]이고 앞의 것이 먼저다.
 */
const SPOKEN: ReadonlyArray<readonly [RegExp, string]> = ([
  ["(?<=[\\s할열될팔낼줄볼갈살둘쓸])거예요", "것입니다"], ["아니에요", "아닙니다"], ["이에요", "입니다"], ["(?<!(?<![가-힣])[가-힣]|집행유|생활도|전통도)예요|(?<=(?<![가-힣])[거저제뭐])예요", "입니다"], ["(?<=[가-힣]{2}|(?<![가-힣])(?:안|못|잘|다|더|정|권|전|원|통|편|향|변|구|취)?)해요", "합니다"], ["돼요|되어요", "됩니다"],
  // 받침이 한자 말에 없는 것(ㅆ · ㅎ · ㅈ · ㅍ …)이면 동사다: 있어요 · 좋아요 · 받아요. 한자 말에도 있는 받침(ㄱ · ㅁ · ㅂ)은 아는 말만
  ["(?<=[작담참남감삼잡좁뽑])아요|(?<=[적먹찍익식썩심넘숨품듬입접씹집])어요", "습니다"],
  ["(?<=만)들어요", "듭니다"], ["팔아요", "팝니다"], ["(?<![가-힣])열어요", "엽니다"], ["(?<=모)아요", "읍니다"], ["(?<![가-힣])물어요", "묻습니다"], ["골라요", "고릅니다"], ["(?<![가-힣])달라요", "다릅니다"], ["쉬어요", "쉽니다"], ["만나요", "만납니다"], ["비싸요", "비쌉니다"], ["보내요", "보냅니다"], ["끝내요", "끝냅니다"],
  ["(?<=들어|나|돌아|올라|찾아)가요", "갑니다"], ["(?<=나|들어|찾아|돌아|가져)와요", "옵니다"], ["봐요", "봅니다"], ["줘요", "줍니다"], ["둬요", "둡니다"], ["써요", "씁니다"], ["(?<![가-힣])커요", "큽니다"],
  ["(?<=[올내알열걸팔달돌살빌늘틀말몰질그다드흘버눌풀])려요", "립니다"], ["(?<=[보붙모쌓줄높먹울직섞쓰놓녹끓절숙덮])여요", "입니다"], ["(?<=다)녀요", "닙니다"], ["겨요", "깁니다"], ["쳐요", "칩니다"], ["져요", "집니다"], ["켜요", "킵니다"], ["춰요", "춥니다"], ["꿔요", "꿉니다"], ["눠요", "눕니다"],
  ["키워요", "키웁니다"], ["채워요", "채웁니다"], ["비워요", "비웁니다"], ["세워요", "세웁니다"], ["배워요", "배웁니다"], ["구워요", "굽습니다"], ["쉬워요", "쉽습니다"], ["려워요", "렵습니다"], ["거워요", "겁습니다"], ["까워요", "깝습니다"], ["벼워요", "볍습니다"], ["(?<![가-힣])도와요", "돕습니다"],
] as const).map(([from, to]) => [new RegExp(`(?:${from})$`), to] as const);
/** 한자 말에 있는 받침: 없음 · ㄱ · ㄴ · ㄹ · ㅁ · ㅂ · ㅇ */
const NOUN_FINALS = [0, 1, 4, 8, 16, 17, 21];
const verbStem = (char: string) => { const at = char.charCodeAt(0) - 0xac00; return at >= 0 && at < 11172 && !NOUN_FINALS.includes(at % 28); };
export function formalEnding(text: string): string {
  if (/요\?/.test(text)) return text;
  let known = true;
  const out = text.replace(/[가-힣]+요(?=[.!]?(?:\s|$))/g, (word, at: number) => {
    // '예요'는 받침 없는 말에만 붙는다 — '가죽공예요'는 '가죽공예' + '요'
    if (/예요$/.test(word) && word.length > 2 && (word.charCodeAt(word.length - 3) - 0xac00) % 28) { known = false; return word; }
    if (/[아어]요$/.test(word) && word.length > 2 && verbStem(word.at(-3)!)) return `${word.slice(0, -2)}습니다`;
    const before = text.slice(0, at), hit = SPOKEN.find(([from]) => from.test(before + word));
    // 수나 영어에 바로 붙은 말은 '…예요'만 안다
    if (!hit || (/[\dA-Za-z]$/.test(before) && !hit[1].endsWith("입니다"))) { known = false; return word; }
    return (before + word).replace(hit[0], hit[1]).slice(before.length);
  });
  return known ? out : text;
}
/** 답을 마크다운 표의 한 칸에 — 줄바꿈은 칸 안의 줄바꿈으로, 막대와 꾸밈 기호는 글자로 */
const inCell = (value: string) => value.split("\n").map(line => line.replace(/^\s*(?:[-*]|>|#+)\s+/, "").trim().replace(/[\\`*_[\]<>|~&]/g, "\\$&")).filter(Boolean).join("<br>");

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
    const guessed = (["price", "unitCost", "cost"] as const).some(key => fields.get(key) && fields.get(key)!.basis !== "user");
    if (easy) breakEven = `${easy.perDay ? `하루 ${easy.dailyBreakEven.toLocaleString("ko-KR")}` : `한 달 ${easy.breakEven.toLocaleString("ko-KR")}`}${easy.unit} (${guessed ? "제안한 값으로 계산" : "계산"})`;
    const line = summary?.blocks[0]?.lines[0];
    // 한 문장이면 '…가게'로 끝맺고, 여러 문장이면 문장마다 '…입니다'
    const formal = line && line.basis !== "missing" ? amount(formalEnding(line.value)).trim().replace(/\.$/, "") : null;
    summaryLine = formal && `${/[.!?]\s/.test(formal) ? formal : formal.replace(/(?<!것)입니다$/, "")}${line!.basis === "proposal" ? " (제안)" : ""}`;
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
      const alone = !!block.heading && leaf && blocks.length > 2, work = takeWork(block.lines);
      if (alone && (/^이번 주에 할 일/.test(block.heading) || work?.stay.length === 0)) {
        sheets.push({ heading: block.heading, from: section.name, text: block.lines.join("\n").trim() });
        moved.push(sheets.length);
        return;
      }
      if (work?.stay.length) {
        sheets.push({ heading: work.title ?? (/(?:이렇게|그대로)\s/.test(block.heading) ? block.heading : `그대로 쓸 글 — ${(FORMAL_NAMES[block.heading] ?? block.heading) || section.name}`), from: section.name, text: work.text });
        block = { ...block, lines: [...work.stay, "", `※ 붙임 ${sheets.length} 「${sheets[sheets.length - 1].heading}」 참조`] };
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
    if (team.length) body.push("#### 팀 구성(안)", `| 구분 | 내용 |\n| --- | --- |\n${team.map(([label, value]) => `| ${label} | ${label === "대표" ? `준비와 운영에 ${inCell(value!)}` : inCell(value!)} |`).join("\n")}`, "※ 지원사업에 낼 때는 대표자의 경력과 자격, 함께할 사람을 이 표에 더해 적습니다.");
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
