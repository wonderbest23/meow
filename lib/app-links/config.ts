import { WORK_SCREEN_PATH } from "../notify-work/content";
import { APP_BUNDLE_ID } from "../push/config";

/*
 * 앱 링크(2026-12-06) — 메일 · 문자 · 다른 앱에서 누른 oneulstart.com 주소가 앱이 깔려 있으면 앱의 그 화면으로 열린다. 시험: scripts/app-links.test.ts
 * 근거: 참고 앱은 자기 사이트 주소 중 정해 둔 길만 앱이 받는다(명세 04 1-5 — 자동 확인 링크). 우리는 작업 알림이 가리키는 대화 화면(/plan/talk)만.
 *   아이폰: 유니버설 링크 — /.well-known/apple-app-site-association + 앱 권한 applinks:oneulstart.com
 *   안드로이드: 앱 링크 — /.well-known/assetlinks.json + 매니페스트 autoVerify. 앱 서명 지문(공개 값)은 워커 설정 ANDROID_APP_CERT_SHA256(쉼표로 여러 개)
 *     지문이 없으면 빈 목록 — 확인이 안 되므로 링크는 지금처럼 브라우저에서 열린다(안전한 기본값).
 */
export const APPLE_TEAM_ID = "79LFPKSH3X";
export const APP_LINK_PATHS = [WORK_SCREEN_PATH] as const;
export const ANDROID_CERT_ENV = "ANDROID_APP_CERT_SHA256";

export function appleAppSiteAssociation() {
  return {
    applinks: {
      details: [{ appIDs: [`${APPLE_TEAM_ID}.${APP_BUNDLE_ID}`], components: APP_LINK_PATHS.flatMap((path) => [{ "/": path, comment: "대화 화면" }, { "/": `${path}/*` }]) }],
    },
  };
}

const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;
export function assetLinks(env: Record<string, string | undefined> = process.env) {
  const prints = (env[ANDROID_CERT_ENV] ?? "").split(",").map((item) => item.trim().toUpperCase()).filter((item) => FINGERPRINT.test(item));
  if (!prints.length) return [];
  return [{ relation: ["delegate_permission/common.handle_all_urls"], target: { namespace: "android_app", package_name: APP_BUNDLE_ID, sha256_cert_fingerprints: prints } }];
}
