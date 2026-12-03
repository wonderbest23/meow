"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { remoteLive, type LiveTicket } from "../lib/agent/remote/live";
import { clearSavedRun, readSavedRun, writeSavedRun, type SavedAgentTurn } from "../lib/agent/remote/storage";
import { readTyped } from "../lib/agent/typed";
import { AgentRunCard } from "./agent-run-card";
import { AppButton } from "./app-button";
import styles from "./agent-remote.module.css";

/*
 * [서버에서 진행하기] — 채팅의 실행 부탁 답과 준비 화면(/plan/agent/[id])이 같이 쓴다.
 * 보이는 조건: 서버가 '켜져 있고 운영자 계정'이라고 답했을 때만(/api/agent/status). 아니면 아무것도 바꾸지 않는다(지금의 안내 그대로).
 * 한 상태에 한 줄 + 단추 하나: 시작 전 [서버에서 진행하기] → 누르면 그 자리에 작업 카드(진행 중 → 확인 필요 → 끝).
 * 진행 중인 작업 번호는 이 기기에 사업별로 적어 둔다 — 화면을 새로 열어도 같은 작업에 다시 붙고, 끝났거나 찾지 못하면 지운다.
 * 이 파일이 부르는 서버는 /api/agent/* 뿐이다. 작업 서버 열쇠는 손님 기기에 오지 않는다(규칙 시험 scripts/agent-api.test.ts).
 */
let statusOnce: Promise<boolean> | null = null;
const askStatus = () => (statusOnce ??= fetch("/api/agent/status", { cache: "no-store" }).then((res) => (res.ok ? res.json() : { remote: false })).then((body: { remote?: unknown }) => body.remote === true).catch(() => false));

/** 서버에서 진행할 수 있는 계정인가 — 답을 받기 전과 받지 못했을 때는 false(지금 화면 그대로) */
export function useAgentRemoteAvailable(wanted: boolean): boolean {
  const [available, setAvailable] = useState(false);
  useEffect(() => { let alive = true; if (wanted) void askStatus().then((value) => { if (alive) setAvailable(value); }); return () => { alive = false; }; }, [wanted]);
  return wanted && available;
}

type Target = { planId: string; recipeId: string; title: string } | null;
type Attached = { runId: string; ticket: LiveTicket | null };

function viewport() {
  const width = Math.round(Math.min(Math.max(window.innerWidth - 66, 320), 480));
  return { width, height: Math.round(width * 1.55) };
}

/**
 * 한 사업 · 한 가지 일의 서버 작업. target 이 null 이면(열리지 않은 일 · 사업을 아직 모름) 아무것도 하지 않는다.
 * origin 은 채팅에서 시작했을 때 그 말 — 화면을 새로 열면 그 말과 카드를 같은 자리에 되살린다.
 */
export function useAgentRemoteRun(target: Target, origin?: SavedAgentTurn) {
  const planId = target?.planId ?? null, recipeId = target?.recipeId ?? null, originAt = origin?.at ?? null;
  const available = useAgentRemoteAvailable(Boolean(target));
  const [attached, setAttached] = useState<Attached | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [closed, setClosed] = useState(false);

  // 화면을 새로 열었을 때 — 이 사업 · 이 일의 진행 중인 작업이 적혀 있으면 다시 붙는다(채팅에서는 그 작업을 시작한 말에만)
  useEffect(() => {
    if (!planId || !recipeId) return;
    const saved = readSavedRun(planId);
    if (saved && saved.recipeId === recipeId && (originAt === null || !saved.turn || saved.turn.at === originAt)) setAttached((current) => current ?? { runId: saved.runId, ticket: null });
  }, [planId, recipeId, originAt]);

  const start = useCallback(async () => {
    if (!planId || !recipeId || starting) return;
    const saved = readSavedRun(planId);
    if (saved && saved.recipeId === recipeId) { setAttached({ runId: saved.runId, ticket: null }); return; }
    setStarting(true); setError("");
    try {
      const res = await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId, recipeId, typed: readTyped(planId), viewport: viewport() }) });
      const body = await res.json().catch(() => null) as { runId?: string; live?: LiveTicket; error?: { message?: string } } | null;
      if (res.ok && body?.runId && body.live) {
        writeSavedRun(planId, { runId: body.runId, recipeId, at: Date.now(), ...(origin ? { turn: origin } : {}) });
        setAttached({ runId: body.runId, ticket: body.live });
      } else if (res.status === 401 || res.status === 403 || res.status === 503) setClosed(true); // 문이 닫혀 있다 — 지금의 안내로 돌아간다
      else setError(body?.error?.message || "지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요.");
    } catch { setError("지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요."); } finally { setStarting(false); }
  }, [planId, recipeId, starting, origin]);

  const runId = attached?.runId ?? null, ticket = attached?.ticket ?? null;
  const connect = useMemo(() => (runId ? remoteLive(runId, ticket) : null), [runId, ticket]);
  const enabled = available && !closed;
  const card = enabled && connect && runId && planId && target
    ? <AgentRunCard key={runId} connect={connect} title={target.title}
        onStatus={(status) => { if (status === "done" || status === "failed" || status === "stopped") clearSavedRun(planId, runId); }}
        onGone={() => { clearSavedRun(planId, runId); setAttached(null); }} />
    : null;
  return { enabled, card, canStart: enabled && !card, starting, error, start };
}

/** 채팅 답 아래 자리 — 서버에서 진행할 수 있으면 단추 하나(누르면 카드), 아니면 넘겨받은 것(지금의 '넣을 내용 보기')을 그대로 */
export function AgentRemoteSlot({ target, origin, children }: { target: Target; origin?: SavedAgentTurn; children: ReactNode }) {
  const run = useAgentRemoteRun(target, origin);
  if (!run.enabled) return <>{children}</>;
  if (run.card) return <div className={styles.slot} data-agent-remote="run">{run.card}</div>;
  return <div className={styles.slot} data-agent-remote="start">
    <AppButton variant="primary" size="small" loading={run.starting} onClick={() => void run.start()}>서버에서 진행하기</AppButton>
    {run.error && <p className={styles.error} role="alert">{run.error}</p>}
  </div>;
}
