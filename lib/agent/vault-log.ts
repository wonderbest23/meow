import { connectionForSite } from "./connections";
import { IDENTITY_LABEL, IDENTITY_SITE } from "./identity";

/*
 * 금고 사용 기록 — 순수 규칙(시험: scripts/agent-vault-log.test.ts). 저장소는 vault-log-store.ts, 작업 서버 쪽 붙이기는 vault-log-access.ts.
 * 근거: 참고 앱 금고의 사용 기록(명세 03 의 3-6 · 규칙 R13~R17 · R24). 이름 · 문구는 우리 것.
 *   언제      값을 쓰기 '전에' 한 줄 — 기록이 저장되지 않으면 금고를 쓰지 않는다(R13, vault-log-access.ts)
 *   한 줄     시각(이 서버 시계) · 사건 · 행동 종류 · 대상(사이트 host 또는 요청 주소의 경로) · 칸 · 맥락(왜) · 작업 번호(어느 작업)(R14)
 *   값 없음   무엇을 하려 했는지만 — 값 · 메일 본문 · 결과 · 요청 주소의 ? 뒤(쿼리)는 남기지 않는다. 아는 칸 밖은 버린다(R15)
 *   행동 종류 사건 → 행동 표 하나(VAULT_LOG_ACTIONS). 요청 사건은 주소 · 방식으로 가른다(requestAction — 참고 앱 분류 함수와 같은 순서)
 *   합치기    같은 주소의 같은 GET 은 첫 요청부터 5분 창 안이면 한 사건(mergeGets)
 *   보이기    최근 7일 요약(읽음 · 보냄 · 바꿈 + 서비스 줄) · 이어진 같은 날 · 제공자 · 행동 · 맥락의 요청은 한 묶음 'n회' · 한 쪽 50 사건(R16)
 *   약속 안 함 운영자는 이 기록을 지울 수 있다 — 손님에게 정직하게(R17, VAULT_LOG_NOTE)
 */
export const VAULT_LOG_ENV = "AGENT_VAULT_LOG_ENABLED";
export const vaultLogEnabled = (env: Record<string, string | undefined> = process.env) => env[VAULT_LOG_ENV] === "1";

/** 행동 종류 → 손님에게 보일 말(R14 의 표 + 저장한 로그인 상태를 연 '사용' — 참고 앱 credential_opened) */
export const VAULT_LOG_ACTIONS = {
  read: "읽음", send_mail: "메일 보냄", send_message: "메시지 보냄", payment: "결제", delete: "지움", change: "바꿈", verify: "확인",
  fill: "채움", code: "코드", connect: "연결", disconnect: "끊음", refresh: "로그인 갱신", grant: "허락 갱신", revoke: "허락 철회", use: "사용",
} as const;
export type VaultLogAction = keyof typeof VAULT_LOG_ACTIONS;

/**
 * 사건 — 통제 사건(연결 · 끊음 · 허락)과 사용 사건(요청 · 로그인 갱신 · 로그인 상태 봉인 · 열기 · 메일 · 채움 · 코드). 참고 앱 금고 프로그램의 사건 이름과 같다.
 * 로그인 상태(쿠키 묶음)를 넣으면 credential_sealed(이미 있으면 갱신), 작업에 되돌리려고 열면 credential_opened
 */
export const VAULT_LOG_EVENTS = ["connection_created", "connection_removed", "grant_accepted", "grant_revoked", "provider_request", "credential_refreshed", "credential_sealed", "credential_opened", "mail_request", "secret_released", "totp_issued"] as const;
export type VaultLogEvent = typeof VAULT_LOG_EVENTS[number];

