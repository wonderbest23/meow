/** 서버 브라우저 카드(components/agent-browser-card.tsx)의 경과 시간 m:ss — 시계가 뒤로 가도 0:00. 화면 부품 밖에 두어 시험이 CSS 없이 부른다 */
export function browserElapsed(since: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - since) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
