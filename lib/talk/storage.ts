import { scopeHost } from "../agent/vault-login/scope";
import { cleanThinking } from "./thinking";
import { cleanSettingsLinkCard } from "../agent/connection-settings";
import { callCardHistory, cleanCallCard } from "./call-card";
import { cleanContactCard, contactHistory } from "./contact-card";
import { cleanOutboundCard, outboundHistory } from "../integrations/card";
import { applyHistory, cleanApplyCard } from "../apply/card";
import { cleanRegionCard, regionHistory } from "../providers/region-card";
import { cleanApprovalEmoji, cleanApprovalPairs, cleanApprovalSite, cleanApprovalVerb } from "../agent/run/approval";
import { cleanScheduleCard, scheduleCardLine } from "../schedule/card";
import type { WorkCard } from "../work/checklist";
import { cleanArtifactCard } from "../artifacts/card";
import { compareCard } from "./compare";
import { cleanLinkCard, siteFront } from "./result-link";
import { cleanRestCard, isRestCard, restHistoryLine } from "./cards-rest";
import type { TalkCard, TalkHistoryTurn, TalkMessage, TalkResultKind, TalkRow, TalkTaskOutcome } from "./protocol";
import { cleanAttachName, filesLine, type TalkFileMeta } from "./attach";
import { cleanReactions } from "./reactions";
import { cleanTalkFrom } from "./from";
import { WORK_RUNNING_MARK } from "./work-active";
import { cleanAgain, cleanQueued } from "./work-line-keep";
import { isRunEnd } from "./browser-card";
import { backupBeforeHiding, deviceHiddenBefore, visibleAt } from "../visibility/hidden-before";
import { isTalkFailKind } from "./send-fail";
import { deviceThreadIds } from "./call-rooms";
import { openTalkCopy, openTalkLast, sealTalkCopy, sealTalkLast, TALK_DEVICE_PREFIX, TALK_LAST_KEY, talkOwnerVerdict } from "./device-owner";
import { DEVICE_ACCOUNT_MARK } from "../client/device-keys";

/*
 * 자율 채팅의 대화 기록 — 이 기기(localStorage)에 사업별로 둔다. 서버 기록(TALK_HISTORY_ENABLED=1 · lib/talk/history.ts)이 켜져 있으면 화면이 열 때 서버 기록과 합친다(서버가 기준 — lib/talk/history-sync.ts).
 *   oneulstart.talk.new          아직 사업이 없는 대화(첫 말을 보내 사업이 생기면 그 사업 자리로 옮긴다)
 *   oneulstart.talk.<사업번호>    그 사업의 대화
 *   oneulstart.talk.last         마지막으로 이야기한 사업
 * 서버 기록이 꺼져 있으면 다른 기기 · 브라우저에서는 지난 대화가 보이지 않는다(사업 정보는 서버에 있어 그대로다).
 * 저장소에서 읽은 것은 믿지 않는다 — 모양이 틀린 말 · 카드는 버리고, 카드의 주소는 이 사이트의 /plan 아래만 받는다.
 * 사본마다 주인(적은 계정)을 함께 적고, 서버가 확인해 준 지금 계정으로 열어야만 읽고 쓴다 — openTalkDevice(아래) · 판정 lib/talk/device-owner.ts.
 * 규칙 시험: scripts/talk-screen.test.ts · scripts/rule-device-talk-owner.test.ts
 */
export const TALK_KEEP = 200;
export const talkKey = (planId: string | null) => `${TALK_DEVICE_PREFIX}${planId ?? "new"}`;

const str = (value: unknown, max: number): value is string => typeof value === "string" && value.length <= max;
const href = (value: unknown): value is string => str(value, 400) && /^\/plan\/[A-Za-z0-9/_\-?=&%.[\]]*$/.test(value);

