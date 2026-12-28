import styles from "./new-answer.module.css";

/*
 * 새 답 알약 — 위로 올려 읽는 동안 새 답이 오면 입력창 위 가운데(참고 앱 실측 10 §12-2 · 캡처 03-resend s_0027.1).
 * 흰 알약 + 얼굴(대화 상대 로고 — 머리줄과 같은 그림) + 답 첫머리 한 줄(넘치면 …). 누르면 맨 아래로(Talk.tsx latest). 뜨는 동안은 ∨ 원 자리를 대신한다.
 * 무엇을 쓸지는 lib/talk/new-answer.ts, 값은 new-answer.module.css 머리 주석(lib/measured/registry.json).
 */
export function TalkNewAnswer({ text, onOpen }: { text: string; onOpen: () => void }) {
  return <button type="button" className={styles.pill} onClick={onOpen} aria-label={`새 답변 보기: ${text}`} data-talk-new-answer="">
    <img src="/today-startup-mark-2026-128.webp" className={styles.face} alt="" />
    <span className={styles.text}>{text}</span>
  </button>;
}
