import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { agentIdentity } from "../../../../../lib/agent/remote/server";
import { readOpen } from "../../../../../lib/open/open-businesses";
import { OPEN_NEW_HREF, OPEN_TEXT, openEditHref, openLoginHref, openTitle } from "../../../../../lib/open/open-config";
import { openDeps, openPageOn } from "../../../../../lib/open/open-server";
import { browseOpen } from "../../../../../lib/talk/gate";
import { talkPageGate } from "../../../../../lib/talk/server";
import OpenForm from "./OpenForm";

export const metadata: Metadata = { title: openTitle(OPEN_TEXT.share) };
export const dynamic = "force-dynamic";

/* 내 사업 올리기 · 고치기(?edit=번호 — 올린 사람만). 로그인 전이면 로그인하고 이 화면으로 돌아온다 */
export default async function OpenNewPage({ searchParams }: { searchParams: Promise<{ edit?: string | string[] }> }) {
  if (!browseOpen(await talkPageGate()) || !(await openPageOn())) notFound();
  const { edit } = await searchParams, id = typeof edit === "string" ? edit : null, identity = await agentIdentity();
  if (!identity) redirect(openLoginHref(id ? openEditHref(id) : OPEN_NEW_HREF));
  if (!id) return <OpenForm />;
  const found = await readOpen(identity, id, openDeps);
  if (!("business" in found.body) || !found.body.business.mine) notFound();
  return <OpenForm business={found.body.business} />;
}
