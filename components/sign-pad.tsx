"use client";

import { useRef, useState, type PointerEvent } from "react";
import { SIGN_LIMITS } from "../lib/sign-link/config";
import { strokesPath, type Stroke } from "../lib/sign-link/domain";
import styles from "./sign-pad.module.css";

/*
 * 서명 그리기 칸 — 손가락 · 마우스 · 펜(포인터 이벤트 하나). 좌표는 가로 0~1000 · 세로 0~400 정수로 줄여 획 목록으로 넘긴다(lib/sign-link/domain.ts cleanStrokes 와 같은 칸).
 * 그림 파일을 만들지 않는다 — 서버가 같은 획을 확인서에 선으로 그린다. 점 수 상한(1500)을 넘으면 더 받지 않는다(서버도 다시 센다).
 * 글은 부르는 쪽이 i18n 으로 넘긴다(label · clear).
 */
export function SignPad({ strokes, onChange, label, clear, disabled }: { strokes: Stroke[]; onChange(next: Stroke[]): void; label: string; clear: string; disabled?: boolean }) {
  const box = useRef<SVGSVGElement>(null);
  const drawing = useRef<Stroke | null>(null);
  const [, redraw] = useState(0);
  const total = () => strokes.reduce((sum, stroke) => sum + stroke.length / 2, 0) + (drawing.current ? drawing.current.length / 2 : 0);
  const point = (event: PointerEvent<SVGSVGElement>) => {
    const rect = box.current!.getBoundingClientRect();
    const x = Math.round(((event.clientX - rect.left) / rect.width) * SIGN_LIMITS.width), y = Math.round(((event.clientY - rect.top) / rect.height) * SIGN_LIMITS.height);
    return [Math.min(SIGN_LIMITS.width, Math.max(0, x)), Math.min(SIGN_LIMITS.height, Math.max(0, y))];
  };
  const down = (event: PointerEvent<SVGSVGElement>) => {
    if (disabled || strokes.length >= SIGN_LIMITS.strokes || total() >= SIGN_LIMITS.points) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drawing.current = point(event);
    redraw((n) => n + 1);
  };
  const move = (event: PointerEvent<SVGSVGElement>) => {
    const stroke = drawing.current;
    if (!stroke || total() >= SIGN_LIMITS.points) return;
    const [x, y] = point(event);
    if (Math.hypot(x - stroke[stroke.length - 2], y - stroke[stroke.length - 1]) < 4) return;
    stroke.push(x, y);
    redraw((n) => n + 1);
  };
  const up = () => {
    const stroke = drawing.current;
    drawing.current = null;
    if (stroke && stroke.length >= 4) onChange([...strokes, stroke]);
    else redraw((n) => n + 1);
  };
  const shown = drawing.current && drawing.current.length >= 4 ? [...strokes, drawing.current] : strokes;
  return <div className={styles.wrap} data-sign-pad="">
    <svg ref={box} className={styles.pad} viewBox={`0 0 ${SIGN_LIMITS.width} ${SIGN_LIMITS.height}`} role="img" aria-label={label}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} data-signed={strokes.length ? "" : undefined}>
      <line x1="60" x2="940" y1="330" y2="330" className={styles.base} />
      {shown.length ? <path d={strokesPath(shown)} className={styles.ink} /> : <text x="500" y="210" textAnchor="middle" className={styles.hint}>{label}</text>}
    </svg>
    <button type="button" className={styles.clear} onClick={() => onChange([])} disabled={disabled || !strokes.length} data-sign-clear="">{clear}</button>
  </div>;
}
