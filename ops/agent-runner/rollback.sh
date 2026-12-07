#!/usr/bin/env bash
# 바로 전 이미지로 되돌린다 — deploy.sh 가 빌드 전에 남겨 둔 oneul-agent-runner:previous 를 다시 쓴다(빌드하지 않는다).
#   bash ops/agent-runner/rollback.sh <ssh 호스트별칭>
set -euo pipefail
HOST="${1:?ssh 호스트별칭을 주세요}"
BASE="${AGENT_BASE_DIR:-/opt/oneul-agent}"
ssh "$HOST" BASE="$BASE" bash -s <<'REMOTE'
set -euo pipefail
docker image inspect oneul-agent-runner:previous >/dev/null 2>&1 || { echo "× 되돌릴 이미지(oneul-agent-runner:previous)가 없어요"; exit 1; }
docker tag oneul-agent-runner:current oneul-agent-runner:failed 2>/dev/null || true
docker tag oneul-agent-runner:previous oneul-agent-runner:current
cd "$BASE/app/ops/agent-runner"
# 옛 판이 돌던 일을 마무리하기를 기다린다(SIGTERM → 최대 AGENT_DRAIN_MAX_MINUTES). 급하면: 같은 줄에 --timeout 30 을 붙이면 30초 뒤 남은 일을 끊고 바꾼다
docker compose -p oneul-agent up -d --no-build --force-recreate
for _ in $(seq 1 60); do
  # 새 모양({"ok":true,"draining":false,…}) · 내려가기 전 판의 모양({"ok":true}) 둘 다 — 되돌리는 판이 어느 쪽일지 모른다
  case "$(curl -fsS --max-time 2 http://127.0.0.1:18311/healthz 2>/dev/null)" in '{"ok":true}'|'{"ok":true,"draining":false,'*) echo "○ 전 이미지로 되돌렸어요"; exit 0;; esac
  sleep 2
done
echo "× 되돌린 이미지도 뜨지 않아요:"; docker logs --tail 30 oneul-agent-runner 2>&1 | sed 's/^/  /'; exit 1
REMOTE
