import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { syntheticPreviewEnabled } from "../../../lib/synthetic-preview";
import DeviceBrowserDemo from "./DeviceBrowserDemo";

export const metadata: Metadata = { title: "기기 안 브라우저 확인 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/*
 * 기기 안 브라우저 확인 화면 — 합성 미리보기 전용(운영에서는 404). 값은 모두 가짜다.
 *   ?fixture=agent · ?fixture=human  화면 틀만(앱 부품 없이) — PR 검사 scripts/ui-rules.mjs ⑮ 가 넘겨받기 화면 실측값 그대로인지 · 375/412px 넘침을 본다
 *   (주소만)                         앱(iOS 시뮬레이터) 안에서 처음부터 끝까지 한 바퀴 — 로컬 작업 서버(검증 전용 가짜 사이트 · 대본 두뇌)에 where:"device" 로 시작한다.
 *                                    스위치 DEVICE_BROWSER_ENABLED=1 · 운영자 계정일 때만 시작된다(lib/agent/remote/service.ts)
 */
export default async function DeviceBrowserPreview({ searchParams }: { searchParams: Promise<{ fixture?: string }> }) {
  if (!syntheticPreviewEnabled()) notFound();
  const { fixture } = await searchParams;
  return <DeviceBrowserDemo fixture={fixture === "agent" || fixture === "human" ? fixture : null} />;
}
