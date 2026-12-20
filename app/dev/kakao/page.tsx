import type { Metadata } from "next";
import { notFound } from "next/navigation";
import theme from "../../../components/workspace-theme.module.css";
import { KAKAO_FIXTURE_TITLE } from "../../../lib/cs-kakao/fixture";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import KakaoFixture from "./KakaoFixture";

export const metadata: Metadata = { title: KAKAO_FIXTURE_TITLE, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 카카오톡 채널 문의 확인 화면 — 합성 미리보기 전용(운영에서는 404). 손님 문의 상세(app/plan/inquiries)와 같은 격자 안에 카카오 대화 칸을 상태마다 하나씩,
 * 홈페이지 편집기의 카카오 연결 칸을 상태마다 하나씩 놓는다. PR 검사 scripts/ui-rules.d/kakao.mjs 가 375 · 320px 에서 잰다. 값은 모두 가짜다(lib/cs-kakao/fixture.ts).
 * 틀은 톡톡 확인 화면(app/dev/talktalk)과 같다 — plan-ui · 작업 화면 테마, 테마 표식은 붙이지 않는다.
 */
export default function KakaoPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  return <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light">
    <KakaoFixture />
  </div>;
}
