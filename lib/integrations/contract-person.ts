import raw from "../../data/talk/document-asks.json";
import { signFlowKind, signFlowLines } from "./sign-follow";
import { documentKind, type DocumentAskKind } from "./document-asks";
import { cleanValue, givenFields, kindFields, readFields, signerField } from "./document-fields";
import { writtenPromises } from "./document-promises";
import type { TalkToolContext } from "../talk/tools";

/*
 * 누구의 계약서 이야기인가 — 고치는 것 · 서명하는 것 · 손님 말에서 값을 읽는 것이 모두 이 답 하나를 쓴다.
 * 2026-12-28 독립 대조: 곳곳에서 따로 정했더니 한 대화에 두 사람이 있을 때 남의 계약서를 고치거나 서명받았다
 *   ('김민지 계약서는 4대보험 가입으로 바꿔서' → 맨 위에 있던 이수진 계약서에 '가입' · 이수진 시급이 김민지 계약서에).
 * 고르는 차례: AI 가 가리킨 문서(이번 말이 다른 사람만 짚었고 AI 가 붙인 이름도 그 사람이면 그 사람 것) → 이번 말에 나온 사람 → AI 가 고른 이름 → 앞서 이야기하던 사람. 모르면 빈 이름(고르지 않는다)
 * 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6-6)
 */
export type Whose = { kind: DocumentAskKind; /** 그 사람 이름(모르면 빈 글) */ name: string; /** 그 사람의 가장 새 계약서(또는 AI 가 가리킨 문서) */ id: string | null; /** 이 일의 말 전부 */ lines: string[]; /** 그 가운데 다른 사람 이야기를 뺀 말 */ mine: string[]; /** 코드가 값을 읽을 말 — 두 사람을 함께 말한 글은 뺀다('김민지는 11,500원, 이수진은 11,000원' — 누구 값인지는 AI 가 읽는다) */ read: string[]; /** 이번 말이 두 사람 이상을 함께 말했나 */ mixed: boolean; /** 이번 말에서 사람 이름을 뺀 글 — 서명 부탁뿐인지 볼 때('김민지 계약서 서명 받아 주세요') */ plain: string; /** 서명할 사람 칸에 쓸 이름 — 이름을 바로잡는 말이면 새 이름 */ signer: string };

/** 제목 끝의 이름 — '근로계약서 (김민지)'(lib/integrations/document-fields.ts kindTitle) */
const titleName = (title: string) => title.match(/\(([가-힣]{2,4})\)\s*$/)?.[1] ?? "";
/** 성을 뺀 이름 — 세 글자 이름만 */
const given = (name: string) => (name.length === 3 ? name.slice(1) : "");
/** 이름 뒤에 붙는 말 */
const AFTER = "(?=(?:씨|님|이|는|은|가|도|랑|꺼|거|것|한테|하고|에게|의|를|을)*(?![가-힣]))";
/** 이름으로도 일하는 말로도 쓰는 낱말('수정해 주세요' · '지원') — '씨 · 님'이 붙었을 때만 이름이다 */
const WORDS = new RegExp(`^(?:${(raw as unknown as { nameWords: string }).nameWords})$`);
const stands = (word: string, line: string) => new RegExp(`(?<![가-힣])${word}${WORDS.test(word) ? "(?=\\s*(?:씨|님))" : AFTER}`).test(line);
/** 글에 나온 사람 — 성까지 쓴 이름이 먼저, 없으면 이름만('민지') */
function called(line: string, names: readonly string[]): string[] {
  const full = names.filter((name) => line.includes(name) && (name.length > 2 || stands(name, line)));
  return full.length ? full : names.filter((name) => given(name) && line.includes(given(name)) && stands(given(name), line));
}
/** 누구의 계약서든 같은 칸(표의 shared — 가게 이름 · 대표자 · 주소) */
function sharedFields(kind: DocumentAskKind, lines: readonly string[]): Record<string, string> {
  const all = givenFields(kind, lines);
  return Object.fromEntries(kindFields(kind).filter((field) => field.shared && all[field.id]).map((field) => [field.id, all[field.id]!]));
}

