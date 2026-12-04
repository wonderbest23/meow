"use client";

import { useEffect, useRef, useState } from "react";
import { Compass, FileText, ListChecks } from "lucide-react";
import { AgentIdentityCard, agentIdentityAsk, IDENTITY_SAID } from "../../../components/agent-identity-card";
import { AppButton } from "../../../components/app-button";
import { useAgentRemoteRun } from "../../../components/agent-remote";
import { StatusBadge } from "../../../components/status-badge";
import type { TalkCard, TalkResultKind, TalkTaskOutcome } from "../../../lib/talk/protocol";
import styles from "./talk.module.css";

/*
 * 대화 사이에 끼는 카드 — 제목 · 한 줄 · 단추 하나. 카드는 도구 결과로만 생긴다(lib/talk/tools.ts).
 * 모양은 기존 채팅의 값 요약 카드(app/plan/agent/agent.module.css .summary — 폭 420 · 안쪽 12 14 · r12)와 그 아래 작은 단추(AppButton small)를 따른다.
 *   결과물   [열기] → 시트(대화 위로 올라온다. 입력창은 남는다)
 *   확인     "사업계획서를 지금 만들까요?" [만들기] → 기존 작성 흐름을 시작한다(사업 방향 정리 → 작성 시작). 결제 · 무료 범위 규칙은 기존 그대로
 *   작업     값 요약 + [시작하기] → (본인확인이 있는 일이고 아직 맡기지 않았으면 입력 카드 한 번: 이름 · 생년월일 · 휴대폰 → 봉인 금고) →
 *            같은 자리에 서버 작업 카드(상태 한 줄 · 화면은 접혀 있다 · [화면 보기]). 작업 서버가 꺼져 있으면 [넣을 내용 보기]
 *            본인확인 정보는 이 파일 · 대화에 오지 않는다(components/agent-identity-card.tsx 가 받아 바로 보낸다). 맡기면 "본인 정보를 맡겼어요" 한마디가 대화에 나가 AI 가 남은 질문을 잇는다
 */
type Open = (sheet: { title: string; href: string }) => void;
const ICON: Record<TalkResultKind, typeof FileText> = { plan: FileText, direction: Compass, tasks: ListChecks };

export function TalkCardView({ card, live, hasPlan, onOpen, onPlanReady, onOutcome, onSay }: { card: TalkCard; live: boolean; hasPlan: boolean; onOpen: Open; onPlanReady(): void; onOutcome(cardId: string, outcome: TalkTaskOutcome): void; /** 카드가 손님 대신 한마디를 대화에 보낸다(보기 칩을 누른 것과 같다) */ onSay(text: string): void }) {
  if (card.kind === "result") return <ResultCard what={card.what} title={card.title} line={card.line} href={card.href} onOpen={onOpen} />;
  if (card.kind === "confirm-plan") return hasPlan
    ? <ResultCard what="plan" title="사업계획서" line="만들어 둔 계획서가 있어요." href={`/plan/document?planId=${encodeURIComponent(card.planId)}`} onOpen={onOpen} />
    : <ConfirmPlanCard card={card} onOpen={onOpen} onPlanReady={onPlanReady} />;
  return <TaskCard card={card} live={live} onOpen={onOpen} onOutcome={onOutcome} onSay={onSay} />;
}

function ResultCard({ what, title, line, href, onOpen }: { what: TalkResultKind; title: string; line: string; href: string; onOpen: Open }) {
  const Icon = ICON[what];
  return <section className={styles.card} data-talk-card="result" data-row>
    <span className={styles.cardIcon}><Icon size={20} aria-hidden="true" /></span>
    <span className={styles.cardText}><strong>{title}</strong><small>{line}</small></span>
    <AppButton variant="secondary" size="small" onClick={() => onOpen({ title, href })}>열기 →</AppButton>
  </section>;
}

/* ── 확인 카드: 사업계획서 만들기 ── 비용이 큰 일이라 손님이 눌러야 시작한다. 기존 길(/api/plan/chat)을 그대로 부른다 */
type PlanState = { step: "idle" | "direction" | "starting" | "started" | "pay" | "login" | "failed"; line: string };
type IntakeReply = { plan?: { coach?: { revision?: number; design?: unknown }; intake?: { job?: { status?: string; kind?: string } | null }; hasDocuments?: boolean } | null; message?: string; code?: string; started?: boolean; pay?: boolean; login?: boolean };
const INTAKE = { "content-type": "application/json", "x-business-intake": "2" };
const requestId = () => crypto.randomUUID();

