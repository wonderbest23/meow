import { IDENTITY_SITE } from "./identity";
import type { SealedAccess } from "./run/types";
import type { VaultLogContext, VaultLogEvent, VaultLogField } from "./vault-log";

/*
 * 작업 서버 쪽 — 금고 창구(SealedAccess)를 '기록 먼저'로 감싼다(명세 03 규칙 R13). 시험: scripts/agent-vault-log.test.ts
 *   use         값을 열기 전에 한 줄 — 칸에 넣는 값이면 '채움'(secret_released · 어느 칸), 로그인 상태면 '사용'(credential_opened). 기록이 실패하면 열지 않고 멈춘다
 *   saveSession 로그인 상태를 넣기 전에 credential_sealed 한 줄 — 같은 사이트가 이미 있으면 갱신(로그인 갱신), 없으면 연결. 실패하면 넣지 않는다
 *   본인확인 정보 맡기기도 같은 길(loggedSaveIdentity)
 * 기록 한 줄에는 값이 없다(사건 · 사이트 · 칸 이름 · 맥락 · 작업 번호뿐). 기록 저장소는 RemoteVaultLog(오늘창업 서버의 /api/agent/vault/log).
 * 스위치 AGENT_VAULT_LOG_ENABLED="1" 인 작업 서버에서만 감싼다(기본 꺼짐 — 꺼져 있으면 지금과 같다).
 */
export type VaultLogNote = { owner: string; event: VaultLogEvent; host: string; field?: VaultLogField; context: VaultLogContext; runId?: string | null; renewal?: boolean };
export type VaultLogSink = (note: VaultLogNote) => Promise<void>;
export const VAULT_LOG_FAILED = "사용 기록을 남기지 못해 금고를 쓰지 않았어요";

async function record(sink: VaultLogSink, note: VaultLogNote) {
  try { await sink(note); } catch { throw new Error(VAULT_LOG_FAILED); }
}

export function loggedAccess(inner: SealedAccess, sink: VaultLogSink, at: { owner: string; runId?: string | null }): SealedAccess {
  const base = { owner: at.owner, runId: at.runId ?? null };
  return {
    refs: () => inner.refs(),
    async use(refId, part, use) {
      const ref = (await inner.refs()).find((item) => item.id === refId);
      // 없는 항목이면 기록할 것도 없다 — 안쪽이 '없는 항목'으로 멈춘다(값을 열지 않는다)
      if (ref) await record(sink, part === "session" ? { ...base, event: "credential_opened", host: ref.site, context: "browser:session" } : { ...base, event: "secret_released", host: ref.site, field: part, context: "browser:fill" });
      return inner.use(refId, part, use);
    },
    async saveSession(site, label, data) {
      const had = (await inner.refs()).some((item) => item.kind === "session" && item.site === site);
      await record(sink, { ...base, event: "credential_sealed", renewal: had, host: site, context: had ? "refresh" : "connect:session" });
      return inner.saveSession(site, label, data);
    },
  };
}

/** 본인확인 정보 맡기기 — 맡기기 전에 credential_sealed(연결) 한 줄 */
export function loggedSaveIdentity<T>(save: (owner: string, facts: T) => Promise<void>, sink: VaultLogSink): (owner: string, facts: T) => Promise<void> {
  return async (owner, facts) => {
    await record(sink, { owner, event: "credential_sealed", renewal: false, host: IDENTITY_SITE, context: "connect:identity" });
    await save(owner, facts);
  };
}

/** 오늘창업 서버의 기록 길 — 200 이 아니면 던진다(오류 글에 응답 내용을 싣지 않는다) */
export function remoteVaultLog(opts: { url: string; key: string; fetch?: typeof fetch; timeoutMs?: number }): VaultLogSink {
  const endpoint = `${opts.url.replace(/\/+$/, "")}/log`;
  return async (note) => {
    const res = await (opts.fetch ?? fetch)(endpoint, {
      method: "PUT", headers: { "x-agent-key": opts.key, "content-type": "application/json", accept: "application/json" },
      body: JSON.stringify({ entry: note }), redirect: "manual", signal: AbortSignal.timeout(opts.timeoutMs ?? 5000),
    });
    if (res.status !== 200) throw new Error("vault log rejected");
  };
}
