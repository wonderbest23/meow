import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync } from "node:fs";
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
suites.push("ksic", "business-intake-coverage", "intake-estimate", "intake-scripted-journey", "ascii-worker-bundle", "auth-link-rescue", "plan-operating-and-units");
suites.push("intake-live-comment", "intake-answer-suggestions", "local-suggestions", "financial-engine-unify", "safe-next");
suites.push("platform-legal", "token-expiry", "intake-login", "launch-pricing", "plan-cost-cap", "fact-patch", "fact-highlight", "plan-eval", "cashflow-scenarios", "section-prompt-v3", "stream-usage", "operator-account", "design-normalize", "pending-sections", "review-keep-unresolved", "confirmed-name", "brainwave-business-render", "landing-ai-fill", "landing-contact-method", "landing-share-card", "landing-photo-library", "landing-themes", "llm-cost", "operating-homepage", "domain-purchase", "weekly-report", "customer-sms", "parallel-sections", "industry-playbooks", "business-types", "big-industry-paths", "marketing-kit", "plan-section-guard", "review-cache", "intake-amount-check");
suites.push("launch-notifications", "auth-email-confirmation");
suites.push("apple-iap", "apple-notifications", "google-play-iap");
suites.push("pay-guards");
suites.push("service-requests");
suites.push("public-data");
suites.push("domain-registrar");
suites.push("lead-retention");
suites.push("schema-readiness");
suites.push("launch-scope");
suites.push("synthetic-preview");
suites.push("business-design");
suites.push("agent-recipes", "agent-service-brief", "agent-auto-fill", "agent-board", "agent-chat", "agent-offer", "agent-run", "agent-vault-sealed", "agent-claude-brain", "agent-remote", "agent-api", "agent-server", "agent-connections", "agent-vault-api", "agent-vault-log", "vault-access", "agent-connect-run", "agent-offices", "agent-identity");
suites.push("business-facts", "business-facts-answer", "login-claim-empty-guest", "reply-suggestion-once", "test-price");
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
suites.push("ui-rules-folder", "ui-rules-check");
suites.push("talk-engine", "talk-screen", "talk-no-questionnaire");
suites.push("talk-history");
suites.push("talk-memory");
suites.push("talk-plan-optional");
suites.push("approval-card");
suites.push("talk-cards", "talk-card-parts");
suites.push("voice-core", "talk-voice-phone");
suites.push("voice-call-screen", "room-mute");
suites.push("talk-builtin-tools");
suites.push("notify-work", "notify-work-wired", "notice-rules", "notice-sync", "client-server-only");
suites.push("explore-tasks", "prefs-autonomy", "settings-menu", "settings-store");
suites.push("usage-period");
suites.push("talk-daily-limit"); // 대화 하루 한도 — 새벽 4시 창 · 꼭 N 번 · 띠 단추 · 새 표 하나(TALK_DAILY_LIMIT_ENABLED 기본 꺼짐)
suites.push("measured-values-2"); // 내 설정 · AI 동의 실측 값(14 X-09 · X-17 · Y-42)
suites.push("explore-showcase", "explore-crowdfund");
suites.push("measured-values-4"); // 로그인 안내 · 사람 탭 실측 값(14 X-20 · X-21 · Y-47 · Y-55)
suites.push("work-parts");
suites.push("talk-explore-start", "talk-work-tool");
suites.push("agent-general", "talk-general", "talk-flow", "talk-send");
suites.push("talk-frame-measured", "five-tabs-measured", "person-profile");
suites.push("talk-compare-card");
suites.push("talk-extras");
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
suites.push("agent-live-rtc");
suites.push("agent-payment-guard");
suites.push("phone-frame");
suites.push("ai-transfer-consent");
suites.push("talk-entry");
suites.push("connect-mcp");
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
suites.push("talk-web-search");
suites.push("intro-site-measured");
suites.push("hero-lens"); // 첫 화면 블랙홀 렌즈 — 대체 길 · 넘침 · 글/단추가 위 · 숨으면 멈춤 · 세로 스크롤 양보
suites.push("web-app-only");
suites.push("vault-info");
suites.push("connect-apps");
suites.push("agent-vault-login");
suites.push("db-client-write-lockdown"); // 손님 역할의 DB 쓰기 정책 0 · projects 쓰기 권한 거둠 · 앱은 운영 키로만
suites.push("no-secrets"); // 민감값 검사는 시각 숫자에 낀 우연 일치로 떨어지지 않는다(scripts/lib/no-secrets.ts)
suites.push("retention-purge");
suites.push("erase-rows");
suites.push("talk-seq");
suites.push("reference-rules-guards"); // 참고 앱 규칙 표(lib/rules/reference-rules.json) — ✅ 줄은 행동 시험이 지키고, ⚠ · ❌ 수는 기준표보다 늘 수 없다(2026-12-05 사장님: 뼈대를 우리도)
suites.push("measured-registry", "measured-coverage"); // 참고 앱 실측 값 한 곳(lib/measured/registry.json) · 시험이 표 대신 숫자를 새로 적지 않는다(2026-12-05 사장님 규칙)
// 목록 밖이던 시험(2026-12-05 감사 ④-3) — 돌려 보니 통과해서 목록에 넣는다. 목록 밖에 두는 시험은 scripts/reliability-exclusions.mts 에 까닭과 함께(scripts/suite-list-complete.test.ts)
suites.push("admin-session", "ai-narrative", "auto-draft", "beta-internal-boundary", "brief-edit", "brief-highlights", "business-coach-attachment", "business-coach-concurrency");
suites.push("business-coach-job", "business-engine", "business-intake-edit-filter", "business-intake-ideas", "business-intake-resource-links", "business-intake-resources", "business-reality", "career-connector");
suites.push("claim-safety", "consult-carry", "consult", "customer-center-storage", "deck-narrative", "direct-idea-planner", "direct-paid-consistency", "document-completion");
suites.push("document-editor", "document-source-url", "draft-package-domain", "execution-loop", "financial-workbook", "followup-loop", "font-subset", "grant-matcher");
suites.push("home-actions", "home-copy-motion", "home-hero-motion", "home-phone-device", "home-phone-motion", "home-polish", "home-scroll-choreography", "home-sequence-motion");
suites.push("home-workspace-demo", "idea-proposer", "intake-beta-readiness", "journey", "landing-domain", "llm-budget-boundaries", "llm-config", "llm-http524");
suites.push("llm-stop-reasons", "market-citation-guard", "market-plan", "market-research", "openai-reality-gate", "openai-session", "operations-engine", "owner-pay-safety");
suites.push("owner-report-sms", "owner-sms-relay", "owner-sms", "paid-report-quality", "plain-language-prompt", "plan-analyzer", "plan-empty-owner-isolation", "plan-market-research");
suites.push("plan-merge", "plan-quarantine", "plan-review-resolution", "plan-review", "plan-store-capacity", "plan-target-plan", "planning-inputs", "quality-assurance");
suites.push("quality-repair", "rate-limit", "recommendation-trust", "refinement-studio", "regional-coverage", "resolution-reachability", "review-digest", "rewrite-cost");
suites.push("service-ops", "setup-wizard", "stage-generator", "support-chat");
suites.push("suite-list-complete", "preview-switches", "talk-flow-timing"); // 시험 목록 · 미리보기 스위치 · 대화 시각(가짜 시계) — 2026-12-05 감사 ④
suites.push("capacitor-plugin-methods"); // 앱 부품 메서드 이름이 자바 · 코틀린 예약어가 아니다 · 웹이 부르는 메서드는 모든 기기에 있다(2026-12-05 goto 로 안드로이드 빌드 실패)
suites.push("back-stack"); // 안드로이드 뒤로 단추 — 듣개 한 곳 · Esc 로 닫히는 창은 모두 뒤로 표에(2026-12-05 뒤로 누르면 앱이 꺼짐)
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/KEY|TOKEN|SECRET|PASSWORD|SUPABASE|DATABASE_URL/.test(key)));
Object.assign(env, { NODE_ENV: "test", PERSISTENCE_MODE: "demo-memory", SUPABASE_URL: "", SUPABASE_SERVICE_ROLE_KEY: "", OPENAI_API_KEY: "", ANTHROPIC_API_KEY: "" });
// 규칙 표 검사(rules-inventory)는 맨 끝에 돌며, ✅ 줄이 드는 시험이 이번 실행에서 실제로 통과 줄(ok 이름)을 냈는지 이 기록으로 본다
suites.push("rules-inventory");
const logDir = mkdtempSync(join(tmpdir(), "reliability-"));
env.RELIABILITY_LOG_DIR = logDir;
let failures = 0;
// RELIABILITY_ONLY=a,b 로 몇 개만 돌릴 수 있다(고칠 때). 같은 이름이 두 번 있어도 한 번만 돈다
const only = process.env.RELIABILITY_ONLY?.split(",").map((s) => s.trim()).filter(Boolean);
const runList = [...new Set(suites)].filter((suite) => !only || only.includes(suite));
for (const suite of runList) {
  const url = new URL(`./${suite}.test.${existsSync(new URL(`./${suite}.test.tsx`, import.meta.url)) ? "tsx" : "ts"}`, import.meta.url).href;
  const directEntry = ["artifact-updates", "artifact-update-reservations", "artifact-v3-operating", "proposal-source-staleness"].includes(suite) ? `process.argv.push(${JSON.stringify(new URL(url).pathname)});` : "";
  const result = spawnSync(process.execPath, ["--require", new URL("./ledger-test-runtime.cjs", import.meta.url).pathname, "--import", "tsx", "--input-type=module", "-e", `globalThis.fetch = async () => { throw new Error('External network disabled in reliability tests'); }; ${suite === "business-hub" ? "process.argv.push('--state-only');" : ""} ${directEntry} await import(${JSON.stringify(url)});`], { cwd: new URL("..", import.meta.url), env, encoding: "utf8", timeout: 60000 });
  // 60초를 넘겨 끊긴 시험은 출력 없이 FAIL 로만 보여 가끔 실패하는 시험처럼 보였다(r42) — 시간 초과를 따로 적는다
  const timedOut = result.signal === "SIGTERM" || (result.error as NodeJS.ErrnoException | undefined)?.code === "ETIMEDOUT";
  console.log(`\n[${suite}] ${result.status === 0 ? "PASS" : timedOut ? "FAIL (60초 시간 초과)" : "FAIL"}\n${result.stdout}${result.stderr}`);
  writeFileSync(join(logDir, `${suite}.log`), `${result.stdout ?? ""}`);
  if (result.status !== 0) failures++;
}
console.log(`${runList.length - failures}/${runList.length} reliability suites passed`);
process.exitCode = failures ? 1 : 0;
