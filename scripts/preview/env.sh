# 합성 미리보기 공통 설정 — build.sh·start.sh·dev.sh·start-real.sh 가 불러 쓴다(직접 실행하지 않는다).
# 비밀 값은 여기에 두지 않는다. 관리자 비밀번호·세션 비밀은 실행 때마다 새로 만든 일회용 값을 쓴다(환경 변수로 넘기면 그 값을 쓴다).
# 모든 합성 기능(가짜 로그인 syn_uid·/api/dev/synthetic-*)은 SYNTHETIC_AUTH=1 + PERSISTENCE_MODE=demo-memory + APP_ENV=prelaunch
# 셋이 모두 맞을 때만 켜진다(lib/synthetic-preview.ts). 운영 배포에는 이 값들이 없다.

# 저장소 맨 위에서 실행한다
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
cd "$REPO_ROOT" || exit 1
if [ ! -x node_modules/.bin/next ]; then echo "node_modules 가 없습니다. 먼저 npm ci 를 실행하세요." >&2; exit 1; fi

# 개인 설정 파일(.env.local 등)이 있으면 멈춘다 — Next 가 그 안의 운영 DB·문자·메일 키를 함께 읽기 때문이다.
# (.env.production 은 저장소에 커밋된 운영 공개 설정이라 그대로 둔다.) 깨끗한 작업 폴더(git worktree·클라우드)에서 실행하세요.
for f in .env .env.local .env.production.local .env.development.local .dev.vars; do
  if [ -f "$f" ]; then echo "멈춤: $f 가 있습니다. 비밀 값이 섞이지 않게 이 파일이 없는 작업 폴더에서 실행하세요." >&2; exit 1; fi
done

random_secret() { node -e 'process.stdout.write(require("node:crypto").randomBytes(24).toString("base64url"))'; }

# 일회용 관리자 비밀번호·세션 비밀(넘겨 준 값이 있으면 그 값). 이 미리보기 서버에만 쓰이고 어디에도 저장하지 않는다.
export ADMIN_CHAT_PASSWORD="${ADMIN_CHAT_PASSWORD:-$(random_secret)}"
export ADMIN_SESSION_SECRET="${ADMIN_SESSION_SECRET:-$(random_secret)}"

