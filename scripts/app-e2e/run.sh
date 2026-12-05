#!/usr/bin/env bash
# 앱 자동 시험 — 사람 손 · 사장님 로그인 · 실제 AI · 운영 DB 없이 우리 앱을 시뮬레이터/에뮬레이터에서 손님처럼 눌러 보고
# 단계마다 캡처와 통과/실패를 남긴다(2026-12-04 사장님: "앱 테스트도 자동으로 니가 했으면 하는데").
#
#   bash scripts/app-e2e/run.sh ios        아이폰 시뮬레이터 두 대(375 · 414pt)를 한 대씩 차례로
#   bash scripts/app-e2e/run.sh android    안드로이드 에뮬레이터 한 대(412dp 쯤) — mobile/android 가 있을 때
#
# 결과: ~/Developer/meow-app-e2e-shots/<날짜>/report.md — 기기마다 단계 표 · 캡처 · 실패한 단계의 까닭과 그 순간 화면.
#
# 하는 일(새 프로그램을 내려받지 않는다 — Xcode · Homebrew 의 android-commandlinetools · 이 저장소의 node_modules · npm 캐시만):
#   1 시험 서버 복제본(<결과 폴더>/.work/server — .env.local 없음, node_modules 는 APFS 복제)에서 scripts/app-e2e/server.ts 를 띄운다
#     = 합성 미리보기(next dev · 가짜 AI · 메모리 DB · 합성 로그인) + 작업 서버 검증 전용(대본 두뇌 · 가짜 가게)
#   2 앱을 '시험 빌드'로 만든다 — mobile/ 을 .work 에 복사하고 그 복사본의 capacitor 설정만 시작 주소를 이 Mac 의 합성 로그인으로 바꾼다.
#     저장소의 capacitor.config.json · Xcode 프로젝트 · 운영 사이트는 건드리지 않는다. 아이폰 시험 빌드의 번들 이름은 com.oneulstart.app.e2e(진짜 앱과 따로 깔린다)
#   3 기기마다 서버를 새로 띄우고(메모리 DB 처음부터) 앱을 새로 깔아 한 바퀴를 돈다. 시뮬레이터는 한 번에 한 대 — 끝나면 끈다.
#      아이폰  mobile/e2e-ios(별도 UI 시험 프로젝트 · XCUITest)가 설치된 앱을 번들 이름으로 조종한다
#      안드로이드  scripts/app-e2e/android-flow.mjs 가 adb + uiautomator 로 같은 흐름을 누른다
#
# 바꿀 수 있는 값(환경 변수):
#   APP_E2E_OUT_ROOT   결과 폴더 (기본 ~/Developer/meow-app-e2e-shots)
#   APP_E2E_PORT       시험 서버 포트 — 이 값부터 세 개 (기본 60481)
#   APP_E2E_ONLY       한 기기만 (예: 375 · 414 · android)
#   APP_E2E_IOS_DEVICES  "이름:기기종류 …" (기본 "oneul-e2e-375:iPhone-13-mini oneul-e2e-414:iPhone-11") — 없으면 만든다(내려받기 없음)
#   APP_E2E_ANDROID_SERIAL  돌릴 에뮬레이터(adb 이름). 없으면 켜져 있는 에뮬레이터 하나 · 그것도 없으면 APP_E2E_AVD 를 켠다(새 AVD 는 만들지 않는다)
#
# PR 검사에는 넣지 않는다(맥 러너 비용) — 앱 PR 은 병합 전에 이 한 줄을 이 Mac 에서 돌린다(HANDOFF.md 16장).
set -euo pipefail

PLATFORM="${1:-}"
if [ "$PLATFORM" != "ios" ] && [ "$PLATFORM" != "android" ]; then
  echo "쓰는 법: bash scripts/app-e2e/run.sh ios | android" >&2; exit 64
fi

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
OUT_ROOT="${APP_E2E_OUT_ROOT:-$HOME/Developer/meow-app-e2e-shots}"
WORK="$OUT_ROOT/.work"
DAY_DIR="$OUT_ROOT/$(date +%Y-%m-%d)"
PORT="${APP_E2E_PORT:-60481}"
IOS_BUNDLE="com.oneulstart.app.e2e"
ANDROID_PACKAGE="com.oneulstart.app"
START_PATH="/api/dev/synthetic-login?uid=syn-1&next=%2Fplan%2Ftalk%3Fnew%3D1"
ANDROID_HOME="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
ADB="$(command -v adb || echo "$ANDROID_HOME/platform-tools/adb")"
mkdir -p "$WORK" "$DAY_DIR"

