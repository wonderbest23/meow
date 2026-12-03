#!/usr/bin/env bash
# 작업 서버를 서버에서 지운다 — 이름이 oneul-agent 로 시작하는 컨테이너 · 네트워크 · 이미지만. 다른 서비스 · nginx · .env 는 그대로 둔다.
#   bash ops/agent-runner/remove.sh <ssh 호스트별칭>            컨테이너 · 네트워크 · 이미지
#   bash ops/agent-runner/remove.sh <ssh 호스트별칭> --purge    + 비용 장부 · 작업 요약 · 올린 소스까지
# nginx 설정(sites-enabled/oneul-agent.conf)과 /opt/oneul-agent/.env 는 README '지우는 법'대로 직접 지운다.
set -euo pipefail
HOST="${1:?ssh 호스트별칭을 주세요}"
PURGE="${2:-}"
BASE="${AGENT_BASE_DIR:-/opt/oneul-agent}"
ssh "$HOST" BASE="$BASE" PURGE="$PURGE" bash -s <<'REMOTE'
set -euo pipefail
if [ -f "$BASE/app/ops/agent-runner/compose.yml" ]; then (cd "$BASE/app/ops/agent-runner" && docker compose -p oneul-agent down --remove-orphans) || true; fi
docker rm -f oneul-agent-runner >/dev/null 2>&1 || true
docker network rm oneul-agent-net >/dev/null 2>&1 || true
for tag in current previous failed; do docker image rm "oneul-agent-runner:$tag" >/dev/null 2>&1 || true; done
docker image prune -f --filter label=oneul-agent.image=runner >/dev/null 2>&1 || true
echo "○ 컨테이너 · 네트워크 · 이미지를 지웠어요"
if [ "$PURGE" = "--purge" ]; then
  rm -rf "$BASE/work/data" "$BASE/work/profiles"
  find "$BASE/app" -mindepth 1 -delete
  echo "○ 비용 장부 · 작업 요약 · 올린 소스를 지웠어요 ($BASE/.env 와 폴더는 남아 있어요)"
fi
docker ps -a --filter name=oneul-agent --format '남은 것: {{.Names}}' | grep . || echo "○ oneul-agent 컨테이너가 남아 있지 않아요"
REMOTE
