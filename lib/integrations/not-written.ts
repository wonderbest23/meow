import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import type { TalkToolContext } from "../talk/tools";
import { agreedFields, agreedTo, offersIn, ofThisTalk, saidWith, type Whose } from "./contract-person";
import { flat, givenFields, kindFields, readFields, refusedValues, signerField, type DocField } from "./document-fields";
import { mentioned, movedFields, promiseFields } from "./document-promises";
import { changedFrom, moneyIn, numbersIn } from "./numbers-said";
import { samePieces, withoutPassing } from "./value-match";
import { differs, misnamed, refusedIn, stillHas } from "./which-contract";

/*
 * 손님이 앞서 말했는데 그 계약서의 어느 판에도 적힌 적이 없는 값 — 서명 카드가 나가는 문(lib/sign-link/tool.ts holdPromises)과 서명할 문서를 고르는 곳(lib/integrations/tools.ts)이 함께 본다.
 * 2026-12-28 스스로 훑은 장면 5,670개: 서명 앞에서 바로 앞 말만 계약서와 견주었다. AI 가 글로만 답하고 지나간 '시급 500원 올려서'나, 이름을 묻느라 넘어간 '시급은 12,000원이에요'가 잊히고 옛 값으로 서명 카드가 나갔다.
 * 기준은 문서다: 적힌 적이 있으면(다시 바뀌었어도) 들은 말이다 · 새로 만든 다른 계약서에 적혔으면 그 사람 이야기다 · 손님이 그 말 뒤에 지금 적힌 값을 보았으면 아는 채로 부탁한 것이다.
 * '11,000원에서 12,000원으로 · 월·수·금 말고 화·목으로'처럼 옛 값을 함께 말하면 옛 값은 들은 값으로 세지 않는다. 그 값이 옛 판에 있어도 앞에서 같은 말을 한 적이 있으면 그때 적힌 것일 수 있어 다시 보인다.
 * 칸마다 가장 나중에 한 말만 본다. 이번 말은 부르는 곳이 따로 본다. 약속 칸(4대 보험 · 그 밖의 약속)은 document-promises.ts 가 본다.
 * 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6-13)
 */
const { replyKeep, another } = (raw as unknown as { whichSay: { replyKeep: string; another: string } }).whichSay, KEEP = new RegExp(replyKeep), ANOTHER = new RegExp(another);
/** 물은 값을 마다하거나 그대로 두라는 답 */
export const declines = (reply: string): boolean => KEEP.test(reply) || /아니|아녜|이대로/.test(reply);
/** 견줄 판 수 · 다른 계약서 수 */
const VERSIONS = 12, OTHERS = 5;
export type NotWritten = { /** 적히지 않은 칸 */ fields: DocField[]; /** 그 말들(먼저 한 것부터) */ lines: string[]; /** 그 가운데 코드가 읽은 값(이름은 뺀다) */ values: Record<string, string> };
type Left = { field: DocField; line: string; value: string; /** 이 값에 적혔으면 들은 말이다. own: 이 계약서의 판(다른 사람의 계약서면 false) */ heard: (written: string, spec: DocSpec, own: boolean) => boolean; /** 이 말이 아니라고 한 값(무엇으로 바꿀지는 읽지 못했다) */ refused?: string[]; /** 지금 적힌 값이 그 말 속에 있다 — 앞 판에서 그 값으로 바뀌었으면 이 말로 고친 것이다('시급 11,300원 아니 11,500원으로') */ carries?: boolean };

/**
 * '‘근로 시작일은 2027년 1월 5일’로 고칠까요?'라고 물었는데 손님이 아직 답하지 않은 값 — 답 없이 서명만 부탁하면 옛 값으로 카드가 나갔다(2026-12-28 스스로 잰 것).
 * 답: '네'(그 값은 notWritten 이 본다) · 아니라거나 그대로 두라는 말 · 그 뒤에 그 칸을 말한 것 · 지금 적힌 값을 우리가 보여 준 것
 */
export function unanswered(context: TalkToolContext, whose: Whose, id: string, now: Record<string, string>): Array<{ field: DocField; value: string }> {
  const { kind } = whose, latest = String(context.said.at(-1) ?? ""), turns = [...(context.history ?? []), { role: "user", text: latest }], out: Array<{ field: DocField; value: string }> = [];
  const name = now[signerField(kind) ?? ""] ?? "", done = new Set((context.turn?.rewrote ?? []).filter((item) => item.startsWith(`${id}:`)).map((item) => item.slice(id.length + 1)));
  for (let at = turns.length - 1; at >= 0; at--) {
    const { role, text } = turns[at]!;
    if (role === "user") { Object.keys(givenFields(kind, [text])).forEach((field) => done.add(field)); continue; }
    if (whose.crowd && name && !text.includes(name)) continue;
    const reply = turns[at + 1]?.role === "user" ? turns[at + 1]!.text : "", closed = declines(reply), offered = agreedFields(kind, offersIn(text).join("\n"));
    for (const field of kindFields(kind)) {
      if (text.includes(`${field.label}: ${now[field.id]}`)) done.add(field.id);
      const value = offered[field.id];
      if (!value || done.has(field.id)) continue;
      done.add(field.id);
      if (!closed && now[field.id] && !samePieces(field, value, now[field.id]!) && !flat(now[field.id]!).includes(flat(value))) out.push({ field, value });
    }
  }
  return out;
}

