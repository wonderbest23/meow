import raw from "../../data/talk/common-base.json";
import { EXPLORE_TASK_DETAILS } from "../explore/task-details";
import type { DocSpec } from "../artifacts/types";
import { holidayLine } from "../facts/holidays";
import { standardCovered, standardsFor, type Standard } from "../facts/standards";
import { maskPii } from "./pii";

/*
 * 공통 기준 — 대화의 맨 위 한 곳. 모든 부탁을 '사업의 한 걸음'으로 보고, 쓰기 전에 네 가지를 나란히 놓는다:
 *   ① 하려는 것(누가 읽고 어디에 쓰나)  ② 우리 가게(말한 것 · 저장된 것 · 붙여 넣은 것)  ③ 어느 가게나 지킬 것(확인한 공식 조문)  ④ 찾은 곳(값 옆에 출처와 날짜)
 * 2026-12-27 사장님: "애초에 맨 위에 공통 기준을 사업이라는 메커니즘으로 … 내가 세세하게 수정해 주는 게 아니라 … 더 촘촘하게 병렬로 세우는 거지".
 *   앞서 사장님이 하나씩 짚은 것 — 리뷰 답글이 리뷰마다 달라야 한다 · 가격 조사에 어디서 찾았는지가 없다 · 근무표에 표준과 우리 가게 맞춤이 섞여 있다 — 은 일감마다의 흠이 아니라 이 네 가지 가운데 하나가 빠진 것이었다.
 *   ⓐ 규칙   COMMON_BASE_RULE — 지침(lib/talk/prompt.ts)의 역할 바로 다음. 모든 말에 쓴다
 *   ⓞ 읽기   readTalkJob(lib/talk/read-job.ts) — 이번 말이 어느 일인지 가장 싼 읽는 AI 가 뜻으로 고른다. 일감 버튼의 말이면 바로, 못 읽으면 표의 낱말로
 *   ⓑ 재료   commonBaseState — 이번 말이 표(data/talk/common-base.json)의 일이면 그 일의 네 가지를 상태 덩어리에 싣는다(app/api/talk/route.ts). 저장된 우리 가게 값도 ② 에 그대로 놓는다(shopLines)
 *   ⓒ 쓰는 쪽  commonBaseAsk — 문서 · 미니앱을 따로 쓰는 AI 는 대화를 보지 못한다. 같은 네 가지와 손님 말을 그대로 넘긴다(lib/artifacts/author.ts)
 *   ⓓ 확인   다 쓴 문서에 ④ 가 빠졌으면 코드가 붙이고(withCommonBase — 가게 안에서 쓰는 문서만), ③ 이 빠졌으면 종이가 아니라 대화로 사장님께 알린다(mustReminder)
 *   ⓔ 초안 지키기  draftTurn — 손님이 복사해 보내는 글이면 되풀이 거르기가 초안을 건드리지 않는다(lib/talk/engine.ts)
 * 새 일감은 표에 넣어야 시험이 통과한다. 일마다 다른 문장을 여기나 지침에 덧붙이지 않는다 — 표의 칸만 채운다. 규칙 시험: scripts/rule-common-base.test.ts
 */
export type CommonJob = {
  id: string; name: string;
  /** 일감 번호(lib/explore/tasks.ts) → 그 일을 부탁하는 말의 낱말 묶음 */ tasks: Record<string, string[][]>;
  /** 자기 길이 따로 있는 일(계획서 · 홈페이지 · 신청) — 재료를 싣지 않는다 */ flow?: true;
  /** 누가 어디에 쓰나 */ reader?: string;
  /** 손님이 복사해 밖으로 보내는 글 */ out?: true;
  /** 결과를 정하는 우리 가게 값 */ own?: string[];
  /** 붙여 넣은 것이 여럿일 때 */ each?: string;
  /** 어느 가게나 있는 표준 칸 */ form?: string[];
  /** data/facts/standards.json 의 id */ must?: string[];
  /** 찾아 온 값에 붙일 것 */ found?: string;
};
export const COMMON_JOBS: readonly CommonJob[] = (raw as unknown as { jobs: CommonJob[] }).jobs;
/** 제목에 이 말이 있으면 밖으로 내보이는 글이다 — 지킬 것을 다시 알리지 않는다('영수증 리뷰 이벤트 안내'에 장부 이야기) */
const OUT_TITLES = (raw as unknown as { outTitles: string[] }).outTitles;

