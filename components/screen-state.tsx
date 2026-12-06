import type { ReactNode } from "react";
import styles from "./screen-state.module.css";

/*
 * 화면 상태 두 가지 — 참고 앱 앱 코드(로그인 전 화면 정의, 평문)의 모양을 그대로 옮긴 한 벌. 값: lib/measured/registry.json 의 loading/* (시험 scripts/ref-look-me-login-loading.test.ts)
 *   Orbit       불러오는 동안 — 검정 점 셋(지름 18)이 가로 21 · 세로 15 타원을 1.6초에 한 바퀴(일정한 속도), 뒤로 가면 0.83배 · 앞으로 오면 1.17배.
 *               점 셋은 1/3 바퀴씩 떨어져 출발(위 · 왼쪽 · 오른쪽). 움직임 줄이기면 멈춘다(참고 앱 reduce_motion: freeze). 글은 두지 않는다 — 읽기 프로그램에만 알린다.
 *   ScreenFail  못 불러옴 — 가운데 한 줄(17 · 검정 50%) + 16 아래 검정 알약 [다시 시도](높이 48 · 좌우 28 · 흰 글 16 medium). 참고 앱 시작 막(계정 못 읽음 · 연결 실패)과 같은 꼴.
 * 색은 우리 밝은 화면 토큰(--ui-*)으로 — 어두운 화면은 토큰이 바꾼다.
 */
export function Orbit({ label, className }: { /** 읽기 프로그램이 읽을 한 줄 — 화면에는 보이지 않는다 */ label?: string; className?: string }) {
  return <span className={`${styles.orbit}${className ? ` ${className}` : ""}`} data-orbit="" role={label ? "status" : undefined} aria-live={label ? "polite" : undefined}>
    <i aria-hidden="true" /><i aria-hidden="true" /><i aria-hidden="true" />
    {label ? <span className={styles.srOnly}>{label}</span> : null}
  </span>;
}

export const RETRY_LABEL = "다시 시도";

export function ScreenFail({ line, onRetry, children }: { line: ReactNode; /** 없으면 화면을 새로 불러온다 */ onRetry?: () => void; children?: ReactNode }) {
  return <div className={styles.fail} data-screen-fail="">
    <p role="alert">{line}</p>
    {children}
    <button type="button" className={styles.retry} onClick={() => { if (onRetry) onRetry(); else window.location.reload(); }}>{RETRY_LABEL}</button>
  </div>;
}
