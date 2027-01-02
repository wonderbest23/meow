import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Each suite runs in memory with credentials removed and external fetch disabled.
const suites = ["deck-job", "coach-deck-context", "coach-review-fallback", "llm", "llm-cache", "plan-section-service", "section-save-race", "document-edit", "document-table-roundtrip", "document-context", "coach-job-status", "plan-guest-persist", "plan-sync", "plan-account-linking", "plan-demo-store", "auth-session-input", "plan-cache-owner", "plan-quarantine-cache", "payment-security", "plan-payment-status", "business-hub", "business-journeys", "operating-records", "operating-analysis", "business-navigation", "launch-missions", "landing-from-plan", "plan-landing-chain", "landing-save", "landing-business-content"];
suites.push("synthetic-ai-budget", "admin-jobs", "llm-usage", "llm-alert", "failure-alerts", "llm-stability", "landing-publication");
suites.push("staging-safety", "amount-highlight", "missing-chapter", "account-alert-contact", "journey-alerts");
suites.push("prelaunch-db-safety");
suites.push("prelaunch-lifecycle-safety");
suites.push("nicepay-environment");
suites.push("nicepay-reconciliation");
suites.push("proposal-blueprint", "proposal-revision", "proposal-render", "proposal-generation");
suites.push("proposal-editor");
suites.push("proposal-rewrite");
suites.push("proposal-business");
suites.push("document-refresh");
suites.push("proposal-background");
suites.push("deck-export-state");
suites.push("landing-editor-async", "landing-source-update", "landing-lead-notifications", "document-editorial", "executive-summary");
suites.push("artifact-updates", "proposal-v3");
suites.push("artifact-update-matrix", "landing-image-crop");
suites.push("artifact-update-reservations");
suites.push("artifact-v3-operating");
suites.push("proposal-source-staleness");
suites.push("proposal-body-reader");
suites.push("business-intake-questions", "business-intake-core", "business-intake-extraction", "business-intake-service", "business-intake-context", "business-source-projection");
suites.push("business-intake-prepare", "business-intake-ui", "chat-timeline");
suites.push("ksic", "business-intake-coverage", "intake-estimate", "intake-scripted-journey", "ascii-worker-bundle", "share-bundle-parts", "auth-link-rescue", "plan-operating-and-units");
suites.push("intake-live-comment", "intake-answer-suggestions", "local-suggestions", "financial-engine-unify", "safe-next");
suites.push("platform-legal", "token-expiry", "intake-login", "launch-pricing", "plan-cost-cap", "fact-patch", "fact-highlight", "plan-eval", "cashflow-scenarios", "section-prompt-v3", "stream-usage", "operator-account", "design-normalize", "pending-sections", "review-keep-unresolved", "confirmed-name", "brainwave-business-render", "landing-ai-fill", "landing-contact-method", "landing-share-card", "landing-photo-library", "landing-themes", "llm-cost", "operating-homepage", "domain-purchase", "weekly-report", "customer-sms", "parallel-sections", "industry-playbooks", "business-types", "big-industry-paths", "marketing-kit", "plan-section-guard", "review-cache", "intake-amount-check");
suites.push("launch-notifications", "auth-email-confirmation");
suites.push("apple-iap", "apple-notifications", "google-play-iap");
suites.push("pay-guards");
suites.push("service-requests");
suites.push("public-data");
suites.push("domain-registrar");
suites.push("lead-retention");
suites.push("rule-inquiry-reply"); // 손님 문의 AI 답 초안(lib/cs-reply) — 가리기 · 민감 · 근거 · 초안 검사 · 흐름 · 한도 · 겹침 · 손님 쪽 길은 AI 코드 없음
suites.push("rule-kakao-channel"); // 카카오톡 채널 문의 받기(lib/cs-kakao) — 꺼짐 · 받는 길 검증(열쇠 · 헤더 값 · 봇) · 5초 답 모양 · 고르기(동의 단추 · 거절) · 친구 아님 · 키 봉인 · 남의 것 · 보내기 · 초안 · 가져오기 그래프 · 표
suites.push("rule-talktalk"); // 네이버 톡톡 문의 받기(lib/cs-talktalk) — 꺼짐 · 받는 길(나이 · 안내 · standby · 'AI 빼고' · 상담사 답) · 열쇠 봉인 · 남의 것 · 보내기 결과 · 초안 차례 · 말 · 가져오기 그래프 · 표
suites.push("rule-inquiry-sensitive"); // 민감한 문의 판별(lib/cs-reply/sensitive.ts) — 적대 대조 2차 15건 · 몸 부위 · 장기 · 병 이름 틀 · 오타 · 띄어 쓴 글자 · 영어 · 반려동물 주어 · 장소로 쓴 기관 이름
suites.push("rule-inquiry-flow"); // 문의 AI 답 초안 흐름 — 근거를 못 만들면 닫힘 · 손님이 본 안내 방식(알림 · 동의)대로 · 고친 글 지킴 · 처리방침 보유 기간 줄 · 자리 돌려줌 · 표 CHECK · 글 칸 높이
suites.push("rule-llm-thinking-room"); // 생각을 기본으로 하는 모델(Claude Haiku 5.5 포함)은 답 상한 위에 생각 몫 · effort — Haiku 4.x · Claude 3 만 빼고(lib/llm/complete.ts anthropicTakesEffort)
suites.push("schema-readiness");
suites.push("launch-scope");
suites.push("synthetic-preview");
suites.push("business-design");
suites.push("agent-recipes", "agent-service-brief", "agent-auto-fill", "agent-board", "agent-chat", "agent-offer", "agent-run", "agent-vault-sealed", "agent-claude-brain", "agent-remote", "agent-api", "agent-server", "agent-runner-drain", "agent-connections", "agent-vault-api", "agent-vault-log", "vault-access", "agent-connect-run", "agent-offices", "agent-identity");
suites.push("agent-open-switch", "agent-guest-nosave", "agent-live-isolation"); // 서버 브라우저 대행을 손님에게 여는 스위치 AGENT_OPEN_TO_ALL — 운영자 문 한 곳(lib/agent/remote/access.ts) · 꺼짐 = 지금과 같다 · 손님 실행은 작업 서버가 저장 금지(allowSave:false — 금고 없이 · saveLogin 무시) · 예약 실행은 따로 둔 문 · 시작 못 한 일은 하루 횟수에 안 셈 · 실시간 통로는 자기 작업 것만
suites.push("open-to-all-pairs"); // 모두에게 열기(*_OPEN_TO_ALL)가 켜진 기능은 주 값(…_ENABLED)도 켜짐 — wrangler.jsonc vars 짝 검사(2026-12-06 웹 검색 · 예약이 운영에서 꺼져 있던 버그)
suites.push("feature-switches-open"); // 막아 둔 손님 기능이 없게 — 스위치 한 표(ops/feature-switches.ts)와 운영 설정이 맞고, 운영자 조건은 허용 목록에만(2026-12-08 사장님 "막고있던 모든기능을 다 열어")
suites.push("open-all-signed-in", "open-to-all"); // open-to-all = 로그인한 계정은 운영자든 아니든 같은 문 · 같은 한도(코드 기본값, 2026-12-06 사장님 "그냥 오픈하라고") · 모두에게 열기 — 운영자에게만 보이던 문을 로그인한 모든 계정에게 한 스위치로 · 돈 · 한도 · 관리는 운영자만 · 문 목록 한 표(lib/access/feature-gates.ts) · 꺼지면 무변화(2026-12-06 사장님 "그냥 다 열어")
suites.push("business-facts", "business-facts-answer", "login-claim-empty-guest", "reply-suggestion-once");
suites.push("business-launch-shape");
suites.push("consult-reply", "homepage-design-carry");
suites.push("homepage-copy-coverage");
suites.push("document-render");
suites.push("online-store-plan");
suites.push("answer-number");
suites.push("operating-days");
suites.push("intake-reader");
suites.push("plan-account-switch");
suites.push("landing-idea-carry");
suites.push("studio-navigation", "route-loading");
suites.push("studio-plan-edit");
suites.push("journey-guides");
suites.push("owner-decisions-r39");
suites.push("owner-decisions-r40");
suites.push("ui-audit-r41a");
suites.push("owner-decisions-r41");
suites.push("ui-audit-r42a");
suites.push("speed-seo-r42b");
suites.push("owner-decisions-r42");
suites.push("landing-layout-seo-s3");
suites.push("font-scale-s1");
suites.push("plan-quality-q2");
suites.push("plan-quality-q3");
suites.push("measured-values-6");
suites.push("plan-quality-q4");
suites.push("plan-quality-q5");
suites.push("plan-quality-q6");
suites.push("plan-quality-q7");
suites.push("plan-quality-q8");
suites.push("plan-quality-q9");
suites.push("plan-quality-q10");
suites.push("first-steps");
suites.push("idea-understanding");
suites.push("sample-finished");
suites.push("status-badge");
suites.push("app-button");
suites.push("app-field");
suites.push("empty-state");
suites.push("settings-row");
suites.push("app-theme");
suites.push("site-trust-polish");
suites.push("guest-ai-budget");
suites.push("work-narration");
suites.push("philosophy-voice");
suites.push("owned-decisions", "said-choice", "meaningless-text", "chat-state-notices", "no-expert-mode");
suites.push("refund-notice", "refund-request-sms", "refund-partial-once");
suites.push("motion-guards");
suites.push("home-landing-rules");
suites.push("walkthrough-fixes");
suites.push("walkthrough-fixes-2");
suites.push("no-ai-rewrite");
suites.push("walkthrough-fixes-3");
suites.push("budget-open-range");
suites.push("food-sector-guess");
suites.push("guess-refit");
suites.push("rule-chip-roundtrip");
suites.push("ui-rules-folder");
suites.push("talk-engine", "talk-screen", "talk-no-questionnaire");
suites.push("talk-history");
suites.push("talk-memory");
suites.push("talk-plan-optional");
suites.push("talk-general-assistant"); // 범용 비서 — 사업으로 끌지 않기 · 계획서는 한 번 권하는 옵션 · 목표만으로 일 시작
suites.push("talk-business-special"); // 사업 특화 — 엉뚱한 말도 사업화 틀 세 칸 · 아이디어 셋 · 개선 대책 셋 · 계획서 권유는 대화당 한 번 · '그걸로' 하면 확인 카드
suites.push("rule-start-voice"); // 시작 말투(2026-12-22 사장님 '티 나지 않게, 자연스러운 프롬프트') — 지침 글만 잠근다: 사업 특화 표 마지막 줄로 한 번 · 이번 말에 묶임 · 금한 말 표 한 곳 · 지침에 든 문장 · 이웃 규칙 예문에 재촉 · 치켜세움 말 없음(실제 AI 답은 실제 AI 점검에서 본다)
suites.push("talk-latest-first"); // 이번 말 먼저 — 지난 일(만든 것 · 멈춘 일 · 기억의 다음 단계)은 참고 자료, 이번 말이 가리킬 때만 잇는다 · 인사엔 인사만(2026-12-07 운영 "Hi" → 앞 일 목록)
suites.push("approval-card");
suites.push("approval-values-hold", "approval-answer-flow"); // 승인한 값 그대로만 누른다(바뀌면 다시 묻는다 · 최종 제출 D4) · 카드 답 순서(곧바로 답함 · 실패면 되돌림 · 저절로 다시 보내지 않음) · 원본 링크 줄
suites.push("approval-after-press"); // 승인 뒤 맺음(누른 단추 + 결과 한 말풍선 · 카드는 원래 결과 링크 하나) · 승인한 카드 아래 [멈추기](엔진이 누르기 전이면 누르지 않고 한 줄 · 이미 눌렀으면 되돌릴 수 없다는 한 줄)
suites.push("rule-finished-run-card"); // 끝난 일(성공 · 실패 · 취소)의 넘겨받은 카드 = 빈 그림 상자 없음 · '만료됨 · 다시 열기' 없음 · 부제는 끝 상태 한 줄(실행 길 2 × 끝 3 × 그림 2 × 넘긴 때 2) — 2026-12-07 운영 장바구니 담기
suites.push("rule-card-screen-returns-to-talk"); // 대화 카드에서 연 화면은 닫으면(← · 팝업 닫기 · 연결 끝남) 그 대화로 · '할 수 있는 일' 줄은 카드의 부탁과 어긋나지 않는다 — 2026-12-07 운영 iOS 네이버 메일
suites.push("rule-queued-ask-visible"); // 줄에 선 부탁은 손님이 본다(AI 가 먼저 말해도 한 줄) · 지켜보지 않는 · 손님 손만 기다리는 앞 일은 거두고 새 일 · 로그인 화면을 떠나면 그 일을 거둔다 — 2026-12-07 운영
suites.push("rule-price-never-browser"); // 가격 · 업체 비교 부탁은 서버 브라우저(start_work)로 가지 않는다 — 코드가 가르고 find_priced_providers 로 돌려보낸다(계정 · 검색 · 앞 일 · 시작 주소 모든 칸) — 2026-12-09 손님 대화 점검 2차 13
suites.push("rule-blocked-turn-visible"); // 막힌 차례는 늘 보인다 — 카드는 보이는 말 아래 · 기다리는 앞 일 뒤 새 부탁은 한 줄 · 덜어 낸 옛 말은 다시 올려도 살아나지 않는다 — 2026-12-09 점검 2차 13→15
suites.push("rule-price-seed-sources"); // 가격 공개 페이지는 코드가 읽어 줄로 · 지역은 코드가 판정(시군구 → 없으면 시도 전체 '○○ 전체') · robots.txt · 페이지 상한 · 줄 셋 이하면 [모두 보기] 없음 — 2026-12-09 점검 2차
suites.push("rule-priced-without-search"); // 가격 찾기는 웹 검색에 매이지 않는다 — 검색을 못 하는 차례에도 가격 페이지 읽기 길은 돈다(2026-12-09 3차 점검: 검색 수를 다 쓴 계정에서 비교 카드 0)
suites.push("rule-trusted-pick"); // 믿을 수 있는 픽(2026-12-10 사장님) — 모든 업체 · 선택지 목록은 한 문(lib/providers/rank.ts): 저렴한 순 · 값이 같으면 후기 많은 순 · 견줄 수 없는 줄은 뒤 · 픽은 0 또는 1(조건 맞을 때만) · 이유는 사실만 · 후기는 출처 페이지의 수만 · 과장 말 없음 · 말풍선 한 문장은 픽이 있을 때만
suites.push("rule-card-text-plain"); // 대화 카드 글(2026-12-11 사장님 '쓸데없는 문구는 없어졌으면') — 제목 · 칸 · 단추를 되풀이하는 도움 문장 없음(data/talk/card-text.json) · 픽 알약은 이름 줄 끝(이유는 말풍선) · 상태는 제목 옆 작은 표
suites.push("rule-files-image-in-viewer"); // 모음함의 결과물 이미지 줄은 원본 파일 주소로 화면을 바꾸지 않고 앱 안 보기 창(ImageViewer)으로 연다 — 2026-12-12 운영 iOS(뒤로 · 닫기가 없어 앱을 꺼야 했다)
suites.push("rule-outbound-press-clears"); // 앱 밖으로 나갔다 돌아오면 눌린 모양이 남지 않는다(새 창 링크 · 화면 숨김 → 다음 손가락까지 누름 모양 끔) — 2026-12-07 운영 iOS 링크 카드
suites.push("rule-no-empty-reply"); // 할 말이 없는 차례는 화면에도 기록에도 아무것도 남기지 않는다 — 조용한 도구 결과(silent)는 엔진이 그 걸음 글을 거두고 닫는다 · '(답장 없음)' 같은 자리표시 · 빈 답은 판별 한 곳(lib/talk/no-reply.ts)으로 비우고 그리지 않는다 — 2026-12-07 운영
suites.push("rule-google-login-asks-account"); // 앱의 구글 로그인은 늘 계정 고르기를 띄운다(기억한 계정으로 묻지 않고 들어가지 않는다) — 2026-12-07 시뮬레이터
suites.push("rule-thinking-ends-with-turn"); // 끝났거나 멈춘 차례의 생각 줄은 진행형(…하는 중)으로 남지 않는다 — 손님 확인을 기다리는 카드가 떠 있어도 끝 상태 한 줄로 접힌다 — 2026-12-07 운영 연결 카드
suites.push("rule-stop-says-where"); // 멈춤 결과 · 도는 일 상태 줄은 그 일이 실제로 돈 곳(서버 · 휴대폰)과 실제로 한 일만, 모르면 장소 없이 · 한 문장 — 2026-12-07 운영 iOS 휴대폰 안 브라우저 일을 멈췄는데 '서버 화면을 닫았어요'
suites.push("rule-kept-picture-not-blank"); // 한 색 그림(빈 화면)은 기록으로 남기지 않는다 — 답한 승인 카드 · 끝난 브라우저 카드의 썸네일도 모음함 캡처도 판정(기기 다리와 같은 blankPixels)을 거친 그림만. 판정을 거친 꼴(ShownStill)은 고르기 한 곳에서만 — 2026-12-23 운영 모음함의 온통 흰 캡처
suites.push("rule-no-empty-preview"); // 일 카드 미리보기는 그림이 있을 때만 — 빈 자리는 실시간 화면이 오는 진행 중 서버 카드뿐, 휴대폰 일은 마지막으로 찍은 화면 또는 자리 없음 — 2026-12-07 운영 iOS 빈 흰 상자
suites.push("rule-dark-theme-colors"); // 어두운 테마에서 손님 화면(/plan · 고객센터 · 대화 카드)의 글자 · 바탕이 밝은 테마 값으로 남지 않는다(어두운 바탕에 검은 글자 · 흰 카드) — 2026-12-07 손님 375px 누르기
suites.push("rule-card-sheet-same-values"); // 대화의 작업 카드와 [넣을 내용 보기] 시트의 같은 칸은 같은 값 · 같은 짐작 — 두 곳 모두 한 함수(lib/agent/task-fields.ts)에서 읽는다 — 2026-12-07 사업자등록 상호 어긋남
suites.push("rule-answered-card-cells"); // 답한 승인 카드 단추 = (역할 × 고름) 네 칸 모두 실측 표 값 · 모양 조각은 누르는 쪽을 바꾸지 않는다(#674)
suites.push("rule-talk-steers-to-business"); // 벗어난 대화는 거절 없이 짧게 답하고 한 줄로 손님의 사업에 잇는다(지침 한 곳 · 한 번씩 · 싫으면 그만 · 인사와 맡긴 일은 벗어남이 아니다) · 대화는 무료(하루 한도) — 2026-12-07 사장님
suites.push("rule-client-abort-counts"); // 손님이 스스로 끊은 차례는 보인 글이 없어도 하루 대화 횟수를 돌려주지 않는다 — 돌려주는 것은 우리 쪽 실패뿐(24 칸) — 2026-12-07 점검 '보내고 바로 끊기' 한도 우회
suites.push("rule-call-end-says-why"); // 손님이 끊지 않았는데 통화가 끝나면 까닭 한 줄(표 하나 lib/voice/call-end-reason.ts — 서버 404 · 429 · 마이크 없음 · 권한 거절 · 소리 틀 · 받아쓰기 연결 실패 · 통화 중 끊김), 실패 화면은 손님이 닫을 때까지 — 2026-12-07 운영 iOS 시뮬레이터 말없이 닫힘
suites.push("rule-no-silent-press"); // 눌렀는데 아무 일도 안 하는 단추는 없다 — AI 동의 단계 [동의하고 시작] 8 칸 · 칸이 비면 칸 바로 아래 한 줄 + 빨간 동그라미(누를 때마다) · 동그라미 자체로도 체크 — 2026-12-07 운영 iOS
suites.push("rule-advertised-products-on-sale"); // 화면이 값과 함께 말하는 상품은 서버가 실제로 파는 상품뿐(판매 중 목록 lib/marketing/new-customer-offers.ts ↔ 결제 준비 길 · 손님 화면 전부) — 2026-12-07 점검 '도메인 구매까지 맡기면 29,900원'
suites.push("rule-press-any-focus"); // 말풍선 길게 누르기는 입력칸 초점과 상관없이 메뉴를 연다 — 떼기 · 취소 · 8px 넘게 움직임만 취소(벗어남은 취소 아님) · 누른 요소가 포인터를 붙잡는다(lib/talk/press-hold.ts 한 곳) — 2026-12-07 사이트 점검 A-41
suites.push("rule-stable-translator"); // 화면 글 함수(useT)는 언어가 같으면 같은 함수 — 그리기마다 새 함수면 훅 의존에 넣은 부품이 끝없이 다시 돈다(2026-12-09 관리자 신청 목록 불러오기 되풀이)
suites.push("rule-menu-send-on-talk"); // 메뉴 항목은 지금 대화 탭에 있어도 같은 일을 한다 — 적기 + 알림, 대화 화면은 열 때와 알림마다 꺼낸다 · 옛 주소 링크(계획서 · 홈페이지)도 같은 길(goTalkAction 하나) — 2026-12-07 사이트 점검 A-46 · 48 · 49
suites.push("rule-no-studio-links"); // 손님 화면(대화 틀 · 첫 화면 · 로그인)의 링크 · 이동은 옛 스튜디오(/plan/studio · chat · document · homepage)로 가지 않는다 — 예외는 이름과 까닭 — 2026-12-07 사이트 점검 A-2 · 48 · 49
suites.push("home-input-to-talk"); // 첫 화면 입력칸 · 시작 단추에서 쓴 말은 대화 탭(/plan/talk)의 첫 마디 — 주소에 글을 싣지 않고 이 탭 세션 저장소로 · 한 번만 · 5분 — 2026-12-08 사이트 점검(옛 작업실로 감)
suites.push("rule-voice-connect-limit"); // 음성 대화 '연결 중…'은 시간 제한(VOICE_CONNECT_LIMIT_MS 한 곳) 뒤 까닭 한 줄과 함께 끝난다 — 마이크 권한 창에 답하지 않아도 끝없이 돌지 않는다 · 늦게 열린 연결은 닫는다 — 2026-12-08 사이트 점검
suites.push("rule-talk-text-scales"); // 375px · 글자 200%에서 대화 · 로그인이 잘리거나 넘치지 않는다 — 대화 CSS 글자는 rem(높이 고정 칸만 이름 붙인 예외) · 로그인 링크 · SNS 단추 줄바꿈 · 빈 입력창은 늘 한 줄 — 2026-12-07 사이트 점검 A-61 · 62
suites.push("talk-cards", "talk-card-parts");
suites.push("talk-live-order"); // 실시간으로 그린 순서 = 다시 읽은 순서 — 답한 카드가 기록에 들어갈 때까지 결과 차례를 맡아 두고, 넣는 그 순간 서버에 올린다(2026-12-07 운영 iOS: 승인 카드 [취소] 뒤 AI 답이 카드 위에)
suites.push("voice-core", "talk-voice-phone");
suites.push("rule-dictation-bar"); // 받아쓰기는 누른 순간부터 끝까지 듣는지 보인다 — 여는 중 · 듣는 중 · 안 들림 · 마무리, ✓ 는 끝말을 기다리고 ✕ 는 원래 글로, 듣는 동안 대화 칸은 쉰다 — 2026-12-25 사장님
suites.push("voice-call-screen", "room-mute");
suites.push("rule-voice-vendors-wired"); // 음성 업체 연결 — 요청 모양은 공식 문서 그대로(가짜 fetch) · 진짜 열쇠는 서버에만(Soniox 짧은 열쇠 · ElevenLabs 서버 길) · LiveKit JWT 서명 검증 · 업체 길은 같은 문 + 시작 표 + 통화당 상한 · 꺼지면 응답 · 화면 그대로(2026-12-07)
suites.push("talk-builtin-tools");
suites.push("notify-work", "notify-work-wired", "notice-rules", "notice-sync", "client-server-only");
suites.push("notice-table"); // 알림 자료 표 한 곳 · 틀 셋 · 기본 줄 · 손님 차례 단추 · 앱 밖 연결 자리(스위치 꺼짐)
suites.push("rule-ai-status-sms"); // Claude 크레딧 · 열쇠가 막히면 사장님께 문자(2026-12-25)
suites.push("rule-guest-first-use"); // 처음 온 사람이 막다른 길에 서지 않는다(2026-12-25)
suites.push("explore-tasks", "prefs-autonomy", "settings-menu", "settings-store");
suites.push("usage-period");
suites.push("talk-daily-limit"); // 대화 하루 한도 — 새벽 4시 창 · 꼭 N 번 · 띠 단추 · 새 표 하나(TALK_DAILY_LIMIT_ENABLED 기본 꺼짐)
suites.push("measured-values-2"); // 내 설정 · AI 동의 실측 값(14 X-09 · X-17 · Y-42)
suites.push("open-businesses", "open-text", "open-catalog"); // 사람들 사업(올리기 · 고칠 점 · 가져와서 고치기 · 신고) · 열린 자료와 AI 연결(MCP) — 2026-12-25 사장님 "사람들끼리 사업공유하고 개선도쉽게 … 개방적인 플랫폼"
suites.push("explore-taste", "startup-hub", "rule-editorial-look"); // 새 모양(2026-12-25 사장님 "AI특유 슬롭 디자인쓰지말고 … 그걸로 다바꿔") · 창업 정보의 출처 · 날짜 · 정보만 · 이 기기에서만 배우는 맞춤 순서
suites.push("explore-easy"); // 찾아보기 첫 화면에서 고를 것은 다섯까지(2026-12-25)
suites.push("explore-showcase", "explore-reward-only"); // explore-crowdfund 는 2026-12-09 투자형 기능을 지우며 함께 지웠다(보상형에 맞는 규칙은 explore-reward-only 로 옮김)
suites.push("measured-values-4"); // 로그인 안내 · 사람 탭 실측 값(14 X-20 · X-21 · Y-47 · Y-55)
suites.push("work-parts");
suites.push("talk-explore-start", "talk-work-tool", "documents-requirements");
suites.push("agent-general", "talk-general", "talk-flow", "talk-send");
suites.push("talk-frame-measured", "five-tabs-measured", "person-profile");
suites.push("talk-compare-card");
suites.push("talk-extras", "talk-extras-2");
suites.push("status-words"); // 상태 한 줄 = 참고 앱 실측 다섯 가지(명세 16)
suites.push("talk-frame-measured", "five-tabs-measured");
suites.push("bidi-names");
suites.push("measured-values");
suites.push("talk-cards-rest");
suites.push("agent-autonomy");
suites.push("connection-settings", "account-protection");
suites.push("agent-handover");
suites.push("agent-live-input");
suites.push("agent-trackpad");
suites.push("agent-live-frames");
suites.push("measured-values-5"); // 사업 구경 실측 값(14 X-14 · X-15 · X-16)
suites.push("frame-vocabulary"); // 틀 안 화면은 틀 부품만(색 · 글자 · 모서리 · 테두리 판 · 예전 부품)
suites.push("agent-live-rtc");
suites.push("agent-payment-guard");
suites.push("phone-frame");
suites.push("ai-transfer-consent");
suites.push("ai-consent-at-signup");
suites.push("ai-consent-step"); // 동의 단계 — 대화 화면 위 시트 대신 로그인 직후 한 화면(2026-12-06)
suites.push("sheet-open-top"); // 아래에서 올라오는 시트 전부가 열린 모양 규칙(scripts/ui-rules.d/sheet-open-top.mjs) 표에 있다
suites.push("talk-entry");
suites.push("connect-mcp");
suites.push("integrations-connect", "integrations-send"); // 문자 · 알림톡 · 전자서명 열쇠 연결과 보내기(가짜 업체 — 실제 업체 · AI 0)
suites.push("apply-request"); // 신청(사무실 계약 · 세무사 상담) — 칸 표 한 곳 · 필수 칸 · 동의 둘 · 금지 칸 / 낱말 · 꺼짐 = 변화 없음 · 기록 · 문자에 이름 / 전화 없음 · 하루 한도 · 두 번 눌러도 한 건 · 휴대폰 꼴 · 상태는 운영자만(AI · 문자 0)
suites.push("sign-link"); // 자체 서명 링크 — 토큰 해시만 · 같은 404 · 한 번만 · 문서 지문 · 서명본 = 원본 + 확인서 · 스위치 꺼짐 = 예전 그대로(업체 · AI 0)
suites.push("account-consents"); // 내 계정 › 동의 표(종류 × 상태 × 바꾼 때) — 끄면 광고 알림 · 진행 단계 문자 · AI 길이 실제로 멈춘다 · 계정 정보는 가진 값만(2026-12-06)
suites.push("ref-look-me-login-loading"); // 내 계정 · 로그인 · 불러오는 중 — 참고 앱 모양 한 벌(값은 실측 표에서, 2026-12-06)
suites.push("app-push", "phone-vault", "push-shared-table", "app-device", "native-caller-gate"); // 앱 부품은 앱이 받아 주는 출처에서만
suites.push("portal-tokens"); // 포털 화면은 색 토큰을 입는다(앱 알림 묻기 화면이 투명하게 떴던 일)
suites.push("app-push", "phone-vault", "push-shared-table", "native-caller-gate"); // 앱 부품은 앱이 받아 주는 출처에서만
suites.push("push-room-fields");
suites.push("phone-vault-transfer");
suites.push("alerts-off-notice", "vault-access-line");
suites.push("no-competitor-name");
// 앱 상태 표시줄 · 홈 막대 자리 색 = 화면 바탕(lib/client/screen-backdrop.ts)
suites.push("screen-backdrop");
suites.push("talk-error-shape");
suites.push("talk-fail-table"); // 대화 실패 표 한 곳 — 모든 오류 코드 · AI 실패 이름이 표에, 표에 없는 것은 기본 줄, 서버 글은 검사 뒤에만, 다음 행동(저절로 다시 · 이어서 · 칩 없음)
suites.push("talk-reply-style");
suites.push("talk-schedules", "talk-offers", "web-push");
suites.push("artifacts", "artifacts-archive");
suites.push("account-security");
suites.push("app-prefs");
suites.push("explore-reference-board");
suites.push("character");
suites.push("social");
suites.push("artifacts");
suites.push("blocked-site-fallback");
suites.push("compare-tasks");
suites.push("migration-uniqueness");
suites.push("device-browser");
suites.push("talk-blocked-continue"); // 목표만으로 시작 · 막히면 휴대폰 안 브라우저로 · 다른 길 먼저 · 숨긴 채 상태 한 줄 · 대처 규칙 일곱
suites.push("talk-request-card");
suites.push("agent-session-ready");
suites.push("talk-live-events");
suites.push("talk-handoff");
suites.push("entry-gate");
suites.push("play-stats");
// 앱 자동 시험 장치(scripts/app-e2e/run.sh)의 규칙 — 아이폰 · 안드로이드 같은 단계, 결과 표, 시험 빌드는 복사본만 · 내려받기 없음
suites.push("app-e2e");
suites.push("talk-stream");
suites.push("talk-finish");
suites.push("talk-switches-on"); // 운영에서 켠 끝까지 모드 · 대화 카드 스위치 — vars 켜짐 · 짝(서버 기록) · 새 표 없음 · 끊긴 답을 서버가 끝까지 · 배포 뒤 데우기(2026-12-07)
suites.push("talk-web-search", "talk-web-search-cost"); // 웹 검색 값이 사용량 기록 · 비용 상한에 잡힌다 · 손님 문(두 스위치) · 하루 검색 수 상한 · 도구 있을 때만 지침 한 줄
suites.push("talk-web-search-first"); // 사실 질문은 웹 검색(일 시작 없음) + 깨끗한 출처 줄 · 사이트 일은 일 시작 · 스위치 꺼짐이면 그대로(가짜 AI 대본)
suites.push("intro-site-measured");
suites.push("screen-rules-load"); // 화면 규칙 파일이 모두 읽힌다(합치기로 생긴 같은 import 두 줄 등)
suites.push("hero-swipe"); // 밀어 여는 첫 화면 — 갇히지 않음 · 한 번만 · 겹치지 않음 · 대체 그림 · 숨으면 멈춤 · 느린 기기
suites.push("first-loading"); // 첫 로딩은 한 모양(2026-12-07 사장님 '홈페이지처럼 나사 배경으로') — 모든 loading.tsx 는 자기 돌림표 없이 공용 부품 · 앱 첫 로딩 = FirstLoading(그림 하나가 로고 둘레를 돈다 · 별 몇 점 · 로고 — 2026-12-08 사장님 '우주 속으로 게이지가 돌아가는 느낌') · 움직이는 층은 모두 움직임 줄이기에서 멈춤 · 값은 우리 것 표 · 움직임 줄이기 · 가벼운 그림 · 앱 껍데기 시작 화면도 같은 값
suites.push("web-app-only");
suites.push("vault-info");
suites.push("connect-apps");
suites.push("agent-vault-login");
suites.push("vault-login-other-way"); // 로그인 카드에는 아이디 · 비밀번호 말고 직접 로그인하는 길이 늘 하나 — '다른 방법' 줄 → 같은 요청을 화면 넘겨받기(AI 0번) · 소셜 화면은 단추 카드(안 읽히면 넘겨받기) · [다 했어요] 뒤 이어짐(가짜 사이트)
suites.push("login-card-social-buttons"); // 로그인 화면의 소셜 단추를 카드 아래 이름 그대로 — 누르면 보기 번호만 가고 엔진이 그 단추를 누른다(AI 0번 · 실린 보기만) · 넘어간 화면은 그 사이트 금고 카드(연결 · 맡긴 일) · 보안문자는 화면 · 앱 승인은 표의 카드
suites.push("db-client-write-lockdown"); // 손님 역할의 DB 쓰기 정책 0 · projects 쓰기 권한 거둠 · 앱은 운영 키로만
suites.push("no-secrets"); // 민감값 검사는 시각 숫자에 낀 우연 일치로 떨어지지 않는다(scripts/lib/no-secrets.ts)
suites.push("retention-purge");
suites.push("rule-morning-brief"); // 아침 챙김 — 꺼져 있으면 저장소 0번 · 0개면 말 없음 · 하루 한 번(동시에 돌아도) · 줄마다 저장된 줄 · 많아야 5줄 급한 순서 · 알림 끈 계정은 건너뜀 · 손님 글 규칙 · AI 를 부르지 않는다
suites.push("erase-rows");
suites.push("talk-seq");
suites.push("reference-rules-guards"); // 참고 앱 규칙 표(lib/rules/reference-rules.json) — ✅ 줄은 행동 시험이 지키고, ⚠ · ❌ 수는 기준표보다 늘 수 없다(2026-12-05 사장님: 뼈대를 우리도)
suites.push("measured-registry", "measured-coverage"); // 참고 앱 실측 값 한 곳(lib/measured/registry.json) · 시험이 표 대신 숫자를 새로 적지 않는다(2026-12-05 사장님 규칙)
suites.push("price-single-source", "daily-usage", "free-homepage-gates"); // 가격은 가격표(lib/payments/domain.ts) 한 곳에서만 · 정가 줄긋기 · 할인 표시 없음(2026-12-05 가격 개편)
suites.push("capacitor-plugin-methods"); // 앱 부품 메서드 이름이 자바 · 코틀린 예약어가 아니다 · 웹이 부르는 메서드는 모든 기기에 있다(2026-12-05 goto 로 안드로이드 빌드 실패)
suites.push("i18n-foundation"); // 언어 5개 바탕 — 번역 표 다섯 개 · 고르는 순서 · 스위치 · 화면에 한국어 직접 적기는 줄어들기만(scripts/i18n/korean-literals-baseline.json)
suites.push("back-stack"); // 안드로이드 뒤로 단추 — 듣개 한 곳 · Esc 로 닫히는 창은 모두 뒤로 표에(2026-12-05 뒤로 누르면 앱이 꺼짐)
suites.push("people-ideas"); // 사람 탭 · 직원 연결 아이디어 시안 — 꺼져 있으면 변화 없음 · 목록 한 곳 · 서버 없음 · 잰 값 대입(2026-12-06)
suites.push("staff-map"); // 직원 연결 1단계 일 지도 — 원문 · 주소 · 전화 · 이름 없음 · 꺼짐 = 변화 없음 · AI 호출 상한 · 읽기 전용 · 알림 9할 메일함(2026-12-06)
suites.push("people-friends"); // 친구 · 사람별 공개 범위 · 한 사람 막기 — 꺼짐 = 변화 없음 · 한 표 · 요청 · 수락 · 막기 · 남의 AI 대화는 자리만 · 계정 값 없음 · 새 표 하나(2026-12-06)
suites.push("user-content-report"); // 신고 · 차단 — 다른 계정(사람)의 내용이 보이는 면마다 신고 · 막기 진입점(lib/reports/surfaces.ts 표 한 곳) · 신고하면 막힌다 · 표가 없어도 메일 · 기록으로 접수(2026-12-08)
suites.push("staff-learn"); // 직원 연결 2단계 보여 주며 가르치기 — 이름만 적는 기록(좌표 · 그림 · 비밀 칸 값 · 붙여 넣은 글 없음) · 작업 서버 learn(AI 0) · 코드 초안 · 마지막 문 · 사람이 눌러야 확정(2026-12-06)
suites.push("run-watch", "talk-work-once"); // 맡긴 일 — 알림 · 실시간 통로 없이도 진행 한 줄과 결과가 온다 · 도는 일이 있으면 새 일을 시작하지 않는다(2026-12-06 운영: 결과가 안 오고 같은 일이 두 번)
suites.push("talk-quiet-while-working"); // 도는 일을 시작시킨 말을 또 보내면 AI 를 부르지 않고 빈 차례(2026-12-06 운영: 같은 부탁에 "진행 중이에요" 답이 왔다)
suites.push("talk-mid-change"); // 도는 중 조건을 바꾸면 앞 일을 조용히 거두고 바뀐 조건으로 하나만 다시 — 한 계정에 일 하나 · 거둔 일 결과 · '멈췄어요' 없음(2026-12-06 참고 앱 행동 측정 상황 5)
suites.push("talk-work-line"); // 일 줄 관문 하나(lib/talk/work-line.ts) — 시작 · 줄 · 조용히 셋뿐(버림 없음) · 한 말에 일 여러 개면 하나 시작 + 나머지는 목표 문장만 순서대로 줄 · 지켜보지 않는 일 뒤 부탁도 줄 + 한 줄 · change_work 도 같은 관문(2026-12-06)
suites.push("talk-work-line-keep"); // 줄 선 부탁은 대화 기록에서 나온다(lib/talk/work-line-keep.ts) — 기기 · 서버 · 요청 · 합치기 모든 길에서 줄 항목 · 다시 보낸 열쇠가 남고, 서버가 끝까지 한 차례도 meta 에 적고(meta 2048바이트 안), 닫았다 열면 안 간 것만 한 번 다시 간다(2026-12-06)
suites.push("composer-keeps-typing"); // 입력칸 안 단추(첨부 · 받아쓰기 · 보내기)를 눌러도 글 칸 초점을 지킨다 — 글쇠판이 내려가며 누름이 빗나가 보내기가 한 번에 안 되던 버그의 일반 규칙(2026-12-06)
suites.push("talk-result-cards"); // 맡긴 일의 최종 답 — 표 카드 → 맺음 글, 방문 주소는 어디에도 없음 · 표 값은 결과 글에 있는 것만 · 표가 없으면 결과 글로 내려앉기(2026-12-06 운영: 결과를 글로만 늘어놓음)
suites.push("work-number-guard"); // 맡긴 일 답의 숫자 — 맺음 글 · 결과에 나가는 숫자는 그 일에서 엔진이 읽은 화면 글에 있어야 한다(쉼표 · 띄어쓰기 · 한글 자리 · 12/24시각은 같은 수, (계산) 표시만 예외), 없으면 그 줄을 빼고 한 마디 · 기록에는 뺀 줄 수만(2026-12-06 운영 실제 AI 시험: 화면에 없는 '전일 대비 28.9원')
suites.push("talk-resume-once"); // 이어 하기 한 줄은 들어올 때 한 번, 말이 될 때만(2026-12-06 운영: 무슨 말을 해도 '다음은 사업자등록'이 붙어 있었다)
suites.push("hidden-before"); // 기준 시각 이전 것 숨기기 — 목록을 읽는 모든 길이 같은 한 관문(사업 · 대화 · 기억 · 결과물 · 기기 저장본) · 지우지 않음 · 되돌림 · 결제 그대로 · 끄면 무변화(2026-12-06 사장님: 오픈 전 옛 대화 · 옛 사업 치우기)
suites.push("talk-connect-card"); // 연결이 필요한 일 → 사이트를 열지 않고 연결 카드(하나 = 한 장 · 여럿 = 목록) → 카드 바로 뒤 되말하기(날짜 풀기) → '나중에'는 AI 없이 한 줄 · 카드 살아 있음 · 과장 안심 문구 없음(2026-12-06 행동 실측 3 · 6)
suites.push("rule-connect-card-startable"); // 대화에 뜬 연결 카드의 [연결하기]는 늘 시작할 수 있다 — 연결 표에 없거나 시작할 수 없는 서비스는 카드 없이 start_work(로그인은 대화 안 로그인 카드) — 2026-12-08 운영 '오늘의집 [연결하기]' 막다른 길
suites.push("rule-relative-date-word"); // 오늘 · 내일 · 모레 · 글피는 낱말이 끝나거나 조사 · 때 말이 붙을 때만 날짜 — '오늘의집' · '오늘창업' 같은 이름은 그대로 — 2026-12-08 운영 '12월 8일(화)의집'
suites.push("talk-profile-tabs"); // 대화 상대 프로필 3칸(한 일 · 예약한 작업 · 기억) — 삭제 확인 창 · 멈춤 ↔ 다시 켜기 · 고치기는 대화로(AI 먼저) · 달력 날짜 거르기 · 로그인한 모든 계정
suites.push("app-first-screen"); // 앱 로그인 전 첫 화면 = 새 대화의 로그인 안내(옛 사업 첫 화면 없음) · 로그인 뒤 대화를 쓸 수 있는 계정은 누구나 대화 · 고리 없음(2026-12-06 사장님: 시뮬레이터 앱이 웹과 다른 옛 화면)
suites.push("first-screen-one-hop"); // 첫 화면은 서버가 한 걸음에 대화로 · 정하는 동안 빈 화면 없음 · 대화 서버 길은 문 하나만 기다린다(2026-12-06 배포 직후 앱 회색 빈 화면 약 20초)
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|DATABASE_URL/.test(key)));
Object.assign(env, { NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" });
// 규칙 표 검사(rules-inventory)는 맨 끝에 돌며, ✅ 줄이 드는 시험이 이번 실행에서 실제로 통과 줄(ok 이름)을 냈는지 이 기록으로 본다
suites.push("agent-operator-daily-limit"); // 맡긴 일 하루 시작 상한 — 손님 10 그대로 · 운영자는 따로(AGENT_OPERATOR_DAILY_RUN_LIMIT 기본 60) · 운영자 판정은 서버 쪽 운영자 문에서만(2026-12-06 밤새 시험으로 사장님 계정이 막힘)
suites.push("agent-owner-limits", "agent-brain-general"); // 작업 서버 하루 상한 두 겹(손님 · 서버 전체) · 두뇌 지시문 범용화(안전 문장 원문 그대로)
suites.push("agent-request-shape", "agent-fail-kinds", "agent-irreversible-table"); // 조작 엔진 실물 시험의 구멍 셋(2026-12-06) — AI 요청 모양(오류 결과에는 글만) · 실패 까닭 한 표(없는 주소 · 내부 주소 · 사이트 막음 · AI 오류) · 되돌리기 어려운 상태 변경 한 표(담기 포함 · 읽기 링크 빼고)
suites.push("agent-guard-attack-table"); // 대행 안전장치 공격 표(2026-12-07) — 단추 문구 변형 84 × 자율 단계 4 × 사이트 2 × 모양 3 · 승인 뒤 누르는 횟수 · 승인/거절/멈춤 우회 · 비밀 칸 변형 · 예약 실행 단계. 뚫린 칸은 넣지 않고 PR 에 재현 입력으로
suites.push("agent-run-waste"); // 2026-12-07 운영 실행 한 건의 세 구멍 — AI 호출마다 한 줄 기록(도구 이름과 숫자뿐) · 부탁한 행동이 끝나면 finish · 담기는 카드 / 보기는 카드 없이(서버 · 기기 같은 판단)
suites.push("run-finish-words"); // 2026-12-07 운영 실행 — 누른 걸음은 요소 이름으로(손님 값은 가림) · 끝말에 도구 이야기 없음(지시문 + 코드 그물) · 담은 뒤 화면에서 확인 · 기기 화면 그림(JPEG)도 두뇌에 간다 · 기기 화면 크기는 그림에서
suites.push("device-blank-shot"); // 2026-12-07 운영(#778 뒤 기기 실행) — 호출 여섯 번 모두 같은 한 색 그림(숨은 웹뷰를 찍음): 빈 그림은 웹 다리가 판별해 두뇌에 보내지 않음(기록 까닭 blank) · 그림 없는 차례 지시 · 끝말 그물 '화면이 제대로 보이지 않아' 꼴 전반
suites.push("device-screen-brain"); // 2026-12-07 운영(#776 배포 뒤 기기 실행) — 기기 그림은 화면 너비(CSS px)로 두뇌에(iOS 3배 그림은 웹 다리가 줄임) · 호출 기록마다 그림 유무 · 종류 · 크기(값 없음) · 막힌 걸음의 까닭 이름 · 넘겨받기 글 · 고르기 질문도 끝말 그물 · 두뇌가 준 상대 · http 주소는 화면 주소 기준 https 로(장바구니 보기 열림, 결제 단추는 손님 몫)
suites.push("where-to-run"); // 맡긴 일을 어디서 돌릴지 표 하나(lib/agent/where.ts) — 모든 칸에 답 · 앱 안 + 기기 문 열림 + 지금 보는 일은 휴대폰 안 먼저 · 예약 · 앱 밖 · 문 닫힘은 서버 · 문이 닫혀 있으면 예전과 한 글자도 같음 · 끊기면 멈춤 한 줄(2026-12-06 사장님: 휴대폰 먼저)
suites.push("app-login-to-phone"); // 다른 앱으로 넘겨 승인하는 로그인(QR 찍기)은 휴대폰 안 브라우저에서(2026-12-07 사장님) — 서버에서 QR 로그인을 만나면 휴대폰이 이어받을 수 있을 때 넘기지 않고 끝내고(app_login) 결과 차례가 휴대폰 안으로 이어 감 · 웹 손님 · 기기 일은 예전 그대로 · 다른 앱은 손님 차례에만
suites.push("chat-exit-table", "same-done-choices"); // 대화 밖 이동 표(2026-12-08 전수조사) — 대화 화면 · 앱 껍데기 · 기기 브라우저 부품의 화면 밖 이동 자리를 모두 세어 누가 고르는지 표와 견줌, 앱 스스로는 이름 붙인 예외만 / 같은 답은 어디서 눌러도 같은 선택지 — 전체 화면 [다 했어요]에도 다음부터 자동으로 로그인
suites.push("card-one-tap"); // 카드 한 번 누름 = 한 동작(2026-12-08 전수조사 ⑩) — 연결할 수 있는 서비스면 대화 카드의 [연결하기]가 그 자리에서 연결 일을 시작(상세 화면에서 한 번 더 누르지 않음)
suites.push("server-first-device-life"); // 서버 먼저(2026-12-08 사장님 결정) — 어디서 돌릴지 표의 기본은 서버 · 휴대폰으로 보내는 줄은 이름 붙은 목록(서버 막힘 · 휴대폰 기능)뿐 / 휴대폰 안 일이 앱 닫힘 · 끊김으로 멈추면 까닭 한 줄 '앱이 닫혀서 멈췄어요.'
suites.push("login-card-in-chat"); // 연결하기 · 맡긴 일 어느 쪽이든 아이디 · 비밀번호 화면은 대화 안 금고 카드 먼저(2026-12-08 사장님) — 카드 값은 일로만 · 로그인 성공 + 저장을 골랐을 때만 금고에 · 기록 · 로그에 없음 · 대화 안 연결은 팝업 없이
suites.push("login-card-first");// 로그인은 대화 안 카드 먼저(2026-12-08 사장님) — 앱 안 지금 하는 일의 기본은 서버(금고 카드 · 간편인증 카드가 뜨는 곳) · 휴대폰 안은 서버를 막은 사이트와 카드로 안 되는 로그인(QR · 앱 넘김, phoneNext)만
suites.push("device-no-app-jump"); // 휴대폰 안 브라우저는 다른 앱으로 튀지 않는다(2026-12-08 실기기: 네이버 로그인 중 네이버 앱이 강제로 뜸) — 웹 주소는 늘 앱 안에서(유니버설 링크 안 깨움) · 앱 주소는 손님 차례 + 손님이 방금 누른 것만 · 고르지 않은 intent 는 https 대신 갈 주소로 웹 흐름에 · 손님 차례에도 기기 화면을 저절로 띄우지 않고 대화 안 카드 → [열기]
suites.push("device-run-bounded"); // 휴대폰 안 브라우저 일은 한도 안에 끝난다(2026-12-07 운영: 기기 답이 8KB 통로를 넘어 1.2초마다 다시 붙고 6분 넘게 running) — 다시 붙어도 기다림 시계 그대로 · 기기 답이 기기 통로를 지남 · 연결을 1초마다 새로 만들지 않음 · 앱과 대화가 서로 기다리지 않음
suites.push("device-keys"); // 휴대폰 안 브라우저의 키 — 두뇌가 낼 수 있는 키 전부가 기다림 없이 처리되거나 즉시 '못 씀'(기기 쪽 표가 Delete · Home · End · Space · PageUp · PageDown 을 말없이 버려 20초 뒤 일 전체 실패) · 다리는 걸러진 걸음에도 곧바로 답 · 예전 앱은 웹 걸음으로(넘기기 · 빈칸) · 새 화면 스크립트(다음 앱 빌드)는 하는 키를 알림 · 엔진은 못 쓰는 키를 두뇌에 unavailable 로 알리고 일을 잇는다
suites.push("device-login-card"); // 휴대폰 안 브라우저 일의 로그인 화면도 대화 안 로그인 카드 먼저(서버 길과 같은 카드) — 값은 앱 안 카드 → 앱 부품 → 휴대폰 안 화면(card_login)으로만, 작업 서버에는 값 없는 [다 했어요]만 · 작업 서버는 card_login 을 못 보냄 · 앱 부품은 손님 차례에만 · 예전 앱 · 보안문자 · QR · 인증번호는 [열기] 그대로 · 같은 사이트 카드 3번 넘으면 화면 · 통로 · 기록 · 두뇌 입력에 카드 값 0번
suites.push("account-deletion-page"); // 계정 삭제 안내는 로그인 없이 열리는 공개 페이지 — 앱 이름 · 요청 방법 · 지우는 것 · 남기는 것과 기간이 보이고, 가리키는 화면이 실제로 있다
suites.push("wait-wake-table", "wait-wake-limits", "wait-wake-off", "wait-wake-session", "wait-wake-mail", "wait-wake-screen"); // 기다렸다 깨어나 잇기 한 표(조건 감시 · 다른 사람 답) — 확인 길 × 결과 갈래 모든 칸 · 하루 한도 우회 없음 · 깨어나도 승인 카드 길 · 문 꺼짐 = 지금 그대로(TALK_WAIT_ENABLED, 기본 꺼짐) · 로그인 화면은 맡겨 둔 로그인으로(AI 없음) · 연결된 메일의 새 답만(누구 · 언제만) · 기다림 화면 · 끝난 줄 청소
suites.push("request-gate"); // 서버 크롬 문서 문지기(2026-12-06 운영: 넘겨받은 화면의 네이버 로그인이 ERR_BLOCKED_BY_CLIENT) — 공개 사이트 http 이동은 https 로 올림(307) · 내부 · 자기 주소 차단 그대로 · 이름 풀이 실패는 30초만 · 막으면 기록 한 줄 + 일의 기록 한 줄 · 다른 도메인 로그인 왕복이 끊기지 않음
suites.push("login-branches", "dead-ends"); // 로그인이 틀리면 같은 금고 카드를 까닭 한 줄과 다시 · 사이트가 받아 준 뒤에만 금고에 저장(시험 값은 그 일의 메모리) · 세 번째면 화면 · 바뀐 저장 로그인은 성공한 새 값으로만 / 막다른 곳 없음 — 막힘 · 로그인 풀림 · 시간 초과 · 아직 로그인 화면마다 표의 한 줄 + 다음 자리 하나(가짜 사이트 · AI 0)
suites.push("talk-bubble-delivery"); // 답 말풍선이 오는 모양 — 최종 답은 말풍선 단위로 한꺼번에(보인 말풍선은 늘지 않음) · 위로 올린 채 새 답이면 입력창 위 알약 · 400자 넘는 말풍선은 문장 끝에서(상한은 실측 표) · 실시간 말은 앞 번호가 비면 빈 곳만 받고 epoch 이 바뀌면 처음부터
suites.push("support-chatbot-off"); // 챗봇(떠 있는 고객센터 단추 + AI 상담 창)은 꺼져 있다 — 모든 화면에서 숨김 · 숨긴 동안 서버에 묻지 않음 · 고객센터는 양식 화면으로 · 코드는 남김(2026-12-06 사장님)
suites.push("talk-thinking"); // 진행은 대화 안 '생각하는 중' 덩어리에만(머리줄에 진행 글 없음) · 끝나면 접히고 누르면 펼침 · 단계 글에 주소 쿼리 · 비밀 값 · 오류 원문 없음 · 다시 열어도 남음(2026-12-06 사장님: "채팅창에 생각하는 중에 모든 그 과정을 넣어, GPT처럼")
suites.push("connection-login-method", "card-safety-link"); // 연결 상세 '로그인 방법' 줄(종류만 · 값은 안 보임) · 로그인 · 연결 카드의 안심 안내 줄은 앱 안 안내 화면으로(새 창 금지, 2026-12-06)
suites.push("schedule-vault-grant"); // 금고 허락이 끝나면 맡긴 로그인을 쓰는 예약을 멈추고 알림(lib/schedule/vault-gate.ts, 2026-12-06)
suites.push("disconnect-wipe"); // 연결 끊기 = 그 손님 · 그 연결의 맡긴 로그인 · 2단계 키 · 로그인 상태까지 한 문(lib/agent/site-login-wipe.ts, 2026-12-06)
suites.push("identity-methods"); // 간편인증 수단 표(lib/rules/identity-methods.json) — 화면에 수단이 여럿이면 인증 요청 전에 고르기 카드, 닫거나 멈추면 보내지 않고 끝(2026-12-06)
suites.push("human-demands"); // 손님에게 넘기는 장면 표(lib/rules/human-demands.json) — 요구 종류 × 결과 갈래 칸마다 카드 · 다음 행동이 정해져 있고, 돌림(done) 칸은 가짜 사이트에서 실제로 돈다 · 로그인 화면의 다른 길(아이디 찾기 …) · 2단계 앱 승인 기다림 · 시간 지남 → 다시 보낼지(2026-12-06 사장님 "예측은 할 수 있어야지")
suites.push("no-ai-turns"); // AI 를 부르지 않고 끝나는 차례는 한 표(lib/talk/no-ai-turns.ts) — 설정 고르기는 서버가 저장하고 한 줄로 답함(AI 0 · 하루 말 수 0), 대화 API 의 판단은 모두 AI 를 부르기 전(2026-12-06 운영 실제 AI 시험 B: 자율 단계를 고르자 AI 가 인사를 또 함)
suites.push("push-ask-moment"); // 알림 허용 질문이 뜨는 때는 한 표(lib/push/ask-moment.ts) 24칸 — 일이 끝난 뒤 · 키보드 · 기다리는 카드 · 답 만드는 중이 없을 때 한 번(시험 C: 도는 중 · 키보드가 뜬 채로 덮음)
suites.push("account-limits"); // 하루 한도(대화 말 수 · 맡긴 일 시작 수)는 한 표(lib/account-limits.ts) — 막는 값 = 내 설정에 보이는 값, 운영자는 운영자 한도로 보임(시험 I: 운영자도 '하루 30마디')
suites.push("press-claims-match-table"); // 손님이 읽는 '누가 누르나' 글(일 화면 · 안내 · 직원 배우기 초안 · 연결 권한 줄 · 에이전트 쪽 코드 전체)이 표의 hand / press 와 같다 — 정부 사이트만 제출까지 손님이(2026-12-07 D4 뒤 남은 옛 문구)
suites.push("press-promise"); // '누가 누르나' 약속은 되돌리기 어려운 상태 변경 표(IRREVERSIBLE_TABLE)에서 만든 문장뿐 — 지침 · 도구 · 첫 대화에 다른 약속 없음(시험 K: "제출은 승인 뒤에"라고 하고 제출 단추를 손님에게 넘김)
suites.push("talk-card-readable"); // 카드에서 손님이 읽어야 할 것은 온전히(운영 실제 AI 시험 2026-12-06) — 결과 표 줄은 (이름, 값) 둘 다 · 값은 문장 조각이 아님 · 긴 값이 이름 칸을 밀지 못함 / 넘겨받는 카드의 할 일 문장 전체가 카드 다음 말풍선 / 넘겨받기 ··· 판이 위 원과 겹치지 않음
suites.push("talk-search", "talk-away-notice"); // 대화 찾기(자기 계정 것만 · 숨긴 것 제외 · 누르면 그 말로 · 최신으로 단추 · 빈/불러오는 중) · 다른 화면 결과 알림(대화 화면에서는 안 뜸 · 약 4초 · 누르면 그 대화 · 겹치면 차례로) — 2026-12-06 참고 앱 실측
suites.push("engine-reply-shape"); // 맡긴 일의 답 · 멈춤 모양(2026-12-06 참고 앱 행동 측정) — 도는 중 다른 부탁은 줄 세워 앞 답 뒤에 따로 · 하지 말라고 한 단계는 바로 앞 승인 카드 · [취소]면 브라우저 닫고 한 줄 · 단추 글은 사이트 이름 그대로 · 실패 답 = 까닭 한 문장 + 두 길 물음(표의 모든 줄) · AI 실패는 한 번 더(상한)
suites.push("talk-result-link", "talk-compare-all", "talk-call-rooms", "talk-doc-card"); // 맡긴 일 결과 링크 카드 — 결과로 내보이는 주소는 그 사이트 첫 화면 하나(방문 주소 규칙 그대로) · 표 카드 [모두 보기] — 카드는 상품 셋 + 알약, 새 화면은 뒤로 표에 오름 · 전화한 일은 ☰ 서랍 한 칸 → 통화 방(꺼짐 = 변화 없음) · 대화 안 문서 = 할 일 카드 + 파일 카드(쪽 · 크기) → 앱 안 보기 시트(2026-12-06 실측)
suites.push("rules-inventory");
suites.push("auth-session-survives"); // 로그인은 앱을 강제 종료해도 남는다 — 로그인 쿠키는 모두 수명 · 액세스 만료 시 미들웨어가 그리기 전에 갱신 · 서버 컴포넌트는 갱신 토큰을 소모하지 않는다(2026-12-07 앱 강제 종료 뒤 로그아웃)
suites.push("customer-journey-sim"); // 운영 설정(wrangler.jsonc vars) 그대로, 운영자가 아닌 로그인 손님이 대화 → 계획서 카드 → 결제 길 · 홈페이지 · 대신 해 주기 · 휴대폰 안 브라우저 · 첨부 · 예약 · 웹 검색 · 하루 한도 · 기록 · 내 설정 · 운영자 전용 문까지 실제 라우트 함수로(가짜 AI · 가짜 작업 서버 · 메모리 DB, 2026-12-07)
suites.push("tab-switch-skeleton", "alert-kinds", "tab-bar-place"); // 탭을 바꿔도 뼈대(제목 · 탭 줄)는 바로 보인다 · 알림 종류 다섯 줄은 기기 알림이 꺼져 있어도 줄과 저장이 있다 · 아래 탭 줄은 늘 같은 자리 · 키보드가 뜨면 가려진다(2026-12-06)
suites.push("site-check-doors"); // 사이트 점검 C(2026-12-07) — 화면이 열린 계정엔 자료 길도(문 하나) · 꺼진 기능 주소는 안 부름 · 내 설정에서 연 화면은 ← 내 설정 + 옛 2칸 막대 없음 · 도움말에 없는 화면 요소 없음 · 꺼 둔 화면은 404 · 큰 글씨 넘침 없음 · 법적 고지 전화 · 메일 링크 · 링크 이름 = 가는 곳
suites.push("own-look"); // 우리 모양 표(lib/look/own-look.json) — 닮은 곳을 바꾼 항목은 화면 코드에 그 값이 있고, 실측 표(참고 앱) 값과 다르며, 옛 글이 남지 않는다(2026-12-08)
suites.push("rule-priced-providers", "rule-price-compare-searched", "rule-priced-apply-card", "rule-search-page-no-ask", "rule-tool-text-gap", "rule-connection-unset-follows-stage"); // 가격 공개 업체 찾기 → 비교 → 신청 한 길(2026-12-09 손님 대화 점검 23건) — 서비스 표 줄마다 찾는 말 · 단위 · 주의 · 다음 길 · 표에 없는 서비스도 같은 길 · 지역은 손님 말에서 / 검색에 나온 주소의 줄만 카드에 · 3곳 못 되면 몇 곳 · 어디서 · '준비 중' 없음 / 세무사 · 사무실은 비교 뒤 바로 신청 카드(지역 채움) / 공개 검색 결과 페이지 여는 걸음만 묻지 않음(다른 사이트는 예전 그대로) / 도구 앞뒤 말이 붙지 않음
suites.push("rule-business-switch"); // 저장된 사업 + 다른 사업 말 → 한 번 묻기(새 사업으로 · ○○ 이어 가기) · 답 전엔 옛 사업에 적지 않고 계획서 없음 · 한 사업의 지역을 다른 사업에 쓰지 않음 — 2026-12-13 운영 점검
suites.push("rule-plan-card-this-turn"); // 계획서를 원하는 차례(직접 말함 · 권유 뒤 '응' · [새 사업으로]로 이은 부탁)에는 그 차례에 계획서 카드 — '앞에서 띄운 카드를 누르라'로 대신하지 않음 · 권함 · 거절은 지금 사업에만 · 없는 카드를 가리키는 문장 없음 — 2026-12-13 운영(수제간식 → 카페)
suites.push("rule-knowledge-not-browser", "rule-search-home-no-ask", "rule-customer-words", "rule-memory-background", "rule-finished-job-stays", "rule-apply-asked-card", "rule-tax-facts"); // 손님 대화 점검 3차(2026-12-09) — 아는 것 묻기는 서버 브라우저로 안 감 / 검색 엔진 첫 화면 · 결과 화면은 묻지 않음 / 손님 글에 기술 말 없음 · 단계 카드 [취소] 뒤 한 줄 / 저장된 사업 · 기억은 배경(말하지 않음 · '말씀하신' 없음) / 끝난 일은 끝난 채로 그 자리 / 신청하겠다는 말엔 그 차례에 신청 카드 / 확인된 세금 사실 표
suites.push("rule-price-page-readers", "rule-price-looked-hosts", "rule-price-turn-lines", "rule-policy-funds", "rule-tax-deadline-clock", "rule-steer-recommendations", "rule-first-reply-question-shape"); // 손님 대화 점검 4차(2026-12-09) — 법인설립 · 상표 · 단말기 가격 페이지를 코드가 읽음(실제 페이지 자료) · 사이트를 번갈아 · 페이지가 적은 월 값 / '찾아본 곳'에 백과사전 · 블로그 · 한글 주소 날것 없음 / 비교 차례 첫 줄 · 신청 카드 줄이 어긋나지 않음 · 생각 줄은 하는 일만 / 확인된 정책자금 표 · 지역 신용보증재단 / 다음 마감은 코드가 오늘 날짜로(일요일 미룸) / 사업과 상관없는 추천 · 일반 질문은 웹을 찾아 답해도 벗어난 말(사업으로 잇는 한 줄) / 첫 질문 모양
suites.push("rule-no-tool-names", "rule-price-one-narration", "rule-price-region-now", "rule-price-zero-next", "rule-price-service-words", "rule-price-card-order", "rule-price-rows-readable", "rule-thinking-time-fixed", "rule-sign-doc-asks"); // 손님 대화 점검 5차(2026-12-09) — 손님 글에 도구 이름 · 식별자 없음 / 가격 차례 말은 한 번(못 찾으면 한 문장) / 지역은 이번 말에서만(지역 서비스는 이어 쓰되 그렇다고 말함 · 전국 서비스는 지역 없음) / 못 찾아도 서비스마다 다음 길 · 찾아본 곳은 등록된 가격 페이지만 / 주의 줄은 그 서비스 것 · 제목에 자격 이름 없음 / 첫 줄 → 카드 → 주의 → 신청 / 가격 줄은 자르지 않음 · 사진 없으면 글 목록 / 'N초 동안 생각함'은 답이 보인 때까지 · 끝나면 안 바뀜 / 서명 문서가 없을 때 묻는 것은 표에서
suites.push("rule-sheet-field-visible", "rule-sign-doc-preroute", "rule-price-text-clause", "rule-price-count-kind", "rule-date-fields-fit", "rule-talk-bottom-clear", "rule-no-internal-words", "rule-sheet-no-autofocus", "rule-thinking-unique-lines"); // 손님 대화 점검 6차(2026-12-10) — 서명 부탁인데 문서가 없으면 표의 글 그대로(AI 0번) / 가격 줄은 마디 끝에서 자름 · 괄호 짝 / '곳'은 업체 · 출처 수 · 한 사이트 시세는 그렇다고 · 출처는 카드 줄에만 · 넓혔으면 첫 줄부터 · 물은 종류 줄만 · 제목이 줄 종류를 덮음 / 날짜 칸은 시트 폭 안 / 맨 아래 글은 입력창 위로 / 앞 주제 미루는 말 · '확인된 표' 없음 / 시트를 열 때 글자 칸에 초점 없음 / 생각 줄은 같은 글 한 번
suites.push("rule-topic-switch-clean", "rule-refused-keeps-reason", "rule-source-own-sentence"); // 손님 대화 점검 7차(2026-12-10) — 새 주제면 앞 주제(코드가 쓴 고정 질문 포함)를 말하지도 무엇부터 할지 묻지도 않음 / 까닭이 정해진 거절은 탭을 옮겨도 그 까닭 · 재전송 없음 / 출처는 따로 한 문장(괄호 안 아님)
suites.push("rule-sign-preroute-real-context", "rule-no-dangling-bracket", "rule-price-zero-clean", "rule-price-intro-order", "rule-tax-fact-repeats", "rule-searched-dates-fit", "rule-price-shortfall"); // 손님 대화 점검 7차 고침(2026-12-10) — 서명 앞길은 route 와 같은 맥락 · 스위치 조합마다 AI 0번 · 서명을 못 하면 정직한 표의 글 · 부를 수 없는 도구는 지침에 '준비 중' / 줄 끝 여는 괄호 없음 / 못 찾은 가격 차례는 주의 줄 · 주소 없음 · 물은 종류의 다음 길 / 첫 줄 목적어 하나 / 세금 알림 주기는 표에서 / 기사 날수는 오늘과 맞게 / 물은 만큼 못 찾으면 그렇다고
suites.push("rule-light-question-shape", "rule-line-break-binding", "rule-price-count-one", "rule-source-latin-words", "rule-price-zero-once", "rule-fact-phone-fields"); // 손님 대화 점검 8차(2026-12-10) — 첫마디 질문 답의 고정 말(건너뛰기 한 줄 · 빈 알림 말 없음)은 코드가 / 말풍선 · 카드 줄은 여는 괄호로 끝나지도 · '·'로 시작하지도 않음 / 하나는 '하나' · '한 곳' / 괄호 안 영문 식별자 없음 · 약어엔 쉬운 말 · 겹친 조건 없음 / 못 찾았다는 한 번 · 밖의 길 뒤에 이 앱의 일 / 사실 줄의 전화번호는 따로 칸
suites.push("rule-price-kind-rows", "rule-price-near-rows"); // 손님 대화 점검 9차(2026-12-10) — 물은 종류의 줄만 카드에(다른 종류 표시 말 · 다른 종류 출처 사이트 · 코드가 읽은 줄의 종류) · 다 빠지면 그 종류의 못 찾은 답 · 줄 글의 영문 약어는 쉬운 말 / 동네로 물었는데 시군구로 받은 줄이면 가까운 곳 한 문장 (줄바꿈 nowrap 묶음은 rule-line-break-binding 4번 · 질문 앞 되짚기 한 문장은 rule-light-question-shape 5번)
suites.push("rule-intent-not-question", "rule-numbered-items-own-line", "rule-pick-always-guides", "rule-apply-card-needs-rows", "rule-web-search-korea"); // 손님 대화 점검 11차(2026-12-10) — 하려는 말(~려고요 · ~싶어요 · ~준비 중이에요)은 질문이 아님 / 줄 안의 번호 항목(1. 2.)은 제 줄로 / 견줄 줄이 둘 이상인 카드는 늘 길잡이 하나(픽 · 같은 값 문장 · 부가세 기준 모름 문장 · 같은 값은 물은 곳 → 후기 3개 이상) / 신청 카드는 견줄 줄을 보였거나 신청하겠다고 했을 때만 / 웹 검색은 한국 위치 · 한국어 검색어 (짧은 말 · 날짜 + 숫자 한 묶음은 rule-line-break-binding 6번)
suites.push("rule-trimmed-lines-stay-gone", "rule-off-topic-tail"); // 손님 대화 점검 12차(2026-12-10) — 지운 줄은 되살아나지 않음(서버: 한도면 가장 오래된 줄보다 앞 시각 새 줄 거절 · 화면: 서버 창이 꽉 차면 그보다 오래된 기기 줄은 올리지도 그리지도 않음) / 사업으로 잇는 한 줄은 표의 한 문장(영문 · 만들 것 목록 없음) · PDF 는 문서 파일 (같은 값 고르는 법 · 상품 안 픽은 rule-pick-always-guides 6 · 7)
suites.push("rule-no-internal-state", "rule-price-owed-line", "rule-sign-promise-kept", "rule-talk-stick"); // 손님 대화 점검 13차(2026-12-10) — 손님 글은 속사정을 설명하지 않음(검색 막힘 · 도구 · 오류 → 사실 한 줄, '앞서 안내한 대로' · '다시 찾아 드릴까요' 없음) / 가격 찾기가 카드도 못 찾은 줄도 없이 끝나면 AI 글을 거두고 코드가 쓴 못 찾은 답(검색이 됐든 안 됐든) / 내지 않는 카드는 약속하지 않음(서명 흐름: 같은 차례 서명 카드 또는 표의 한 문장) · 파일 줄 종류는 쉬운 말 / 붙음은 손님이 위로 올렸을 때만 풀림(답이 끝난 뒤 다시 맨 아래로) (줄이 둘 이상이면 늘 길잡이 하나 — 한 곳 · 한 상품 문장은 rule-pick-always-guides 7 · 8 · 9)
suites.push("rule-apply-prefill-known"); // 손님 대화 점검 12 · 13차(2026-12-10) — 모든 신청서는 대화가 아는 칸(말한 지역 · 물은 서비스 종류 · 저장된 사업의 업종)을 같은 길로 미리 채운다 (줄바꿈 — 짧은 말 둘 + 숫자 · 셈 말 + 세는 말 · 꺾쇠 제목 · 짧은 괄호 무리 · 묶음 뒤 사이 빈칸 · 픽 이유 끝 두 낱말은 rule-line-break-binding 7번)
suites.push("rule-sign-doc-terms"); // 손님 대화 점검 14차(2026-12-10) — 서명 카드 곁엔 늘 서명할 그 문서 카드 · 손님이 새 조건을 주면 서명할 문서는 그 조건을 담음(예전 같은 종류 빈 문서를 그대로 쓰지 않고 이번 대화의 조건으로 새로 만듦) · 묻는 것은 표의 목록 전부를 한 번에 · 서명 카드 차례의 글은 카드를 가리켜 또 묻지 않음 (줄바꿈 — 숫자 + 단위는 괄호가 붙어도 한 묶음 · 따옴표 제목 · '/'로 시작하는 줄 없음은 rule-line-break-binding 8번 · 픽은 보이는 같은 부가세 기준끼리는 rule-pick-always-guides 10번 · 예 · 아니오 질문의 빈 갈래는 rule-source-latin-words 4-1번)
suites.push("rule-sign-doc-fields"); // 손님 대화 점검 15차(2026-12-10) — 서명 문서의 칸은 표 한 곳(빈 칸 검사가 물을 수 있는 칸 = 묻는 목록 · 꼭 필요하지 않은 칸은 막지 않음) · 손님이 준 값은 모두 문서에(AI fields + 손님 말에서 코드가) · 문서를 만들거나 빈 칸을 묻는 차례엔 늘 그 문서 카드 · 다 받으면 문서 카드 + 서명 카드 (속사정 '검색 결과가 …'는 rule-no-internal-state 6번 · 빈칸으로 시작하는 줄 없음 · 긴 괄호 무리 안 짧은 말 묶음은 rule-line-break-binding 9번)
suites.push("rule-sign-doc-ready"); // 손님 대화 점검 16차(2026-12-10) — 서명할 문서는 다 채워진 문서: '확인 필요'가 하나라도 남으면 서명 카드 없음(자체 서명 · 업체 서명 · 모음함 문서 모두) · 법이 적으라고 한 칸(근로기준법 제17조 · 시행령 제8조 · 기간제법 제17조 · 제43조)은 첫 말 목록에 모두 · 계약 체결일은 오늘 · 꼭 필요하지 않은 줄은 뺌 · 빠진 칸만 다시 묻기 · 서명 칸은 서명 전 빈칸 · 보기 시트 머리에 파일 종류 꼬리 없음 · 문서 글은 묶음 그리기
// 손님 대화 점검 16차(2026-12-10) 가격 — 한 카드는 한 부가세 기준('포함' 줄과 '별도' 줄이 함께면 '별도' 줄은 부가세를 더한 값 · 페이지 값은 괄호에 · 기준을 모르는 줄은 아는 줄 뒤) · 로고 · 통신판매업 신고 대행 가격 페이지 더함 — 새 스위트 없이 rule-pick-always-guides 11 · 12 · rule-trusted-pick 12 · rule-price-page-readers 1 · 2 가 돈다
suites.push("rule-doc-edit-changes"); // "고쳤어요"라고 하면 내용이 실제로 바뀌어 있다 — 새 값이 없으면 새 판도 카드도 없다(2026-12-27 일감 예시를 손님처럼 맡기다 찾음: 근로계약서 2번째 판이 1번째 판과 같았다)
suites.push("rule-sign-signer-from-fields"); // 손님 대화 점검 17차(2026-12-10) — 서명 카드의 서명할 사람은 서명할 문서의 칸 표 값(근로자 성명)에서만 · 칸 표가 있는 문서의 제목도 코드가('근로계약서 (김민지)') · 그 칸이 비면 묻는다(가게 이름 · 대표자 · AI 가 넘긴 이름 아님)
suites.push("rule-tomorrow-resets"); // 대화 비용 상한 고침(2026-12-10) — '내일 다시'라고 말하는 거절 줄(실패 표 next tomorrow · 줄에 내일)은 모두 다음 날 경계에서 정말 다시 차는 한도: D 날 거절 · 새 사용 없이 D+1 통과(하루 한도 켬 · 끔 두 창) · 대화 비용 상한은 오늘 창만(하루 말 수와 같은 창) · 계획서 대화의 평생 상한은 그대로(이름이 평생 · 하루를 드러냄)
suites.push("rule-steer-line-current-business"); // 손님 대화 점검 18차(2026-12-11) — 사업으로 잇는 한 줄은 손님이 지금 하는 사업이 분명할 때만 그 이름(이 대화에서 말한 사업 종류가 없거나 하나뿐이고 저장된 사업과 같을 때) · 여러 사업 · 다른 사업이면 표의 사업 이름 없는 문장 · AI 가 같은 꼴로 다른 이름을 달면 상태가 준 문장으로
suites.push("rule-no-repeat-in-turn"); // 손님 대화 점검 18차(2026-12-11) — 한 차례 답은 같은 글을 두 번 보이지 않음: AI 가 도구(우리 도구 · 웹 검색 · 서버 도구 이어 가기) 뒤 같은 답을 다시 써도 · 다시 시도 · 거르는 차례 · 공백만 다른 다시 씀 · 기록에 두 번 든 예전 답 · 흐르는 동안 말풍선 모두 한 번(lib/talk/repeat-blocks.ts 한 곳 — customerText · talkBubbles) · 어느 길이든 첫마디 모양은 보통 답과 같음('건너뛰셔도 돼요.' + 빈 줄) · 다른 글은 남음
suites.push("rule-business-opening"); // 손님 대화 점검 19차(2026-12-11) — 어떤 사업을 처음 말한 차례(둘째 · 셋째 다른 사업도, 저장된 사업이 있든 없든)는 첫마디 모양(되짚기 + 질문 둘까지 + 건너뛰기 한 줄)이고 저장 · 짐작 알림 · 할 일 권유 없음 — 도구 없음 · 글 먼저 뒤 도구(AI 다시 안 부름) · 도구 먼저(결과에 짐작 줄 없음) · 도구 결과 뒤 이어 쓰기 어느 길이든 · 다른 사업의 사실은 옛 사업에 안 넣음 · 같은 사업 · 자세히 말함은 예전 그대로(첫마디를 정하는 한 곳 lib/talk/biz-opening.ts)
suites.push("rule-apply-prefill-current", "rule-price-kind-order"); // 손님 대화 점검 20차(2026-12-11) — 신청서 미리 채움은 이번 말 → 대화에서 분명한 값(지금 이야기하는 사업 — 사업으로 잇는 한 줄과 같은 판단 · 하나뿐인 지역)만, 저장된 사업이 대화의 사업과 다르거나 뒤에 다른 사업 · 지역을 말했으면 비움 · 픽이 하나인 비교 카드 뒤 사무실 칸은 그 업체(값이 같고 픽 없으면 비움) / 종류가 섞인 비교 카드는 종류가 먼저(견준 종류 → 표 순서, 종류 안은 저렴한 순) · 찾은 수는 종류 이름으로('카드 단말기 둘, 키오스크 둘') · 문의 글은 물은 종류 모두 (말풍선 상한에서도 '·'로 시작하는 줄 없음은 rule-line-break-binding 8번)
suites.push("rule-self-conduct-only-when-asked", "rule-price-kind-label"); // 손님 대화 점검 21차(2026-12-11) — 내가 누르고 멈추는 것을 말하는 문장은 그 일을 하는 차례에만(부탁한 말 · 카드 · 돌고 있는 일 · 기다리는 승인 요청), 그냥 물은 차례의 답에서는 뺀다 · 손님이 누르는 것을 알려 주는 문장은 그대로 / 종류가 섞인 비교 카드는 무리 첫 줄 위에 종류 이름 줄(대화 카드 · 모두 보기) · 설명 줄은 '저렴한 순'을 말하지 않음 · 한 종류 카드는 그대로 (긴 괄호 무리의 여는 괄호 낱말 · 글 끝 ' · ' 뒤 짧은 마디는 rule-line-break-binding 11번)
suites.push("rule-saved-business-not-current", "rule-price-zero-kind-cautions"); // 손님 대화 점검 22차(2026-12-11) — 저장된 사업이 지금 이야기하는 사업이 아니면(다른 사업 종류를 말했고 이번 말에 그 사업이 없음) 상태 덩어리에 '꺼내지 말라' 표시 줄 + 손님 글에서 그 사업(이름 · 첫 사업 문장 · 업종 사전 종류 낱말)에 잇는 문장을 문장째 뺌 / 못 찾은 가격 차례의 주의 줄은 물은 종류의 것만(종류에만 맞는 주의는 표 kinds[].cautions) · 끝줄은 늘 지금 할 수 있는 일(옆 종류 제안뿐이면 그 종류의 문의 글 쓰기 ask) · 말풍선 셋 이하 (줄 끝 짧은 낱말은 rule-line-break-binding 12번)
suites.push("rule-reply-about-this-business", "rule-source-name-readable"); // 손님 대화 점검 23차(2026-12-11) — 사업 생각을 밝힌 말에는 그 사업으로 답함: 첫마디는 저장된 사업이 아니라 바로 앞 답이 정함('이미 물었다'는 바로 앞 답이 같은 사업 종류의 첫마디일 때만 — 저장된 사업과 같은 말도 첫마디) · '사업 아님' 표시는 이번 말에 말한 사업에 안 붙음(종류를 모르면 안 붙임) · 저장된 사업 거르기는 사업을 말한 차례엔 이름으로만(이번 말의 사업 문장을 빼지 않음 · 다 빠지면 원래 글) / 출처 문장의 영문 이름뿐인 출처는 빼거나(한글 이름 출처가 있을 때) 무엇인지로('…정리한 기사' · '찾아본 기사') (두 줄 글의 마지막 줄은 글 자리의 ⅓쯤 이상 — '확인만 해 주세요.'는 rule-line-break-binding 13번)
suites.push("rule-pre-opening-funds"); // 손님 대화 점검 24차(2026-12-11) — 아직 열기 전이라고 말한 손님의 정책자금 · 대출 답은 첫 문단에 '사업자등록을 마친 뒤에 신청' + 예비창업자가 물어볼 곳(확인된 표 · 신청 사이트 · 전화), 가게를 하는 중 · 모름 · 다른 질문은 그대로, AI 가 이미 말했으면 겹치지 않음
suites.push("rule-tie-pick-resolves", "rule-price-tail-plain"); // 손님 대화 점검 25차(2026-12-11) — 가장 낮은 값이 같아도 고를 곳이 남음: 후기가 다른 같은 값 줄보다 많은 줄 하나(1개 대 0개도 · 이유는 그 수 그대로) 또는 모두 한 업체의 지점이면 그 업체가 픽(알약 줄과 말풍선이 같은 줄), 다른 업체이고 값도 후기도 같을 때만 같음 문장 / 부가세를 더한 줄은 '부가세 전 N원'(올린 값 없음) · '부가세가 따로인지' 주의는 부가세 기준을 모르는 줄이 있을 때만(표 vatCautions) · 찾은 수 문장은 '가격이 공개된 곳'을 되풀이하지 않음
suites.push("rule-text-letters-kept", "rule-card-title-one-price-word", "rule-mixed-kind-plain", "rule-steer-line-off-business-only"); // 손님 대화 점검 26차(2026-12-11) — AI 글이 화면에 닿기까지(확정 답 · 말풍선 · 줄바꿈 묶음) 낱말 속 글자는 그대로(일부러 빼는 문장 · 표가 정한 말만 다름 — 제목 오타는 AI 쪽, 지침에 이름은 찾은 글 그대로) / 가격 카드 제목은 값 말 둘로 끝나지 않음('… 비용 가격' 없음) / 종류가 섞인 카드의 다른 종류 줄 문장은 짧은 한 문장(종류를 늘어놓지 않음) / 사업으로 잇는 한 줄은 사업과 상관없는 말의 답에만(세금 · 등록 · 자금 · 값 · 가게 일 질문의 답에서는 뺌)
suites.push("rule-added-sentence-after-opening", "rule-price-published-word", "rule-recommend-available"); // 손님 대화 점검 28차(2026-12-11) — 코드가 AI 답에 덧붙이는 문장은 답의 첫 문단 앞에 서지 않음(관련 사실을 말한 문단 바로 뒤 · 없으면 첫 문단 뒤 · 한 문단이면 그 뒤 — lib/talk/added-sentence.ts 한 곳) · 답이 이미 준 안내(같은 사이트 · 전화)를 다시 넣지 않음(표의 짧은 문장) / 업체 · 가격 문장은 '값을 올린 · 가격을 올려 둔 · 올린 값'(인상으로 읽힘)이 아니라 '공개한'(표 · 코드 글 · 만든 문장 모두 훑음) / 추천은 물은 때 · 곳 · 조건에 지금 맞는 것 두세 개, 하나뿐이면 한 번 더 찾고 맞지 않거나 확인 못 한 것으로 채우지 않음(지침 한 줄 · 주제 낱말 없음)
suites.push("rule-caution-not-in-guide", "rule-count-not-in-subtitle", "rule-list-title-colon"); // 손님 대화 점검 29차(2026-12-11) — 아직 열기 전 손님의 정책자금 답: 사업자등록 조건은 AI 가 말했든 코드가 넣든 첫마디 바로 뒤 · 목록 앞(늦게 말했으면 옮김) · 같은 신청 안내는 한 번(rule-added-sentence-after-opening) / 찾은 수 · 길잡이 문장이 이미 '안내하는 시세'라 말하면 같은 사실의 주의 줄(표 guideCautions)은 뺌 / 카드 아래 말풍선은 카드 설명 줄의 수 · 기준을 되풀이하지 않음(종류 셈 · 가까운 곳 문장만) / 목록 줄 이름이 ':'를 품으면 구분 ':' 뒤 줄바꿈(글자 · 부호 그대로) / 추천: 물은 때의 출처 · 더 오래됐으면 날짜(rule-recommend-available)
suites.push("rule-pick-names-one-thing"); // 손님 대화 점검 30차(2026-12-11) — 말풍선이 픽이라 말하는 것 = 알약 줄이 말하는 것(= 신청서 사무실 칸): 같은 값이 한 업체의 지점들이고 물은 곳에 없으면 카드는 업체 한 줄('코워크시티 · 지점 3곳' + 지점 링크 줄 · lib/providers/rank.ts brandRows), 물은 곳의 지점 · 다른 업체는 그 줄 그대로 · 찾은 수는 지점 하나가 한 곳 (목록 이름 줄의 구분 ':'는 줄바꿈으로 바뀜 · ':'로 끝나는 줄 없음은 rule-list-title-colon 5 · 6 · 그 쌍점 하나는 rule-text-letters-kept 의 이름 붙은 예외)
suites.push("rule-reply-answers-latest"); // 손님 대화 점검 31차(2026-12-11) — 한 차례의 답은 그 차례 손님의 마지막 말에: 손님 말은 늘 마지막 글 · 바로 앞 답이 다른 사업의 가벼운 질문이고 이번 말이 다른 사업이면(둘 다 종류를 알고 겹치지 않을 때만) '앞 질문은 버림' 배경 메모(앞 질문에 답한 말 · 같은 사업엔 없음) · 답 모양을 정하는 도구 결과(첫마디 메모 · 저장 안 함 메모)는 이번 손님 말을 그대로 싣고 그 말의 사업에 답하라고 함(저장된 사업 · 앞 차례 사업 아님) · 지침 biz-start 도 같은 말
suites.push("rule-key-values"); // 손님이 집중해서 봐야 하는 값은 굵게(2026-12-12 사장님 '가격 쪽에는 굵기 볼드 처리해서 전체적으로 가독성 높여') — 카드 종류마다 집중 값 역할 또는 없음 + 까닭(data/talk/card-text.json emphasis) · 부품 하나(components/talk-key-value.tsx) · 굵기 600 이상 · 본문색 · 한 카드 한두 가지 · 말풍선 금액은 글자 그대로 굵게
suites.push("rule-contact-methods"); // 연락 방법 고르기(2026-12-12 사장님 '전화 / 문자 혹은 인스타DM,메일보내기등 선택지가있을경우에 … 문자는 본인핸드폰으로 보내고') — 표 한 곳(data/talk/contact-methods.json) · 확인된 값의 방법만 · 유선 번호에는 문자 없음 · 서버 발송 없음 · 링크 = 카드 글 · AI 전화 하나면 예전 카드
suites.push("rule-toss-look"); // 토스식 2차(2026-12-12 사장님 승인 그림 · "응 적용하고") — 옅은 회색 대화 바탕 · 테두리 · 그림자 없는 흰 카드 r16 · 작은 표는 파랑 한 가지(+ 끝남 회색 글, 초록 · 살구 · 검정 알약 없음) · 큰 굵은 가격 · 글자 대비 4.5 · 흰 말풍선과 흰 카드 사이(값은 lib/look/ours.json toss — 참고 앱 실측과 일부러 다름) · 화면 scripts/ui-rules.d/toss-look.mjs
suites.push("rule-next-say"); // 다음 말 제안(2026-12-12 사장님 '채팅이 끝나면 그다음 채팅을 유도하는 형태') — AI 차례가 끝났고 눌러야 할 카드 · 보기가 없으면 마지막 답 아래 다음 말 2~3개(값은 같은 응답의 suggest_next — AI 추가 호출 0) · 끝 종류 × 카드 × 값(좋음 · 없음 · 나쁨 · 낡음) 모든 칸 · 지어낸 줄 없음 · 손님 입말 · 한 줄 · 기술 말 · 하지 않는 일 · 되풀이 거름 · 보기 칩 길(기기 저장 · 서버 기록)로 다시 열어도 남음(표 data/talk/next-say.json)
suites.push("rule-press-feel"); // 누르는 느낌 · 간격 · 정렬(2026-12-22 사장님 캡처 둘) — 누름 값은 변수 한 곳(표의 press-dim) · :active 에 날 숫자 · transform: scale 없음(전역 누름과 겹쳐 두 번 줄었다) · 줄어드는 것은 transition 에 scale · 움직임 줄이기는 transition 도 · 스위치는 toggle-spring · 아이콘 + 글 띠는 넘치면 왼쪽에서 · 상태 줄 다음 말풍선은 새 무리(12) · 동의 안 함 띠에 [동의하기] · (같은 날 다른 모델 대조 뒤) 앱의 모든 CSS 로 넓힘 — 누르는 것에 닿는 transition 에는 scale · 부품 변수로 줄이는 줄은 움직임 줄이기에서 되돌림 · 누르는 것 안의 누르는 것은 안쪽만 · 동의하러 다녀와도 입력칸의 글은 그대로(저절로 보내지 않음)
suites.push("rule-plan-numbers-one-source"); // 계획서의 판매 건수 · 남는 돈은 한 계산 결과에서만 — 숫자 띠 · 돈 장 표 · 좋은 점 · AI 참고 문장이 같은 경우 이름과 숫자(사업 6가지 + 운영 중 2), 본전은 '본전(이익 0원)'(AI 본문은 저장 전에 바꿈) — 2026-12-13 손님 눈 점검 중고 명품 가방 '한 달 31건 팔면 17만 원' vs 본문 '39건이면 86만 원'
suites.push("rule-screen-text-seen"); // 화면 규칙은 화면 글을 보이는 글로 되돌려 견준다(scripts/ui-rules-seen-text.mjs — 낱말 잇기 U+2060 · 줄이 안 바뀌는 빈칸 U+00A0) — 제품이 넣는 묶음 글자를 모두 되돌림 · 가짜 AI 의 주제 없는 만들기 답 · 끝난 통화 결과가 화면처럼 그려져도 보관함 · 전화 화면 규칙 통과, 틀린 모양은 실패 — 2026-12-13 PR 검사 screen-rules '예를⍽들면' · '알아낸⍽것'
suites.push("rule-screen-empty-scene-account"); // 빈 상태를 꼭 봐야 하는 화면 규칙 장면은 그 규칙만 쓰는 합성 계정으로 연다(공용 syn-1 아님 · 다른 규칙이 안 씀 · 앞에 로그인) — 2026-12-13 PR 검사 screen-rules '검사 못 함: 모음함 빈 상태가 없어요'(archive-miniapp 이 syn-1 에 결과물을 남김)
suites.push("rule-plan-length-budget"); // 계획서는 짧고 읽기 쉽다(품질기준 12번) — 장별 예산 한 곳(length-budget.ts, 채점 한도와 같은 값) · 프롬프트가 표 포함 예산을 받음 · 붙는 계산 블록이 장 예산 안(지켜야 할 선 묶음은 실행 요약 끝) · 숫자 풀이는 맡은 장 한 곳 · 저장 전 괄호 안의 괄호 · 표 칸 줄인 끝맺음 없음 · 넘치면 품질 보완 길로 한 번 줄이기(가짜 AI) — 2026-12-13 망원동 카페 실제 AI 24,774자 · 돈 장 6,148자
suites.push("rule-screen-rule-seen-text"); // 화면 규칙은 대화 글을 그린 모양(줄 안 바뀌는 빈칸 U+00A0 · 묶음 글자 U+2060)이 아니라 보이는 글로 찾는다(화면 안 SEEN_TEXT = seenText · 화면 규칙 폴더는 innerText 그대로 includes 금지) — 2026-12-13 프로필 3칸 '고치기 먼저 말이 없어요'는 제품이 아니라 검사가 옛 글 모양을 봤다(#891 ~ #896 PR 검사)
suites.push("rule-doc-sign-table-seen", "rule-card-scenes-steady"); // 화면 규칙 카드 묶음(2026-12-13 #891~#896 빨강 · 검사 문제 둘) — 문서 카드 규칙은 보기 시트가 그린 그대로의 표 글(묶음 글자 든 머리)로 서명 표를 찾는다(보이는 글로 견줌 — 머리 '서명 또는 인'을 못 찾았다) / 확인 화면 종류 장면은 서버가 어떤 답을 해도 같은 그림(로그인한 검사에서 예약 확인 카드가 404 SCHEDULE_NOT_FOUND 로 사라졌다 — 장면 자료는 확인 화면만 넣는다)
suites.push("rule-screen-account-handoff"); // 화면 폴더 규칙이 끝나면 다음 규칙은 공용 계정(syn-1) · 그 계정 저장본에서 시작한다(scripts/ui-rules-account.mjs) — 2026-12-13 PR 검사 talk-big-text '검사 못 함: Execution context was destroyed'(tab-text-plain 이 다른 계정으로 끝나 다음 syn-1 로그인에 제품의 계정 바뀜 새로고침)
suites.push("rule-doc-card-count"); // 한 카드 안 같은 묶음의 수는 하나 — 서류 카드의 제목 N개 · 표 '준비 n/N' 분모 · 부제 '있어요 n개 · 아직 m개' 합 · 접힌 줄이 같은 수, 그린 줄 = N + 따로 센 '공무원 확인 k개'(서류 표 모든 일 × 상태 7 · 세무사 글 서류 모든 상태 조합) — 2026-12-13 운영 '음식점 · 카페 영업신고 서류 6개' 옆 '준비 0/5'
suites.push("rule-one-turn-no-repeat"); // 한 차례에 같은 내용은 한 번 — 도구 앞뒤 · 여러 걸음 · 한 말풍선 안 어디서든 괄호 · 조사 · 끝말 · 띄어쓰기 · 군말만 다른 다시 씀은 나중 자리에 더 자세한 글 하나, 같은 동작(동사 묶음) · 같은 대상의 '할게요' 뒤 '했어요'면 '할게요'를 뺌, 괄호 말은 낱말이 모두 같을 때만 같은 것(6시간 ≠ 16시간), 글은 비지 않고 다른 말은 남음(lib/talk/repeat-blocks.ts dropRepeatedSentences — 엔진 확정 답) — 2026-12-13 운영 '카페 영업신고 서류 챙겨 줘' → '띄울게요' · '정리했어요' · 위생교육 두 번
suites.push("rule-card-said-where"); // 카드가 어디 있는지 말하는 문장은 맞아야 한다(모든 카드 — 엔진 확정 답 한 곳 lib/talk/card-said-where.ts · 표 data/talk/card-said-where.json) — 이 차례 카드가 글 아래인데 '위에 · 앞에서 · 이미 띄운 카드'면 어디 있는지만 말한 문장은 빼고 다른 말이 든 문장은 자리 말만 '아래'로, 카드를 내지 않은 차례의 '새로 띄웠어요 · 아래 카드 · 띄울게요'는 뺌, 다른 종류 · 예전 카드를 가리키는 맞는 말은 그대로, 글은 비지 않음 — 2026-12-13 운영 '카페 영업신고 서류는 위에 띄운 카드에 정리해 두었어요' + '카드를 새로 띄웠어요' + 글 아래 새 서류 카드
suites.push("rule-row-action-feedback"); // 카드 안 줄 단추를 누른 결과(실패 · 거절 한 줄)는 누른 그 줄 안(또는 그 단추 바로 아래) — 카드 끝 공용 한 줄로 보내지 않음, 성공하면 지움(서류 카드 [있어요] · [파일 올리기] · 연결 카드 목록 · 선택지 · 예약 확인 · 로그인 소셜 단추 + 모든 종류 장면) — 2026-12-13 운영 iOS 375 서류 카드 첫 줄 [있어요] 실패가 카드 맨 아래(화면 밖)에 떠 눌러도 아무 일 없어 보였다
suites.push("rule-no-silent-answer"); // 손님 말에는 늘 보이는 답 — AI 걸음이 suggest_next 만 부르고 끝나는데 이 차례에 보인 것(글 · 카드 · 보기 · 도구 줄 · 결과 줄)이 없으면 닫지 않고 '답을 쓰라'를 실어 한 번만 더(웹 검색 블록 그대로), 그래도 없거나 · 도구 없이 빈 답 · 걸음 상한이면 '답하지 못했어요' 실패 줄, 글 · 카드가 있는 차례와 일부러 조용히 닫는 차례(silent · 자리표시)는 그대로(표 data/talk/next-say.json noAnswer · answerFirst) — 2026-12-14 운영 iOS '식품위생교육은 어디서 받아?'에 웹 검색 두 번 뒤 suggest_next 만, 세 번 중 두 번 화면에 답 없음
suites.push("rule-save-notice-not-answer"); // 저장 알림 한 줄은 답이 아니다(2026-12-22 실제 AI 확인: 저장된 사업 손님 '모아 둔 돈이 2천만 원뿐인데 이걸로 가게를 열어도 될까요' → '적어 뒀어요.' + 칩만) — AI 글 · 카드 · 보기 · 코드가 쓴 물음 · 코드가 쓴 답 줄이 없고 도구의 알림 줄만 있는 차례는 닫기 전에 AI 를 한 번 더(도구 부름 없이 끝난 걸음 · 제안만 부른 걸음 모두 · 보통 한 번 + 글만 한 번 · 걸음 상한 안에서), 끝내 글이 없으면 알림 줄 · 답 글이 있으면 알림 줄은 붙지 않음 · 코드가 쓴 물음 · 알림이 아닌 도구 줄은 예전 그대로 · 알림 표시는 도구 한 곳(lib/talk/notice-line.ts)
suites.push("rule-guessed-rows-not-said"); // 서비스의 짐작 값은 손님이 한 일이 아니다(2026-12-22 실제 AI 확인: 저장된 가죽 공방 손님 '이번 달까지만 하고 그만두려고요' → 짐작 줄의 '스마트스토어'를 손님이 하는 일로 말함) — 상태 글의 짐작 머리 바로 아래 · 첫 짐작 줄 위에 한 줄(짐작이고 손님 말이 아님 · 가진 것 · 하는 것 · 쓰는 것으로 말하지 않음 · 조건으로 또는 짐작이라고 밝혀서), 짐작 줄이 없으면 그 줄도 없음(머리 · '(none)'은 예전 그대로), 손님이 말한 칸에는 없음 · 사업 낱말 없음(lib/talk/business.ts 한 곳)
suites.push("rule-card-hands-durable"); // 대화 카드의 손이 기대는 저장소는 운영 저장 모드에서 메모리가 아니다(2026-12-13 운영: 서류 카드 [있어요] → '서류 목록을 찾지 못했어요' · 다시 연 카드 404 — talkWorkStore 가 메모리뿐이라 배포로 판이 사라짐) — 다시 뜬 서버(새 메모리)에서 판을 읽고 손을 댐 · revision 잠금은 DB 조건부 쓰기 · 남의 계정 해시는 없는 판 · 데모는 메모리 · 표 없음은 메모리, 다른 DB 오류는 던짐 · 표 이름을 쓰는 곳 한정
suites.push("rule-doc-optional"); // 서류 카드의 조건 붙은 서류(임대차 · 동업 · 인허가 · 대리인 …)는 손님 사정을 모르면 '해당할 때만' 묶음 — 수에 넣지 않고 부제가 따로, 손님 말(이 대화 · 저장된 사업 사실)로 정해지면 AI 가 fit 으로 넘겨 해당 없음은 빼고 이름 한 줄 · 해당은 챙길 서류로, 근거 구절 없으면 받지 않음, 끝에 바로 다음 걸음을 묻는다 — 2026-12-15 사장님 iOS 사업자등록 카드 '준비 0/6'(동업계약서 · 자금출처까지 모두 아직)
suites.push("rule-tabs-new-look"); // 네 탭(찾아보기 · 사람 · 모음함 · 내 설정)의 새 모양 — 둥근 흰 카드 반복 대신 흰 바탕 · 선과 띠 · 파랑 하나 · 화면마다 다른 배열(밑줄 탭 · 2열 카드 · 프로필 줄), 채팅은 그대로 — 2026-12-16 사장님 "레이아웃이 다 똑같으니까 기능은 살리되 다른 플랫폼처럼"
suites.push("rule-screen-gaps"); // 화면 여백 맞춤 — 네 탭 큰 제목 같은 높이 · 하위 화면 제목 굵기 같게 · SubScreen 하위 화면은 모두 화면 여백 검사(ui-rules.d/screen-gaps.mjs)에 — 2026-12-16 사장님 "여백 규칙도 제대로 설정되어 있는지 전수조사해"
suites.push("rule-sub-v2-my", "rule-sub-v2-account", "rule-sub-v2-apps", "rule-sub-v2-help");
suites.push("rule-sub-v2-rest-my", "rule-frame-v2", "rule-rest-v2"); // 하위 화면 8개 새 모양(2차 시안) — 계정 보호 · 알림 · 내 계정 · 계정 설정 · 앱 연결 · 대화 프로필 · 문의 · 손님 문의 — 2026-12-16 사장님 "응"(2차 시안대로 적용)
suites.push("rule-sub-v2-my", "rule-sub-v2-account", "rule-sub-v2-apps", "rule-sub-v2-help"); // 하위 화면 8개 새 모양(2차 시안) — 계정 보호 · 알림 · 내 계정 · 계정 설정 · 앱 연결 · 대화 프로필 · 문의 · 손님 문의 — 2026-12-16 사장님 "응"(2차 시안대로 적용)
suites.push("rule-legal-look");
suites.push("rule-sample-homepage-photos");
suites.push("rule-leftover-look", "rule-person-v2");
suites.push("landing-ai-photos"); // 홈페이지 사진 · 로고 AI(그림 AI) 서버 부품 — 스위치 꺼짐이면 채우기 프롬프트가 한 글자도 같다 · 사장님 사진 보존 · 열쇠 미노출
suites.push("landing-ai-photos-route"); // 홈페이지 사진 · 로고 AI 만드는 길 — 저장 함수 · 라우트 순수 부분(한도 · 부분 실패 · 충돌 정리 · 허용 호스트 · 기록) · 스위치 꺼짐이면 화면이 두 번째 요청을 보내지 않는다 · 공개 페이지 안내 줄 · 올리기 라우트 불변
suites.push("rule-ai-photos-stock-slots");
suites.push("rule-ai-photos-no-stock-mix"); // AI 사진이 쓰이는 홈페이지에는 사업을 모르는 고정 사진이 섞여 보이지 않는다(2026-12-24 운영: 애견미용실 메뉴 둘째 칸만 고양이 · 분식집 '사진' 구역에 고깃집 반찬상) — 공개 화면을 그려 <img> 로 센다 · AI 카드 사진 자리 = 그려지는 카드 칸 · AI 사진이 없으면 예전 그대로 · 사장님 사진은 숨기지도 덮지도 않음 · 예전 초안은 다시 만들면 새 규칙
suites.push("rule-apps-one-screen"); // 앱 · 서비스 연결 화면은 하나(/plan/my/apps) — 옛 주소는 값을 그대로 들고 보내기만 · 옛 주소를 적는 곳 없음 · 금고 두 줄은 보관 상자 아래 기본 보기에서만 · ← 대화 → 실행판 → 내 설정 · 금고 옮기기 알림은 새 화면
suites.push("startup-info"); // 찾아보기 세 번째 보기 '창업 정보'(정부 창업 지원사업 공고) — 파서 방어 · 원문 주소 허용 목록 · 마감 정렬 · 스위치 꺼짐이면 탭 둘 그대로 · 열쇠 미노출 · 6시간 캐시와 지난 성공본
suites.push("rule-startup-info-fast"); // 창업 정보 공고 — 손님은 정부 사이트를 기다리지 않는다: 여러 서버가 같이 쓰는 보관함 · 지난 목록 먼저 · 새것은 뒤에서 · 고장이면 예전처럼 — 2026-12-25 운영에서 열 때마다 8~9초
suites.push("rule-startup-match"); // 창업 정보 '내 조건에 맞는 공고' — 판정 표(out 은 지역 · 창업 기간 칸이 어긋날 때만, 글 조건은 늘 조건 확인 필요, fit 은 칸 확인 하나 이상 · 모름 없음) · 빈 조건이면 목록 그대로 · 조건은 이 기기(localStorage)에만 · 기업마당 여덟 분야 · 바깥 호출 상한 · 공고 수 · 응답 크기 상한 — 2026-12-18 사장님 "더 많은 지원사업 · 내 조건에 맞는 공고"
suites.push("rule-startup-highlight"); // 창업 정보 한 번 눌러 고르기 · 노란 형광펜 — 핵심 칠하기(금액 · 비율 · 혜택 수, 잃는 글자 없음 · 연도 · 날짜 · 차수 안 칠함) · 조건은 고르는 순간 바로(저장 단추 없음) · 판정 단추 셋(맞아요 · 확인 필요 · 조건 다름) · 카드 맨 앞 분야 표 · 대상 한 줄 — 2026-12-18 사장님 "버튼 하나로 클릭 한 번으로 체크 선별" · "핵심 내용도 노란색 마스킹"
suites.push("rule-startup-useful"); // 창업 정보 쓸모 있게 가르기 — 공고가 말하지 않은 조건은 확인 까닭이 아님(빈 창업 기간 중립) · K-Startup 대상 = 신청자 종류의 합 · 기관만 받는 공고는 조건 다름 · 기관을 뽑는 공고는 맞아요 불가 · 조건 있으면 맞아요 먼저 목록 하나 · 핵심 칩은 대상 칸에서만(글에서 짐작한 금액 · 혜택 칩 없음) · 쉬운 이유 두 개 · 창업 기간 범위 하나 · 조건 칸 셋 먼저 — 2026-12-19 운영 실측(맞아요 6 · 확인 필요 452)
suites.push("rule-support-finder"); // 대화에서 받을 수 있는 지원사업 찾기 — 조건은 손님 말에서만(정해 둔 값 · 말하지 않은 지역 · 나이 버림) · 한 번 말한 조건은 서버(plan_states 칸 하나, 마이그레이션 없음)에 남아 다시 묻지 않음 · 빈 조건이면 가벼운 질문 둘 · 맞는 공고 먼저 마감 순 상한 · 건수 한 줄 · 글은 코드가 · 꺼지면 도구 없음 · 못 받으면 쉬운 한 줄 · 영문 없음 · 예시 공고 표시 · 읽기만 — 2026-12-19 사장님 "한 번 설정하면 알아서"
suites.push("homepage-photo-consent"); // 홈페이지 AI 사진 — 구글로 보내기 전 따로 받는 동의(가입 때가 아니라 처음 만들 때) · 동의 없으면 403 이고 하루 자리 · 구글 호출 0 · 거절 · 버전 다름 · 읽기 실패도 닫힘 · 화면은 동의 없이 저절로 부르지 않음 · 기존 AI 동의 버전 그대로 — 2026-12-17 사장님 결정
suites.push("homepage-pick-three"); // 홈페이지 시안 셋 고르기 — 처음 만든 홈페이지는 진짜 시안 셋을 보여 주고 한 번 눌러 고른다(첫째 = 오늘 디자인 · 병원은 병원 디자인만 · 같은 AI 글 · 같은 사진) · 기존 저장 길 · 막 만든 초안에만 · 동의 없이 사진 만들기 없음 · 스위치 operators 는 운영자만 — 2026-12-18 사장님 결정
suites.push("rule-homepage-card-opens"); // 대화가 홈페이지 카드를 냈으면 누를 때 홈페이지가 열린다 — 조건 한 곳(카드 · 서버 초안 · 작업실 칸 잠금) · 대화를 마쳤는지는 보지 않는다 — 2026-12-24 운영 앱 예시 사업 점검
suites.push("homepage-ai-looks"); // 홈페이지 AI 시안 — 매번 다른 설계도 셋(사진 중심 · 글 중심 · 색 과감) · 그림 AI 시안 그림(동의 · 엔진 · 한도가 있을 때만, 전화번호 없음) · 고르면 동네 가게 2 위에 같은 설계도 · 스위치 HOMEPAGE_AI_DRAFTS 기본 꺼짐 — 2026-12-18 사장님 "매번 시안이 달라야 해"
suites.push("homepage-mockup-trim"); // 시안 그림 [크게 보기]는 그림 AI 가 남긴 양옆 여백을 잘라 홈페이지가 화면 폭을 채움 · 확실하지 않으면 자르지 않음(lib/landing/mockup-trim.ts) — 2026-12-18 사장님 "시안 크게 보기 작게 나오는 것도 고쳐"
suites.push("homepage-ai-operator-limit"); // 운영자 계정은 홈페이지 AI(글 채우기 · 시안 · 사진) 계정 하루 한도에 안 막힘 · 손님은 가격표 값 그대로 · 전체 합계 안전판은 운영자도 막음 · 세 길 모두 한 곳 판정(lib/landing/homepage-ai-limits.ts) — 2026-12-18 사장님 "운영진 계정인데..?"
suites.push("rule-homepage-refill-offer"); // 채운 적 없는 홈페이지는 다시 열어도 채울 길이 있다(고르기 전엔 저절로 · 고른 뒤엔 [다시 채우기]) · 하루 한도는 한도라고 말한다(2026-12-24 예시 사업 홈페이지)
// AI 사진이 한 장도 없는 홈페이지는 다시 열어도 사진을 만들 길이 있다(판정 한 곳 · 만들 일은 서버와 같은 함수 · 한도는 한도라고 말한다)
suites.push("rule-homepage-photo-offer");
// 화면을 덮는 창은 body 에 붙여 갇히지 않고, 단계마다 닫는 길이 있다(실제 화면 쪽: scripts/ui-rules.d/homepage-covers.mjs)
suites.push("rule-screen-cover");
// Esc · 뒤로는 맨 위 층 하나만 닫는다 · 보이지 않는 창은 키 · 뒤로를 듣지 않는다 — happy-dom 에 실제로 그려 Esc 를 누르고 뒤로를 부른다(2026-12-24 독립 대조: 크게 보기의 Esc 가 바깥 창까지 닫음 · 숨은 창이 뒤로를 삼킴)
suites.push("rule-top-layer-keys");
const logDir = mkdtempSync(join(tmpdir(), "reliability-"));
env.RELIABILITY_LOG_DIR = logDir;
let failures = 0;
suites.push("instagram-publish"); // 인스타그램에 대신 올리기 — 꺼지면 없음 · 내가 시작한 연결만 · 열쇠는 봉인 · 한 번만 올라감 · 올라간 뒤에만 올렸다고 말함 · 사진을 남기지 않음
suites.push("rule-prepared-post"); // 준비된 게시물(브라우저 제어로 올리기) — 올리기 단추는 손님 승인 뒤 한 번만 · 사진 · 글은 엔진만 쥠 · 올라간 것을 본 뒤에만 올렸다고 말함 · 한 번만 띄움 · 사진 남기지 않음
suites.push("rule-my-channel"); // 내 채널(가게 인스타그램 글 만들기) — 글 한도 · 사진 비율 · 보이는 것=저장되는 것 · 하지 않는 일을 했다고 말하지 않는다 · 이 기기에만 저장 (2026-12-18 사장님 "동네 가게 계정도 찾아서 분석하고 앱에 넣어")
suites.push("rule-channel-places"); // 내 채널의 곳 표 — 올리는 곳 · 받는 곳(문의 · 댓글 · 리뷰 · 예약 · 전화 문자)을 한 표로 · 못 찾은 규격은 맞다고 말하지 않는다 · 하지 않는 일을 한다고 말하지 않는다 (2026-12-19 사장님 "올려야 하는 플랫폼 싹 다 파악해서 대응할 수 있게 레이아웃을 짜")
suites.push("rule-channel-adapt"); // 내 채널 곳마다 맞춰 쓰기 — 곳 표에서 부탁 글 · 스스로 검사(빠진 곳 · 지어낸 숫자 · 넘친 글) · 코드가 지킴(금지 표현 · 길이 · 해시태그 수) · 직접 고친 글은 덮지 않는다 · 나가는 글 = 카드의 글 (2026-12-19 사장님 "올릴 곳 누르면 각 SNS · 웹사이트에 맞게 자동으로 … 자정작용을 스스로")
suites.push("rule-final-ui-pass"); // 마지막 화면 다듬기(2026-12-20) — 문의 크기 · 이용 띠는 맞을 때만 · 연결한 서비스만 · 꺼진 기능 알림 줄 없음 · 대화 기록 안내 = 운영 설정 · 자주 묻는 질문은 지금 앱
suites.push("rule-region-pick"); // 지역 고르기(2026-12-22 사장님 "소호오피스를 찾을 때 지역을 고르게 해 줘야 하는 거 아니야?") — 동네에서 찾는 일은 찾기 전에 물음 한 줄 + 지역 카드 · 카드가 보내는 모든 글은 그 지역으로 읽힌다 · 한 번만 묻는다 · 물음과 카드는 늘 함께
suites.push("rule-benefit-attach"); // 혜택 붙이기(2026-12-22 사장님 "사업자를 어디에 내야에 따라 정부정책 … 디테일하게 … 최신화된 정보를 매번 업데이트해서" · "모든 사업에 … 세금감면, 정책이나 도움이 되는 게 있으면 다 자동으로 붙여주거나 알려주거나 선택할 수 있게") — 확인된 표 한 곳(data/facts/benefits.json)의 줄만 · 주소 → 구역 · 오늘 → 판은 코드가 판정 · 가격 답 끝 한 단락 · 지역 카드 꼬리표 · 대화 배경 자료 · 공식 글이 바뀐 줄은 어디에도 안 보임 · 다시 읽기는 못 읽은 것과 바뀐 것을 가른다(가짜 읽기 — 네트워크 0)
suites.push("rule-device-talk-owner"); // 기기 대화의 주인(2026-12-23 미리보기: 계정 A 의 사업 전 대화가 같은 브라우저의 계정 B 화면에 보이고 B 의 서버 기록으로 올라갔다) — 사본에 주인을 적고 서버가 확인한 지금 계정일 때만 읽는다 · 로그아웃 · 계정 바뀜 뒤 oneulstart.talk.* 0 · 주인 확인 없는 읽기 길 없음(소스) · 확인이 없으면 올리지 않고 서버도 주인이 다르면 거절 · 옛 화면의 쓰기(말 보내기 · 기록 올리기 · 지우기)는 그 화면의 주인을 싣고 서버가 지금 계정과 다르면 내용을 쓰기 전에 거절(길을 직접 부름) · 그 답에 화면은 많아야 한 번 새로 고침 · 스스로 새로 불러오는 화면은 이미 한 새 대화 지시(?new=1)를 되풀이하지 않음
suites.push("rule-device-keys"); // 기기 저장소 열쇠 표 한 곳(lib/client/device-keys.json) — 소스의 localStorage · sessionStorage 자리는 모두 표에 있다(모르는 열쇠 = 빨강 · 식으로 만든 열쇠는 이름을 적는다) · 계정 것은 로그아웃 · 계정 바뀜 뒤 하나도 없다 · 지우기는 표를 읽는다 · 남기는 계정 것은 시험의 목록과 같다
suites.push("rule-stated-business-name"); // 손님이 댄 가게 이름이 사업 이름(2026-12-24 운영: "가게 이름은 '꽃담'이에요 …" → '새가게' 등 아홉 건) — 사업을 시작하는 말에서 가게 · 업체 · 상호 이름을 분명히 댔으면 코드가 읽어 확정(칩 [새 사업으로] · 첫 사업 문장 · save_facts 세 길 모두 · 목록 · 물음에 그 이름) · 못 정함 · 고민 · 물음 · 사람 이름은 읽지 않음 · 절차 말('새 사업으로 시작할게요')은 지은 이름 · 업종 짐작을 바꾸지 않음 · 이름을 댄 문장의 업종 짐작은 이름 읽기를 끈 것과 같음(짐작하는 길은 이름 읽기를 부르지 않는다) · 표현 틀은 표 한 곳(data/talk/stated-name.json)
suites.push("plan-local-facts"); // 계획서의 '찾은 값' — 주소 · 숫자 · 이름 · 동네가 찾은 쪽 글과 맞는 값만 표에 오른다(2026-12-25)
suites.push("rule-plan-worth"); // 돈을 받는 계획서의 값어치(2026-12-25 사장님 "계획서를 9,900원 값어치 하게 고쳐") — 돈 나누기 · 남길 돈별 판매 · 바꾸면 · 코드가 정한 결론 · 출처 · 짧음 · 한 번에 쓰기와 예전 길
suites.push("rule-start-path"); // 계획서 끝 '이제 시작해요' — 사업자등록 · 사무실 · 세무사 · 홈페이지 · 첫 홍보로 가는 길이 실제로 있는 곳만, 업종에 맞게
suites.push("rule-docx-columns"); // 워드 표는 칸마다 실제 폭을 가진다(2026-12-26 아이폰 · 맥 미리보기에서 계획서 표가 한 글자 폭으로 찌그러짐) — 워드를 만드는 세 곳 모두
suites.push("rule-guess-fits-budget"); // 우리가 짐작한 월 고정비 때문에 손님에게 '예산을 늘리세요'라고 하지 않는다(2026-12-26 실제 AI 반찬가게 계획서: 예산 2,000만 원에 '모두 6,000만 원은 있어야') — 업종 24 × 예산 5 × 자리 4
suites.push("rule-advice-holds"); // 결론이 말하는 숫자 권고는 손님이 그대로 답했을 때 참이다 — 아무 업종 · 답 · 차례 · 자리에나(2026-12-26 독립 대조 세 번이 매번 다른 틈)
suites.push("rule-sample-links"); // 손님에게 내거는 예시는 하나 — 소개 화면 · 찾아보기 시트 · 도움말이 모두 지금 예시를 열고, 그림도 그 예시(2026-12-27: 소개 화면은 두 번 전 예시를, 도움말은 없어진 화면을 가리켰다)
suites.push("rule-task-samples"); // 지금 되는 일감은 모두, 우리 대화에 실제로 맡겨 받은 결과를 예시로 보여 준다 — 실제 사람 · 가게 · 업체 이름 없음(2026-12-27 사장님: "예시가없는건 ? 니가만들어야하지않니?")
suites.push("rule-sample-files"); // 보이는 완성 예시의 PDF · 워드가 있고 화면의 글과 같다(2026-12-26 운영: 반찬가게 예시 받기가 404)
suites.push("rule-file-pages"); // 돈 내고 받는 파일의 쪽 나누기 — 표의 마지막 한 줄만 다음 쪽에 홀로 남지 않고, 워드 쪽 넘김이 미리보기에서 빈 네모로 보이지 않는다
suites.push("rule-file-words"); // 화면에 보이는 글은 받는 파일(PDF · 워드)에도 모두 있다 — 2026-12-26 실제 카페 계획서의 '부동산에 물어볼 말' 상자가 비어 있었다
suites.push("rule-plan-form"); // 계획서 파일은 정부 사업계획서 양식(2026 예비창업패키지 별첨1)의 차례 · 표 · 글자 크기를 따르고, 대표가 혼자 쓰는 할 일은 붙임에 둔다(2026-12-27 사장님: "제대로된 정부 규격에 맞춘, 그리고 가독성높은 레이아웃")
suites.push("rule-file-amounts"); // 받는 파일(PDF · 워드)에서 금액 · 수는 두 줄로 쪼개지지 않는다 — 2026-12-27 표 글자를 키우자 여덟 칸 표의 누적이 '109,920,00 / 0원'으로 갈라졌다
suites.push("rule-file-inside-paper"); // 받는 PDF 의 글은 어떤 모양에 얼마나 길어도 종이 안에 있고 사라지지 않는다 — 2026-12-27 답이 길면 개요 표가 종이 아래로 나갔다
suites.push("rule-file-notes"); // 받는 파일에서 '※' 안내 · 출처는 딸린 표 · 문단 · 상자의 끝과 같은 쪽에 있다 — 2026-12-27 실제 AI 계획서에서 안내 한 줄만 다음 쪽에 홀로 남았다
suites.push("rule-plan-work-end"); // 계획서를 쓰는 AI 값에는 하루의 끝이 있고 실제로 든 돈으로 잰다 — 한꺼번에 여러 번 · 아주 긴 글 · 며칠 모아 두었다 몰아 쓰기로 정한 값을 넘길 수 있었다(2026-12-27 독립 검토 2 · 3차)
suites.push("rule-homepage-make"); // 홈페이지 제작 99,000원 · 홈페이지 관리 19,000원 — 파는 날 · 단계 · 환불 셈=약관 · 운영자의 문 · 명의자 정보 · 앱에서는 안 판다(2026-12-28 사장님 "이 값으로 시작")
suites.push("rule-consent-list"); // 동의 받는 줄 — [필수] 이름 › …… 체크 · 전체동의는 셋부터 · 처음부터 체크 없음 · 공용 목록 하나(2026-12-28)
suites.push("rule-app-words"); // 화면의 말 — 버튼 · 항목 이름은 한국 앱 · 서비스에서 직접 잰 말로만(lib/measured/ko-labels.json · lib/look/words.json, 2026-12-28 사장님 "제대로 REA하고 규칙에 새겨")
suites.push("rule-tidy-screens"); // 가지런한 화면 — 간격 · 글자 · 모서리 · 채운 단추 하나 · 내부 번호 없음(2026-12-28)
suites.push("rule-screen-eye"); // 사장님 눈 — 화면의 모습(글 · 짜임 · 스타일)이 바뀌면 AI 점검자가 캡처를 보고 통과시켜야 한다(lib/look/eye.json · scripts/eye, 2026-12-29)
suites.push("rule-say-once"); // 첫 화면 점검이 찾은 흠의 규칙 — 동의할 내용은 자르지 않기 · 준비 중을 되는 것처럼 쓰지 않기 · 같은 글 두 번 없음 · 빈 칸은 표로(2026-12-29)
suites.push("rule-css-as-written"); // 빌드된 스타일은 적은 그대로 이긴다 — 옛 브라우저 때문에 :is 가 더 센 이름으로 한 벌 더 나오지 않는다
suites.push("rule-domain-money"); // 도메인 등록은 되돌릴 수 없는 돈 — 환불 답을 기다리는 주문은 등록하지 않고, 거절되면 이어지고, 돈을 낸 등록이 아무도 모르게 멈추지 않는다(가짜 DB · 가짜 등록업체로 실제 길을 돌린다)
suites.push("rule-order-record"); // 결제된 주문의 기록은 겹쳐 써도 사라지지 않는다 — 읽은 때가 그대로일 때만 쓴다(lib/payments/order-record.ts, 2026-12-29)
suites.push("rule-plan-free"); // 사업계획서는 누구에게나 무료 · 하루 몫(계정 · 전체)은 동시에 눌러도, DB 가 끊겨도, 지우고 새로 만들어도 지켜진다 · AI 로 쓰는 서버 길은 모두 그 셈을 지난다 · 살 수 있는 길과 결제로 잇는 글이 없다 — 2026-12-27 사장님 "계획서 자체가 무료로 나오는 게 맞겠네"
suites.push("rule-sample-private"); // 누구나 보는 완성 예시(화면 · PDF · 워드)에 웹에서 찾은 실제 가게 이름 자리와 매물 주소가 없고, 가렸으면 가렸다고 적는다(2026-12-27)
suites.push("rule-listing-values"); // 검색 결과 · 상품 목록 주소에서 찾은 값은 바뀌었을 수 있다고 밝힌다 — 하루 뒤 열어 본 중고 기계 세 줄이 그 주소에 없었다(2026-12-27)
suites.push("rule-old-values"); // 오래된 글에서 찾은 값은 '약 2년 전 글'이 붙는다 — 검색의 날짜('740 days ago')를 한 번도 읽지 못하고 있었다(2026-12-26)
suites.push("rule-model-map"); // AI 모델 이름과 요금은 표 한 곳(lib/llm/models.ts · cost.ts) · 새 모델 살피기(scripts/model-watch.mts)가 못 읽으면 멈춘다 — 2026-12-26 사장님 "새 모델이 나오면 바로바로 적용"
suites.push("rule-plan-exam"); // 새 모델 견주기 시험지는 늘 돌아간다 — 가짜 AI 로 0원, 편당 쓰기 · 검토 두 번
suites.push("rule-llm-short-wait-no-schema"); // 2026-12-28 운영 첫 마디 — 짧게 기다리는 AI 호출에는 준비 시간이 드는 답 모양 틀을 보내지 않는다
suites.push("rule-saved-shop-used"); // 저장된 우리 가게 값은 이미 말한 값 — 표의 모든 일에 그대로 실리고 "말씀하신 적이 없다"고 하지 않는다(2026-12-28 운영: 저장된 지역이 있는데 근무지를 비움)
suites.push("rule-all-registered"); // 규칙 시험은 모두 이 목록에 있다 — 만들고 안 넣으면 PR 에서 한 번도 안 돈다(2026-12-29: 넷이 빠져 있었다)
suites.push("rule-files-open-result"); // 모음함에서 누른 결과는 그 자리에서 열린다 — 대화로 "홈페이지 만들어 줘"를 보내지 않는다 · 결과 시트 안의 결제는 화면 전체로(2026-12-29 운영 앱)
suites.push("rule-amount-shape", "rule-list-item-head-kept", "rule-price-kind-values", "rule-outbound-tap-never-freezes"); // 만들 때 목록에 안 넣어 안 돌던 넷(12-07 · 12-20)
suites.push("rule-login-line-consent"); // 간편 로그인은 로그인 화면 한 줄로 동의가 끝난다 — 로그인 뒤 묻는 화면 없음 · 아이폰 앱만 한 번 · 끈 동의는 로그인으로 안 켜짐(2026-12-30 사장님 "합치기")
suites.push("rule-consent-one-tap"); // 동의할 것이 하나면 단추 한 번 — '동의하고 …' 단추 옆에 체크 칸을 또 두지 않는다 · 설명은 한 줄(2026-12-30 사장님 "디자인도 한줄 깔끔하게딱 … GPT그대로카피해버려")
suites.push("rule-paid-offer-moments"); // 돈을 내는 상품은 필요한 순간에(계획서 끝 · 공개한 홈페이지 · 첫 문의) 값과 함께 한 줄로 · 파는 상품은 모두 첫 화면 요금에 · 파는 이름을 무료라고 부르지 않는다(2027-01-02 사장님 "시작해")
suites.push("rule-page-files"); // 화면을 그리는 파일이 안 오면 깨진 화면을 가리고 스스로 다시 연다(횟수 안에서 · 다 열린 뒤에는 절대) · 새 배포에 지난 배포의 파일을 함께 싣는다(2026-12-30 배포 직후 로그인 화면이 꾸밈 없이 · 로딩에서 멈춤)
suites.push("rule-common-base"); // 공통 기준(2026-12-27 사장님 "애초에 맨 위에 공통 기준을 사업이라는 메커니즘으로") — 맡긴 일은 무엇이든 하려는 것 · 우리 가게 · 어느 가게나 지킬 것 · 찾은 곳을 나란히 놓고 한다. 새 일감은 표에 넣어야 통과
for (const suite of suites) {
  const url = new URL(`./${suite}.test.${["business-intake-ui", "chat-timeline", "brainwave-business-render", "landing-layout-seo-s3"].includes(suite) ? "tsx" : "ts"}`, import.meta.url).href;
  const directEntry = ["artifact-updates", "artifact-update-reservations", "artifact-v3-operating", "proposal-source-staleness"].includes(suite) ? `process.argv.push(${JSON.stringify(new URL(url).pathname)});` : "";
  const result = spawnSync(process.execPath, ["--require", new URL("./ledger-test-runtime.cjs", import.meta.url).pathname, "--import", "tsx", "--input-type=module", "-e", `globalThis.fetch = async () => { throw new Error('External network disabled in reliability tests'); }; ${suite === "business-hub" ? "process.argv.push('--state-only');" : ""} ${directEntry} await import(${JSON.stringify(url)});`], { cwd: new URL("..", import.meta.url), env, encoding: "utf8", timeout: 60000 });
  // 60초를 넘겨 끊긴 시험은 출력 없이 FAIL 로만 보여 가끔 실패하는 시험처럼 보였다(r42) — 시간 초과를 따로 적는다
  const timedOut = result.signal === "SIGTERM" || (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  // 끝난 값이 0 이어도 시험이 스스로 'FAIL …' 줄을 찍었으면 실패다 — 중간에 멈춘 시험이 0 으로 끝나 통과로 세어졌다(2026-12-27 business-intake-prepare)
  const hiddenFail = result.status === 0 && /^FAIL /m.test(`${result.stdout}\n${result.stderr}`);
  console.log(`\n[${suite}] ${hiddenFail ? "FAIL (통과로 끝났지만 FAIL 줄이 있음)" : result.status === 0 ? "PASS" : timedOut ? "FAIL (60초 시간 초과)" : "FAIL"}\n${result.stdout}${result.stderr}`);
  writeFileSync(join(logDir, `${suite}.log`), `${result.stdout ?? ""}`);
  if (result.status !== 0 || hiddenFail) failures++;
}
console.log(`${suites.length - failures}/${suites.length} reliability suites passed`);
process.exitCode = failures ? 1 : 0;
