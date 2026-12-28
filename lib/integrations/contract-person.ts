import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import { signFlowKind, signFlowLines } from "./sign-follow";
import { documentKind, type DocumentAskKind } from "./document-asks";
import { calledByName, cleanValue, flat, givenFields, kindFields, readFields, saidIn, signerField, withoutRefused, type DocField } from "./document-fields";
import { strayFields, writtenPromises } from "./document-promises";
import { amountsOver, moneyIn, numbersIn } from "./numbers-said";
import { daysIn, reckonedDates, saysYes, spelled, wordIn } from "./value-match";
import { withEunNeun } from "../josa";
import type { TalkToolContext } from "../talk/tools";

/*
 * 누구의 계약서 이야기인가 — 고치는 것 · 서명하는 것 · 손님 말에서 값을 읽는 것이 모두 이 답 하나를 쓴다.
 * 기준은 손님 말이 아니라 계약서다: 지금 계약서에 적힌 이름이 그 사람이고, 적힌 값이 지금 값이다. 손님 말은 그 위에 새로 말한 것만 더한다.
 *   2026-12-28 독립 대조 ①: 곳곳에서 따로 정했더니 한 대화에 두 사람이 있을 때 남의 계약서를 고치거나 서명받았다('김민지 계약서는 4대보험 가입으로 바꿔서' → 맨 위의 이수진 계약서에 '가입').
 *   2026-12-28 독립 대조 ②: 말에 나온 이름을 기준으로 삼았더니 '김민지가 아니라 김민주예요'로 고친 뒤 '서명 받아 주세요'가 옛 이름의 새 계약서로 갔다(직원 한 명) — 그 계약서의 옛 이름은 지금 이름으로 읽는다.
 * 고르는 차례: AI 가 가리킨 문서(이번 말이 다른 사람만 짚었고 AI 가 붙인 이름도 그 사람이면 그 사람 것) → 이번 말에 나온 사람 → AI 가 고른 이름 → 앞서 이야기하던 사람. 모르면 빈 이름(고르지 않는다).
 * 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6-6) · 6-8)
 */
export type Whose = {
  kind: DocumentAskKind;
  /** 그 사람의 지금 이름(모르면 빈 글) */ name: string;
  /** 그 사람의 가장 새 계약서(또는 AI 가 가리킨 문서) */ id: string | null;
  /** 그 계약서에 지금 적힌 값 */ written: Record<string, string>;
  /** 이 일의 말 전부 */ lines: string[];
  /** 그 가운데 다른 사람 이야기를 뺀 말 */ mine: string[];
  /** 코드가 값을 읽을 말 — 두 사람을 함께 말한 글은 뺀다('김민지는 11,500원, 이수진은 11,000원' — 누구 값인지는 AI 가 읽는다) */ read: string[];
  /** 이 대화의 말 가운데 다른 사람 이야기 */ others: ReadonlySet<string>;
  /** 이번 말이 두 사람 이상을 함께 말했나 */ mixed: boolean;
  /** 이번 말에 그 사람 이름이 나왔나 */ named: boolean;
  /** 이번 말 · AI 가운데 하나는 누구인지 말했나 — 아니면 앞서 이야기하던 사람으로 짐작한 것 */ sure: boolean;
  /** 계약서가 둘 이상이거나 여러 사람 이야기 — 약속 글에 누구 것인지 적는다 */ crowd: boolean;
  /** 이번 말에서 사람 이름을 뺀 글 — 서명 부탁뿐인지 볼 때('김민지 계약서 서명 받아 주세요') */ plain: string;
  /** 서명할 사람 칸에 쓸 이름 — 이름을 바로잡는 말이면 새 이름 */ signer: string;
  /** 있는 계약서들(새것부터) */ rows: Array<{ id: string; name: string; version: number }>;
  /** 이 사람의 계약서는 없는데, 이 대화에서 이야기한 다른 이름의 계약서가 있다 — 이름을 바로잡는 말일 수도 있다(lib/integrations/which-contract.ts). 이 사람의 조건을 손님이 다 말했으면 새 계약서가 분명해 null */ rival: { id: string; name: string } | null;
  /** 다른 사람의 이름만 나온 말 — 이 사람 약속의 근거가 아니다 */ theirs: ReadonlySet<string>;
  /** 이번 말이 이름이라고 말했는데 어느 계약서에도 없는 이름('이름은 김민주예요') */ newName: string;
  /** 고치기 전의 옛 이름 → 지금 계약서의 이름 */ former: ReadonlyMap<string, string>;
  /** 이번 말에 나온 사람이 계약서가 있는 다른 사람뿐일 때 그 이름 */ elsewhere: string;
  /** 고치겠다고 답한 물음의 앞말이 준 값 — 이름만 묻느라 넘어간 시급(lib/integrations/not-written.ts) */ told?: Record<string, string>;
};
export type WhoseHint = { /** AI 가 서명할 사람 칸에 넘긴 이름 */ signer?: unknown; /** AI 가 붙인 제목 — 계약서가 있거나 손님 말에서 읽은 이름일 때만 듣는다 */ label?: string; /** AI 가 서명 부탁에 넘긴 이름 — 이번 말에 이름이 없으면 방금 이야기하던 사람이 먼저다('이대로 서명 받아 줘'에 앞 사람 이름을 넘긴다) */ asked?: unknown; /** AI 가 가리킨 문서 */ id?: string | null; /** 새 계약서라고 AI(또는 손님의 답)가 말했다 */ fresh?: boolean; /** 이번 말은 우리 물음의 답이다 — 조건은 그 앞말에 있다 */ replied?: boolean };

