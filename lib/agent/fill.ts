import type { AgentRecipe, AgentVault, PreparedField, VaultKey } from "./types";

export const VAULT_LABEL: Record<VaultKey, string> = {
  bizName: "상호", industry: "업종", items: "파는 것", address: "사업장 주소", premises: "사업장", openDate: "개업일",
  taxType: "과세 유형", employees: "직원 수", mallName: "온라인 판매처 이름", mallUrl: "온라인 판매처 주소", brandName: "상표로 쓸 이름",
};
const PREMISES = { home: "집(자가 또는 거주지)", rent: "빌린 곳(임차)", own: "내 건물(자가)", none: "" } as const;

/** 금고에 있는 값을 화면에 보일 글로 — 없는 값을 지어내지 않는다(빈 글) */
export function vaultText(vault: AgentVault, key: VaultKey): string {
  const raw = vault[key];
  if (raw === undefined || raw === null) return "";
  if (key === "premises") return PREMISES[raw as keyof typeof PREMISES] ?? "";
  return String(raw).trim();
}

/** 신청서 칸마다 넣을 값 — 금고 값만 쓴다. 손님만 넣는 칸은 값을 만들지 않는다 */
export function prepareFields(recipe: AgentRecipe, vault: AgentVault): PreparedField[] {
  return recipe.fields.map((field) => {
    if (field.customerOnly) return { label: field.label, value: "", state: "customer", note: field.note, verified: field.verified };
    const value = field.vaultKey ? vaultText(vault, field.vaultKey) : "";
    return { label: field.label, value, state: value ? "filled" : "missing", note: field.note, verified: field.verified, vaultKey: field.vaultKey };
  });
}

/** 이 일을 하려면 더 물어야 하는 금고 값 */
export function missingKeys(recipe: AgentRecipe, vault: AgentVault): VaultKey[] {
  const keys = recipe.fields.filter((field) => !field.customerOnly && field.vaultKey && !vaultText(vault, field.vaultKey)).map((field) => field.vaultKey!);
  return [...new Set(keys)];
}

/** 실행판 한 줄의 상태 — 내 차례인지 */
export function recipeProgress(recipe: AgentRecipe, vault: AgentVault): { ready: number; total: number } {
  const own = prepareFields(recipe, vault).filter((field) => field.state !== "customer");
  return { ready: own.filter((field) => field.state === "filled").length, total: own.length };
}