function cleanRows(raw: unknown): TalkRow[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item) => { const row = (item ?? {}) as Record<string, unknown>; return str(row.label, 60) && str(row.value, 300) ? [{ label: row.label, value: row.value, ...(row.guess === true ? { guess: true } : {}) }] : []; }).slice(0, 6);
}

/** 길면 버리지 않고 줄인다(끝에 …) — 글이 아니면 null */
const cut = (value: unknown, max: number): string | null => (typeof value === "string" ? (value.length <= max ? value : `${value.slice(0, max - 1)}…`) : null);
/*
 * 끝난 결과 — 글이 길어도 결과를 버리지 않고 줄인다. 버리면 카드가 '안 끝난 일'로 보여 지킴이가 다시 붙고 '생각하는 중'이 되살아난다
 * (2026-12-09 점검 3차 20-c: 300자 넘는 요약 → 결과 사라짐 → 생각하는 중 + 맨 아래로 되풀이 — scripts/rule-finished-job-stays.test.ts)
 */
function cleanOutcome(raw: unknown): TalkTaskOutcome | null {
  const outcome = (raw ?? {}) as Record<string, unknown>;
  const line = cut(outcome.line, 300), label = cut(outcome.label, 40), value = cut(outcome.value, 120);
  if ((outcome.status !== "done" && outcome.status !== "failed" && outcome.status !== "stopped") || line === null) return null;
  return { status: outcome.status, line, ...(label ? { label } : {}), ...(value ? { value } : {}) };
}

/** 서류 카드의 목록 — 모양이 맞는 줄만(글은 길이를 자른다). 상태 · 색 이름은 정해진 것만 */
const WORK_STATUSES = ["waiting", "working", "ready", "customer", "failed"] as const, WORK_TONES = ["success", "info", "warning", "danger", "neutral"] as const;
const strings = (raw: unknown, max: number, count: number) => (Array.isArray(raw) ? raw : []).filter((item): item is string => str(item, max)).slice(0, count);
const orNull = (value: unknown, max: number) => (str(value, max) && value ? value : null);
/** 서류 표의 공식 주소 모양 — https 이고 .go.kr · .or.kr · 정부24(gov.kr) */
const publicLink = (value: unknown) => {
  if (typeof value !== "string" || value.length > 400) return false;
  try { const url = new URL(value); const host = url.hostname.toLowerCase(); return url.protocol === "https:" && (host.endsWith(".go.kr") || host.endsWith(".or.kr") || host === "gov.kr"); } catch { return false; }
};
function cleanWorkCard(raw: unknown): WorkCard | null {
  const card = (raw ?? {}) as Record<string, unknown>;
  if (!str(card.boardId, 120) || !card.boardId || !str(card.title, 80) || !str(card.line, 300)) return null;
  const count = (value: unknown) => (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 200 ? value : 0);
  const rows = (Array.isArray(card.rows) ? card.rows : []).flatMap((item): WorkCard["rows"] => {
    const row = (item ?? {}) as Record<string, unknown>;
    const status = WORK_STATUSES.find((value) => value === row.status), tone = WORK_TONES.find((value) => value === row.tone);
    if (!status || !tone || !str(row.id, 40) || !str(row.name, 200) || !str(row.statusLabel, 20) || !str(row.source, 20) || !str(row.reason, 1000)) return [];
    return [{ id: row.id, name: row.name, status, statusLabel: row.statusLabel, tone, source: row.source, reason: row.reason, due: orNull(row.due, 200), where: orNull(row.where, 200), condition: orNull(row.condition, 300), files: strings(row.files, 200, 10), blanks: strings(row.blanks, 60, 30),
      // 서류 표 체크리스트의 칸(lib/documents/card.ts) — [떼러 가기]는 공공 주소(https · .go.kr · .or.kr · 정부24)만
      ...(publicLink(row.link) ? { link: row.link as string } : {}), ...(str(row.caution, 200) && row.caution ? { caution: row.caution } : {}), ...(row.has === true ? { has: true } : {}), ...(typeof row.online === "boolean" ? { online: row.online } : {}), ...(row.optional === true ? { optional: true as const } : {}) }];
  }).slice(0, 60);
  const sources = (Array.isArray(card.sources) ? card.sources : []).flatMap((item) => { const source = (item ?? {}) as Record<string, unknown>; return publicLink(source.url) && str(source.title, 160) && source.title ? [{ url: source.url as string, title: source.title }] : []; }).slice(0, 4);
  return { boardId: card.boardId, title: card.title, line: card.line, rows, unread: strings(card.unread, 1000, 20), transcribed: card.transcribed === true, ready: count(card.ready), total: count(card.total), makeable: count(card.makeable),
    ...(str(card.task, 40) && card.task ? { task: card.task, notes: strings(card.notes, 200, 6), sources, ...(str(card.checkedAt, 10) && card.checkedAt ? { checkedAt: card.checkedAt } : {}), have: count(card.have), ...(strings(card.skipped, 200, 12).length ? { skipped: strings(card.skipped, 200, 12) } : {}) } : {}) };
}

