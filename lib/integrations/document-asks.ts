import raw from "../../data/talk/document-asks.json";
import type { TalkToolContext } from "../talk/tools";

/*
 * 서명을 받으려는데 모음함에 그 문서가 아직 없을 때 — 문서 종류(근로계약서 …)마다 고정된 짧은 목록을 코드가 묻는다(표 한 곳 data/talk/document-asks.json).
 * 2026-12-09 손님 대화 점검 5차 23: 같은 부탁("알바생이랑 근로계약서를 쓰려고 하는데 서명을 받을 수 있게 해 주세요")에 앞 차례는 둘, 이번엔 셋을 물었고, 계약서를 만든 뒤 무엇이 오는지 말하지 않았다.
 *   request_signature 가 문서를 찾지 못했고 이번 말이 표의 문서 종류를 말하면 — 고정 목록 + '계약서를 만들면 서명 카드로 이어 간다' 한 줄을 코드가 쓰고 차례를 닫는다(narrated — AI 가 앞서 쓴 글은 엔진이 거둔다)
 *   표에 없는 문서 · 문서가 이미 있으면 예전 길 그대로. 규칙 시험: scripts/rule-sign-doc-asks.test.ts
 */
type Kind = { id: string; title: string; names: string[]; asks: string[] };
export const DOCUMENT_ASK_KINDS: readonly Kind[] = (raw as { kinds: Kind[] }).kinds;

const squash = (value: string) => value.replace(/\s+/g, "");
/** 이번 손님 말이 말한 문서 종류 — 없으면 null */
export function documentKind(said: string): Kind | null {
  const text = squash(said);
  return DOCUMENT_ASK_KINDS.find((kind) => kind.names.some((name) => text.includes(squash(name)))) ?? null;
}

/** 고정 목록 글 — 문서가 없다는 한 줄 · 번호 목록 · 만든 뒤 이어지는 것 한 줄(서명 링크 카드 · 서명 요청 카드) */
export function documentAskText(kind: Kind, via: "link" | "service"): string {
  const list = kind.asks.map((ask, index) => `${index + 1}. ${ask}`).join("\n");
  const next = via === "link" ? "알려 주시면 계약서를 만들고, 이어서 서명 링크 카드를 띄워 드릴게요." : "알려 주시면 계약서를 만들고, 이어서 서명 요청 카드를 띄워 드릴게요.";
  return `모음함에 ${kind.title}가 아직 없어서 먼저 만들어야 해요. 아래 ${kind.asks.length}가지만 알려 주세요.\n\n${list}\n\n${next}`;
}

/**
 * request_signature 맨 앞 — 이번 말의 문서 종류가 표에 있고 모음함에 문서가 없으면 고정 목록을 내고 차례를 닫는다. 그 밖에는 null(예전 길)
 */
export async function missingDocumentAsk(context: TalkToolContext, ref: string): Promise<Record<string, unknown> | null> {
  const integrations = context.integrations;
  const kind = documentKind(context.said.at(-1) ?? "");
  if (!integrations || !kind) return null;
  const doc = await integrations.document(ref || "latest").catch(() => null);
  if (doc) return null;
  if (context.turn) (context.turn.tail ??= []).push(documentAskText(kind, integrations.ownSign ? "link" : "service"));
  return { status: "needs_details", narrated: true, document: kind.title, asks: kind.asks, note: `The ${kind.title} is not in 모음함 yet. The service asked the founder the fixed details for it and said a signing card follows once it is made. Your turn ends here: write nothing. Next turn, when the founder answers, make the document (make_document), then call request_signature with document "latest".` };
}
