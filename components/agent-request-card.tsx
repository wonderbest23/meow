"use client";

import { useState } from "react";
import type { AgentRequest, RequestAnswer } from "../lib/agent/run/requests";
import { AppButton } from "./app-button";
import styles from "./agent-request-card.module.css";

/*
 * 승인 요청 카드 — 에이전트가 손님에게 넘기는 일은 모두 이 부품 하나가 그린다(lib/agent/run/requests.ts 의 한 틀).
 *   login    화면에서 직접 로그인(다음부터 자동으로 로그인 묻기) · 휴대폰 앱에서 승인만 하는 일이면 [인증했어요] 하나
 *   otp      인증번호를 화면에 직접 넣은 뒤 [다 했어요]
 *   browser  화면 넘겨받기(보안문자 · 결제 · 최종 제출) 뒤 [다 했어요]
 *   approve  되돌리기 어려운 버튼 — [승인] [하지 않을래요]
 *   choice   보기 가운데 하나
 * 답은 한 모양({ action, optionId? })으로 한 길(onAnswer)로만 간다. 누르면 곧바로 '답함'으로 바뀌고, 서버가 받지 못했으면 되돌린 뒤 까닭 한 줄을 보인다.
 * 같은 답을 채팅에 말로 해도 된다("인증했어" · "응 해 줘") — 대화 AI 가 같은 길로 넘긴다. 그때는 작업 상태가 바뀌어 이 카드가 사라진다.
 * 이 부품은 손님이 화면에 넣은 글자를 모른다. 이 기기에 아무것도 남기지 않는다.
 */
export type AnswerResult = { ok: true } | { ok: false; why: string; /** 연결 문제 — 같은 답을 [다시 보내기]로 */ retry?: boolean };
const DONE_LINE = "확인하고 있어요";

export function AgentRequestCard({ request, onAnswer, doneLabel = "다 했어요", showMessage = true }: { request: AgentRequest; onAnswer(answer: RequestAnswer, saveLogin?: boolean): Promise<AnswerResult>; doneLabel?: string; /** 안내 글이 이미 위에 있으면(펼친 화면의 단계 안내) 한 줄을 겹쳐 보이지 않는다 */ showMessage?: boolean }) {
  const [sent, setSent] = useState<{ answer: RequestAnswer; line: string } | null>(null);
  const [why, setWhy] = useState("");
  /** 연결 문제로 못 보낸 답 — 단추가 [다시 보내기]가 되어 같은 답을 다시 보낸다 */
  const [again, setAgain] = useState<{ answer: RequestAnswer; line: string } | null>(null);
  const [saveLogin, setSaveLogin] = useState(false);

  async function send(answer: RequestAnswer, line: string) {
    if (sent) return;
    // 누르는 즉시 '답함' — 서버가 받지 못했으면 되돌리고 까닭을 보인다
    setSent({ answer, line }); setWhy(""); setAgain(null);
    const result = await onAnswer(answer, request.offerSave === true && saveLogin).catch((): AnswerResult => ({ ok: false, why: "연결이 고르지 않아 답을 전하지 못했어요. 다시 보내 주세요.", retry: true }));
    if (!result.ok) { setSent(null); setWhy(result.why); if (result.retry) setAgain({ answer, line }); }
  }

  const options = request.options ?? [];
  const yes = options.find((option) => option.id === "approve")?.label ?? "승인", no = options.find((option) => option.id === "decline")?.label ?? "하지 않을래요";
  const message = request.retry && request.kind !== "approve" && request.kind !== "choice" ? `아직 끝나지 않은 것 같아요. ${request.message}` : request.message;
  return <div className={styles.request} data-agent-request={request.kind} data-answered={sent ? "" : undefined}>
    {showMessage && <p className={styles.message}>{message}</p>}
    {sent ? <p className={styles.sent}>{sent.line}</p>
      : again ? <div className={styles.buttons}><AppButton variant="primary" size="small" onClick={() => void send(again.answer, again.line)} data-agent-answer="again">다시 보내기</AppButton></div>
      : request.kind === "approve" ? <div className={styles.buttons}>
          <AppButton variant="primary" size="small" onClick={() => void send({ action: "approve" }, `'${yes}'(으)로 답했어요`)} data-agent-answer="approve">{yes}</AppButton>
          <AppButton variant="secondary" size="small" onClick={() => void send({ action: "decline" }, "하지 않기로 했어요")} data-agent-answer="decline">{no}</AppButton>
        </div>
      : request.kind === "choice" ? <div className={styles.buttons}>
          {options.map((option) => <AppButton key={option.id} variant="secondary" size="small" onClick={() => void send({ action: "choose", optionId: option.id }, `'${option.label}'(으)로 골랐어요`)} data-agent-answer="choose">{option.label}</AppButton>)}
        </div>
      : <>
          {request.kind === "login" && request.offerSave && <label className={styles.save}><input type="checkbox" checked={saveLogin} onChange={(event) => setSaveLogin(event.target.checked)} /><span>다음부터 자동으로 로그인</span></label>}
          <AppButton variant="primary" className={request.screen ? styles.wide : undefined} size={request.screen ? undefined : "small"} onClick={() => void send({ action: "done" }, DONE_LINE)} data-agent-answer="done" data-agent-run-done={request.app ? "approve" : ""}>{doneLabel}</AppButton>
        </>}
    {why && <p className={styles.why} role="alert">{why}</p>}
  </div>;
}
