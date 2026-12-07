"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { deviceBrowserPlugin } from "../lib/agent/device/bridge";
import { findRecipe } from "../lib/agent/recipes";
import { remoteLive, type LiveTicket } from "../lib/agent/remote/live";
import { clearSavedRun, readSavedRun, writeSavedRun, type SavedAgentTurn } from "../lib/agent/remote/storage";
import type { RunState } from "../lib/agent/run/types";
import { readTyped } from "../lib/agent/typed";
import { AgentRunCard, type AgentApproved, type AgentKept, type AgentRunLayout, type AgentRunLine } from "./agent-run-card";
import { AppButton } from "./app-button";
import { cleanEstablishment, QUEUE_LINE, waitUntilReady } from "../lib/agent/remote/session-ready";
import styles from "./agent-remote.module.css";

/*
 * 서버에서 진행 — 채팅의 실행 부탁 답([시작하기])과 준비 화면(/plan/agent/[id]의 [서버에서 진행하기])이 같이 쓴다.
 * 보이는 조건: 서버가 '켜져 있고 운영자 계정'이라고 답했을 때만(/api/agent/status 의 remote). 아니면 아무것도 바꾸지 않는다(지금의 안내 그대로).
 *   단추가 왜 안 보이는지는 같은 응답의 why(off · login · not_operator)로 알 수 있다 — 화면은 remote 만 쓴다.
 * 한 상태에 한 줄 + 단추 하나: 시작 전 단추 → 누르면 화면 전체 팝업이 뜨고, 그 자리에는 작은 작업 카드가 남는다(components/agent-run-card.tsx).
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
/** opened: 손님이 방금 시작을 눌렀다 — 팝업을 바로 연다. 화면을 새로 열어 다시 붙은 작업은 작은 카드로만 */
type Attached = { runId: string; ticket: LiveTicket | null; opened: boolean };

/** 서버 브라우저 화면 크기 — 팝업 가운데 자리(양옆 16px, 위아래로 이름 · 안내 · 단추 약 300px)에 맞춘다. 범위는 서버가 다시 자른다 */
function viewport(layout: AgentRunLayout = "popup") {
  // 채팅 안 펼침: 카드 안 창의 폭(대화 여백 20px + 카드 여백 12px + 테두리, 양쪽)에 맞춘다 — 폭 맞춤이 1배에 가깝게. 세로는 창보다 길어도 된다(밀어 본다)
  if (layout === "inline") return { width: Math.round(Math.min(Math.max(Math.min(window.innerWidth, 688) - 66, 320), 480)), height: Math.round(Math.min(Math.max(window.innerHeight * 0.62, 480), 900)) };
  return { width: Math.round(Math.min(Math.max(window.innerWidth - 32, 320), 480)), height: Math.round(Math.min(Math.max(window.innerHeight - 300, 480), 900)) };
}

/**
 * 한 사업 · 한 가지 일의 서버 작업. target 이 null 이면(열리지 않은 일 · 사업을 아직 모름) 아무것도 하지 않는다.
 * origin 은 채팅에서 시작했을 때 그 말 — 화면을 새로 열면 그 말과 카드를 같은 자리에 되살린다.
 */