export function cleanTalkCard(raw: unknown): TalkCard | null {
  const card = (raw ?? {}) as Record<string, unknown>;
  if (!str(card.id, 120) || !str(card.title, 80) || !str(card.line, 300)) return null;
  // 비교 카드 — 저장소의 자료도 처음처럼 다시 거른다(https 주소만 · 길이 · 상한)
  if (card.kind === "compare") return compareCard(card.compare, card.id);
  // 링크 카드 — 주소는 그 사이트 첫 화면 주소로 다시 줄인다(저장된 경로 · 쿼리를 믿지 않는다 — lib/talk/result-link.ts)
  if (card.kind === "link") return cleanLinkCard(card);
  // 설정 여는 카드 — 주소는 표에서만 다시 만든다(저장된 주소를 믿지 않는다)
  if (card.kind === "settings") return cleanSettingsLinkCard(card);
  if (typeof card.kind === "string" && isRestCard({ kind: card.kind })) return cleanRestCard(card);
  if (card.kind === "work") {
    // 일 카드 — 시작 주소는 https 만, 작업 번호 · 설명서 이름은 글자 모양만 받는다(저장소의 값으로 다른 곳에 붙지 않게)
    if (!str(card.goal, 300) || !card.goal) return null;
    const outcome = cleanOutcome(card.outcome), app = (card.identity as { app?: unknown } | undefined)?.app, thinking = cleanThinking(card.thinking);
    return { kind: "work", id: card.id, title: card.title, line: card.line, goal: card.goal,
      ...(str(card.planId, 120) && card.planId ? { planId: card.planId } : {}), ...(str(card.startUrl, 500) && /^https:\/\//.test(card.startUrl) ? { startUrl: card.startUrl } : {}),
      ...(str(card.recipeId, 60) && /^[a-z0-9-]+$/.test(card.recipeId) ? { recipeId: card.recipeId } : {}), ...(str(card.runId, 80) && /^[A-Za-z0-9_-]+$/.test(card.runId) ? { runId: card.runId } : {}),
      ...(typeof app === "string" ? { identity: { app: app.slice(0, 20) } } : {}), ...(typeof card.at === "number" && Number.isFinite(card.at) ? { at: card.at } : {}), ...(outcome ? { outcome } : {}),
      ...(cleanApprovalEmoji(card.emoji) ? { emoji: cleanApprovalEmoji(card.emoji) } : {}),
      // 생각하는 중 덩어리(이 일의 걸음) — 줄 글은 다시 거르고 크기를 본다(lib/talk/thinking.ts)
      ...(thinking ? { thinking } : {}) };
  }
  if (card.kind === "approval") {
    // 답한 승인 카드 — 이름–값은 저장할 때도 다시 거른다(민감한 값은 이 기기에도 남기지 않는다). 썸네일 칸은 없다
    const verb = cleanApprovalVerb(card.verb), site = cleanApprovalSite(card.site), emoji = cleanApprovalEmoji(card.emoji);
    if (!verb || !str(card.question, 300) || (card.chosen !== "approve" && card.chosen !== "decline")) return null;
    return { kind: "approval", id: card.id, title: card.title, line: card.line, ...(emoji ? { emoji } : {}), ...(site ? { site } : {}), pairs: cleanApprovalPairs(card.pairs), verb, question: card.question, chosen: card.chosen };
  }
  if (card.kind === "choice") {
    // 답한 선택지 카드 — 보기는 여섯 개 · 글 80자까지, 고른 것은 그 가운데 하나여야 한다
    const options = (Array.isArray(card.options) ? card.options : []).flatMap((item): { id: string; label: string }[] => { const option = (item ?? {}) as Record<string, unknown>; return str(option.id, 40) && option.id && str(option.label, 80) && option.label ? [{ id: option.id, label: option.label }] : []; }).slice(0, 6);
    if (!str(card.question, 300) || !card.question || !options.some((option) => option.id === card.chosen)) return null;
    return { kind: "choice", id: card.id, title: card.title, line: card.line, question: card.question, options, chosen: card.chosen as string };
  }
  if (card.kind === "call") return cleanCallCard(card);
  if (card.kind === "contact") return cleanContactCard(card);
  if (card.kind === "outbound") return cleanOutboundCard(card);
  if (card.kind === "apply") return cleanApplyCard(card);
  if (card.kind === "region") return cleanRegionCard(card);
  if (card.kind === "browser") { const emoji = cleanApprovalEmoji(card.emoji); return { kind: "browser", id: card.id, title: card.title, line: card.line, ...(emoji ? { emoji } : {}), ...(str(card.workId, 120) && card.workId ? { workId: card.workId } : {}), ...(isRunEnd(card.ended) ? { ended: card.ended } : {}) }; }
  if (card.kind === "vault_login") { const site = str(card.site, 200) ? scopeHost(card.site) : ""; return site && (card.state === "saved" || card.state === "sent" || card.state === "superseded") ? { kind: "vault_login", id: card.id, title: card.title, line: card.line, site, state: card.state } : null; }
  if (card.kind === "schedule") return cleanScheduleCard(card);
  if (card.kind === "documents") { const work = cleanWorkCard(card.card); return work ? { kind: "documents", id: card.id, title: card.title, line: card.line, card: work, ...(str(card.note, 4000) && card.note ? { note: card.note } : {}) } : null; }
  // 결과물 카드(문서 · 그림 · 미니앱 — lib/artifacts/card.ts)
  if (card.kind === "artifact") return cleanArtifactCard(card);
  if (!str(card.planId, 120)) return null;
  if (card.kind === "task") return str(card.recipeId, 60) && href(card.href) ? { kind: "task", id: card.id, planId: card.planId, recipeId: card.recipeId, title: card.title, line: card.line, rows: cleanRows(card.rows), startable: card.startable === true, href: card.href, ...(typeof (card.identity as { app?: unknown } | undefined)?.app === "string" ? { identity: { app: ((card.identity as { app: string }).app).slice(0, 20) } } : {}), ...(cleanOutcome(card.outcome) ? { outcome: cleanOutcome(card.outcome)! } : {}) } : null;
  if (card.kind === "confirm-plan") return { kind: "confirm-plan", id: card.id, planId: card.planId, title: card.title, line: card.line, revision: typeof card.revision === "number" ? card.revision : 0, ...(card.optional === true ? { optional: true as const } : {}) };
  if (card.kind === "result") return (["plan", "direction", "tasks", "homepage", "files"] as const).some((what) => what === card.what) && href(card.href) ? { kind: "result", id: card.id, planId: card.planId, what: card.what as TalkResultKind, title: card.title, line: card.line, href: card.href } : null;
  return null;
}

function cleanFiles(raw: unknown): TalkFileMeta[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): TalkFileMeta[] => { const file = (item ?? {}) as Record<string, unknown>; const name = cleanAttachName(file.name); return (file.kind === "image" || file.kind === "file" || file.kind === "video") && name && typeof file.size === "number" && file.size >= 0 ? [{ kind: file.kind, name, size: Math.round(file.size), ...(file.kind === "video" && typeof file.seconds === "number" && file.seconds >= 0 ? { seconds: Math.round(file.seconds) } : {}) }] : []; }).slice(0, 20);
}

