import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { cache } from "react";
import { agentIdentity } from "../../../../../lib/agent/remote/server";
import { readOpen } from "../../../../../lib/open/open-businesses";
import { OPEN_TEXT, openTitle, type OpenDetailView } from "../../../../../lib/open/open-config";
import { openDeps } from "../../../../../lib/open/open-server";
import { browseOpen } from "../../../../../lib/talk/gate";
import { talkPageGate } from "../../../../../lib/talk/server";
import OpenDetail from "./OpenDetail";

export const dynamic = "force-dynamic";

/* 사람들이 올린 사업 하나 — 찾아보기와 같은 문(로그인 전에도 본다). 스위치가 꺼져 있거나 내려간 사업이면 404(not-found.tsx) */
type Props = { params: Promise<{ id: string }> };
const load = cache(async (id: string): Promise<OpenDetailView | null> => {
  const result = await readOpen(await agentIdentity(), id, openDeps);
  return "business" in result.body ? result.body : null;
});
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await load((await params).id);
  return found ? { title: openTitle(found.business.name), description: found.business.line } : { title: openTitle(OPEN_TEXT.title) };
}
export default async function OpenDetailPage({ params }: Props) {
  if (!browseOpen(await talkPageGate())) notFound();
  const found = await load((await params).id);
  if (!found) notFound();
  return <OpenDetail first={found} />;
}
