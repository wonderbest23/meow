import { deviceBrowserEnabled } from "../agent/device/protocol";
import { siteName } from "../agent/run/net-guard";
import type { RunState } from "../agent/run/types";
import { routeOrDefault } from "../agent/site-routes";
import { whereToRun } from "../agent/where";
import type { TalkCard } from "./protocol";
import { ANOTHER_WAY_MARK, blockedNext, workReport, type WorkReportRun } from "./report";

/*
 * 막히면 끝내지 않기 — 서버 브라우저가 '막힘'으로 판정한 그 자리(lib/agent/run/runner.ts siteWall → run.blocked)에서 하던 일을 들고 다음 길로.
 *   1) 기기 길   손님이 앱(기기 브라우저 부품이 있는 환경) + 스위치 DEVICE_BROWSER_ENABLED=1 + 운영자 또는 모두에게 열기(기기 브라우저 문 — 부르는 쪽이 seesOperatorFeatures 값을 넘긴다) 일 때만.
 *                결과 차례가 손님 손을 기다리지 않고 같은 목표 · 지금까지 한 것을 들고 where:"device" 로 다시 시작한다. 새 작업 카드가 대화에 붙는다
 *   2) 다른 길   기기 길이 없으면(웹 손님 · 스위치 꺼짐 · 이미 기기에서 막힘) 결과 차례가 도구를 쥐고 웹 검색 · 같은 정보가 있는 다른 사이트로 먼저 알아본다.
 *                막힌 사이트는 그 차례에 다시 열지 않는다(start_work 가 거절 · context.avoidSites). 다른 길은 한 번만(ANOTHER_WAY_MARK) — 또 막히면 한 문장으로 끝낸다
 * 사이트 이름을 외우는 표는 만들지 않는다 — 막힘은 엔진이 화면으로 판정하고, 다음 길은 막힌 그 사이트의 줄(lib/agent/site-routes.ts)에서 나온다.
 * 차단을 뚫는 짓(위장 · 주소 바꾸기 · 캡차 풀이)은 없다. 스위치가 꺼져 있으면 1) 은 일어나지 않는다(손님에게 달라지는 것은 2) 의 '먼저 다른 길로 알아보기'뿐).
 * 규칙 시험: scripts/talk-blocked-continue.test.ts
 */

/** 이 대화 차례에 손님 휴대폰 안 브라우저를 쓸 수 있는가 — 서버 브라우저 계정 + 앱이 '부품 있음'을 알림 + 스위치 + 운영자 또는 모두에게 열기(operator 칸 = seesOperatorFeatures). 하나라도 아니면 false */
export function talkDeviceBrowser(input: { remote: boolean; asked: boolean; operator: boolean; env?: Record<string, string | undefined> }): boolean {
  return input.remote && input.asked && input.operator && deviceBrowserEnabled(input.env);
}

const GOAL_MAX = 300;
const flat = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/**
 * 다른 길로 이어서 할 때 작업 서버에 보낼 목표 — 손님 목표를 앞에 그대로 두고, 끝에 '어디가 막혔고 지금까지 무엇을 했는지'를 한 괄호로(300자 안).
 * 기기 길은 '(이어서:' — 기기에서도 막히면 다른 길(웹 검색 · 다른 사이트)을 한 번 더 해 본다. 다른 길은 ANOTHER_WAY_MARK — 또 막히면 끝
 * 지금까지 한 것은 에이전트 걸음의 한 줄들(작업 서버가 적은 글 · 값은 없다)에서 마지막 셋까지
 */
export function carriedGoal(goal: string, blockedSite: string, steps: ReadonlyArray<{ by: string; text: string }> = [], how: "device" | "other" = "device", why: "blocked" | "app_login" = "blocked"): string {
  const base = flat(goal);
  const name = routeOrDefault(`https://${blockedSite}/`).name;
  const done = steps.filter((step) => step.by === "agent").map((step) => flat(step.text)).filter(Boolean).slice(-3).join(" / ");
  const note = how === "device"
    ? `(이어서: ${why === "app_login" ? `${name} 로그인이 휴대폰으로 QR 코드를 찍는 방식이라` : `서버 브라우저가 ${name}에서 막혀`} 휴대폰 안 브라우저로 이어서 해요${done ? ` · 지금까지: ${done}` : ""})`
    : `${ANOTHER_WAY_MARK} ${name}은(는) 열리지 않아요 · 같은 정보가 있는 다른 사이트나 웹 검색으로)`;
  const room = GOAL_MAX - note.length - 1;
  if (room < 20) return base.slice(0, GOAL_MAX);
  return `${base.slice(0, room)} ${note}`.slice(0, GOAL_MAX);
}