export function cleanTalkMessages(raw: unknown): TalkMessage[] {
  return (Array.isArray(raw) ? raw : []).flatMap((item): TalkMessage[] => {
    const message = (item ?? {}) as Record<string, unknown>;
    if (!str(message.id, 80) || (message.role !== "user" && message.role !== "assistant") || !str(message.text, 12_000) || typeof message.at !== "number") return [];
    const cards = (Array.isArray(message.cards) ? message.cards : []).map(cleanTalkCard).filter((card): card is TalkCard => Boolean(card)).slice(0, 4);
    const choices = (Array.isArray(message.choices) ? message.choices : []).filter((choice): choice is string => str(choice, 60) && choice.length > 0).slice(0, 5);
    // 다음 말 제안(AI 답에만 — lib/talk/next-say.ts) — 보기 칩과 같은 모양, 셋까지
    const next = message.role === "assistant" ? (Array.isArray(message.next) ? message.next : []).filter((say): say is string => str(say, 60) && say.length > 0).slice(0, 3) : [];
    if (!message.text.trim() && !cards.length && !(message.role === "user" && cleanFiles(message.files).length)) return [];
    const reported = (message.report ?? {}) as Record<string, unknown>;
    const site = siteFront(reported.site);
    const report = message.role === "user" && str(reported.runId, 80) && /^[A-Za-z0-9_-]+$/.test(reported.runId) ? { runId: reported.runId, ...(site ? { site } : {}) } : null;
    // 줄 세웠던 부탁을 다시 보낸 숨은 차례(말풍선으로 그리지 않는다 — lib/talk/tools.ts WORK_ONE_AT_A_TIME.queued)
    const again = message.role === "user" ? cleanAgain(message.again) : null;
    // 이 말에서 줄 선 부탁들 — 앱을 닫았다 열어도 줄이 남게(lib/talk/work-line-keep.ts)
    const queued = message.role === "user" ? cleanQueued(message.queued) : [];
    const sendError = message.role === "user" && str(message.sendError, 200) && message.sendError.trim() ? message.sendError : null;
    // 못 보낸 까닭의 종류 — 까닭 글이 있을 때만(다시 열어도 한도 띠가 연결 띠로 바뀌지 않게 · lib/talk/send-fail.ts)
    const sendFail = sendError && isTalkFailKind(message.sendFail) ? message.sendFail : null;
    const replied = (message.replyTo ?? {}) as Record<string, unknown>;
    const replyTo = str(replied.text, 200) && replied.text.trim() ? { text: replied.text, role: replied.role === "user" ? "user" as const : "assistant" as const } : null;
    // 확정 답의 말풍선 자르는 위치(lib/talk/stream-events.ts) — 정수 · 글 길이 안 · 64개까지
    const length = message.text.length;
    const parts = message.role === "assistant" && Array.isArray(message.parts) && message.parts.length <= 64 && message.parts.every((value) => Number.isInteger(value) && value >= 0 && value <= length) ? message.parts as number[] : null;
    // 붙인 사진 · 파일은 이름 · 종류 · 크기만(손님 말에만) · 말풍선 반응(lib/talk/reactions.ts)
    const files = message.role === "user" ? cleanFiles(message.files) : [], reactions = cleanReactions(message.reactions);
    // 생각하는 중 덩어리 — AI 답에만(lib/talk/thinking.ts)
    const thinking = message.role === "assistant" ? cleanThinking(message.thinking) : null;
    // 손님 말의 출처(둘러보기 [시작] — lib/talk/from.ts) — 손님 말에만
    const from = message.role === "user" ? cleanTalkFrom(message.from) : null;
    return [{ id: message.id, role: message.role, text: message.text, at: message.at, ...(cards.length ? { cards } : {}), ...(choices.length ? { choices } : {}), ...(next.length ? { next } : {}), ...(message.failed === true ? { failed: true } : {}), ...(message.cut === true && message.role === "assistant" ? { cut: true } : {}), ...(report ? { report } : {}), ...(again ? { again } : {}), ...(queued.length ? { queued } : {}), ...(sendError ? { sendError } : {}), ...(sendFail ? { sendFail } : {}), ...(replyTo ? { replyTo } : {}), ...(files.length ? { files } : {}), ...(reactions.length ? { reactions } : {}), ...(message.channel === "voice" ? { channel: "voice" as const } : {}), ...(parts ? { parts } : {}), ...(Number.isSafeInteger(message.seq) && (message.seq as number) > 0 ? { seq: message.seq as number } : {}), ...(thinking ? { thinking } : {}), ...(from ? { from } : {}) }];
  }).slice(-TALK_KEEP);
}

