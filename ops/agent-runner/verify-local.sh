#!/usr/bin/env bash
# 이 Mac(또는 도커가 있는 아무 컴퓨터)에서 컨테이너를 통째로 검증한다 — 실제 AI · 실제 서버 0번, 비용 0원.
#   bash ops/agent-runner/verify-local.sh [캡처를 둘 폴더]      (SKIP_SITE_PROBE=1 을 주면 홈택스 첫 화면 열기는 건너뛴다)
#   포트: 작업 서버 VERIFY_PORT(기본 60351) · 가짜 금고 API VAULT_PORT(기본 60352). ONLY_CONNECT=1 이면 [11] 화면 있는 크롬 + 연결만 돈다
# 하는 일: 이미지 빌드 → 시작 거부 확인 → compose 로 띄움(127.0.0.1:60351, 검증 전용 스위치) → smoke.mjs 3단계 → 홈택스 첫 화면 캡처 1장 → 전부 정리.
# 운영과 같은 compose.yml · seccomp · 제한을 그대로 쓴다. 다른 점은 포트 · 임시 열쇠 · 도커 볼륨(이 Mac 의 폴더는 도커 VM 에 안 보인다)뿐.
set -euo pipefail
cd "$(dirname "$0")/../.."
SHOTS="${1:-}"
PORT="${VERIFY_PORT:-60351}"
VAULT_PORT="${VAULT_PORT:-60352}"
VAULT_PID=""
TMP="$(mktemp -d)"
ENV_FILE="$TMP/verify.env"
export AGENT_ENV_FILE="$ENV_FILE" AGENT_HOST_PORT="$PORT" AGENT_DATA_SOURCE=verify-data AGENT_WORK_SOURCE=verify-work AGENT_IMAGE_TAG=verify
COMPOSE=(docker compose -f ops/agent-runner/compose.yml)
NAME=oneul-agent-runner
KEY="$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("hex"))')"
VAULT_KEY="v1:$(node -e 'process.stdout.write(require("node:crypto").randomBytes(32).toString("base64"))')"
FAILED=0

cleanup() {
  if [ -n "$VAULT_PID" ]; then kill "$VAULT_PID" >/dev/null 2>&1 || true; wait "$VAULT_PID" 2>/dev/null || true; fi
  "${COMPOSE[@]}" down --volumes --remove-orphans >/dev/null 2>&1 || true
  docker rm -f oneul-agent-probe >/dev/null 2>&1 || true
  docker volume rm oneul-agent-verify-shots >/dev/null 2>&1 || true
  if [ "${KEEP_IMAGE:-0}" != "1" ]; then
    docker image rm oneul-agent-runner:verify >/dev/null 2>&1 || true
    # 빌드가 남긴 이름 없는 중간 이미지 — 이 스크립트가 빌드하는 동안 새로 생긴 것만 지운다(전부터 있던 것은 두고)
    # (윗겹을 지우면 아랫겹이 드러나므로 새로 드러나는 것이 없을 때까지 되풀이한다)
    for _ in $(seq 1 40); do
      new="$(docker images -q -f dangling=true | grep -vxFf "$TMP/dangling-before" 2>/dev/null || true)"
      [ -n "$new" ] || break
      removed=0
      for id in $new; do if docker image rm "$id" >/dev/null 2>&1; then removed=1; fi; done
      [ "$removed" = "1" ] || break
    done
  fi
  rm -rf "$TMP"
}
trap cleanup EXIT

write_env() { # 검증용 환경값 — 임시 열쇠. $1 = 넘겨받기 대기 상한(분), $2 = 하루 시작 횟수(기본 3), 나머지 = 더 넣을 줄
  local minutes="$1" runs="${2:-3}"; shift; shift || true
  { for line in "$@"; do echo "$line"; done; } > "$ENV_FILE.extra"
  cat > "$ENV_FILE" <<ENV
AGENT_RUNNER_KEY=$KEY
AGENT_VAULT_KEY=$VAULT_KEY
AGENT_ALLOWED_ORIGINS=https://oneulstart.com
AGENT_MAX_CONCURRENT=2
AGENT_GLOBAL_DAILY_RUN_LIMIT=$runs
AGENT_HANDOFF_TIMEOUT_MINUTES=$minutes
AGENT_DRAIN_MAX_MINUTES=0.05
AGENT_VERIFY_FAKE_SITE=1
AGENT_BRAIN=scripted
ENV
  cat "$ENV_FILE.extra" >> "$ENV_FILE"; rm -f "$ENV_FILE.extra"
}
wait_healthy() {
  for _ in $(seq 1 60); do
    if curl -fsS --max-time 2 "http://127.0.0.1:$PORT/healthz" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  echo "  × 작업 서버가 뜨지 않았어요"; docker logs --tail 30 "$NAME" 2>&1 | sed 's/^/    /'; return 1
}
smoke() { SMOKE_URL="http://127.0.0.1:$PORT" SMOKE_KEY="$KEY" SMOKE_CONTAINER="$NAME" SMOKE_STATE="$TMP/state.json" SMOKE_VAULT_URL="http://127.0.0.1:$VAULT_PORT/api/agent/vault" node --import tsx ops/agent-runner/smoke.mjs "--phase=$1" || FAILED=1; }
expect_refusal() { # $1 = 이름, 나머지 = docker run 에 줄 환경값
  local name="$1"; shift
  local out code=0
  out="$(docker run --rm --read-only --tmpfs /tmp --cap-drop ALL --security-opt no-new-privileges:true "$@" oneul-agent-runner:verify 2>&1)" || code=$?
  if [ "$code" = "78" ] && echo "$out" | grep -q "시작하지 않아요"; then echo "  ○ $name → 시작 거부(종료 78)"; else echo "  × $name → 종료 $code"; FAILED=1; fi
}