say() { printf '[app-e2e] %s\n' "$*"; }
die() { printf '[app-e2e] 멈춤: %s\n' "$*" >&2; exit 1; }

SERVER_PID=""
BOOTED_SIM=""
stop_server() {
  if [ -n "$SERVER_PID" ] && kill -0 "$SERVER_PID" 2>/dev/null; then kill "$SERVER_PID" 2>/dev/null || true; wait "$SERVER_PID" 2>/dev/null || true; fi
  SERVER_PID=""
}
cleanup() {
  stop_server
  if [ -n "$BOOTED_SIM" ]; then xcrun simctl shutdown "$BOOTED_SIM" >/dev/null 2>&1 || true; fi
}
trap cleanup EXIT

port_busy() { lsof -nP -iTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1; }
for p in "$PORT" "$((PORT + 1))" "$((PORT + 2))"; do port_busy "$p" && die "포트 $p 를 다른 프로그램이 쓰고 있어요 — APP_E2E_PORT=<다른 포트> 로 다시 돌려 주세요"; done

lock_hash() { shasum -a 256 "$1" | cut -c1-16; }

# ── 1. 시험 서버 복제본 ─────────────────────────────────────────────
prepare_server_copy() {
  local copy="$WORK/server" source_modules
  [ -e "$REPO/node_modules" ] || die "저장소에 node_modules 가 없어요 — 저장소 맨 위에서 npm ci 를 먼저"
  source_modules="$(cd "$REPO/node_modules" && pwd -P)"
  mkdir -p "$copy"
  say "시험 서버 복제본 맞추는 중 ($copy)"
  rsync -a --delete --exclude '/.git' --exclude '/node_modules' --exclude '/.next' --exclude '/.open-next' --exclude '/.wrangler' \
    --exclude '/.env*' --exclude '/.dev.vars' --exclude '/mobile' "$REPO/" "$copy/"
  local want; want="$(lock_hash "$REPO/package-lock.json")"
  if [ ! -d "$copy/node_modules" ] || [ "$(cat "$WORK/.server-modules-lock" 2>/dev/null)" != "$want" ]; then
    say "node_modules 복제(APFS — 내려받기 없음)"
    rm -rf "$copy/node_modules"
    cp -cR "$source_modules" "$copy/node_modules"
    echo "$want" > "$WORK/.server-modules-lock"
  fi
  # 개발 서버의 'N' 단추(Next.js 개발 표시)가 아래 탭 '대화' 칸을 덮는다 — 복제본의 설정에서만 끈다(저장소 next.config.ts 는 그대로)
  sed -i '' 's/poweredByHeader: false,/poweredByHeader: false, devIndicators: false,/' "$copy/next.config.ts"
  grep -q "devIndicators: false" "$copy/next.config.ts" || say "주의: 개발 표시 단추를 끄지 못했어요(next.config.ts 모양이 바뀜) — 아래 탭 '대화'를 누르는 단계가 가려질 수 있어요"
}

start_server() {
  local log="$1" ready="$WORK/server.ready"
  rm -f "$ready"
  ( cd "$WORK/server" && APP_PORT="$PORT" READY_FILE="$ready" exec node --import tsx scripts/app-e2e/server.ts ) > "$log" 2>&1 &
  SERVER_PID=$!
  local waited=0
  until [ -f "$ready" ]; do
    kill -0 "$SERVER_PID" 2>/dev/null || { tail -20 "$log" >&2; die "시험 서버가 멈췄어요(기록: $log)"; }
    [ "$waited" -ge 420 ] && { tail -20 "$log" >&2; die "시험 서버가 7분 안에 뜨지 않았어요(기록: $log)"; }
    sleep 2; waited=$((waited + 2))
  done
  say "시험 서버 준비 (${waited}초)"
}

