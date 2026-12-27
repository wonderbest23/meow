import raw from "../../data/talk/document-asks.json";
import type { DocSpec } from "../artifacts/types";
import type { TalkToolContext } from "../talk/tools";
import { ofThisTalk, whoseContract, type Whose, type WhoseHint } from "./contract-person";
import type { DocumentAskKind, DocumentHere } from "./document-asks";
import { givenFields, kindFields, readFields, signerField } from "./document-fields";
import { moneyIn } from "./numbers-said";
import { answerAsked } from "../sign-link/tool";
import { carriesTerms } from "./sign-follow";

/*
 * 어느 계약서인가 — 이미 있는 계약서를 고치는 말인지, 새로 쓰는 말인지. 확실하지 않으면 쓰지 않는다: AI 에게 한 번 묻고(번호와 함께), 그래도 모르면 손님에게 묻는다.
 * 2026-12-28 독립 대조: '이름이 김민지가 아니라 김민주예요'에 AI 가 문서 번호를 빠뜨리자 코드가 새 사람으로 보고, 약속(4대 보험 · 밥값)이 빠진 새 계약서를 만들어 같은 차례에 서명 카드를 냈다.
 *   '한 명 더 뽑았어요 …'에 이름 없이 두 번 부르자 앞 직원의 계약서를 덮었다. 두 말을 낱말로 가르지 않는다 — 뜻은 AI 가 읽고, AI 가 말하지 않으면 손님이 정한다.
 * AI 가 번호를 넘겨도 묻는 때: 손님이 '한 명 더 뽑았어요'라고 했는데 앞 직원의 번호로 고치려 할 때(앞 직원의 조건이 덮인다). 손님이 우리 물음에 답했으면 AI 의 번호 · "new" 보다 그 답이 먼저다.
 * 묻지 않는 때: AI 가 번호나 "new" 를 넘겼을 때 · 그 이름의 계약서가 이미 있을 때 · 이 사람의 조건을 손님이 다 말했을 때(새 계약서가 분명하다) · 첫 계약서.
 * 손님의 답('이름만 바꿔 주세요' · '새로 만들어 주세요')은 우리가 물은 두 갈래의 답이라 코드가 읽는다.
 * 부르는 곳: make_document(lib/artifacts/talk.ts) · request_signature(lib/integrations/tools.ts). 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6-9)
 */
const SAY = (raw as unknown as { whichSay: { rename: string; vague: string; of: string; before: string; replyNew: string; replyFix: string; another: string } }).whichSay;
const NEW = new RegExp(SAY.replyNew), FIX = new RegExp(SAY.replyFix), ANOTHER = new RegExp(SAY.another);
/** 물음의 끝 — 바로 앞 답이 이 물음이었나 볼 때 */
const TAIL = SAY.vague.split(",").at(-1)!.trim();
const NAMED = SAY.of.replace("{name}", "([가-힣]{2,4})"), pattern = (text: string) => new RegExp(text.replace("?", "\\?").replace("{old}", NAMED).replace("{new}", NAMED));
const RENAME = pattern(SAY.rename), VAGUE = pattern(SAY.vague);
type Old = { id: string; name: string };