export const COMMON_BASE_RULE = [
  "[공통 기준 - comes before every rule below about how to do a job] Every job here is one step in someone's business. Before you write, lay four things side by side and read them together, not one after another:",
  "① 하려는 것 - what they will do with this next, and who will read or use it. That decides the shape and the length.",
  "② 우리 가게 - what makes this shop itself: the saved facts, what they said in this conversation, what they pasted or attached. When they gave you several things (three reviews, two quotes), answer each on its own points; an answer that would fit another shop or another review just as well is missing ②.",
  "③ 어느 가게나 지킬 것 - what every shop must do for this job. Take it only from the state block or a source you looked up in this turn, never from memory as if it were checked.",
  "④ 찾은 곳 - every value you looked up keeps where it came from and its date right beside it.",
  "Keep ② and ③ visibly apart when both appear in a result, so they can tell what they chose from what they must do, and mention only what touches this job. If one missing fact would change the result, ask for that one and nothing else; otherwise go ahead and mark in a word what is not confirmed. Do all this silently: never name these four things or this standard, and do not lecture. Greetings, small talk and questions that have nothing to do with a business are answered as before.",
].join("\n");

/* ───────── 어느 일인가 ───────── */
const squash = (text: string) => text.replace(/\s+/g, "").toLowerCase();
export type JobHit = { job: CommonJob; task: string };
const wordCache = new Map<string, RegExp>();
/** 글에 그 낱말이 있나 — 띄어 써도 같은 낱말이다('근무 표'). 다만 앞 낱말의 끝과 뒤 낱말의 처음이 이어진 것은 아니다('병원 가야'는 원가가 아니다) */
function saysWord(text: string, word: string): boolean {
  let found = wordCache.get(word);
  if (!found) {
    const letters = [...squash(word)].map((letter) => letter.replace(/[^\p{L}\p{N}]/u, "\\$&"));
    wordCache.set(word, (found = new RegExp(`${letters.join("")}|(?<![\\p{L}\\p{N}])${letters.join("\\s*")}`, "iu")));
  }
  return found.test(text);
}
/** 이 말이 부탁하는 일 — 한 묶음의 낱말이 모두 들어 있으면 맞다. 여럿이면 낱말이 더 많이(길게) 맞은 쪽 */
export function jobOf(message: unknown): JobHit | null {
  const said = typeof message === "string" ? message : "";
  let best: (JobHit & { score: number }) | null = null;
  for (const job of COMMON_JOBS) for (const [task, groups] of Object.entries(job.tasks)) for (const words of groups) {
    if (!words.length || !words.every((word) => saysWord(said, word))) continue;
    const score = words.reduce((sum, word) => sum + squash(word).length, 0);
    if (!best || score > best.score) best = { job, task, score };
  }
  return best && { job: best.job, task: best.task };
}
/** 이어지는 말을 몇 마디 앞까지 볼까 — '공덕역 근처고 네 가지 묶음 15,000원이에요'는 앞말의 일(가격 조사)에 이어진 말이다 */
const LOOK_BACK = 3;
/** 읽는 AI 가 뜻으로 고른 것(lib/talk/read-job.ts) — task: 일감 번호, 표의 일이 아니면 null · shop: 누구 가게 일인가(버튼 말이면 없음). 읽지 않았거나 못 읽었으면 undefined */
export type ShopRead = "mine" | "new" | "other" | "none";
export type JobRead = { task: string | null; shop?: ShopRead } | undefined;
/** 이 차례의 일 — 읽는 AI 가 뜻으로 고른 것, 못 읽었으면 이번 말의 낱말, 그것도 없으면 바로 앞 몇 마디. said 는 이 대화에서 손님이 한 말(마지막이 이번 말) */
export function jobInPlay(said: readonly string[], read?: JobRead): (JobHit & { now: boolean }) | null {
  if (read) { const { task } = read, job = task ? COMMON_JOBS.find((item) => task in item.tasks) : undefined; return job && task ? { job, task, now: true } : null; }
  const named = jobOf(said.at(-1));
  if (named) return { ...named, now: true };
  for (let back = 1; back <= LOOK_BACK && back < said.length; back++) {
    const hit = jobOf(said[said.length - 1 - back]);
    if (hit) return { ...hit, now: false };
  }
  return null;
}
const ready = (hit: JobHit | null) => (hit && !hit.job.flow ? hit : null);