echo "[0] 이미지 빌드 — 서버에 올리는 것과 같은 묶음(stage.sh)만으로"
{ docker images -q -f dangling=true; echo none; } > "$TMP/dangling-before"
bash ops/agent-runner/stage.sh "$TMP/ctx"
export AGENT_BUILD_CONTEXT="$TMP/ctx"
"${COMPOSE[@]}" build --quiet
echo "  이미지 크기: $(docker images oneul-agent-runner:verify --format '{{.Size}}')"

if [ "${ONLY_CONNECT:-0}" != "1" ]; then
echo "[0-1] server 모드 시작 거부"
expect_refusal "열쇠 없음" -e ANTHROPIC_API_KEY=x
expect_refusal "열쇠가 32자 미만" -e AGENT_RUNNER_KEY=short-key -e ANTHROPIC_API_KEY=x
expect_refusal "Claude 열쇠 없음(대본 두뇌로 실제 사이트를 돌리지 않는다)" -e "AGENT_RUNNER_KEY=$KEY"
expect_refusal "대본 두뇌를 검증 스위치 없이" -e "AGENT_RUNNER_KEY=$KEY" -e AGENT_BRAIN=scripted
expect_refusal "금고 API 주소가 https 가 아님" -e "AGENT_RUNNER_KEY=$KEY" -e ANTHROPIC_API_KEY=x -e AGENT_VAULT_API_URL=http://oneulstart.com/api/agent/vault

echo "[0-2] compose 로 띄움 — 127.0.0.1:$PORT"
write_env 30
"${COMPOSE[@]}" up -d >/dev/null 2>&1
wait_healthy
BOOT_LOG="$(docker logs "$NAME" 2>&1)"
if grep -q "검증 전용 스위치 AGENT_VERIFY_FAKE_SITE=1" <<<"$BOOT_LOG"; then echo "  ○ 검증 전용 스위치가 켜지면 시작 로그에 크게 경고한다"; else echo "  × 경고가 없어요"; FAILED=1; fi
echo "  바인드: $(docker port "$NAME" 18311/tcp)"
smoke main

# 검증 환경은 내려가기 한도가 3초(AGENT_DRAIN_MAX_MINUTES=0.05) — 손님 차례에 멈춰 있는 일(r3)이 한도에 닿아 '다시 시작돼 멈췄어요'로 닫히는 길을 본다
echo "[7-0] 컨테이너를 다시 띄움(SIGTERM → 돌던 일 기다림 3초 → 정리 → 다시 시작)"
STOP_START=$(date +%s)
docker stop "$NAME" >/dev/null
echo "  내려가는 데 $(( $(date +%s) - STOP_START ))초 · 종료 번호 $(docker inspect "$NAME" --format '{{.State.ExitCode}}')(0 이면 스스로 정리하고 내려감)"
[ "$(docker inspect "$NAME" --format '{{.State.ExitCode}}')" = "0" ] || FAILED=1
docker start "$NAME" >/dev/null
wait_healthy
smoke restart

echo "[8-0] 넘겨받기 대기 상한을 0.1분으로 바꿔 새로 띄움"
"${COMPOSE[@]}" down --volumes >/dev/null 2>&1
write_env 0.1
"${COMPOSE[@]}" up -d >/dev/null 2>&1
wait_healthy
smoke timeout

echo "[9] 로그에 민감한 값이 없는지(컨테이너 로그 전체)"
LOGS="$(docker logs "$NAME" 2>&1)"
for secret in "$KEY" "${VAULT_KEY#v1:}" "smoke-손님-입력" "달빛 반찬" "smoke-owner" "token="; do
  if grep -qF -- "$secret" <<<"$LOGS"; then echo "  × 로그에 나왔어요: ${secret:0:6}…"; FAILED=1; fi
done
echo "  ○ 열쇠 · 금고 열쇠 · 손님 입력 · 사업 정보 · 손님 번호 · 입장권이 로그에 0번 ($(echo "$LOGS" | wc -l | tr -d ' ')줄)"
"${COMPOSE[@]}" down --volumes >/dev/null 2>&1
fi

