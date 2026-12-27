"use client";

import { Fragment, useEffect, useState } from "react";
import { Paperclip } from "lucide-react";
import { boundText } from "../../../components/bound-text";
import { DocBody } from "../../../components/talk-doc-viewer";
import { readTaskSample, sampleAnswer, type TaskSample } from "../../../lib/explore/task-sample";
import { boldOnce } from "../../../lib/talk/reply-style";
import { talkBubbles } from "../../../lib/talk/stream-events";
import styles from "./explore.module.css";

/*
 * 일감 예시 — 우리 대화에 실제로 맡겨 받은 결과(lib/explore/task-sample.ts)를 글 그대로 그린다(그림 파일이 아니다).
 *   시트 첫 화면  결과만(문서 또는 마지막 답) — 종이 한 장의 윗부분. 누르면 전체
 *   전체 보기    맡긴 말부터 결과까지 대화 그대로
 * 말풍선 나누기 · 굵게 한 번 · 줄바꿈 묶음은 대화 화면과 같은 함수를 쓴다.
 */
/** 예시를 받는다 — undefined: 받는 중 · null: 없음(시트는 '받는 것' 글로) */
export function useTaskSample(url: string | null): TaskSample | null | undefined {
  const [sample, setSample] = useState<TaskSample | null | undefined>(url ? undefined : null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    void fetch(url).then((res) => (res.ok ? res.json() : null)).then((raw) => { if (alive) setSample(readTaskSample(raw)); }).catch(() => { if (alive) setSample(null); });
    return () => { alive = false; };
  }, [url]);
  return sample;
}

function Answer({ text }: { text: string }) {
  return <>{talkBubbles(text, undefined, { keepBold: true }).map((bubble, index) => <p key={index} className={styles.sampleAi}>
    {boldOnce(bubble).map((piece, at) => (piece.bold ? <strong key={at}>{boundText(piece.text, "bubble")}</strong> : <Fragment key={at}>{boundText(piece.text, "bubble")}</Fragment>))}
  </p>)}</>;
}

/** 결과만 — 시트 첫 화면의 종이 한 장 */
export function TaskSampleResult({ sample }: { sample: TaskSample }) {
  return sample.doc ? <DocBody spec={sample.doc} tight /> : <div className={styles.sampleTalk}><Answer text={sampleAnswer(sample)} /></div>;
}

/** 맡긴 말부터 결과까지 */
export function TaskSampleTalk({ sample }: { sample: TaskSample }) {
  return <div className={styles.sampleTalk} data-explore-sample-talk="">
    {sample.turns.map((turn, index) => (turn.who === "ai" ? <Answer key={index} text={turn.text} /> : <Fragment key={index}>
      {turn.files?.map((name) => <p key={name} className={styles.sampleFile}><Paperclip size={14} strokeWidth={2} aria-hidden="true" />{name}</p>)}
      {turn.text ? <p className={styles.sampleMe}>{turn.text}</p> : null}
    </Fragment>))}
    {sample.doc ? <div className={styles.sampleDoc}><DocBody spec={sample.doc} /></div> : null}
  </div>;
}
