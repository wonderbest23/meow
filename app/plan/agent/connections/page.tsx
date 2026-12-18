import { redirect } from "next/navigation";
import { appsRedirectHref } from "../../../../lib/connect/apps-entry";

export const dynamic = "force-dynamic";

/*
 * 옛 주소(/plan/agent/connections) — 앱 · 서비스 연결 화면은 나 탭 › 앱 · 서비스 연결(/plan/my/apps) 하나다.
 * 이미 보낸 휴대폰 금고 알림(vault=transfer&id) · 대화 카드(from=talk · asked) · 실행판(planId) · 북마크가 살도록 주소 뒤의 값을 모두 들고 보낸다.
 * 규칙 시험: scripts/rule-apps-one-screen.test.ts
 */
export default async function LegacyConnectionsRedirect({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  redirect(appsRedirectHref(await searchParams));
}