echo "[11-0] 화면 있는 크롬(AGENT_CHROME_HEADLESS=0 · 가상 화면) + 금고 API(이 Mac 의 가짜 오늘창업 금고)로 새로 띄움"
FAKE_VAULT_KEY="$KEY" node --import tsx ops/agent-runner/fake-vault.mjs "$VAULT_PORT" >/dev/null 2>&1 &
VAULT_PID=$!
# 컨테이너에서 이 Mac 으로 가는 주소 — 전용 네트워크에서도 통하게 번호로 적는다
HOST_IP="$(docker run --rm oneul-agent-runner:verify sh -c 'getent hosts host.docker.internal | cut -d" " -f1' 2>/dev/null | head -1)"
[ -n "$HOST_IP" ] || HOST_IP=host.docker.internal
write_env 30 10 "AGENT_CHROME_HEADLESS=0" "AGENT_VAULT_API_URL=http://$HOST_IP:$VAULT_PORT/api/agent/vault"
"${COMPOSE[@]}" up -d >/dev/null 2>&1
wait_healthy
BOOT_LOG="$(docker logs "$NAME" 2>&1)"
if grep -q "chrome=headed" <<<"$BOOT_LOG" && grep -q "vault=remote" <<<"$BOOT_LOG"; then echo "  ○ 시작 로그: chrome=headed · vault=remote"; else echo "  × 시작 로그에 chrome=headed · vault=remote 가 없어요"; docker logs --tail 5 "$NAME" 2>&1 | sed 's/^/    /'; FAILED=1; fi
smoke headed
smoke connect
echo "[11-1] 컨테이너를 다시 띄움 — 메모리에 있던 것은 사라지고, 금고 API 에 둔 것만 남는다"
docker stop "$NAME" >/dev/null
[ "$(docker inspect "$NAME" --format '{{.State.ExitCode}}')" = "0" ] && echo "  ○ 화면 있는 크롬 · 가상 화면까지 스스로 정리하고 내려감(종료 번호 0)" || { echo "  × 종료 번호 $(docker inspect "$NAME" --format '{{.State.ExitCode}}')"; FAILED=1; }
docker start "$NAME" >/dev/null
wait_healthy
smoke reconnect
LOGS="$(docker logs "$NAME" 2>&1)"
for secret in "$KEY" "${VAULT_KEY#v1:}" "smoke-손님-입력" "달빛 반찬" "smoke-owner" "token=" "$HOST_IP:$VAULT_PORT"; do
  if grep -qF -- "$secret" <<<"$LOGS"; then echo "  × 로그에 나왔어요: ${secret:0:6}…"; FAILED=1; fi
done
echo "  ○ 열쇠 · 금고 열쇠 · 손님 입력 · 사업 정보 · 손님 번호 · 입장권 · 금고 API 주소가 로그에 0번 ($(echo "$LOGS" | wc -l | tr -d ' ')줄)"
"${COMPOSE[@]}" down --volumes >/dev/null 2>&1
kill "$VAULT_PID" >/dev/null 2>&1 || true; wait "$VAULT_PID" 2>/dev/null || true; VAULT_PID=""

if [ "${SKIP_SITE_PROBE:-0}" = "1" ]; then
  echo "[10] 홈택스 첫 화면 열기는 건너뜀(SKIP_SITE_PROBE=1)"
else
echo "[10] 컨테이너 안 크롬으로 홈택스 첫 화면 1번(아무것도 누르거나 입력하지 않음)"
docker volume create oneul-agent-verify-shots >/dev/null
# 캡처는 도커 볼륨에 쓰고 꺼낸다(/data 는 이미지에서 실행 사용자의 것이라 새 볼륨도 쓸 수 있다)
if docker run --name oneul-agent-probe --read-only --tmpfs /tmp:size=256m,mode=1777 --shm-size 512m --cap-drop ALL \
    --security-opt no-new-privileges:true --security-opt seccomp=ops/agent-runner/seccomp-chrome.json --memory 2500m \
    -e AGENT_RUNNER_TMP=/tmp/probe -v oneul-agent-verify-shots:/data oneul-agent-runner:verify \
    node /app/probe.cjs https://hometax.go.kr/ /data/hometax-first-screen.png; then
  if [ -n "$SHOTS" ]; then mkdir -p "$SHOTS" && docker cp oneul-agent-probe:/data/hometax-first-screen.png "$SHOTS/" >/dev/null && echo "  캡처: $SHOTS/hometax-first-screen.png"; fi
else
  echo "  × 홈택스 첫 화면을 열지 못했어요"; FAILED=1
fi
fi

echo
if [ "$FAILED" = "0" ]; then echo "검증 통과 — 컨테이너 · 볼륨 · 이미지를 정리합니다"; else echo "검증 실패 — 위의 × 를 보세요"; fi
exit "$FAILED"
