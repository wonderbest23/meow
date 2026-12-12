/*
 * 참고 앱 내장 도구 10종 ↔ 우리 도구 — 한 줄에 하나(저장소 밖 명세 05 §5, 앱 코드 사실: 그림 이름 `connection-builtin-*.png`).
 *   tool  이미 있는 우리 도구(lib/talk/tools.ts 도구 표의 이름)
 *   new   이 묶음에서 새로 만든 도구(lib/talk/builtin/tools.ts — 운영자 + 스위치 기본 꺼짐)
 *   pr    다른 작업이 맡은 것(그 PR 번호)
 * 참고 앱 도구가 무엇을 하는지는 이름 · 그림에서 읽은 것뿐이다(길찾기 · 주차는 명세에 [추정]) — 우리는 찾아보기만 하고, 예약 · 구매 · 글쓰기는 하지 않는다.
 * 도구 그림(파스텔 타일)은 연결 목록 화면에 보이는데 그 화면은 실측하지 못했다(명세 10 §2-7-5 · §12-12 — 열쇠 안내창에 막힘) → 그림은 실측 대기.
 * 규칙 시험: scripts/talk-builtin-tools.test.ts 1
 */
export type BuiltinRef = "browser" | "phone-call" | "scheduled-actions" | "documents" | "images" | "directions" | "weather" | "x-search" | "karrot-search" | "moduparking";
export type BuiltinOurs = { kind: "tool"; name: string } | { kind: "new"; name: string } | { kind: "pr"; pr: string; what: string };

export const REFERENCE_BUILTINS: ReadonlyArray<{ ref: BuiltinRef; meaning: string; ours: BuiltinOurs }> = [
  { ref: "browser", meaning: "서버 컴퓨터의 브라우저", ours: { kind: "tool", name: "start_work" } },
  { ref: "phone-call", meaning: "남에게 전화", ours: { kind: "tool", name: "contact_counterpart" } },
  { ref: "scheduled-actions", meaning: "예약 · 반복 작업", ours: { kind: "pr", pr: "#596", what: "예약 작업 · 실행 기록" } },
  { ref: "documents", meaning: "문서 · 페이지 만들기", ours: { kind: "pr", pr: "#595", what: "보관함 만들기 — 문서 · 미니앱" } },
  { ref: "images", meaning: "그림 만들기", ours: { kind: "pr", pr: "#595", what: "보관함 만들기 — 이미지" } },
  { ref: "directions", meaning: "길찾기(대중교통)", ours: { kind: "new", name: "directions" } },
  { ref: "weather", meaning: "날씨", ours: { kind: "new", name: "weather" } },
  { ref: "x-search", meaning: "X(트위터) 검색", ours: { kind: "new", name: "x_search" } },
  { ref: "karrot-search", meaning: "당근 매물 검색", ours: { kind: "new", name: "karrot_search" } },
  { ref: "moduparking", meaning: "주차장 찾기", ours: { kind: "new", name: "find_parking" } },
];
