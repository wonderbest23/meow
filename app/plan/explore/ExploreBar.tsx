"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, SlidersHorizontal } from "lucide-react";
import { HUB_TEXT as TEXT } from "../../../lib/startup-hub/text";
import styles from "./explore.module.css";
import info from "./startup-info.module.css";

/*
 * 찾아보기의 한 줄 — 세 보기(맡길 일 · 사업 구경 · 창업 정보)가 똑같이 쓴다(2026-12-25 사장님 "너무복잡해보이지않니? … 선택을 너무많이해야하는것같은데 바나나3 한테 조언").
 *   나노바나나 3 조언: 탭 두 줄 · 펼침 단추 넷을 한꺼번에 보이지 말 것 → 큰 탭 한 줄 + 이 한 줄(둘뿐). 고르는 것은 눌렀을 때만 보인다.
 *   왼쪽    지금 보는 것(예: 예시 사업 ⌄) — 누르면 갈 곳이 한 줄 설명과 함께 크게
 *   오른쪽  맞추기 — 누르면 그 목록의 고르기(업종 · 비용 · 순서 …)와 '내 조건'. 고른 것이 있으면 고른 말이 여기 보인다(왜 줄었는지 알게). 고를 것이 없는 목록이면 바로 내 조건
 *   고르는 순간 바로 바뀐다(저장 단추 없음). 첫 화면에서 고를 것의 수는 lib/look/editorial.json explore.choices 까지 — scripts/ui-rules.d/explore-few-choices.mjs
 * 규칙 시험: scripts/explore-easy.test.ts
 */
type Mark = Readonly<Record<`data-${string}`, string>>;
export type BarPart = { id: string; label: string; line?: string; mark: Mark };
export type BarPick = { id: string; label: string; value: string; /** 고르지 않음(전체)이 있는가 — 없으면 순서처럼 늘 하나 */ any: boolean; mark: Mark; options: ReadonlyArray<{ id: string; label: string }>; set(value: string): void };
export type BarProps = { name: string; parts: readonly BarPart[]; part: string; onPart(id: string): void; /** 내 조건에서 고른 말(없으면 빈 글) */ fit: string; onFit(): void };

/** 아래에서 올라오는 창 하나 — 막 · Esc · 닫기 단추로 닫힌다. 초점은 제목에서 시작해 연 단추로 돌아온다 */
export function SheetFrame({ title, mark, onClose, children }: { title: string; mark: Mark; onClose(): void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current, from = document.activeElement; // 닫히면 연 단추로 돌아간다(창이 통째로 사라져 브라우저가 못 돌려준다)
    if (dialog && !dialog.open) dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => { if (dialog?.open) dialog.close(); if (from instanceof HTMLElement) from.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} className={styles.sheet} aria-labelledby={titleId} {...mark}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.sheetInner}>
      <span className={styles.handle} aria-hidden="true" />
      <h2 id={titleId} ref={titleRef} tabIndex={-1} className={`${styles.sheetTitle} ${styles.fitTitle}`}>{title}</h2>
      <div className={styles.sheetBody}>{children}</div>
    </div>
  </dialog>;
}

/** 갈 곳 줄 — 창 안과 목록 끝('다른 것도 보기')이 같은 모양 */
const Parts = ({ parts, part, onPart }: { parts: readonly BarPart[]; part: string; onPart(id: string): void }) => <ul className={styles.parts}>{parts.map((item) => <li key={item.id}>
  <button type="button" className={styles.partRow} aria-pressed={part ? item.id === part : undefined} onClick={() => onPart(item.id)} {...item.mark}>
    <span className={styles.partText}><b>{item.label}</b>{item.line ? <small>{item.line}</small> : null}</span>{item.id === part ? <Check aria-hidden="true" /> : <ChevronRight aria-hidden="true" />}
  </button>
</li>)}</ul>;

export default function ExploreBar({ name, parts, part, onPart, fit, onFit, picks = [], count = 0, onReset }: BarProps & { picks?: readonly BarPick[]; /** 지금 고른 대로 보이는 수 */ count?: number; onReset?(): void }) {
  const [open, setOpen] = useState<"parts" | "tune" | null>(null);
  const now = parts.find((item) => item.id === part) ?? parts[0];
  const chosen = picks.filter((item) => item.any).map((item) => item.options.find((option) => option.id === item.value)?.label).filter(Boolean);
  const said = [...chosen, fit].filter(Boolean).join(" · ");
  const close = () => setOpen(null);
  return <div className={styles.bar} data-explore-bar="">
    <button type="button" className={styles.part} aria-haspopup="dialog" aria-expanded={open === "parts"} aria-label={`${name} · ${now.label}`} onClick={() => setOpen("parts")} data-explore-part-open={now.id}>{now.label}<ChevronDown aria-hidden="true" /></button>
    <button type="button" className={styles.tune} aria-haspopup="dialog" aria-expanded={open === "tune"} aria-label={[TEXT.tune, said].filter(Boolean).join(" · ")} onClick={() => (picks.length ? setOpen("tune") : onFit())} data-startup-match-open="" data-on={said ? "" : undefined}><SlidersHorizontal aria-hidden="true" /><span>{said || TEXT.tune}</span></button>
    {open === "parts" ? <SheetFrame title={name} mark={{ "data-explore-parts": "" }} onClose={close}><Parts parts={parts} part={part} onPart={(id) => { close(); onPart(id); }} /></SheetFrame> : null}
    {open === "tune" ? <SheetFrame title={TEXT.tune} mark={{ "data-explore-tune": "" }} onClose={close}>
      <div className={info.profileGrid}>
        {picks.map((item) => { const on = item.any ? item.options.some((option) => option.id === item.value) : false; return <label key={item.id} className={info.profileField} {...item.mark}>
          <span className={info.profileLabel}>{item.label}</span>
          <span className={info.controlWrap}>
            <select className={info.control} aria-label={item.label} data-on={on ? "" : undefined} value={item.value} onChange={(event) => item.set(event.target.value)}>{item.any ? <option value="all">{TEXT.all}</option> : null}{item.options.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}</select>
            <ChevronDown aria-hidden="true" />
          </span>
        </label>; })}
      </div>
      <button type="button" className={styles.partRow} onClick={() => { close(); onFit(); }} data-explore-own="">
        <span className={styles.partText}><b>{TEXT.own}</b><small>{fit || TEXT.ownLine}</small></span><ChevronRight aria-hidden="true" />
      </button>
      <div className={info.profileActions}>
        <button type="button" className={info.profileAction} onClick={onReset} data-explore-tune-clear="">{TEXT.fitClear}</button>
        <button type="button" className={info.profileAction} data-primary="" onClick={close} data-explore-tune-done="">{TEXT.see(count)}</button>
      </div>
    </SheetFrame> : null}
  </div>;
}

/** 목록을 다 본 자리 — 창을 열지 않아도 다른 칸이 있다는 것을 안다 */
export function ExploreOthers({ parts, part, onPart }: Pick<BarProps, "parts" | "part" | "onPart">) {
  const ref = useRef<HTMLElement | null>(null);
  const go = (id: string) => { ref.current?.closest("[data-side-screen]")?.scrollTo({ top: 0 }); onPart(id); };
  return <section ref={ref} className={styles.others} data-explore-others=""><h2>{TEXT.others}</h2><Parts parts={parts.filter((item) => item.id !== part)} part="" onPart={go} /></section>;
}
