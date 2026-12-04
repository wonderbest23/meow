import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { TalkSideLogin } from "../../../../components/talk-side-screen";
import { artifactsOpen, artifactStore } from "../../../../lib/artifacts/server";
import { isArtifactId } from "../../../../lib/artifacts/store";
import { talkPageGate } from "../../../../lib/talk/server";
import MiniappScreen from "./MiniappScreen";

export const metadata: Metadata = { title: "미니앱 | 오늘창업" };
export const dynamic = "force-dynamic";

/*
 * 미니앱 화면 — 참고 앱 실측 12-8(기존 미니앱 화면): 대화 안 미니앱 카드 · 보관함 미니앱 줄을 누르면 온다.
 * 문은 보관함과 같다(자율 채팅 문 + 결과물 스위치 TALK_ARTIFACTS_ENABLED + 운영자). 남의 · 없는 번호 · 미니앱이 아닌 결과물은 없는 화면(404).
 * 내용(HTML · 저장 칸)은 서버에서 이 계정 것만 읽어 넘긴다 — 화면은 가둔 틀(components/miniapp-frame.tsx)에만 넣는다.
 */
export default async function MiniappPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const gate = await talkPageGate();
  if (!gate.ok) { if (gate.why === "login") return <TalkSideLogin title="미니앱" next={`/plan/miniapp/${encodeURIComponent(id)}`} />; notFound(); }
  if (!artifactsOpen(gate.operator) || !isArtifactId(id)) notFound();
  const store = artifactStore(), owner = gate.identity.ownerHash;
  const [found, version, state] = await Promise.all([store.read(owner, id), store.version(owner, id), store.readState(owner, id)].map((work) => work.catch(() => null))) as [Awaited<ReturnType<typeof store.read>>, Awaited<ReturnType<typeof store.version>>, Awaited<ReturnType<typeof store.readState>>];
  if (!found || found.summary.kind !== "miniapp" || version?.content.kind !== "miniapp") notFound();
  return <MiniappScreen id={id} title={found.summary.title} icon={found.summary.icon} planId={found.summary.planId} html={version.content.html} state={state?.state ?? {}} inTab={found.summary.inTab} />;
}