/** layout: 진행 화면을 어디에 그릴지 — popup(기본, 화면 전체 팝업) · inline(자율 채팅: 대화 안에서 펼쳐진다). onEnd: 작업이 끝났을 때(완료 · 멈춤) 그 상태 */
export function useAgentRemoteRun(target: Target, origin?: SavedAgentTurn, layout: AgentRunLayout = "popup", onEnd?: (state: RunState) => void) {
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
    if (saved && saved.recipeId === recipeId && (originAt === null || !saved.turn || saved.turn.at === originAt)) setAttached((current) => current ?? { runId: saved.runId, ticket: null, opened: false });
  }, [planId, recipeId, originAt]);

  const start = useCallback(async () => {
    if (!planId || !recipeId || starting) return;
    const saved = readSavedRun(planId);
    if (saved && saved.recipeId === recipeId) { setAttached({ runId: saved.runId, ticket: null, opened: true }); return; }
    setStarting(true); setError("");
    try {
      const res = await fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ planId, recipeId, typed: readTyped(planId), viewport: viewport(layout) }) });
      const body = await res.json().catch(() => null) as { runId?: string; live?: LiveTicket; error?: { message?: string } } | null;
      if (res.ok && body?.runId && body.live) {
        writeSavedRun(planId, { runId: body.runId, recipeId, at: Date.now(), ...(origin ? { turn: origin } : {}) });
        setAttached({ runId: body.runId, ticket: body.live, opened: true });
      } else if (res.status === 401 || res.status === 403 || res.status === 503) setClosed(true); // 문이 닫혀 있다 — 지금의 안내로 돌아간다
      else setError(body?.error?.message || "지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요.");
    } catch { setError("지금은 시작하지 못했어요. 잠시 후 다시 눌러 주세요."); } finally { setStarting(false); }
  }, [planId, recipeId, starting, origin, layout]);

  const runId = attached?.runId ?? null, ticket = attached?.ticket ?? null;
  // 기기 안 브라우저를 돌릴 수 있는 앱이면 붙을 때 알린다(device=1 — 기기 작업일 때만 작업 서버가 걸음을 보낸다)
  const connect = useMemo(() => (runId ? remoteLive(runId, ticket, { device: deviceBrowserPlugin() !== null }) : null), [runId, ticket]);
  const enabled = available && !closed;
  const card = enabled && connect && runId && planId && target
    ? <AgentRunCard key={runId} connect={connect} title={target.title} recipe={findRecipe(target.recipeId)} defaultOpen={attached?.opened} layout={layout}
        onStatus={(status, state) => { if (status === "done" || status === "failed" || status === "stopped") { clearSavedRun(planId, runId); onEnd?.(state); } }}
        onGone={() => { clearSavedRun(planId, runId); setAttached(null); }} />
    : null;
  return { enabled, card, canStart: enabled && !card, starting, error, start };
}

/** 채팅 답 아래 자리 — 서버에서 진행할 수 있으면 [시작하기] 하나(누르면 팝업 + 작은 카드), 아니면 넘겨받은 것(지금의 '넣을 내용 보기')을 그대로 */
export function AgentRemoteSlot({ target, origin, children }: { target: Target; origin?: SavedAgentTurn; children: ReactNode }) {
  const run = useAgentRemoteRun(target, origin);
  if (!run.enabled) return <>{children}</>;
  if (run.card) return <div className={styles.slot} data-agent-remote="run">{run.card}</div>;
  return <div className={styles.slot} data-agent-remote="start">
    <AppButton variant="primary" size="small" loading={run.starting} onClick={() => void run.start()}>시작하기</AppButton>
    {run.error && <p className={styles.error} role="alert">{run.error}</p>}
  </div>;
}

/**
 * 말 한마디로 시작한 서버 일(자율 채팅의 일 카드 — lib/talk/tools.ts start_work). 일은 대화 서버가 이미 시작했다 — 이 화면은 그 작업(runId)에 붙기만 한다.
 * runId 가 없으면(본인확인 입력 카드를 먼저 거치는 일) start() 가 같은 목표로 시작한다. 시작 단추는 없다.
 * onStarted: 화면이 시작했을 때 그 작업 번호(카드에 적어 둔다) · onMoment: 손님에게 새로 물을 것이 생겼을 때(대화를 시간 순서대로 놓는 데 쓴다) · onEnd: 끝났을 때
 */
