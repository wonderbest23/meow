import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import ArtifactsFixture from "./ArtifactsFixture";

export const metadata: Metadata = { title: "결과물 확인 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 결과물 확인 화면 — 합성 미리보기 전용(운영에서는 404). PR 검사 scripts/ui-rules.mjs ⑭ 가 본다:
 *   ① 대화 안 미니앱 카드(참고 앱 실측 12-1-f)를 AI 말풍선 사이에 놓고 계산된 값을 실측과 견준다
 *   ② 미니앱 틀(components/miniapp-frame.tsx)에 '빠져나가 보는' 시험 앱을 띄운다 — 쿠키 · 부모 문서 · 바깥 요청 · 바깥 주소로 옮겨 가기가 모두 막히고 저장 칸 쓰기만 넘어오는지
 * 값은 모두 가짜다. 이 화면은 손님 화면이 아니다(미니앱 화면 생김새는 실측 대기).
 */
export default function ArtifactsPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  return <ArtifactsFixture />;
}
