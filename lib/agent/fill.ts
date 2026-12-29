import type { AgentRecipe, AgentVault, PreparedField, VaultKey } from "./types";
import type { VaultBasis } from "./vault";

export const VAULT_LABEL: Record<VaultKey, string> = {
  bizName: "상호", industry: "업종", items: "판매 상품", address: "사업장 주소", premises: "사업장", openDate: "개업일",
  taxType: "과세 유형", employees: "직원 수", mallName: "온라인 판매처 이름", mallUrl: "온라인 판매처 주소", brandName: "상표로 쓸 이름",
};
const PREMISES = { home: "집(자가 또는 거주지)", rent: "임차 사업장", own: "내 건물(자가)", none: "" } as const;

/** 내 사업 정보에 있는 값을 화면에 보일 글로 — 없는 값을 지어내지 않는다(빈 글) */
export function vaultText(vault: AgentVault, key: VaultKey): string {
  const raw = vault[key];
  if (raw === undefined || raw === null) return "";
  if (key === "premises") return PREMISES[raw as keyof typeof PREMISES] ?? "";
  return String(raw).trim();
}

/** 값의 출처와 해당 없는 칸 — autoVault · withTyped(lib/agent/vault.ts)가 만든다. 없으면 출처 표시 없이 값만 */
export type FillMeta = { basis?: VaultBasis; notApplicable?: VaultKey[] };

/**
 * 신청서 칸마다 넣을 값 — 내 사업 정보 값만 쓴다. 손님만 넣는 칸은 값을 만들지 않는다.
 * 값이 없는 칸: 사이트에서 직접 고르는 칸(atSite)은 site, 이 사업에 해당 없는 칸은 na, 그 밖은 missing.
 */
export function prepareFields(recipe: AgentRecipe, vault: AgentVault, meta: FillMeta = {}): PreparedField[] {
  return recipe.fields.map((field) => {
    if (field.customerOnly || !field.vaultKey) return { label: field.label, value: "", raw: "", state: "customer", ...(field.bySite ? { bySite: true } : {}), note: field.note, verified: field.verified };
    const key = field.vaultKey, value = vaultText(vault, key);
    const state = value ? "filled" : field.atSite ? "site" : meta.notApplicable?.includes(key) ? "na" : "missing";
    return { label: field.label, value, raw: value ? String(vault[key] ?? "") : "", state, ...(value && meta.basis?.[key] ? { basis: meta.basis[key] } : {}), ...(field.optional || field.atSite ? { optional: true } : {}), note: field.note, ...(field.before ? { before: field.before } : {}), verified: field.verified, vaultKey: key };
  });
}

/** 꼭 필요한 칸 — 손님만 넣는 칸 · 없어도 되는 칸(optional) · 사이트에서 직접 하는 칸(atSite)을 뺀 것 */
const required = (recipe: AgentRecipe) => recipe.fields.filter((field) => !field.customerOnly && field.vaultKey && !field.optional && !field.atSite);

/** 이 일을 하려면 더 있어야 하는 값 — 꼭 필요한 칸만 */
export function missingKeys(recipe: AgentRecipe, vault: AgentVault): VaultKey[] {
  return [...new Set(required(recipe).filter((field) => !vaultText(vault, field.vaultKey!)).map((field) => field.vaultKey!))];
}

/** 실행판 한 줄의 '입력 완료 n/m' — 꼭 필요한 칸 + 사이트에서 직접 고르는 칸(사업장 주소). 신청서에 있어야 하는 값이 비어 있으면 완료로 세지 않는다 */
export function recipeProgress(recipe: AgentRecipe, vault: AgentVault): { ready: number; total: number } {
  const own = recipe.fields.filter((field) => !field.customerOnly && field.vaultKey && !field.optional);
  return { ready: own.filter((field) => vaultText(vault, field.vaultKey!)).length, total: own.length };
}

/** 채팅 답에 보일 핵심 값 — 채워진 칸에서 상호 · 업종 · 개업일 순으로, 모자라면 다른 칸으로 세 줄까지 */
const KEY_ORDER: VaultKey[] = ["bizName", "industry", "openDate"];
export function keyFields(fields: PreparedField[], max = 3): PreparedField[] {
  const filled = fields.filter((field) => field.state === "filled" && field.vaultKey);
  const first = KEY_ORDER.map((key) => filled.find((field) => field.vaultKey === key)).filter((field): field is PreparedField => Boolean(field));
  return [...first, ...filled.filter((field) => !first.includes(field))].slice(0, max);
}

/** 화면에 보일 값 — 날짜(개업일)는 '2027년 1월 5일'로 읽기 쉽게. 복사 · 서버로 가는 값은 그대로(value) */
export function displayValue(field: Pick<PreparedField, "value" | "vaultKey">): string {
  const date = field.vaultKey === "openDate" ? field.value.match(/^(\d{4})-(\d{2})-(\d{2})$/) : null;
  return date ? `${date[1]}년 ${Number(date[2])}월 ${Number(date[3])}일` : field.value;
}
