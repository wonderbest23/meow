import { CS_REPLY_BASIS, CS_REPLY_NOTICE_VERSIONS, csReplyEnabled } from "./config";
import { defaultReplyStore, type ReplyStore } from "./store";
import { publicReplyNotice, type PublicReplyNotice } from "./transfer";

/*
 * 손님(홈페이지 방문자) 쪽 — 공개 홈페이지가 안내를 실을지 정하고, 문의가 들어오면 그 문의가 본 안내 판과 손님의 선택을 적는다.
 * 기록이 없는 문의(켜기 전에 들어온 문의 · 안내가 없던 옛 화면에서 보낸 문의)는 AI 에 보내지 않는다 — 안내를 본 적이 없다.
 * 이 파일은 AI 를 부르는 코드를 가져오지 않는다(공개 홈페이지 · 문의 접수 길이 읽는다 — scripts/rule-inquiry-reply.test.ts 가 가져오기 그래프로 본다).
 */
type Env = Record<string, string | undefined>;
type Deps = { store?: ReplyStore; env?: Env; now?: number };

export async function siteReplyOn(siteId: string, deps: Deps = {}): Promise<boolean> {
  if (!csReplyEnabled(deps.env)) return false;
  const site = await (deps.store ?? defaultReplyStore()).readSite(siteId).catch(() => null);
  return site?.enabled === true;
}

/** 공개 홈페이지 화면이 문의 양식 · 처리방침에 싣는 안내(꺼져 있으면 null) */
export async function publicReplyNoticeFor(siteId: string, businessName: string, deps: Deps = {}): Promise<PublicReplyNotice | null> {
  return publicReplyNotice(await siteReplyOn(siteId, deps), businessName);
}

export type VisitorChoice = { version: string; refused: boolean };

/** 문의 접수 뒤 — 켜진 홈페이지 · 손님이 본 판이 맞을 때만 적는다 */
export async function recordInquiryNotice(siteId: string, leadId: string, choice: VisitorChoice | undefined, deps: Deps = {}): Promise<"recorded" | "skipped"> {
  if (!choice || !csReplyEnabled(deps.env) || !CS_REPLY_NOTICE_VERSIONS.includes(choice.version)) return "skipped";
  const store = deps.store ?? defaultReplyStore();
  const site = await store.readSite(siteId);
  if (!site?.enabled) return "skipped";
  await store.insertReply({
    leadId, siteId, noticeVersion: choice.version,
    aiChoice: choice.refused ? "refused" : CS_REPLY_BASIS === "consent" ? "consent" : "notice",
    status: choice.refused ? "refused" : "pending",
  }, deps.now ?? Date.now());
  return "recorded";
}
