import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { accountProtectionEnabled } from "../../../lib/account-protection";
import { safeNextPath } from "../../../lib/http/safe-next";
import { SecondFactor } from "./SecondFactor";

export const metadata: Metadata = { title: "2단계 인증 | 오늘창업", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

/* 로그인 2단계 코드 화면 — ACCOUNT_PROTECTION_ENABLED 일 때만(로그인 전이라 운영자 판별은 서버의 '코드 대기' 쿠키가 한다). next 는 우리 주소만(lib/http/safe-next.ts) */
export default async function SecondFactorPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  if (!accountProtectionEnabled()) notFound();
  return <SecondFactor next={safeNextPath((await searchParams).next) ?? "/plan"} />;
}
