import raw from "../../data/talk/document-asks.json";
import type { TalkToolContext } from "../talk/tools";
import { hasFinalConsonant, withEul, withIGa } from "../josa";

/*
 * 서명을 받으려는데 모음함에 그 문서가 아직 없을 때 — 문서 종류(근로계약서 …)마다 고정된 짧은 목록을 코드가 묻는다(표 한 곳 data/talk/document-asks.json).
 * 2026-12-09 손님 대화 점검 5차 23: 같은 부탁("알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요")에 앞 차례는 둘, 이번엔 셋을 물었고, 계약서를 만든 뒤 무엇이 오는지 말하지 않았다.
 *   request_signature 가 문서를 찾지 못했고 이번 말이 표의 문서 종류를 말하면 — 고정 목록 + '계약서를 만들면 서명 카드로 이어 간다' 한 줄을 코드가 쓰고 차례를 닫는다(narrated — AI 가 앞서 쓴 글은 엔진이 거둔다)
 *   표에 없는 문서 · 문서가 이미 있으면 예전 길 그대로. 규칙 시험: scripts/rule-sign-doc-asks.test.ts
 * 2026-12-10 점검 6차 23: AI 가 request_signature 를 부르지 않고 다른 두 질문을 지어냈다 — 표가 도는 것이 AI 의 선택에 달려 있었다.
 *   이번 말이 표의 문서 종류 + 서명 말(signWords)이고 모음함에 그 문서가 없으면 엔진이 AI 를 부르기 전에(도구의 before — lib/talk/engine.ts) 같은 글을 쓰고 닫는다.
 *   '그 문서가 있다' = 이 대화에서 만든 그 종류 문서가 모음함에 있을 때(아래 documentState). 규칙 시험: scripts/rule-sign-doc-preroute.test.ts
 */
type Kind = { id: string; title: string; names: string[]; asks: string[] };
export type DocumentAskKind = Kind;
type Unavailable = { lead: string; make: string; has: string; plain: string };
type AskText = { missing: string; renew: string; next: { link: string; service: string } };
const TABLE = raw as unknown as { kinds: Kind[]; signWords: string[]; unavailable: Unavailable; ask: AskText; existing: string[]; writes: string; terms: { number: string; name: string; minNumbers: number } };
export const DOCUMENT_ASK_TABLE = TABLE;
export const DOCUMENT_ASK_KINDS: readonly Kind[] = TABLE.kinds;

const squash = (value: string) => value.replace(/\s+/g, "");
/** 이번 손님 말이 말한 문서 종류 — 없으면 null */
export function documentKind(said: string): Kind | null {
  const text = squash(said);
  return DOCUMENT_ASK_KINDS.find((kind) => kind.names.some((name) => text.includes(squash(name)))) ?? null;
}
/** 이번 말이 표의 문서 종류 + 서명 부탁인가 — 그 종류(아니면 null) */
export function signatureAsk(said: string): Kind | null {
  const kind = documentKind(said);
  return kind && TABLE.signWords.some((word) => said.includes(word)) ? kind : null;
}

/**
 * 고정 목록 글 — 첫 줄(없음 missing · 예전 것은 있지만 이번 부탁의 문서가 아님 renew) · 번호 목록(표의 묻는 것 모두 — 한 번에) · 만든 뒤 이어지는 것 한 줄(서명 링크 카드 · 서명 요청 카드).
 * 글은 모두 표(data/talk/document-asks.json ask) — 2026-12-10 점검 14차 23
 */
export function documentAskText(kind: Kind, via: "link" | "service", lead: "missing" | "renew" = "missing"): string {
  const list = kind.asks.map((ask, index) => `${index + 1}. ${ask}`).join("\n");
  const first = TABLE.ask[lead].replaceAll("{title_ga}", withIGa(kind.title)).replaceAll("{title_eul}", withEul(kind.title)).replaceAll("{n}", String(kind.asks.length));
  return `${first}\n\n${list}\n\n${TABLE.ask.next[via]}`;
}

