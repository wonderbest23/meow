import type { DocSpec, TalkArtifactCard } from "../artifacts/types";
import type { TalkOutboundCard } from "../integrations/card";
import raw from "../../data/talk/document-asks.json";
import type { TalkToolContext } from "../talk/tools";
import { SIGN_LIMITS } from "./config";
import { cleanName, squashName } from "./domain";
import { documentKind } from "../integrations/document-asks";
import { kindFields, kindSigner, needsLine, readFields } from "../integrations/document-fields";
import { heardOf, strayOf, whoseContract } from "../integrations/contract-person";
import { notWritten, unanswered } from "../integrations/not-written";
import { fieldsOn, onlySigning, openPromises, PROMISE_WRONG, promiseFields, promisesHeld, promisesOf, promisesOn, termsOn, touches } from "../integrations/document-promises";

/*
 * 대화 도구 request_signature 의 자체 서명 링크 갈래 — 스위치 SIGN_LINK_ENABLED 가 켜졌을 때만(context.integrations.ownSign). 도구 이름 · 카드 종류(outbound · sign)는 그대로.
 *   업체 · 받을 곳(휴대폰 · 메일)이 없다 — 손님이 카드의 [서명 링크 만들기] 뒤 링크를 복사 · 공유해 직접 건넨다
 *   이름은 손님이 이 대화에서 말한 것만(서명할 사람 · 보낸 사람). 문서는 모음함의 문서 항목만. 기한 1~14일
 *   카드만 낸다 — 링크는 손님이 단추를 누를 때 서버가 만든다(/api/talk/outbound action sign). AI 는 링크 · 토큰을 보지 못한다
 * 규칙 시험: scripts/sign-link.test.ts
 */
export const OWN_SIGN_SHAPE = {
  description: "Prepare an electronic signature request for a document in the founder's 모음함, signed through an 오늘창업 sign link (no outside service, no phone number or email needed). This only shows an approval card with the document name, the signer's name and the deadline - nothing happens until the founder taps 서명 링크 만들기 on the card; then the founder copies or shares the link to the signer themselves. `document`: the 모음함 item id, or \"latest\" for the document just made in this chat. `signer_name`: exactly as the founder wrote it. `sender_name`: optional - the founder's own name or business name, only if they said it in this chat. `days`: 1-14 (default 7). Do not ask for the signer's phone number or email. If the document is not in 모음함 yet (for example a 근로계약서 still to be made), call this tool straight away with document \"latest\" and write nothing before it: the service itself asks the founder the fixed details for that document type.",
  input_schema: { type: "object", properties: {
    document: { type: "string", description: "모음함 item id, or \"latest\"." },
    signer_name: { type: "string", description: "Signer's name as the founder wrote it." },
    sender_name: { type: "string", description: "Optional: the founder's name or business name as they wrote it in this chat." },
    days: { type: "number", description: "Days the signer has to sign (1-14, default 7)." },
  }, required: ["document"] },
} as const;

const DOC_LINE = (raw as unknown as { signNeeds: { doc: string } }).signNeeds.doc;
/**
 * 서명할 문서 카드 — 이 차례에 그 문서 카드가 아직 없으면 같이 낸다(2026-12-10 점검 14차 23: 서명 카드만 나와 손님이 무엇에 서명받는지 볼 수 없었다).
 * 문서를 이 차례에 만들었으면(make_document — turn.docs) 이미 있다
 */
export async function showSignedDocument(context: TalkToolContext, doc: { artifactId: string; version: number; title: string }, callId: string): Promise<void> {
  if (context.turn?.docs?.includes(doc.artifactId)) return;
  const summary = await context.artifacts?.store.read(context.ownerHash, doc.artifactId).then((found) => found?.summary ?? null).catch(() => null);
  const card: TalkArtifactCard = { kind: "artifact", id: `${callId}-doc`.slice(-120), artifactId: doc.artifactId, what: "document", title: summary?.title ?? doc.title, line: DOC_LINE, version: summary?.version ?? doc.version, ...(summary?.format ? { format: summary.format } : {}), ...(summary && Date.parse(summary.updatedAt) ? { at: Date.parse(summary.updatedAt) } : {}) };
  context.emit({ type: "card", card });
  if (context.turn) { (context.turn.docs ??= []).push(doc.artifactId); context.turn.say.push(DOC_LINE); }
}
/**
 * 서명 카드를 내기 직전 — 서명할 문서에 '확인 필요'가 하나라도 남았으면 서명 카드를 내지 않고 그 문서 카드 + 빈 칸만 묻는 글(코드가 쓴 답 turn.owed). 아니면 null.
 * 자체 서명 링크 · 업체 서명 모두 이 문 하나를 지난다(lib/integrations/tools.ts). 2026-12-10 점검 16차 23: '확인 필요' 여덟 군데인 계약서에 서명 카드가 나갔다 — 규칙 시험: scripts/rule-sign-doc-ready.test.ts
 */
