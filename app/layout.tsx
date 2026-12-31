import type { Metadata } from "next";
/* puck.css 는 바깥 글꼴 CSS 를 @import 해 모든 화면의 첫 표시를 막는다 — @import 없는 판 + 같은 글꼴 선언(puck-inter-font.css) */
import "@puckeditor/core/no-external.css";
import "./puck-inter-font.css";
import "./release-20260916.css";
/* 상담 단추·로그인 팝업 틀은 바로 그리고, 상담 창·로그인 폼 코드는 필요할 때 받는다(점검 r42-B 결정 1) */
import { LoginDialogHost } from "../components/login-dialog-host";
import { AuthLinkRescue } from "../components/auth-link-rescue";
/* 첫 대화 전 AI 국외 이전 동의 — AI 길로 가는 요청을 동의 전까지 붙잡고 카드를 띄운다(lib/consent/ai-consent-client.ts) */
import { AiConsentHost } from "../components/ai-consent/AiConsentHost";
import { SupportChatLauncher } from "../components/support-chat-launcher";
/* 앱(안드로이드) 뒤로 단추 — 열린 창부터 닫고, 없으면 앞 화면(lib/client/back-stack.ts) */
import { NativeBackButton } from "../components/native-back-button";
import { PressReset } from "../components/press-reset";
import { PAGE_FILES_BOOT_SCRIPT } from "../lib/client/page-files";
import { PHONE_FRAME_BOOT_SCRIPT } from "../lib/client/phone-frame";
import { sharedOpenGraph } from "./site-metadata";

const HOME_TITLE = "오늘창업 | 대화로 만드는 사업계획서와 홈페이지";
const HOME_SHARE_DESCRIPTION = "대화 → 사업계획서 → 홈페이지 → 유지보수까지 한 곳에서";

/*
 * 기본(홈) 제목·카드. 아이콘은 app/favicon.ico · icon.png · apple-icon.png 파일이 자동으로 붙는다.
 * 대표 주소(canonical)는 여기 두지 않는다 — 아래 모든 화면(손님 홈페이지 포함)이 물려받아 전부 홈을 가리키게 된다.
 * 트위터(X) 카드는 Next 가 openGraph 값으로 채운다 — 따로 두면 닫힌 손님 홈페이지(openGraph: null)까지 오늘창업 카드를 물려받는다.
 * 화면마다의 제목·대표 주소는 app/site-metadata.ts 의 pageMetadata 로 각 화면에서 정한다.
 */
export const metadata: Metadata = {
  metadataBase: new URL("https://oneulstart.com"),
  title: HOME_TITLE,
  description: "하려는 사업을 대화로 이야기하면 사업계획서를 만들고, 그 내용으로 홈페이지를 만들어 공개하고 관리까지 이어가는 오늘창업 서비스입니다.",
  openGraph: sharedOpenGraph(HOME_TITLE, HOME_SHARE_DESCRIPTION, "/"),
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    /* 로그인 뒤 화면은 그리기 전에 <html data-app-theme> 를 붙인다(components/app-theme.tsx) — 이 한 단계의 속성 차이만 넘긴다 */
    <html lang="ko" suppressHydrationWarning>
      {/*
        * 휴대폰 틀(lib/client/phone-frame.ts) — PC 로 열면 맨 위 문서는 틀만 그리고 같은 주소를 폭 430px iframe 으로 띄운다. 휴대폰 · 앱은 그대로.
        * 본문보다 먼저 돌아야 한다(틀을 그릴 때 맨 위 문서의 앱을 띄우지 않는다) — 그래서 <head> 에 둔다.
        * 그다음 줄(lib/client/page-files.ts) — 화면을 그리는 파일이 안 오면 깨진 화면을 가리고 조금 뒤 다시 연다. 틀만 그리는 문서에서는 돌지 않게 틀 다음에 둔다.
        */}
      <head><script dangerouslySetInnerHTML={{ __html: PHONE_FRAME_BOOT_SCRIPT }} /><script dangerouslySetInnerHTML={{ __html: PAGE_FILES_BOOT_SCRIPT }} /></head>
      <body>{children}<SupportChatLauncher /><LoginDialogHost /><AuthLinkRescue /><AiConsentHost /><NativeBackButton /><PressReset /></body>
    </html>
  );
}
