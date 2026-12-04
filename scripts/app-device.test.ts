import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { APPLE_TEAM_ID, APP_LINK_PATHS, ANDROID_CERT_ENV, appleAppSiteAssociation, assetLinks } from "../lib/app-links/config";
import { APP_BUNDLE_ID } from "../lib/push/config";
import { WORK_SCREEN_PATH } from "../lib/notify-work/content";

/*
 * 앱 새 버전 2단계 규칙 — 앱 링크 · 앱 잠금 · 마이크 권한을 아이폰 · 안드로이드가 같은 규칙으로.
 * 근거: 명세 04 1-5(앱은 자기 사이트의 정해 둔 길만 받는다) · 10 의 12-3(앱 잠금 = 기기 잠금을 빌려 씀) · 12-6(마이크 권한 흐름).
 */
const read = (path: string) => readFileSync(path, "utf8");
const IOS = "mobile/ios/App/App";
const DROID = "mobile/android/app/src/main";
const KT = `${DROID}/java/com/oneulstart/app`;

// 1) 앱 링크 — 작업 알림이 가리키는 대화 화면만, 두 플랫폼 같은 길
{
  assert.deepEqual([...APP_LINK_PATHS], [WORK_SCREEN_PATH], "앱이 받는 사이트 길은 대화 화면 하나");
  const aasa = appleAppSiteAssociation();
  const detail = aasa.applinks.details[0];
  assert.deepEqual(detail.appIDs, [`${APPLE_TEAM_ID}.${APP_BUNDLE_ID}`], "애플 확인 파일은 우리 앱 하나");
  assert.match(read("mobile/ios/App/App.xcodeproj/project.pbxproj"), new RegExp(`DEVELOPMENT_TEAM = ${APPLE_TEAM_ID};`), "팀 ID 는 Xcode 프로젝트와 같다");
  assert.deepEqual(detail.components.map((item) => item["/"]), [WORK_SCREEN_PATH, `${WORK_SCREEN_PATH}/*`], "애플 확인 파일의 길 = 대화 화면만");
  assert.deepEqual(assetLinks({}), [], "앱 서명 지문이 없으면 빈 목록(링크는 브라우저에서 열린다)");
  assert.deepEqual(assetLinks({ [ANDROID_CERT_ENV]: "not-a-print" }), [], "모양이 틀린 지문은 버린다");
  const print = Array.from({ length: 32 }, (_, index) => index.toString(16).padStart(2, "0")).join(":");
  const links = assetLinks({ [ANDROID_CERT_ENV]: ` ${print} ` });
  assert.equal(links.length, 1);
  assert.equal(links[0].target.package_name, APP_BUNDLE_ID);
  assert.deepEqual(links[0].target.sha256_cert_fingerprints, [print.toUpperCase()], "지문은 대문자로 맞춘다");
  assert.deepEqual(links[0].relation, ["delegate_permission/common.handle_all_urls"]);
  assert.match(read("app/.well-known/apple-app-site-association/route.ts"), /Response\.json\(appleAppSiteAssociation\(\)/, "애플 확인 파일은 돌려보내기 없이 JSON");
  assert.match(read("app/.well-known/assetlinks.json/route.ts"), /Response\.json\(assetLinks\(\)/);

  const entitlements = read(`${IOS}/App.entitlements`);
  assert.match(entitlements, /com\.apple\.developer\.associated-domains<\/key>\s*<array>\s*<string>applinks:oneulstart\.com<\/string>\s*<\/array>/, "아이폰: applinks:oneulstart.com 하나");
  const scene = read(`${IOS}/SceneDelegate.swift`);
  assert.match(scene, /activityType == NSUserActivityTypeBrowsingWeb, let url = userActivity\.webpageURL, let target = OneulLinks\.target/, "아이폰: 유니버설 링크도 OneulLinks 규칙(우리 사이트만)");
  assert.match(scene, /connectionOptions\.userActivities[^\n]*OneulLinks\.target/, "아이폰: 링크로 처음 열릴 때도 같은 규칙");

  const manifest = read(`${DROID}/AndroidManifest.xml`);
  const filters = [...manifest.matchAll(/<intent-filter android:autoVerify="true">([\s\S]*?)<\/intent-filter>/g)].map((match) => match[1]);
  assert.equal(filters.length, 1, "안드로이드: 자동 확인 링크 묶음 하나");
  const datas = [...filters[0].matchAll(/<data ([^>]+)\/>/g)].map((match) => match[1].trim());
  assert.deepEqual(datas, [`android:scheme="https" android:host="oneulstart.com" android:pathPrefix="${WORK_SCREEN_PATH}"`], "안드로이드: https · oneulstart.com · 대화 화면만");
  assert.match(read(`${KT}/MainActivity.kt`), /OneulLinks\.target\(intent\?\.dataString\)/, "안드로이드: 링크도 OneulLinks 규칙");
}

// 2) 앱 잠금 — 앱 비밀번호 없이 기기 잠금을 빌려 쓴다. 기기 잠금이 없으면 켜지지 않는다
{
  const swift = read(`${IOS}/OneulDevicePlugin.swift`);
  assert.match(swift, /canEvaluatePolicy\(\.deviceOwnerAuthentication/, "아이폰: 기기 잠금(암호)이 있는지 본다");
  assert.match(swift, /evaluatePolicy\(\.deviceOwnerAuthentication/, "아이폰: Face ID · 기기 암호로 푼다");
  assert.match(swift, /want && !OneulAppLock\.deviceSecure[\s\S]{0,120}"reason": "no_device_lock"/, "아이폰: 기기 잠금이 없으면 켜지지 않는다");
  assert.match(swift, /UIStoryboard\(name: "LaunchScreen"/, "아이폰: 잠긴 동안은 이미 있는 시작 화면으로 가린다(새 모양을 만들지 않는다)");
  const scene = read(`${IOS}/SceneDelegate.swift`);
  assert.match(scene, /sceneDidEnterBackground[\s\S]{0,80}OneulAppLock\.shared\.lock\(window\)/, "아이폰: 뒤로 가면 가린다");
  assert.match(scene, /sceneDidBecomeActive[\s\S]{0,80}OneulAppLock\.shared\.unlockIfNeeded\(\)/, "아이폰: 앞으로 오면 묻는다");
  assert.match(scene, /makeKeyAndVisible\(\)\s*\/\/[^\n]*\n\s*OneulAppLock\.shared\.lock\(window\)/, "아이폰: 처음 열 때부터 가린다");

  const rules = read(`${KT}/device/AppLockRules.kt`);
  assert.match(rules, /if \(requested && !deviceSecure\) false to NO_DEVICE_LOCK/, "안드로이드: 기기 잠금이 없으면 켜지지 않는다");
  const lock = read(`${KT}/device/OneulAppLock.kt`);
  assert.match(lock, /isDeviceSecure/, "안드로이드: 화면 잠금이 있는지 본다");
  assert.match(lock, /BIOMETRIC_STRONG or DEVICE_CREDENTIAL else BIOMETRIC_WEAK or DEVICE_CREDENTIAL/, "안드로이드: 지문 · 얼굴 또는 기기 PIN");
  assert.match(lock, /R\.drawable\.splash/, "안드로이드: 이미 있는 시작 화면 그림으로 가린다");
  const main = read(`${KT}/MainActivity.kt`);
  assert.match(main, /super\.onCreate\(savedInstanceState\)\s*OneulAppLock\.lock\(this\)/, "안드로이드: 처음 열 때부터 가린다");
  assert.match(main, /override fun onStop\(\) \{ OneulAppLock\.lock\(this\)/, "안드로이드: 뒤로 가면 가린다");
  assert.match(main, /OneulAppLock\.unlockIfNeeded\(this\)/, "안드로이드: 앞으로 오면 묻는다");
  for (const source of [swift, lock]) assert.ok(!/EditText|UITextField|SecureField|isSecureTextEntry/.test(source), "앱 자체 비밀번호 입력이 없다");
  assert.match(read(`${IOS}/Info.plist`), /<key>NSFaceIDUsageDescription<\/key>\s*<string>앱 잠금을 풀거나/, "Face ID 설명에 앱 잠금이 들어 있다");
}

// 3) 마이크 — 앱 설명 없이 곧바로 시스템 창 · 거절은 조용히 · 다시 물을 수 없을 때만 앱 안내 창([취소] [설정 열기])
{
  const swift = read(`${IOS}/OneulDevicePlugin.swift`);
  assert.match(swift, /case \.undetermined:\s*\/\/[^\n]*\n\s*Self\.requestMic \{ ok in call\.resolve\(\["granted": ok\]\) \}/, "아이폰: 물을 수 있으면 곧바로 시스템 창, 답을 그대로");
  assert.match(swift, /case \.denied:\s*DispatchQueue\.main\.async \{ self\.micOff\(call\) \}/, "아이폰: 거절된 뒤에만 앱 안내 창");
  assert.match(swift, /title: "취소", style: \.cancel[\s\S]*title: "설정 열기"[\s\S]*openSettingsURLString/, "아이폰: [취소] [설정 열기]");
  const kt = read(`${KT}/device/OneulDevicePlugin.kt`);
  assert.match(kt, /AppLockRules\.Mic\.ASK -> requestPermissionForAlias\("microphone", call, "micResult"\)/, "안드로이드: 물을 수 있으면 곧바로 시스템 창");
  assert.match(kt, /AppLockRules\.Mic\.SETTINGS -> micOff\(call\)/, "안드로이드: 다시 묻지 않음 상태에서만 앱 안내 창");
  assert.match(kt, /private fun micResult\(call: PluginCall\) \{\s*call\.resolve\(JSObject\(\)\.put\("granted", getPermissionState\("microphone"\) == PermissionState\.GRANTED\)\)/, "안드로이드: 거절해도 안내 없이 돌아간다");
  assert.match(kt, /setNegativeButton\("취소"\)[\s\S]*setPositiveButton\("설정 열기"\)[\s\S]*ACTION_APPLICATION_DETAILS_SETTINGS/, "안드로이드: [취소] [설정 열기]");
  assert.match(read(`${KT}/device/AppLockRules.kt`), /"denied" -> Mic\.SETTINGS/, "다시 물을 수 없음(denied)만 설정으로");
  const bridge = read("lib/native-device.ts");
  assert.match(bridge, /if \(!plugin\) return true;/, "웹 · 옛 앱은 브라우저가 묻는다(막지 않는다)");
  for (const source of [swift, kt]) assert.match(source, /isTrustedCaller/, "기기 부품은 우리 사이트에서만 부를 수 있다");
}

// 4) 폰을 조종하는 권한은 여전히 없다 — 통화 화면 · 업체는 실측 · 결정 대기라 통화 권한을 넣지 않는다
{
  const manifest = read(`${DROID}/AndroidManifest.xml`);
  for (const banned of ["MANAGE_OWN_CALLS", "CALL_PHONE", "FOREGROUND_SERVICE_PHONE_CALL", "BIND_ACCESSIBILITY_SERVICE", "SYSTEM_ALERT_WINDOW", "READ_SMS"]) {
    assert.ok(!new RegExp(`android:name="android\\.permission\\.${banned}"(?![^>]*tools:node="remove")`).test(manifest), `${banned} 를 넣지 않는다`);
  }
}

console.log("app device rules: ok");
