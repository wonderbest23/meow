"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, Pause } from "lucide-react";
import type { DeviceBridge } from "../lib/agent/device/bridge";
import handover from "./agent-handover-screen.module.css";
import theme from "./workspace-theme.module.css";
import { ScreenBackdrop } from "./screen-backdrop";
import styles from "./agent-device-screen.module.css";

/*
 * 기기 안 브라우저 화면 — 서버 브라우저를 막는 사이트를 손님 휴대폰 안(앱 안 브라우저)에서 열고 AI 가 그 화면에서 일한다(lib/agent/device).
 * 생김새는 넘겨받기 전체 화면(components/agent-handover-screen.tsx — 참고 앱 실측 명세 10 §2-9)의 틀과 값을 그대로 쓴다: 검정 전체 화면 · 위 흰 원 44 · 아래 흰 알약 135×54.
 *   위   ← 대화로 돌아가기(AI 는 계속 · 화면만 숨김) · 가운데 한 줄(AI 차례: 'AI가 이 화면에서 일하는 중' / 손님 차례: 요청의 말) · 오른쪽 [멈추기](AI 차례에만 — 손님이 화면을 만진 것과 같다)
 *   가운데 앱 안 브라우저(진짜 웹 화면 — 앱 부품이 이 자리에 겹쳐 놓는다). 손님은 언제든 직접 만질 수 있고, 만지는 순간 AI 가 멈춘다
 *   아래 손님 차례에만 [다 했어요](넘겨받기와 같은 길 — 부르는 쪽 agent-run-card 의 doneFromScreen)
 * 붙여넣기 · 키보드 단추는 없다 — 손님이 진짜 화면을 직접 만지고 휴대폰 키보드로 친다.
 * 이 부품은 아무것도 기록 · 저장하지 않는다. 웹 브라우저(앱 아님)에서는 bridge 가 없어 가운데가 빈다(부르는 쪽이 그리지 않는다).
 * 실측 없는 것: 가운데 한 줄 · [멈추기] 원(넘겨받기의 흰 원 44 를 그대로 씀) · 위아래 막대와 브라우저 사이 12 — 보고에 '실측 대기'.
 */
export const DEVICE_SCREEN_TEXT = {
  working: "AI가 이 화면에서 일하는 중",
  opening: "휴대폰 안 브라우저를 여는 중…",
  stop: "멈추기",
  back: "대화로 돌아가기",
} as const;

export type DeviceScreenProps = {
  bridge: DeviceBridge | null;
  /** 손님 차례(화면을 만지는 요청이 대기 중) — [다 했어요] */
  canAct: boolean;
  /** 손님 차례의 한 줄(요청의 말) — 없으면 AI 차례 줄 */
  line: string;
  /** 닫히기 전 안내 · [다 했어요]를 못 보낸 까닭 */
  notice: string;
  doneLabel: string;
  doneBusy: boolean;
  onDone(): void;
  onBack(): void;
};

export function AgentDeviceScreen(props: DeviceScreenProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => { setMounted(true); }, []);
  if (!mounted || typeof document === "undefined") return null;
  // 넘겨받기 화면처럼 body 로 띄우고 plan-ui 표식 안에 둔다(사이트 전역 단추 정규화를 받지 않게)
  return createPortal(<div className={`plan-ui ${theme.tokens}`}><DeviceScreen {...props} /></div>, document.body);
}

function DeviceScreen(props: DeviceScreenProps) {
  const { bridge, canAct } = props;
  const stage = useRef<HTMLDivElement | null>(null);
  const latest = useRef(props);
  useEffect(() => { latest.current = props; });

  /* 앱 안 브라우저를 가운데 자리에 놓는다 — 크기가 바뀔 때마다(돌리기 · 키보드) 다시. 닫히면 숨긴다(AI 는 계속) */
  useEffect(() => {
    const node = stage.current;
    if (!node || !bridge) return;
    const place = () => { const box = node.getBoundingClientRect(); bridge.show({ x: box.left, y: box.top, width: box.width, height: box.height }); };
    place();
    const watcher = new ResizeObserver(place);
    watcher.observe(node);
    window.addEventListener("resize", place);
    return () => { watcher.disconnect(); window.removeEventListener("resize", place); bridge.hide(); };
  }, [bridge]);

  /* 휴대폰 뒤로 가기 · Esc = ← (대화로) — 넘겨받기 화면과 같은 규칙(열 때 뒤로 가기 한 칸, 닫힐 때 그 칸이 맨 위면 되돌린다) */
  useEffect(() => {
    const marked = () => Boolean((window.history.state as { agentDevice?: boolean } | null)?.agentDevice);
    if (!marked()) window.history.pushState({ ...(window.history.state as object | null), agentDevice: true }, "");
    const onPop = () => { if (!marked()) latest.current.onBack(); };
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) latest.current.onBack(); };
    window.addEventListener("popstate", onPop);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.removeEventListener("keydown", onKey);
      window.setTimeout(() => { if (marked() && !document.querySelector("[data-agent-device-screen]")) window.history.back(); }, 0);
    };
  }, []);

  const line = props.notice || (canAct ? props.line : DEVICE_SCREEN_TEXT.working);
  return <section className={handover.screen} aria-label="휴대폰 안 브라우저 화면" data-agent-device-screen="" data-screen-bg="black" data-turn={canAct ? "human" : "agent"}>
    <ScreenBackdrop />
    <div className={styles.stage} ref={stage} data-agent-device-stage="">
      <div className={handover.wait} style={{ left: "50%", top: "50%" }} role="status">
        <span className={handover.spinner} aria-hidden="true" />
        <p className={handover.waitText}>{DEVICE_SCREEN_TEXT.opening}</p>
      </div>
    </div>
    <div className={handover.top}>
      <button type="button" className={`${handover.round} ${styles.keep}`} onClick={() => props.onBack()} aria-label={DEVICE_SCREEN_TEXT.back} data-agent-device="back"><ArrowLeft size={27} aria-hidden="true" /></button>
      <p className={styles.line} role="status" aria-live="polite" data-agent-device-line="">{line}</p>
      {canAct ? <span className={styles.roundSpace} aria-hidden="true" />
        : <button type="button" className={`${handover.round} ${styles.keep}`} onClick={() => bridge?.pause()} aria-label={DEVICE_SCREEN_TEXT.stop} data-agent-device="stop"><Pause size={20} aria-hidden="true" /></button>}
    </div>
    <div className={handover.dock}>
      <span className={styles.dockSpace} aria-hidden="true" />
      {canAct ? <button type="button" className={handover.done} onClick={() => props.onDone()} disabled={props.doneBusy} aria-busy={props.doneBusy || undefined} data-agent-device="done">{props.doneLabel}</button> : <span className={handover.doneSpace} aria-hidden="true" />}
      <span className={styles.dockSpace} aria-hidden="true" />
    </div>
  </section>;
}
