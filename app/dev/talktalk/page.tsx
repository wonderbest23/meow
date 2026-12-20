import type { Metadata } from "next";
import { notFound } from "next/navigation";
import theme from "../../../components/workspace-theme.module.css";
import { TALK_FIXTURE_TITLE } from "../../../lib/cs-talktalk/fixture";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import TalkTalkFixture from "./TalkTalkFixture";

export const metadata: Metadata = { title: TALK_FIXTURE_TITLE, robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 네이버 톡톡 문의 확인 화면 — 합성 미리보기 전용(운영에서는 404). 손님 문의 상세(app/plan/inquiries)와 같은 격자 안에 톡톡 대화 칸을 상태마다 하나씩,
 * 홈페이지 편집기의 톡톡 연결 칸을 상태마다 하나씩 놓는다. PR 검사 scripts/ui-rules.d/talktalk.mjs 가 375 · 320px 에서 잰다. 값은 모두 가짜다(lib/cs-talktalk/fixture.ts).
 */
export default function TalkTalkPreview() {
  if (!syntheticPreviewEnabled()) notFound();
  // 두 칸 모두 /plan 안 화면(문의 상세 · 홈페이지 편집기)이라 /plan 과 같은 틀(plan-ui · 작업 화면 테마)에서 그린다(app/plan/layout.tsx) — 단추 모양이 실제와 같다.
  // 테마 표식(<html data-app-theme>)은 붙이지 않는다(scripts/rule-legal-look.test.ts L5 — /plan · /account 레이아웃만) — 어두운 화면 캡처는 캡처 쪽이 표식을 붙여 본다
  return <div className={`plan-ui ${theme.theme}`} data-workspace-theme="light">
    <TalkTalkFixture />
  </div>;
}
