import { readPayload, signPayload } from "../phone/ticket";
import type { Signer } from "./esign/port";
import type { TextKind } from "./text-rules";

/*
 * 보내기 표 — 서버가 서명한 작은 표(전화 통화표와 같은 HMAC 틀, lib/phone/ticket.ts). 표를 따로 저장하지 않고 대화 카드가 들고 있다가 단추를 누르면 그대로 돌려준다.
 * 서버는 서명 · 주인 · 기한 · 종류를 본다 — 번호 · 글을 고친 표, 남의 표, 기한이 지난 표, 다른 종류의 표는 받지 않는다. 같은 표 두 번은 보내는 길이 공유 카운터로 막는다.
 *   text  받는 번호 · 보내는 번호 · 글(또는 알림톡 템플릿 번호 · 채널 · 채운 값) · 종류
 *   sign  보관함 항목 번호 · 판 · 문서 이름 · 서명자(이름 · 받을 곳) · 기한(일). 보낸 뒤(live)에는 업체 문서 번호 — 자체 서명 링크(provider "own")면 요청 번호(lib/sign-link)
 * 열쇠는 표에 없다(서버가 연결 표에서 연다). 규칙 시험: scripts/integrations-send.test.ts
 */
export type TextTicket = {
  v: 1; kind: "text"; id: string; owner: string; provider: string; from: string; to: string[]; type: TextKind; text: string;
  template?: { id: string; channelId: string; values: Record<string, string> }; exp: number;
};
export type SignTicket = {
  v: 1; kind: "sign"; stage: "ask" | "live"; id: string; owner: string; provider: string; artifactId: string; version: number; title: string;
  signer: Signer; days: number; documentId?: string; exp: number;
  /** 자체 서명 링크(provider "own")만 — 받은 사람 화면의 '보낸 사람'(손님이 대화에서 말한 이름) */ sender?: string;
};

export const signTextTicket = (ticket: TextTicket, key: string) => signPayload(ticket, key);
export const signSignTicket = (ticket: SignTicket, key: string) => signPayload(ticket, key);

export async function readTextTicket(token: unknown, key: string, now: number): Promise<TextTicket | null> {
  const ticket = await readPayload<TextTicket>(token, key, now);
  return ticket && ticket.v === 1 && ticket.kind === "text" && typeof ticket.id === "string" && typeof ticket.owner === "string" && Array.isArray(ticket.to) && ticket.to.every((item) => typeof item === "string") && typeof ticket.from === "string" ? ticket : null;
}
export async function readSignTicket(token: unknown, key: string, now: number): Promise<SignTicket | null> {
  const ticket = await readPayload<SignTicket>(token, key, now);
  return ticket && ticket.v === 1 && ticket.kind === "sign" && (ticket.stage === "ask" || ticket.stage === "live") && typeof ticket.owner === "string" && typeof ticket.artifactId === "string" && ticket.signer && typeof ticket.signer.contact === "string" ? ticket : null;
}
