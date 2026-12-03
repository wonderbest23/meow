"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import type { RunState } from "../lib/agent/run/types";
import { AppButton } from "./app-button";
import styles from "./agent-run-card.module.css";

/*
 * 채팅에 뜨는 에이전트 작업 카드 — 상태마다 한 줄 + 버튼 하나.
 *   진행 중    지금 하는 일 한 줄 + 작은 실시간 화면(누르면 크게) + [멈추기]
 *   사람 필요  "여기서 로그인해 주세요" 한 줄 + 큰 실시간 화면(손가락으로 누르고, 입력칸을 누르면 휴대폰 키보드로 글자를 보낸다) + [다 했어요]
 *   끝         한 일 요약 + 결과(접수 번호 등)
 * 작업은 서버에서 돈다. 이 카드는 상태를 구독할 뿐이라 화면을 껐다 켜도 지금 상태와 지난 걸음이 다시 보인다.
 * 손님이 넘겨받아 누르고 입력한 것은 서버 브라우저로 바로 보내고, 이 화면 어디에도(상태 · 저장소) 남기지 않는다.
 */
type FieldRect = { x: number; y: number; w: number; h: number; secret: boolean };
type Frame = { data: string; width: number; height: number };
const STATUS_LABEL: Record<RunState["status"], string> = { running: "진행 중", needs_human: "확인 필요", done: "완료", failed: "멈춤", stopped: "멈춤" };
/** 지우기를 알아채려고 입력칸에 늘 넣어 두는 보이지 않는 글자 */
const SENTINEL = "​";