/* ───────── 네 가지 ───────── */
export const COMMON_BASE_HEAD = "[이 일의 공통 기준]";
const OUT_MARK = "밖으로 보내는 글";
const list = (items: readonly string[]) => items.join(" · ");
const mustRow = (row: Standard) => `- ${row.only ? `(${row.only}) ` : ""}${row.say} (${row.law} · 확인 ${row.checked})`;
const goal = (hit: JobHit) => `① 하려는 것 — ${list(EXPLORE_TASK_DETAILS[hit.task]?.get ?? [hit.job.name])}. ${hit.job.reader ?? ""}.`;
const outLine = (job: CommonJob) => (job.out ? [`${OUT_MARK} — 손님이 그대로 복사해 보낸다. 보낼 글만 한 덩어리로 두고, 근거 · 주의 · 물을 것은 글 밖에 짧게 적는다.`] : []);
/** 날짜가 걸리는 부탁(휴무 · 근무표 · 행사)에 바로 채울 수 있는 확인된 날 — '확인한 것만 쓰라'고만 하면 날짜가 통째로 빈다 */
const calendar = (today: string, said: readonly string[]) => { const line = holidayLine(today, said.slice(-SAID_LINES).join(" ")); return line ? [`${line}. 이 날에 관한 부탁이면 이 날짜로 채우고 바꿀 수 있다고 짧게 말한다.`] : []; };
type Look = { today: string; held?: ReadonlySet<string>; /** 읽는 AI 가 고른 일 */ read?: JobRead; /** 읽으려 했는데 못 읽은 차례(늦음 · 실패) */ missed?: boolean; /** 저장된 가게가 아닌 다른 가게의 일(lib/talk/business-line.ts aboutOtherShop) */ otherShop?: boolean; /** 손님이 앞서 말해 저장된 우리 가게 값(lib/talk/business.ts savedRows) */ shop?: readonly string[] };
/** ② 의 머리 — 다른 가게 일에 저장된 가게의 값을 섞지 않는다 */
const OWN_MIXED = "아래에는 손님 자기 가게 이야기도 섞여 있을 수 있다: 그 다른 가게에 대해 한 말만 그 가게의 사실로 쓰고, 손님 자기 가게의 메뉴 · 값 · 쉬는 날은 쓰지 않는다";
const OTHER_MIXED = "다른 가게에 대해 한 말은 우리 가게의 사실로 쓰지 않는다";
const OTHER_SHOP = "② 그 가게(저장된 사업이 아니라 손님이 이 대화에서 말한 다른 가게 — 저장된 사업의 이름 · 메뉴 · 값은 쓰지 않는다)";

/**
 * ② 의 값 — 무엇이 결과를 정하는지만 적고 값이 없으면 AI 는 앞 답을 따라 비워 둔다(2026-12-28 운영: 소개 글에 이름과 지역이 있는데 "말씀하신 적이 없어서 비워 뒀어요").
 * 값은 손님 말 그대로 둔다 — 이름 · 지역을 낱말 규칙으로 뽑아내지 않는다(뜻은 AI 가 읽는다). 규칙 시험: scripts/rule-saved-shop-used.test.ts
 */