export async function holdUnready(context: TalkToolContext, doc: { artifactId: string; version: number; title: string }, callId: string): Promise<Record<string, unknown> | null> {
  answerAsked(context, { id: doc.artifactId, title: doc.title });
  const version = await context.artifacts?.store.version(context.ownerHash, doc.artifactId).catch(() => null);
  const spec = version?.content.kind === "document" ? version.content.spec : null;
  const line = needsLine(documentKind(doc.title), spec, doc.title);
  if (!line) return spec ? holdPromises(context, { ...doc, spec }, documentKind(doc.title), readFields(documentKind(doc.title), spec), callId) : null;
  await showSignedDocument(context, doc, callId);
  if (context.turn) context.turn.owed = () => line;
  return { status: "needs_details", sign: "needs", sent: false, narrated: true, note: "The document still has blank fields, so no signing card was shown. The service showed the document and asked the founder only for the blank fields. Your turn ends here: write nothing." };
}
/**
 * AI 에게 약속을 읽어 달라고 돌려보낼 때(lib/integrations/tools.ts freshSignDocument) — 그 뒤 AI 가 문서도 서명도 부르지 않고 끝내면 이 글이 답이다.
 * 2026-12-27 독립 대조: 돌려받은 AI 가 도구 없이 "가입으로 바꿔서 서명 링크를 준비했어요."라고만 쓰면 그 거짓 글이 그대로 나갔다(카드 없음). 아무 말도 안 하면 답 없는 차례가 됐다
 */
