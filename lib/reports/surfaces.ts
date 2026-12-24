/*
 * 다른 계정(또는 다른 사람)이 만든 내용이 보이는 면 — 표 한 곳. 스토어 심사 규칙: 그런 면마다 [신고]와 [막기](또는 숨기기) 진입점이 있다.
 * 규칙 시험 scripts/user-content-report.test.ts 가 이 표를 읽는다:
 *   ① entry 가 있는 줄 — 그 파일에 data-report-entry="<id>" 와 data-block-entry="<id>" 가 둘 다 있다
 *   ② entry 가 없는 줄 — 까닭(why)과, 그 까닭이 여전히 맞는지 보는 지킴(guard — 시험 안의 같은 이름 검사)이 있다
 *   ③ 찾는 글자(find)에 걸리는 화면 · 길 파일은 모두 어느 줄의 files 에 들어 있다 — 새 면이 생기면 이 표에 줄을 더해야 초록이 된다
 * 새 면을 만들면: 줄을 하나 더하고, 신고 시트(app/plan/people/ReportForm.tsx — 공개 홈페이지는 바닥글의 접는 칸)를 그 화면에 붙인다.
 */
export type UserContentSurface = {
  id: string;
  /** 무엇이 보이나 */
  what: string;
  /** 누가 만든 내용인가 — account 다른 계정 · visitor 계정 없는 방문자 · builtin 우리가 넣은 예시 · placeholder 아직 내용이 오가지 않는 자리 */
  source: "account" | "visitor" | "builtin" | "placeholder";
  /** 이 내용을 그리거나 내보내는 파일 */
  files: readonly string[];
  /** 신고 · 막기 진입점이 있는 파일(entry 가 없으면 why · guard 필수) */
  entry?: string;
  why?: string;
  guard?: string;
};

