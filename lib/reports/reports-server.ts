import { getPublishedLandingBySlug } from "../landing/repository";
import { notifyOperator } from "../ops-alerts";
import { getServerSupabase } from "../persistence";
import { openDeps } from "../open/open-server";
import { friendsDeps } from "../people/friends-server";
import { checkRateLimit } from "../rate-limit";
import { contentReportsTableOn } from "./report-config";
import { memoryReportStore, supabaseReportStore, type ReportDeps, type ReportStore } from "./reports";

/*
 * 신고의 서버 연결 한 곳 — 저장소 · 공개 홈페이지 찾기 · 하루 한도 · 운영 알림 메일. 판단은 lib/reports/reports.ts.
 * 저장소: 운영 DB 가 없으면(미리보기 · 개발) 프로세스 메모리, 있으면 스위치 CONTENT_REPORTS_TABLE=1 일 때만 표 content_reports(표 적용 전엔 꺼 둔다 → 메일 · 기록).
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const MEMORY_KEY = "__oneulstartContentReports";

export function reportStore(env: Record<string, string | undefined> = process.env): ReportStore | null {
  const supabase = getServerSupabase();
  if (supabase) return contentReportsTableOn(env) ? supabaseReportStore(supabase) : null;
  const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: ReportStore };
  return (holder[MEMORY_KEY] ??= memoryReportStore());
}

export const reportDeps: ReportDeps = {
  friends: friendsDeps,
  open: openDeps,
  store: () => reportStore(),
  homepage: async (slug) => {
    const published = await getPublishedLandingBySlug(slug).catch(() => null);
    return published ? { label: published.config.businessName || slug } : null;
  },
  admit: async (key, limit) => (await checkRateLimit("content-report", key, { limit, windowMs: DAY_MS })).ok,
  notify: notifyOperator,
  log: (line) => console.warn(line),
};