export function askPromises(context: TalkToolContext, line: string, doc: PromiseDoc): void {
  const turn = context.turn;
  if (!turn) return;
  if (!line) return;
  tellPromises(turn, { ...doc, line, held: true });
  turn.owed = turn.promiseOwed = () => heldPromises(turn);
}
/** 돌려보낸 일에 답이 왔다(그 계약서를 썼거나 서명 카드 앞까지 갔다) — 맡아 둔 글을 거둔다. 다른 사람 계약서의 일이면 그대로 둔다('둘 다 서명 받아 주세요') */
export function answerAsked(context: TalkToolContext, doc: PromiseDoc): void {
  const turn = context.turn, answers = (part: PromisePart) => Boolean(part.held) && (!part.id || part.id === doc.id || part.title === doc.title);
  if (!turn?.promiseOwed || !turn.promiseShown?.some(answers)) return;
  if (turn.owed === turn.promiseOwed) tellPromises(turn, null, (part) => !answers(part));
  if (turn.owed === turn.promiseOwed && turn.promiseShown.some((part) => part.held)) return;
  if (turn.owed === turn.promiseOwed) turn.owed = undefined;
  turn.promiseOwed = undefined;
}
/** 약속 글이 어느 계약서 것인지 — 번호와 제목('근로계약서 (김민지)'). crowd: 여러 사람의 계약서가 있다 — 하나만 보여도 누구 것인지 적는다 */
type PromiseDoc = { id: string; title: string; crowd?: boolean; /** 서명 이야기가 아니면 그대로 서명받는 길은 적지 않는다 */ plain?: boolean };
type PromisePart = NonNullable<NonNullable<TalkToolContext["turn"]>["promiseShown"]>[number];
/** 답 끝의 약속 글 — 계약서마다 하나(뒤의 것이 앞의 것을 대신한다). 빈 글이면 앞의 것도 그대로 */
export function showPromises(context: TalkToolContext, line: string, doc: PromiseDoc): void {
  // 보일 약속이 없는 계약서도 센다 — 한 차례에 둘이면 하나만 약속이 있어도 누구 것인지 적는다
  if (context.turn && (line || !context.turn.promiseShown?.some((item) => item.id === doc.id))) tellPromises(context.turn, { ...doc, line });
}
/** 한 차례에 계약서가 둘이면 둘 다 누구 것인지와 함께 — 2026-12-28 독립 대조: 뒤의 계약서 글이 앞 사람의 약속을 지운 채 서명 카드 두 장이 나갔다 */
function tellPromises(turn: NonNullable<TalkToolContext["turn"]>, part: PromisePart | null, keep: (part: PromisePart) => boolean = () => true): void {
  turn.promiseShown = [...(turn.promiseShown ?? []).filter((item) => keep(item) && item.id !== part?.id), ...(part ? [part] : [])];
  const at = turn.promiseTail ? (turn.tail ?? []).indexOf(turn.promiseTail) : -1;
  if (at >= 0) turn.tail!.splice(at, 1);
  turn.promiseTail = promiseText(turn);
  if (turn.promiseTail) (turn.tail ??= []).push(turn.promiseTail);
}
const promiseText = (turn: NonNullable<TalkToolContext["turn"]>): string => {
  const all = turn.promiseShown ?? [], rows = all.filter((item) => item.line && !item.held);
  if (rows.length < 2) return rows.map((item) => (all.length > 1 || item.crowd ? promisesOf(item.title, item.line) : item.line)).join("");
  return [...rows.map((item) => promisesOf(item.title, item.line, true)), ...(rows.some((item) => item.line.includes(PROMISE_WRONG)) ? [PROMISE_WRONG] : [])].join("\n\n");
};
const heldPromises = (turn: NonNullable<TalkToolContext["turn"]>): string => {
  const all = turn.promiseShown ?? [], rows = all.filter((item) => item.held);
  return rows.map((item) => (item.plain ? (all.length > 1 || item.crowd ? promisesOf(item.title, item.line, rows.length > 1) : item.line) : all.length > 1 || item.crowd ? promisesHeld(promisesOf(item.title, item.line, rows.length > 1), item.title.match(/\(([^()]+)\)$/)?.[1]) : promisesHeld(item.line))).join("\n\n");
};
/**
 * 서명 카드를 내기 직전 — 계약서의 약속(4대 보험 · 그 밖의 약속). 문서에 약속이 적혀 있으면 손님이 어떤 낱말로 말했든 카드 곁에 늘 보인다.
 * 이번 말이 그 약속을 짚었는데 AI 가 이 차례에 뜻을 읽어 그 문서와 맞추지 않았으면 카드를 잡는다 — 2026-12-27 독립 대조: '가입하는 걸로 바꿔서 서명 받아 주세요'에 '가입하지 않음'인 계약서로 서명 카드가 말없이 나갔다.
 * AI 가 넘긴 값의 근거가 손님 글에 없어 앞의 약속을 비웠을 때도 잡는다(promiseCleared) — 손님이 정한 약속이 빠진 계약서다. 새로 쓴 계약서에 손님이 꺼낸 약속이 빠졌을 때도 같다.
 * 손님이 말했는데 적지 못했고 아직 그 사실을 본 적이 없는 약속(open)이 있으면 먼저 보여 준다 — '아직 적지 않았어요'와 서명 카드가 같은 차례에 함께 나갔다(2026-12-28). 두 사람의 약속을 한 말에 했으면(mixed) 누구 것인지는 AI 가 읽었다.
 * 손님이 앞서 말한 값이 이 계약서에 적힌 적이 없으면(notWritten) 이 차례에 만든 문서여도 잡고, 그 칸에 지금 적힌 값을 보인다.
 * 이 차례에 만들거나 고친 문서여도 남아 있는 약속을 짚은 말이면 잡는다. '이대로 서명 받아 줘'처럼 서명 부탁뿐인 말은 잡지 않는다(나가는 길). 규칙 시험: scripts/rule-sign-doc-terms.test.ts 6) ~ 6-5)
 */