# ── 2. 앱 시험 빌드의 원본 복사본 ──────────────────────────────────
# $1 = 앱이 열 주소의 호스트 부분(아이폰 127.0.0.1 · 안드로이드도 adb reverse 로 127.0.0.1)
stage_mobile() {
  local src="$WORK/mobile-src" origin="$1"
  mkdir -p "$src"
  rsync -a --delete --exclude 'node_modules' --exclude 'ios/App/build' --exclude 'ios/DerivedData' --exclude 'android/.gradle' \
    --exclude 'android/app/build' --exclude 'android/build' --exclude 'e2e-ios' "$REPO/mobile/" "$src/"
  local want; want="$(lock_hash "$REPO/mobile/package-lock.json")"
  if [ ! -d "$src/node_modules" ] || [ "$(cat "$WORK/.mobile-modules-lock" 2>/dev/null)" != "$want" ]; then
    say "앱 꾸러미 맞추는 중(npm 캐시에서만 — --offline)"
    rm -rf "$src/node_modules"
    ( cd "$src" && npm ci --offline --no-audit --no-fund --ignore-scripts >/dev/null ) \
      || die "npm 캐시에 앱 꾸러미가 없어요 — 내려받기가 필요해요(사장님 허락 뒤 mobile 에서 npm ci)"
    echo "$want" > "$WORK/.mobile-modules-lock"
  fi
  # 시험 빌드의 시작 주소 — 복사본의 설정만 바꾼다(저장소 mobile/capacitor.config.json 은 그대로)
  APP_E2E_URL="http://$origin:$PORT$START_PATH" node -e '
    const fs = require("fs"); const file = process.argv[1]; const c = JSON.parse(fs.readFileSync(file, "utf8"));
    const url = new URL(process.env.APP_E2E_URL);
    c.server = { ...(c.server || {}), url: url.href, cleartext: true, allowNavigation: [...new Set([...(c.server?.allowNavigation || []), url.hostname])] };
    fs.writeFileSync(file, JSON.stringify(c, null, 2) + "\n");
  ' "$src/capacitor.config.json"
}

# ── 결과 표 ───────────────────────────────────────────────────────
write_meta() { # $1 기기 폴더 $2 플랫폼 $3 이름 $4 기기 종류 $5 종료 코드 $6 시작(초)
  node -e '
    const fs = require("fs"); const [dir, platform, tag, model, code, started] = process.argv.slice(1);
    fs.writeFileSync(`${dir}/meta.json`, JSON.stringify({ platform, tag, model, exit: Number(code), seconds: Math.round(Date.now() / 1000 - Number(started)) }, null, 2));
  ' "$@"
}

GIT_LINE="$(cd "$REPO" && echo "$(git rev-parse --abbrev-ref HEAD 2>/dev/null) @ $(git rev-parse --short HEAD 2>/dev/null)$( [ -n "$(git status --porcelain 2>/dev/null)" ] && echo ' (작업 폴더에 커밋 안 한 변경 있음)')")"
FAILED=0

