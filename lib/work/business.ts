import { VAULT_LABEL, vaultText } from "../agent/fill";
import type { VaultKey } from "../agent/types";
import { autoVault } from "../agent/vault";
import type { Plan } from "../plan-builder/plan-store";
import type { Fact } from "./types";

/*
 * 서류에 넣을 사업 정보 — 실행형 에이전트가 쓰는 '내 사업 정보'(lib/agent/vault.ts autoVault)에서 그대로 가져온다.
 * 손님이 말한 값(plan)과 손님이 직접 고친 값(typed)만 쓴다. 서비스가 짐작한 값(guess — 과세 유형 · 개업일 등)은 서류에 넣지 않는다:
 * 세무사에게 가는 서류에 짐작이 사실처럼 적히면 안 된다. 없는 칸은 서류에서 '확인 필요'로 남는다.
 */
export function businessFacts(plan: Pick<Plan, "id" | "title" | "answers"> & Partial<Plan>, today: string): Fact[] {
  const auto = autoVault(plan, today);
  return (Object.keys(auto.vault) as VaultKey[])
    .filter((key) => auto.basis[key] === "plan" || auto.basis[key] === "typed")
    .map((key) => ({ label: VAULT_LABEL[key], value: vaultText(auto.vault, key) }))
    .filter((fact) => fact.value);
}