/*
 * 서명을 받을 수 없는 상태(context.integrations 없음 — 서명 링크 · 업체 보내기가 꺼졌거나 서명 표 열쇠가 없다)의 글 — 표 data/talk/document-asks.json unavailable.
 * 2026-12-10 점검 7차 23: 운영에 서명 표 열쇠가 없어 request_signature 가 빠졌는데, 앞길(before)도 그 도구와 함께 빠져 AI 가 '전자서명으로 받게 도와드릴게요'라고 답했다.
 *   make  결과물(문서 만들기)이 있으면 그 문서를 만들 고정 목록 · plain 없으면 직접 주고받으라는 한 줄 · has 그 문서가 이미 모음함에 있으면
 * 규칙 시험: scripts/rule-sign-preroute-real-context.test.ts
 */
export function documentUnavailableText(kind: Kind, mode: "make" | "has" | "plain"): string {
  const list = kind.asks.map((ask, index) => `${index + 1}. ${ask}`).join("\n");
  const fill = (text: string) => text.replaceAll("{title_eun}", `${kind.title}${hasFinalConsonant(kind.title) ? "은" : "는"}`).replaceAll("{title_eul}", withEul(kind.title)).replaceAll("{title}", kind.title).replaceAll("{n}", String(kind.asks.length)).replaceAll("{list}", list);
  return `${TABLE.unavailable.lead} ${fill(TABLE.unavailable[mode])}`;
}

/** 이 글이 코드가 쓴 고정 목록 글인가(어느 종류 · 어느 길이든) — 지난 차례를 배경으로 표시할 때(lib/talk/engine.ts talkMessages · 도구의 wrote) */
export const isDocumentAskText = (text: string): boolean => DOCUMENT_ASK_KINDS.some((kind) => (["link", "service"] as const).some((via) => (["missing", "renew"] as const).some((lead) => text.includes(documentAskText(kind, via, lead)))) || (["make", "has", "plain"] as const).some((mode) => text.includes(documentUnavailableText(kind, mode))));

/** 이번 말이 이미 만든 문서를 가리키나('모음함에 있는 …' · '방금 만든 …' · '이거' — 표 existing) */
export const refersExisting = (said: string): boolean => TABLE.existing.some((word) => said.includes(word));
/** 이 대화에서 만든(또는 이번 말이 이름을 짚은) 그 종류의 문서가 있나 — lib/integrations/which-contract.ts documentHere */
export type DocumentHere = (context: TalkToolContext, kind: Kind) => Promise<"here" | "stored" | "none">;
const WRITES = new RegExp(TABLE.writes);
/**
 * 모음함에 이번 부탁의 그 종류 문서가 있나 — 번호로 가리킨 문서면 있다. 이 대화에서 만든 것 · 이번 말이 이름을 짚은 것도 있다(새로 쓰겠다는 말이 아니면).
 * 다른 대화의 것은 이번 말이 이미 만든 문서를 가리킬 때만 — 2026-12-10 점검 14차 23: 예전(다른 대화)에 만든 빈 계약서가 맨 위에 있어 '있다'로 보고 이름만 물었고, 다음 차례에 새 조건이 없는 그 문서에 서명 카드를 냈다.
 *   2026-12-28: 방금 만든 계약서를 두고 '근로계약서 서명 받아 주세요'에 조건 여섯 가지를 다시 물었다 · 견적서를 하나 더 만들었더니 있는 계약서를 '아직 없어서'라고 했다 — 맨 위 문서만 보아서다.
 * 반환: has(이번 문서 있음) · older(같은 종류 예전 문서만 있음 — renew 목록) · none
 */
