import JSZip from "jszip";
import { toBase64 } from "../agent/vault-sealed/crypto";
import { koreaToday } from "../agent/vault";
import { docPages } from "../artifacts/doc-meta";
import { renderDocFile } from "../artifacts/document-render";
import { artifactStore } from "../artifacts/server";
import { isArtifactId } from "../artifacts/store";
import { connectDeps } from "../connect/server";
import { checkRateLimit } from "../rate-limit";
import { syntheticPreviewEnabled } from "../synthetic-preview";
import { safeFileName } from "../work/make";
import { entryReady, findIntegration } from "./catalog";
import { dailySigns, dailyTexts, integrationsSendEnabled, ticketSigningKey } from "./config";
import { modusignPort } from "./esign/modusign";
import type { SignPort } from "./esign/port";
import { fakeVendors } from "./fake-vendors";
import { openIntegrationKeys, type IntegrationDeps } from "./service";
import type { SignDeps } from "./sign";
import { solapiPort } from "./sms/solapi";
import { aligoPort, aligoRelayConfig } from "./sms/aligo";
import type { Fetch, SmsPort } from "./sms/port";
import type { TextDeps } from "./text";
import { ownSignIntegrations } from "../sign-link/server";
import { buildTalkIntegrations } from "./talk-parts";
import type { TalkIntegrations } from "./tools";

/*
 * 바깥 연동의 서버 쪽 연결 — 저장소 · 연결 열쇠는 앱 연결(lib/connect/server.ts)과 같은 것을 쓴다(같은 표 · 같은 CONNECT_VAULT_KEY).
 *   업체    운영은 진짜 연결 코드 + 진짜 fetch. 합성 미리보기(이 Mac · DB 없음)에서는 같은 연결 코드에 가짜 업체 fetch(lib/integrations/fake-vendors.ts) — 실제 업체에 닿지 않는다
 *   카운터  공유 한도 카운터(rate_limits) — 새 표 없음. 같은 표 한 번(firstTime) · 하루 건수
 *   서명    보내기 표 서명 열쇠(INTEGRATIONS_TICKET_SECRET 또는 AUTH_PROJECT_SECRET) — 없으면 보내기는 꺼짐
 * 문(로그인)은 부르는 쪽(/api/integrations · /api/talk · /api/talk/outbound)이 서버가 읽은 계정으로 넘긴다. 로그인한 모든 계정 — 운영자 문 없음.
 */
const DAY_MS = 24 * 60 * 60 * 1000;
const holder = globalThis as typeof globalThis & { __integrationFake?: ReturnType<typeof fakeVendors> };
const vendorFetch = (): Fetch => (syntheticPreviewEnabled() ? (holder.__integrationFake ??= fakeVendors()).fetch : (input, init) => fetch(input, init));
// 알리고는 고정 IP 중계 서버를 거친다(lib/integrations/sms/aligo.ts) — 중계 설정이 없으면 null(줄도 준비 중)
const smsPort = (id: string): SmsPort | null => {
  const entry = findIntegration(id);
  if (!entry || !entryReady(entry, process.env)) return null;
  if (id === "solapi") return solapiPort(vendorFetch());
  const relay = id === "aligo" ? aligoRelayConfig(process.env) : null;
  return relay ? aligoPort(vendorFetch(), relay) : null;
};
const signPort = (id: string): SignPort | null => (id === "modusign" && findIntegration(id)?.status === "ready" ? modusignPort(vendorFetch()) : null);

export const integrationDeps: IntegrationDeps = {
  get env() { return process.env as Record<string, string | undefined>; },
  store: () => connectDeps.store(),
  keyRing: () => connectDeps.keyRing(),
  sms: smsPort,
  sign: signPort,
};

const firstTime = async (bucket: string, id: string) => (await checkRateLimit(bucket, id, { limit: 1, windowMs: 45 * DAY_MS })).ok;
type Who = { ownerHash: string };

