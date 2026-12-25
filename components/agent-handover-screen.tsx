"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ChevronDown, CircleHelp, Clipboard, Ellipsis, Focus, Keyboard, MousePointer2, X } from "lucide-react";
import { realClock } from "../lib/agent/remote/handover";
import { supports, type LiveCaps } from "../lib/agent/remote/input";
import { readTrackpadMode, writeTrackpadMode } from "../lib/agent/remote/storage";
import { createGestures, fullscreenBox, type GestureBox, type GestureMode, type GestureView, type Gestures } from "../lib/agent/remote/trackpad";
import { ScreenBackdrop } from "./screen-backdrop";
import styles from "./agent-handover-screen.module.css";
import theme from "./workspace-theme.module.css";

/*
 * 넘겨받기 전체 화면 — 손님이 서버 브라우저를 직접 만지는 화면. 생김새는 참고 앱 화면 실측(명세 10 문서 2-9) 그대로, 값은 CSS 머리말.
 *   위   ← 대화로 돌아가기(서버 브라우저 · 카드는 그대로 · 넘겨받기도 계속) · 사용법(몸짓 7가지 시트) · 더 보기(트랙패드 모드 / 포인터 가운데로)
 *   가운데 서버 화면(가로 꽉 · 세로 가운데). 손짓은 lib/agent/remote/trackpad.ts — 포인터 이동 · 톡 누르기 · 길게 눌러 끌기 · 두 손가락 스크롤 · 오므려 확대 1~4배
 *   아래 붙여넣기(휴대폰 클립보드 → 서버 브라우저 입력 자리) · [다 했어요] · 키보드 숨기기/보기
 *   처음엔 빙글이 + '연결하는 중' 한 줄, 화면이 오면 사라진다.
 * 이 부품은 아무것도 기록 · 저장하지 않는다(트랙패드 켜짐만 storage.ts 가 기기에 기억). 보내기 · 입력칸(키보드) · 붙여넣기는 부르는 쪽(agent-run-card) 몫.
 * 대화 목록의 흐림(mask) 밖에 그리려고 body 로 띄운다(portal) — plan-ui 표식으로 감싸 사이트 전역 단추 정규화를 받지 않는다.
 */
export const HANDOVER_SCREEN_TEXT = {
  connecting: "서버 브라우저에 연결하는 중…",
  helpTitle: "화면 다루는 법",
  trackpad: "트랙패드 모드",
  recenter: "포인터 가운데로",
} as const;
/** 사용법 — 몸짓 7가지(참고 앱 시트의 항목 역할 그대로, 글은 우리 말 · 우리 동작대로. 오른쪽 클릭은 없다) */
export const HANDOVER_HELP: ReadonlyArray<{ name: string; line: string }> = [
  { name: "포인터 옮기기", line: "손가락을 밀면 포인터가 따라 움직여요." },
  { name: "누르기", line: "누를 곳을 한 번 톡 누르세요." },
  { name: "끌기", line: "길게 눌러 잡은 뒤 그대로 움직이세요." },
  { name: "스크롤 · 확대", line: "두 손가락으로 밀면 스크롤, 오므리거나 벌리면 확대돼요." },
  { name: "글자 입력", line: "아래 키보드 단추를 누르세요." },
  { name: "붙여넣기", line: "클립보드 단추를 누르면 휴대폰에서 복사한 글을 넣어요." },
  { name: "트랙패드 모드", line: "··· 메뉴에서 켜면 노트북 트랙패드처럼 포인터를 조금씩 움직여요." },
];

/** 넘겨받기 카드(components/agent-request-card.tsx)의 체크와 같은 글 */
export const HANDOVER_SAVE_LABEL = "다음부터 자동으로 로그인";