type StartReply = { runId?: string; live?: LiveTicket; error?: { code?: string; message?: string }; establishment?: unknown };
export type AgentWork = { runId?: string; goal: string; startUrl?: string; recipeId?: string; planId?: string; title: string; /** 승인 카드 제목 앞의 이모지(AI 가 고른 것) */ emoji?: string; /** device: 손님 휴대폰 안 브라우저로(앱에서만 · 스위치 DEVICE_BROWSER_ENABLED) */ where?: "device" };
export function useAgentWorkRun(work: AgentWork | null, handlers: { onStarted?(runId: string): void; onMoment?(): void; /** 도는 동안의 상태(걸음 포함) — 대화 안 '생각하는 중' 덩어리가 걸음을 한 줄씩 적는다 */ onState?(state: RunState): void; onEnd?(state: RunState): void; /** 진행 중 한 줄을 위로(대화 머리줄) — 주면 진행 중에는 대화 안에 카드를 그리지 않는다 */ onLine?(line: AgentRunLine): void; /** 답이 받아진 승인 카드 — 대화 기록에 남긴다 */ onApproved?(card: AgentApproved): void; /** 대화 기록에 남길 카드(답한 선택지 · 끝난 브라우저 카드) */ onKept?(card: AgentKept): void; /** 승인 · 선택을 누른 때(true) · 답이 실패한 때(false) — 그 카드가 기록에 들어갈 때까지 결과 차례를 맡아 둔다 */ onHold?(on: boolean): void; /** 승인 카드 다음 말풍선(질문)의 모양 */ questionClassName?: string; /** 카드가 손님 대신 대화에 보낼 말(금고형 로그인 카드의 '기억나지 않나요' 메뉴) */ onSay?(text: string): void } = {}) {
  const available = useAgentRemoteAvailable(Boolean(work));
  const given = work?.runId ?? null;
  const [attached, setAttached] = useState<{ runId: string; ticket: LiveTicket | null } | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState("");
  const [gone, setGone] = useState(false);
  const [asked, setAsked] = useState("");
  const runId = attached?.runId ?? given, ticket = attached?.ticket ?? null;
  // 대화가 시작한 일에 붙었을 때도 — 처음 일을 맡긴 직후 한 번 앱 알림 권한(앱 안에서만)

  const start = useCallback(async () => {
    if (!work || runId || starting) return;
    setStarting(true); setError("");
    try {
      const ask = () => fetch("/api/agent/runs", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ goal: work.goal, ...(work.where ? { where: work.where } : {}), ...(work.startUrl ? { startUrl: work.startUrl } : {}), ...(work.recipeId ? { recipeId: work.recipeId } : {}), ...(work.planId ? { planId: work.planId, typed: readTyped(work.planId) } : {}), viewport: viewport("inline") }) });
      let res = await ask();
      let body = await res.json().catch(() => null) as StartReply | null;
      // 줄 섰다(대기열 스위치 AGENT_QUEUE_ENABLED — lib/agent/remote/session-ready.ts) — 거절이 아니다. '준비하는 중' 한 줄로 기다렸다가 준비되면 같은 일을 다시 시작한다
      const first = body?.error?.code === "AGENT_QUEUED" ? cleanEstablishment(body.establishment) : null;
      if (first) {
        handlers.onLine?.({ text: QUEUE_LINE, open: () => undefined });
        const ready = await waitUntilReady(first, { ask: async () => cleanEstablishment(((await (await fetch("/api/agent/session/establishment", { cache: "no-store" })).json().catch(() => null)) as { establishment?: unknown } | null)?.establishment), sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)), now: Date.now });
        handlers.onLine?.(null);
        if (ready) { res = await ask(); body = await res.json().catch(() => null) as StartReply | null; }
      }
      if (res.ok && body?.runId && body.live) { setAttached({ runId: body.runId, ticket: body.live }); handlers.onStarted?.(body.runId); }
      else setError(body?.error?.message || "지금은 시작하지 못했어요. 잠시 뒤 다시 말씀해 주세요.");
    } catch { setError("지금은 시작하지 못했어요. 잠시 뒤 다시 말씀해 주세요."); } finally { setStarting(false); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [work?.goal, work?.startUrl, work?.recipeId, work?.planId, runId, starting]);

  // 기기 안 브라우저를 돌릴 수 있는 앱이면 붙을 때 알린다(device=1 — 기기 작업일 때만 작업 서버가 걸음을 보낸다)
  const connect = useMemo(() => (runId ? remoteLive(runId, ticket, { device: deviceBrowserPlugin() !== null }) : null), [runId, ticket]);
  const card = available && connect && runId && work && !gone
    ? <AgentRunCard key={runId} connect={connect} title={work.title} recipe={work.recipeId ? findRecipe(work.recipeId) : null} layout="inline"
        onStatus={(status, state) => {
          // 새 승인 요청이 왔다 — 이 카드에서 손님에게 새 일이 생긴 때를 알린다(같은 요청으로 두 번 알리지 않는다)
          const mark = status === "needs_human" ? `${state.request?.id ?? ""}:${state.request?.since ?? state.handoff?.since ?? ""}` : "";
          if (mark && mark !== asked) { setAsked(mark); handlers.onMoment?.(); }
          if (status === "done" || status === "failed" || status === "stopped") handlers.onEnd?.(state);
          else handlers.onState?.(state);
        }}
        onGone={() => setGone(true)} {...(handlers.onLine ? { onLine: handlers.onLine } : {})}
        {...(work.emoji ? { emoji: work.emoji } : {})} {...(handlers.questionClassName ? { questionClassName: handlers.questionClassName } : {})} {...(handlers.onApproved ? { onApproved: handlers.onApproved } : {})} {...(handlers.onKept ? { onKept: handlers.onKept } : {})} {...(handlers.onHold ? { onHold: handlers.onHold } : {})} {...(handlers.onSay ? { onSay: handlers.onSay } : {})} />
    : null;
  return { enabled: available, card, starting, error, gone, start };
}