export function AgentRunCard({ server, runId, title }: { server: string; runId: string; title: string }) {
  const [state, setState] = useState<RunState | null>(null);
  const [lost, setLost] = useState(false);
  const [big, setBig] = useState(false);
  const [aspect, setAspect] = useState("412 / 640");
  const [saveLogin, setSaveLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const image = useRef<HTMLImageElement | null>(null);
  const lastFrame = useRef("");
  const fields = useRef<FieldRect[]>([]);
  const proxy = useRef<HTMLInputElement | null>(null);
  const composing = useRef(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const queue = useRef<Promise<unknown>>(Promise.resolve());
  const base = `${server}/runs/${encodeURIComponent(runId)}`;

  useEffect(() => {
    const source = new EventSource(`${base}/events`);
    source.addEventListener("state", (event) => { setLost(false); setState(JSON.parse((event as MessageEvent<string>).data) as RunState); setBusy(false); });
    source.addEventListener("frame", (event) => {
      const frame = JSON.parse((event as MessageEvent<string>).data) as Frame;
      lastFrame.current = `data:image/jpeg;base64,${frame.data}`;
      if (image.current) image.current.src = lastFrame.current;
      setAspect(`${frame.width} / ${frame.height}`);
    });
    source.addEventListener("fields", (event) => { fields.current = JSON.parse((event as MessageEvent<string>).data) as FieldRect[]; });
    source.onerror = () => setLost(true);
    return () => source.close();
  }, [base]);

  const attach = useCallback((node: HTMLImageElement | null) => { image.current = node; if (node && lastFrame.current) node.src = lastFrame.current; }, []);
  /** 보낸 순서대로 닿게 한 줄로 세운다 */
  const send = useCallback((path: string, body: unknown = {}) => {
    queue.current = queue.current.then(() => fetch(`${base}/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined));
    return queue.current;
  }, [base]);

  const waiting = state?.status === "needs_human";
  const where = (event: ReactPointerEvent<HTMLDivElement>) => { const box = event.currentTarget.getBoundingClientRect(); return { x: Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1), y: Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1), box }; };
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => { if (!waiting) return; drag.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!waiting || !start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 10) return;
    // 끌면 서버 화면을 민다(위로 끌면 아래로 내려간다)
    const { x, y, box } = where(event);
    const scale = Number(aspect.split("/")[0]) / box.width;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    void send("input", { type: "scroll", dy: Math.round(-dy * scale), dx: Math.round(-dx * scale), x, y });
  };
  const onUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current; drag.current = null;
    if (!waiting || !start || start.moved) return;
    const { x, y } = where(event);
    // 입력칸을 눌렀으면 이 손짓 안에서 바로 키보드를 띄운다(휴대폰은 손짓 밖에서 띄울 수 없다)
    const hit = fields.current.find((field) => x >= field.x && x <= field.x + field.w && y >= field.y && y <= field.y + field.h);
    const input = proxy.current;
    if (input) {
      if (hit) { input.type = hit.secret ? "password" : "text"; input.value = SENTINEL; input.style.top = `${Math.min(hit.y * 100, 92)}%`; input.focus({ preventScroll: true }); }
      else input.blur();
    }
    void send("input", { type: "tap", x, y });
  };
  /** 휴대폰 키보드에서 온 글자 — 서버 브라우저로 보내고 이 칸은 곧바로 비운다 */
  const flush = (input: HTMLInputElement) => {
    const value = input.value;
    if (!value.startsWith(SENTINEL) && value.length < SENTINEL.length) void send("input", { type: "key", key: "Backspace" });
    else { const text = value.replace(SENTINEL, ""); if (text) void send("input", { type: "text", text }); }
    input.value = SENTINEL;
  };

  if (!state) return <section className={styles.card} data-agent-run-card aria-busy="true"><p className={styles.line}>{lost ? "작업 서버에 연결하지 못했어요" : "작업을 불러오고 있어요"}</p></section>;

  const lastStep = [...state.steps].reverse().find((step) => step.by !== "system")?.text ?? state.steps.at(-1)?.text ?? "";
  const line = state.status === "running" ? lastStep : state.status === "needs_human" ? state.handoff?.message ?? "" : state.status === "done" ? state.result?.summary ?? "" : state.ended ?? "";
  const showScreen = state.status === "running" || waiting;
  const large = waiting || big;

  return <section className={styles.card} data-agent-run-card data-status={state.status}>
    <header className={styles.head}><strong>{title}</strong><span className={styles.badge} data-status={state.status}>{STATUS_LABEL[state.status]}</span></header>
    <p className={styles.line} role="status">{line}</p>
    {showScreen && <div className={styles.stage} data-large={large || undefined}>
      {waiting
        ? <div className={styles.screen} style={{ aspectRatio: aspect }} data-live onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}
            /* 누른 뒤 따라오는 마우스 이벤트가 키보드 초점을 빼앗지 않게 */
            onMouseDown={(event) => event.preventDefault()}
            onWheel={(event) => { void send("input", { type: "scroll", dy: Math.round(event.deltaY), dx: Math.round(event.deltaX), x: 0.5, y: 0.5 }); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={attach} alt="서버 브라우저 화면" draggable={false} />
            <input ref={proxy} className={styles.proxy} aria-label="화면에 입력" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" defaultValue={SENTINEL}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={(event) => { composing.current = false; flush(event.currentTarget); }}
              onInput={(event) => { if (!composing.current) flush(event.currentTarget); }}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); if (!composing.current) void send("input", { type: "key", key: event.key }); } }} />
          </div>
        : <button type="button" className={styles.screen} style={{ aspectRatio: aspect }} onClick={() => setBig((value) => !value)} aria-label={big ? "화면 작게 보기" : "화면 크게 보기"} aria-pressed={big}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={attach} alt="" draggable={false} />
          </button>}
    </div>}
    {waiting && state.handoff?.offerSave && <label className={styles.save}><input type="checkbox" checked={saveLogin} onChange={(event) => setSaveLogin(event.target.checked)} /><span>다음부터 자동으로 로그인</span></label>}
    {state.status === "done" && state.result?.value && <dl className={styles.result}><dt>{state.result.label ?? "결과"}</dt><dd>{state.result.value}</dd></dl>}
    {state.status === "done" && <details className={styles.steps}><summary>한 일 {state.steps.length}가지</summary><ol>{state.steps.map((step) => <li key={step.n}>{step.text}</li>)}</ol></details>}
    {state.status === "running" && <AppButton variant="secondary" className={styles.action} loading={busy} onClick={() => { setBusy(true); void send("stop"); }}>멈추기</AppButton>}
    {waiting && <AppButton className={styles.action} loading={busy} onClick={() => { setBusy(true); proxy.current?.blur(); void send("resume", { saveLogin: Boolean(state.handoff?.offerSave && saveLogin) }); }}>다 했어요</AppButton>}
  </section>;
}
