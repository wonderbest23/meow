import { CS_REPLY_BASIS, csReplyEnabled, noticeBasisOf, type ReplyBasis } from "./config";
import { defaultReplyStore, type ReplyStore } from "./store";
import { publicReplyNotice, type PublicReplyNotice } from "./transfer";

/*
 * 손님(홈페이지 방문자) 쪽 — 공개 홈페이지가 안내를 실을지 정하고, 문의가 들어오면 그 문의가 본 안내 판과 손님의 선택을 적는다.
 * 기록이 없는 문의(켜기 전에 들어온 문의 · 안내가 없던 옛 화면에서 보낸 문의)는 AI 에 보내지 않는다 — 안내를 본 적이 없다.
 * 이 파일은 AI 를 부르는 코드를 가져오지 않는다(공개 홈페이지 · 문의 접수 길이 읽는다 — scripts/rule-inquiry-reply.test.ts 가 가져오기 그래프로 본다).
 */
type Env = Record<string, string | undefined>;
/** basis — 지금 방식(시험이 바꿔 볼 때만 준다. 없으면 lib/cs-reply/config.ts CS_REPLY_BASIS) */
type Deps = { store?: ReplyStore; env?: Env; now?: number; basis?: ReplyBasis };

export async function siteReplyOn(siteId: string, deps: Deps = {}): Promise<boolean> {
  if (!csReplyEnabled(deps.env)) return false;
  const site = await (deps.store ?? defaultReplyStore()).readSite(siteId).catch(() => null);
  return site?.enabled === true;
}

/** 공개 홈페이지 화면이 문의 양식 · 처리방침에 싣는 안내(꺼져 있으면 null) */
export async function publicReplyNoticeFor(siteId: string, businessName: string, deps: Deps = {}): Promise<PublicReplyNotice | null> {
  return publicReplyNotice(await siteReplyOn(siteId, deps), businessName, deps.basis ?? CS_REPLY_BASIS);
}

export type VisitorChoice = { version: string; refused: boolean };

/**
 * 문의 접수 뒤 — 켜진 홈페이지 · 아는 판일 때만 적는다.
 * 고름은 손님이 실제로 본 안내의 방식으로 적는다(판에서 읽음 — 그 순간의 설정이 아니다): 알림 화면에서 거부하지 않음 = 'notice', 동의 화면에서 동의 = 'consent'.
 * 지금 방식과 다른 판(방식을 바꾸기 전에 열어 둔 화면)도 그대로 적고, AI 로 보낼지는 초안을 쓰기 전에 지금 방식과 맞춰 본다(lib/cs-reply/config.ts replyAllowed).
 */
export async function recordInquiryNotice(siteId: string, leadId: string, choice: VisitorChoice | undefined, deps: Deps = {}): Promise<"recorded" | "skipped"> {
  const seen = choice ? noticeBasisOf(choice.version) : null;
  if (!choice || !seen || !csReplyEnabled(deps.env)) return "skipped";
  const store = deps.store ?? defaultReplyStore();
  const site = await store.readSite(siteId);
  if (!site?.enabled) return "skipped";
  const now = deps.now ?? Date.now();
  await store.insertReply({
    leadId, siteId, noticeVersion: choice.version,
    aiChoice: choice.refused ? "refused" : seen,
    status: choice.refused ? "refused" : "pending",
  }, now);
  // 같은 문의를 곧바로 다시 보내며(겹친 문의 — 문의 접수 길의 duplicateOf) '쓰지 않기'를 고르면 먼저 적힌 기록을 거부로 바꾼다.
  // 거부 쪽으로만 바꾼다(거부 뒤 '쓰기'는 풀지 않는다) · 쓴 초안도 지운다 · 쓰는 중인 초안은 rev 가 바뀌어 저장되지 않는다(lib/cs-reply/server.ts)
  if (choice.refused) {
    for (let tries = 0; tries < 3; tries++) {
      const row = await store.readReply(leadId, siteId);
      if (!row || (row.aiChoice === "refused" && row.status === "refused" && row.draft === null)) break;
      if (await store.update(row, { aiChoice: "refused", status: "refused", draft: null, need: "none", reasons: [], unknown: [], leaseUntil: null }, now)) break;
    }
  }
  return "recorded";
}
