"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AgentDeviceScreen } from "../../../components/agent-device-screen";
import { useAgentWorkRun, type AgentWork } from "../../../components/agent-remote";
import { deviceBrowserPlugin } from "../../../lib/agent/device/bridge";
import { HUMAN_TOOK_MESSAGE } from "../../../lib/agent/run/runner";
import type { RunState } from "../../../lib/agent/run/types";

/*
 * 확인 화면의 가짜 일 — 검증 전용 작업 서버는 시작 주소를 자기 가짜 사이트(/free)로 바꾼다.
 *   reserve  홍대점 예약 문의 — 링크 따라가기 → [예약 문의 보내기]는 승인 카드 → 승인 → 끝
 *   member   회원 가격 — 인증번호 칸 앞에서 AI 가 멈추고 손님에게 넘긴다(그 칸에는 넣지 않는다)
 * ?auto=1 — 이 확인 화면 전용 '자동 손님'(시뮬레이터에 손가락 입력을 넣을 수 없어서): 손님이 하는 것과 같은 길로만 움직인다.
 *   첫 화면이 열리면 [멈추기](앱 부품의 pause — 손님이 만진 것과 같은 길) → 몇 초 뒤 [다 했어요](같은 답 길 POST /api/agent/runs/:id/answer) → 승인 카드면 [보내기].
 *   각 장면에서 몇 초씩 기다린다(캡처용). 인증번호 차례에서는 아무것도 넣지 않고 멈추기만 한다. 시작 전 AI 국외 이전 동의도 같은 길로 누른다(합성 계정).
 */
const WORKS: Record<string, AgentWork> = {
  reserve: { goal: "홍대점 예약 문의 보내 줘", startUrl: "https://example.com/", title: "예약 문의 보내기", emoji: "📝", where: "device" },
  member: { goal: "회원 가격 알려 줘", startUrl: "https://example.com/", title: "회원 가격 보기", emoji: "🔎", where: "device" },
};
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));

export default function DeviceBrowserDemo({ fixture }: { fixture: "agent" | "human" | null }) {
  if (fixture) return <AgentDeviceScreen bridge={null} canAct={fixture === "human"} line={HUMAN_TOOK_MESSAGE} notice="" doneLabel="다 했어요" doneBusy={false} onDone={() => {}} onBack={() => {}} />;
  return <LiveDemo />;
}

function LiveDemo() {
  const [app, setApp] = useState<boolean | null>(null);
  const [options, setOptions] = useState<{ auto: boolean; which: string }>({ auto: false, which: "reserve" });
  const [work, setWork] = useState<AgentWork | null>(null);
  const [runId, setRunId] = useState("");
  const [ended, setEnded] = useState("");
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setApp(deviceBrowserPlugin() !== null);
    setOptions({ auto: query.get("auto") === "1", which: query.get("goal") === "member" ? "member" : "reserve" });
  }, []);
  const handlers = useMemo(() => ({
    onStarted: (id: string) => setRunId(id),
    onEnd: (state: RunState) => setEnded(state.status === "done" ? `${state.result?.summary ?? "끝났어요"}${state.result?.value ? ` · ${state.result.value}` : ""}` : state.ended ?? "멈췄어요"),
  }), []);
  const run = useAgentWorkRun(work, handlers);
  useEffect(() => { if (work && run.enabled && !run.card && !run.starting && !run.error && !runId) void run.start(); }, [work, run, runId]);
  // 자동 손님은 AI 국외 이전 동의도 손님 대신 누른다(합성 계정 · 이 확인 화면에서만) — 같은 길(/api/consent/ai)
  useEffect(() => {
    if (!options.auto || !app || work) return;
    void (async () => {
      const status = await fetch("/api/consent/ai", { cache: "no-store" }).then((res) => res.json()).catch(() => null) as { agreed?: boolean; version?: string } | null;
      if (status && !status.agreed) await fetch("/api/consent/ai", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ version: status.version }) }).catch(() => null);
      setWork(WORKS[options.which]);
    })();
  }, [options, app, work]);
  useAutoCustomer(options.auto ? runId : "", options.which);
  return <main style={{ maxWidth: 430, margin: "0 auto", padding: "24px 16px", display: "grid", gap: 12 }} data-device-demo="">
    <h1 style={{ fontSize: 20, margin: 0 }}>기기 안 브라우저 한 바퀴</h1>
    <p style={{ margin: 0, color: "#555" }}>{app === null ? "확인하는 중…" : app ? "앱 안이에요. 시작하면 이 휴대폰 안 브라우저에서 AI가 일해요." : "앱에서만 열려요(웹 브라우저는 다른 탭을 조종할 수 없어요)."}</p>
    {!work && <button type="button" onClick={() => setWork(WORKS[options.which])} disabled={!app} style={{ height: 48, borderRadius: 24, border: 0, background: "#000", color: "#fff", fontSize: 16, fontWeight: 700 }} data-device-demo="start">기기 안 브라우저로 시작</button>}
    {work && !run.enabled && <p style={{ margin: 0 }}>서버 브라우저를 쓸 수 없는 계정이에요(운영자 · 스위치 확인).</p>}
    {run.error && <p role="alert" style={{ margin: 0, color: "#b00" }}>{run.error}</p>}
    {run.card}
    {ended && <p style={{ margin: 0, fontSize: 16 }} data-device-demo="ended">결과: {ended}</p>}
  </main>;
}

/** 자동 손님(?auto=1 전용) — 손님이 누르는 것과 같은 길만 쓴다. 값은 넣지 않는다 */
function useAutoCustomer(runId: string, which: string) {
  const handled = useRef(new Set<string>());
  useEffect(() => {
    if (!runId) return;
    let alive = true;
    const api = `/api/agent/runs/${encodeURIComponent(runId)}`;
    const answer = (requestId: string, action: string) => fetch(`${api}/answer`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ requestId, answer: { action }, saveLogin: false }) });
    void (async () => {
      while (alive) {
        // 멈추기 전에는 짧게(대본 두뇌가 빨라서 첫 화면을 놓치지 않게), 그 뒤로는 1초마다
        await wait(handled.current.has("pause") || which !== "reserve" ? 1000 : 150);
        const res = await fetch(api, { cache: "no-store" }).catch(() => null);
        const state = res?.ok ? (await res.json().catch(() => null) as { run?: RunState } | null)?.run ?? null : null;
        if (!state || !alive) continue;
        if (["done", "failed", "stopped"].includes(state.status)) return;
        const request = state.request?.status === "pending" ? state.request : null;
        // 에이전트의 첫 걸음(첫 화면 열기)이 끝났다 — 바로 [멈추기](손님이 만진 것과 같은 길)
        if (which === "reserve" && state.status === "running" && state.steps.some((step) => step.by === "agent") && !handled.current.has("pause")) { handled.current.add("pause"); await deviceBrowserPlugin()?.pause({}); continue; }
        if (!request || handled.current.has(request.id)) continue;
        handled.current.add(request.id);
        await wait(5000);
        if (request.kind === "browser") await answer(request.id, "done");
        else if (request.kind === "approve") await answer(request.id, "approve");
        // 인증번호 · 로그인 차례 — 손님 몫이라 자동 손님은 아무것도 넣지 않고 멈춘다
        else if (request.kind === "otp" || request.kind === "login") { await fetch(`${api}/stop`, { method: "POST" }); return; }
      }
    })();
    return () => { alive = false; };
  }, [runId, which]);
}