function ConfirmPlanCard({ card, onOpen, onPlanReady }: { card: Extract<TalkCard, { kind: "confirm-plan" }>; onOpen: Open; onPlanReady(): void }) {
  const [state, setState] = useState<PlanState>({ step: "idle", line: "사업계획서를 지금 만들까요?" });
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const set = (next: PlanState) => { if (alive.current) setState(next); };
  const query = `planId=${encodeURIComponent(card.planId)}`;
  const read = async (): Promise<IntakeReply | null> => fetch(`/api/plan/chat?${query}`, { headers: { "x-business-intake": "2" }, cache: "no-store" }).then((res) => (res.ok ? res.json() as Promise<IntakeReply> : null)).catch(() => null);
  const post = async (action: "design" | "prepare", revision: number) => {
    const res = await fetch("/api/plan/chat", { method: "POST", headers: INTAKE, body: JSON.stringify({ action, planId: card.planId, revision, requestId: requestId() }) });
    return { status: res.status, body: await res.json().catch(() => ({})) as IntakeReply };
  };

  async function make() {
    const failed = (line = "지금은 시작하지 못했어요. 잠시 뒤에 다시 눌러 주세요.") => set({ step: "failed", line });
    try {
      let now = await read();
      if (!now?.plan?.coach) return failed();
      // ① 사업 방향이 아직 없으면 먼저 정리한다(기존 대화와 같은 작업 — 1~2분)
      if (!now.plan.coach.design) {
        set({ step: "direction", line: "먼저 사업 방향을 정리하고 있어요. 1~2분 걸려요." });
        const active = ["queued", "running"].includes(now.plan.intake?.job?.status ?? "");
        if (!active) { const started = await post("design", now.plan.coach.revision ?? 0); if (started.status >= 400) return failed(started.body.message); }
        for (let tries = 0; tries < 120; tries++) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          if (!alive.current) return;
          now = await read();
          if (now?.plan?.coach?.design) break;
          if (now?.plan?.intake?.job?.status === "failed") return failed("사업 방향을 정리하지 못했어요. 다시 눌러 주세요.");
        }
        if (!now?.plan?.coach?.design) return failed();
      }
      // ② 작성 시작 — 결제 전에는 첫 항목만, 그 뒤는 결제 화면으로(기존 규칙 그대로)
      set({ step: "starting", line: "사업계획서 작성을 시작하고 있어요." });
      const started = await post("prepare", now.plan.coach.revision ?? 0);
      if (started.body.started) { onPlanReady(); return set({ step: "started", line: "만들기 시작했어요. 몇 분 걸려요. 여기서 계속 이야기해도 돼요." }); }
      if (started.status === 402 || started.body.pay) return set({ step: "pay", line: "나머지 항목은 결제한 뒤에 만들어요." });
      if (started.status === 401 || started.body.login) return set({ step: "login", line: "로그인한 뒤에 만들 수 있어요." });
      return failed(started.status >= 500 ? undefined : started.body.message);
    } catch { failed(); }
  }

  const working = state.step === "direction" || state.step === "starting";
  return <section className={styles.card} data-talk-card="confirm-plan" data-step={state.step}>
    <strong>{card.title}</strong>
    <p className={styles.cardLine} role="status">{state.line}</p>
    {state.step === "started" ? <AppButton variant="secondary" size="small" onClick={() => onOpen({ title: "사업계획서", href: `/plan/document?${query}` })}>열기 →</AppButton>
      : state.step === "pay" ? <AppButton as="link" href={`/plan/pay?${query}`} variant="primary" size="small">결제하러 가기 →</AppButton>
      : state.step === "login" ? <AppButton as="link" href={`/account?next=${encodeURIComponent(`/plan/talk?${query}`)}`} variant="primary" size="small">로그인하기</AppButton>
      : <AppButton variant="primary" size="small" loading={working} onClick={() => void make()}>{state.step === "failed" ? "다시 만들기" : "만들기"}</AppButton>}
  </section>;
}