/*
 * 기기 대화 저장본 — 기준 시각(서버가 알려 준 hiddenBefore, lib/visibility/hidden-before.ts) 전에 한 말은 읽을 때 빼고,
 * 덮어쓰기 전에 원래 사본을 한 번 남긴다(oneulstart.talk.<key>:hidden-backup). 숨긴 말은 다시 보이지도 서버로 올라가지도 않는다.
 *
 * 여는 길은 하나 — openTalkDevice(서버가 확인해 준 지금 계정). 계정을 모르면(null) 열리지 않는다: 읽지도 쓰지도 못한다.
 * 이 기기에 남긴 계정의 것은, 그 계정이 아닌 사람에게 보이지 않는다(2026-12-23: 계정 A 의 사업 전 대화가 같은 브라우저의 계정 B 화면에 보였다).
 *   적을 때   사본 · 마지막 사업 칸에 주인(계정 구분값)을 함께 적는다
 *   읽을 때   주인이 지금 계정인 것만. 남의 것 · 이어받지 못하는 옛 사본은 그 자리에서 지운다(뒤에 표식이 바뀌어도 되살아나지 않게)
 *   옛 사본   주인 없이 남은 것은 여는 때의 기기 계정 표식이 지금 계정일 때만 이어받고, 다음에 적을 때 주인을 적는다
 */