export async function whoseContract(context: TalkToolContext, kind: DocumentAskKind, hint: { /** AI 가 서명할 사람 칸에 넘긴 이름 */ signer?: unknown; /** AI 가 붙인 제목 — 계약서가 있거나 손님 말에서 읽은 이름일 때만 듣는다(대표자 이름 · 가게 이름일 수 있다) */ label?: unknown; /** 서명 도구에 넘긴 이름 — 제목과 같되, 방금 이야기한 사람이 먼저다(문서를 쓰는 것과 달리 AI 가 읽은 뜻이 담기지 않는다) */ asked?: unknown; /** AI 가 가리킨 문서 */ id?: string | null } = {}): Promise<Whose> {
  const lines = signFlowKind(context.said) ? signFlowLines(context.said) : [...context.said].slice(-4).map((line) => String(line ?? ""));
  const signer = signerField(kind), field = kindFields(kind).find((item) => item.id === signer);
  const latest = lines.at(-1) ?? "";
  if (!signer || !field) return { kind, name: "", id: hint.id ?? null, lines, mine: lines, read: lines, mixed: false, plain: latest, signer: "" };
  const rows = [...await context.artifacts?.store.list(context.ownerHash).catch(() => []) ?? []].filter((row) => row.kind === "document" && documentKind(row.title)?.id === kind.id)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).map((row) => ({ id: row.id, name: titleName(row.title) }));
  const shared = Object.values(sharedFields(kind, lines)), values = lines.map((line) => givenFields(kind, [line]));
  // '조카가 일해요 · 토요일이 근무일이에요'의 앞말은 이름이 아닐 수 있다 — '이름은 · ○○ 씨'로 말했거나, 이미 계약서가 있거나, AI 도 그 이름을 넘겼을 때만 사람으로 본다
  const ai = [hint.signer, hint.label, hint.asked].filter((item): item is string => typeof item === "string");
  const read = values.map((value, index) => { const name = value[signer] ?? "", line = lines[index]!; return name && (rows.some((row) => row.name === name) || ai.some((item) => item.includes(name)) || /이름|성명/.test(line) || !new RegExp(`${name}(?:가|이|는)\\s`).test(line)) ? name : ""; });
  const known = [...new Set([...rows.map((row) => row.name), ...read].filter(Boolean))];
  // 이름만 부른 것('민지')은 성까지 아는 그 사람
  const whole = (word: string) => { const same = known.filter((name) => given(name) === word); return same.length === 1 ? same[0]! : word; };
  /** 말마다 나온 사람들 — 가게 이름('민지네커피') 같은 다른 칸의 글자는 뺀다 */
  const peopleOf = (more: string) => lines.map((line, index) => {
    const plain = Object.entries(values[index]!).reduce((text, [id, value]) => (value && id !== signer ? text.split(value).join(" ") : text), line);
    return [...new Set([whole(read[index]!), ...called(plain, more && !known.includes(more) ? [...known, more] : known)].filter(Boolean))];
  });
  const signerSaid = typeof hint.signer === "string" ? whole(cleanValue(field, hint.signer)) : "", label = [hint.label, hint.asked].filter((item) => typeof item === "string").join(" "), labelled = known.filter((name) => label.includes(name));
  const pointed = signerSaid && (known.includes(signerSaid) || (!shared.some((value) => value.includes(signerSaid)) && lines.some((line) => line.includes(signerSaid)))) ? signerSaid : labelled.length === 1 ? labelled[0]! : "";
  const people = peopleOf(pointed), now = people.at(-1) ?? [], row = rows.find((item) => item.id === hint.id);
  const earlier = [...people].reverse().find((names) => names.length === 1)?.[0] ?? "";
  const heard = now.includes(pointed) ? pointed : now.length === 1 ? now[0]! : hint.asked === undefined ? pointed || earlier : earlier || pointed;
  // AI 가 가리킨 문서의 사람 — 손님이 이번 말에 다른 사람만 짚었고 AI 가 붙인 이름도 그 사람이면 번호가 틀린 것이다
  const wrongId = Boolean(row?.name) && now.length === 1 && now[0] === pointed && pointed !== row!.name && rows.some((item) => item.name === pointed);
  const byId = Boolean(hint.id) && !wrongId, name = (byId ? row?.name : "") || heard;
  let about = "";
  const mine = !name ? lines : lines.filter((_line, index) => {
    const names = people[index]!;
    if (names.length) about = names.length === 1 ? names[0]! : "";
    if (!about || about === name || names.includes(name)) return true;
    // 가리킨 문서의 이름을 바로잡는 말('이름은 김민주예요')은 다른 사람 이야기가 아니다
    return byId && index === lines.length - 1 && !rows.some((item) => item.name === about);
  });
  const id = byId ? hint.id! : rows.find((item) => name && item.name === name)?.id ?? null;
  // 아직 계약서가 없고 제 조건을 하나도 따로 말하지 않은 사람('이수진도 같은 조건으로' · 번호 없이 이름만 바로잡은 말)은 앞에서 말한 조건 그대로 — 앞에서 말한 약속도 '아직 적지 않았어요'로 알린다
  const own = givenFields(kind, mine), bare = !id && !Object.keys(own).some((key) => key !== signer && !(key in sharedFields(kind, lines)));
  const plain = now.reduce((text, person) => text.split(person).join(" ").split(given(person) || person).join(" "), latest);
  // 가리킨 문서의 이름을 바로잡는 말이면 새 이름
  const renamed = byId && row?.name && read.at(-1) && !rows.some((item) => item.name === read.at(-1)) ? read.at(-1)! : "";
  return { kind, name, id, lines, mine: bare ? lines : mine, read: (bare ? lines : mine).filter((line) => people[lines.indexOf(line)]!.length < 2), mixed: now.length > 1, plain, signer: renamed || name };
}
/**
 * 손님 말에서 읽은 그 사람 계약서의 값 — 가게 칸은 대화 전부에서, 나머지는 그 사람 이야기에서만.
 * fresh: AI 가 새 계약서를 쓰며 넘기지 않은 칸을 채울 때 — 두 사람을 함께 말한 글('두 사람 다 월·수·금')에서도 읽는다(AI 가 넘긴 값이 먼저)
 */