const shopLines = (shop: readonly string[]) => (shop.length ? [
  "저장된 값(손님이 앞서 직접 말해 둔 것) — 필요한 칸은 여기서 찾아 채운다. 가게 이름 · 지역처럼 긴 문장 속에 있는 것도 꺼내 쓴다. 여기 있는 것을 두고 '말씀하신 적이 없다'고 하지 않는다. 앞 답이 비워 두었어도 이번에는 채운다. 이 대화에서 한 말이 이 값과 다르면 새 값을 쓴다. 이 가게가 아닌 다른 가게(새로 여는 다른 가게도)의 일이면 쓰지 않는다.",
  // 한 줄에 하나 — 소개 글 속 줄바꿈이 이 칸의 머리글('밖으로 보내는 글')처럼 읽히지 않게
  ...shop.map((row) => `- ${row.replace(/\s+/g, " ").trim()}`),
] : []);
/**
 * 못 읽은 차례의 ③ — 확인한 줄을 모두, 어느 일의 것인지와 함께. 고르는 것은 답하는 AI 다(뜻은 AI 가 읽고 코드는 근거를 댄다).
 * ① · ② · ④ 는 지침(COMMON_BASE_RULE)만으로도 할 수 있지만 ③ 은 '상태 덩어리에 있는 것만 쓰라'고 해 두어서, 칸이 비면 아는 것도 말하지 못한다.
 * 2026-12-28 운영 첫 마디: 읽기가 2.5초에 끊기고 '알바 구하는 글'은 표의 낱말에도 없어 칸이 비었다 — 시급 10,500원에 "금액을 제가 확인하지 못했어요"
 */
function missedMust(said: readonly string[], look: Look): string[] {
  const names = new Map<string, string[]>();
  for (const job of COMMON_JOBS) for (const id of job.must ?? []) names.set(id, [...(names.get(id) ?? []), job.name]);
  return standardsFor([...names.keys()], look.today, look.held, said).map((row) => mustRow(row).replace(/^- /, `- [${list(names.get(row.id)!)}] `));
}
const MISSED_HEAD = "③ 어느 가게나 지킬 것(공식 조문을 확인한 줄) — 이번 말이 어느 일인지 미리 알아보지 못했다. 이번 말이 아래 [일]을 맡기는 말이면 그 일의 줄만 쓰고, 아니면 이 줄들은 없는 것으로 본다";

/** 상태 덩어리에 싣는 칸 — 표의 일이 아니면 빈 글(범용 대화는 예전 그대로) */
export function commonBaseState(said: readonly string[], look: Look): string {
  const hit = ready(jobInPlay(said, look.read));
  const missed = look.missed ? missedMust(said, look) : [];
  if (!hit) return missed.length ? [`${COMMON_BASE_HEAD} ${MISSED_HEAD}.`, ...missed, ...calendar(look.today, said)].join("\n") : "";
  const { job } = hit, must = standardsFor(job.must ?? [], look.today, look.held, said);
  return [
    `${COMMON_BASE_HEAD} ${job.name} — 쓰기 전에 아래 네 가지를 나란히 놓고 함께 본다. ${missed.length ? "낱말로 짐작한 일이라, 이번 말이 이 일이 아니면 ③ 만 본다." : "이번 말이 이 일이 아니면 이 칸은 없는 것으로 본다."}`,
    goal(hit),
    `${look.otherShop ? OTHER_SHOP : "② 우리 가게"} — 결과를 정하는 것: ${list(job.own ?? [])}. ${look.otherShop ? "말한 것은" : "말했거나 저장된 것은"} 그대로 쓰고 다시 묻지 않는다.${job.each ? ` ${job.each}.` : ""}`,
    ...(look.otherShop ? [] : shopLines(look.shop ?? [])),
    ...(job.form ? [`표준 칸 — ${list(job.form)}`] : []),
    ...(missed.length ? [`${MISSED_HEAD}.`, ...missed] : must.length ? ["③ 어느 가게나 지킬 것(공식 조문을 확인한 줄 — 이 일에 닿는 것만 쓴다)", ...must.map(mustRow)] : ["③ 어느 가게나 지킬 것 — 확인해 둔 줄이 없다. 법 · 규정을 말하려면 이번에 찾은 곳을 댄다."]),
    ...(job.found ? [`④ 찾은 곳 — ${job.found}.`] : []),
    ...calendar(look.today, said),
    ...outLine(job),
  ].join("\n");
}
/** 상태 덩어리에서 다시 읽는다 — 손님이 복사해 보내는 글을 쓰는 차례인가 */
export function draftTurn(state: string): boolean {
  const at = state.indexOf(COMMON_BASE_HEAD);
  return at >= 0 && state.slice(at).includes(`\n${OUT_MARK}`);
}

