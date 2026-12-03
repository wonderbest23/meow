import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { workspacePath, type FileWorkspace } from "../../lib/agent/run/vault-zones";

/*
 * 파일 작업 공간(보안 영역 ③) — 작업 하나의 임시 폴더와 손님별 브라우저 프로필. 저장소 밖 임시 폴더에 만들고 작업이 끝나면 통째로 지운다.
 * 로그인 상태를 남기고 싶으면 프로필을 남기는 것이 아니라, 손님 동의를 받아 금고(보안 영역 ②)에 넣는다.
 */
export const WORKSPACE_ROOT = process.env.AGENT_RUNNER_TMP || `${tmpdir()}/oneulstart-agent-runner`;

export async function createWorkspace(customerId: string, runId: string, root = WORKSPACE_ROOT): Promise<FileWorkspace> {
  const base = workspacePath(root, customerId, runId);
  const dir = workspacePath(root, customerId, runId, "files");
  const profileDir = workspacePath(root, customerId, runId, "profile");
  await mkdir(dir, { recursive: true }); await mkdir(profileDir, { recursive: true });
  return { dir, profileDir, dispose: () => rm(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }) };
}