export async function notWritten(context: TalkToolContext, whose: Whose, doc: { id: string; spec: DocSpec }): Promise<NotWritten> {
  const none: NotWritten = { fields: [], lines: [], values: {} }, { kind, rows } = whose, latest = String(context.said.at(-1) ?? "");
  const store = context.artifacts?.store, signer = signerField(kind), now = readFields(kind, doc.spec), earlier = whose.lines.length - 1;
  // '김민지 계약서 이대로 서명 받아 줘' — 누구 것인지 말하며 그대로 받겠다고 했다
  if (!store || !signer || earlier < 1 || (whose.named && KEEP.test(latest))) return none;
  const said = new Set(Object.keys(givenFields(kind, [latest]))), left: Left[] = [], fields = kindFields(kind).filter((field) => !field.ask_ai && !field.derive && now[field.id]);
  // 이번 말이 누구 것인지 짚었으면('김민지 계약서요') 바로 앞에서 아무도 짚지 않고 한 말은 그 사람 이야기다 — 두 직원을 두고 '시급 500원 올려서' 뒤에 물은 답
  const spoken = context.said.map((line) => String(line ?? ""));
  // 견줄 금액 — 같은 말을 수천 번 붙인 글에서 느려지지 않게 겹치지 않는 것 40개까지
  const amountsSaid = [...new Set(spoken.flatMap(moneyIn))].slice(-40);
  let shown = "", count = 0, loose = whose.named;
  const turns = [...(context.history ?? [])].reverse();
  for (const [index, turn] of turns.entries()) {
    if (turn.role !== "user") { shown += `\n${turn.text}`; continue; }
    if (++count > earlier) break;
    // '요즘 최저시급이 10,030원이라던데 맞나요?'는 이 계약서를 고쳐 달라는 말이 아니다 — 값은 그 문장을 덜어 낸 글에서 읽는다
    const plain = withoutPassing(turn.text);
    if (!plain.trim()) continue;
    const had = left.length;
    // 우리가 쓴 값에 '네'라고 했으면 그 값을 말한 것이다
    const agreed = agreedTo(turns[index + 1]?.role === "assistant" ? turns[index + 1]!.text : "", turn.text), line = turn.text, given: Record<string, string> = { ...agreedFields(kind, agreed), ...givenFields(kind, [plain]) }, name = given[signer] ?? "", known = rows.some((row) => row.name === name);
    loose &&= !rows.some((row) => row.name && (line.includes(row.name) || line.includes(row.name.slice(1))));
    // 다른 직원 이야기 — 이 계약서의 이름을 바로잡는 말('이름이 틀렸어요 김민주예요 · 이름은 김민주고 시급은 …')만은 이 계약서 이야기다
    const wrong = !known && !said.has(signer) && misnamed({ ...whose, newName: /이름|성함|성명/.test(line) && !ANOTHER.test(line) && !whose.former.has(name) ? name : "" }, now[signer] ?? "", line);
    if ((whose.others.has(line) && !wrong && !(loose && !name)) || rows.some((row) => row.name && row.name !== now[signer] && line.includes(row.name) && !line.includes(now[signer] || row.name))) continue;
    const refused = refusedIn(kind, plain, now), moves = movedFields(kind, now, plain), rewrote = context.turn?.rewrote ?? [];
    const called = Boolean(now[signer]) && line.includes(now[signer]!) && !promiseFields(kind).some((field) => mentioned(kind, field, line));
    for (const field of fields) {
      const written = now[field.id]!;
      if (said.has(field.id)) continue;
      if (field.id === signer) { if (wrong) { said.add(field.id); left.push({ field, line, value: "", heard: (value, _spec, own) => Boolean(value) && (name ? value === name : own ? value !== written : line.includes(value)) }); } continue; }
      const value = given[field.id] ?? "", from = field.shape === "money" ? numbersIn(written)[0] ?? 0 : 0, raised = from ? changedFrom(from, plain) : [], amounts = field.shape === "money" ? moneyIn(plain) : [];
      if (!value && !raised.length && !(called && amounts.length)) {
        // '월급날을 3일 당겨 주세요' — 그 뒤에 이 칸을 고쳤으면(보여 준 뒤면 아래에서, 이 차례면 rewrote) 들은 말이다
        if (moves.some((item) => item.field.id === field.id) && !rewrote.includes(`${doc.id}:${field.id}`)) { said.add(field.id); left.push({ field, line, value: "", heard: () => false }); continue; }
        if (refused.includes(field)) { const words = refusedValues(line); said.add(field.id); left.push({ field, line, value: "", refused: words, heard: (text) => Boolean(text) && !stillHas(words, text) }); }
        continue;
      }
      said.add(field.id);
      // 읽은 값이 있으면 지금 적힌 값이 그 말 속에 있다는 것만으로는 들은 것이 아니다('12,000원으로 해 주세요. 지금은 11,000원이잖아요')
      const inLine = (text: string) => (flat(line).includes(flat(text)) || (field.shape === "money" && numbersIn(text).some((amount) => amounts.includes(amount)))), carried = (text: string) => !(value && !raised.length && text === written) && inLine(text);
      // 올리는 폭만 말했으면('500원 올려') 앞에서 말했거나 적힌 금액에서 그만큼 바뀐 금액이 적혔나 본다
      const next = raised.length ? new Set([from, ...amountsSaid].flatMap((amount) => changedFrom(amount, line))) : null;
      left.push({ field, line, value: raised.length ? "" : value, carries: inLine(written), heard: (text, spec) => Boolean(text) && (carried(text) || Boolean(next && numbersIn(text).some((amount) => next.has(amount))) || (Boolean(value) && !raised.length && !differs(field, value, text, spec))) });
    }
    // '됐어요 · 그냥 서명 받아 주세요'라고 한 뒤면 그 앞의 말은 접은 것이다
    if (left.length === had && KEEP.test(line)) break;
    // 그 말 뒤에 우리가 지금 적힌 값을 보여 주었으면 손님이 안다
    for (const item of left.filter((other) => other.line === line && shown.includes(`${other.field.label}: ${now[other.field.id]}`))) left.splice(left.indexOf(item), 1);
  }
  const open = left.filter((item) => !item.heard(now[item.field.id]!, doc.spec, true));
  if (!open.length) return none;
  const read = async (id: string, version?: number) => { const found = await store.version(context.ownerHash, id, version).catch(() => null); return found?.content.kind === "document" ? found.content.spec : null; };
  const current = rows.find((row) => row.id === doc.id)?.version ?? 1;
  const older = (await Promise.all(Array.from({ length: Math.min(VERSIONS, current - 1) }, (_item, index) => read(doc.id, current - 1 - index)))).filter((spec) => spec !== null);
  const others = (await Promise.all(rows.filter((row) => row.id !== doc.id).slice(0, OTHERS).map((row) => read(row.id)))).filter((spec) => spec !== null).filter((spec) => ofThisTalk(kind, readFields(kind, spec), saidWith(context)));
  const wrote = (item: Left, specs: readonly DocSpec[], own: boolean) => specs.some((spec) => item.heard(readFields(kind, spec)[item.field.id] ?? "", spec, own));
  // 옛 판에 적힌 값은 이 말로 적힌 것이어야 한다 — 앞에서 같은 값을 말한 적이 있으면('12,000원' → '11,000원' → 다시 '12,000원') 그때 적힌 것일 수 있다. 아니라고 한 값은 있다가 없어진 적이 있어야 한다
  const users = (context.history ?? []).filter((turn) => turn.role === "user").map((turn) => turn.text), before = (item: Left) => users.slice(0, Math.max(0, users.lastIndexOf(item.line)));
  const first = (item: Left) => !before(item).some((line) => (item.refused ? refusedValues(line).some((word) => item.refused!.includes(word)) : Boolean(item.value) && (flat(line).includes(flat(item.value)) || (item.field.shape === "money" && moneyIn(line).some((amount) => numbersIn(item.value).includes(amount))))));
  const dropped = (item: Left) => older.some((spec, at) => item.heard(readFields(kind, spec)[item.field.id] ?? "", spec, true) && older.slice(at + 1).some((past) => !item.heard(readFields(kind, past)[item.field.id] ?? "", past, true)));
  const says = (line: string, field: DocField) => flat(line).includes(flat(now[field.id]!)) || (field.shape === "money" && moneyIn(line).some((amount) => numbersIn(now[field.id]!).includes(amount)));
  const fixed = (item: Left) => Boolean(item.carries) && !before(item).some((line) => says(line, item.field)) && older.some((spec) => (readFields(kind, spec)[item.field.id] ?? "") !== now[item.field.id]);
  const kept = open.filter((item) => !fixed(item)).filter((item) => !(first(item) && (item.refused ? dropped(item) : wrote(item, older, true))) && !(!item.refused && wrote(item, others, false)));
  return { fields: kept.map((item) => item.field), lines: [...new Set(kept.map((item) => item.line))].reverse(), values: Object.fromEntries(kept.filter((item) => item.value).map((item) => [item.field.id, item.value])) };
}
