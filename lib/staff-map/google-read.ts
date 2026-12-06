import type { Fetch } from "../connect/oauth";
import { STAFF_MAP_LIMITS, type StaffMapLimits } from "./config";
import type { Address, CategoryCounts, FileKind, MailListing, SourceFile, SourceMail, WorkSource } from "./types";

/*
 * 구글 드라이브 · 메일 읽기 — 읽기 전용(규칙 시험 (d) — scripts/staff-map.test.ts).
 *   · 모든 요청은 GET 하나뿐이고, 아래 GOOGLE_READ_PATTERNS 의 읽기 주소에만 간다(목록 · 내보내기 · 프로필 · 메시지 읽기). 쓰기 · 보내기 · 지우기 · 라벨 바꾸기 주소는 표에 없다
 *   · 한 번 훑기에 requestsMax 번을 넘지 않는다(넘으려 하면 거기서 멈추고 읽은 만큼으로 지도를 만든다)
 *   · 접근 열쇠는 Authorization 머리글에만 싣는다(주소 · 오류 글 · 기록에 없다). 리다이렉트를 따라가지 않는다 · 20초 · 받는 글 상한
 *   · 메일은 머리글(보낸 곳 · 받는 곳 · 제목 · 자동 발송 표시)만 읽는다. 본문은 대표 자료로 고른 몇 통만, 인용된 앞 메일을 잘라 앞부분만
 *   · 메일 목록 차례 = 보낸 편지함 → 첨부 있는 받은 메일 → 나머지 받은 메일(광고 분류 빼고). 광고 · 소셜 · 업데이트 · 포럼은 대략 수만 센다
 */
