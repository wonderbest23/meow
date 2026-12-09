import type { KeyRing } from "../agent/vault-sealed/crypto";
import type { ConnectStore } from "../connect/store";
import { providersFor } from "./catalog";
import { TICKET_TTL_MS } from "./config";
import type { SignPort } from "./esign/port";
import { openIntegrationKeys } from "./service";
import type { SmsPort } from "./sms/port";
import { signSignTicket, signTextTicket } from "./ticket";
import type { TalkIntegrations } from "./tools";

/*
 * 대화 도구 부품(TalkIntegrations)을 만드는 한 곳 — 서버(lib/integrations/server.ts)와 시험(scripts/integrations-send.test.ts)이 같은 것을 쓴다.
 * 열쇠는 이 함수 안에서만 열고, 도구에는 공개 값(보내는 번호 · 템플릿 · 문서 이름)과 서명한 표만 준다.
 */
export type DocumentRow = { id: string; kind: string; version: number; title: string; updatedAt: string };
export function buildTalkIntegrations(parts: {
  owner: string; key: string; store: ConnectStore; ring: KeyRing;
  sms(id: string): SmsPort | null; sign(id: string): SignPort | null;
  documents(owner: string): Promise<DocumentRow[]>;
  now?: () => number;
  /** 업체 표를 읽을 환경값(중계 설정) — 없으면 process.env */
  env?: Record<string, string | undefined>;
}): TalkIntegrations {
  const { owner, store, ring } = parts;
  const exp = () => (parts.now ?? Date.now)() + TICKET_TTL_MS;
  const keys = (provider: string) => openIntegrationKeys(store, ring, owner, provider).catch(() => null);
  return {
    // 연결이 둘이면 표 순서(문자는 알리고 먼저) · 알림톡은 알림톡을 하는 업체만
    async texting(job = "sms") {
      for (const entry of providersFor(job, parts.env)) {
        const port = parts.sms(entry.id);
        const opened = port ? await keys(entry.id) : null;
        if (port && opened) return { entry, senders: (await port.status(opened.keys).catch(() => null))?.senders ?? [] };
      }
      return null;
    },
    async templates(provider) {
      const port = parts.sms(provider);
      const opened = port ? await keys(provider) : null;
      return port && opened ? port.templates(opened.keys) : [];
    },
    async signing() {
      for (const entry of providersFor("esign", parts.env)) if (parts.sign(entry.id) && await keys(entry.id)) return { entry };
      return null;
    },
    async document(ref) {
      const rows = (await parts.documents(owner)).filter((row) => row.kind === "document");
      const row = ref === "latest" ? [...rows].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0] : rows.find((item) => item.id === ref);
      return row ? { artifactId: row.id, version: row.version, title: row.title } : null;
    },
    textTicket: (spec) => signTextTicket({ v: 1, kind: "text", owner, exp: exp(), ...spec }, parts.key),
    signTicket: (spec) => signSignTicket({ v: 1, kind: "sign", stage: "ask", owner, exp: exp(), ...spec }, parts.key),
  };
}