export type HandoverScreenProps = {
  frame: { width: number; height: number };
  /** 서버 화면 그림 — 부르는 쪽이 받은 화면을 이 그림에 넣는다 */
  attachImage(node: HTMLImageElement | null): void;
  /** 실시간 영상(WebRTC) 칸 — 그림 위에 겹친다. videoOn: 영상이 섰다(그때만 보인다) */
  attachVideo(node: HTMLVideoElement | null): void;
  videoOn: boolean;
  /** 아직 화면이 없음 · 다시 붙는 중 */
  connecting: boolean;
  /** 닫히기 전 안내 한 줄 · 다시 보내는 중 · 멈춘 까닭 */
  notice: string;
  retrying: boolean;
  /** 손님 차례(화면을 만지는 요청이 대기 중) — 손짓 · 붙여넣기 · 키보드 · [다 했어요] */
  canAct: boolean;
  doneLabel: string;
  doneBusy: boolean;
  onDone(): void;
  /** 로그인 요청이 저장을 물으면 [다 했어요] 위에 '다음부터 자동으로 로그인' 한 줄 — 넘겨받기 카드의 체크와 같은 선택(부르는 쪽이 값을 [다 했어요]와 함께 보낸다). 실측 없음: 자리 · 글 크기 */
  save?: { checked: boolean; onChange(next: boolean): void } | null;
  onBack(): void;
  caps(): LiveCaps | null;
  sendPointer(input: { type: "down" | "move" | "up" | "context"; x: number; y: number }): void;
  sendScroll(input: { type: "scroll"; dx: number; dy: number; x: number; y: number }): void;
  /** 누르기 — 입력칸이면 키보드를 띄우고 보낸다(손짓 안에서 곧바로 불린다) */
  tapAt(x: number, y: number): void;
  /** 마우스로 뗀 자리(0~1)가 입력칸이면 키보드(보이지 않는 입력칸)에 초점 — 누름 · 뗌은 이미 갔다 */
  focusAt(x: number, y: number): void;
  paste(): void;
  keyboardOpen: boolean;
  toggleKeyboard(): void;
  /** [포인터 가운데로] — 보기 통로를 다시 확인(입장권 새로 · 끊겼으면 다시 붙기) */
  onRecenter(): void;
  /** 보이지 않는 입력칸(휴대폰 키보드) — 서버 화면 상자 안에 둔다 */
  proxy: ReactNode;
};

export function AgentHandoverScreen(props: HandoverScreenProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted || typeof document === "undefined") return null;
  // body 로 띄우면 사이트 전역 단추 정규화(모서리 · 아이콘 숨김)를 받는다 — 플랜 화면처럼 plan-ui 표식 안에 둔다(app/plan/layout.tsx)
  return createPortal(<div className={`plan-ui ${theme.tokens}`}><HandoverScreen {...props} /></div>, document.body);
}