export type TalkDevice = {
  /** 이 사본들의 주인 — 서버가 확인해 준 지금 계정 */
  owner: string;
  /** 그 사업(null = 사업 전)의 지난 대화 */
  read(planId: string | null): TalkMessage[];
  write(planId: string | null, messages: TalkMessage[]): void;
  /** 그 사업(null = 사업 전 — 사업이 생겨 '새 대화' 자리를 비울 때)의 대화를 이 기기에서 지운다 */
  forget(planId: string | null): void;
  /** 마지막으로 이야기한 사업 */
  lastPlan(): string | null;
  rememberPlan(planId: string | null): void;
  /** 이 기기에 있는 지금 계정의 대화 모두(사업 전 · 사업마다) — 통화 줄이 읽는다 */
  threads(): Array<{ planId: string | null; messages: TalkMessage[] }>;
};

/** 저장소에 있는 열쇠 이름들 */
function storageNames(storage: Storage): string[] {
  const names: string[] = [];
  const count = Number(storage.length);
  if (!Number.isInteger(count)) return Object.keys(storage);
  for (let index = 0; index < count; index++) { const name = storage.key(index); if (typeof name === "string") names.push(name); }
  return names;
}

/** account: 서버가 이번에 확인해 준 지금 계정(서버 화면이 넘긴 값 · lib/plan-builder/plan-store.ts confirmedAccount) — 기기 표식을 읽어 넘기지 않는다 */
export function openTalkDevice(account: string | null): TalkDevice | null {
  if (typeof window === "undefined" || !account) return null;
  let storage: Storage, mark: string | null = null;
  try { storage = window.localStorage; mark = storage.getItem(DEVICE_ACCOUNT_MARK); } catch { return null; }
  /** 주인을 본 뒤의 사본 — 남의 것 · 이어받지 못하는 옛 것은 지우고 없는 것으로 */
  const mine = (key: string): { raw: string; messages: unknown } | null => {
    const raw = storage.getItem(key);
    if (raw === null) return null;
    const copy = openTalkCopy(raw);
    if (talkOwnerVerdict({ owner: copy.owner, mark, account }) === "show") return { raw, messages: copy.messages };
    storage.removeItem(key);
    return null;
  };
  const read = (planId: string | null): TalkMessage[] => {
    try {
      const key = talkKey(planId), copy = mine(key);
      // 사본을 버렸으면 그 사본의 보관본도 같은 눈으로 본다
      if (!copy) mine(`${key}:hidden-backup`);
      return copy ? shownTalk(cleanTalkMessages(copy.messages)) : [];
    } catch { return []; }
  };
  return {
    owner: account,
    read,
    write(planId, messages) {
      try {
        const key = talkKey(planId), before = mine(key);
        // 숨길 말이 든 원래 사본은 덮기 전에 한 번 남긴다(서버 기록이 꺼져 있던 시절 말 보호) — 남의 보관본이 자리를 막고 있으면 먼저 치운다
        if (before && deviceHiddenBefore()) { const all = cleanTalkMessages(before.messages); if (shownTalk(all).length !== all.length) { mine(`${key}:hidden-backup`); backupBeforeHiding(key, before.raw); } }
        storage.setItem(key, sealTalkCopy(account, shownTalk(cleanTalkMessages(messages))));
      } catch { /* 저장소가 막혀 있으면 이번 화면에서만 이어진다 */ }
    },
    forget(planId) {
      try { storage.removeItem(talkKey(planId)); } catch { /* 없음 */ }
    },
    lastPlan() {
      try {
        const last = openTalkLast(storage.getItem(TALK_LAST_KEY));
        if (!last.planId) return null;
        if (talkOwnerVerdict({ owner: last.owner, mark, account }) === "show") return last.planId;
        storage.removeItem(TALK_LAST_KEY);
        return null;
      } catch { return null; }
    },
    rememberPlan(planId) {
      try { if (planId) storage.setItem(TALK_LAST_KEY, sealTalkLast(account, planId)); else storage.removeItem(TALK_LAST_KEY); } catch { /* 없음 */ }
    },
    threads() {
      try { return deviceThreadIds(storageNames(storage)).map((planId) => ({ planId, messages: read(planId) })); } catch { return []; }
    },
  };
}
/** 이 기기에 대화 열쇠가 하나라도 있는가 — 이름만 본다(내용은 읽지 않는다). 없으면 계정 확인을 물을 까닭도 없다 */
export function deviceHasTalk(): boolean {
  if (typeof window === "undefined") return false;
  try { return storageNames(window.localStorage).some((name) => name.startsWith(TALK_DEVICE_PREFIX)); } catch { return false; }
}
/** 기준 시각 전에 한 말을 뺀다 — 기준은 기기가 기억한 값(없으면 그대로). mergeTalk 도 같은 함수를 쓴다 */
export function shownTalk(messages: TalkMessage[], cut: Date | null = deviceHiddenBefore()): TalkMessage[] {
  return cut ? messages.filter((message) => visibleAt(message.at, cut)) : messages;
}
/** 이 기기의 대화 전부(사업 전 · 사업마다)를 지운다 — 내 설정 '대화 기록 지우기'. 서버만 지우면 다음에 열 때 기기 기록을 다시 올린다(history-sync) */
export const TALK_KEEP_KEYS = [TALK_LAST_KEY] as const;
export function forgetAllTalk() {
  if (typeof window === "undefined") return 0;
  try {
    const keys = Object.keys(window.localStorage).filter((key) => key.startsWith(TALK_DEVICE_PREFIX) && !(TALK_KEEP_KEYS as readonly string[]).includes(key));
    for (const key of keys) window.localStorage.removeItem(key);
    return keys.length;
  } catch { return 0; }
}

