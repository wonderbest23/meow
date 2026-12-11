import Link from "next/link";
import type { SettingsLinkCard } from "../../../lib/agent/connection-settings";
import { cardFactLine } from "../../../lib/talk/card-text";
import styles from "./settings-card.module.css";

/*
 * 설정 여는 카드(R6) — AI 는 금고 · 권한 · 공개 범위를 바꾸지 못하고 이 카드만 낸다. 단추를 누르면 손님이 그 설정 화면에서 직접 바꾼다.
 * 대입: 참고 앱 연결 카드(명세 23 C-9 '연결 카드') = 승인 카드 실측(명세 09) 틀 — 흰 떠 있는 카드(surfaceChatCardElevated #FFF · shadowChatCard #000@0.1 r8 y1) · 안쪽 insetChatCard 14 ·
 *   제목 typeChatCardTitleLarge 15 medium · 한 줄 typeCaption 14 textSecondary(#000@0.5) · 주 단추 actionPrimary 캡슐(제안 단추 작은 판 높이 44 · 글 15 medium · 좌우 20, 명세 23 C-9).
 *   모서리는 승인 카드 실측 r28(명세 09 §5-1).
 */
export function TalkSettingsCard({ card }: { card: SettingsLinkCard }) {
  return <div className={styles.card} data-talk-card="settings" data-settings-target={card.target}>
    <p className={styles.title}>{card.title}</p>
    {/* 한 줄은 단추가 말하지 않는 사실일 때만(예: '맡긴 로그인은 직접 보고 지울 수 있어요.'는 [설정 열기]의 되풀이 — data/talk/card-text.json helper, 2026-12-11) */}
    {cardFactLine(card.line) ? <p className={styles.line}>{card.line}</p> : null}
    <Link className={styles.open} href={card.href} data-settings-open="">설정 열기</Link>
  </div>;
}