# ── 3-a. 아이폰 ───────────────────────────────────────────────────
run_ios() {
  command -v xcodebuild >/dev/null || die "Xcode 가 없어요"
  stage_mobile 127.0.0.1
  local src="$WORK/mobile-src"
  ( cd "$src" && npx cap copy ios >/dev/null ) || die "capacitor 복사(cap copy ios)가 실패했어요"
  # 번들 이름은 복사본의 Xcode 프로젝트에서만 바꾼다 — 앱 com.oneulstart.app → $IOS_BUNDLE, 확장(위젯 등) com.oneulstart.app.X → $IOS_BUNDLE.X
  # (명령줄 PRODUCT_BUNDLE_IDENTIFIER 한 값은 확장까지 앱과 같은 이름으로 덮어써 설치가 'Mismatched bundle IDs' 로 실패한다)
  sed -i '' -E "s/(PRODUCT_BUNDLE_IDENTIFIER = \"?)com\.oneulstart\.app([.;\"])/\1$IOS_BUNDLE\2/" "$src/ios/App/App.xcodeproj/project.pbxproj"
  say "앱 시험 빌드 만드는 중(xcodebuild · 시뮬레이터용)"
  ( cd "$src/ios/App" && xcodebuild build -project App.xcodeproj -scheme App -configuration Debug -sdk iphonesimulator \
      -destination 'generic/platform=iOS Simulator' -derivedDataPath "$WORK/DerivedData-app" \
      -onlyUsePackageVersionsFromResolvedFile -skipPackageUpdates ) > "$WORK/build-ios-app.log" 2>&1 \
    || { tail -30 "$WORK/build-ios-app.log" >&2; die "앱 빌드 실패(기록: $WORK/build-ios-app.log)"; }
  local app_path="$WORK/DerivedData-app/Build/Products/Debug-iphonesimulator/App.app"
  say "UI 시험 묶음 만드는 중(mobile/e2e-ios)"
  ( cd "$REPO/mobile/e2e-ios" && xcodebuild build-for-testing -project OneulE2E.xcodeproj -scheme OneulE2E \
      -destination 'generic/platform=iOS Simulator' -derivedDataPath "$WORK/DerivedData-e2e" ) > "$WORK/build-ios-e2e.log" 2>&1 \
    || { tail -30 "$WORK/build-ios-e2e.log" >&2; die "UI 시험 빌드 실패(기록: $WORK/build-ios-e2e.log)"; }

  local devices="${APP_E2E_IOS_DEVICES:-oneul-e2e-375:iPhone-13-mini oneul-e2e-414:iPhone-11}"
  for entry in $devices; do
    local name="${entry%%:*}" kind="${entry#*:}" tag="${entry%%:*}"; tag="${tag##*-}"
    if [ -n "${APP_E2E_ONLY:-}" ] && [ "$APP_E2E_ONLY" != "$tag" ]; then continue; fi
    local udid
    udid="$(xcrun simctl list devices -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const d=JSON.parse(s).devices;for(const r in d)for(const x of d[r])if(x.name===process.argv[1]&&x.isAvailable){console.log(x.udid);return}})' "$name")"
    if [ -z "$udid" ]; then
      local runtime
      runtime="$(xcrun simctl list runtimes -j | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{for(const r of JSON.parse(s).runtimes){if(r.isAvailable&&r.platform==="iOS"&&(r.supportedDeviceTypes||[]).some(t=>t.identifier.endsWith("."+process.argv[1]))){console.log(r.identifier);return}}})' "$kind")"
      [ -n "$runtime" ] || die "시뮬레이터 종류 $kind 를 돌릴 iOS 런타임이 없어요"
      udid="$(xcrun simctl create "$name" "com.apple.CoreSimulator.SimDeviceType.$kind" "$runtime")"
      say "시뮬레이터 만듦: $name ($kind)"
    fi
    local dir="$DAY_DIR/ios-$tag" started; started="$(date +%s)"
    rm -rf "$dir"; mkdir -p "$dir/logs"
    say "── 아이폰 $tag ($name · $kind) ──"
    start_server "$dir/logs/server.log"
    # 시험 전용 시뮬레이터를 처음 상태로 — 앱을 지워도 웹 저장소(동의 쿠키 · 대화 기록)가 남아 첫 손님 흐름이 달라졌다(2026-12-04 확인)
    #   지우기(erase)는 이 시험이 만든 시뮬레이터(oneul-e2e-*)만. 다른 이름을 주면 앱과 그 데이터 폴더만 지운다
    xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
    case "$name" in oneul-e2e-*) xcrun simctl erase "$udid" ;; esac
    xcrun simctl boot "$udid"
    BOOTED_SIM="$udid"
    xcrun simctl bootstatus "$udid" -b >/dev/null
    case "$name" in oneul-e2e-*) ;; *)
      local data; data="$(xcrun simctl get_app_container "$udid" "$IOS_BUNDLE" data 2>/dev/null || true)"
      xcrun simctl uninstall "$udid" "$IOS_BUNDLE" >/dev/null 2>&1 || true
      [ -n "$data" ] && rm -rf "$data" ;;
    esac
    # 처음 켠 시뮬레이터의 키보드 안내(밀어서 입력하기)가 화면 절반을 덮지 않게
    xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true >/dev/null 2>&1 || true
    xcrun simctl spawn "$udid" defaults write com.apple.keyboard.preferences DidShowGestureKeyboardIntroduction -bool true >/dev/null 2>&1 || true
    xcrun simctl install "$udid" "$app_path"
    local code=0
    TEST_RUNNER_E2E_OUT="$dir" TEST_RUNNER_E2E_BUNDLE_ID="$IOS_BUNDLE" \
      xcodebuild test-without-building -project "$REPO/mobile/e2e-ios/OneulE2E.xcodeproj" -scheme OneulE2E \
        -destination "id=$udid" -derivedDataPath "$WORK/DerivedData-e2e" \
        -resultBundlePath "$WORK/results/ios-$tag-$(date +%H%M%S).xcresult" > "$dir/logs/xcodebuild.log" 2>&1 || code=$?
    write_meta "$dir" ios "$tag" "$kind" "$code" "$started"
    [ "$code" -eq 0 ] || FAILED=1
    stop_server
    xcrun simctl shutdown "$udid" >/dev/null 2>&1 || true
    BOOTED_SIM=""
    say "아이폰 $tag: $([ "$code" -eq 0 ] && echo 통과 || echo "실패(코드 $code)")"
  done
}

