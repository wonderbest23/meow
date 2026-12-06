#!/usr/bin/env bash
# 작업 서버 이미지를 만드는 데 필요한 소스만 한 폴더에 모은다 — deploy.sh(서버에 올릴 때) · verify-local.sh(이 Mac 검증)가 같은 묶음을 쓴다.
#   bash ops/agent-runner/stage.sh <모을 폴더>
# 들어가는 것: lib/agent · lib/prefs/autonomy.ts('어디까지 알아서 할까요' 표 — 순수 모듈) · lib/rules/human-demands.json(손님에게 넘기는 장면 표) · lib/rules/identity-methods.json(간편인증 수단 표) — 둘 다 데이터만 · scripts/agent-runner · ops/agent-runner. 비밀값 파일(.env*) · node_modules · 나머지 저장소는 들어가지 않는다.
set -euo pipefail
cd "$(dirname "$0")/../.."
OUT="${1:?모을 폴더를 주세요}"
rm -rf "$OUT"
mkdir -p "$OUT/lib/prefs" "$OUT/lib/rules" "$OUT/scripts" "$OUT/ops"
cp -R lib/agent "$OUT/lib/agent"
cp lib/prefs/autonomy.ts "$OUT/lib/prefs/autonomy.ts"
cp lib/rules/human-demands.json "$OUT/lib/rules/human-demands.json"
cp lib/rules/identity-methods.json "$OUT/lib/rules/identity-methods.json"
cp -R scripts/agent-runner "$OUT/scripts/agent-runner"
cp -R ops/agent-runner "$OUT/ops/agent-runner"
# 혹시 섞여 있더라도 올리지 않는다
find "$OUT" \( -name '.env*' -o -name '.dev.vars' -o -name 'node_modules' -o -name '.DS_Store' \) -prune -exec rm -rf {} +
git rev-parse --short HEAD > "$OUT/REVISION" 2>/dev/null || true
