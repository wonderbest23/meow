import { TAX_FACTS } from "../facts/tax-basics";
import { hashIdentityToken, userProjectToken } from "../identity-tokens";
import { getLandingForProject, listOwnerInquiries, listOwnerSiteRefs } from "../landing/repository";
import { getServerSupabase } from "../persistence";
import { loadPlanState } from "../plan-builder/plan-server-store";
import { pushActivity } from "../push/server";
import { checkRateLimit } from "../rate-limit";
import { scheduleEnabled } from "../schedule/config";
import { activityServer, noticeSettingsServer, routeFor, scheduleStoreServer } from "../schedule/server";
import { talkHistoryServer } from "../talk/history-server";
import { roomMutedServer } from "../talk/room-mute-server";
import { BRIEF, morningBriefEnabled } from "./config";
import type { BriefSite } from "./items";
import { sweepMorningBrief, type BriefDeps } from "./sweep";

/*
 * 아침 챙김의 서버 준비물 — 있는 저장소만 읽는다(새 표 · 새 칸 없음).
 *   계정 목록      로그인 계정(인증 서버의 계정 목록 한 쪽) → 대화가 쓰는 계정 가명(lib/identity-tokens.ts — /api/talk 와 같은 계산)
 *   사업          대화가 저장한 사업(lib/plan-builder/plan-server-store.ts loadPlanState — 지금 쓰는 사업 activePlanId)
 *   맡기          공유 카운터 한 칸(계정 · 한국 날짜, 하루 창 · 한도 1 — lib/rate-limit.ts, '같은 말 번호는 한 번'과 같은 쓰임). 8시대는 한 창 안이다(창은 한국 시간 9시에 바뀐다)
 *   자료          예약 실행 기록(예약 스위치가 켜져 있을 때만) · 홈페이지 문의 · 홈페이지 상태 · 확인된 세금 사실 표
 *   적기          서버 대화 기록(lib/talk/history-server.ts) — 꺼져 있으면 적지 못하니 알림도 없다
 *   알림          앱 안 알림 줄 + 메일 칸(보내기는 예약 실행 걸음의 메일 비우기가 한다 — lib/schedule/server.ts) + 밀어 보내기(조용히 한 대화는 뺀다)
 * 운영 DB 가 없으면(데모 · 미리보기) 계정 목록이 비어 아무 일도 하지 않는다.
 */
const DAY_MS = 24 * 60 * 60_000;

export function briefDeps(now: () => Date = () => new Date()): BriefDeps {
  return {
    now,
    async accounts(page, size) {
      const db = getServerSupabase();
      if (!db) return [];
      const { data, error } = await db.auth.admin.listUsers({ page: page + 1, perPage: size });
      if (error) throw new Error("BRIEF_ACCOUNTS_FAILED");
      return (data?.users ?? []).map((user) => ({ userId: user.id, ownerHash: hashIdentityToken(userProjectToken(user.id)) }));
    },
    claim: async (ownerHash, day) => (await checkRateLimit("morning-brief", `${ownerHash}:${day}`, { limit: 1, windowMs: DAY_MS })).ok,
    settings: noticeSettingsServer(),
    async businesses(ownerHash) {
      const state = await loadPlanState(ownerHash);
      return state.plans.map((plan) => ({ planId: plan.id, active: plan.id === state.activePlanId }));
    },
    sources: {
      async runs(ownerHash) {
        if (!scheduleEnabled()) return [];
        const store = scheduleStoreServer();
        const entries = (await store.entries(ownerHash)).filter((entry) => entry.schedule.status !== "draft");
        const lists = await Promise.all(entries.map(async (entry) => (await store.runs(ownerHash, entry.schedule.id, BRIEF.runsPerSchedule)).map((run) => (
          { id: run.id, scheduleId: entry.schedule.id, name: entry.playbook.name, status: run.status, startedAt: run.startedAt, endedAt: run.endedAt, waitingUntil: run.waitingUntil }
        ))));
        return lists.flat();
      },
      async inquiries(ownerHash) {
        return (await listOwnerInquiries(ownerHash, BRIEF.inquiryLimit)).map(({ lead }) => ({ id: lead.id, createdAt: lead.createdAt, ...(lead.handledAt === undefined ? {} : { handledAt: lead.handledAt }) }));
      },
      async sites(ownerHash) {
        const out: BriefSite[] = [];
        for (const ref of await listOwnerSiteRefs(ownerHash)) {
          const site = await getLandingForProject(ref.projectId, ownerHash).catch(() => null);
          if (site) out.push({ id: site.id, name: ref.businessName, status: site.status, updatedAt: site.updatedAt });
        }
        return out;
      },
      facts: () => TAX_FACTS,
    },
    async record(ownerHash, planId, message) {
      const history = talkHistoryServer();
      if (!history) return false;
      const saved = await history.record(ownerHash, planId, { clientMsgId: message.id, role: "assistant", kind: "server", status: "done", text: message.text, cards: null, choices: null, meta: message.next.length ? { next: message.next } : null, at: new Date(message.at).toISOString() });
      return saved?.created === true;
    },
    activity: activityServer(),
    route: (account) => routeFor({ userId: account.userId, email: null, ownerHash: account.ownerHash }),
    async push(row, account, planId) {
      if (await roomMutedServer(account.ownerHash, planId)) return null;
      return pushActivity(row, account.userId, now().getTime());
    },
    log: (line) => console.warn(line),
  };
}

/** 5분 실행이 부르는 한 번 — 꺼져 있으면 저장소도 만들지 않는다 */
export async function sweepMorningBriefNow(now: () => Date = () => new Date()) {
  if (!morningBriefEnabled()) return { off: true as const };
  return sweepMorningBrief(briefDeps(now));
}
