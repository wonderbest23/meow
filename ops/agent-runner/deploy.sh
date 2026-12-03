#!/usr/bin/env bash
# 작업 서버를 서버에 올린다 — 이 Mac 에서 돌린다.
#   bash ops/agent-runner/deploy.sh <ssh 호스트별칭>
# 하는 일: 필요한 소스만 /opt/oneul-agent/app 에 올림 → 이미지 빌드 → 띄움 → healthz 확인.
# 건드리는 것은 /opt/oneul-agent/app, 이름이 oneul-agent 로 시작하는 컨테이너 · 이미지 · 네트워크뿐이다.
# /opt/oneul-agent/.env(비밀값) · nginx · 다른 컨테이너 · 다른 서비스에는 손대지 않는다. .env 는 이름만 확인하고 값은 읽지 않는다.
set -euo pipefail
HOST="${1:?ssh 호스트별칭을 주세요 (예: bash ops/agent-runner/deploy.sh myserver)}"
BASE="${AGENT_BASE_DIR:-/opt/oneul-agent}"
cd "$(dirname "$0")/../.."
STAGE="$(mktemp -d)"
trap 'rm -rf "$STAGE"' EXIT

echo "[1/5] 올릴 묶음 만들기"
bash ops/agent-runner/stage.sh "$STAGE/app"

echo "[2/5] 서버 확인 — 폴더 · 도커 · 환경값 이름"
ssh "$HOST" BASE="$BASE" bash -s <<'REMOTE'
set -euo pipefail
[ -d "$BASE/app" ] && [ -d "$BASE/work" ] || { echo "  × $BASE/app · $BASE/work 폴더가 없어요"; exit 1; }
[ -f "$BASE/.env" ] || { echo "  × $BASE/.env 가 없어요"; exit 1; }
docker compose version >/dev/null || { echo "  × docker compose 를 쓸 수 없어요"; exit 1; }
# 값은 읽지 않고 이름만 본다
names="$(sed -n 's/^\([A-Z_][A-Z0-9_]*\)=.*/\1/p' "$BASE/.env")"
for need in AGENT_RUNNER_KEY ANTHROPIC_API_KEY AGENT_ALLOWED_ORIGINS; do
  echo "$names" | grep -qx "$need" || echo "  ! $BASE/.env 에 $need 가 없어요 — 없으면 시작하지 않거나(열쇠) 손님 화면이 붙지 못해요(Origin)"
done
for never in AGENT_VERIFY_FAKE_SITE AGENT_BRAIN; do
  if echo "$names" | grep -qx "$never"; then echo "  × $BASE/.env 에 검증 전용 값 $never 가 있어요 — 지우고 다시 하세요"; exit 1; fi
done
echo "  ○ 확인"
REMOTE

echo "[3/5] 소스 올리기 → $HOST:$BASE/app (이 폴더 안만 바뀐다)"
rsync -az --delete "$STAGE/app/" "$HOST:$BASE/app/"

echo "[4/5] 이미지 빌드 · 띄우기 (몇 분 걸려요)"
ssh "$HOST" BASE="$BASE" bash -s <<'REMOTE'
set -euo pipefail
mkdir -p "$BASE/work/data" "$BASE/work/profiles"
cd "$BASE/app/ops/agent-runner"
# 컨테이너는 work 폴더 주인(전용 계정)의 번호로 돈다 — 비밀값이 아니다
printf 'AGENT_UID=%s\nAGENT_GID=%s\n' "$(stat -c %u "$BASE/work")" "$(stat -c %g "$BASE/work")" > .env
# 되돌릴 수 있게 지금 이미지를 previous 로 남긴다
if docker image inspect oneul-agent-runner:current >/dev/null 2>&1; then docker tag oneul-agent-runner:current oneul-agent-runner:previous; fi
before="$(docker images -q -f dangling=true; echo none)"
docker compose -p oneul-agent build
docker compose -p oneul-agent up -d --remove-orphans
# 다시 빌드해서 이름을 잃은 옛 이미지를 지운다 — 이 이미지의 이름표가 붙은 것만(current · previous 는 남는다)
docker image prune -f --filter label=oneul-agent.image=runner >/dev/null 2>&1 || true
# 이번 빌드가 남긴 이름 없는 중간 이미지도 지운다 — 빌드 전부터 있던 것(다른 서비스 것일 수 있다)은 두고
# (윗겹을 지우면 아랫겹이 드러나므로 새로 드러나는 것이 없을 때까지 되풀이한다)
for _ in $(seq 1 40); do
  new="$(docker images -q -f dangling=true | grep -vxF "$before" || true)"
  [ -n "$new" ] || break
  removed=0
  for id in $new; do if docker image rm "$id" >/dev/null 2>&1; then removed=1; fi; done
  [ "$removed" = "1" ] || break
done
REMOTE

echo "[5/5] 확인"
ssh "$HOST" bash -s <<'REMOTE'
set -euo pipefail
for _ in $(seq 1 60); do
  if [ "$(curl -fsS --max-time 2 http://127.0.0.1:18311/healthz 2>/dev/null)" = '{"ok":true}' ]; then
    echo "  ○ healthz {\"ok\":true}"
    docker ps --filter name=oneul-agent-runner --format '  {{.Names}}  {{.Status}}  {{.Ports}}'
    docker logs oneul-agent-runner 2>&1 | grep -E 'agent runner up|주의|검증 전용' | tail -5 | sed 's/^/  /'
    exit 0
  fi
  sleep 2
done
echo "  × 뜨지 않았어요 — 마지막 로그:"
docker logs --tail 30 oneul-agent-runner 2>&1 | sed 's/^/    /'
echo "  되돌리기: bash ops/agent-runner/rollback.sh <호스트별칭>"
exit 1
REMOTE
