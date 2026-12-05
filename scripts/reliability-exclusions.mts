/*
 * 신뢰성 시험 목록(scripts/reliability-tests.mts) 밖에 두는 시험과 그 까닭 — 2026-12-05 감사 ④-3.
 * scripts/*.test.ts(x) 는 모두 목록에 있거나 여기에 까닭과 함께 있어야 한다(scripts/suite-list-complete.test.ts 가 본다).
 * 까닭은 '왜 PR 마다 돌지 않는지' 한 줄. 고쳐서 통과하면 여기서 지우고 목록에 넣는다.
 */
const NEEDS_SERVER = "실제 크롬 + 띄운 서버(puppeteer goto)가 있어야 돈다 — 신뢰성 시험은 서버 없이 돈다. 옛 계획서 · 홈 화면 시험이라 화면 규칙(ui-rules)으로 옮기지 않았다";
const STALE = (what: string) => `옛 기능 시험 — 그 뒤 제품이 바뀌어 기대값이 낡았다(${what}). 고치면 옛 동작을 되살리게 돼 목록 밖에 둔다 · 고칠지 지울지는 그 기능을 다시 손댈 때`;

export const EXCLUDED: Record<string, string> = {
  "account-experience": NEEDS_SERVER,
  "business-coach-ui": NEEDS_SERVER,
  "business-launch": NEEDS_SERVER,
  "document-workspace": NEEDS_SERVER,
  "home-product-preview": NEEDS_SERVER,
  "home-result-graphics": NEEDS_SERVER,
  "home-scroll-story": NEEDS_SERVER,
  "workspace-theme": NEEDS_SERVER,
  "llm-budget-postgres": "도커 Postgres(oneul-ledger-db) 컨테이너에 psql 로 붙는다 — CI · 신뢰성 시험에는 DB 가 없다",
  "brainwave-mobile": "tsx 로 불러오면 구문 오류(JSX 를 .tsx 로 못 읽는 옛 꼴) — 옛 동네 가게 화면 시험",
  "business-coach": "옛 상담 기능 시험 — 'server-only' 모듈을 그대로 불러와 서버 밖에서 멈춘다",
  "generation-queue": "단언은 모두 통과하지만 열린 타이머 때문에 끝나지 않아 60초 시간 초과로 떨어진다(옛 생성 대기열)",
  "llm-failover": "실제 시간 대기(재시도 간격)로 60초를 넘고 단언 하나가 옛 공급자 순서를 본다",
  "business-intake-entry-negation": STALE("옛 접수 질문표의 입력 확인 — 자율 채팅에서 질문표를 걷어냄 #585"),
  "business-intake-guidance": STALE("옛 접수 단계 'open' — 지금은 'prepare'"),
  "business-intake-stability": STALE("2026-12-05 돌려 봄: 6개 실패 — 5개는 계산 글에 '12개월 합계: 매출 …원' 줄이 없다(#419 2026-11-17 돈 계산을 '세 가지 경우' 꼴로 바꿈), 1개는 사업 후보 주의 문구 '확인 필요'(옛 문구). 퇴행 아님 — 계산 값 자체는 paid-report-quality 등 목록 안 시험이 본다"),
  "chat-entry-style": STALE("옛 첫 화면 보기 단추 초점 색 #3182f6"),
  "customer-center": STALE("옛 고객 센터 · 홈페이지 편집 꼴"),
  "home-copy": STALE("옛 첫 화면 문구 — 지금은 '내 말로 적으면 …'"),
  "home-result-preview-assets": STALE("옛 첫 화면 미리보기 그림 해시"),
  "llm-budget": STALE("2026-12-05 돌려 봄: 1개 실패 — 'openai 먼저 · anthropic 예비' 정책으로 접수 도움 작업을 돌리는데, 2026-09-27(188181bf)부터 모든 글 기능이 Claude 하나(singleTextProvider)라 정책의 openai 자리가 없어 작업이 'unavailable'. 나머지 비용 장부 단언(되돌림 · 재시작 · 가격 없음 닫힘)은 통과 — 퇴행 아님"),
  "owner-report-job": STALE("2026-12-05 돌려 봄: 3개 실패 — 모두 'AI 호출 1번' 단언이 2 로 떨어짐(#367 2026-11-14 가 적은 문장을 AI 로 읽는 호출을 더함). 그 단언만 빼고 돌리면 7개 모두 통과 — 알림 한 번 · 재실행 · 실패 때 알림 없음은 그대로라 퇴행 아님"),
  "plan-context": STALE("옛 계획서 장별 맥락 규칙"),
  "question-fallback": STALE("옛 분석 질문 묶음(pack)"),
};