function HandoverScreen(props: HandoverScreenProps) {
  const { frame, canAct } = props;
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });
  const stage = useRef<HTMLDivElement | null>(null);
  const boxNode = useRef<HTMLDivElement | null>(null);
  const [room, setRoom] = useState({ width: 0, height: 0 });
  const [menu, setMenu] = useState(false);
  const [help, setHelp] = useState(false);
  const [view, setView] = useState<GestureView>({ mode: "direct", zoom: 1, pan: { x: 0, y: 0 }, cursor: null, pressing: false });
  const gestures = useRef<Gestures | null>(null);
  const box: GestureBox = fullscreenBox(room, frame);
  const boxNow = useRef(box);
  boxNow.current = box;

  /* 화면 크기 — 돌리기 · 주소창 · 키보드로 바뀔 때마다 */
  useEffect(() => {
    const node = stage.current;
    if (!node) return;
    const read = () => setRoom((current) => (current.width === node.clientWidth && current.height === node.clientHeight ? current : { width: node.clientWidth, height: node.clientHeight }));
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);

  /* 손짓 상태 기계 — 화면이 열려 있는 동안 하나. 닫히면 누른 것을 뗀다 */
  useEffect(() => {
    const engine = createGestures({
      clock: realClock,
      mode: readTrackpadMode() ? "trackpad" : "direct",
      caps: () => latest.current.caps(),
      layout: () => { const rect = boxNode.current?.getBoundingClientRect(); const now = boxNow.current; return { box: rect ? { left: rect.left, top: rect.top, width: now.width, height: now.height } : now, media: latest.current.frame }; },
      send: (input) => { if (input.type === "scroll") latest.current.sendScroll(input); else latest.current.sendPointer(input); },
      tap: (x, y) => latest.current.tapAt(x, y),
      onView: setView,
    });
    gestures.current = engine;
    setView(engine.view());
    return () => { engine.dispose(); gestures.current = null; };
  }, []);

  /*
   * 휴대폰 뒤로 가기 · Esc = ← (대화로). 열 때 뒤로 가기 한 칸(표시 agentHandover)을 만든다.
   * 닫힐 때 그 칸이 아직 맨 위면 한 칸 되돌린다 — 다시 그려져 곧바로 다시 열린 경우(개발 모드의 두 번 실행)는 건드리지 않는다
   */
  useEffect(() => {
    const marked = () => Boolean((window.history.state as { agentHandover?: boolean } | null)?.agentHandover);
    if (!marked()) window.history.pushState({ ...(window.history.state as object | null), agentHandover: true }, "");
    const onPop = () => { if (!marked()) latest.current.onBack(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) latest.current.onBack(); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      window.setTimeout(() => { if (marked() && !document.querySelector("[data-agent-handover]")) window.history.back(); }, 0);
    };
  }, []);

  const point = (event: { clientX: number; clientY: number }) => ({ x: event.clientX, y: event.clientY });
  /* 붙인 마우스는 진짜 마우스처럼(가리키기 · 누름 · 뗌), 손가락 · 펜은 손짓 상태 기계로 */
  const isMouse = (event: ReactPointerEvent) => event.pointerType === "mouse";
  const mouseUnit = (event: ReactPointerEvent) => { const rect = boxNode.current!.getBoundingClientRect(); const v = gestures.current?.view() ?? view; return { x: Math.min(Math.max((event.clientX - rect.left + v.pan.x) / (rect.width * v.zoom), 0), 1), y: Math.min(Math.max((event.clientY - rect.top + v.pan.y) / (rect.height * v.zoom), 0), 1) }; };
  const mouseDown = useRef(false);
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canAct) return;
    setMenu(false);
    // 손가락 · 펜: 뗀 뒤 브라우저가 흉내 내는 마우스 누름을 만들지 않는다(그 누름이 키보드 초점을 빼앗는다)
    if (!isMouse(event)) event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    if (isMouse(event)) { if (event.button !== 0) return; mouseDown.current = true; if (supports(props.caps(), "down")) props.sendPointer({ type: "down", ...mouseUnit(event) }); return; }
    gestures.current?.down(event.pointerId, point(event));
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canAct) return;
    if (isMouse(event)) { if (supports(props.caps(), "move")) props.sendPointer({ type: "move", ...mouseUnit(event) }); return; }
    gestures.current?.move(event.pointerId, point(event));
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!canAct) return;
    if (isMouse(event)) {
      if (!mouseDown.current) return;
      mouseDown.current = false;
      const unit = mouseUnit(event);
      if (supports(props.caps(), "up")) { props.sendPointer({ type: "up", ...unit }); props.focusAt(unit.x, unit.y); } else props.tapAt(unit.x, unit.y);
      return;
    }
    gestures.current?.up(event.pointerId, point(event));
  };
  const onPointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (isMouse(event)) { if (mouseDown.current && supports(props.caps(), "up")) props.sendPointer({ type: "up", ...mouseUnit(event) }); mouseDown.current = false; return; }
    gestures.current?.cancel(event.pointerId);
  };

  const setMode = useCallback((mode: GestureMode) => { gestures.current?.setMode(mode); writeTrackpadMode(mode === "trackpad"); }, []);
  /* 단추를 눌러도 입력칸(키보드)의 초점을 빼앗지 않는다 */
  const keep = (event: { preventDefault(): void }) => event.preventDefault();
  const waitText = props.notice || (props.retrying ? "다시 보내는 중" : props.connecting ? HANDOVER_SCREEN_TEXT.connecting : "");
  const spinning = !props.notice && (props.retrying || props.connecting);
  const cursorAt = view.cursor ? { x: view.cursor.x * box.width * view.zoom - view.pan.x, y: view.cursor.y * box.height * view.zoom - view.pan.y } : null;

  return <section className={styles.screen} aria-label="서버 브라우저 화면" data-agent-handover="" data-screen-bg="black" data-mode={view.mode} data-zoom={view.zoom > 1 ? "" : undefined} style={{ touchAction: "none" }}>
    <ScreenBackdrop />
    <div className={styles.stage} ref={stage}>
      <div ref={boxNode} className={styles.box} style={{ left: box.left, top: box.top, width: box.width, height: box.height, touchAction: "none" }}
        onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerCancel} onMouseDown={keep}
        onWheel={(event) => { if (canAct) gestures.current?.wheel(point(event), Math.round(event.deltaX), Math.round(event.deltaY)); }}
        onContextMenu={(event) => event.preventDefault()}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img ref={props.attachImage} className={styles.media} alt="서버 브라우저 화면" draggable={false}
          style={{ width: box.width, height: box.height, transform: `translate(${-view.pan.x}px, ${-view.pan.y}px) scale(${view.zoom})` }} />
        <video ref={props.attachVideo} className={styles.media} playsInline muted autoPlay aria-hidden="true" data-on={props.videoOn ? "" : undefined}
          style={{ width: box.width, height: box.height, transform: `translate(${-view.pan.x}px, ${-view.pan.y}px) scale(${view.zoom})` }} />
        {cursorAt && !props.connecting && <svg className={styles.cursor} style={{ left: cursorAt.x, top: cursorAt.y }} data-pressing={view.pressing ? "" : undefined} viewBox="0 0 12 19" aria-hidden="true" data-handover-cursor="">
          <path d="M0.5 0.5v16.2l3.9-3.8 2.5 5.6 2.4-1.1-2.4-5.5h5.5z" fill="#000000" stroke="#ffffff" strokeWidth="1" strokeLinejoin="round" />
        </svg>}
        {canAct && props.proxy}
      </div>
      {waitText && <div className={styles.wait} style={{ left: box.left + box.width / 2, top: box.top + box.height / 2 }} role="status" data-handover-wait="">
        {spinning && <span className={styles.spinner} aria-hidden="true" />}
        <p className={styles.waitText}>{waitText}</p>
      </div>}
    </div>

    <div className={styles.top}>
      <button type="button" className={styles.round} onClick={() => props.onBack()} aria-label="대화로 돌아가기" data-handover="back"><ArrowLeft size={27} aria-hidden="true" /></button>
      <div className={styles.topRight}>
        <button type="button" className={styles.round} onMouseDown={keep} onClick={() => { setMenu(false); setHelp(true); }} aria-label="사용법" data-handover="help"><CircleHelp size={20} aria-hidden="true" /></button>
        <button type="button" className={styles.round} onMouseDown={keep} onClick={() => setMenu((open) => !open)} aria-label="더 보기" aria-expanded={menu} aria-haspopup="menu" data-handover="menu"><Ellipsis size={24} aria-hidden="true" /></button>
      </div>
    </div>
    {menu && <div className={styles.menu} role="menu" aria-label="포인터">
      <button type="button" role="menuitemcheckbox" aria-checked={view.mode === "trackpad"} className={styles.menuItem} onMouseDown={keep} onClick={() => { setMode(view.mode === "trackpad" ? "direct" : "trackpad"); setMenu(false); }} data-handover="trackpad">
        <MousePointer2 className={styles.menuIcon} size={18} aria-hidden="true" />{HANDOVER_SCREEN_TEXT.trackpad}
      </button>
      <button type="button" role="menuitem" className={styles.menuItem} onMouseDown={keep} onClick={() => { gestures.current?.recenter(); props.onRecenter(); setMenu(false); }} data-handover="recenter">
        <Focus className={styles.menuIcon} size={16} aria-hidden="true" />{HANDOVER_SCREEN_TEXT.recenter}
      </button>
    </div>}

    {canAct && props.save && <label className={styles.save} onMouseDown={keep} data-handover="save">
      <input type="checkbox" checked={props.save.checked} onChange={(event) => props.save?.onChange(event.target.checked)} /><span>{HANDOVER_SAVE_LABEL}</span>
    </label>}

    <div className={styles.dock}>
      <button type="button" className={styles.roundBig} onMouseDown={keep} onClick={() => props.paste()} disabled={!canAct} aria-label="휴대폰에서 붙여넣기" data-handover="paste"><Clipboard size={15} aria-hidden="true" /></button>
      {canAct ? <button type="button" className={styles.done} onMouseDown={keep} onClick={() => props.onDone()} disabled={props.doneBusy} aria-busy={props.doneBusy || undefined} data-handover="done">{props.doneLabel}</button> : <span className={styles.doneSpace} aria-hidden="true" />}
      <button type="button" className={styles.roundBig} onMouseDown={keep} onClick={() => props.toggleKeyboard()} disabled={!canAct} aria-label={props.keyboardOpen ? "키보드 숨기기" : "키보드 보기"} aria-pressed={props.keyboardOpen} data-handover="keyboard">
        {props.keyboardOpen ? <ChevronDown size={22} aria-hidden="true" /> : <Keyboard size={24} aria-hidden="true" />}
      </button>
    </div>

    {help && <>
      <div className={styles.scrim} onClick={() => setHelp(false)} aria-hidden="true" />
      <div className={styles.sheet} role="region" aria-label={HANDOVER_SCREEN_TEXT.helpTitle} data-handover-help="">
        <span className={styles.handle} aria-hidden="true" />
        <h2 className={styles.sheetTitle}>{HANDOVER_SCREEN_TEXT.helpTitle}</h2>
        <button type="button" className={styles.sheetClose} onClick={() => setHelp(false)} aria-label="닫기" data-handover="help-close"><X size={24} aria-hidden="true" /></button>
        <div className={styles.helpList}>
          {HANDOVER_HELP.map((item) => <div key={item.name}><p className={styles.helpName}>{item.name}</p><p className={styles.helpLine}>{item.line}</p></div>)}
        </div>
      </div>
    </>}
  </section>;
}