async function holdPromises(context: TalkToolContext, doc: { artifactId: string; version: number; title: string; spec: DocSpec }, kind: ReturnType<typeof documentKind>, now: Record<string, string>, callId: string): Promise<Record<string, unknown> | null> {
  const turn = context.turn, whose = kind ? await whoseContract(context, kind, { id: doc.artifactId }) : null, heard = whose ? heardOf(context, whose) : context;
  const open = openPromises(kind, now, heard), line = promisesOn(kind, now, open), part = { id: doc.artifactId, title: doc.title, crowd: whose?.crowd };
  if (!turn) return null;
  const latest = String(context.said.at(-1) ?? ""), made = turn.docs?.includes(doc.artifactId) ?? false, of = (field: { id: string }) => `${doc.artifactId}:${field.id}`, missing = promiseFields(kind).some((field) => !now[field.id] && turn.promiseCleared?.includes(of(field)));
  const left = whose ? (await notWritten(context, whose, { id: doc.artifactId, spec: doc.spec })).fields : [];
  // 이 차례에 AI 가 고쳐 넘겼는데 근거를 찾지 못해 적지 않은 값이 있다 — 옛 값으로 서명받지 않는다
  const unfit = (turn.unfit ?? []).filter((item) => item.id === doc.artifactId).flatMap((item) => kindFields(kind).filter((field) => field.id === item.field).map((field) => ({ field, value: item.value })));
  // 앞서 '…로 고칠까요?'라고 물은 것에 답을 듣지 못했다
  if (whose) unfit.push(...unanswered(context, whose, doc.artifactId, now).filter((item) => !unfit.some((other) => other.field.id === item.field.id)));
  left.push(...unfit.map((item) => item.field).filter((field) => !left.includes(field)));
  if (left.length) {
    await showSignedDocument(context, doc, callId);
    tellPromises(turn, { ...part, line: fieldsOn(termsOn(kind, now, open, left), now, [], unfit), held: true });
    turn.owed = () => heldPromises(turn);
    return { status: "needs_details", sign: "needs", sent: false, narrated: true, note: "The founder gave a value earlier that was never written in this contract, so no signing card was shown. The service showed what the document says now. Your turn ends here: write nothing." };
  }
  // 말한 요일 · 시각이 적힌 것과 다른데 AI 가 읽고도 서명을 불렀다 — 지금 적힌 값을 카드 곁에 보인다('토요일도 나와요. 서명 받아 주세요')
  const stray = kind && whose ? strayOf(context, whose, now) : [], beside = stray.length ? termsOn(kind, now, open, stray) : line;
  if (!line && !missing) { showPromises(context, turn.promiseShown?.some((item) => item.id === part.id && item.line) ? "" : beside, part); return null; }
  const unread = !onlySigning(whose?.plain ?? latest) && promiseFields(kind).some((field) => (now[field.id] ? touches(kind, field, now[field.id]!, latest) : open.has(field.id) && !(made && whose?.mixed)) && !turn.promiseRead?.includes(of(field)));
  if (!unread && !missing) { if (!turn.promiseShown?.some((item) => item.id === part.id)) showPromises(context, beside, part); return null; }
  await showSignedDocument(context, doc, callId);
  tellPromises(turn, { ...part, line: (made && turn.promiseShown?.find((item) => item.id === part.id)?.line) || line, held: true });
  turn.owed = () => heldPromises(turn);
  return { status: "needs_details", sign: "needs", sent: false, narrated: true, note: "The founder's latest message talks about a promise in this contract, but the document was not matched to it, so no signing card was shown. The service showed what the document says now. Your turn ends here: write nothing." };
}
/**
 * 서명할 사람 — 칸 표가 있는 문서 종류(근로계약서)면 그 문서의 서명할 사람 칸 값(AI 가 넘긴 이름은 보지 않는다). 표에 그 칸이 없는 종류면 null(AI 가 넘긴 이름 — 손님이 말한 것만).
 * 2026-12-10 점검 17차 23: 서명할 사람이 제목에서 잘린 '민지네커'였다 · AI 가 넘긴 대표자 이름도 손님이 말했으니 통과했다 — 규칙 시험: scripts/rule-sign-signer-from-fields.test.ts
 */
