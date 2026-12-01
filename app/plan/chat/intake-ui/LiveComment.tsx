"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChatSpeaker } from "./IntakePanels";
import styles from "../intake.module.css";

export type LiveCommentState = { text: string; streaming: boolean } | null;
/** 한마디를 기다리며 다음 질문을 붙잡는 최대 시간 — 넘으면 한마디가 아직 흘러도 질문을 보인다 */
export const LIVE_COMMENT_HOLD_MS = 8000;

/**
 * 첫 사업 설명에 대한 AI 참고 의견을 받아 온다(시험 기능). 서버가 꺼져 있거나(204) 실패하면
 * 아무것도 보여 주지 않는다 — 규격 질문 진행은 이 요청과 무관하게 계속된다.
 */
export function useLiveComment() {
  const [comment, setComment] = useState<LiveCommentState>(null);
  /*
   * 한마디가 다 나올 때까지 다음 질문을 잠깐 붙잡는다(holding) — 질문은 서버가 바로 주고 한마디는 AI 가 4~5초 뒤에 흘려,
   * 먼저 뜬 질문 위로 한마디가 끼어들었다(2026-12-01 사장님: 순서가 거꾸로). 실패 · 꺼짐(204)이면 바로 놓고, 늦어도 HOLD_MS 뒤에는 놓는다.
   */
  const [holding, setHolding] = useState(false);
  const controllerRef = useRef<AbortController | null>(null);

  const request = useCallback(async (text: string) => {
    controllerRef.current?.abort();
    const controller = new AbortController();
    controllerRef.current = controller;
    let received = "";
    setComment({ text: "", streaming: true }); setHolding(true);
    const release = window.setTimeout(() => { if (controllerRef.current === controller) setHolding(false); }, LIVE_COMMENT_HOLD_MS);
    try {
      const response = await fetch("/api/plan/chat/comment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
        signal: controller.signal,
      });
      if (response.status !== 200 || !response.body) throw new Error("LIVE_COMMENT_OFF");
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let event: { type?: string; text?: unknown };
          try { event = JSON.parse(line); } catch { continue; }
          if (event.type === "delta" && typeof event.text === "string") {
            received += event.text;
            setComment({ text: received, streaming: true });
          }
        }
      }
    } catch {
      if (controller.signal.aborted) { window.clearTimeout(release); return; }
    }
    window.clearTimeout(release);
    if (controllerRef.current === controller) { setComment(received.trim() ? { text: received.trim(), streaming: false } : null); setHolding(false); }
  }, []);

  const dismiss = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = null;
    setComment(null); setHolding(false);
  }, []);

  useEffect(() => () => controllerRef.current?.abort(), []);
  return { comment, request, dismiss, holding };
}

/*
 * AI 한마디는 따로 뜨는 '참고 의견' 상자가 아니라 진행자의 답장 말풍선으로 보인다(2026-11-28 사장님: 자체 모델 전까지는 AI 가 바로 답하는 게 맞다).
 * 글이 오기 전에는 입력 중 점, 오면 글자가 흘러나온다. 저장하지 않는 것은 그대로(대화 기록에 남지 않는다).
 */
export function LiveComment({ comment }: { comment: LiveCommentState; onDismiss?: () => void }) {
  if (!comment) return null;
  return <div className={styles.assistantMessage} data-live-reply aria-live="polite" aria-busy={comment.streaming}>
    <ChatSpeaker />
    {comment.text ? <p>{comment.text}{comment.streaming && <span className={styles.liveCaret} aria-hidden="true" />}</p> : <span className={styles.typingBubble} aria-label="답을 쓰고 있어요"><i /><i /><i /></span>}
  </div>;
}