/** 바로 앞에 우리가 물은 두 갈래 — 어느 계약서(old)에서 이름만 바꿀지, 누구(name)의 것을 새로 만들지. reply: 손님의 답(하나만 짚었을 때) */
function askedLast(context: TalkToolContext, rows: Whose["rows"]): { old: Old | null; name: string; reply: "new" | "fix" | null } | null {
  const asked = [...(context.history ?? [])].reverse().find((turn) => turn.role === "assistant")?.text ?? "", said = String(context.said.at(-1) ?? "");
  if (!asked.includes(TAIL)) return null;
  const rename = asked.match(RENAME), old = rename?.[1] ?? asked.match(VAGUE)?.[1] ?? "", fresh = NEW.test(said), fix = FIX.test(said);
  return { old: rows.find((row) => row.name === old) ?? null, name: rename?.[2] ?? "", reply: fresh === fix ? null : fresh ? "new" : "fix" };
}
/** 이번 말이 준 조건 가운데 그 계약서에 적힌 것과 다를 수 있는 칸 — 칸 이름 없이 말한 금액('김민지는 11,500원')이면 금액이 적힌 칸 전부 */
export function toldTerms(kind: DocumentAskKind, latest: string, written: Record<string, string>): string[] {
  const told = givenFields(kind, [latest]), own = kindFields(kind).filter((field) => !field.shared && !field.ask_ai && field.id !== signerField(kind));
  const read = own.filter((field) => told[field.id]).map((field) => field.id), known = new Set([...Object.values(told), ...Object.values(written)].flatMap(moneyIn));
  return moneyIn(latest).every((amount) => known.has(amount)) ? read : [...new Set([...read, ...own.filter((field) => moneyIn(written[field.id] ?? "").length > 0).map((field) => field.id)])];
}
/** 이름이 틀렸다는 말인가 — 바른 이름이 무엇인지는 AI 가 읽는다. 여기서는 옛 이름의 계약서에 서명 카드를 낼지만 본다 */
const MISNAMED = new RegExp((raw as unknown as { misnamed: string }).misnamed);
export const misnamed = ({ newName }: Whose, written: string, latest: string): boolean => {
  // 빈칸은 없애고 본다 — 빈칸 수천 개를 붙여 넣은 글에서 느려지지 않게
  const line = latest.replace(/[^\S\n]+/g, " "), close = line.replace(/ /g, "");
  return Boolean(written) && (Boolean(newName && newName !== written) || MISNAMED.test(line) || [written, written.length === 3 ? written.slice(1) : written].some((word) => new RegExp(`${word}(?:씨|님)?(?:이|가|은|는)?(?:아니라|아니고|아니에요|아녜요|아니야|아닌데)`).test(close)));
};
/** 말한 값이 적힌 값과 다른가 — 같은 뜻의 군말('매주')은 빼고, 계약서 글 어디에든 그대로 있으면 같다. 요일만은 따로 견준다('월·수'는 '월·수·금' 안에 있어도 다르다) */
export function differs(told: string, written: string, spec: DocSpec): boolean {
  const days = (text: string) => [...new Set((text.replace(/\d+\s*[년월일시분]/g, " ").replace(/요일/g, " ").match(/(?<![가-힣])[월화수목금토일]+(?![가-힣])/g) ?? []).join(""))].sort().join(""), now = days(told);
  return Boolean(now && now !== days(written)) || !carriesTerms(spec, [told.replace(/매주|매월|매달/g, "")]);
}
/** 이 대화에서 만들었거나 이번 말이 그 이름을 짚은 계약서가 있나(here) · 다른 대화의 것만 있나(stored) — 맨 위 문서만 보면 견적서를 하나 더 만든 뒤 있는 계약서를 없다고 한다 */
export const documentHere: DocumentHere = async (context, kind) => {
  if (!context.artifacts) return "none";
  const { rows, name, named } = await whoseContract(context, kind, {});
  if (!rows.length) return "none";
  if (named && rows.some((row) => row.name === name)) return "here";
  for (const row of rows.slice(0, 5)) {
    const found = await context.artifacts.store.version(context.ownerHash, row.id).catch(() => null);
    if (found?.content.kind === "document" && ofThisTalk(kind, readFields(kind, found.content.spec), context.said)) return "here";
  }
  return "stored";
};
/** 이번 말이 문서를 종류로 짚었나 — 제목의 끝 낱말('단체 주문 견적서' → 견적서 · '근로계약서 (김민지)' → 근로계약서 또는 계약서) */
const says = (title: string, line: string): boolean => {
  const word = title.replace(/\(.*$/, "").match(/[가-힣A-Za-z]{2,}/g)?.at(-1) ?? "";
  return Boolean(word) && [...word].some((_letter, at) => (at === 0 || word.length - at >= 3) && line.includes(word.slice(at)));
};
/** 서명할 문서를 '방금 만든 것'으로 넘겼는데 손님은 다른 종류의 문서를 말했다('계약서 서명 받아 주세요' — 맨 위는 견적서) — 손님이 말한 종류의 가장 새 문서. 아니면 null */
export async function spokenDocument(context: TalkToolContext, top: { artifactId: string; title: string } | null): Promise<string | null> {
  const line = String(context.said.at(-1) ?? "").replace(/\s+/g, "");
  if (!top || says(top.title, line)) return null;
  const rows = await context.artifacts?.store.list(context.ownerHash).catch(() => []) ?? [];
  return [...rows].filter((row) => row.kind === "document" && row.id !== top.artifactId && says(row.title, line)).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))[0]?.id ?? null;
}
const nameOf = ({ name }: Old) => (name ? SAY.of.replace("{name}", name) : SAY.before);
const question = (old: Old, name: string) => (name ? SAY.rename.replace("{new}", SAY.of.replace("{name}", name)) : SAY.vague).replace("{old}", nameOf(old));