/** 제목 끝의 이름 — '근로계약서 (김민지)'(lib/integrations/document-fields.ts kindTitle) */
const titleName = (title: string) => title.match(/\(([가-힣]{2,4})\)\s*$/)?.[1] ?? "";
/** 성을 뺀 이름 — 세 글자 이름만 */
const given = (name: string) => (name.length === 3 ? name.slice(1) : "");
/** 이름 뒤에 붙는 말 — '민지한테만 · 민지님께 · 민지계약서'. 겹쳐 읽히는 낱말은 넣지 않는다('계약서'는 계약 + 서 — 되풀이 글에서 멈추지 않게). '네'는 가게 이름('민지네 커피')이라 뺀다 */
const PARTICLES = "(?:씨|님|이|는|은|가|도|만|랑|과|와|꺼|거|것|건|한테|하고|에게|께|서|의|를|을|로|으로|부터|까지|보고|말고|먼저|근로|계약|서명|시급|월급)*(?![가-힣])", AFTER = `(?=${PARTICLES})`;
/** 이름으로도 일하는 말로도 쓰는 낱말('수정해 주세요' · '지원') — '씨 · 님'이 붙었을 때만 이름이다 */
const WORDS = new RegExp(`^(?:${(raw as unknown as { nameWords: string }).nameWords})$`);
const stands = (word: string, line: string) => new RegExp(`(?<![가-힣])${word}${WORDS.test(word) ? "(?=\\s*(?:씨|님))" : AFTER}`).test(line);
/** 글에 나온 사람 — 성까지 쓴 이름, 그리고 남은 글에서 이름만 부른 사람('이수진 말고 민지한테만') */
function called(line: string, names: readonly string[]): string[] {
  const full = names.filter((name) => line.includes(name) && (name.length > 2 || stands(name, line))), rest = full.reduce((text, name) => text.split(name).join(" "), line);
  return [...full, ...names.filter((name) => given(name) && !full.some((item) => given(item) === given(name)) && rest.includes(given(name)) && stands(given(name), rest))];
}
/** AI 가 고른 사람의 이름이 글에 그대로 있나 — 뒤에 붙은 말이 표에 없어도 그 사람이다(뜻은 AI 가 읽고 코드는 글자만 본다) */
const literal = (person: string, line: string) => Boolean(given(person)) && !WORDS.test(given(person)) && new RegExp(`(?<![가-힣])${given(person)}`).test(line);
/** 앞 사람과 같은 조건이라는 말 */
const SAME = new RegExp((raw as unknown as { sameTerms: string }).sameTerms);
/** 여러 사람에게 한꺼번에 — '둘 다 서명 받아 주세요' */
const { another, replyKeep } = (raw as unknown as { whichSay: { another: string; replyKeep: string } }).whichSay, ANOTHER = new RegExp(another), KEEP = new RegExp(replyKeep), RECENT = 6;
const EACH = new RegExp((raw as unknown as { each: string }).each);
/** 누구의 계약서든 같은 칸(표의 shared — 가게 이름 · 대표자 · 주소) */
function sharedFields(kind: DocumentAskKind, lines: readonly string[]): Record<string, string> {
  const all = givenFields(kind, lines);
  return Object.fromEntries(kindFields(kind).filter((field) => field.shared && all[field.id]).map((field) => [field.id, all[field.id]!]));
}
/** 이 대화의 말을 몇 개까지 거슬러 보나 — 다른 사람 이야기를 가를 때 */
const SAID = 40;
/** 옛 이름을 찾을 계약서 · 판 수 */
const FORMER_ROWS = 5, FORMER_VERSIONS = 12;