/** 채운 칸 — 금고 값의 부분 이름(lib/agent/run/types.ts SecretPart, 로그인 상태 빼고)과 2단계 키 코드 */
export const VAULT_LOG_FIELDS = ["username", "password", "name", "birth", "phone", "totp"] as const;
export type VaultLogField = typeof VAULT_LOG_FIELDS[number];
const FIELD_LABEL: Record<VaultLogField, string> = { username: "아이디", password: "비밀번호", name: "이름", birth: "생년월일", phone: "휴대폰 번호", totp: "인증 코드" };

/** 맥락(왜) — 정해진 것만. 손님에게 보일 메모 */
export const VAULT_LOG_CONTEXTS = {
  "browser:fill": "작업 중 칸 채우기",
  "browser:session": "작업 중 로그인 상태 되돌리기",
  "connect:session": "직접 로그인해 연결",
  "connect:identity": "본인확인 정보 맡기기",
  refresh: "로그인 상태 다시 저장",
  disconnect: "연결 끊기",
  "mail:send": "메일 보내기",
  "mail:verify": "메일 확인",
  "mail:read": "메일함 읽기",
  "grant:days": "허락 기간",
  "grant:off": "접근 끄기",
} as const;
export type VaultLogContext = keyof typeof VAULT_LOG_CONTEXTS;

export type VaultLogEntry = {
  owner: string;
  at: string;
  event: VaultLogEvent;
  action: VaultLogAction;
  host: string;
  method: string | null;
  path: string | null;
  field: VaultLogField | null;
  context: VaultLogContext | null;
  runId: string | null;
};
/** 작업 서버가 보내는 것 — 시각 · 행동 종류는 이 서버가 정한다 */
export type VaultLogInput = Partial<Omit<VaultLogEntry, "at" | "action">> & { mail?: "submit" | "verify" | "read"; renewal?: boolean };

const OWNER = /^[A-Za-z0-9_-]{32}$/;
const HOST = /^[a-z0-9.-]{1,100}(:\d{2,5})?$/;
const RUN = /^[A-Za-z0-9_-]{1,80}$/;
const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"] as const;

/**
 * 요청 사건의 행동 종류 — 참고 앱 금고 프로그램 requestAction 과 같은 순서 · 같은 조건(명세 03 의 3-6):
 *   경로가 /send · /sendMail 로 끝나면 메일 보냄 → 경로가 /api/chat.postMessage 이거나, POST 이고 /chats/ · /channels/ 를 지나 /messages 로 끝나면 메시지 보냄
 *   → api.link.com 에 POST /spend_requests… 는 결제 → GET(또는 읽기 메모)은 읽음 → DELETE 는 지움 → 나머지는 바꿈
 */