/** 물음을 맡아 둔다 — AI 가 도구 없이 끝내면 이 물음이 답이다. 처음 묻는 것이면 true */
function hold(context: TalkToolContext, step: string, whose: Whose, old: Old, name: string): boolean {
  const turn = context.turn;
  if (!turn) return false;
  const which = (turn.which ??= { asked: [], open: [] }), key = `${step}:${name || old.id}`, first = !which.asked.includes(key) && !turn.promiseAsked?.includes(whose.name);
  which.asked.push(key);
  // 그 계약서에 지금 적힌 글을 맡아 두었으면 거둔다 — 물음 하나만 남긴다
  answerAsked(context, { id: old.id, title: "" });
  which.open = [...which.open.filter((item) => item.name !== name || item.id !== old.id), { name, id: old.id, line: question(old, name) }];
  turn.owed = which.owed ??= () => [turn.promiseOwed?.() ?? "", ...which.open.map((item) => item.line)].filter(Boolean).join("\n\n");
  return first;
}
/** 답이 왔다 — 그 물음을 거둔다 */
function settle(context: TalkToolContext, whose: Whose): void {
  const turn = context.turn, which = turn?.which;
  if (!turn || !which?.open.length) return;
  which.open = which.open.filter((item) => item.name && item.name !== whose.name && item.id !== whose.id);
  if (!which.open.length && turn.owed === which.owed) turn.owed = turn.promiseOwed;
}
/** 모르는 채로 멈춘다 — 처음이면 AI 에게, 두 번째면 손님에게 */
export function askWhich(context: TalkToolContext, step: "make" | "sign", whose: Whose, old: Old, name: string): Record<string, unknown> {
  const { kind } = whose;
  if (!hold(context, step, whose, old, name)) return { status: "needs_details", sign: "needs", sent: false, narrated: true, note: "It is still unclear which contract this is about, so nothing was written and no signing card was shown. The service asked the founder. Your turn ends here: write nothing." };
  const have = whose.rows.map((row) => `${kind.title} (${row.name || "no name yet"}) artifact_id "${row.id}"`).join(", "), field = `fields.${signerField(kind)}`;
  return { status: "needs_fields", note: `${name ? `There is no ${kind.title} for ${name} yet, but` : `You did not say which contract this is, and`} the founder already has: ${have}. Only you can read which one they mean. If their message changes one of these - a corrected or replaced name too - call make_document with that artifact_id and pass what changes in \`fields\`${name ? ` (the name in \`${field}\`)` : ""}; everything else in it, promises included, stays. If it is for another person, call make_document with artifact_id "new"${name ? "" : ` (and their name in \`${field}\` if the founder gave it)`} and every value the founder gave for that person. If the founder asked for a signature, the signing card follows by itself. Write nothing before it.` };
}

export type Which = { whose: Whose; /** 여기서 차례를 멈춘다 */ stop?: Record<string, unknown>; /** 손님이 답으로 정했다 — 'fix' 는 그 계약서의 새 판, 'new' 는 새 계약서 */ reply?: "new" | "fix" };
export async function whichContract(context: TalkToolContext, kind: DocumentAskKind, hint: WhoseHint, step: "make" | "sign"): Promise<Which> {
  let whose = await whoseContract(context, kind, hint);
  const latest = String(context.said.at(-1) ?? ""), here = context.turn?.docs ?? [];
  const last = whose.rows.some((row) => here.includes(row.id)) ? null : askedLast(context, whose.rows), reply = last?.reply ?? null;
  // 손님의 답이 먼저다 — '새로 만들어 주세요'에 앞 계약서의 번호를, '이름만 바꿔 주세요'에 "new" 를 넘겨도
  if (reply && last?.old && (reply === "new" ? hint.id === last.old.id || hint.fresh : hint.fresh)) { hint = { ...hint, id: reply === "new" && hint.id === last.old.id ? null : hint.id, fresh: false }; whose = await whoseContract(context, kind, hint); }
  // 물음에 답하지 않고 서명만 부탁했다 — 바로잡지 않은 이름 · 고치지 않은 조건으로 서명 카드를 내지 않는다. 계약서의 사람을 짚어 말했으면('김민지 계약서로 서명') 그것이 답이다
  if (last?.old && !reply && step === "sign" && !whose.named) return { whose, stop: askWhich(context, step, whose, last.old, last.name) };
  // 이름을 바로잡을지 물은 답이면 그 물음의 두 사람이다 — AI 가 이름을 빠뜨리거나 앞 이름을 넘겨도
  const renaming = reply && last?.old && last.name && !hint.id && !hint.fresh && !whose.named ? { old: last.old, name: last.name } : null;
  const vague = !hint.id && !hint.fresh && whose.id && !here.includes(whose.id) && (reply ? !whose.named : step === "make" && !whose.sure) ? { id: whose.id, name: whose.name } : null, kept = whose.id && !reply && !here.includes(whose.id) ? { id: whose.id, name: whose.name } : null;
  // 새 직원을 말했는데 앞 직원의 계약서에 쓰려 한다(그 사람을 짚어 말하지 않았거나, 같은 이름의 새 계약서라고 했다)
  const another = kept && step === "make" && (hint.fresh || !whose.named) && ANOTHER.test(latest) && toldTerms(kind, latest, {}).length > 0 ? kept : null;
  const old = renaming?.old ?? vague ?? another ?? whose.rival;
  if (!old) { settle(context, whose); return { whose }; }
  const name = renaming?.name ?? (vague ? "" : another ? whose.newName : whose.name);
  if (reply === "new") { const made = await whoseContract(context, kind, { ...hint, ...(renaming ? { signer: name } : {}), id: null, fresh: true, replied: true }); settle(context, whose); return { whose: made, reply }; }
  // 서명만 부른 차례의 '고쳐 주세요' — 무엇을 고칠지는 코드가 모른다(이름만 바꾸는 것은 안다)
  if (reply === "fix" && (name || step === "make")) { const kept = await whoseContract(context, kind, { ...hint, id: old.id }); settle(context, whose); return { whose: name ? { ...kept, signer: name } : kept, reply }; }
  // 한 말에 두 사람의 조건을 준 서명 부탁은 조건부터 AI 가 읽는다(lib/integrations/tools.ts) — 읽고도 서명만 다시 부르면 여기서 묻는다
  if (step === "sign" && whose.mixed && toldTerms(kind, latest, {}).length && !context.turn?.promiseAsked?.includes(whose.name)) return { whose };
  return { whose, stop: askWhich(context, step, whose, old, name) };
}
