"use client";

import { useCallback, useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { X } from "lucide-react";
import { HANDOFF_DONE, HANDOFF_PRIVACY, handoffGuide } from "../lib/agent/guide";
import type { LiveConnect, LiveField, LiveLink } from "../lib/agent/remote/live";
import { fitScreen } from "../lib/agent/remote/screen-fit";
import type { RunState } from "../lib/agent/run/types";
import type { AgentRecipe } from "../lib/agent/types";
import { AppButton } from "./app-button";
import styles from "./agent-run-card.module.css";
import theme from "./workspace-theme.module.css";

/*
 * 에이전트 작업 — 작은 카드 + 화면 전체를 덮는 팝업. 상태마다 한 줄 + 단추 하나.
 *   작은 카드(채팅 · 준비 화면에 남는다)
 *     진행 중    "서버에서 진행하고 있어요" + [화면 보기]
 *     사람 필요  눈에 띄게(테두리 · 바탕색 · 주 단추) "직접 하실 차례예요" + [화면 보기] — 같은 말을 하는 상태 표시는 겹치지 않게 뺀다
 *     끝         한 일 요약 + 결과(접수 번호 등)
 *   팝업(휴대폰은 화면 전체, PC 는 가운데 큰 창 — dialog · 초점 가두기 · Esc / 뒤로 가기 = 닫기. 닫아도 작업은 서버에서 계속된다)
 *     맨 위   일 이름 · 상태 · [닫기]
 *     안내    사람 필요: 까닭별 제목 한 줄 + 번호 붙은 짧은 단계(lib/agent/guide.ts). [다 했어요]를 눌렀는데 아직 끝나지 않았으면(retry) 그 한 줄을 위에 보인다 / 진행 중: "서버에서 진행하고 있어요. 앱을 닫아도 이어져요" + 지금 하는 일
 *     가운데  서버 브라우저 화면 — 자리에 맞춰 줄여 보여 준다(넓은 창도 옆으로 넘치지 않는다). 누른 자리는 그림 안 0~1 비율로 보낸다
 *     맨 아래 고정 주 단추 하나 — [다 했어요] · [멈추기] · [확인]
 * 작업은 서버에서 돈다. 이 부품은 상태를 구독할 뿐이라 화면을 껐다 켜도 지금 상태와 지난 걸음이 다시 보인다.
 * 손님이 넘겨받아 누르고 입력한 것은 서버 브라우저로 바로 보내고, 이 화면 어디에도(상태 · 저장소) 남기지 않는다.
 */
const STATUS_LABEL: Record<RunState["status"], string> = { running: "진행 중", needs_human: "직접 하실 차례", done: "완료", failed: "멈춤", stopped: "멈춤" };
const RUNNING_LINE = "서버에서 진행하고 있어요";
/** 지우기를 알아채려고 입력칸에 늘 넣어 두는 보이지 않는 글자 */
const SENTINEL = "​";
/** 진행 중에 보여 주는 작은 화면의 폭(px) */
const SMALL_SCREEN = 200;

/**
 * connect 는 어디에 붙을지(lib/agent/remote/live.ts — 운영은 입장권으로 작업 서버에, 시제품 화면은 개발용 서버에). 같은 작업이면 같은 함수를 넘긴다(useMemo).
 * recipe 는 넘겨받는 순간의 안내(사이트 이름 · 단계)를 고르는 데만 쓴다. defaultOpen 이면 처음부터 팝업을 연다(손님이 방금 시작을 눌렀을 때).
 * onStatus 는 상태가 바뀔 때, onGone 은 작업을 찾지 못했을 때 — 부르는 쪽이 이 기기에 적어 둔 작업 번호를 지운다.
 */
export function AgentRunCard({ connect, title, recipe, defaultOpen = false, onStatus, onGone, onDismiss }: { connect: LiveConnect; title: string; recipe?: Pick<AgentRecipe, "site" | "guide"> | null; defaultOpen?: boolean; onStatus?: (status: RunState["status"]) => void; onGone?: () => void; /** 끝난 작업의 팝업을 손님이 닫았다 — 부르는 쪽이 카드를 치울 수 있다 */ onDismiss?: () => void }) {
  const [state, setState] = useState<RunState | null>(null);
  const [lost, setLost] = useState<"" | "lost" | "gone">("");
  const [open, setOpen] = useState(defaultOpen);
  const [frame, setFrame] = useState({ width: 412, height: 640 });
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [saveLogin, setSaveLogin] = useState(false);
  const [busy, setBusy] = useState(false);
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement | null>(null);
  const image = useRef<HTMLImageElement | null>(null);
  const lastFrame = useRef("");
  const fields = useRef<LiveField[]>([]);
  const proxy = useRef<HTMLInputElement | null>(null);
  const composing = useRef(false);
  const drag = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const link = useRef<LiveLink | null>(null);
  const pushed = useRef(false);
  const notify = useRef({ onStatus, onGone, onDismiss });
  const endedNow = useRef(false);
  useEffect(() => { notify.current = { onStatus, onGone, onDismiss }; });

  useEffect(() => {
    const live = connect({
      onState: (next) => { endedNow.current = next.status === "done" || next.status === "failed" || next.status === "stopped"; setLost(""); setState(next); setBusy(false); notify.current.onStatus?.(next.status); },
      onFrame: (next) => {
        lastFrame.current = `data:image/jpeg;base64,${next.data}`;
        if (image.current) image.current.src = lastFrame.current;
        setFrame((current) => (current.width === next.width && current.height === next.height ? current : { width: next.width, height: next.height }));
      },
      onFields: (next) => { fields.current = next; },
      onLost: () => { setLost("lost"); setBusy(false); },
      onGone: () => { setLost("gone"); setBusy(false); notify.current.onGone?.(); },
    });
    link.current = live;
    return () => { link.current = null; live.close(); };
  }, [connect]);

  const gone = lost === "gone";
  const shown = open && !gone;
  /*
   * 팝업 열고 닫기 — showModal 이 초점을 팝업 안에 가두고 뒤 화면을 막는다. 열 때 뒤로 가기 한 칸을 만들어 두어 휴대폰의 뒤로 가기가 팝업만 닫는다.
   * 닫아도 연결(위의 connect)은 그대로라 작업은 계속되고 작은 카드가 상태를 이어서 보여 준다.
   */
  useEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (!shown) { if (node.open) node.close(); return; }
    if (!node.open) node.showModal();
    if (!pushed.current) { window.history.pushState({ ...(window.history.state as object | null), agentRunOpen: true }, ""); pushed.current = true; }
    const onPop = () => { pushed.current = false; setOpen(false); };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [shown]);
  const close = useCallback(() => {
    proxy.current?.blur();
    setOpen(false);
    if (pushed.current) { pushed.current = false; window.history.back(); }
    if (endedNow.current) notify.current.onDismiss?.();
  }, []);

  /* 서버 화면이 놓일 자리의 크기 — 바뀔 때마다 다시 잰다(안내 줄 수 · 키보드 · 화면 돌리기) */
  const measure = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const read = () => setRoom((current) => { const next = { width: node.clientWidth, height: node.clientHeight }; return current.width === next.width && current.height === next.height ? current : next; });
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  const attach = useCallback((node: HTMLImageElement | null) => { image.current = node; if (node && lastFrame.current) node.src = lastFrame.current; }, []);
  const sendInput = (input: unknown) => link.current?.input(input);

  const waiting = state?.status === "needs_human";
  /** 누른 자리 — 그림(테두리 안쪽) 안의 0~1 비율. 그림을 줄여 보여 줘도 서버 화면의 같은 자리를 가리킨다 */
  const where = (event: ReactPointerEvent<HTMLDivElement>) => { const box = (image.current ?? event.currentTarget).getBoundingClientRect(); return { x: Math.min(Math.max((event.clientX - box.left) / box.width, 0), 1), y: Math.min(Math.max((event.clientY - box.top) / box.height, 0), 1), box }; };
  const onDown = (event: ReactPointerEvent<HTMLDivElement>) => { if (!waiting) return; drag.current = { x: event.clientX, y: event.clientY, moved: false }; event.currentTarget.setPointerCapture(event.pointerId); };
  const onMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = drag.current;
    if (!waiting || !start) return;
    const dx = event.clientX - start.x, dy = event.clientY - start.y;
    if (!start.moved && Math.abs(dx) + Math.abs(dy) < 10) return;
    // 끌면 서버 화면을 민다(위로 끌면 아래로 내려간다 · 옆으로 끌면 옆으로) — 줄여 보여 준 만큼 서버 화면의 거리로 되돌린다
    const { x, y, box } = where(event);
    const scale = frame.width / box.width;
    drag.current = { x: event.clientX, y: event.clientY, moved: true };
    void sendInput({ type: "scroll", dy: Math.round(-dy * scale), dx: Math.round(-dx * scale), x, y });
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
    void sendInput({ type: "tap", x, y });
  };
  /** 휴대폰 키보드에서 온 글자 — 서버 브라우저로 보내고 이 칸은 곧바로 비운다 */
  const flush = (input: HTMLInputElement) => {
    const value = input.value;
    if (!value.startsWith(SENTINEL) && value.length < SENTINEL.length) void sendInput({ type: "key", key: "Backspace" });
    else { const text = value.replace(SENTINEL, ""); if (text) void sendInput({ type: "text", text }); }
    input.value = SENTINEL;
  };

  const status = state?.status ?? null;
  const active = status === "running" || status === "needs_human";
  const lastStep = state ? [...state.steps].reverse().find((step) => step.by !== "system")?.text ?? state.steps.at(-1)?.text ?? "" : "";
  const guide = waiting && state?.handoff ? handoffGuide(recipe, state.handoff.reason) : null;
  const badge = <span className={styles.badge} data-status={lost ? "lost" : status ?? "lost"}>{lost ? "다시 연결 중" : status ? STATUS_LABEL[status] : "불러오는 중"}</span>;
  const loadingLine = lost ? "작업 서버에 다시 연결하고 있어요" : "작업을 불러오고 있어요";
  const endLine = state ? (status === "done" ? state.result?.summary ?? "" : state.ended ?? "") : "";
  const cardLine = gone ? "작업을 찾지 못했어요" : !state ? loadingLine : status === "running" ? RUNNING_LINE : waiting ? "직접 하실 차례예요" : endLine;
  const size = fitScreen(frame, room, waiting ? Infinity : SMALL_SCREEN);
  const resultBlock = state && status === "done" ? <>
    {state.result?.value && <dl className={styles.result}><dt>{state.result.label ?? "결과"}</dt><dd>{state.result.value}</dd></dl>}
    <details className={styles.steps}><summary>한 일 {state.steps.length}가지</summary><ol>{state.steps.map((step) => <li key={step.n}>{step.text}</li>)}</ol></details>
  </> : null;

  return <section className={styles.card} data-agent-run-card data-status={gone ? "gone" : status ?? undefined} data-turn={waiting && !gone ? "" : undefined} aria-busy={!state && !gone ? true : undefined}>
    {state && !gone && <header className={styles.head}><strong>{title}</strong>{!waiting && badge}</header>}
    <p className={styles.line} role="status">{cardLine}</p>
    {!shown && resultBlock}
    {active && !gone && <AppButton variant={waiting ? "primary" : "secondary"} className={styles.action} onClick={() => setOpen(true)} data-agent-run-open="">화면 보기</AppButton>}

    <dialog ref={dialog} role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${theme.tokens} ${styles.sheet}`} data-agent-run-dialog data-status={status ?? undefined}
      onCancel={(event) => { event.preventDefault(); close(); }}>
      {shown && <>
        <header className={styles.sheetHead}>
          <div className={styles.sheetTitle}><strong id={titleId}>{title}</strong>{badge}</div>
          <button type="button" className={styles.close} onClick={close}><X size={18} aria-hidden="true" />닫기</button>
        </header>
        <div className={styles.guide} data-agent-run-guide={status ?? "loading"}>
          {!state ? <p className={styles.guideTitle}>{loadingLine}</p>
            : guide ? <>
                {state.handoff?.retry && <p className={styles.retry} role="alert">{state.handoff.reason === "login" ? "아직 로그인되지 않은 것 같아요" : "아직 끝나지 않은 것 같아요"}. 끝까지 마친 뒤 다시 눌러 주세요.</p>}
                <p className={styles.guideTitle}>{guide.title}</p>
                <ol className={styles.guideSteps}>{guide.steps.map((step) => <li key={step}>{step}</li>)}</ol>
              </>
            : status === "running" ? <><p className={styles.guideTitle}>{RUNNING_LINE}. 앱을 닫아도 이어져요</p>{lastStep && <p className={styles.now}>{lastStep}</p>}</>
            : <p className={styles.guideTitle}>{endLine}</p>}
        </div>
        <div className={styles.stage} ref={measure} data-live-room>
          {active && <div className={styles.screen} style={{ width: size.width, height: size.height }} data-live={waiting ? "" : undefined} data-small={waiting ? undefined : ""}
            onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => { drag.current = null; }}
            /* 누른 뒤 따라오는 마우스 이벤트가 키보드 초점을 빼앗지 않게 */
            onMouseDown={(event) => { if (waiting) event.preventDefault(); }}
            onWheel={(event) => { if (waiting) void sendInput({ type: "scroll", dy: Math.round(event.deltaY), dx: Math.round(event.deltaX), x: 0.5, y: 0.5 }); }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img ref={attach} alt={waiting ? "서버 브라우저 화면" : ""} draggable={false} />
            {waiting && <input ref={proxy} className={styles.proxy} aria-label="화면에 입력" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false} enterKeyHint="done" defaultValue={SENTINEL}
              onCompositionStart={() => { composing.current = true; }}
              onCompositionEnd={(event) => { composing.current = false; flush(event.currentTarget); }}
              onInput={(event) => { if (!composing.current) flush(event.currentTarget); }}
              onKeyDown={(event) => { if (event.key === "Enter" || event.key === "Tab") { event.preventDefault(); if (!composing.current) void sendInput({ type: "key", key: event.key }); } }} />}
          </div>}
          {!active && <div className={styles.after}>{resultBlock}</div>}
        </div>
        <footer className={styles.sheetFoot}>
          {waiting && state?.handoff?.offerSave && <label className={styles.save}><input type="checkbox" checked={saveLogin} onChange={(event) => setSaveLogin(event.target.checked)} /><span>다음부터 자동으로 로그인</span></label>}
          {waiting && <AppButton variant="primary" className={styles.action} loading={busy} onClick={() => { setBusy(true); proxy.current?.blur(); link.current?.resume(Boolean(state?.handoff?.offerSave && saveLogin)); }}>{HANDOFF_DONE}</AppButton>}
          {status === "running" && <AppButton variant="secondary" className={styles.action} loading={busy} onClick={() => { setBusy(true); link.current?.stop(); }}>멈추기</AppButton>}
          {state && !active && <AppButton variant={status === "done" ? "primary" : "secondary"} className={styles.action} onClick={close}>{status === "done" ? "확인" : "닫기"}</AppButton>}
          {waiting && <small className={styles.privacy}>{HANDOFF_PRIVACY}</small>}
        </footer>
      </>}
    </dialog>
  </section>;
}