/* ── 작업 카드: 값 요약 → [시작하기] → 대화 안에서 펼쳐지는 서버 브라우저 ── */
function TaskCard({ card, live, onOpen, onOutcome, onSay }: { card: Extract<TalkCard, { kind: "task" }>; live: boolean; onOpen: Open; onOutcome(cardId: string, outcome: TalkTaskOutcome): void; onSay(text: string): void }) {
  // 같은 일의 카드가 여럿이면 마지막 카드만 서버 작업에 붙는다. 끝난 결과(접수 번호 등)는 카드에 적어 둔다 — 새로 열어도 완료 카드로 남는다
  const run = useAgentRemoteRun(live && card.startable ? { planId: card.planId, recipeId: card.recipeId, title: card.title } : null, undefined, "inline",
    (state) => onOutcome(card.id, { status: state.status === "done" ? "done" : state.status === "stopped" ? "stopped" : "failed", line: (state.status === "done" ? state.result?.summary : state.ended) || (state.status === "done" ? "끝났어요" : "멈췄어요"), ...(state.result?.label ? { label: state.result.label } : {}), ...(state.result?.value ? { value: state.result.value } : {}) }));
  // 눌렀는데 문이 닫혀 있었으면(작업 서버 꺼짐 · 권한 없음) 준비 화면으로 가는 단추로 바꾼다
  const [closed, setClosed] = useState(false);
  const began = useRef(false);
  useEffect(() => { if (run.starting) began.current = true; else if (began.current && !run.card && !run.error && !run.enabled) setClosed(true); }, [run.starting, run.card, run.error, run.enabled]);
  /*
   * 본인확인이 있는 일 — [시작하기]를 누르면 먼저 '이미 맡겼는지'만 묻는다. 맡겼으면 바로 시작, 아니면 입력 카드를 한 번 보인다.
   * 맡긴 뒤에는 서버 작업을 시작하고, 손님 대신 한마디를 대화에 보낸다 — 서버 브라우저가 일하는 동안 AI 가 남은 질문을 잇는다.
   */
  const [asking, setAsking] = useState<"" | "checking" | "form">("");
  const begin = async () => {
    if (!card.identity) return run.start();
    setAsking("checking");
    if (await agentIdentityAsk() === "ask") { setAsking("form"); return; }
    setAsking("");
    return run.start();
  };
  if (run.card) return <div className={styles.run} data-talk-card="task" data-running>{run.card}</div>;
  if (asking === "form" && card.identity) return <AgentIdentityCard app={card.identity.app} onSaved={() => { setAsking(""); void run.start(); onSay(IDENTITY_SAID); }} onSkip={() => { setAsking(""); void run.start(); }} />;
  const canStart = live && card.startable && !closed;
  if (card.outcome?.status === "done") return <section className={styles.card} data-talk-card="task" data-outcome="done">
    <div className={styles.cardHead}><strong>{card.title}</strong><StatusBadge tone="success">완료</StatusBadge></div>
    <p className={styles.cardLine}>{card.outcome.line}</p>
    {card.outcome.value && <dl className={styles.result}><dt>{card.outcome.label ?? "결과"}</dt><dd>{card.outcome.value}</dd></dl>}
  </section>;
  return <section className={styles.card} data-talk-card="task">
    <strong>{card.title}</strong>
    {card.rows.length > 0 && <dl className={styles.rows}>{card.rows.map((row) => <div key={row.label}><dt>{row.label}</dt><dd><span>{row.value}</span>{row.guess && <StatusBadge tone="neutral">짐작</StatusBadge>}</dd></div>)}</dl>}
    <p className={styles.cardLine}>{!live ? "아래 카드에서 이어져요." : card.outcome ? `${card.outcome.line} 다시 시작할 수 있어요.` : card.line}</p>
    {!live ? null
      : canStart ? <AppButton variant="primary" size="small" loading={run.starting || asking === "checking"} onClick={() => void begin()} data-talk-start="">시작하기</AppButton>
      : <AppButton variant="secondary" size="small" onClick={() => onOpen({ title: card.title, href: card.href })}>넣을 내용 보기 →</AppButton>}
    {run.error && <p className={styles.cardError} role="alert">{run.error}</p>}
  </section>;
}
