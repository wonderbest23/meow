import { renderDocFile } from "../artifacts/document-render";
import { artifactStore } from "../artifacts/server";
import { isArtifactId } from "../artifacts/store";
import { TICKET_TTL_MS, ticketSigningKey } from "../integrations/config";
import { signSignTicket } from "../integrations/ticket";
import type { TalkIntegrations } from "../integrations/tools";
import { getServerSupabase, serverPersistenceMode } from "../persistence";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { signLinkDaily, signLinkEnabled } from "./config";
import { newRequestId, newSignToken } from "./domain";
import type { SignLinkDeps } from "./service";
import { memorySignStore, supabaseSignStore, type SignStore } from "./store";

/*
 * 자체 서명 링크의 서버 연결 한 곳 — 저장소(운영 DB 표 sign_requests · sign_events, 합성 미리보기는 프로세스 메모리) · 표 서명 열쇠 · 하루 상한(공유 카운터) · 문서 그리기 · 모음함.
 * 스위치(SIGN_LINK_ENABLED)가 꺼졌거나 저장소 · 열쇠가 없으면 null — 부르는 쪽은 404. AI 를 부르지 않는다.
 * 문서 그리기는 모음함 파일 받기(app/api/artifacts/[id]/file)와 같은 그리개 · 글꼴(renderDocFile · 나눔고딕) — 날짜만 요청 때 날짜로 고정해 같은 바이트를 다시 만든다.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const MEMORY_KEY = "__oneulstartSignLinks";

function signStore(): SignStore | null {
  const supabase = getServerSupabase();
  if (supabase) return supabaseSignStore(supabase);
  if (serverPersistenceMode() === "demo-memory" && syntheticPreviewEnabled()) {
    const holder = globalThis as typeof globalThis & { [MEMORY_KEY]?: SignStore };
    return (holder[MEMORY_KEY] ??= memorySignStore());
  }
  return null;
}

async function fontFrom(origin: string): Promise<Uint8Array> {
  const response = await fetch(new URL("/fonts/NanumGothic-Regular.ttf", origin));
  if (!response.ok) throw new Error("SIGN_LINK_FONT_UNAVAILABLE");
  return new Uint8Array(await response.arrayBuffer());
}

/** 서명본은 기존 서명본과 같은 모양(묶음 zip 한 개)으로 모음함에 — lib/integrations/server.ts saveSigned 과 같은 길 */
async function saveSigned(owner: string, title: string, bytes: Uint8Array): Promise<string | null> {
  const [{ default: JSZip }, { toBase64 }, { safeFileName }] = await Promise.all([import("jszip"), import("../agent/vault-sealed/crypto"), import("../work/make")]);
  const zip = new JSZip();
  zip.file(`${safeFileName(title)}.pdf`, bytes);
  const created = await artifactStore().create(owner, { kind: "bundle", title: title.slice(0, 80), planId: null, format: null, content: { kind: "bundle", name: `${safeFileName(title)}.zip`, base64: toBase64(await zip.generateAsync({ type: "uint8array" })) }, note: "전자서명 서명본" });
  return created === "full" ? null : created.summary.id;
}

export function signLinkDeps(origin: string, env: Record<string, string | undefined> = process.env): SignLinkDeps | null {
  if (!signLinkEnabled(env)) return null;
  const key = ticketSigningKey(env), store = signStore();
  if (!key || !store) return null;
  return {
    now: () => Date.now(), store, key, newToken: newSignToken, newId: newRequestId,
    countDaily: async (owner) => (await checkRateLimit("sign-link-daily", owner, { limit: signLinkDaily(env), windowMs: DAY_MS })).ok,
    once: async (bucket, id) => (await checkRateLimit(bucket, id, { limit: 1, windowMs: 45 * DAY_MS })).ok,
    async readPdf(owner, artifactId, version, docDate) {
      if (!isArtifactId(artifactId)) return null;
      const found = await artifactStore().version(owner, artifactId, version);
      if (!found || found.content.kind !== "document") return null;
      return (await renderDocFile(found.content.spec, "pdf", { today: docDate, font: () => fontFrom(origin) })).bytes;
    },
    font: () => fontFrom(origin),
    saveSigned,
  };
}

/** 대화 도구 부품 — 서명 링크만 켜져 있고 보내기 스위치가 꺼졌을 때(문자는 없음 · 업체 연결 없음). 보내기가 켜져 있으면 lib/integrations/server.ts 가 ownSign 만 덧붙인다 */
export function ownSignIntegrations(owner: string, env: Record<string, string | undefined> = process.env): TalkIntegrations | undefined {
  if (!signLinkEnabled(env)) return undefined;
  const key = ticketSigningKey(env);
  if (!key || !signStore()) return undefined;
  return {
    ownSign: true, canText: false,
    texting: async () => null,
    templates: async () => [],
    signing: async () => null,
    async document(ref) {
      const rows = (await artifactStore().list(owner)).filter((row) => row.kind === "document");
      const row = ref === "latest" ? [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : rows.find((item) => item.id === ref);
      return row ? { artifactId: row.id, version: row.version, title: row.title } : null;
    },
    textTicket: async () => { throw new Error("texting is off"); },
    signTicket: (spec) => signSignTicket({ v: 1, kind: "sign", stage: "ask", owner, exp: Date.now() + TICKET_TTL_MS, ...spec }, key),
  };
}
