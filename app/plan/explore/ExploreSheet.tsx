"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import { EXPLORE_TASKS, EXPLORE_TOOLS, exploreStartHref, type ExploreTask } from "../../../lib/explore/tasks";
import { EXPLORE_SHEET_TEXT, EXPLORE_TOOL_LINE, exploreTaskDetail } from "../../../lib/explore/task-details";
import { taskSampleUrl } from "../../../lib/explore/task-sample";
import { PUBLIC_SAMPLE } from "../../../lib/plan-builder/sample-id";
import { TaskSampleResult, TaskSampleTalk, useTaskSample } from "./TaskSample";
import styles from "./explore.module.css";

/*
 * 찾아보기 상세 시트 — 목록 줄을 누르면 아래에서 올라온다(참고 앱 실측 2-4: 위 모서리 32 · 손잡이 #E5E5E5 · 막 30% 검정 · 바깥 누르면 닫힘).
 *   위    [이모지] + 제목 21 굵게 — 늘 보인다(안쪽만 스크롤)
 *   안    설명 회색 / (준비 중이면) 왜 아직인지 한 줄 + 대신 지금 할 수 있는 일(누르면 그 일의 시트로 바뀐다 — 링크가 아니라 단추)
 *         결과물 먼저 — 계획서 · 홈페이지는 그림(옆으로 넘겨 보고, 누르면 예시가 열린다), 그 밖의 일은 실제로 맡겨 받은 결과 한 장(누르면 이 시트가
 *         맡긴 말부터 결과까지로 바뀐다 · ← · Esc · 기기 뒤로는 시트로), 둘 다 없으면 ③ 받는 것 한두 줄
 *         '자세히'(접힘) ① 해 드리는 일(번호) ② 미리 알려 주시면 좋아요 ④ 직접 하실 일(번호 — 작업 설명서가 있으면 그 손님 몫, 없으면 일감 시트 자료) ⑤ 쓰는 도구
 *         자료는 한 곳: lib/explore/task-details.ts(일감마다 그 일에 맞는 말 · 지어낸 숫자 없음)
 *   아래  검정 알약 48 — 아래에 붙어 있다(안이 길어도 단추 줄은 화면 안 · scripts/ui-rules.d/sheet-open-top.mjs ③)
 *   참고 앱의 '목록에서 빼기' 원 단추는 우리에게 그 기능이 없어 만들지 않는다.
 *   [이 일 맡기기]가 일을 맡기는 단추 하나다(목록 줄 끝에는 참고 앱의 [시작] 알약을 두지 않는다 — lib/look/own-look.json explore.*).
 *   주소는 exploreStartHref 하나 — 준비 중인 일은 눌리지 않는 '준비 중'.
 * 브라우저의 dialog(showModal)를 쓴다 — 초점이 시트 안에서 돌고, Esc 로 닫힌다. 열면 초점은 제목(맨 위)으로 — 아래 단추로 가면 아이폰 사파리가 아래로 내려 연다.
 */