export async function signerFromDocument(context: TalkToolContext, doc: { artifactId: string; title: string }): Promise<string | null> {
  const kind = documentKind(doc.title);
  if (kindSigner(kind, null) === null) return null;
  const version = await context.artifacts?.store.version(context.ownerHash, doc.artifactId).catch(() => null);
  // 문서 내용을 읽을 수 없으면(결과물 저장소가 없는 길) 예전 길 — 손님이 말한 이름만
  if (version?.content.kind !== "document") return null;
  return kindSigner(kind, version.content.spec) ?? "";
}
const NAME_LINE = (raw as unknown as { signNeeds: { name: string } }).signNeeds.name;
/** 서명할 사람 칸이 빈 문서 — 서명 카드 없이 누가 서명하는지 묻는다(코드가 쓴 답) */
export function askSigner(context: TalkToolContext): Record<string, unknown> {
  if (context.turn) context.turn.owed = () => NAME_LINE;
  return { status: "needs_details", sign: "needs", sent: false, narrated: true, note: "The document does not say who signs, so no signing card was shown. The service asked the founder for the signer's name. Your turn ends here: write nothing." };
}
const said = (value: string, lines: readonly string[]) => { const needle = squashName(value); return needle.length > 0 && lines.some((line) => squashName(String(line ?? "")).includes(needle)); };
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** 이 차례에 이 문서의 서명 카드를 이미 냈나 — AI 가 한 걸음에 만들기와 서명을 함께 부르면 같은 문서에 서명 카드가 둘 나갔다. 처음이면 적어 두고 null */
export function signShown(context: TalkToolContext, doc: { artifactId: string; version: number }): Record<string, unknown> | null {
  const key = `${doc.artifactId}:${doc.version}`, turn = context.turn;
  if (turn?.signed?.includes(key)) return { status: "waiting_for_approval", sent: false, narrated: true, note: "The signing card for this very document is already shown in this turn, so no second one was made. For another document pass its own id. Write nothing." };
  if (turn) (turn.signed ??= []).push(key);
  return null;
}
export async function runOwnSignature(context: TalkToolContext, input: Record<string, unknown>, callId: string): Promise<unknown> {
  const integrations = context.integrations;
  if (!integrations?.ownSign) return { error: "signature requests are not available right now" };
  const asked = cleanName(clip(input.signer_name, 60));
  const senderRaw = cleanName(clip(input.sender_name, 60));
  const sender = senderRaw && said(senderRaw, context.said) ? senderRaw : "";
  const doc = await integrations.document(clip(input.document, 60) || "latest").catch(() => null);
  if (!doc && (!asked || !said(asked, context.said))) return { error: "the founder did not give this signer name in the chat - ask them for it" };
  if (!doc) return { error: "no such document in the founder's 모음함 - make the document first (make_document) or ask which one" };
  const held = await holdUnready(context, doc, callId);
  if (held) return held;
  // 서명할 사람은 문서의 칸 값(칸 표가 있는 종류) — 없으면 묻는다. 표가 없는 종류만 AI 가 넘긴 이름(손님이 말한 것)
  const fixed = await signerFromDocument(context, doc);
  if (fixed === "") return askSigner(context);
  const name = fixed ?? asked;
  if (!name || (fixed === null && !said(name, context.said))) return { error: "the founder did not give this signer name in the chat - ask them for it" };
  const days = Math.min(SIGN_LIMITS.maxDays, Math.max(SIGN_LIMITS.minDays, Math.round(typeof input.days === "number" && Number.isFinite(input.days) ? input.days : 7)));
  const shown = signShown(context, doc);
  if (shown) return shown;
  const ticket = await integrations.signTicket({ id: callId, provider: "own", artifactId: doc.artifactId, version: doc.version, title: doc.title, signer: { name, via: "link", contact: "" }, days, ...(sender ? { sender } : {}) });
  const rows = [
    { name: "문서", value: doc.title },
    { name: "서명할 사람", value: name },
    ...(sender ? [{ name: "보내는 사람", value: sender }] : []),
    { name: "보내는 방법", value: "서명 링크(복사 · 공유)" },
    { name: "기한", value: `${days}일` },
  ];
  const card: TalkOutboundCard = { kind: "outbound", id: callId, mode: "sign", via: "link", title: "서명 요청", line: `${name}님께 받을 서명 링크를 만들게요.`, emoji: "✍️", site: "", rows, verb: "서명 링크 만들기", question: "이대로 서명 링크를 만들까요?", ticket };
  await showSignedDocument(context, doc, callId);
  context.emit({ type: "card", card });
  // 한 차례에 묻는 것 하나(14차 23) — 카드가 제 질문('이대로 서명 링크를 만들까요?')과 단추를 가진다. 글은 코드가 쓴다(narrated — AI 가 앞서 쓴 '카드에서 … 눌러 주세요'는 엔진이 거둔다)
  return { status: "waiting_for_approval", sent: false, narrated: true, note: "Only an approval card is shown, next to a card of the document to be signed. No link exists yet - it is made only when the founder taps the card button, and the founder shares it themselves. The signed copy goes to 모음함 when the signer signs. Do not say you sent anything. Your turn ends here: write nothing." };
}
