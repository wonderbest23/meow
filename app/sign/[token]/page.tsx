import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { translator } from "../../../lib/i18n";
import { isSignToken } from "../../../lib/sign-link/domain";
import { signLinkDeps } from "../../../lib/sign-link/server";
import { peekLink } from "../../../lib/sign-link/service";
import SignView from "./SignView";

/*
 * 받은 사람의 서명 화면 — 로그인 없음(lib/sign-link). 스위치 꺼짐 · 틀린 · 지난 · 취소된 링크는 모두 같은 404(./not-found.tsx).
 * 검색에 안 잡히게(noindex) · 캐시 금지(동적) · Referrer 를 보내지 않게(no-referrer — 미들웨어도 같은 머리를 붙인다).
 * 열람 기록은 여기서 남기지 않는다 — 메신저 미리보기 로봇이 주소만 읽어도 '열람'이 되지 않게 화면 스크립트(SignView 의 view)에서.
 */
export const dynamic = "force-dynamic";
const tr = translator("ko");
export const metadata: Metadata = { title: tr("sign.title"), robots: { index: false, follow: false, nocache: true }, referrer: "no-referrer", openGraph: null, twitter: null };

export default async function SignPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!isSignToken(token)) notFound();
  const host = (await headers()).get("host");
  const deps = signLinkDeps(host ? `${host.startsWith("127.0.0.1") || host.startsWith("localhost") ? "http" : "https"}://${host}` : "https://oneulstart.com");
  if (!deps || (await peekLink(token, deps)) === "gone") notFound();
  return <SignView token={token} />;
}