export const GOOGLE_READ_PATTERNS: readonly RegExp[] = [
  /^https:\/\/www\.googleapis\.com\/drive\/v3\/about\?fields=user%28emailAddress%29$/,
  /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\?[^#\s]*$/,
  /^https:\/\/www\.googleapis\.com\/drive\/v3\/files\/[A-Za-z0-9_-]{1,200}\/export\?mimeType=text%2F(?:plain|csv)$/,
  /^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/me\/profile$/,
  /^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\?[^#\s]*$/,
  /^https:\/\/gmail\.googleapis\.com\/gmail\/v1\/users\/me\/messages\/[A-Za-z0-9]{1,64}\?format=(?:metadata|full)(?:&[^#\s]*)?$/,
];
const TIMEOUT_MS = 20_000;
const JSON_MAX = 2_000_000;

export class GoogleReadError extends Error {
  constructor(readonly code: "STAFF_READ_BLOCKED" | "STAFF_READ_BUDGET" | "STAFF_GOOGLE_AUTH" | "STAFF_READ_FAILED" | "STAFF_READ_TOO_LARGE", message: string) { super(message); this.name = "GoogleReadError"; }
}

/** 읽기만 하는 요청기 — GET · 읽기 주소 표 · 횟수 상한 */
export function readOnlyFetch(fetcher: Fetch, token: string, requestsMax: number) {
  let count = 0;
  async function get(url: string, maxBytes = JSON_MAX, partial = false): Promise<{ status: number; text: string }> {
    if (!GOOGLE_READ_PATTERNS.some((pattern) => pattern.test(url))) throw new GoogleReadError("STAFF_READ_BLOCKED", "읽기 주소가 아니에요.");
    if (count >= requestsMax) throw new GoogleReadError("STAFF_READ_BUDGET", "읽기 횟수 상한이에요.");
    count++;
    let res: Response;
    try { res = await fetcher(url, { method: "GET", headers: { authorization: `Bearer ${token}`, accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) }); }
    catch { throw new GoogleReadError("STAFF_READ_FAILED", "구글에 닿지 못했어요."); }
    if (res.status === 401) { await res.body?.cancel().catch(() => undefined); throw new GoogleReadError("STAFF_GOOGLE_AUTH", "구글 권한이 끝났어요."); }
    const reader = res.body?.getReader();
    if (!reader) return { status: res.status, text: "" };
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); size += value.byteLength;
      if (size >= maxBytes) {
        await reader.cancel().catch(() => undefined);
        if (!partial) throw new GoogleReadError("STAFF_READ_TOO_LARGE", "답이 너무 커요.");
        break;
      }
    }
    const all = new Uint8Array(Math.min(size, maxBytes));
    let at = 0;
    for (const chunk of chunks) { const room = all.length - at; if (room <= 0) break; all.set(chunk.subarray(0, room), at); at += Math.min(chunk.byteLength, room); }
    return { status: res.status, text: new TextDecoder().decode(all) };
  }
  return { get, count: () => count };
}

const parse = (text: string): Record<string, unknown> | null => { try { const value = JSON.parse(text); return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null; } catch { return null; } };
const str = (value: unknown) => (typeof value === "string" ? value : "");

const NATIVE: Record<string, FileKind> = {
  "application/vnd.google-apps.document": "doc",
  "application/vnd.google-apps.spreadsheet": "sheet",
  "application/vnd.google-apps.presentation": "slide",
};
export function fileKindOf(mime: string): { kind: FileKind; readable: boolean } {
  if (NATIVE[mime]) return { kind: NATIVE[mime], readable: true };
  if (mime === "application/pdf") return { kind: "pdf", readable: false };
  if (mime.startsWith("image/")) return { kind: "image", readable: false };
  if (/spreadsheet|excel|csv/.test(mime)) return { kind: "sheet", readable: false };
  if (/presentation|powerpoint/.test(mime)) return { kind: "slide", readable: false };
  if (/document|msword|hwp|haansoft|rtf|text\//.test(mime)) return { kind: "doc", readable: false };
  return { kind: "other", readable: false };
}

/** "이름 <a@b.c>, c@d.e" → 주소 목록(따옴표 안 쉼표는 나누지 않는다) */
export function parseAddresses(header: string): Address[] {
  const parts: string[] = [];
  let current = "", quoted = false, angle = false;
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    if (ch === "<") angle = true;
    if (ch === ">") angle = false;
    if (ch === "," && !quoted && !angle) { parts.push(current); current = ""; continue; }
    current += ch;
  }
  parts.push(current);
  return parts.map((part) => {
    const match = part.match(/<([^>]+)>/);
    const address = (match ? match[1] : part).trim().replace(/^mailto:/i, "").toLowerCase();
    const name = (match ? part.slice(0, match.index) : "").trim().replace(/^"|"$/g, "").trim();
    return { address, name };
  }).filter((row) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(row.address)).slice(0, 30);
}

const b64url = (data: string) => {
  const raw = data.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(raw + "=".repeat((4 - (raw.length % 4)) % 4));
  return new TextDecoder().decode(Uint8Array.from(bin, (ch) => ch.charCodeAt(0)));
};
type Part = { mimeType?: string; body?: { data?: string }; parts?: Part[] };
function findPart(part: Part | undefined, mime: string, depth = 0): string | null {
  if (!part || depth > 8) return null;
  if (part.mimeType === mime && part.body?.data) return part.body.data;
  for (const child of part.parts ?? []) { const hit = findPart(child, mime, depth + 1); if (hit) return hit; }
  return null;
}
/** 인용된 앞 메일 · 서명 아래를 자른다 */
export function stripQuoted(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const cut = lines.findIndex((line) => /^\s*>/.test(line) || /^\s*(?:On .{4,200} wrote:|-{2,}\s*(?:Original Message|원본 메시지|Forwarded message|전달된 메시지)\s*-{2,}|보낸 사람\s*:|From\s*:)/i.test(line));
  return (cut >= 0 ? lines.slice(0, cut) : lines).join("\n").trim();
}

const DRIVE = "https://www.googleapis.com/drive/v3";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me";
const META_HEADERS = ["From", "To", "Subject", "List-Unsubscribe", "Precedence", "Auto-Submitted", "Content-Type"];

async function pool<T, R>(items: ReadonlyArray<T>, size: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    for (;;) { const at = next++; if (at >= items.length) return; out[at] = await run(items[at]); }
  }));
  return out;
}
/** 상한 · 일시 실패는 '읽은 만큼'으로 끝낸다. 권한이 끝난 것(401)과 막힌 주소는 위로 던진다 */
const soft = (error: unknown) => error instanceof GoogleReadError && (error.code === "STAFF_READ_BUDGET" || error.code === "STAFF_READ_FAILED" || error.code === "STAFF_READ_TOO_LARGE");

export type GoogleGrantScopes = { drive: boolean; gmail: boolean };

