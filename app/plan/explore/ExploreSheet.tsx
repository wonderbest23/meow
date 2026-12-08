"use client";

import { useEffect, useId, useRef } from "react";
import { EXPLORE_TASK_EMOJI, exploreStartHref, type ExploreTask } from "../../../lib/explore/tasks";
import styles from "./explore.module.css";

/*
 * 찾아보기 상세 시트 — 목록 줄을 누르면 아래에서 올라온다(참고 앱 실측 2-4: 위 모서리 32 · 손잡이 #E5E5E5 · 막 30% 검정 · 바깥 누르면 닫힘).
 *   안   [이모지] + 제목 21 굵게 / 설명 회색 / (작업 설명서에 손님이 직접 하는 일이 있으면) 구분선 + 소제목 + 번호 목록 / 아래 검정 알약 48
 *   참고 앱의 '목록에서 빼기' 원 단추는 우리에게 그 기능이 없어 만들지 않는다. 번호 목록은 우리 자료(작업 설명서의 customerActions)가 있을 때만.
 *   [이 일 맡기기]가 일을 맡기는 단추 하나다(목록 줄 끝에는 참고 앱의 [시작] 알약을 두지 않는다 — lib/look/own-look.json explore.*).
 *   주소는 exploreStartHref 하나 — 준비 중인 일은 눌리지 않는 '준비 중'.
 * 브라우저의 dialog(showModal)를 쓴다 — 초점이 시트 안에서 돌고, Esc 로 닫힌다.
 */
export function ExploreSheet({ task, steps, onClose }: { task: ExploreTask; steps: readonly string[]; onClose: () => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const href = exploreStartHref(task);
  return <dialog ref={ref} className={styles.sheet} aria-labelledby={titleId} data-explore-sheet={task.id}
    onCancel={(event) => { event.preventDefault(); onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.sheetInner}>
      <span className={styles.handle} aria-hidden="true" data-explore-handle="" />
      <div className={styles.sheetHead}>
        <span className={styles.sheetIcon} aria-hidden="true" data-explore-sheet-icon="">{EXPLORE_TASK_EMOJI[task.id]}</span>
        <h2 id={titleId} className={styles.sheetTitle}>{task.title}</h2>
      </div>
      <p className={styles.sheetLine}>{task.line}</p>
      {steps.length > 0 && <>
        <hr className={styles.sheetRule} />
        <h3 className={styles.sheetSub}>직접 하실 일</h3>
        <ol className={styles.steps}>{steps.map((step, index) => <li key={step}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span>{step}</span></li>)}</ol>
      </>}
      <div className={styles.sheetFoot}>
        {href ? <a href={href} className={styles.sheetStart} data-explore-sheet-start="">이 일 맡기기</a> : <span className={styles.sheetSoon} data-explore-sheet-soon="">준비 중</span>}
      </div>
    </div>
  </dialog>;
}