export function ExploreSheet({ task, steps, onStart, onClose, onPick }: { task: ExploreTask; steps: readonly string[]; /** 맡기기를 누른 때 — 맞춤 순서가 배운다 */ onStart?: (task: ExploreTask) => void; onClose: () => void; /** 준비 중인 일의 '대신 지금 할 수 있어요' — 그 일의 시트로 바꾼다 */ onPick?: (task: ExploreTask) => void }) {
  const ref = useRef<HTMLDialogElement | null>(null);
  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    titleRef.current?.focus({ preventScroll: true });
    return () => { if (dialog?.open) dialog.close(); };
  }, []);
  const href = exploreStartHref(task);
  const detail = exploreTaskDetail(task.id);
  const sample = href ? detail?.sample ?? null : null;
  const made = useTaskSample(taskSampleUrl(task));
  const [whole, setWhole] = useState(false);
  const body = useRef<HTMLDivElement | null>(null);
  const show = (next: boolean) => { setWhole(next); requestAnimationFrame(() => { body.current?.scrollTo(0, 0); titleRef.current?.focus({ preventScroll: true }); }); };
  /* 전체 보기에서 휴대폰 · 브라우저의 뒤로 가기 = ← (시트로). 열 때 뒤로 가기 한 칸, 닫힐 때 그 칸이 맨 위면 되돌린다 — components/agent-device-screen.tsx 와 같은 규칙.
     표시는 열 때마다 새로 짓는다: 전체 보기에서 맡기기를 눌러 떠났다가 돌아오면 옛 표시가 그 칸에 남아 있다 */
  useEffect(() => {
    if (!whole) return;
    const mark = `${Date.now()}-${Math.random()}`;
    const marked = () => (window.history.state as { exploreSample?: string } | null)?.exploreSample === mark;
    window.history.pushState({ ...(window.history.state as object | null), exploreSample: mark }, "");
    const onPop = () => { if (!marked()) show(false); };
    window.addEventListener("popstate", onPop);
    return () => {
      window.removeEventListener("popstate", onPop);
      window.setTimeout(() => { if (marked() && !document.querySelector("[data-explore-sheet-whole]")) window.history.back(); }, 0);
    };
  }, [whole]);
  // ④ 직접 하실 일 — 작업 설명서의 손님 몫이 정본, 없으면 일감 시트 자료
  const self = steps.length ? steps : detail?.self ?? [];
  const instead = (detail?.soon?.instead ?? []).map((id) => EXPLORE_TASKS.find((item) => item.id === id)).filter((item): item is ExploreTask => Boolean(item && exploreStartHref(item)));
  return <dialog ref={ref} className={styles.sheet} aria-labelledby={titleId} data-explore-sheet={task.id}
    onCancel={(event) => { event.preventDefault(); if (whole) show(false); else onClose(); }}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className={styles.sheetInner}>
      <span className={styles.handle} aria-hidden="true" data-explore-handle="" />
      <div className={styles.sheetHead} data-whole={whole ? "" : undefined}>
        {whole ? <button type="button" className={styles.sheetBack} aria-label={EXPLORE_SHEET_TEXT.back} onClick={() => show(false)} data-explore-sheet-back=""><ChevronLeft size={24} strokeWidth={2} aria-hidden="true" /></button> : null}
        <h2 id={titleId} ref={titleRef} tabIndex={-1} className={styles.sheetTitle}>{task.title}{whole ? <> <i>{made?.masked ? EXPLORE_SHEET_TEXT.sampleTagMasked : EXPLORE_SHEET_TEXT.sampleTag}</i></> : null}</h2>
      </div>
      {whole && made ? <div ref={body} className={styles.sheetBody} data-explore-sheet-body="" data-explore-sheet-whole=""><TaskSampleTalk sample={made} /></div> : <div ref={body} className={styles.sheetBody} data-explore-sheet-body="">
        <p className={styles.sheetLine}>{task.line}</p>
        {!href && detail?.soon ? <section data-explore-sheet-why="">
          <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.soon}</h3>
          <p className={styles.sheetText}>{detail.soon.why}</p>
          {instead.length && onPick ? <>
            <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.instead}</h3>
            <ul className={styles.sheetAlts}>{instead.map((item) => <li key={item.id}>
              <button type="button" className={styles.sheetAlt} onClick={() => onPick(item)} data-explore-sheet-instead={item.id}>
                <span className={styles.sheetAltText}><b>{item.title}</b><small>{item.line}</small></span><ChevronRight size={18} strokeWidth={2} aria-hidden="true" />
              </button>
            </li>)}</ul>
          </> : null}
        </section> : null}
        {sample ? <a href={PUBLIC_SAMPLE.href[sample]} className={styles.sheetSample} data-explore-sheet-sample="">
          <span className={styles.sheetSampleHead}><b>{EXPLORE_SHEET_TEXT.sample} <i>{EXPLORE_SHEET_TEXT.sampleTag}</i></b><span>{EXPLORE_SHEET_TEXT.sampleOpen}<ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></span></span>
          <span className={styles.sheetPages} data-explore-sheet-pages="">{PUBLIC_SAMPLE.pages[sample].map((page) => <img key={page.src} {...page} alt="" decoding="async" />)}</span>
        </a> : made !== null ? <div className={styles.sheetMade} data-explore-sheet-made="" aria-busy={made ? undefined : true}>
          <span className={styles.sheetSampleHead}><b>{EXPLORE_SHEET_TEXT.sample} <i>{EXPLORE_SHEET_TEXT.sampleTag}</i></b><span>{EXPLORE_SHEET_TEXT.sampleOpen}<ChevronRight size={16} strokeWidth={2} aria-hidden="true" /></span></span>
          <div className={styles.sheetPaper} inert data-explore-paper="" data-explore-sheet-part={made ? "get" : undefined}>{made ? <TaskSampleResult sample={made} /> : null}</div>
          {made ? <button type="button" className={styles.sheetMadeOpen} aria-label={`${task.title} ${EXPLORE_SHEET_TEXT.sampleTag} ${EXPLORE_SHEET_TEXT.sampleOpen}`} onClick={() => show(true)} data-explore-sheet-sample="" /> : null}
        </div> : detail ? <>
          <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.get}</h3>
          <ul className={styles.sheetDots} data-explore-sheet-part="get">{detail.get.map((line) => <li key={line}>{line}</li>)}</ul>
        </> : null}
        <details className={styles.sheetMore} data-explore-sheet-more="">
          <summary>{EXPLORE_SHEET_TEXT.more}<ChevronDown size={18} strokeWidth={2} aria-hidden="true" /></summary>
          {detail ? <>
            <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.does}</h3>
            <ol className={styles.steps} data-explore-sheet-part="does">{detail.does.map((line, index) => <li key={line}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span>{line}</span></li>)}</ol>
            <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.bring}</h3>
            <ul className={styles.sheetDots} data-explore-sheet-part="bring">{detail.bring.map((line) => <li key={line}>{line}</li>)}</ul>
            <p className={styles.sheetNote}>{EXPLORE_SHEET_TEXT.bringNote}</p>
          </> : null}
          {self.length > 0 && <>
            <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.self}</h3>
            <ol className={styles.steps} data-explore-sheet-part="self">{self.map((step, index) => <li key={step}><span className={styles.stepNo} aria-hidden="true">{index + 1}</span><span>{step}</span></li>)}</ol>
          </>}
          <h3 className={styles.sheetSub}>{EXPLORE_SHEET_TEXT.tools}</h3>
          <ul className={styles.sheetTools} data-explore-sheet-part="tools">{task.tools.map((tool) => <li key={tool}><b>{EXPLORE_TOOLS[tool].label}</b><span>{EXPLORE_TOOL_LINE[tool]}</span></li>)}</ul>
        </details>
      </div>}
      <div className={styles.sheetFoot}>
        {href ? <a href={href} className={styles.sheetStart} onClick={() => onStart?.(task)} data-explore-sheet-start="">이 일 맡기기</a> : <span className={styles.sheetSoon} data-explore-sheet-soon="">준비 중</span>}
      </div>
    </div>
  </dialog>;
}
