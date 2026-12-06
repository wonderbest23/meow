import { connectionForSite } from "../agent/connections";
import { runnerConfig } from "../agent/remote/config";
import { ownerAlias } from "../agent/remote/token";
import { isSiteLogin } from "../agent/site-login-wipe";
import { serverAccess, vaultAccessEnabled, type AccessStore, type AccessVerdict } from "../agent/vault-access";
import { scopeHost } from "../agent/vault-login/scope";
import type { SealedRow, SealedStore } from "../agent/vault-sealed/store";
import type { RunnerIdentity } from "./runner";
import type { Playbook } from "./store";

/*
 * 금고 허락이 끝나면 그 로그인을 쓰는 예약을 멈춘다 — 5분 실행이 대화 차례(AI)를 부르기 전에 묻는 문(규칙 memory-schedule-stop-on-grant-expiry · 시험 scripts/schedule-vault-grant.test.ts).
 *   허락       서버 금고 허락(lib/agent/vault-access.ts serverAccess — 기간 지남 · 끔이면 open 이 아니다). 작업 서버 금고 API 가 쓰는 같은 판정
 *   쓰는 예약   절차에 연결(connections)이 적혀 있으면 그 연결의 사이트 로그인이 금고에 있을 때만. 적힌 것이 없으면(대화에서 만든 예약) 사이트 로그인이 하나라도 있으면 쓴다고 본다 — 멈추는 쪽이 안전
 *   사이트 로그인 = 로그인 · 2단계 키 · 로그인 상태(lib/agent/site-login-wipe.ts 한 곳). 본인확인 정보 · 주소 · 전화는 아니다
 *   스위치     AGENT_VAULT_ACCESS_ENABLED="1" + 작업 서버 열쇠가 있을 때만 문이 있다(꺼져 있으면 지금과 같다)
 *   못 읽음    허락 · 금고를 읽지 못하면 null — 멈추지 않는다(금고 줄은 작업 서버 금고 API 가 그대로 막는다)
 * 값은 열지 않는다 — 줄의 사이트 · 종류만 본다.
 */
export type SavedLogin = Pick<SealedRow, "site" | "kind">;

export function scheduleUsesLogin(playbook: Pick<Playbook, "body">, saved: readonly SavedLogin[]): boolean {
  const logins = saved.filter((row) => isSiteLogin(row.kind));
  if (!logins.length) return false;
  const declared = playbook.body.connections.filter((item) => typeof item === "string" && item.trim());
  if (!declared.length) return true;
  return logins.some((row) => declared.some((item) => item === connectionForSite(row.site)?.id || scopeHost(item) === row.site));
}

export type VaultGateDeps = {
  env: Record<string, string | undefined>;
  access: Pick<AccessStore, "read"> | null;
  vault: Pick<SealedStore, "list"> | null;
  now: () => number;
};
export type VaultGate = (playbook: Playbook, identity: RunnerIdentity) => Promise<AccessVerdict | null>;

/** 5분 실행 준비물의 문 — 스위치 · 열쇠가 없으면 undefined(문 없음). 쓰지 않는 예약은 "open" */
export function scheduleVaultGate(deps: VaultGateDeps): VaultGate | undefined {
  const config = runnerConfig(deps.env);
  if (!vaultAccessEnabled(deps.env) || !config) return undefined;
  return async (playbook, identity) => {
    if (!deps.access || !deps.vault) return null;
    try {
      const verdict = serverAccess(await deps.access.read(identity.userId), deps.now());
      if (verdict === "open") return "open";
      const owner = await ownerAlias(config.key, identity.userId);
      return scheduleUsesLogin(playbook, await deps.vault.list(owner)) ? verdict : "open";
    } catch { return null; }
  };
}
