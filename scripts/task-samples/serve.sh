#!/usr/bin/env bash
# 일감 예시를 만들 미리보기 서버 — AI 자리는 비워 두고 사람(또는 작업 중인 AI)이 step.mjs 로 답한다. 실제 API 호출 0원.
#   bash scripts/task-samples/serve.sh <포트> <요청 · 답을 주고받을 폴더>
set -euo pipefail
PORT="$1"; export RELAY_DIR="$2"
source "$(dirname "${BASH_SOURCE[0]}")/../preview/env.sh"
export NODE_ENV=production
# 대화 스위치는 운영과 같게
export TALK_WEB_SEARCH_ENABLED=1 TALK_WEB_SEARCH_OPEN_TO_ALL=1 TALK_OPEN_TO_ALL=1 OPEN_ALL_TO_SIGNED_IN=1 TALK_EXTRAS_OPEN=1 TALK_CARDS_REST_ENABLED=1 TALK_SUGGEST_ENABLED=1 TALK_SEQ_ENABLED=1
# 문서 내용도 가짜 글 대신 운영과 같은 길로(lib/artifacts/server.ts)
export SYNTHETIC_ARTIFACT_AUTHOR=service
export NODE_OPTIONS="--import ./scripts/task-samples/relay-ai.mjs"
if [ ! -f .next/BUILD_ID ]; then echo "빌드가 없습니다. 먼저 bash scripts/preview/build.sh" >&2; exit 1; fi
exec node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port "$PORT"
