"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { activePlan, hydrateFromServer, isSamplePlan, loadState, type Plan, type PlanState } from "../../../lib/plan-builder/plan-store";
import { readTyped, writeTyped } from "../../../lib/agent/typed";
import type { AgentVault, VaultKey } from "../../../lib/agent/types";
import { autoVault, koreaToday, withTyped, type AutoVault } from "../../../lib/agent/vault";

/*
 * 실행판 · 준비 화면 · 채팅 답이 같이 쓰는 사업과 '내 사업 정보'.
 * 사업: 주소의 planId(또는 넘겨받은 번호), 없으면 지금 고른 내 사업(예시는 고르지 않는다). 이 기기 저장본을 먼저 보이고 서버 것으로 한 번 맞춘다.
 * 내 사업 정보: 계획서 · 대화에서 알아서 채운 값(짐작 포함 — lib/agent/vault.ts) 위에 손님이 이 화면에서 고친 값(이 기기에만 저장)을 얹는다.
 */
function pick(state: PlanState, id: string | null): Plan | null {
  if (id) return state.plans.find((plan) => plan.id === id) ?? null;
  const active = activePlan(state);
  return active && !isSamplePlan(active.id) ? active : null;
}
const EMPTY: AutoVault = { vault: {}, basis: {}, notApplicable: [] };

/** readOnly: 서버 것을 읽기만 한다(이 기기 저장본을 올리지 않는다) — 채팅 답처럼 다른 화면에 얹혀 쓸 때 */
export function useAgentPlan(planId?: string, options: { readOnly?: boolean } = {}) {
  const readOnly = options.readOnly === true;
  const [plan, setPlan] = useState<Plan | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [typed, setTyped] = useState<AgentVault>({});
  const [saveFailed, setSaveFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const id = planId ?? new URLSearchParams(window.location.search).get("planId");
    const local = pick(loadState(), id);
    if (local) { setPlan(local); setTyped(readTyped(local.id)); setLoaded(true); }
    hydrateFromServer(!readOnly).catch(() => loadState()).then((state) => {
      if (!alive) return;
      const found = pick(state, id);
      setPlan(found); if (found) setTyped(readTyped(found.id)); setLoaded(true);
    });
    return () => { alive = false; };
  }, [planId, readOnly]);
  const filled = useMemo(() => (plan ? withTyped(autoVault(plan, koreaToday()), typed) : EMPTY), [plan, typed]);
  const save = useCallback((key: VaultKey, value: string) => {
    if (!plan) return;
    const next = writeTyped(plan.id, key, value);
    setSaveFailed(!next);
    // 저장소가 막혀 있어도(사파리 비공개 창 등) 이번 화면에서는 넣은 값을 쓴다
    setTyped(next ?? ((current) => { const copy: Record<string, unknown> = { ...current }; if (value.trim()) copy[key] = value.trim(); else delete copy[key]; return copy as AgentVault; }));
  }, [plan]);
  return { plan, loaded, vault: filled.vault, meta: filled, save, saveFailed };
}