/* ───────── 문서 · 미니앱을 쓰는 쪽 ───────── */
export type FoundSource = { title: string; url: string; snippet?: string };
export type CommonBaseInput = Look & { /** 이 대화에서 손님이 한 말 */ said: readonly string[]; /** 이번 차례에 찾은 곳 */ found?: readonly FoundSource[] };
/** 손님 말 — 마지막 몇 마디를 그대로(한 마디가 길어도 자르는 곳은 넉넉히: 붙여 넣은 리뷰 · 견적이 여기 있다) */
const SAID_LINES = 6, SAID_MAX = 1500, FOUND_MAX = 10;
const flat = (text: string, max: number) => text.replace(/\s+/g, " ").trim().slice(0, max);
const siteOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };
const koreanDay = (day: string) => { const [year, month, date] = day.split("-").map(Number); return `${year}년 ${month}월 ${date}일`; };

/** 작성자에게 넘기는 네 가지 — 사업 값(②의 저장된 것)은 '사업 메모' 칸으로 따로 간다 */
export function commonBaseAsk(input: CommonBaseInput): string {
  const hit = ready(jobInPlay(input.said, input.read));
  const lines = input.said.slice(-SAID_LINES).map((line) => maskPii(line).trim().slice(0, SAID_MAX)).filter(Boolean);
  const found = [...(input.found ?? [])].sort((a, b) => Number(Boolean(b.snippet)) - Number(Boolean(a.snippet))).slice(0, FOUND_MAX);
  const must = hit ? standardsFor(hit.job.must ?? [], input.today, input.held, input.said) : [], missed = input.missed ? missedMust(input.said, input) : [];
  return [
    ...(hit ? [goal(hit)] : []),
    ...(lines.length ? [`${input.otherShop ? OTHER_SHOP : "② 우리 가게"} — 손님이 이 대화에서 한 말(그대로 · 맨 끝이 이번 부탁)${input.otherShop ? `. ${OWN_MIXED}` : lines.length > 1 ? `. ${OTHER_MIXED}` : ""}${hit?.job.own ? ` · 결과를 정하는 것: ${list(hit.job.own)}` : ""}`, ...lines.map((line) => `- ${line}`)] : []),
    ...(hit?.job.each ? [`${hit.job.each}.`] : []),
    ...(hit?.job.form ? [`표준 칸 — ${list(hit.job.form)}`] : []),
    ...(missed.length ? [`${MISSED_HEAD}.`, ...missed] : must.length ? ["③ 어느 가게나 지킬 것(공식 조문을 확인한 줄)", ...must.map(mustRow)] : []),
    ...(found.length ? [`④ 찾은 곳(${koreanDay(input.today)}에 본 것)`, ...found.map((item) => `- ${flat(item.title, 120)} | ${siteOf(item.url)}${item.snippet ? ` | ${flat(item.snippet, 200)}` : ""}`)] : []),
    ...(hit ? calendar(input.today, input.said) : []),
    ...(hit ? outLine(hit.job) : []),
  ].join("\n");
}