async function documentState(context: TalkToolContext, kind: Kind, ref: string, said: string, here?: DocumentHere): Promise<"has" | "older" | "none"> {
  const doc = await context.integrations?.document(ref || "latest").catch(() => null);
  if (doc && ref && ref !== "latest") return "has";
  const stored = await here?.(context, kind) ?? "none", top = Boolean(doc && ofKind(kind, doc.title));
  if (stored === "here" && !WRITES.test(said)) return "has";
  if (!top && stored === "none") return "none";
  return refersExisting(said) ? "has" : "older";
}
const ofKind = (kind: Kind, title: string | undefined): boolean => kind.names.some((name) => squash(title ?? "").includes(squash(name)));
function asked(context: TalkToolContext, kind: Kind, lead: "missing" | "renew" = "missing"): Record<string, unknown> {
  if (context.turn) (context.turn.tail ??= []).push(documentAskText(kind, context.integrations?.ownSign ? "link" : "service", lead));
  return { status: "needs_details", narrated: true, document: kind.title, asks: kind.asks, note: `The ${kind.title} is not in 모음함 yet. The service asked the founder the fixed details for it and said a signing card follows once it is made. Your turn ends here: write nothing. Next turn, when the founder answers, make the document (make_document, passing fields with every value the founder gave), then call request_signature with document "latest".` };
}

/**
 * request_signature 맨 앞 — 이번 말의 문서 종류가 표에 있고 모음함에 그 문서가 없으면 고정 목록을 내고 차례를 닫는다. 그 밖에는 null(예전 길)
 */
export async function missingDocumentAsk(context: TalkToolContext, ref: string, here?: DocumentHere): Promise<Record<string, unknown> | null> {
  const said = context.said.at(-1) ?? "", kind = documentKind(said);
  if (!context.integrations || !kind) return null;
  const state = await documentState(context, kind, ref, said, here);
  return state === "has" ? null : asked(context, kind, state === "older" ? "renew" : "missing");
}

/** 서명을 못 하는 상태 — 결과물 저장소(모음함 목록)로 그 종류 문서가 있는지 본다 */
async function storedDocument(context: TalkToolContext, kind: Kind): Promise<boolean> {
  const rows = await context.artifacts?.store.list(context.ownerHash).catch(() => []) ?? [];
  return rows.some((row) => row.kind === "document" && ofKind(kind, row.title));
}
function unavailable(context: TalkToolContext, kind: Kind, mode: "make" | "has" | "plain"): Record<string, unknown> {
  if (context.turn) (context.turn.tail ??= []).push(documentUnavailableText(kind, mode));
  return { status: "needs_details", narrated: true, document: kind.title, signing: "unavailable", note: `Signature requests are not available right now. The service told the founder so${mode === "make" ? ` and asked the fixed details to make the ${kind.title}` : ""}. Your turn ends here: write nothing. Never promise to send or collect a signature.` };
}

/**
 * AI 를 부르기 전(엔진의 before) — 이번 말이 표의 문서 종류 + 서명 부탁이면 코드가 글을 쓰고 차례를 닫는다. 아니면 null(AI 차례).
 *   서명을 할 수 있으면(context.integrations) 모음함에 그 문서가 없을 때 고정 목록, 있으면 AI 차례(서명 카드 길).
 *   서명을 할 수 없으면 늘 정직한 표의 글(만들 수 있으면 만들 목록 · 이미 있으면 내려받아 직접 · 만들 수 없으면 직접 주고받기) — AI 가 서명을 약속하지 않게.
 * 엔진은 이 before 를 도구의 available 과 상관없이 부른다(lib/talk/engine.ts — 2026-12-10 점검 7차 23)
 */
export async function preDocumentAsk(context: TalkToolContext, here?: DocumentHere): Promise<Record<string, unknown> | null> {
  const integrations = context.integrations;
  const kind = signatureAsk(context.said.at(-1) ?? "");
  if (!kind) return null;
  if (!integrations) return unavailable(context, kind, !context.artifacts ? "plain" : await storedDocument(context, kind) ? "has" : "make");
  const state = await documentState(context, kind, "latest", context.said.at(-1) ?? "", here);
  return state === "has" ? null : asked(context, kind, state === "older" ? "renew" : "missing");
}