export NEXT_TELEMETRY_DISABLED=1
export PERSISTENCE_MODE=demo-memory
export SYNTHETIC_AUTH=1
export APP_ENV=prelaunch
export NEXT_PUBLIC_APP_ENV=prelaunch
# 개발 전용 값(비밀 아님) — 합성 계정의 프로젝트 토큰을 만드는 데만 쓴다
export AUTH_PROJECT_SECRET=synthetic-preview-only-secret
export BUSINESS_JOURNEY_LAB=true
export HOMEPAGE_EDITOR_PREVIEW_EMAILS="${HOMEPAGE_EDITOR_PREVIEW_EMAILS:-syn-1@synthetic.invalid}"
export LLM_TEXT_PROVIDER=anthropic
export PAYMENTS_ENABLED=false
export PROPOSAL_AI_ENABLED=false
export OPERATING_AI_ENABLED=false
export NEXT_PUBLIC_BUSINESS_INTAKE_V2=1
export INTAKE_LIVE_COMMENT=1
export INTAKE_ANSWER_SUGGESTIONS=1
export INTAKE_ESTIMATE=1
export INTAKE_AI_READER=1
export NEXT_PUBLIC_INTAKE_COACH_CHAT=1
export NEXT_PUBLIC_INTAKE_EDIT_CHAT=1
export NEXT_PUBLIC_STUDIO=1
# 자율 채팅(/plan/talk) — 미리보기에서만 켠다(운영 설정 wrangler.jsonc 에는 없다). 운영자 계정(syn-1)에게만 열린다
export TALK_ENABLED="${TALK_ENABLED:-1}"
# 자율 채팅 기억(에피소드) — 미리보기에서만 켠다(운영 설정에는 없다 · 기본 꺼짐). 운영자 계정에게만, 프로세스 메모리에 둔다
export TALK_MEMORY_ENABLED="${TALK_MEMORY_ENABLED:-1}"
# 예약 작업(대화 상대 프로필의 예약 칸 · 상세 · 실행 기록) — 미리보기에서 켠다(운영은 운영 DB 표 확인 뒤 켠다 · 지금은 꺼짐). 화면 규칙 scripts/ui-rules.d/profile-tabs.mjs 가 본다.
# 실행은 합성 미리보기 전용 길(/api/dev/synthetic-schedule-run)이 가짜 AI 로 한 번 돌린다
export TALK_SCHEDULE_ENABLED="${TALK_SCHEDULE_ENABLED:-1}"
# 서버 대화 기록 — 운영과 같게 켠다(운영은 켜져 있음). 저장은 프로세스 메모리. 대화 찾기 · 다른 화면 결과 알림이 이 기록을 읽는다(scripts/ui-rules.d/talk-search.mjs · away-notice.mjs)
export TALK_HISTORY_ENABLED="${TALK_HISTORY_ENABLED:-1}"
# 결과물 만들기(문서 · 이미지 · 미니앱 — lib/artifacts) — 합성 미리보기에서만 켠다(운영 기본값은 꺼짐). 내용은 가짜 AI, 그림은 가짜 엔진
export TALK_ARTIFACTS_ENABLED="${TALK_ARTIFACTS_ENABLED:-1}"
# 연결 권한 · 공유 · 금고 사용 기록 · 계정 보호(내 설정 하위 화면) — 미리보기에서만 켠다(운영 기본값은 꺼짐). 운영자 계정에게만, 저장은 프로세스 메모리
export AGENT_CONNECTION_SETTINGS_ENABLED="${AGENT_CONNECTION_SETTINGS_ENABLED:-1}"
export AGENT_VAULT_LOG_ENABLED="${AGENT_VAULT_LOG_ENABLED:-1}"
export ACCOUNT_PROTECTION_ENABLED="${ACCOUNT_PROTECTION_ENABLED:-1}"
# 사업(대화)별 알림 끄기 — 미리보기에서만 켠다(운영 기본값은 꺼짐). 음성 대화 화면은 미리보기 쿠키(syn_calls=1)를 단 운영자에게 켜진다(lib/talk/calls-server.ts)
export TALK_ROOM_MUTE_ENABLED="${TALK_ROOM_MUTE_ENABLED:-1}"
# 사람 탭 · 직원 연결 아이디어(lib/people/ideas.ts) — 운영 설정에서도 켜져 있다. 로그인한 모든 계정에게, 큰 단추는 대화로 넘긴다(저장 없음)
export PEOPLE_IDEAS_ENABLED="${PEOPLE_IDEAS_ENABLED:-1}"
# 문자 · 알림톡 · 전자서명 연결과 보내기(lib/integrations) — 미리보기에서는 둘 다 켠다. 업체는 가짜(lib/integrations/fake-vendors.ts · 실제 호출 0원),
# 연결 열쇠는 이번 실행에만 쓰는 무작위 32바이트(저장소 · 운영 값과 무관)
export INTEGRATIONS_CONNECT_ENABLED="${INTEGRATIONS_CONNECT_ENABLED:-1}"
export INTEGRATIONS_SEND_ENABLED="${INTEGRATIONS_SEND_ENABLED:-1}"
export CONNECT_VAULT_KEY="${CONNECT_VAULT_KEY:-$(openssl rand -base64 32)}"
# 자체 서명 링크(lib/sign-link) — 미리보기에서만 켠다(운영 기본 꺼짐). 저장은 프로세스 메모리, 업체 · AI 호출 없음
export SIGN_LINK_ENABLED="${SIGN_LINK_ENABLED:-1}"
# 신청(lib/apply) — 미리보기에서만 켠다(운영 기본 꺼짐). 저장은 프로세스 메모리, 문자 · AI 호출 없음(OWNER_SMS_ENABLED 없음)
export APPLY_REQUEST_ENABLED="${APPLY_REQUEST_ENABLED:-1}"
# 손님 문의 AI 답 초안(lib/cs-reply) — 미리보기에서만 켠다(운영 기본 꺼짐). 저장은 프로세스 메모리, AI 는 아래 가짜 AI(0원)
export CS_REPLY_ENABLED="${CS_REPLY_ENABLED:-1}"
# 네이버 톡톡 문의 받기(lib/cs-talktalk) — 미리보기에서만 켠다(운영 기본 꺼짐). 저장은 프로세스 메모리, 보내기는 아래 가짜 AI 파일(fake-anthropic.mjs)이 가로채 바깥에 나가지 않는다
export CS_TALKTALK_ENABLED="${CS_TALKTALK_ENABLED:-1}"
# 카카오톡 채널 문의 받기(lib/cs-kakao) — 미리보기에서만 켠다(운영 기본 꺼짐). 보내기(Event API)는 가짜 AI 파일(fake-anthropic.mjs)이 가로챈다
export CS_KAKAO_ENABLED="${CS_KAKAO_ENABLED:-1}"
# 셸에 남아 있을지 모르는 운영 DB·다른 AI 키를 지운다
unset SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY NEXT_PUBLIC_SUPABASE_URL NEXT_PUBLIC_SUPABASE_ANON_KEY OPENAI_API_KEY

# 가짜 AI — api.anthropic.com 으로 가는 요청만 가로채 합성 답을 준다(실제 호출 0원). start-real.sh 는 이 두 줄을 덮어쓴다.
export ANTHROPIC_API_KEY=synthetic-not-a-real-key
export NODE_OPTIONS="--import ./scripts/synthetic-e2e/fake-anthropic.mjs"
