#!/usr/bin/env bash
# 운영과 같은 빌드(next build, NODE_ENV=production)를 합성 미리보기 설정으로 만든다. 저장소 맨 위에서: bash scripts/preview/build.sh
# 메모리가 적으면 BUILD_LOW_MEMORY=1 bash scripts/preview/build.sh (느리지만 끝까지 간다)
set -euo pipefail
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"
export NODE_ENV=production
node node_modules/next/dist/bin/next build
# 스타일이 적은 그대로 나왔나 — 우리 :is( 가 더 센 옛 이름으로 한 벌 더 나오면 뒤에 적은 스타일이 진다(scripts/rule-css-as-written.test.ts)
if grep -rqE ':-(webkit|moz)-any\(' .next/static --include='*.css'; then echo "빌드된 스타일에 :-webkit-any( 가 있다 — .browserslistrc 를 본다" >&2; exit 1; fi
# 화면 점검(scripts/eye)이 옛 빌드를 새 코드로 알고 찍지 않게, 어느 코드로 만든 빌드인지 적어 둔다
node scripts/eye/look.mjs --stamp