export const USER_CONTENT_SURFACES: ReadonlyArray<UserContentSurface> = [
  {
    id: "friend-request", what: "사람 탭 · 받은 친구 요청(상대가 적은 이름)", source: "account",
    files: ["app/plan/people/FriendsSection.tsx"], entry: "app/plan/people/FriendsSection.tsx",
  },
  {
    id: "friend", what: "사람 탭 · 친구 줄과 친구 시트(상대 이름)", source: "account",
    files: ["app/plan/people/FriendsSection.tsx"], entry: "app/plan/people/FriendsSection.tsx",
  },
  {
    id: "friend-invite", what: "친구 초대 링크를 연 화면(보낸 사람 이름)", source: "account",
    files: ["app/plan/people/add/AddFriend.tsx", "app/plan/people/add/page.tsx"], entry: "app/plan/people/add/AddFriend.tsx",
  },
  {
    id: "homepage", what: "다른 사장님이 공개한 홈페이지(/launch/주소 · 연결한 도메인)", source: "account",
    files: ["components/public-landing-client.tsx", "components/public-landing-report.tsx", "app/launch/[slug]/page.tsx", "app/customer-site/page.tsx"], entry: "components/public-landing-report.tsx",
  },
  {
    id: "share-card", what: "공개 홈페이지의 카톡 · 문자 카드 그림(가게 이름 · 한 줄 소개)", source: "account",
    files: ["app/api/public/share-card/[slug]/route.ts"],
    why: "그림 한 장이라 화면이 없다 — 누르면 그 홈페이지가 열리고, 신고 · 숨기기는 홈페이지 바닥글에 있다(homepage 줄)",
    guard: "share-card-is-homepage",
  },
  {
    id: "peer-agent-chat", what: "사람 탭 · 친구의 AI 와 대화", source: "placeholder",
    files: ["app/api/people/agent-chat/route.ts"],
    why: "아직 자리만 — 친구여도 501 '준비 중'이라 오가는 글이 없다. 여는 PR 에서 이 줄을 entry 가 있는 줄로 바꾼다",
    guard: "peer-agent-chat-closed",
  },
  {
    id: "showcase", what: "둘러보기 · 이런 사업은 어때요(사업 구경)", source: "builtin",
    files: ["app/plan/explore/ShowcaseSection.tsx", "app/plan/explore/showcase/[id]/ShowcaseDetail.tsx", "app/plan/explore/showcase/[id]/RewardPanel.tsx", "app/plan/explore/showcase/[id]/page.tsx"],
    why: "우리가 지어 넣은 예시 사업뿐 — 다른 계정이 올리는 길이 없고, 질문 · 반응은 이 기기에만 남는다. 실제 손님 사업을 싣는 PR 에서 entry 를 단다",
    guard: "showcase-builtin-only",
  },
  {
    id: "open-business", what: "사업 구경 › 사람들 — 다른 사장님이 올린 사업과 고칠 점", source: "account",
    files: ["app/plan/explore/OpenList.tsx", "app/plan/explore/use-open.ts", "app/plan/explore/open/[id]/OpenDetail.tsx", "app/plan/explore/open/[id]/page.tsx", "app/plan/explore/open/new/OpenForm.tsx", "app/plan/explore/open/new/page.tsx", "app/api/open/businesses/route.ts"], entry: "app/plan/explore/open/[id]/OpenDetail.tsx",
  },
  {
    id: "open-data", what: "열린 자료(글 · JSON · AI 연결)에 실리는 사람들 사업", source: "account",
    files: ["app/llms.txt/route.ts", "app/open/businesses.json/route.ts", "app/open/businesses/[id]/route.ts", "app/open/mcp/route.ts"],
    why: "화면이 아니라 글 파일이라 단추를 둘 수 없다 — 사업마다 신고 단추가 있는 화면 주소(page)를 함께 싣고, 신고로 가려진 사업은 여기서도 빠진다(담아 둔 답이 새로 고쳐지는 5분 남짓 안에)",
    guard: "open-data-links-to-page",
  },
  {
    id: "inquiries", what: "손님 문의(내 홈페이지 방문자가 남긴 글)", source: "visitor",
    // 내 채널의 응대 칸은 같은 문의를 한 줄씩 보여 주고 이 화면으로 보낸다(읽기만 · 답을 보내지 않는다)
    // 문의 답 초안 확인 화면(/dev/inquiry-reply)은 합성 미리보기 전용(운영 404) — 같은 문의 칸을 가짜 문의로 그린다
    files: ["app/plan/inquiries/page.tsx", "app/plan/my/channel/Inbox.tsx", "app/dev/inquiry-reply/InquiryReplyFixture.tsx"],
    why: "계정이 아닌 방문자가 사장님 한 사람에게 보낸 문의 — 다른 계정에 보이지 않고 막을 계정이 없다. 스팸은 '처리 완료'로 치운다",
    guard: "inquiries-visitor-only",
  },
];

/** 이 글자가 들어 있는 화면 · 길 파일은 다른 계정(사람)의 내용을 그린다 — 모두 표의 어느 줄 files 에 있어야 한다 */
export const USER_CONTENT_FIND: ReadonlyArray<{ what: string; pattern: RegExp }> = [
  { what: "친구 줄 · 친구 길", pattern: /FriendView|\/api\/people\/friends/ },
  { what: "공개 홈페이지 화면", pattern: /public-landing-client"/ },
  { what: "공개 홈페이지 그림", pattern: /share-card-png"/ },
  { what: "친구의 AI 와 대화", pattern: /peerAgentHandler|\/api\/people\/agent-chat/ },
  { what: "사업 구경 저장소", pattern: /showcase-store"/ },
  { what: "사람들이 올린 사업", pattern: /OpenBusinessView|OpenDetailView|OPEN_API|readOpen|openCatalog/ },
  { what: "손님 문의 글", pattern: /lead\.message/ },
];
/** 찾는 곳 — 화면 · 길 파일 */
export const USER_CONTENT_ROOTS = ["app", "components"] as const;
