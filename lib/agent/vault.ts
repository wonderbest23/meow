import { readCoach } from "../plan-builder/coach";
import { documentIndustryLabel, readLaunch } from "../plan-builder/business-launch";
import type { Plan } from "../plan-builder/plan-store";
import type { AgentVault, VaultKey } from "./types";

/*
 * 손님 정보 금고 — 대화와 계획서가 이미 모아 둔 값에서 뽑는다(다시 묻지 않는다).
 * 대화에 없는 값(사업장 주소 · 개업일 · 과세 유형 · 직원 수)은 지어내지 않고 비워 둔다 — 손님이 실행 화면에서 한 번 넣으면 그 뒤로 다시 쓴다.
 */
export function vaultFromPlan(plan: Pick<Plan, "id" | "title" | "answers"> & Partial<Plan>): AgentVault {
  const coach = readCoach(plan.answers);
  const field = (key: string) => coach?.fields.find((item) => item.key === key)?.value?.trim() ?? "";
  const launch = readLaunch(plan as Plan);
  const bizName = (coach?.business.name || plan.title || "").trim();
  const vault: AgentVault = {};
  if (bizName) { vault.bizName = bizName; vault.brandName = bizName; }
  const industry = documentIndustryLabel(plan).trim();
  if (industry) vault.industry = industry;
  const items = field("offer");
  if (items) vault.items = items;
  // 일할 곳: 집 · 온라인(remote) → 집, 공유 사무실 · 가게 → 빌린 곳. 모르면 비운다
  if (launch.workplace === "remote") vault.premises = "home";
  else if (launch.workplace === "shared" || launch.workplace === "shop") vault.premises = "rent";
  return vault;
}

/** 손님이 실행 화면에서 직접 넣은 값이 대화에서 뽑은 값보다 먼저다. 빈 글은 덮지 않는다 */
export function mergeVault(base: AgentVault, typed: AgentVault): AgentVault {
  const out: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(typed)) if (typeof value === "string" && value.trim()) out[key] = value.trim();
  return out as AgentVault;
}

/** 손님이 직접 넣는 칸의 모양 — 화면이 이 표대로 입력칸을 그린다 */
export const VAULT_INPUT: Record<VaultKey, { kind: "text" | "date" | "choice"; placeholder?: string; choices?: Array<{ value: string; label: string }> }> = {
  bizName: { kind: "text", placeholder: "예: 달빛 반찬" },
  industry: { kind: "text", placeholder: "예: 반찬 제조 · 온라인 판매" },
  items: { kind: "text", placeholder: "예: 수제 반찬 세트" },
  address: { kind: "text", placeholder: "예: 서울 마포구 ○○로 12, 3층" },
  premises: { kind: "choice", choices: [{ value: "home", label: "집에서 시작" }, { value: "rent", label: "빌린 곳" }, { value: "own", label: "내 건물" }] },
  openDate: { kind: "date" },
  taxType: { kind: "choice", choices: [{ value: "간이과세", label: "간이과세" }, { value: "일반과세", label: "일반과세" }, { value: "면세", label: "면세" }] },
  employees: { kind: "text", placeholder: "예: 0명(혼자)" },
  mallName: { kind: "text", placeholder: "예: 달빛 반찬 스마트스토어" },
  mallUrl: { kind: "text", placeholder: "예: https://smartstore.naver.com/..." },
  brandName: { kind: "text", placeholder: "예: 달빛 반찬" },
};