const specOf = async (context: TalkToolContext, id: string, version?: number): Promise<DocSpec | null> => {
  const found = await context.artifacts?.store.version(context.ownerHash, id, version).catch(() => null);
  return found?.content.kind === "document" ? found.content.spec : null;
};

export async function whoseContract(context: TalkToolContext, kind: DocumentAskKind, hint: WhoseHint): Promise<Whose> {
  const said = context.said.slice(-SAID).map((line) => String(line ?? "")), lines = signFlowKind(context.said) ? signFlowLines(context.said) : said.slice(-4);
  const signer = signerField(kind), field = kindFields(kind).find((item) => item.id === signer), latest = lines.at(-1) ?? "";
  const rows = [...await context.artifacts?.store.list(context.ownerHash).catch(() => []) ?? []].filter((row) => row.kind === "document" && documentKind(row.title)?.id === kind.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((row) => ({ id: row.id, name: titleName(row.title), version: row.version }));
  const alone: Whose = { kind, name: "", id: hint.id ?? null, written: {}, lines, mine: lines, read: lines, others: new Set(), mixed: false, named: false, sure: true, crowd: false, plain: latest, signer: "", rows, rival: null, theirs: new Set(), newName: "", former: new Map(), elsewhere: "" };
  if (!signer || !field) return alone;
  const isRow = (name: string) => rows.some((row) => row.name === name), values = said.map((line) => givenFields(kind, [line])), text = (value: unknown) => (typeof value === "string" ? value : "");
  // 지금 계약서에 없는 이름이 나오면 — 어느 계약서의 옛 이름인지 본다
  const former = new Map<string, string>();
  if (values.some((value) => value[signer] && !isRow(value[signer]!)) || (hint.signer && !isRow(text(hint.signer))) || (hint.asked && !isRow(text(hint.asked))))
    for (const row of rows.filter((item) => item.name && item.version > 1).slice(0, FORMER_ROWS)) for (let version = row.version - 1; version > 0 && version >= row.version - FORMER_VERSIONS; version--) {
      const old = readFields(kind, await specOf(context, row.id, version) ?? undefined)[signer] ?? "";
      if (old && !isRow(old) && !former.has(old)) former.set(old, row.name);
    }
  const today = (name: string) => former.get(name) ?? name;
  // '조카가 일해요 · 토요일이 근무일이에요'의 앞말은 이름이 아닐 수 있다 — '이름은 · ○○ 씨'로 말했거나, 이미 계약서가 있거나, AI 도 그 이름을 넘겼을 때만 사람으로 본다
  const ai = [hint.signer, hint.label, hint.asked].map(text).filter(Boolean);
  const read = values.map((value, index) => { const name = value[signer] ?? "", line = said[index]!; return name && (isRow(name) || former.has(name) || ai.some((item) => item.includes(name)) || /이름|성명/.test(line) || !new RegExp(`${name}(?:가|이|는)\\s`).test(line)) ? name : ""; });
  const heardNames = [...new Set([...rows.map((row) => row.name), ...former.keys(), ...read].filter(Boolean))], known = heardNames.filter((name) => !heardNames.some((other) => given(other) === name));
  // 이름만 부른 것('민지')은 성까지 아는 그 사람(같은 이름이 둘이면 고르지 않는다)
  const whole = (word: string) => { const same = known.filter((name) => given(name) === word); return same.length === 1 ? same[0]! : same.length ? "" : word; };
  const shared = Object.values(sharedFields(kind, lines)), signerSaid = whole(cleanValue(field, text(hint.signer) || text(hint.asked))), label = `${hint.label ?? ""} ${text(hint.asked)}`, labelled = called(label, known);
  const pointed = today(signerSaid && (known.includes(signerSaid) || ((hint.signer || latest.includes(signerSaid)) && !shared.some((value) => value.includes(signerSaid)) && said.some((line) => line.includes(signerSaid)))) ? signerSaid : labelled.length === 1 ? labelled[0]! : "");
  // 말마다 나온 사람들 — 가게 이름('민지네커피') 같은 다른 칸의 글자는 뺀다
  const names = pointed && !known.includes(pointed) ? [...known, pointed] : known;
  const everyone = said.map((line, index) => {
    const plain = Object.entries(values[index]!).reduce((rest, [id, value]) => (value && id !== signer ? rest.split(value).join(" ") : rest), line);
    return [...new Set([whole(read[index]!), ...called(plain, names), index === said.length - 1 && literal(pointed, plain) ? pointed : ""].filter(Boolean).map(today))];
  });
  const people = everyone.slice(-lines.length), now = people.at(-1) ?? [], row = rows.find((item) => item.id === hint.id);
  // 새 계약서인데 이름을 아직 모른다 — 값은 이번 말(우리 물음의 답이면 그 앞말까지)에서만
  const newcomer = pointed && !(hint.replied && isRow(pointed)) ? pointed : (now.length === 1 && !isRow(now[0]!) ? now[0]! : ""), recent = lines.slice(hint.replied ? -2 : -1);
  if (hint.fresh && !newcomer) return { ...alone, id: null, mine: recent, read: recent, others: new Set(said.filter((line) => !recent.includes(line))), crowd: rows.length > 0 };
  // 앞서 이야기하던 사람 — 마지막으로 이름이 나온 말의 사람(여럿이면 AI 가 고른 사람, 아니면 가장 새 계약서의 사람)
  const talked = [...people].reverse().find((item) => item.length > 0) ?? [], earlier = talked.length === 1 || !talked.length ? talked[0] ?? "" : talked.includes(pointed) ? pointed : rows.find((item) => talked.includes(item.name))?.name ?? talked[0]!;
  const heard = now.includes(pointed) ? pointed : now.length === 1 ? now[0]! : hint.asked === undefined || (isRow(pointed) && EACH.test(latest)) ? pointed || earlier : earlier || pointed;
  // AI 가 가리킨 문서의 사람 — 손님이 이번 말에 다른 사람만 짚었고 AI 가 붙인 이름도 그 사람이면 번호가 틀린 것이다
  const wrongId = Boolean(row?.name) && now.length === 1 && now[0] === pointed && pointed !== row!.name && isRow(pointed);
  const byId = Boolean(hint.id) && !wrongId;
  // 이름 없는 계약서는 제 계약서가 따로 있는 사람의 것이 아니다 — 새 직원 계약서에 앞 직원의 이름 · 조건이 들어가지 않게
  const newOne = byId && Boolean(row) && !row!.name && rows.length > 1, name = newOne && isRow(heard) ? "" : (byId ? row?.name : "") || (hint.fresh ? newcomer : heard);
  let about = "";
  const own = everyone.map((item, index) => {
    // 우리 물음에 새 사람이라고 답했다 — 물음을 부른 앞말(아무 이름도 없는 말)의 조건이 그 사람의 것이다
    if (hint.fresh && hint.replied && index === said.length - 2 && !item.length) return true;
    if (item.length) about = item.length === 1 ? item[0]! : "";
    if (newOne && !name) return index === said.length - 1 ? !item.length : !isRow(about) && Boolean(about);
    if (!name || !about || about === name || item.includes(name)) return true;
    // 가리킨 문서의 이름을 바로잡는 말('이름은 김민주예요')은 다른 사람 이야기가 아니다
    return byId && index === said.length - 1 && !isRow(about);
  }).slice(-lines.length), mine = lines.filter((_line, index) => own[index]);
  // 이름을 모른 채 이 대화에서 만든 계약서가 맨 위에 있으면 새로 나온 이름은 그 계약서의 것이다
  const nameless = !byId && !hint.fresh && name && !isRow(name) && rows[0] && !rows[0].name ? readFields(kind, await specOf(context, rows[0].id) ?? undefined) : null;
  //   새것이라고 해도 그 이름의 계약서가 있으면 그 사람의 것이다 — '김민지 계약서 새로 뽑아 주세요'에 앞 약속이 빠진 계약서가 하나 더 생겼다(2026-12-28 독립 대조)
  const id = byId ? hint.id! : rows.find((item) => name && item.name === name)?.id ?? (nameless && ofThisTalk(kind, nameless, saidWith(context)) ? rows[0]!.id : null);
  const written = !id ? {} : id === rows[0]?.id && nameless ? nameless : readFields(kind, await specOf(context, id) ?? undefined);
  // 아직 계약서가 없고 제 조건을 하나도 따로 말하지 않은 사람('이수진도 같은 조건으로')은 앞에서 말한 조건 그대로 — 앞에서 말한 약속도 '아직 적지 않았어요'로 알린다
  //   같은 조건이라고 말하지 않았으면 옮기지 않는다 — '박지훈 씨 계약서도 만들어 주세요'에 앞 사람의 시급 · 요일이 말없이 적혔다(2026-12-28). 빈 칸은 손님에게 묻는다
  const terms = givenFields(kind, mine), none = !id && !Object.keys(terms).some((key) => key !== signer && !(key in sharedFields(kind, lines))), bare = none && lines.slice(hint.replied ? -2 : -1).some((line) => SAME.test(line));
  const plain = [...now, ...[...former].filter(([, current]) => now.includes(current)).map(([old]) => old)].reduce((rest, person) => rest.replace(new RegExp(`(?:${person}|${given(person) || person})(?:${PARTICLES}|(?=[가-힣]))`, "g"), " "), latest);
  // 가리킨 문서의 이름을 바로잡는 말이면 새 이름 — 성을 빼고 부른 것('민지 씨 시급은 …')은 바로잡는 말이 아니다
  const told = whole(read.at(-1) ?? ""), newName = told && !isRow(told) && !former.has(told) && !rows.some((item) => given(item.name) === told) && /이름|성함|성명|아니라|아니고/.test(latest) ? told : "", renamed = byId && row?.name && told && !isRow(told) && !former.has(told) && given(row.name) !== told ? told : "";
  let other = "";
  const others = new Set(bare ? [] : said.filter((_line, index) => { const item = everyone[index]!; if (item.length) other = item.length === 1 ? item[0]! : ""; return Boolean(name && other && other !== name && !item.includes(name)); }).filter((line) => !mine.includes(line)));
  // 이름을 바로잡는 말일 수 있나 — 이번 말에 나온 사람의 계약서부터, 없으면 이 대화에서 이야기한 사람의 것, 조건을 하나도 안 말한 사람이면 맨 위의 것
  const complete = kindFields(kind).every((item) => !item.required || item.shared || item.derive || item.ask_ai || item.id === signer || terms[item.id]), spoken = new Set(everyone.flat()), rest = rows.filter((item) => item.name && item.name !== name);
  const rival = byId || hint.fresh || id || !name || complete ? null : rest.find((item) => now.includes(item.name)) ?? rest.find((item) => spoken.has(item.name)) ?? (none ? rest[0] ?? null : null);
  const theirs = new Set(bare ? [] : said.filter((_line, index) => name && everyone[index]!.length > 0 && !everyone[index]!.includes(name) && index < said.length - 1));
  return {
    rows, rival: rival && { id: rival.id, name: rival.name }, theirs, newName, former, elsewhere: name && now.length === 1 && now[0] !== name && isRow(now[0]!) ? now[0]! : "",
    kind, name, id, written, lines, mine: bare ? lines : mine, read: (bare ? lines : mine).filter((line) => people[lines.indexOf(line)]!.length < 2), others,
    mixed: now.length > 1, named: Boolean(name) && now.includes(name), sure: byId || now.length > 0 || Boolean(pointed), crowd: rows.length > 1 || new Set(everyone.flat()).size > 1, plain, signer: renamed || name,
  };
}
/** 우리가 '‘근로 시작일은 2027년 1월 5일’로 고칠까요?'라고 물은 값 — 손님이 '네'라고 답하면 손님의 말이다(표: promiseSay.unfit) */
const OFFERED = new RegExp(`‘([^‘’\\n]{3,120})’(?:으)?로${(raw as unknown as { promiseSay: { unfit: string } }).promiseSay.unfit.split("{offer}").at(-1)!.replace("?", "\\?")}`, "g");
export const offersIn = (ours: string): string[] => [...ours.matchAll(OFFERED)].map(([, value]) => value!);
export const agreedTo = (ours: string | undefined, reply: string): string => (ours ? offersIn(ours).filter((value) => saysYes(reply, value)).join("\n") : "");
/** 그렇게 답한 값 — 칸마다 */
export const agreedFields = (kind: DocumentAskKind, agreed: string): Record<string, string> => Object.fromEntries(agreed.split("\n").flatMap((line) => kindFields(kind).flatMap((field) => { const value = line.startsWith(`${withEunNeun(field.label)} `) ? cleanValue(field, line.slice(field.label.length + 2)) : ""; return value ? [[field.id, value]] : []; })));
const WROTE = (raw as unknown as { promiseSay: { lead: string } }).promiseSay.lead;
/** 우리가 '계약서에 이렇게 적었어요'라고 보여 준 글과 그 값들 — 셈해 적은 값('내일부터' · '3일 당겨')은 손님 말에 그 글자가 없고, 오늘 다시 셈하면 밀린다 */
const wroteBlocks = (ours: string): string[] => ours.split(/\n\s*\n/).filter((block) => block.includes(WROTE));
const shownValues = (ours: string): string[] => wroteBlocks(ours).flatMap((block) => [...block.matchAll(/^- [^:\n]+: (.+)$/gm)].map(([, value]) => value!));
/** 손님의 말 전부 — 우리가 쓴 값에 '네'라고 한 것 · '다음 달 5일'을 셈한 날짜 · 적었다고 보여 준 값까지 */
export function saidWith(context: Pick<TalkToolContext, "said" | "history" | "now">): string[] {
  const turns = context.history ?? [], agreed = [...turns, { role: "user", text: String(context.said.at(-1) ?? "") }].map((turn, index, all) => (turn.role === "user" && all[index - 1]?.role === "assistant" ? agreedTo(all[index - 1]!.text, turn.text) : "")).filter(Boolean);
  const spoken = context.said.map((line) => String(line ?? "")), at = typeof context.now === "function" ? context.now() : new Date();
  return [...agreed, ...turns.flatMap((turn) => (turn.role === "assistant" ? shownValues(turn.text) : [])), ...spoken.flatMap((line) => reckonedDates(line, at)), ...spoken];
}
/**
 * 적힌 값(old)을 적은 뒤에 한 말들 — 거꾸로 거슬러, 우리가 '이렇게 적었어요 - 시급: 12,000원'이라고 보여 준 뒤나 손님이 그 값을 말한 곳에서 멈춘다. 이번 말은 늘 들어간다.
 * 한 말에 옛 값과 새 값이 함께 있으면('12,000원으로요. 지금은 11,000원이잖아요') 그 말은 새 값의 근거다
 */
export function saidSince(context: Pick<TalkToolContext, "said" | "history" | "now">, whose: Whose, field: DocField, old: string, value: string): { all: string[]; spoken: string[] } | undefined {
  // 서명할 사람의 이름은 어느 계약서인지를 정하는 값이다 — 누구 것인지 물은 뒤의 답까지 which-contract.ts 가 따로 본다
  if (field.id === signerField(whose.kind)) return undefined;
  const turns = context.history ?? [], said = context.said.map((line) => String(line ?? "")), at = typeof context.now === "function" ? context.now() : new Date(), name = whose.written[signerField(whose.kind) ?? ""] ?? "", all: string[] = [], spoken: string[] = [];
  const plain = (text: string) => text.replace(/^\d{4}\s*년\s*/, "").replace(/^매[주달월]\s*/, ""), holds = (text: string, line: string) => (field.shape === "money" ? numbersIn(text).some((number) => moneyIn(line).includes(number)) : saidIn(plain(text), [line]));
  const row = `- ${field.label}: ${old}`, users = turns.flatMap((turn, index) => (turn.role === "user" ? [index] : []));
  for (let back = 0; back < said.length; back++) {
    const line = said[said.length - 1 - back]!, index = back === 0 ? turns.length : users[users.length - back] ?? -1, next = back === 1 ? turns.length : users[users.length - back + 1] ?? turns.length;
    if (back > 0) {
      // 새 직원 이야기('한 명 더 뽑았어요. 시급 10,500원이에요')가 아니면, 누구 것인지 말하지 않은 말('시급 12,000원으로 바꿔 주세요' 뒤에 '김민지 거요')은 앞사람 이야기로 세어져 있어도 근거다
      const theirs = whose.others.has(line), ours = index >= 0 ? turns.slice(index + 1, next).filter((turn) => turn.role === "assistant").map((turn) => turn.text) : [], clean = withoutRefused(line);
      if (ours.some((text) => wroteBlocks(text).some((block) => block.split("\n").some((item) => item.trim() === row)) && (!whose.crowd || !name || text.includes(name))) || (!theirs && holds(old, clean) && !(value && holds(value, clean)))) break;
      if ((ANOTHER.test(line) && !(name && line.includes(name))) || (theirs && !whose.lines.includes(line))) continue;
    }
    const before = index > 0 && turns[index - 1]?.role === "assistant" ? turns[index - 1]!.text : "", agreed = agreedTo(before, line);
    all.unshift(...(agreed ? [agreed] : []), ...reckonedDates(line, at), line);
    spoken.unshift(line);
  }
  return { all, spoken };
}
/** 손님이 말한 요일 · 시각 · 날인데 그 칸에 적히지 않은 것('토요일도 나와요') — 그 칸의 값을 적거나 보인 뒤에 한 말에서만 본다('이대로 서명 받아 줘'면 없음). 이 차례에 고친 칸은 뺀다. 이 계약 이야기인지는 AI 가 읽는다 */
export function strayOf(context: Pick<TalkToolContext, "said" | "history" | "now" | "turn">, whose: Whose, written: Record<string, string>): DocField[] {
  if (whose.mixed || KEEP.test(String(context.said.at(-1) ?? ""))) return [];
  const turns = context.history ?? [], name = written[signerField(whose.kind) ?? ""] ?? "";
  return strayFields(whose.kind, written, (field) => {
    if (context.turn?.rewrote?.includes(`${whose.id}:${field.id}`)) return "";
    const row = `- ${field.label}: ${written[field.id]}`, shown = turns.map((turn) => turn.role === "assistant" && turn.text.split("\n").some((item) => item.trim() === row) && (!whose.crowd || turn.text.includes(name))).lastIndexOf(true);
    return (saidSince(context, whose, field, written[field.id]!, "")?.spoken ?? []).slice(-Math.min(RECENT, shown < 0 ? RECENT : turns.slice(shown + 1).filter((turn) => turn.role === "user").length + 1)).join("\n");
  });
}
/** 이 대화에서 쓴 계약서인가 — 적힌 값이 모두 이 대화의 손님 말에 있나. 다른 대화에서 만든 예전 계약서는 아니다(정해진 말로 바꾼 값 · 코드가 정한 값 · 코드가 붙인 해 · 약속은 보지 않는다) */
export function ofThisTalk(kind: DocumentAskKind, written: Record<string, string>, said: readonly string[]): boolean {
  const text = said.map((line) => String(line ?? "")).join("\n"), read = spelled(text), whole = flat(`${text}\n${read}`), numbers = new Set([...numbersIn(text), ...numbersIn(read)]), amounts = amountsOver(said), days = daysIn(text);
  const fields = kindFields(kind).filter((field) => written[field.id] && !field.derive && !field.ask_ai && !field.maps?.some((item) => item.value === written[field.id]));
  return fields.length > 0 && fields.every((field) => { const value = written[field.id]!; if (field.shape === "weekday") return daysIn(value).every((day) => days.includes(day)); const digits = numbersIn(field.year ? value.replace(/\d{4}\s*년/, "") : value); return digits.length ? digits.every((number) => numbers.has(number) || (field.shape === "money" && amounts.has(number))) : (field.prefix ? value.replace(/^매[주달월]\s*/, "") : value).split(/[·,/\s]+/).filter(Boolean).every((part) => whole.includes(flat(part)) || wordIn(part, whole)); });
}
/**
 * 그 사람 계약서에 적을 값 — 이번 말이 준 값 → 이 대화에서 쓴 계약서에 지금 적힌 값 → 앞에서 말한 값(빈 칸만). 가게 칸은 대화 전부에서, 나머지는 그 사람 이야기에서만.
 * 앞말이 적힌 값을 이기면 AI 가 읽어 고친 시급('아 12,000원이에요')이 다른 칸을 고칠 때 말없이 옛 값으로 돌아간다. 다른 대화의 예전 계약서면 이 대화의 말이 먼저다
 * all: AI 가 새 계약서를 쓰며 넘기지 않은 칸을 채울 때 — 두 사람을 함께 말한 글('두 사람 다 월·수·금')에서도 읽는다(AI 가 넘긴 값이 먼저)
 */
export const personValues = (whose: Whose, said: readonly string[], all = false): Record<string, string> => {
  const { kind, id, written, lines, mine, read, signer } = whose, key = signerField(kind) ?? "", from = all && !id ? mine : read, latest = lines.slice(-1);
  const heard = (list: readonly string[], common: readonly string[]) => ({ ...sharedFields(kind, common), ...givenFields(kind, list) });
  const now = heard(from.filter((line) => line === latest[0]), latest), kept = id && ofThisTalk(kind, written, said) ? Object.fromEntries(kindFields(kind).filter((field) => written[field.id] && !field.derive && !field.ask_ai).map((field) => [field.id, written[field.id]!])) : {};
  // '가게는 …'에서 코드가 읽은 글로는 이미 적힌 가게 이름을 덮지 않는다 — 가게 이야기일 수 있다(2026-12-28 독립 대조 14차). '가게 이름은 …'이거나 AI 가 넘긴 값만 바꾼다
  const stay = Object.fromEntries(kindFields(kind).filter((field) => kept[field.id] && !calledByName(field, String(lines.at(-1) ?? ""))).map((field) => [field.id, kept[field.id]!]));
  const { [key]: _loose, ...values } = { ...heard(from, lines), ...kept, ...whose.told, ...now, ...stay } as Record<string, string>;
  return { ...values, ...(signer ? { [key]: signer } : {}) };
};
/** AI 가 성을 빼고 넘긴 이름('민지')은 그 사람의 온전한 이름으로 — 계약서의 근로자 이름에서 성이 사라졌다(2026-12-28). 바로잡기 전의 옛 이름은 손님이 이번 말에 다시 말했을 때만('김민지라고 잘못 말했던'은 아니다) */
export const fullName = ({ signer, former, lines }: Whose, name: string): string => (given(signer) === name || (former.has(name) && !again(name, String(lines.at(-1) ?? ""))) ? signer : name);
const again = (name: string, line: string) => line.includes(name) && !new RegExp(`${name}(?:이|가|은|는)?(?:이?라고|으?로)?[^.!?\\n]{0,8}(?:잘못|아니|말고|틀)`).test(line);
/** 이 대화에서 쓴 계약서나 약속이 적힌 계약서면 그 번호 — 번호 없이 같은 사람 계약서를 다시 쓰면 새 문서가 되어 적힌 약속이 말없이 사라졌다(2026-12-28 독립 대조). 그 문서의 새 판으로 쓴다. 같은 사람의 계약서가 둘이 되면 옛것에 서명받을 수도 있다. 이름을 모른 채 만든 계약서도 그 문서에 이어 쓴다 */
export const keepsPromises = ({ kind, id, written }: Whose, said: readonly string[]): string | null => (id && (writtenPromises(kind, written).length || !written[signerField(kind) ?? ""] || ofThisTalk(kind, written, said)) ? id : null);
/** 약속 이야기를 볼 때의 손님 말 — 다른 사람 이야기를 뺀 것 + 이번 말 */
export const heardOf = (context: Pick<TalkToolContext, "said" | "history">, { others }: Whose) => {
  const said = context.said.filter((line, index) => index === context.said.length - 1 || !others.has(String(line ?? "")));
  return { said, history: (context.history ?? []).filter((turn) => turn.role !== "user" || !others.has(turn.text)) };
};
