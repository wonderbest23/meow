"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { connectionGuide, findConnection } from "../lib/agent/connections";
import type { ConnectionRow } from "../lib/agent/connections-service";
import { remoteLive, type LiveTicket } from "../lib/agent/remote/live";
import { AgentRunCard } from "./agent-run-card";
import { AppButton } from "./app-button";
import styles from "./agent-remote.module.css";

/*
 * 앱 · 서비스 연결 — 연결 화면(/plan/agent/connections)과 채팅의 연결 부탁 답이 같이 쓴다.
 * [연결]을 누르면 서버 가상 브라우저가 그 서비스의 로그인 화면을 열고, 화면 전체 팝업(components/agent-run-card.tsx)에서 손님이 직접 로그인한다.
 * 로그인이 확인되면 로그인 상태만 봉인된 금고에 두고 끝난다 — 아이디 · 비밀번호는 오늘창업에 오지 않는다.
 * 이 파일이 부르는 서버는 /api/agent/* 뿐이다. 열쇠 · 작업 서버 주소 · 암호문은 손님 기기에 오지 않는다(규칙 시험 scripts/agent-api.test.ts).
 */
export type ConnectionList = { canConnect: boolean; items: ConnectionRow[] };
type Attached = { connectionId: string; name: string; runId: string; ticket: LiveTicket | null };
const START_FAILED = "지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요.";

/** 서비스 목록 + 내 연결 상태 — 받기 전에는 null. reload 로 다시 읽는다(연결 뒤) */
export function useConnections() {
  const [list, setList] = useState<ConnectionList | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useCallback(async () => {
    try {
      const res = await fetch("/api/agent/connections", { cache: "no-store" });
      const body = res.ok ? await res.json() as ConnectionList : null;
      if (body && Array.isArray(body.items)) { setList(body); setFailed(false); } else setFailed(true);
    } catch { setFailed(true); }
  }, []);
  useEffect(() => { void reload(); }, [reload]);
  /** 연결 끊기 — 그 서비스의 로그인 상태를 실제로 지운다. 끊었으면 true(목록도 다시 읽는다) */
  const disconnect = useCallback(async (connectionId: string) => {
    try {
      const res = await fetch(`/api/agent/connections/${encodeURIComponent(connectionId)}`, { method: "DELETE" });
      await reload();
      return res.ok;
    } catch { return false; }
  }, [reload]);
  return { list, failed, reload, disconnect };
}

function viewport() {
  return { width: Math.round(Math.min(Math.max(window.innerWidth - 32, 320), 480)), height: Math.round(Math.min(Math.max(window.innerHeight - 300, 480), 900)) };
}

/**
 * 연결하기 작업 하나 — start 로 시작하면 팝업이 뜨고, 닫아도 작은 카드(card)가 그 서비스 자리에 남는다. 끝나면 onEnded(목록을 다시 읽는다).
 * onClosed: 손님이 팝업을 닫은 뒤(닫기 · 뒤로 가기 · 로그인이 끝나 닫힘) — 대화 카드에서 연 화면은 여기서 그 대화로 돌아간다(lib/connect/talk-return.ts)
 */
export function useConnectRun(onEnded: (why: "done" | "failed" | "stopped" | "gone" | "dismissed") => void, options: { onClosed?: () => void } = {}) {
  const [attached, setAttached] = useState<Attached | null>(null);
  const [starting, setStarting] = useState<string | null>(null);
  const [error, setError] = useState<{ connectionId: string; message: string } | null>(null);

  const start = useCallback(async (target: { connectionId: string; name: string }) => {
    if (starting || attached) return;
    setStarting(target.connectionId); setError(null);
    try {
      const res = await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind: "connect", connectionId: target.connectionId, viewport: viewport() }) });
      const body = await res.json().catch(() => null) as { runId?: string; live?: LiveTicket; error?: { message?: string } } | null;
      if (res.ok && body?.runId && body.live) setAttached({ ...target, runId: body.runId, ticket: body.live });
      else setError({ connectionId: target.connectionId, message: body?.error?.message || START_FAILED });
    } catch { setError({ connectionId: target.connectionId, message: START_FAILED }); } finally { setStarting(null); }
  }, [starting, attached]);

  const runId = attached?.runId ?? null, ticket = attached?.ticket ?? null;
  /*
   * 화면을 떠나면 끝나지 않은 로그인 일을 거둔다 — 이 일은 손님이 로그인해 주기만 기다리므로, 화면 없이 살아남으면 그 손님의 다음 일을 막는다
   * (2026-12-07 운영: 대화 카드 → 로그인 화면 [닫기] 뒤 그 일이 '직접 하실 차례'로 남아 새 부탁이 그 뒤에 묶였다 — 규칙 시험 scripts/rule-queued-ask-visible.test.ts ⑥).
   * 떠남 = 이 부품이 사라짐(다른 화면으로 감) · 페이지가 닫힘(pagehide). 앱을 잠깐 내려 두는 것(문자 인증번호 확인 등)은 떠남이 아니다. 끝난 일은 건드리지 않는다
   */
  const ended = useRef(false);
  useEffect(() => {
    if (!runId) return;
    ended.current = false;
    const reap = () => { if (ended.current) return; ended.current = true; void fetch(`/api/agent/runs/${encodeURIComponent(runId)}/stop`, { method: "POST", keepalive: true }).catch(() => undefined); };
    window.addEventListener("pagehide", reap);
    return () => { window.removeEventListener("pagehide", reap); reap(); };
  }, [runId]);
  const connect = useMemo(() => (runId ? remoteLive(runId, ticket) : null), [runId, ticket]);
  const connection = attached ? findConnection(attached.connectionId) : undefined;
  const card = attached && connect
    ? <AgentRunCard key={attached.runId} connect={connect} title={`${attached.name} 연결`} defaultOpen
        recipe={{ site: { name: attached.name, url: "" }, guide: connection ? { login: connectionGuide(connection) } : undefined }}
        onStatus={(status) => { if (status === "done" || status === "failed" || status === "stopped") { ended.current = true; onEnded(status); } }}
        onGone={() => { ended.current = true; setAttached(null); onEnded("gone"); }} onDismiss={() => { setAttached(null); onEnded("dismissed"); }} {...(options.onClosed ? { onClosed: options.onClosed } : {})} />
    : null;
  return { start, starting, error, activeId: attached?.connectionId ?? null, card };
}

/** 채팅 답 아래 자리 — 연결을 시작할 수 있는 계정이면 [연결하기] 하나(누르면 팝업), 이미 연결돼 있으면 그 한 줄, 아니면 넘겨받은 것(연결 화면으로 가는 단추) */
export function AgentConnectSlot({ target, children }: { target: { connectionId: string; name: string } | null; children: ReactNode }) {
  const { list, reload } = useConnections();
  const run = useConnectRun(() => void reload());
  const row = target ? list?.items.find((item) => item.id === target.connectionId) : undefined;
  if (!target || !list?.canConnect || !row) return <>{children}</>;
  if (run.card) return <div className={styles.slot} data-agent-connect="run">{run.card}</div>;
  if (row.connected) return <div className={styles.slot} data-agent-connect="connected"><p className={styles.connected}>{target.name}, 연결돼 있어요.</p>{children}</div>;
  return <div className={styles.slot} data-agent-connect="start">
    <AppButton variant="primary" size="small" loading={run.starting === target.connectionId} onClick={() => void run.start(target)}>연결하기</AppButton>
    {run.error && <p className={styles.error} role="alert">{run.error.message}</p>}
  </div>;
}