/* ───────── 다 쓴 문서 확인 ───────── */
export const MUST_TITLE = "어느 가게나 지킬 것", FOUND_TITLE = "찾은 곳";
const plainOf = (spec: DocSpec) => [spec.title, ...spec.sections.flatMap((section) => [section.title, ...section.blocks.flatMap((block) => (block.type === "paragraph" ? [block.text] : block.type === "bullets" ? block.items : [...block.columns, ...block.rows.flat()]))])].join("\n");
/**
 * 이 문서가 어느 일의 결과인가 — 제목이 말하는 일. 거기서 안 잡히면 이 차례의 일이되, 제목에 그 일의 낱말이 하나는 있거나 부탁 글도 그 일을 말할 때만('근무표'를 이야기하다 만든 '행사 안내'에 쉬는 시간을 붙이지 않게).
 * 부탁 글의 낱말만으로는 정하지 않는다 — 긴 글이라 '근무표 보는 법'이 든 응대 매뉴얼에 쉬는 시간이 붙었다. 제목에서 안 잡혔고 읽는 AI 가 표의 일이 아니라고 읽은 차례에는 붙이지 않는다
 */
function documentJob(title: string, brief: string, said: readonly string[], read: JobRead): JobHit | null {
  const named = jobOf(title);
  if (named) return ready(named);
  if (read && !read.task) return null;
  const hit = jobInPlay(said, read);
  return hit && (jobOf(brief)?.job === hit.job || hit.job.tasks[hit.task].flat().some((word) => word.length > 1 && saysWord(title, word))) ? ready(hit) : null;
}
/**
 * 다 쓴 문서에 ③ 이 빠졌으면 사장님께 대화로 알리는 글 — 종이에는 코드가 붙이지 않는다. 없으면 빈 글.
 * 2026-12-27 독립 대조 두 번: 문서 끝에 붙였더니 '영수증 리뷰 이벤트 안내'에 장부 규정이, 직원에게 주는 '급여명세서' · 손님에게 주는 '간이영수증'에 사장님용 안내가 붙었다. 제목 낱말을 막아도 다음 종이에서 또 붙는다 —
 *   지킬 것은 사장님께 드리는 말이라, 누가 받아 볼지 모르는 종이가 아니라 사장님만 보는 답에 적는다. 어떤 경우에만 맞는 줄(only)은 뺀다(납품 계약서에 월세 줄)
 */
export function mustReminder(spec: DocSpec, input: CommonBaseInput & { title: string; brief: string }): string {
  const hit = documentJob(input.title, input.brief, input.said, input.read);
  if (!hit || hit.job.out || jobInPlay(input.said, input.read)?.job.out || OUT_TITLES.some((word) => saysWord(input.title, word))) return "";
  const text = plainOf(spec), missing = standardsFor(hit.job.must ?? [], input.today, input.held, input.said).filter((row) => !row.only && !standardCovered(row, text));
  return missing.length ? [`${MUST_TITLE}이에요.`, ...missing.map((row) => `- ${row.say} (${row.law})`)].join("\n") : "";
}
/** ④ 가 빠졌으면 끝에 붙인다 — 찾은 곳이 있는데 하나도 적지 않은 표. 손님이 밖으로 보내는 글 · 발표 자료(PPT)는 그대로 둔다 */
export function withCommonBase(spec: DocSpec, input: CommonBaseInput & { title: string; brief: string; format: string }): DocSpec {
  const hit = documentJob(input.title, input.brief, input.said, input.read);
  if (!hit || hit.job.out || input.format === "pptx") return spec;
  // 읽고 옮긴 글(snippet — 인용 · 가격 페이지)이 있는 곳만. 검색에 나오기만 한 곳을 근거라고 적지 않는다
  const text = plainOf(spec), found = hit.job.found ? (input.found ?? []).filter((item) => item.snippet).slice(0, FOUND_MAX) : [];
  const names = found.map((item) => ({ name: flat(item.title, 80) || siteOf(item.url), site: siteOf(item.url) }));
  if (!names.length || names.some(({ name, site }) => (name && text.includes(name)) || (site && text.includes(site))) || /찾은\s*곳|출처/.test(text)) return spec;
  return { ...spec, sections: [...spec.sections, { title: FOUND_TITLE, blocks: [{ type: "bullets", items: [...new Set(names.map(({ name, site }) => (site && name !== site ? `${name} (${site})` : name)))].concat(`${koreanDay(input.today)}에 본 것이에요.`) }] }] };
}
