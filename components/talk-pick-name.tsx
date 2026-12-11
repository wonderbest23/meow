import { PICK_TEXT } from "../lib/talk/compare";
import { PICK_TONE } from "../lib/talk/card-text";
import { boundText, boundTextWithTag, GAP_STYLE } from "./bound-text";
import { TalkBadge } from "./talk-badge";

/**
 * 줄 이름 + 믿을 수 있는 픽 알약 — 알약은 이름 줄 끝의 작은 종류 표(카드 · 모두 보기 같은 모양).
 * 이름 끝 낱말과 알약을 줄이 안 바뀌는 한 묶음으로 그려 알약만 홀로 다음 줄에 서지 않는다(끝 묶음이 넓으면 묶지 않고 알약이 다음 줄 첫머리 — 옆으로 넘치지 않게 · boundTextWithTag)
 */
export function PickName({ lead, name, pick, clip }: { lead: string; name: string; pick: boolean; /** 한 줄 … 자름 줄(사진 있는 상품 줄)이면 이름만 자르는 칸의 class — 알약은 자르지 않는다 */ clip?: string }) {
  // 생김새는 대화 배지 하나(components/talk-badge.tsx — 2026-12-12 토스식: 검정 알약 → 연한 파랑 둥근 네모, 종류는 card-text.json statusTone.pick)
  const tag = <TalkBadge tone={PICK_TONE} data-talk-compare-pick="">{PICK_TEXT.badge}</TalkBadge>;
  // 번호 글자 뒤 빈칸은 사이 빈칸 조각 — 이름 첫 묶음 앞 빈칸이 그냥 글 조각이면 iOS WebKit 에서 다음 줄 첫머리에 남는다(줄바꿈 묶기 15차 18)
  const gap = <span data-gap="" style={GAP_STYLE}>{" "}</span>;
  if (!pick) return <>{lead}{gap}{boundText(name)}</>;
  if (clip) return <><span className={clip}>{lead}{gap}{boundText(name)}</span>{tag}</>;
  return <>{lead}{gap}{boundTextWithTag(name, tag)}</>;
}
