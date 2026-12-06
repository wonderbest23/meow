import { runnerConfig } from "../agent/remote/config";
import { accountTarget } from "../agent/remote/notices";
import { agentDeps } from "../agent/remote/server";
import { agentVaultAllowed } from "../agent/remote/service";
import { ownerAlias } from "../agent/remote/token";
import { mcpConnectEnabled } from "../connect/config";
import { connectDeps } from "../connect/server";
import { noticeHandleSecret, openNoticeHandle } from "../notify-work/handle";
import type { Wait } from "./machine";

/*
 * 기다림이 빌려 쓰는 기존 문 둘 — 이 파일에만 둔다(기다림 문 자체는 로그인한 모든 계정 · 운영자를 가르지 않는다: scripts/wait-wake-off.test.ts).
 *   금고        로그인 화면 확인(session-probe.ts)은 맡긴 일의 금고와 같은 문 — agentVaultAllowed(이메일) — lib/agent/remote/service.ts 의 canSave 와 같은 한 함수(운영자 범위).
 *               통과하면 작업 서버 가명(ownerAlias — 작업 서버 열쇠로 섞은 32글자)만 넘긴다. 금고의 허락 기간 · 끄기는 작업 서버가 금고 API 에서 꺼낼 때 그대로 걸린다
 *   메일 연결   연결된 메일 확인(mail-probe.ts)은 연결 화면의 문 그대로 — MCP_CONNECT_ENABLED + 운영자(lib/connect/service.ts connectGate)
 * 손님 없이 도는 5분 실행에서는 만들 때 봉인해 둔 표(route)를 열어 계정을 다시 찾는다. 못 찾으면 닫힌 문(막힘).
 */
async function emailOf(wait: Pick<Wait, "route" | "ownerHash">): Promise<{ userId: string; email: string | null } | null> {
  if (!wait.route) return null;
  const userId = await openNoticeHandle(noticeHandleSecret(process.env), wait.route, wait.ownerHash).catch(() => null);
  if (!userId) return null;
  return { userId, email: (await accountTarget(userId).catch(() => ({ email: null }))).email ?? null };
}

/** 로그인 화면 확인 — 금고를 쓸 수 있는 계정이면 작업 서버 가명, 아니면 null */
export async function vaultOwnerFor(wait: Pick<Wait, "route" | "ownerHash">): Promise<string | null> {
  const config = runnerConfig(process.env);
  const who = config ? await emailOf(wait) : null;
  if (!config || !who || !agentVaultAllowed(who.email, agentDeps)) return null;
  return ownerAlias(config.key, who.userId);
}

/** 연결된 메일 — 연결 화면의 문(계정 이메일을 이미 알 때 · 만들 때) */
export const mailAllowedForEmail = (email: string | null): boolean => mcpConnectEnabled() && connectDeps.isOperator(email);
/** 연결된 메일 — 5분 실행(봉인을 열어 계정을 다시 찾는다) */
export async function mailAllowedFor(wait: Pick<Wait, "route" | "ownerHash">): Promise<boolean> {
  if (!mcpConnectEnabled()) return false;
  const who = await emailOf(wait);
  return Boolean(who) && connectDeps.isOperator(who!.email);
}