async function base(identity: Who | null) {
  if (!identity || !integrationsSendEnabled(process.env)) return null;
  const key = ticketSigningKey(process.env);
  const store = connectDeps.store();
  const ring = store ? await connectDeps.keyRing().catch(() => null) : null;
  return key && store && ring ? { key, store, ring } : null;
}

export async function textDeps(identity: Who | null): Promise<TextDeps | null> {
  const ready = await base(identity);
  if (!ready) return null;
  return { ...ready, now: () => Date.now(), sms: smsPort, firstTime, countDaily: async (owner) => (await checkRateLimit("integ-texts-daily", owner, { limit: dailyTexts(), windowMs: DAY_MS })).ok };
}

async function fontFrom(origin: string): Promise<Uint8Array> {
  const response = await fetch(new URL("/fonts/NanumGothic-Regular.ttf", origin));
  if (!response.ok) throw new Error("INTEGRATION_FONT_UNAVAILABLE");
  return new Uint8Array(await response.arrayBuffer());
}

export async function signDeps(identity: Who | null, origin: string): Promise<SignDeps | null> {
  const ready = await base(identity);
  if (!ready) return null;
  return {
    ...ready, now: () => Date.now(), sign: signPort, firstTime,
    countDaily: async (owner) => (await checkRateLimit("integ-signs-daily", owner, { limit: dailySigns(), windowMs: DAY_MS })).ok,
    // 문서는 서버가 보관함에서 읽어 PDF 로 그린다(화면이 보낸 파일을 받지 않는다) — 그 계정의 항목 · 문서만
    async readPdf(owner, artifactId, version) {
      if (!isArtifactId(artifactId)) return null;
      const found = await artifactStore().version(owner, artifactId, version);
      if (!found || found.content.kind !== "document") return null;
      const file = await renderDocFile(found.content.spec, "pdf", { today: koreaToday(), font: () => fontFrom(origin) });
      return { bytes: file.bytes, pages: (await docPages(file.bytes, "pdf")) ?? 1 };
    },
    // 서명본 — 보관함에 묶음(zip) 한 개로(보관함의 파일 칸이 묶음 · 그림 · 캡처뿐이라 DB 를 바꾸지 않는다)
    async saveSigned(owner, title, bytes) {
      const zip = new JSZip();
      zip.file(`${safeFileName(title)}.pdf`, bytes);
      const created = await artifactStore().create(owner, { kind: "bundle", title: title.slice(0, 80), planId: null, format: null, content: { kind: "bundle", name: `${safeFileName(title)}.zip`, base64: toBase64(await zip.generateAsync({ type: "uint8array" })) }, note: "전자서명 서명본" });
      return created === "full" ? null : created.summary.id;
    },
  };
}

/** /api/talk 의 도구 부품 — 꺼져 있으면 없음. 열쇠는 부품 안에서만 연다(lib/integrations/talk-parts.ts) */
export async function talkIntegrations(identity: Who | null): Promise<TalkIntegrations | undefined> {
  // 자체 서명 링크(SIGN_LINK_ENABLED · lib/sign-link) — 켜졌으면 request_signature 가 업체 대신 서명 링크 카드를 낸다. 꺼져 있으면 업체 부품 그대로(vendorIntegrations)
  const own = identity ? ownSignIntegrations(identity.ownerHash) : undefined;
  const parts = await vendorIntegrations(identity);
  if (!parts) return own;
  return own ? { ...parts, ownSign: true } : parts;
}

/** 보내기 스위치 · 연결 열쇠가 있을 때의 업체 부품(문자 · 서명) — 예전 talkIntegrations 그대로 */
async function vendorIntegrations(identity: Who | null): Promise<TalkIntegrations | undefined> {
  const ready = await base(identity);
  if (!ready || !identity) return undefined;
  return buildTalkIntegrations({ ...ready, owner: identity.ownerHash, sms: smsPort, sign: signPort, documents: (owner) => artifactStore().list(owner) });
}
