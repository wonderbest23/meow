import type { MetadataRoute } from "next";
import { headers } from "next/headers";
import { customerSiteHost } from "../lib/landing/customer-host";

/*
 * 검색 로봇 안내 — 공개 화면(홈·약관·안내)만 열고, 로그인한 사람의 작업 화면·관리자·API 는 막는다.
 * 찾아보기(/plan/explore)는 로그인 없이 보는 화면이라 연다 — /plan 막기보다 긴 주소가 이긴다. 열린 자료(/open · /llms.txt)도 막지 않는다.
 * 손님 홈페이지(/launch/…, 손님 도메인)는 공개 화면이라 막지 않는다. 사이트맵은 그 주소 자신의 것만 알린다
 * (손님 도메인의 robots.txt 가 오늘창업 사이트맵을 가리키지 않게 — 손님 도메인의 사이트맵에는 손님 주소만 있다, app/sitemap.ts).
 */
export default async function robots(): Promise<MetadataRoute.Robots> {
  const customer = customerSiteHost((await headers()).get("x-forwarded-host") ?? (await headers()).get("host"));
  const host = ((await headers()).get("x-forwarded-host") ?? (await headers()).get("host") ?? "").toLowerCase().replace(/:\d+$/, "");
  const ours = host === "oneulstart.com" || host === "www.oneulstart.com";
  return {
    rules: { userAgent: "*", allow: ["/", "/plan/explore"], disallow: ["/api/", "/plan", "/account", "/admin", "/payment", "/dev"] },
    ...(ours ? { sitemap: "https://oneulstart.com/sitemap.xml" } : customer ? { sitemap: `https://${customer}/sitemap.xml` } : {}),
  };
}