# ── 3-b. 안드로이드 ───────────────────────────────────────────────
run_android() {
  [ -d "$REPO/mobile/android" ] || { say "안드로이드 앱 프로젝트(mobile/android)가 아직 이 가지에 없어요 — 앱 담당 2단계가 병합된 뒤 돌려 주세요"; exit 3; }
  [ -x "$ADB" ] || die "adb 가 없어요($ADB)"
  local java_home="${JAVA_HOME:-}"
  if [ -z "$java_home" ]; then for j in /opt/homebrew/opt/openjdk@21 /opt/homebrew/opt/openjdk; do [ -x "$j/bin/java" ] && { java_home="$j/libexec/openjdk.jdk/Contents/Home"; [ -d "$java_home" ] || java_home="$j"; break; }; done; fi
  [ -n "$java_home" ] || die "자바(JDK)가 없어요 — 안드로이드 빌드에 필요해요"
  local serial="${APP_E2E_ANDROID_SERIAL:-}"
  if [ -z "$serial" ]; then
    local running; running="$("$ADB" devices | awk 'NR>1 && $2=="device" {print $1}')"
    if [ "$(printf '%s\n' "$running" | grep -c .)" -eq 1 ]; then serial="$running"
    elif [ -z "$running" ] && [ -n "${APP_E2E_AVD:-}" ]; then
      say "에뮬레이터 켜는 중: $APP_E2E_AVD (새 AVD 는 만들지 않는다)"
      "$ANDROID_HOME/emulator/emulator" -avd "$APP_E2E_AVD" -no-snapshot-save -no-boot-anim >/dev/null 2>&1 &
      "$ADB" wait-for-device
      until [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 2; done
      serial="$("$ADB" devices | awk 'NR>1 && $2=="device" {print $1; exit}')"
    else
      die "어느 에뮬레이터로 돌릴지 모르겠어요 — 켜진 것: [$(echo $running)]. APP_E2E_ANDROID_SERIAL=<이름> 또는 (아무것도 안 켜져 있으면) APP_E2E_AVD=<AVD 이름>. 목록: $("$ANDROID_HOME/emulator/emulator" -list-avds 2>/dev/null | tr '\n' ' ')"
    fi
  fi
  stage_mobile 127.0.0.1
  local src="$WORK/mobile-src"
  # sync = copy + 안드로이드 설정 갱신(server.cleartext → usesCleartextTraffic, 복사본에서만)
  ( cd "$src" && npx cap sync android >/dev/null ) || die "capacitor 맞추기(cap sync android)가 실패했어요"
  printf 'sdk.dir=%s\n' "$ANDROID_HOME" > "$src/android/local.properties"
  say "앱 시험 빌드 만드는 중(gradle assembleDebug — 캐시된 gradle 만)"
  ( cd "$src/android" && JAVA_HOME="$java_home" ANDROID_HOME="$ANDROID_HOME" ./gradlew --offline -q assembleDebug ) > "$WORK/build-android.log" 2>&1 \
    || { tail -30 "$WORK/build-android.log" >&2; die "안드로이드 빌드 실패(기록: $WORK/build-android.log) — 캐시에 없는 꾸러미가 필요하면 내려받기 허락이 필요해요"; }
  local apk; apk="$(ls "$src"/android/app/build/outputs/apk/debug/*.apk | head -1)"
  local dir="$DAY_DIR/android" started; started="$(date +%s)"
  rm -rf "$dir"; mkdir -p "$dir/logs"
  say "── 안드로이드 ($serial) ──"
  start_server "$dir/logs/server.log"
  # 에뮬레이터의 127.0.0.1:포트 → 이 Mac(화면 서버 · 작업 서버 화면 연결)
  "$ADB" -s "$serial" reverse "tcp:$PORT" "tcp:$PORT" >/dev/null
  "$ADB" -s "$serial" reverse "tcp:$((PORT + 1))" "tcp:$((PORT + 1))" >/dev/null
  "$ADB" -s "$serial" uninstall "$ANDROID_PACKAGE" >/dev/null 2>&1 || true
  "$ADB" -s "$serial" install -r "$apk" > "$dir/logs/install.log" 2>&1 || die "앱 설치 실패(기록: $dir/logs/install.log)"
  local code=0
  ADB="$ADB" ANDROID_SERIAL="$serial" E2E_OUT="$dir" E2E_PACKAGE="$ANDROID_PACKAGE" node "$REPO/scripts/app-e2e/android-flow.mjs" > "$dir/logs/flow.log" 2>&1 || code=$?
  write_meta "$dir" android "android" "$serial" "$code" "$started"
  [ "$code" -eq 0 ] || FAILED=1
  "$ADB" -s "$serial" reverse --remove-all >/dev/null 2>&1 || true
  stop_server
  say "안드로이드: $([ "$code" -eq 0 ] && echo 통과 || echo "실패(코드 $code)")"
}

prepare_server_copy
if [ "$PLATFORM" = "ios" ]; then run_ios; else run_android; fi

GIT_LINE="$GIT_LINE" node "$REPO/scripts/app-e2e/report.mjs" "$DAY_DIR"
say "결과 표: $DAY_DIR/report.md"
exit "$FAILED"
