import type { AgentVault } from "../types";
import type { SealedAccess, SealedRefView } from "./types";

/*
 * 보안 영역 셋 — 서로 섞이지 않는다. 경계를 타입으로 못 박는다.
 *
 * ① 대화 · 기억 (AgentVault — lib/agent/types.ts)
 *    상호 · 업종 · 주소 같은 사업 정보. 두뇌가 읽고, 신청서 칸에 넣고, 기록에 칸 이름이 남는다.
 *    주민등록번호 · 연락처 같은 개인 식별 정보는 여기에 넣지 않는다(scripts/agent-recipes.test.ts).
 *
 * ② 봉인된 금고 (SealedAccess — 구현 lib/agent/vault-sealed)
 *    사이트 로그인(아이디 · 비밀번호)과 로그인 상태(쿠키 묶음). 카드 번호 원문은 받지 않는다(자리가 없다).
 *    두뇌 · 기록 · 로그 · 손님 화면에 가는 상태(RunState)는 겉모습(SealedRefView: 이름 · 사이트 · 종류)만 본다.
 *    값은 use(ref, part, sink) 의 sink 안에서만 평문이고, sink 는 드라이버에 넣는 일만 한다. use 는 값을 돌려주지 않는다.
 *    손님이 '다음부터 자동으로 로그인'에 동의했을 때만 넣고, 손님이 지우면 암호문 행을 실제로 지운다.
 *
 * ③ 파일 작업 공간 (FileWorkspace)
 *    작업 하나가 쓰는 임시 폴더(내려받은 접수증 등)와 손님별 브라우저 프로필. 작업이 끝나면 지운다.
 *    다른 손님 · 다른 작업의 폴더로 나갈 수 없다(workspacePath 가 막는다).
 */

/** ① 두뇌가 볼 수 있는 것 전부 — 사업 정보와 금고 항목의 겉모습. 금고 값은 이 타입에 자리가 없다 */
export type BrainVaultView = { business: AgentVault; sealed: readonly SealedRefView[] };

/** ② 금고 창구 — types.ts 의 SealedAccess 와 같다(엔진이 아는 금고는 이것뿐) */
export type SealedZone = SealedAccess;

/** ③ 파일 작업 공간 — 만들고 지우는 것은 서버 쪽 구현(scripts/agent-runner/workspace.ts) */
export interface FileWorkspace {
  /** 이 작업만 쓰는 폴더 */
  readonly dir: string;
  /** 손님별로 분리된 브라우저 프로필 폴더 */
  readonly profileDir: string;
  /** 작업이 끝나면 통째로 지운다 */
  dispose(): Promise<void>;
}

const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** 작업 공간 안의 경로 — 손님 · 작업 이름에 경로 글자가 섞이거나 폴더 밖으로 나가면 던진다 */
export function workspacePath(root: string, customerId: string, runId: string, name = ""): string {
  if (!SAFE_ID.test(customerId) || !SAFE_ID.test(runId)) throw new Error("작업 공간 이름이 올바르지 않아요");
  const parts = name.split(/[\\/]+/).filter(Boolean);
  if (parts.some((part) => part === ".." || part === "." || part.includes("\0"))) throw new Error("작업 공간 밖으로 나갈 수 없어요");
  return [root.replace(/\/+$/, ""), customerId, runId, ...parts].join("/");
}