export const personValues = ({ kind, id, lines, mine, read, signer }: Whose, fresh = false): Record<string, string> => {
  const { [signerField(kind) ?? ""]: _loose, ...own } = givenFields(kind, fresh && !id ? mine : read);
  return { ...sharedFields(kind, lines), ...own, ...(signer ? { [signerField(kind) ?? ""]: signer } : {}) };
};
/** 약속이 적힌 계약서면 그 번호 — 번호 없이 같은 사람 계약서를 다시 쓰면 새 문서가 되어 적힌 약속이 말없이 사라졌다(2026-12-28 독립 대조). 그 문서의 새 판으로 쓴다 */
export async function keepsPromises(context: TalkToolContext, { kind, id }: Whose): Promise<string | null> {
  const version = id ? await context.artifacts?.store.version(context.ownerHash, id).catch(() => null) : null;
  return version?.content.kind === "document" && writtenPromises(kind, readFields(kind, version.content.spec)).length ? id : null;
}
/** 약속 이야기를 볼 때의 손님 말 — 그 사람 이야기 + 이번 말 */
export const heardOf = (context: Pick<TalkToolContext, "said" | "history">, whose: Whose) => {
  const others = new Set(whose.lines.filter((line) => !whose.mine.includes(line))), latest = context.said.at(-1);
  const said = context.said.filter((line, index) => index === context.said.length - 1 || !others.has(String(line ?? "")));
  return { said: said.length ? said : latest === undefined ? [] : [latest], history: (context.history ?? []).filter((turn) => turn.role !== "user" || !others.has(turn.text)) };
};