/** 서류 카드에서 손님이 알려 줄 칸이 남은 서류 — 다음 차례의 AI 가 그 서류 번호로 값을 넘길 수 있게(도구 결과는 차례를 넘어 남지 않는다) */
const documentsAsk = (card: WorkCard) => {
  const open = card.rows.filter((row) => row.blanks.length).slice(0, 8).map((row) => `${row.id} ${row.name}(빈칸: ${row.blanks.slice(0, 6).join(", ")})`);
  return open.length ? ` · 알려 주실 것: ${open.join(" / ")}` : "";
};

/** AI 에게 다시 보낼 지난 대화 — 글만. 카드는 '무엇을 보여 줬는지' 한 줄로 적는다(AI 가 같은 카드를 또 내지 않게) */
export function talkHistory(messages: readonly TalkMessage[]): TalkHistoryTurn[] {
  return messages.flatMap((message): TalkHistoryTurn[] => {
    if (message.failed) return [];
    const shown = (message.cards ?? []).map((card) => card.kind === "work"
      ? (card.outcome ? `(맡은 일의 결과: ${card.title} — ${card.outcome.line}${card.outcome.value ? ` · ${card.outcome.label ?? "결과"} ${card.outcome.value}` : ""})` : `${WORK_RUNNING_MARK} ${card.title} — ${card.line})`)
      : card.kind === "approval"
      ? `(승인 카드: ${card.title} — ${card.question} → 손님 답: ${card.chosen === "approve" ? card.verb : "취소"})`
      : card.kind === "choice"
      ? `(선택 카드: ${card.question} → 손님 답: ${card.options.find((option) => option.id === card.chosen)?.label ?? ""})`
      : card.kind === "browser"
      ? `(화면 넘겨받기 카드: ${card.title} — 끝남)`
      : card.kind === "call"
      ? callCardHistory(card)
      : card.kind === "contact"
      ? contactHistory(card)
      : card.kind === "outbound"
      ? outboundHistory(card)
      : card.kind === "apply"
      ? applyHistory(card)
      : card.kind === "region"
      ? regionHistory()
      : card.kind === "schedule"
      ? scheduleCardLine(card)
      : card.kind === "settings"
      ? `(설정 여는 카드: ${card.title} — 손님이 직접 바꾼다)`
      : isRestCard(card)
      ? restHistoryLine(card)
      : card.kind === "compare"
      ? `(비교 카드: ${card.title} — ${card.compare.rows.map((row) => `${row.name} ${row.value}`).join(" · ") || card.compare.items.map((item) => item.name).join(" · ")})`
      : card.kind === "link"
      ? "(결과 사이트 링크 카드를 보여 줬다)" // 주소 · 호스트는 AI 에게 다시 보내지 않는다(lib/talk/result-link.ts)
      : card.kind === "documents"
      ? `(서류 목록 board ${card.card.boardId}: ${card.title} — ${card.line}${documentsAsk(card.card)})`
      : card.kind === "task" && card.outcome
      ? `(작업 결과: ${card.title} — ${card.outcome.line}${card.outcome.value ? ` · ${card.outcome.label ?? "결과"} ${card.outcome.value}` : ""})`
      : `(화면에 보여 준 카드: ${card.title}${card.kind === "task" ? " 값 요약" : card.kind === "confirm-plan" ? " 만들기 확인" : " 열기"})`);
    const text = [message.text.trim(), filesLine(message.files), ...shown].filter(Boolean).join("\n");
    return text ? [{ role: message.role, text }] : [];
  });
}
