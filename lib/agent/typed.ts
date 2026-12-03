import type { AgentVault, VaultKey } from "./types";
import { VAULT_INPUT } from "./vault";

/*
 * 손님이 준비 화면에서 직접 넣은 값 — 이 기기(localStorage)에 사업별로 둔다. 서버로 보내지 않는다.
 * 저장소에서 읽은 것은 믿지 않는다: 금고에 있는 칸만, 글만, 고르기 칸은 보기 가운데 하나만, 날짜는 YYYY-MM-DD 만 남긴다.
 * 개인 식별 정보 칸은 금고에 자리가 없어(agent-recipes 시험) 여기에도 들어올 수 없다.
 */
export const TYPED_MAX = 200;
export const typedKey = (planId: string) => `oneulstart.agent.vault.${planId}`;

export function cleanTypedValue(key: VaultKey, raw: unknown): string {
  if (typeof raw !== "string") return "";
  const value = raw.trim().slice(0, TYPED_MAX);
  const input = VAULT_INPUT[key];
  if (input.kind === "choice") return input.choices?.some((choice) => choice.value === value) ? value : "";
  if (input.kind === "date") return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value)) ? value : "";
  return value;
}

export function cleanTyped(raw: unknown): AgentVault {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out as AgentVault;
  for (const key of Object.keys(VAULT_INPUT) as VaultKey[]) {
    const value = cleanTypedValue(key, (raw as Record<string, unknown>)[key]);
    if (value) out[key] = value;
  }
  return out as AgentVault;
}

export function readTyped(planId: string): AgentVault {
  if (typeof window === "undefined") return {};
  try { return cleanTyped(JSON.parse(window.localStorage.getItem(typedKey(planId)) ?? "{}")); } catch { return {}; }
}

/** 한 칸을 저장한다(빈 글이면 그 칸을 지운다 — 대화에서 뽑은 값으로 돌아간다). 저장된 전체를 돌려준다. 저장소가 막혀 있으면 null */
export function writeTyped(planId: string, key: VaultKey, raw: string): AgentVault | null {
  if (typeof window === "undefined") return null;
  const next: Record<string, unknown> = { ...readTyped(planId) };
  const value = cleanTypedValue(key, raw);
  if (value) next[key] = value; else delete next[key];
  try { window.localStorage.setItem(typedKey(planId), JSON.stringify(next)); } catch { return null; }
  return next as AgentVault;
}