export function requestAction(method: string, host: string, path: string, readNote = false): VaultLogAction {
  const verb = method.toUpperCase(), route = path.split(/[?#]/)[0] ?? "";
  if (route.endsWith("/send") || route.endsWith("/sendMail")) return "send_mail";
  if (route === "/api/chat.postMessage") return "send_message";
  if (verb === "POST" && route.endsWith("/messages") && (route.includes("/chats/") || route.includes("/channels/"))) return "send_message";
  if (host.toLowerCase() === "api.link.com" && verb === "POST" && route.startsWith("/spend_requests")) return "payment";
  if (verb === "GET" || readNote) return "read";
  if (verb === "DELETE") return "delete";
  return "change";
}

/** 사건 → 행동 종류(표 하나) */
export function eventAction(input: { event: VaultLogEvent; method?: string | null; host?: string; path?: string | null; mail?: "submit" | "verify" | "read"; renewal?: boolean }): VaultLogAction {
  switch (input.event) {
    case "credential_sealed": return input.renewal ? "refresh" : "connect";
    case "credential_opened": return "use";
    case "connection_created": return "connect";
    case "connection_removed": return "disconnect";
    case "grant_accepted": return "grant";
    case "grant_revoked": return "revoke";
    case "credential_refreshed": return "refresh";
    case "secret_released": return "fill";
    case "totp_issued": return "code";
    case "mail_request": return input.mail === "submit" ? "send_mail" : input.mail === "verify" ? "verify" : "read";
    case "provider_request": return requestAction(input.method ?? "GET", input.host ?? "", input.path ?? "");
  }
}

/** 받은 기록에서 아는 칸만 고른다 — 모양이 틀리면 까닭(코드). 시각은 이 서버 시계(now) */
export function cleanVaultLog(raw: unknown, now: Date): VaultLogEntry | string {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "bad_entry";
  const item = raw as Record<string, unknown>;
  if (typeof item.owner !== "string" || !OWNER.test(item.owner)) return "bad_entry";
  const event = VAULT_LOG_EVENTS.find((name) => name === item.event);
  if (!event) return "bad_event";
  const host = typeof item.host === "string" ? item.host.trim().toLowerCase() : "";
  if (!HOST.test(host)) return "bad_host";
  const method = typeof item.method === "string" ? METHODS.find((name) => name === item.method!.toString().toUpperCase()) ?? null : null;
  if (event === "provider_request" && !method) return "bad_method";
  // 경로만 — ? · # 뒤(값이 섞일 수 있다)는 버린다. 제어 문자 없이 200자까지
  const rawPath = typeof item.path === "string" ? item.path.split(/[?#]/)[0]!.replace(/[\u0000-\u001f\u007f]/g, "") : "";
  const path = rawPath.startsWith("/") ? rawPath.slice(0, 200) : null;
  if (event === "provider_request" && !path) return "bad_path";
  const field = VAULT_LOG_FIELDS.find((name) => name === item.field) ?? null;
  if ((event === "secret_released") !== Boolean(field && field !== "totp")) return "bad_field";
  const context = (Object.keys(VAULT_LOG_CONTEXTS) as VaultLogContext[]).find((name) => name === item.context) ?? null;
  const runId = typeof item.runId === "string" && RUN.test(item.runId) ? item.runId : null;
  const mail = item.mail === "submit" || item.mail === "verify" || item.mail === "read" ? item.mail : undefined;
  return { owner: item.owner, at: now.toISOString(), event, action: eventAction({ event, method, host, path, renewal: item.renewal === true, ...(mail ? { mail } : {}) }), host, method, path: event === "provider_request" ? path : null, field: event === "totp_issued" ? "totp" : field, context, runId };
}

/* ── 보이기 — 참고 앱 기록 화면의 규칙(명세 03 의 3-6, 금고 프로그램 displayGroups · displayDays · countInto · shortenTargets) ── */
const MERGE_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const KST_MS = 9 * 3_600_000;
/** 한 쪽의 사건 수 · 요약 기간(일) */
export const VAULT_LOG_PAGE = 50;
export const VAULT_LOG_SUMMARY_DAYS = 7;
/** 손님에게 정직하게(R17 — 1단계는 못 지우는 저장소를 약속하지 않는다) */
export const VAULT_LOG_NOTE = "오늘창업 작업 서버가 남긴 기록이에요. 값은 남기지 않고 무엇을 하려 했는지만 적어요. 운영자는 이 기록을 지울 수 있어요.";

/** 보이는 종류 — 참고 앱 describeEvent 의 kind(문구는 우리 것). 요약은 request · filled · code 만 센다 */
export type VaultLogKind = "request" | "grant_renewed" | "grant_revoked" | "connected" | "disconnected" | "signed_in" | "used" | "filled" | "code";
export function kindOf(entry: Pick<VaultLogEntry, "event" | "action">): VaultLogKind {
  switch (entry.event) {
    case "provider_request": case "mail_request": return "request";
    case "secret_released": return "filled";
    case "totp_issued": return "code";
    case "grant_accepted": return "grant_renewed";
    case "grant_revoked": return "grant_revoked";
    case "connection_created": return "connected";
    case "connection_removed": return "disconnected";
    case "credential_refreshed": return "signed_in";
    case "credential_sealed": return entry.action === "refresh" ? "signed_in" : "connected";
    case "credential_opened": return "used";
  }
}

export type VaultLogRequest = { method: string | null; target: string; at: string };
/** 사건 — 같은 주소의 같은 GET 이 5분 창 안에 여럿이면 한 사건(requests 에 다 들어 있다) */
export type VaultLogItem = VaultLogEntry & { kind: VaultLogKind; requests: VaultLogRequest[] };
const target = (row: Pick<VaultLogEntry, "host" | "path">) => `${row.host}${row.path ?? ""}`;

/** 줄 → 사건. 같은 손님 · 주소 · GET 은 첫 요청부터 5분 창 안이면 한 사건(오래된 것부터 받아 새것부터 돌려준다) */
export function mergeGets(rows: readonly VaultLogEntry[]): VaultLogItem[] {
  const out: VaultLogItem[] = [];
  const open = new Map<string, VaultLogItem>();
  for (const row of [...rows].sort((a, b) => a.at.localeCompare(b.at))) {
    const key = row.event === "provider_request" && row.method === "GET" ? `${row.owner}|${target(row)}` : null;
    const prev = key ? open.get(key) : undefined;
    if (prev && Date.parse(row.at) - Date.parse(prev.requests[0]!.at) <= MERGE_MS) { prev.requests.push({ method: row.method, target: target(row), at: row.at }); continue; }
    const kind = kindOf(row);
    const item: VaultLogItem = { ...row, kind, requests: kind === "request" ? [{ method: row.method, target: target(row), at: row.at }] : [] };
    out.push(item);
    if (key) open.set(key, item);
  }
  return out.reverse();
}

/** 서비스(제공자) — 우리 연결 목록의 것, 본인확인 자리는 그 이름, 그 밖은 host */
export function providerOf(host: string): { id: string; name: string } {
  if (host === IDENTITY_SITE) return { id: "identity", name: IDENTITY_LABEL };
  const connection = connectionForSite(host);
  return connection ? { id: connection.id, name: connection.name } : { id: host, name: host };
}
const kstDate = (ms: number) => new Date(ms + KST_MS).toISOString().slice(0, 10);
const kstTime = (ms: number, seconds: boolean) => new Date(ms + KST_MS).toISOString().slice(11, seconds ? 19 : 16);

export type VaultLogSummary = { reads: number; sends: number; changes: number; providers: Array<{ id: string; name: string; services: string[] }>; providersText: string };
/**
 * 최근 7일 요약 — 요청은 행동으로 읽음(read · verify) · 바꿈(delete · change) · 보냄(그 밖), 채움 · 코드는 보냄으로 센다. 통제 사건은 세지 않는다.
 * 서비스 줄: 제공자 이름(쓴 세부 서비스가 있으면 ' · ' 뒤에 ', ' 로) — 제공자 사이는 ' / '
 */
export function summarizeWeek(items: readonly VaultLogItem[], now: Date): VaultLogSummary {
  const since = now.getTime() - VAULT_LOG_SUMMARY_DAYS * DAY_MS;
  const summary: VaultLogSummary = { reads: 0, sends: 0, changes: 0, providers: [], providersText: "" };
  for (const item of items) {
    if (Date.parse(item.at) < since) continue;
    if (item.kind === "request") {
      if (item.action === "read" || item.action === "verify") summary.reads += 1;
      else if (item.action === "delete" || item.action === "change") summary.changes += 1;
      else summary.sends += 1;
    } else if (item.kind === "filled" || item.kind === "code") { summary.sends += 1; continue; }
    else continue;
    const provider = providerOf(item.host);
    if (!summary.providers.some((entry) => entry.id === provider.id)) summary.providers.push({ ...provider, services: [] });
  }
  summary.providersText = summary.providers.map((entry) => entry.services.length === 0 ? entry.name : `${entry.name} · ${entry.services.join(", ")}`).join(" / ");
  return summary;
}

export type VaultLogGroup = {
  at: string; time: string; day: string; dayOffset: 0 | 1 | 2; kind: VaultLogKind; action: VaultLogAction; actionLabel: string;
  provider: string; providerName: string; context: string | null; field: string | null; count: number;
  requests: Array<VaultLogRequest & { targetShort: string; time: string }>;
};
/**
 * 묶음 — 새것부터 받은 사건 가운데, 이어진 요청 사건이 같은 날 · 제공자 · 행동 · 맥락이면 한 묶음(count = 사건 수, 요청은 오래된 것부터, 시각은 가장 새것).
 * 그 밖의 사건은 하나씩. 같은 host 의 다른 경로는 '…/' + 마지막 두 마디로 줄인다
 */
export function displayGroups(items: readonly VaultLogItem[], now: Date): VaultLogGroup[] {
  const today = kstDate(now.getTime());
  const yesterday = kstDate(now.getTime() - DAY_MS);
  const groups: VaultLogGroup[] = [];
  for (const item of items) {
    const at = Date.parse(item.at), day = kstDate(at), provider = providerOf(item.host);
    const last = groups.at(-1);
    const rows = item.requests.map((request) => ({ ...request, targetShort: request.target, time: kstTime(Date.parse(request.at), true) }));
    if (last && item.kind === "request" && last.kind === "request" && last.day === day && last.provider === provider.id && last.action === item.action && last.context === (item.context ? VAULT_LOG_CONTEXTS[item.context] : null)) {
      last.count += 1;
      last.requests.unshift(...rows);
      continue;
    }
    groups.push({
      at: item.at, time: kstTime(at, false), day, dayOffset: day === today ? 0 : day === yesterday ? 1 : 2, kind: item.kind, action: item.action, actionLabel: VAULT_LOG_ACTIONS[item.action],
      provider: provider.id, providerName: provider.name, context: item.context ? VAULT_LOG_CONTEXTS[item.context] : null, field: item.field ? FIELD_LABEL[item.field] : null, count: 1, requests: rows,
    });
  }
  for (const group of groups) shortenTargets(group.requests);
  return groups;
}

function shortenTargets(requests: Array<{ target: string; targetShort: string }>) {
  if (requests.length < 2) return;
  const first = requests[0]!.target;
  const slash = first.indexOf("/");
  const host = slash < 0 ? first : first.slice(0, slash);
  for (const request of requests.slice(1)) {
    if (request.target === first || !request.target.startsWith(`${host}/`)) continue;
    const segments = request.target.slice(host.length + 1).split("/").filter((part) => part !== "");
    if (segments.length >= 2) request.targetShort = `…/${segments.slice(-2).join("/")}`;
  }
}

/** 날짜 묶음 — 이어진 같은 날의 묶음을 하나로 */
export function displayDays(groups: readonly VaultLogGroup[]): Array<{ day: string; offset: 0 | 1 | 2; groups: VaultLogGroup[] }> {
  const days: Array<{ day: string; offset: 0 | 1 | 2; groups: VaultLogGroup[] }> = [];
  for (const group of groups) {
    const last = days.at(-1);
    if (last && last.day === group.day) last.groups.push(group);
    else days.push({ day: group.day, offset: group.dayOffset, groups: [group] });
  }
  return days;
}

/** 한 쪽 — before(ms) 보다 앞선 사건 50개(새것부터). 다음 쪽은 마지막 사건의 시각을 before 로 */
export function logPage(items: readonly VaultLogItem[], before: number | null): { page: VaultLogItem[]; hasMore: boolean; next: number | null } {
  const older = items.filter((item) => before === null || Date.parse(item.at) < before);
  const page = older.slice(0, VAULT_LOG_PAGE);
  const hasMore = older.length > page.length;
  return { page, hasMore, next: hasMore ? Date.parse(page.at(-1)!.at) : null };
}