/** 이 주소가 피할 사이트(막힌 곳) 안인가 — 주소 끝으로 */
export function onAvoidedSite(url: string, avoid: readonly string[] | undefined): boolean {
  if (!url || !avoid?.length) return false;
  const host = siteName(url);
  return Boolean(host) && avoid.some((site) => host === site || host.endsWith(`.${site}`) || site.endsWith(`.${host}`));
}

export type DeviceStart = (spec: { goal: string; startUrl: string; where: "device"; planId?: string }) => Promise<{ ok: true; runId: string } | { ok: false }>;
export type ReportFollowUp = {
  report: NonNullable<ReturnType<typeof workReport>>;
  /** 휴대폰 안 브라우저로 이어서 시작한 일의 작업 카드 — 대화에 AI 말보다 먼저 */
  card?: TalkCard;
  /** 다른 길로 알아볼 차례 — 도구를 쥐고, 이 사이트는 피한다 */
  avoid?: string;
};

/**
 * 끝난 일의 결과 차례 — 막혀서 끝났고 기기 길이 열려 있으면 그 자리에서 기기 길로 다시 시작하고, 못 열면(시작 실패) 다른 길 차례로.
 * 막힘이 아니면 workReport 그대로
 */
export async function reportFollowUp(run: WorkReportRun & Partial<Pick<RunState, "id">>, context: { deviceBrowser: boolean; planId?: string | null; startDevice?: DeviceStart; cardId?: string }): Promise<ReportFollowUp | null> {
  const plain = () => { const report = workReport(run, { deviceBrowser: false }); return report ? { report, ...(report.otherWay ? { avoid: report.otherWay } : {}) } : null; };
  if (run.status !== "failed" || !run.blocked) return plain();
  const blocked = { ...run, blocked: run.blocked };
  const { route, next } = blockedNext(blocked, { deviceBrowser: context.deviceBrowser });
  /*
   * 어디서 이어 갈지 — 표 하나(lib/agent/where.ts). 기기 길이 열려 있을 때(앱 안 + 기기 문)만 묻는다: 서버에서 막힌 일 · 지금 보고 있는 대화 ·
   * 그 사이트 줄의 다음 길이 휴대폰 안 브라우저인가(사이트 표의 휴대폰 칸 · 이미 기기에서 막혔으면 아님). 서버 로그인은 막힌 사이트에서 답을 바꾸지 않는다(표의 server-blocked 줄이 먼저)
   */
  const pick = context.deviceBrowser ? whereToRun({ inApp: true, door: true, job: "now", serverLogin: false, serverBlocked: true, siteDevice: next === "device_browser", phoneOnly: false }) : null;
  if (pick?.where !== "device" || !context.startDevice) return plain();
  const goal = flat(run.goal) || flat(run.title) || "맡긴 일";
  const startUrl = /^https:\/\//.test(route.web) && siteName(route.web) === siteName(`https://${run.blocked.site}/`) ? route.web : `https://${run.blocked.site}/`;
  const started = await context.startDevice({ goal: carriedGoal(goal, run.blocked.site, run.steps ?? [], "device", run.blocked.kind === "app_login" ? "app_login" : "blocked"), startUrl, where: "device", ...(context.planId ? { planId: context.planId } : {}) }).catch(() => ({ ok: false as const }));
  if (!started.ok) return plain();
  const report = workReport(run, { deviceBrowser: true, continued: true })!;
  const title = flat(run.title).slice(0, 20) || "맡긴 일";
  const card: TalkCard = { kind: "work", id: context.cardId ?? `device-${started.runId}`, ...(context.planId ? { planId: context.planId } : {}), title, line: report.say, goal, runId: started.runId };
  return { report, card };
}
