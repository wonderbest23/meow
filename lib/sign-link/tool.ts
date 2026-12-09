import type { TalkOutboundCard } from "../integrations/card";
import type { TalkToolContext } from "../talk/tools";
import { SIGN_LIMITS } from "./config";
import { cleanName, squashName } from "./domain";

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

const said = (value: string, lines: readonly string[]) => { const needle = squashName(value); return needle.length > 0 && lines.some((line) => squashName(String(line ?? "")).includes(needle)); };
const clip = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

export async function runOwnSignature(context: TalkToolContext, input: Record<string, unknown>, callId: string): Promise<unknown> {
  const integrations = context.integrations;
  if (!integrations?.ownSign) return { error: "signature requests are not available right now" };
  const name = cleanName(clip(input.signer_name, 60));
  if (!name || !said(name, context.said)) return { error: "the founder did not give this signer name in the chat - ask them for it" };
  const senderRaw = cleanName(clip(input.sender_name, 60));
  const sender = senderRaw && said(senderRaw, context.said) ? senderRaw : "";
  const doc = await integrations.document(clip(input.document, 60) || "latest").catch(() => null);
  if (!doc) return { error: "no such document in the founder's 모음함 - make the document first (make_document) or ask which one" };
  const days = Math.min(SIGN_LIMITS.maxDays, Math.max(SIGN_LIMITS.minDays, Math.round(typeof input.days === "number" && Number.isFinite(input.days) ? input.days : 7)));
  const ticket = await integrations.signTicket({ id: callId, provider: "own", artifactId: doc.artifactId, version: doc.version, title: doc.title, signer: { name, via: "link", contact: "" }, days, ...(sender ? { sender } : {}) });
  const rows = [
    { name: "문서", value: doc.title },
    { name: "서명할 사람", value: name },
    ...(sender ? [{ name: "보내는 사람", value: sender }] : []),
    { name: "보내는 방법", value: "서명 링크(복사 · 공유)" },
    { name: "기한", value: `${days}일` },
  ];
  const card: TalkOutboundCard = { kind: "outbound", id: callId, mode: "sign", via: "link", title: "서명 요청", line: `${name}님께 받을 서명 링크를 만들게요.`, emoji: "✍️", site: "", rows, verb: "서명 링크 만들기", question: "이대로 서명 링크를 만들까요?", ticket };
  context.emit({ type: "card", card });
  context.turn?.say.push(`${name}님께 보낼 서명 링크를 준비했어요. 카드에서 [서명 링크 만들기]를 누르면 링크가 생겨요.`);
  return { status: "waiting_for_approval", sent: false, note: "Only an approval card is shown. No link exists yet - it is made only when the founder taps the card button, and the founder shares it themselves. The signed copy goes to 모음함 when the signer signs. Do not say you sent anything. Your turn ends here." };
}
