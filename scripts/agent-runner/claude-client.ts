import Anthropic from "@anthropic-ai/sdk";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { ClaudeCall } from "../../lib/agent/run/claude-brain";
import type { Ledger, LedgerStore } from "../../lib/agent/run/cost-meter";

/*
 * 진짜 Claude 를 부르는 자리(개발용 · 유료) — 공식 SDK(@anthropic-ai/sdk)만 쓴다. 운영에 배포되지 않는다.
 * 열쇠는 환경 변수 ANTHROPIC_API_KEY 에서만 읽는다(node --env-file=…). 이 파일은 열쇠 · 요청 · 응답 내용을 console · 디스크에 쓰지 않는다.
 */

/** 열쇠가 없으면 부르기 전에 멈춘다 */
export function requireApiKey(): void {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("ANTHROPIC_API_KEY 가 없어요. 열쇠가 든 파일을 --env-file 로 넘겨 주세요(예: node --env-file=<파일> --import tsx scripts/agent-runner/e2e.ts --brain=claude).");
}

/** 오류는 종류와 상태 번호만 남긴다 — 오류 글에는 요청 내용이 섞일 수 있다 */
function plain(error: unknown): Error & { status?: number } {
  const kind = error instanceof Anthropic.AuthenticationError ? "AuthenticationError" : error instanceof Anthropic.PermissionDeniedError ? "PermissionDeniedError"
    : error instanceof Anthropic.NotFoundError ? "NotFoundError" : error instanceof Anthropic.RateLimitError ? "RateLimitError" : error instanceof Anthropic.BadRequestError ? "BadRequestError"
    : error instanceof Anthropic.APIConnectionError ? "APIConnectionError" : error instanceof Anthropic.APIError ? "APIError" : "Error";
  const out: Error & { status?: number; detail?: string } = new Error(kind);
  out.name = kind;
  if (error instanceof Anthropic.APIError && typeof error.status === "number") out.status = error.status;
  // 400 은 요청 모양이 틀렸다는 뜻 — 고치려면 까닭이 필요하다. 개발자가 켰을 때만 서버가 준 까닭을 붙인다(화면 그림은 서버 답에 들어 있지 않다)
  if (process.env.CLAUDE_DEBUG_ERRORS === "1" && error instanceof Anthropic.BadRequestError) out.detail = String(error.message).slice(0, 400);
  return out;
}

export function claudeCall(): ClaudeCall {
  requireApiKey();
  // 실패한 요청은 과금되지 않는다. 다시 부르기는 SDK 기본(2번)
  const client = new Anthropic({ timeout: 120_000 });
  return async (params) => {
    try { return await client.messages.create(params); }
    catch (error) { const out = plain(error); if ("detail" in out) console.error(`  (400 까닭) ${(out as { detail?: string }).detail}`); throw out; }
  };
}

/** 장부 파일 — 여러 번의 프로세스 실행에 걸쳐 실행 횟수와 누적 달러를 합산한다. 저장소 밖 경로에 둔다 */
export function fileLedger(path: string): LedgerStore {
  return {
    read() {
      if (!existsSync(path)) return null;
      const parsed = JSON.parse(readFileSync(path, "utf8")) as Ledger;
      if (parsed.version !== 1 || !Array.isArray(parsed.runs) || typeof parsed.totalUsd !== "number") throw new Error("장부 파일을 읽지 못했어요 — 상한을 지킬 수 없어 멈춰요");
      return parsed;
    },
    write(ledger) {
      mkdirSync(dirname(path), { recursive: true });
      // 쓰다가 꺼져도 장부가 반쯤 남지 않게
      writeFileSync(`${path}.tmp`, JSON.stringify(ledger, null, 2));
      renameSync(`${path}.tmp`, path);
    },
  };
}