export function googleSource(fetcher: Fetch, token: string, scopes: GoogleGrantScopes, limits: StaffMapLimits = STAFF_MAP_LIMITS): WorkSource & { requests(): number; stopped(): boolean } {
  const http = readOnlyFetch(fetcher, token, limits.requestsMax);
  const kinds = new Map<string, FileKind>();
  let stopped = false;
  const guard = async <T>(fallback: T, work: () => Promise<T>): Promise<T> => {
    try { return await work(); } catch (error) { if (soft(error)) { stopped = true; return fallback; } throw error; }
  };
  const getJson = async (url: string) => { const res = await http.get(url); return res.status === 200 ? parse(res.text) : null; };

  async function listIds(q: string, max: number): Promise<{ ids: Array<{ id: string; threadId: string }>; estimate: number | null }> {
    const ids: Array<{ id: string; threadId: string }> = [];
    let pageToken: string | null = null, estimate: number | null = null;
    while (ids.length < max) {
      const params = new URLSearchParams({ q, maxResults: String(Math.min(100, max - ids.length)) });
      if (pageToken) params.set("pageToken", pageToken);
      const body = await getJson(`${GMAIL}/messages?${params}`);
      if (!body) break;
      if (estimate === null && typeof body.resultSizeEstimate === "number") estimate = body.resultSizeEstimate;
      for (const row of Array.isArray(body.messages) ? body.messages : []) {
        const id = str((row as Record<string, unknown>).id), threadId = str((row as Record<string, unknown>).threadId);
        if (/^[A-Za-z0-9]{1,64}$/.test(id)) ids.push({ id, threadId: threadId || id });
      }
      pageToken = typeof body.nextPageToken === "string" ? body.nextPageToken : null;
      if (!pageToken) break;
    }
    return { ids: ids.slice(0, max), estimate };
  }
  async function metadata(id: string, attached: boolean, sent: boolean): Promise<SourceMail | null> {
    const params = new URLSearchParams({ format: "metadata" });
    for (const header of META_HEADERS) params.append("metadataHeaders", header);
    const body = await getJson(`${GMAIL}/messages/${id}?${params}`);
    if (!body) return null;
    const payload = (body.payload ?? {}) as { mimeType?: string; headers?: Array<{ name?: string; value?: string }> };
    const header = (name: string) => payload.headers?.find((row) => row.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
    const labels = Array.isArray(body.labelIds) ? body.labelIds.filter((label): label is string => typeof label === "string").slice(0, 30) : [];
    const internal = Number(body.internalDate);
    const from = parseAddresses(header("From"))[0] ?? { address: "", name: "" };
    return {
      id, threadId: str(body.threadId) || id, at: Number.isFinite(internal) ? new Date(internal).toISOString() : "",
      subject: header("Subject").slice(0, 300), from, to: parseAddresses(header("To")),
      sent: sent || labels.includes("SENT"), labels,
      listUnsubscribe: Boolean(header("List-Unsubscribe")), precedence: header("Precedence") || null, autoSubmitted: header("Auto-Submitted") || null,
      hasAttachment: attached || /^multipart\/mixed/i.test(payload.mimeType ?? header("Content-Type")),
    };
  }

  return {
    kind: "google",
    requests: () => http.count(),
    stopped: () => stopped,
    async me() {
      if (scopes.gmail) { const body = await guard(null, () => getJson(`${GMAIL}/profile`)); if (body?.emailAddress) return { address: str(body.emailAddress).toLowerCase() }; }
      if (scopes.drive) { const body = await guard(null, () => getJson(`${DRIVE}/about?fields=user%28emailAddress%29`)); const user = body?.user as Record<string, unknown> | undefined; if (user?.emailAddress) return { address: str(user.emailAddress).toLowerCase() }; }
      return { address: null };
    },
    async listFiles(sinceIso, max) {
      if (!scopes.drive) return [];
      const out: SourceFile[] = [];
      await guard(null, async () => {
        let pageToken: string | null = null;
        while (out.length < max) {
          const params = new URLSearchParams({
            q: `modifiedTime > '${sinceIso}' and trashed = false and mimeType != 'application/vnd.google-apps.folder'`,
            fields: "nextPageToken,files(id,name,mimeType,modifiedTime,parents,lastModifyingUser(emailAddress,displayName,me))",
            pageSize: String(Math.min(200, max - out.length)), orderBy: "modifiedTime desc", corpora: "user", includeItemsFromAllDrives: "true", supportsAllDrives: "true", spaces: "drive",
          });
          if (pageToken) params.set("pageToken", pageToken);
          const body = await getJson(`${DRIVE}/files?${params}`);
          if (!body) break;
          for (const raw of Array.isArray(body.files) ? body.files : []) {
            const row = raw as Record<string, unknown>;
            const id = str(row.id), mime = str(row.mimeType);
            if (!/^[A-Za-z0-9_-]{1,200}$/.test(id) || !row.modifiedTime) continue;
            const { kind, readable } = fileKindOf(mime);
            const user = (row.lastModifyingUser ?? {}) as Record<string, unknown>;
            kinds.set(id, kind);
            out.push({
              id, name: str(row.name).slice(0, 300), kind, readable, modifiedAt: str(row.modifiedTime),
              folderId: Array.isArray(row.parents) && typeof row.parents[0] === "string" ? row.parents[0] : null,
              modifier: user.me === true ? null : str(user.emailAddress).toLowerCase() || null,
              modifierName: user.me === true ? null : str(user.displayName) || null,
            });
          }
          pageToken = typeof body.nextPageToken === "string" ? body.nextPageToken : null;
          if (!pageToken) break;
        }
        return null;
      });
      return out.slice(0, max);
    },
    async listMail(sinceIso, max): Promise<MailListing> {
      if (!scopes.gmail) return { mails: [], categories: null, sentTotal: null };
      const after = Math.floor(Date.parse(sinceIso) / 1000);
      const base = `after:${after} -in:chats -in:spam -in:trash`;
      const sent = await guard({ ids: [], estimate: null }, () => listIds(`in:sent after:${after}`, max.sentMax));
      const sentIds = new Set(sent.ids.map((row) => row.id));
      const attachedList = await guard({ ids: [], estimate: null }, () => listIds(`${base} -in:sent has:attachment -category:promotions -category:social`, Math.floor(max.inboxMax / 3)));
      const attachedIds = new Set(attachedList.ids.map((row) => row.id));
      const rest = await guard({ ids: [], estimate: null }, () => listIds(`${base} -in:sent -category:promotions`, max.inboxMax));
      const inbox = [...attachedList.ids, ...rest.ids.filter((row) => !attachedIds.has(row.id) && !sentIds.has(row.id))].slice(0, max.inboxMax);
      const jobs = [...sent.ids.map((row) => ({ id: row.id, sent: true, attached: false })), ...inbox.map((row) => ({ id: row.id, sent: false, attached: attachedIds.has(row.id) }))];
      const mails = (await pool(jobs, 6, (job) => guard(null, () => metadata(job.id, job.attached, job.sent)))).filter((row): row is SourceMail => Boolean(row && row.at));
      const categories = await guard<CategoryCounts | null>(null, async () => {
        const count = async (category: string) => { const body = await getJson(`${GMAIL}/messages?${new URLSearchParams({ q: `after:${after} category:${category}`, maxResults: "1" })}`); return typeof body?.resultSizeEstimate === "number" ? body.resultSizeEstimate : 0; };
        return { promotions: await count("promotions"), social: await count("social"), updates: await count("updates"), forums: await count("forums") };
      });
      return { mails, categories, sentTotal: sent.estimate };
    },
    async readFile(id, maxChars) {
      const kind = kinds.get(id);
      if (!kind || !/^[A-Za-z0-9_-]{1,200}$/.test(id) || (kind !== "doc" && kind !== "sheet" && kind !== "slide")) return null;
      const mime = kind === "sheet" ? "text%2Fcsv" : "text%2Fplain";
      return guard(null, async () => {
        const res = await http.get(`${DRIVE}/files/${id}/export?mimeType=${mime}`, maxChars * 4, true);
        return res.status === 200 ? res.text.slice(0, maxChars) : null;
      });
    },
    async readMail(id, maxChars) {
      if (!scopes.gmail || !/^[A-Za-z0-9]{1,64}$/.test(id)) return null;
      return guard(null, async () => {
        const body = await getJson(`${GMAIL}/messages/${id}?format=full`);
        const payload = body?.payload as Part | undefined;
        const plain = findPart(payload, "text/plain"), html = plain ? null : findPart(payload, "text/html");
        const text = plain ? b64url(plain) : html ? b64url(html).replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ").replace(/<br\s*\/?>|<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ") : "";
        return text ? stripQuoted(text).slice(0, maxChars) : null;
      });
    },
  };
}
