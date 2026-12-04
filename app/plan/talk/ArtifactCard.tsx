import type { TalkArtifactCard } from "../../../lib/artifacts/types";
import styles from "./artifact-card.module.css";

/*
 * 대화 안 결과물 카드 — 미니앱만 참고 앱 실측 12-1-f 대로 그린다(값: lib/artifacts/measured.ts miniappCard · artifact-card.module.css).
 *   이모지 24 · 이름 16 · 오른쪽 끝 › — 설명 줄 없음. 누른 뒤의 미니앱 화면은 실측 대기라 아직 아무 데도 가지 않는다(aria-disabled).
 * 문서 · 그림 카드는 실측 대기 — 그리지 않는다(만든 것은 보관함에 쌓인다).
 * 규칙 시험: scripts/artifacts.test.ts · scripts/ui-rules.mjs ⑯
 */
export function ArtifactCard({ card }: { card: TalkArtifactCard }) {
  if (card.what !== "miniapp") return null;
  return <div className={styles.card} role="group" aria-label={card.title} aria-disabled="true" data-artifact-card="miniapp">
    <span className={styles.icon} aria-hidden="true" data-artifact-card-icon="">{card.icon ?? "📱"}</span>
    <b className={styles.title} data-artifact-card-title="">{card.title}</b>
    <svg className={styles.chevron} viewBox="0 0 4 6" aria-hidden="true" data-artifact-card-chevron=""><path d="M.6.6 3.4 3 .6 5.4" /></svg>
  </div>;
}
