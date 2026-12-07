"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { oursVars } from "../../../lib/look/ours";
import { thinkingEnded, thinkingHead, thinkingOpenNext, type ThinkingState, type ThinkingView } from "../../../lib/talk/thinking";
import styles from "./thinking.module.css";

/*
 * 대화 안 '생각하는 중' 덩어리 — 그리기만 한다. 어디에 무엇을 그릴지는 lib/talk/thinking.ts(thinkingPlan)가 정한다(2026-12-06 사장님 결정: 진행은 대화 안에, GPT 처럼).
 *   머리 글(단추)   도는 중 '생각하는 중' · 끝나면 'N초 동안 생각함' · '멈춤 · N초' · '끝내지 못함 · N초' + 펼침 표시. 누르면 펼치고 접는다
 *   단계 목록       도는 동안 펼쳐져 지금 줄이 은은하게 반짝이고(확인을 기다리는 줄은 멈춤), 끝난 줄은 가라앉은 색. 끝나면 접힌다(접힌 것이 기본)
 * 생김새 값은 우리 것 표(lib/look/ours.json thinking) — 이 부품 CSS 에는 숫자 · 색이 없다.
 * 규칙 시험: scripts/talk-thinking.test.ts · scripts/ui-rules.d/thinking-in-chat.mjs
 */
export function TalkThinkingBlock({ view, toolUsed = false }: { view: ThinkingView; /** 이번 차례에 도구를 한 번이라도 썼나(앱 안 상태 activity_tool_used_local) */ toolUsed?: boolean }) {
  const [open, setOpen] = useState(() => thinkingOpenNext(false, null, view.state));
  const was = useRef<ThinkingState>(view.state);
  useEffect(() => { const before = was.current; was.current = view.state; setOpen((value) => thinkingOpenNext(value, before, view.state)); }, [view.state]);
  const ended = thinkingEnded(view.state), list = `thinking-${view.key}`;
  return <div className={styles.block} style={oursVars("thinking")} data-talk-thinking="" data-state={view.state} data-tool-used={toolUsed ? "" : undefined}>
    <button type="button" className={styles.head} aria-expanded={open} aria-controls={list} onClick={() => setOpen((value) => !value)} data-thinking-head="">
      <span>{thinkingHead(view)}</span><ChevronDown className={styles.chevron} aria-hidden="true" />
    </button>
    {open && <ol id={list} className={styles.list} data-thinking-lines="">
      {view.lines.map((line, index) => <li key={`${index}-${line.at}`} data-thinking-line="" data-current={!ended && index === view.lines.length - 1 ? "" : undefined}>{line.text}</li>)}
    </ol>}
  </div>;
}
